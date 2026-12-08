import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Loader2, UserPlus, Pencil, UserX, UserCheck, Trash2, Briefcase,
  CheckCircle2, CalendarClock, Printer, Mail, DollarSign, Info
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { supabase, supabaseUrl, supabaseAnonKey } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { useFinT } from '@/lib/financeI18n';
import { useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import {
  evaluateFixedSchedule,
  calculateEmployeeSalaryForPeriod,
  dueDateForRule,
  formatYmLabel,
} from '@/lib/fixedExpenses';
import { FixedDueStatusBadge } from '@/components/FixedExpenseSchedules';
import { buildSalaryReceiptDoc } from '@/lib/printThermal';
import PrintTicketDialog from '@/components/PrintTicketDialog';

const EMPTY = {
  name: '',
  position: '',
  phone: '',
  email: '',
  document_id: '',
  start_date: '',
  monthly_salary: '',
  pay_rule_type: 'fixed_day',
  pay_day: '5',
  notes: '',
};

const money = (n) => `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtDmy = (ymd) => (ymd ? String(ymd).slice(0, 10).split('-').reverse().join('/') : '');
const emitFixedChanged = () => {
  try { window.dispatchEvent(new CustomEvent('alas:fixed-expenses-changed')); } catch { /* noop */ }
};

// Empleados del negocio: datos de personal, fecha de pago (día fijo o N° día hábil),
// sincronización automática con Gastos fijos, sueldo proporcional y recibo imprimible o por email.
const AdminEmployees = ({ restaurant }) => {
  const { toast } = useToast();
  const ft = useFinT();
  const { lang, getCurrentDateLocal } = useSettings();
  const rid = restaurant?.id;
  const today = getCurrentDateLocal();

  const [list, setList] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [salaryExpenses, setSalaryExpenses] = useState([]);
  const [methods, setMethods] = useState([]);
  const [hasOpenShift, setHasOpenShift] = useState(false);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [payModal, setPayModal] = useState(null);
  const [printDoc, setPrintDoc] = useState(null);

  const fail = useCallback((err) => {
    toast({ variant: 'destructive', title: ft('error'), description: err?.message || String(err) });
  }, [toast, ft]);

  const syncEmployeeSchedule = useCallback(async (emp, { silent = false } = {}) => {
    if (!rid || !emp?.id) return null;
    const salary = Number(emp.monthly_salary || 0);
    const shouldBeActive = emp.is_active !== false && salary > 0;
    const payRule = emp.pay_rule_type === 'business_day' ? 'business_day' : 'fixed_day';
    const dueDay = Math.min(31, Math.max(1, parseInt(emp.pay_day || 5, 10) || 5));

    const { data: existing, error: findErr } = await supabase
      .from('fixed_expense_schedules')
      .select('id')
      .eq('restaurant_id', rid)
      .eq('employee_id', emp.id)
      .limit(1)
      .maybeSingle();

    if (findErr) {
      if (!silent && !/employee_id/i.test(findErr.message || '')) fail(findErr);
      return null;
    }

    const payload = {
      restaurant_id: rid,
      employee_id: emp.id,
      title: `${ft('cat_salary')}: ${emp.name}`,
      category: 'salary',
      frequency: 'monthly',
      pay_rule_type: payRule,
      due_day: dueDay,
      amount: salary,
      is_active: shouldBeActive,
    };

    if (existing?.id) {
      const { error } = await supabase.from('fixed_expense_schedules').update(payload).eq('id', existing.id).eq('restaurant_id', rid);
      if (!error) emitFixedChanged();
      return existing.id;
    }

    if (!shouldBeActive) return null;
    const { data: created, error } = await supabase.from('fixed_expense_schedules').insert(payload).select('id').maybeSingle();
    if (!error) emitFixedChanged();
    return created?.id || null;
  }, [rid, ft, fail]);

  const load = useCallback(async () => {
    if (!rid) return;
    const sinceFixed = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
    const [eRes, expRes, schRes, metRes, shRes] = await Promise.all([
      supabase.from('employees').select('*').eq('restaurant_id', rid).order('is_active', { ascending: false }).order('name'),
      supabase.from('cash_expenses').select('*').eq('restaurant_id', rid).eq('category', 'salary').gte('expense_date', sinceFixed).order('expense_date', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('fixed_expense_schedules').select('*').eq('restaurant_id', rid).eq('category', 'salary'),
      supabase.from('payment_methods').select('id,name').eq('restaurant_id', rid).eq('is_active', true).order('name'),
      supabase.from('cash_shifts').select('id').eq('restaurant_id', rid).eq('status', 'open').limit(1),
    ]);

    if (eRes.error) fail(eRes.error);
    const emps = eRes.data || [];
    const schs = (!schRes.error && schRes.data) ? schRes.data : [];

    setList(emps);
    setSalaryExpenses(expRes.data || []);
    setSchedules(schs);
    setMethods(metRes.data || []);
    setHasOpenShift((shRes.data || []).length > 0);
    setLoading(false);

    // Sincronizar automáticamente empleados activos con sueldo que todavía no estén en Gastos Fijos
    const missing = emps.filter((e) => e.is_active && Number(e.monthly_salary || 0) > 0 && !schs.some((s) => s.employee_id === e.id));
    if (missing.length > 0 && !schRes.error) {
      let createdAny = false;
      for (const emp of missing) {
        const id = await syncEmployeeSchedule(emp, { silent: true });
        if (id) createdAny = true;
      }
      if (createdAny) {
        const { data: refreshed } = await supabase.from('fixed_expense_schedules').select('*').eq('restaurant_id', rid).eq('category', 'salary');
        if (refreshed) setSchedules(refreshed);
      }
    }
  }, [rid, fail, syncEmployeeSchedule]);

  useEffect(() => { load(); }, [load]);
  useReconnectRefresh(load);

  useEffect(() => {
    const onChanged = () => load();
    window.addEventListener('alas:fixed-expenses-changed', onChanged);
    return () => window.removeEventListener('alas:fixed-expenses-changed', onChanged);
  }, [load]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const openEdit = (emp) => setForm({
    id: emp.id,
    name: emp.name || '',
    position: emp.position || '',
    phone: emp.phone || '',
    email: emp.email || '',
    document_id: emp.document_id || '',
    start_date: emp.start_date || '',
    monthly_salary: String(emp.monthly_salary ?? ''),
    pay_rule_type: emp.pay_rule_type || 'fixed_day',
    pay_day: String(emp.pay_day || 5),
    notes: emp.notes || '',
  });

  const save = async () => {
    const name = form.name.trim();
    if (!name) return toast({ variant: 'destructive', title: ft('error'), description: ft('emp_need_name') });
    const salary = Number(String(form.monthly_salary).replace(',', '.')) || 0;
    const maxDay = form.pay_rule_type === 'business_day' ? 23 : 31;
    const payDay = Math.min(maxDay, Math.max(1, parseInt(form.pay_day || 5, 10) || 5));
    const emailClean = form.email.trim().toLowerCase() || null;

    const baseRow = {
      name,
      position: form.position.trim() || null,
      phone: form.phone.trim() || null,
      document_id: form.document_id.trim() || null,
      start_date: form.start_date || null,
      monthly_salary: salary < 0 ? 0 : salary,
      notes: form.notes.trim() || null,
    };
    const fullRow = {
      ...baseRow,
      email: emailClean,
      pay_rule_type: form.pay_rule_type,
      pay_day: payDay,
    };

    setSaving(true);
    let res = form.id
      ? await supabase.from('employees').update(fullRow).eq('id', form.id).eq('restaurant_id', rid).select('*').maybeSingle()
      : await supabase.from('employees').insert({ ...fullRow, restaurant_id: rid, is_active: true }).select('*').maybeSingle();

    // Compatibilidad si todavía no se ejecutó empleados_fechas_recibos.sql
    if (res.error && /pay_rule_type|pay_day|email/i.test(res.error.message || '')) {
      const hasNewFields = Boolean(emailClean || form.pay_rule_type !== 'fixed_day' || payDay !== 5);
      if (hasNewFields) {
        setSaving(false);
        return toast({ variant: 'destructive', title: ft('error'), description: ft('fx_need_sql') });
      }
      res = form.id
        ? await supabase.from('employees').update(baseRow).eq('id', form.id).eq('restaurant_id', rid).select('*').maybeSingle()
        : await supabase.from('employees').insert({ ...baseRow, restaurant_id: rid, is_active: true }).select('*').maybeSingle();
    }
    setSaving(false);

    if (res.error) return fail(res.error);
    if (res.data) {
      await syncEmployeeSchedule(res.data, { silent: true });
    }
    toast({ title: ft('saved') });
    setForm(null);
    load();
  };

  const toggleActive = async (emp) => {
    const nextActive = !emp.is_active;
    const { data, error } = await supabase
      .from('employees')
      .update({ is_active: nextActive })
      .eq('id', emp.id)
      .eq('restaurant_id', rid)
      .select('*')
      .maybeSingle();
    if (error) return fail(error);
    if (data) await syncEmployeeSchedule(data, { silent: true });
    load();
  };

  const remove = async (emp) => {
    if (!window.confirm(ft('emp_confirm_delete'))) return;
    await supabase.from('fixed_expense_schedules').delete().eq('employee_id', emp.id).eq('restaurant_id', rid);
    const { error } = await supabase.from('employees').delete().eq('id', emp.id).eq('restaurant_id', rid);
    if (error) return fail(error);
    emitFixedChanged();
    load();
  };

  const methodName = (id) => methods.find((m) => m.id === id)?.name;

  // Evalúa cada empleado contra su programación en Gastos Fijos y los pagos registrados en cash_expenses
  const empEvaluations = useMemo(() => {
    const map = new Map();
    const curYm = today.slice(0, 7);

    for (const emp of list) {
      const linkedSchedule = schedules.find((s) => s.employee_id === emp.id) || null;
      const virtualSchedule = linkedSchedule || {
        id: `emp_${emp.id}`,
        restaurant_id: rid,
        employee_id: emp.id,
        title: `${ft('cat_salary')}: ${emp.name}`,
        category: 'salary',
        frequency: 'monthly',
        pay_rule_type: emp.pay_rule_type || 'fixed_day',
        due_day: emp.pay_day || 5,
        amount: Number(emp.monthly_salary || 0),
        is_active: emp.is_active && Number(emp.monthly_salary || 0) > 0,
      };

      const empExps = salaryExpenses.filter((x) => x.employee_id === emp.id || (linkedSchedule && x.schedule_id === linkedSchedule.id));
      const latestExp = empExps[0] || null;
      const manualPaidCur = empExps.find((x) => (x.period_key || String(x.expense_date || '').slice(0, 7)) === curYm) || null;

      let evalItem = evaluateFixedSchedule(virtualSchedule, salaryExpenses, today);
      if (evalItem.status !== 'paid' && manualPaidCur) {
        evalItem = { ...evalItem, status: 'paid', paidExpense: manualPaidCur, periodKey: curYm };
      }

      const calc = calculateEmployeeSalaryForPeriod({
        ...emp,
        pay_rule_type: virtualSchedule.pay_rule_type || emp.pay_rule_type || 'fixed_day',
        pay_day: virtualSchedule.due_day || emp.pay_day || 5,
      }, evalItem.periodKey || curYm);

      map.set(emp.id, {
        schedule: linkedSchedule,
        evalItem,
        calc,
        latestExp,
      });
    }
    return map;
  }, [list, schedules, salaryExpenses, today, rid, ft]);

  const urgentEmployees = useMemo(() => (
    list.filter((emp) => {
      if (!emp.is_active || !(Number(emp.monthly_salary) > 0)) return false;
      const st = empEvaluations.get(emp.id)?.evalItem?.status;
      return st === 'overdue' || st === 'due_soon';
    })
  ), [list, empEvaluations]);

  const sendSalaryReceiptEmailDirect = async (doc) => {
    const targetEmail = String(doc?.employeeEmail || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) return { ok: false, error: 'Email inválido' };
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      const resp = await fetch(`${supabaseUrl}/functions/v1/promotions-api`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey,
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          action: 'send_salary_receipt',
          restaurantId: rid,
          employeeId: doc.employeeId || null,
          to: targetEmail,
          receipt: {
            employeeName: doc.employeeName,
            employeeEmail: targetEmail,
            employeePosition: doc.employeePosition,
            employeeDocument: doc.employeeDocument,
            periodLabel: doc.periodLabel,
            paymentDate: doc.paymentDate,
            baseSalary: doc.baseSalary,
            paidAmount: doc.paidAmount,
            isProportional: doc.isProportional,
            workedDays: doc.workedDays,
            totalDays: doc.totalDays,
            methodName: doc.methodName,
            notes: doc.notes,
          },
        }),
      });
      const res = await resp.json().catch(() => ({}));
      if (resp.ok && res.ok && res.emailSent) return { ok: true };
      return {
        ok: false,
        emailConfigured: res.emailConfigured !== false,
        error: res.error || res.message || `HTTP ${resp.status}`,
      };
    } catch (err) {
      return { ok: false, error: err?.message || 'network_error' };
    }
  };

  const openPayDialog = (emp) => {
    const info = empEvaluations.get(emp.id);
    const calc = info?.calc || calculateEmployeeSalaryForPeriod(emp, today.slice(0, 7));
    const initialAmt = calc.isProportional && calc.amount > 0
      ? String(calc.amount)
      : (calc.baseSalary > 0 ? String(calc.baseSalary) : '');

    setPayModal({
      emp,
      schedule: info?.schedule || null,
      periodKey: info?.evalItem?.periodKey || today.slice(0, 7),
      dueDate: info?.evalItem?.dueDate || today,
      calc,
      date: today,
      amount: initialAmt,
      method_id: info?.schedule?.method_id || '',
      notes: '',
      fromCashShift: false,
      sendEmail: Boolean(emp.email),
    });
  };

  const submitPay = async () => {
    if (!payModal) return;
    const { emp, calc, periodKey, sendEmail } = payModal;
    const amt = Number(String(payModal.amount).replace(',', '.'));
    if (!payModal.date || !(amt > 0)) {
      return toast({ variant: 'destructive', title: ft('error'), description: ft('exp_need') });
    }

    const isProp = Boolean(calc && calc.baseSalary > 0 && Math.abs(amt - calc.baseSalary) > 0.01 && (calc.isProportional || calc.startMonthPreview));
    const workedDays = calc?.isProportional ? calc.workedDays : (calc?.startMonthPreview?.workedDays ?? null);
    const totalDays = calc?.isProportional ? calc.totalDays : (calc?.startMonthPreview?.totalDays ?? null);
    const accruedYm = calc?.isProportional ? calc.accruedYm : (calc?.startMonthPreview?.ym || calc?.accruedYm || periodKey);

    const receiptMeta = {
      periodKey,
      accruedYm,
      baseSalary: Number(emp.monthly_salary || amt),
      workedDays,
      totalDays,
      isProportional: isProp,
      employeeName: emp.name,
      employeeEmail: emp.email || null,
      employeePosition: emp.position || null,
      employeeDocument: emp.document_id || null,
      employeeStartDate: emp.start_date || null,
    };

    setSaving(true);
    let scheduleId = payModal.schedule?.id || await syncEmployeeSchedule(emp, { silent: true });
    let savedExpenseId = null;

    if (scheduleId) {
      let { data, error } = await supabase.rpc('pay_fixed_expense', {
        p_schedule_id: scheduleId,
        p_period_key: periodKey,
        p_expense_date: payModal.date,
        p_amount: amt,
        p_method_id: payModal.method_id || null,
        p_notes: payModal.notes.trim() || null,
        p_paid_from_cash_shift: !!payModal.fromCashShift,
        p_receipt_meta: receiptMeta,
      });

      if (error && !payModal.fromCashShift && /could not find the function|pay_fixed_expense/i.test(error.message || '')) {
        const fb = await supabase.rpc('pay_fixed_expense', {
          p_schedule_id: scheduleId,
          p_period_key: periodKey,
          p_expense_date: payModal.date,
          p_amount: amt,
          p_method_id: payModal.method_id || null,
          p_notes: payModal.notes.trim() || null,
        });
        data = fb.data;
        error = fb.error;
      }

      if (error) {
        setSaving(false);
        const desc = /no_open_shift/.test(error.message || '') ? ft('exp_no_open_shift') : error.message;
        return toast({ variant: 'destructive', title: ft('error'), description: desc });
      }
      if (!data?.ok) {
        setSaving(false);
        const desc = data?.code === 'already_paid' ? ft('fx_already_paid') : (data?.code || ft('error'));
        return toast({ variant: 'destructive', title: ft('error'), description: desc });
      }
      savedExpenseId = data.expense_id;
    } else {
      const insertPayload = {
        restaurant_id: rid,
        expense_date: payModal.date,
        category: 'salary',
        description: `${ft('cat_salary')}: ${emp.name}`,
        amount: amt,
        method_id: payModal.method_id || null,
        employee_id: emp.id,
        employee_name: emp.name,
        notes: payModal.notes.trim() || null,
        paid_from_cash_shift: !!payModal.fromCashShift,
      };
      let { data: ins, error } = await supabase.from('cash_expenses').insert({ ...insertPayload, receipt_meta: receiptMeta }).select('id').maybeSingle();
      if (error && /receipt_meta/i.test(error.message || '')) {
        ({ data: ins, error } = await supabase.from('cash_expenses').insert(insertPayload).select('id').maybeSingle());
      }
      if (error) {
        setSaving(false);
        const desc = /no_open_shift/.test(error.message || '') ? ft('exp_no_open_shift') : error.message;
        return toast({ variant: 'destructive', title: ft('error'), description: desc });
      }
      savedExpenseId = ins?.id || null;
    }

    const syntheticExp = {
      id: savedExpenseId,
      expense_date: payModal.date,
      amount: amt,
      method_id: payModal.method_id || null,
      employee_id: emp.id,
      employee_name: emp.name,
      period_key: periodKey,
      notes: payModal.notes.trim() || null,
      receipt_meta: receiptMeta,
    };
    const doc = buildSalaryReceiptDoc({
      restaurant,
      employee: emp,
      expense: syntheticExp,
      methodName: methodName(payModal.method_id),
      lang,
    });

    let emailResult = null;
    if (sendEmail && emp.email) {
      emailResult = await sendSalaryReceiptEmailDirect(doc);
    }

    setSaving(false);
    setPayModal(null);
    emitFixedChanged();
    await load();

    if (emailResult?.ok) {
      toast({ title: ft('fx_pay_saved'), description: `Email enviado a ${emp.email}` });
    } else {
      toast({
        title: ft('fx_pay_saved'),
        description: emailResult ? `No se pudo enviar el email (${emailResult.error})` : undefined,
      });
      setPrintDoc(doc);
    }
  };

  const openReceiptForEmployee = (emp) => {
    const info = empEvaluations.get(emp.id);
    const exp = info?.evalItem?.paidExpense || info?.latestExp || null;
    const calc = info?.calc || calculateEmployeeSalaryForPeriod(emp, today.slice(0, 7));

    const syntheticExp = exp
      ? {
          ...exp,
          receipt_meta: exp.receipt_meta || {
            periodKey: exp.period_key || today.slice(0, 7),
            accruedYm: calc.accruedYm,
            baseSalary: Number(emp.monthly_salary || exp.amount),
            workedDays: calc.workedDays,
            totalDays: calc.totalDays,
            isProportional: calc.isProportional && Math.abs(Number(exp.amount) - calc.baseSalary) > 0.01,
          },
        }
      : {
          expense_date: today,
          amount: calc.isProportional && calc.amount > 0 ? calc.amount : Number(emp.monthly_salary || 0),
          employee_id: emp.id,
          employee_name: emp.name,
          period_key: info?.evalItem?.periodKey || today.slice(0, 7),
          receipt_meta: {
            periodKey: info?.evalItem?.periodKey || today.slice(0, 7),
            accruedYm: calc.accruedYm,
            baseSalary: calc.baseSalary,
            workedDays: calc.workedDays,
            totalDays: calc.totalDays,
            isProportional: calc.isProportional,
          },
        };

    setPrintDoc(buildSalaryReceiptDoc({
      restaurant,
      employee: emp,
      expense: syntheticExp,
      methodName: exp ? methodName(exp.method_id) : '',
      lang,
    }));
  };

  // Preview de fecha y sueldo proporcional en el formulario
  const formPreview = useMemo(() => {
    if (!form) return null;
    const rule = form.pay_rule_type === 'business_day' ? 'business_day' : 'fixed_day';
    const day = Math.min(31, Math.max(1, parseInt(form.pay_day || 5, 10) || 5));
    const [y, m] = today.split('-').map(Number);
    const nextPayDate = dueDateForRule(y, m, day, rule);
    const calc = calculateEmployeeSalaryForPeriod({
      monthly_salary: Number(String(form.monthly_salary).replace(',', '.')) || 0,
      start_date: form.start_date || '',
      pay_rule_type: rule,
      pay_day: day,
    }, today.slice(0, 7));
    return { nextPayDate, calc };
  }, [form, today]);

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-orange-500" /></div>;

  const active = list.filter((e) => e.is_active);
  const payroll = active.reduce((a, e) => a + Number(e.monthly_salary || 0), 0);

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl shadow-sm p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Briefcase className="w-5 h-5 text-orange-600" />
            <h3 className="font-bold text-slate-900">{ft('emp_title')} ({active.length})</h3>
          </div>
          <Button onClick={() => setForm({ ...EMPTY })} className="bg-orange-600 hover:bg-orange-700 text-white">
            <UserPlus className="w-4 h-4 mr-1" />{ft('emp_add')}
          </Button>
        </div>
        <p className="text-xs text-slate-500">{ft('emp_hint')} {ft('emp_sync_notice')}</p>

        {urgentEmployees.length > 0 && (
          <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-sm text-amber-900">
            <div className="flex items-center gap-2 font-semibold">
              <CalendarClock className="w-4 h-4 text-amber-700 shrink-0" />
              <span>{ft('emp_alert_banner')} ({urgentEmployees.length}): {urgentEmployees.map((e) => e.name).join(', ')}</span>
            </div>
          </div>
        )}

        {list.length > 0 && (
          <div className="bg-orange-50 border border-orange-100 rounded-xl px-4 py-3 flex justify-between items-center text-sm">
            <span className="font-semibold text-orange-900">{ft('emp_payroll')}</span>
            <span className="font-bold text-orange-900">{money(payroll)}</span>
          </div>
        )}

        {form && (
          <div className="border rounded-xl p-4 space-y-3 bg-slate-50">
            <h4 className="font-bold text-slate-800">{form.id ? ft('emp_edit') : ft('emp_add')}</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-sm text-slate-600 space-y-1 block">{ft('emp_name')}
                <Input value={form.name} maxLength={80} onChange={(e) => set('name', e.target.value)} className="bg-white text-slate-900" />
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('emp_position')}
                <Input value={form.position} maxLength={80} onChange={(e) => set('position', e.target.value)} className="bg-white text-slate-900" />
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('emp_phone')}
                <Input value={form.phone} maxLength={40} inputMode="tel" onChange={(e) => set('phone', e.target.value)} className="bg-white text-slate-900" />
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('emp_email')}
                <Input type="email" value={form.email} maxLength={120} placeholder="empleado@correo.com" onChange={(e) => set('email', e.target.value)} className="bg-white text-slate-900" />
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('emp_document')}
                <Input value={form.document_id} maxLength={40} onChange={(e) => set('document_id', e.target.value)} className="bg-white text-slate-900" />
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('emp_start')}
                <Input type="date" value={form.start_date} onChange={(e) => set('start_date', e.target.value)} className="bg-white text-slate-900" />
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('emp_salary')}
                <Input type="number" inputMode="decimal" min="0" step="0.01" value={form.monthly_salary} onChange={(e) => set('monthly_salary', e.target.value)} className="bg-white text-slate-900" />
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('emp_pay_rule')}
                <select value={form.pay_rule_type} onChange={(e) => set('pay_rule_type', e.target.value)}
                  className="w-full h-10 px-3 border rounded-md bg-white text-slate-900 text-sm">
                  <option value="fixed_day">{ft('emp_rule_fixed_day')}</option>
                  <option value="business_day">{ft('emp_rule_business_day')}</option>
                </select>
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">
                {form.pay_rule_type === 'business_day' ? ft('emp_pay_day_business') : ft('emp_pay_day_fixed')}
                <Input
                  type="number"
                  min="1"
                  max={form.pay_rule_type === 'business_day' ? 23 : 31}
                  value={form.pay_day}
                  onChange={(e) => set('pay_day', e.target.value)}
                  className="bg-white text-slate-900"
                />
              </label>
            </div>
            {formPreview && (
              <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-700 space-y-1">
                <p className="flex items-center gap-1.5 font-medium">
                  <CalendarClock className="w-3.5 h-3.5 text-orange-600" />
                  <span>{ft('emp_next_pay')}: <strong>{fmtDmy(formPreview.nextPayDate)}</strong></span>
                </p>
                {formPreview.calc.isProportional && formPreview.calc.baseSalary > 0 && (
                  <p className="text-amber-800 font-semibold">
                    {ft('emp_prop_preview')
                      .replace('{ym}', formatYmLabel(formPreview.calc.accruedYm, lang))
                      .replace('{w}', formPreview.calc.workedDays)
                      .replace('{t}', formPreview.calc.totalDays)
                      .replace('{amt}', money(formPreview.calc.amount))}
                  </p>
                )}
                {formPreview.calc.notStartedYet && formPreview.calc.startMonthPreview && formPreview.calc.baseSalary > 0 && (
                  <p className="text-blue-800 font-semibold">
                    {ft('emp_prop_preview')
                      .replace('{ym}', formatYmLabel(formPreview.calc.startMonthPreview.ym, lang))
                      .replace('{w}', formPreview.calc.startMonthPreview.workedDays)
                      .replace('{t}', formPreview.calc.startMonthPreview.totalDays)
                      .replace('{amt}', money(formPreview.calc.startMonthPreview.amount))}
                  </p>
                )}
              </div>
            )}
            <label className="text-sm text-slate-600 space-y-1 block">{ft('emp_notes')}
              <textarea value={form.notes} maxLength={1000} rows={3} onChange={(e) => set('notes', e.target.value)}
                className="w-full px-3 py-2 border rounded-md bg-white text-slate-900 text-sm" />
            </label>
            <div className="flex gap-2">
              <Button onClick={save} disabled={saving} className="bg-slate-900 text-white">{saving ? ft('saving') : ft('save')}</Button>
              <Button variant="outline" onClick={() => setForm(null)}>{ft('cancel')}</Button>
            </div>
          </div>
        )}

        {list.length === 0 ? <p className="text-sm text-slate-500">{ft('emp_none')}</p> : (
          <div className="space-y-2">
            {list.map((emp) => {
              const info = empEvaluations.get(emp.id);
              const evalItem = info?.evalItem;
              const calc = info?.calc;
              const payRule = emp.pay_rule_type === 'business_day' ? 'business_day' : 'fixed_day';
              const payDay = emp.pay_day || 5;
              const ruleLabel = (payRule === 'business_day'
                ? ft('emp_pay_schedule_business')
                : ft('emp_pay_schedule_fixed')
              ).replace('{d}', payDay);

              return (
                <div key={emp.id} className={`border rounded-xl p-3 space-y-2 ${emp.is_active ? '' : 'opacity-60 bg-slate-50'}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900">{emp.name}</span>
                        {emp.position && <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{emp.position}</span>}
                        {!emp.is_active && <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">{ft('emp_inactive')}</span>}
                        {emp.is_active && Number(emp.monthly_salary) > 0 && evalItem && (
                          <FixedDueStatusBadge item={evalItem} ft={ft} />
                        )}
                      </div>
                      <p className="text-sm text-slate-600">
                        {ft('emp_salary')}: <span className="font-semibold text-slate-900">{money(emp.monthly_salary)}</span>
                        {Number(emp.monthly_salary) > 0 ? ` · ${ruleLabel}` : ''}
                        {emp.phone ? ` · ${emp.phone}` : ''}
                        {emp.email ? ` · ${emp.email}` : ''}
                        {emp.document_id ? ` · ${emp.document_id}` : ''}
                        {emp.start_date ? ` · ${ft('emp_since')} ${fmtDmy(emp.start_date)}` : ''}
                      </p>
                      {emp.is_active && calc?.isProportional && evalItem?.status !== 'paid' && (
                        <p className="text-xs text-amber-800 font-semibold flex items-center gap-1">
                          <Info className="w-3.5 h-3.5 shrink-0" />
                          {ft('emp_prop_preview')
                            .replace('{ym}', formatYmLabel(calc.accruedYm, lang))
                            .replace('{w}', calc.workedDays)
                            .replace('{t}', calc.totalDays)
                            .replace('{amt}', money(calc.amount))}
                        </p>
                      )}
                      {emp.notes && <p className="text-xs text-slate-500 whitespace-pre-line">{emp.notes}</p>}
                      {evalItem?.status === 'paid' && evalItem?.paidExpense && (
                        <p className="text-xs text-green-700 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {ft('emp_paid')}: {money(evalItem.paidExpense.amount)} ({fmtDmy(evalItem.paidExpense.expense_date)})
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5 shrink-0">
                      {emp.is_active && Number(emp.monthly_salary) > 0 && evalItem?.status !== 'paid' && (
                        <Button size="sm" onClick={() => openPayDialog(emp)} className="h-8 bg-orange-600 hover:bg-orange-700 text-white">
                          <DollarSign className="w-3.5 h-3.5 mr-1" />{ft('emp_pay_now')}
                        </Button>
                      )}
                      {Number(emp.monthly_salary) > 0 && (
                        <Button size="sm" variant="outline" className="h-8 text-slate-700 bg-white" onClick={() => openReceiptForEmployee(emp)}>
                          {emp.email ? <Mail className="w-3.5 h-3.5 mr-1 text-orange-600" /> : <Printer className="w-3.5 h-3.5 mr-1" />}
                          {ft('emp_print_receipt')}
                        </Button>
                      )}
                      <Button size="sm" variant="outline" className="h-8" onClick={() => openEdit(emp)}>
                        <Pencil className="w-3.5 h-3.5 mr-1" />{ft('edit')}
                      </Button>
                      <Button size="sm" variant="ghost" className="h-8" onClick={() => toggleActive(emp)}>
                        {emp.is_active ? <><UserX className="w-3.5 h-3.5 mr-1" />{ft('emp_deactivate')}</> : <><UserCheck className="w-3.5 h-3.5 mr-1" />{ft('emp_reactivate')}</>}
                      </Button>
                      <Button size="sm" variant="ghost" className="h-8 text-red-600 hover:bg-red-50" onClick={() => remove(emp)}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal para pagar sueldo del empleado */}
      <Dialog open={!!payModal} onOpenChange={(o) => { if (!o) setPayModal(null); }}>
        <DialogContent className="sm:max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="text-slate-900">{ft('emp_pay_now')}</DialogTitle>
          </DialogHeader>
          {payModal && (
            <div className="space-y-3">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                <p className="font-bold text-slate-900">{payModal.emp.name}</p>
                <p className="text-xs text-slate-500">
                  {payModal.emp.position ? `${payModal.emp.position} · ` : ''}{ft('fx_due_label')} {fmtDmy(payModal.dueDate)}
                </p>
              </div>
              {payModal.calc && payModal.calc.isProportional && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2 text-xs text-amber-900">
                  <p>
                    {ft('emp_prop_box')
                      .replace('{ym}', formatYmLabel(payModal.calc.accruedYm, lang))
                      .replace('{start}', fmtDmy(payModal.emp.start_date))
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
                      .replace('{start}', fmtDmy(payModal.emp.start_date))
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
              {payModal.emp.email && (
                <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-300 bg-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!payModal.sendEmail}
                    onChange={(e) => setPayModal((m) => ({ ...m, sendEmail: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                  />
                  <span className="text-xs">
                    <span className="font-semibold text-slate-800 block">{ft('emp_send_receipt_email')}</span>
                    <span className="text-slate-500">{payModal.emp.email}</span>
                  </span>
                </label>
              )}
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

export default AdminEmployees;
