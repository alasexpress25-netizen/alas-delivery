import React, { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, AlertTriangle, Plus, Pencil, Trash2, Pause, Play, ChevronDown, ChevronRight, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useFinT, EXPENSE_GROUPS } from '@/lib/financeI18n';
import { evaluateSchedules, calculateEmployeeSalaryForPeriod, formatYmLabel } from '@/lib/fixedExpenses';
import { buildSalaryReceiptDoc } from '@/lib/printThermal';
import PrintTicketDialog from '@/components/PrintTicketDialog';

const money = (n) => `$${Number(n || 0).toFixed(2)}`;
const fmtDmy = (ymd) => (ymd ? ymd.split('-').reverse().join('/') : '');
const emitFixedChanged = () => {
  try { window.dispatchEvent(new CustomEvent('alas:fixed-expenses-changed')); } catch { /* noop */ }
};

const monthLabel = (monthNum, lang) => {
  try {
    const loc = lang === 'pt' ? 'pt-BR' : lang === 'en' ? 'en-US' : 'es-AR';
    return new Intl.DateTimeFormat(loc, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, monthNum - 1, 1)));
  } catch {
    return String(monthNum);
  }
};

export const FixedDueStatusBadge = ({ item, ft }) => {
  const { status, daysLeft, dueDate } = item;
  if (status === 'paid') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800">
        <CheckCircle2 className="w-3 h-3" />{ft('fx_status_paid')} · {ft('fx_next')} {fmtDmy(dueDate)}
      </span>
    );
  }
  if (status === 'overdue') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-100 text-red-700">
        <AlertTriangle className="w-3 h-3" />{ft('fx_status_overdue')} ({ft('fx_days_ago').replace('{n}', Math.abs(daysLeft))})
      </span>
    );
  }
  if (status === 'due_soon') {
    const label = daysLeft === 0
      ? ft('fx_status_due_today')
      : daysLeft === 1
        ? ft('fx_status_due_tomorrow')
        : `${ft('fx_status_due_soon')} (${ft('fx_in_days').replace('{n}', daysLeft)})`;
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${daysLeft === 0 ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}>
        <CalendarClock className="w-3 h-3" />{label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700">
      <CalendarClock className="w-3 h-3" />{ft('fx_due_label')} {fmtDmy(dueDate)}
    </span>
  );
};

// Gestor de vencimientos de gastos fijos (mensual, bimestral y anual) dentro de Caja -> Gastos.
const FixedExpenseSchedules = ({ restaurant, schedules = [], paidRows = [], methods = [], employees = [], hasOpenShift = false, onChanged }) => {
  const { toast } = useToast();
  const ft = useFinT();
  const { lang, getCurrentDateLocal } = useSettings();
  const { user } = useAuth();
  const isOwner = !user?.app_metadata?.staff;
  const rid = restaurant?.id;
  const today = getCurrentDateLocal();

  const [open, setOpen] = useState(true);
  const [showInactive, setShowInactive] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [payModal, setPayModal] = useState(null);
  const [printDoc, setPrintDoc] = useState(null);

  const blankForm = () => ({
    title: '',
    category: 'rent',
    frequency: 'monthly',
    pay_rule_type: 'fixed_day',
    due_day: '10',
    due_month: String(Number(today.slice(5, 7)) || 1),
    anchor_ym: today.slice(0, 7),
    amount: '',
    method_id: '',
    notes: '',
  });
  const [form, setForm] = useState(blankForm);
  const setF = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));

  const evaluated = useMemo(() => evaluateSchedules(schedules, paidRows, today), [schedules, paidRows, today]);
  const paused = useMemo(() => (schedules || []).filter((s) => s.is_active === false), [schedules]);
  const urgentCount = useMemo(() => evaluated.filter((x) => x.status === 'overdue' || x.status === 'due_soon').length, [evaluated]);

  const methodName = (id) => methods.find((m) => m.id === id)?.name;
  const findEmp = (id) => employees.find((e) => e.id === id) || null;

  const openCreate = () => {
    setEditingId(null);
    setForm(blankForm());
    setFormOpen(true);
    setOpen(true);
  };

  const openEdit = (s) => {
    setEditingId(s.id);
    setForm({
      title: s.title || '',
      category: s.category || 'rent',
      frequency: s.frequency || 'monthly',
      pay_rule_type: s.pay_rule_type || 'fixed_day',
      due_day: String(s.due_day || 10),
      due_month: String(s.due_month || Number(today.slice(5, 7)) || 1),
      anchor_ym: s.anchor_ym || today.slice(0, 7),
      amount: Number(s.amount || 0) > 0 ? String(s.amount) : '',
      method_id: s.method_id || '',
      notes: s.notes || '',
    });
    setFormOpen(true);
    setOpen(true);
  };

  const saveSchedule = async () => {
    const title = form.title.trim();
    const dueDay = parseInt(form.due_day, 10);
    const amount = form.amount === '' ? 0 : Number(String(form.amount).replace(',', '.'));
    if (!title || !Number.isFinite(dueDay) || dueDay < 1 || dueDay > 31) {
      return toast({ variant: 'destructive', title: ft('error'), description: ft('fx_need_title') });
    }
    if (!Number.isFinite(amount) || amount < 0) {
      return toast({ variant: 'destructive', title: ft('error'), description: ft('exp_need') });
    }
    const basePayload = {
      restaurant_id: rid,
      title,
      category: form.category,
      frequency: form.frequency,
      due_day: dueDay,
      due_month: form.frequency === 'annual' ? (parseInt(form.due_month, 10) || 1) : null,
      anchor_ym: form.anchor_ym || today.slice(0, 7),
      amount,
      method_id: form.method_id || null,
      notes: form.notes.trim() || null,
    };
    const payload = { ...basePayload, pay_rule_type: form.pay_rule_type };

    setSaving(true);
    let res = editingId
      ? await supabase.from('fixed_expense_schedules').update(payload).eq('id', editingId).eq('restaurant_id', rid)
      : await supabase.from('fixed_expense_schedules').insert(payload);

    if (res.error && /pay_rule_type/i.test(res.error.message || '') && form.pay_rule_type === 'fixed_day') {
      res = editingId
        ? await supabase.from('fixed_expense_schedules').update(basePayload).eq('id', editingId).eq('restaurant_id', rid)
        : await supabase.from('fixed_expense_schedules').insert(basePayload);
    }
    setSaving(false);

    if (res.error) {
      const desc = /pay_rule_type/i.test(res.error.message || '') ? ft('fx_need_sql') : res.error.message;
      return toast({ variant: 'destructive', title: ft('error'), description: desc });
    }
    toast({ title: ft('saved') });
    setFormOpen(false);
    setEditingId(null);
    emitFixedChanged();
    onChanged?.();
  };

  const toggleActive = async (s) => {
    const { error } = await supabase
      .from('fixed_expense_schedules')
      .update({ is_active: s.is_active === false })
      .eq('id', s.id)
      .eq('restaurant_id', rid);
    if (error) return toast({ variant: 'destructive', title: ft('error'), description: error.message });
    emitFixedChanged();
    onChanged?.();
  };

  const removeSchedule = async (s) => {
    if (!window.confirm(ft('fx_confirm_delete'))) return;
    const { error } = await supabase.from('fixed_expense_schedules').delete().eq('id', s.id).eq('restaurant_id', rid);
    if (error) return toast({ variant: 'destructive', title: ft('error'), description: error.message });
    emitFixedChanged();
    onChanged?.();
  };

  const openPayDialog = (item) => {
    const s = item.schedule;
    const emp = s.employee_id ? findEmp(s.employee_id) : null;
    const calc = emp && s.category === 'salary'
      ? calculateEmployeeSalaryForPeriod({
          ...emp,
          monthly_salary: Number(emp.monthly_salary || s.amount || 0),
          pay_rule_type: s.pay_rule_type || emp.pay_rule_type || 'fixed_day',
          pay_day: s.due_day || emp.pay_day || 5,
        }, item.periodKey)
      : null;

    let initialAmt = Number(s.amount || 0) > 0 ? String(s.amount) : '';
    if (calc) {
      if (calc.isProportional && calc.amount > 0) initialAmt = String(calc.amount);
      else if (calc.baseSalary > 0) initialAmt = String(calc.baseSalary);
    }

    setPayModal({
      item,
      emp,
      calc,
      date: today,
      amount: initialAmt,
      method_id: s.method_id || '',
      notes: '',
      fromCashShift: false,
    });
  };

  const submitPay = async () => {
    if (!payModal) return;
    const amt = Number(String(payModal.amount).replace(',', '.'));
    if (!payModal.date || !(amt > 0)) {
      return toast({ variant: 'destructive', title: ft('error'), description: ft('exp_need') });
    }
    const { item, emp, calc } = payModal;
    const isSalary = item.schedule.category === 'salary';
    const receiptMeta = isSalary ? {
      periodKey: item.periodKey,
      accruedYm: calc?.accruedYm || item.periodKey,
      baseSalary: calc?.baseSalary || Number(item.schedule.amount || amt),
      workedDays: calc?.workedDays ?? null,
      totalDays: calc?.totalDays ?? null,
      isProportional: Boolean(calc && calc.baseSalary > 0 && Math.abs(amt - calc.baseSalary) > 0.01 && calc.isProportional),
      employeeName: emp?.name || item.schedule.title,
      employeePosition: emp?.position || null,
      employeeDocument: emp?.document_id || null,
      employeeStartDate: emp?.start_date || null,
    } : null;

    setSaving(true);
    let { data, error } = await supabase.rpc('pay_fixed_expense', {
      p_schedule_id: item.schedule.id,
      p_period_key: item.periodKey,
      p_expense_date: payModal.date,
      p_amount: amt,
      p_method_id: payModal.method_id || null,
      p_notes: payModal.notes.trim() || null,
      p_paid_from_cash_shift: !!payModal.fromCashShift,
      p_receipt_meta: receiptMeta,
    });

    // Compatibilidad si aún no se ejecutó empleados_fechas_recibos.sql
    if (error && !payModal.fromCashShift && /could not find the function|pay_fixed_expense/i.test(error.message || '')) {
      const fb = await supabase.rpc('pay_fixed_expense', {
        p_schedule_id: item.schedule.id,
        p_period_key: item.periodKey,
        p_expense_date: payModal.date,
        p_amount: amt,
        p_method_id: payModal.method_id || null,
        p_notes: payModal.notes.trim() || null,
      });
      data = fb.data;
      error = fb.error;
    }
    setSaving(false);

    if (error) {
      const desc = /no_open_shift/.test(error.message || '') ? ft('exp_no_open_shift') : error.message;
      return toast({ variant: 'destructive', title: ft('error'), description: desc });
    }
    if (!data?.ok) {
      const desc = data?.code === 'already_paid' ? ft('fx_already_paid') : (data?.code || ft('error'));
      onChanged?.();
      return toast({ variant: 'destructive', title: ft('error'), description: desc });
    }
    toast({ title: ft('fx_pay_saved') });
    setPayModal(null);
    emitFixedChanged();
    onChanged?.();
  };

  const openReceiptForPaidItem = (item) => {
    const s = item.schedule;
    const emp = s.employee_id ? findEmp(s.employee_id) : null;
    const paidExp = item.paidExpense || {};
    const calc = emp ? calculateEmployeeSalaryForPeriod({
      ...emp,
      monthly_salary: Number(emp.monthly_salary || s.amount || paidExp.amount || 0),
      pay_rule_type: s.pay_rule_type || emp.pay_rule_type || 'fixed_day',
      pay_day: s.due_day || emp.pay_day || 5,
    }, paidExp.period_key || item.periodKey) : null;

    const syntheticExpense = {
      ...paidExp,
      employee_name: paidExp.employee_name || emp?.name || s.title,
      period_key: paidExp.period_key || item.periodKey,
      receipt_meta: paidExp.receipt_meta || (calc ? {
        periodKey: paidExp.period_key || item.periodKey,
        accruedYm: calc.accruedYm,
        baseSalary: calc.baseSalary,
        workedDays: calc.workedDays,
        totalDays: calc.totalDays,
        isProportional: calc.isProportional && Math.abs(Number(paidExp.amount) - calc.baseSalary) > 0.01,
      } : null),
    };
    setPrintDoc(buildSalaryReceiptDoc({
      restaurant,
      employee: emp,
      expense: syntheticExpense,
      methodName: methodName(paidExp.method_id || s.method_id),
      lang,
    }));
  };

  const dayText = (s) => (
    s.pay_rule_type === 'business_day'
      ? ft('fx_business_day_word').replace('{n}', s.due_day)
      : `${ft('fx_day_word')} ${s.due_day}`
  );

  const freqLabel = (s) => {
    if (s.frequency === 'annual') {
      return `${ft('fx_freq_annual')} · ${String(s.due_day).padStart(2, '0')} ${monthLabel(s.due_month || 1, lang)}`;
    }
    if (s.frequency === 'bimonthly') return `${ft('fx_freq_bimonthly')} · ${dayText(s)}`;
    return `${ft('fx_freq_monthly')} · ${dayText(s)}`;
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((o) => !o); } }}
        className="px-4 py-3.5 bg-slate-50/80 hover:bg-slate-100/70 transition-colors flex flex-wrap items-center justify-between gap-3 cursor-pointer select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          {open ? <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />}
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-slate-900">{ft('fx_title')}</h3>
              {urgentCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-red-500 text-white tabular-nums">
                  {urgentCount}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">{ft('fx_subtitle')}</p>
          </div>
        </div>
        {isOwner && !formOpen && (
          <Button
            size="sm"
            onClick={(e) => { e.stopPropagation(); openCreate(); }}
            className="bg-slate-900 hover:bg-slate-800 text-white shrink-0"
          >
            <Plus className="w-4 h-4 mr-1" />{ft('fx_new')}
          </Button>
        )}
      </div>

      {open && (
        <div className="p-4 space-y-4 border-t border-slate-100">
          {formOpen && isOwner && (
            <div className="border rounded-xl p-4 space-y-3 bg-slate-50">
              <h4 className="font-bold text-slate-800">{editingId ? ft('fx_edit') : ft('fx_new')}</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-sm text-slate-600 space-y-1 block">{ft('fx_name')}
                  <Input value={form.title} maxLength={120} placeholder={ft('fx_name_ph')}
                    onChange={(e) => setF('title', e.target.value)} className="bg-white text-slate-900" />
                </label>
                <label className="text-sm text-slate-600 space-y-1 block">{ft('exp_category')}
                  <select value={form.category} onChange={(e) => setF('category', e.target.value)}
                    className="w-full h-10 px-3 border rounded-md bg-white text-slate-900 text-sm">
                    {EXPENSE_GROUPS.map((g) => (
                      <optgroup key={g.key} label={ft(g.key)}>
                        {g.cats.map((c) => <option key={c} value={c}>{ft(`cat_${c}`)}</option>)}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label className="text-sm text-slate-600 space-y-1 block">{ft('fx_freq')}
                  <select value={form.frequency} onChange={(e) => setF('frequency', e.target.value)}
                    className="w-full h-10 px-3 border rounded-md bg-white text-slate-900 text-sm">
                    <option value="monthly">{ft('fx_freq_monthly')}</option>
                    <option value="bimonthly">{ft('fx_freq_bimonthly')}</option>
                    <option value="annual">{ft('fx_freq_annual')}</option>
                  </select>
                </label>
                <label className="text-sm text-slate-600 space-y-1 block">{ft('fx_rule_type')}
                  <select value={form.pay_rule_type} onChange={(e) => setF('pay_rule_type', e.target.value)}
                    className="w-full h-10 px-3 border rounded-md bg-white text-slate-900 text-sm">
                    <option value="fixed_day">{ft('fx_rule_fixed')}</option>
                    <option value="business_day">{ft('fx_rule_business')}</option>
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-sm text-slate-600 space-y-1 block">
                    {form.pay_rule_type === 'business_day' ? ft('fx_business_day_nth') : ft('fx_due_day')}
                    <Input type="number" min="1" max={form.pay_rule_type === 'business_day' ? 23 : 31} value={form.due_day}
                      onChange={(e) => setF('due_day', e.target.value)} className="bg-white text-slate-900" />
                  </label>
                  {form.frequency === 'annual' && (
                    <label className="text-sm text-slate-600 space-y-1 block">{ft('fx_due_month')}
                      <select value={form.due_month} onChange={(e) => setF('due_month', e.target.value)}
                        className="w-full h-10 px-2 border rounded-md bg-white text-slate-900 text-sm capitalize">
                        {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                          <option key={m} value={m}>{monthLabel(m, lang)}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {form.frequency === 'bimonthly' && (
                    <label className="text-sm text-slate-600 space-y-1 block">{ft('fx_anchor_month')}
                      <input type="month" value={form.anchor_ym}
                        onChange={(e) => /^\d{4}-\d{2}$/.test(e.target.value) && setF('anchor_ym', e.target.value)}
                        className="w-full h-10 px-2 border rounded-md bg-white text-slate-900 text-sm" />
                    </label>
                  )}
                </div>
                <label className="text-sm text-slate-600 space-y-1 block">{ft('fx_est_amount')}
                  <Input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={form.amount}
                    onChange={(e) => setF('amount', e.target.value)} className="bg-white text-slate-900" />
                </label>
                <label className="text-sm text-slate-600 space-y-1 block">{ft('exp_method')}
                  <select value={form.method_id} onChange={(e) => setF('method_id', e.target.value)}
                    className="w-full h-10 px-3 border rounded-md bg-white text-slate-900 text-sm">
                    <option value="">{ft('exp_no_method')}</option>
                    {methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </label>
              </div>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('exp_notes')}
                <Input value={form.notes} maxLength={500} onChange={(e) => setF('notes', e.target.value)} className="bg-white text-slate-900" />
              </label>
              <div className="flex gap-2">
                <Button onClick={saveSchedule} disabled={saving} className="bg-slate-900 text-white">{saving ? ft('saving') : ft('save')}</Button>
                <Button variant="outline" onClick={() => { setFormOpen(false); setEditingId(null); }}>{ft('cancel')}</Button>
              </div>
            </div>
          )}

          {evaluated.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-3">{ft('fx_none')}</p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden">
              {evaluated.map((item) => {
                const s = item.schedule;
                const canPay = item.status !== 'paid' && (isOwner || s.category !== 'salary');
                const rowBg = item.status === 'overdue'
                  ? 'bg-red-50/40'
                  : item.status === 'due_soon'
                    ? 'bg-amber-50/40'
                    : 'bg-white';
                return (
                  <div key={s.id} className={`p-3.5 flex flex-wrap items-center justify-between gap-3 ${rowBg}`}>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 text-sm">{s.title}</span>
                        <FixedDueStatusBadge item={item} ft={ft} />
                      </div>
                      <p className="text-xs text-slate-500">
                        {ft(`cat_${s.category}`)} · {freqLabel(s)}
                        {Number(s.amount || 0) > 0 ? ` · ${money(s.amount)}` : ''}
                        {methodName(s.method_id) ? ` · ${methodName(s.method_id)}` : ''}
                        {item.paidExpense ? ` · ${ft('fx_status_paid')}: ${money(item.paidExpense.amount)} (${fmtDmy(item.paidExpense.expense_date)})` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.status === 'paid' && s.category === 'salary' && item.paidExpense && isOwner && (
                        <Button size="sm" variant="outline" onClick={() => openReceiptForPaidItem(item)} className="text-slate-700 bg-white">
                          <Printer className="w-3.5 h-3.5 mr-1" />{ft('emp_print_receipt')}
                        </Button>
                      )}
                      {canPay && (
                        <Button size="sm" onClick={() => openPayDialog(item)}
                          className={item.status === 'overdue' ? 'bg-red-600 hover:bg-red-700 text-white' : 'bg-orange-600 hover:bg-orange-700 text-white'}>
                          {ft('fx_register_pay')}
                        </Button>
                      )}
                      {isOwner && (
                        <>
                          <Button size="icon" variant="ghost" className="h-8 w-8 text-slate-500 hover:text-slate-900" onClick={() => openEdit(s)} title={ft('edit')}>
                            <Pencil className="w-4 h-4" />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-8 w-8 text-slate-500 hover:text-amber-700" onClick={() => toggleActive(s)} title={ft('fx_pause')}>
                            <Pause className="w-4 h-4" />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-8 w-8 text-slate-400 hover:text-red-600 hover:bg-red-50" onClick={() => removeSchedule(s)} title={ft('remove')}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {isOwner && paused.length > 0 && (
            <div className="pt-1">
              <button type="button" onClick={() => setShowInactive((v) => !v)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 underline">
                {ft('fx_show_inactive')} ({paused.length})
              </button>
              {showInactive && (
                <div className="mt-2 divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden opacity-75">
                  {paused.map((s) => (
                    <div key={s.id} className="p-3 flex items-center justify-between gap-2 bg-slate-50 text-sm">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-700 truncate">{s.title} <span className="text-xs font-normal text-slate-500">({ft('fx_inactive')})</span></p>
                        <p className="text-xs text-slate-500">{ft(`cat_${s.category}`)} · {freqLabel(s)}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button size="sm" variant="outline" onClick={() => toggleActive(s)} className="text-slate-700">
                          <Play className="w-3.5 h-3.5 mr-1" />{ft('fx_resume')}
                        </Button>
                        <Button size="icon" variant="ghost" className="h-8 w-8 text-slate-400 hover:text-red-600" onClick={() => removeSchedule(s)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal para registrar pago del período */}
      <Dialog open={!!payModal} onOpenChange={(o) => { if (!o) setPayModal(null); }}>
        <DialogContent className="sm:max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="text-slate-900">{ft('fx_pay_title')}</DialogTitle>
          </DialogHeader>
          {payModal && (
            <div className="space-y-3">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                <p className="font-bold text-slate-900">{payModal.item.schedule.title}</p>
                <p className="text-xs text-slate-500">
                  {ft(`cat_${payModal.item.schedule.category}`)} · {ft('fx_due_label')} {fmtDmy(payModal.item.dueDate)}
                </p>
              </div>
              {payModal.calc && payModal.calc.isProportional && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2 text-xs text-amber-900">
                  <p>
                    {ft('emp_prop_box')
                      .replace('{ym}', formatYmLabel(payModal.calc.accruedYm, lang))
                      .replace('{start}', fmtDmy(payModal.emp?.start_date))
                      .replace('{w}', payModal.calc.workedDays)
                      .replace('{t}', payModal.calc.totalDays)
                      .replace('{amt}', money(payModal.calc.amount))
                      .replace('{base}', money(payModal.calc.baseSalary))}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs bg-white text-slate-900"
                      onClick={() => setPayModal((m) => ({ ...m, amount: String(m.calc.amount) }))}>
                      {ft('emp_use_prop').replace('{amt}', money(payModal.calc.amount))}
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs bg-white text-slate-900"
                      onClick={() => setPayModal((m) => ({ ...m, amount: String(m.calc.baseSalary) }))}>
                      {ft('emp_use_full').replace('{amt}', money(payModal.calc.baseSalary))}
                    </Button>
                  </div>
                </div>
              )}
              {payModal.calc && payModal.calc.notStartedYet && payModal.calc.startMonthPreview && (
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 space-y-2 text-xs text-blue-900">
                  <p>
                    {ft('emp_not_started_hint')
                      .replace('{start}', fmtDmy(payModal.emp?.start_date))
                      .replace('{ym}', formatYmLabel(payModal.calc.accruedYm, lang))
                      .replace('{nextYm}', formatYmLabel(payModal.calc.startMonthPreview.ym, lang))
                      .replace('{w}', payModal.calc.startMonthPreview.workedDays)
                      .replace('{t}', payModal.calc.startMonthPreview.totalDays)
                      .replace('{amt}', money(payModal.calc.startMonthPreview.amount))}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs bg-white text-slate-900"
                      onClick={() => setPayModal((m) => ({ ...m, amount: String(m.calc.startMonthPreview.amount) }))}>
                      {ft('emp_use_prop').replace('{amt}', money(payModal.calc.startMonthPreview.amount))}
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs bg-white text-slate-900"
                      onClick={() => setPayModal((m) => ({ ...m, amount: String(m.calc.baseSalary) }))}>
                      {ft('emp_use_full').replace('{amt}', money(payModal.calc.baseSalary))}
                    </Button>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm text-slate-600 space-y-1 block">{ft('exp_date')}
                  <Input type="date" value={payModal.date}
                    onChange={(e) => setPayModal((m) => ({ ...m, date: e.target.value }))} className="bg-white text-slate-900" />
                </label>
                <label className="text-sm text-slate-600 space-y-1 block">{ft('exp_amount')}
                  <Input type="number" inputMode="decimal" min="0" step="0.01" autoFocus value={payModal.amount} placeholder="0.00"
                    onChange={(e) => setPayModal((m) => ({ ...m, amount: e.target.value }))} className="bg-white text-slate-900 font-bold" />
                </label>
              </div>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('exp_method')}
                <select value={payModal.method_id}
                  onChange={(e) => setPayModal((m) => ({ ...m, method_id: e.target.value }))}
                  className="w-full h-10 px-3 border rounded-md bg-white text-slate-900 text-sm">
                  <option value="">{ft('exp_no_method')}</option>
                  {methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('exp_notes')}
                <Input value={payModal.notes} maxLength={500}
                  onChange={(e) => setPayModal((m) => ({ ...m, notes: e.target.value }))} className="bg-white text-slate-900" />
              </label>
              <label className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer ${hasOpenShift ? 'bg-white border-slate-300' : 'bg-slate-100 border-slate-200 opacity-70'}`}>
                <input
                  type="checkbox"
                  checked={!!payModal.fromCashShift}
                  disabled={!hasOpenShift}
                  onChange={(e) => setPayModal((m) => ({ ...m, fromCashShift: e.target.checked }))}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                />
                <span className="text-xs">
                  <span className="font-semibold text-slate-800 block">{ft('exp_from_cash_shift')}</span>
                  <span className="text-slate-500">{hasOpenShift ? ft('exp_from_cash_hint') : ft('exp_no_open_shift')}</span>
                </span>
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayModal(null)} className="text-slate-900">{ft('cancel')}</Button>
            <Button onClick={submitPay} disabled={saving} className="bg-orange-600 hover:bg-orange-700 text-white">
              {saving ? ft('saving') : ft('fx_pay_confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PrintTicketDialog doc={printDoc} open={Boolean(printDoc)} onClose={() => setPrintDoc(null)} />
    </div>
  );
};

export default FixedExpenseSchedules;
