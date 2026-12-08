import React, { useState } from 'react';
import { Plus, Trash2, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useFinT, EXPENSE_GROUPS } from '@/lib/financeI18n';
import { calculateEmployeeSalaryForPeriod, formatYmLabel } from '@/lib/fixedExpenses';
import { buildSalaryReceiptDoc } from '@/lib/printThermal';
import FixedExpenseSchedules from '@/components/FixedExpenseSchedules';
import PrintTicketDialog from '@/components/PrintTicketDialog';

const money = (n) => `$${Number(n || 0).toFixed(2)}`;

// Gastos del negocio (alquiler, internet, sueldos, servicios, impuestos y otros) dentro de la Caja.
// Los datos los carga y los lee AdminCashbox; este componente solo dibuja el formulario y la lista.
const CashExpenses = ({ restaurant, expenses, employees, methods, schedules = [], fixedPaidRows = [], defaultDate, onChanged, hasInventory, hasOpenShift = false }) => {
  const { toast } = useToast();
  const ft = useFinT();
  const { lang } = useSettings();
  const { user } = useAuth();
  const isOwner = !user?.app_metadata?.staff;
  const rid = restaurant?.id;
  const blank = () => ({ date: defaultDate, category: 'rent', employee_id: '', amount: '', description: '', method_id: '', notes: '', fromCashShift: false, propInfo: null });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [printDoc, setPrintDoc] = useState(null);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const findEmp = (id) => employees.find((e) => e.id === id) || null;
  const empName = (id) => findEmp(id)?.name || '';

  const openForm = () => { setForm(blank()); setOpen(true); };

  // Al elegir el empleado de un sueldo se completa con su sueldo (o proporcional si corresponde)
  const pickEmployee = (id) => {
    const emp = findEmp(id);
    if (!emp) {
      setForm((f) => ({ ...f, employee_id: id, propInfo: null }));
      return;
    }
    const ym = (form.date || defaultDate || '').slice(0, 7);
    const calc = calculateEmployeeSalaryForPeriod(emp, ym);
    const suggested = calc.isProportional && calc.amount > 0 ? calc.amount : Number(emp.monthly_salary || 0);
    setForm((f) => ({
      ...f,
      employee_id: id,
      amount: suggested > 0 ? String(suggested) : f.amount,
      propInfo: calc,
    }));
  };

  const save = async () => {
    const amount = Number(String(form.amount).replace(',', '.'));
    if (!form.date || !form.category || !(amount > 0)) return toast({ variant: 'destructive', title: ft('error'), description: ft('exp_need') });
    if (form.category === 'salary' && !form.employee_id) return toast({ variant: 'destructive', title: ft('error'), description: ft('exp_need_employee') });
    const isSalary = form.category === 'salary';
    const emp = isSalary ? findEmp(form.employee_id) : null;
    const calc = emp ? (form.propInfo || calculateEmployeeSalaryForPeriod(emp, form.date.slice(0, 7))) : null;
    const receiptMeta = isSalary && emp ? {
      periodKey: form.date.slice(0, 7),
      accruedYm: calc?.accruedYm || form.date.slice(0, 7),
      baseSalary: Number(emp.monthly_salary || amount),
      workedDays: calc?.workedDays ?? null,
      totalDays: calc?.totalDays ?? null,
      isProportional: Boolean(calc && calc.isProportional && Math.abs(amount - calc.baseSalary) > 0.01),
      employeeName: emp.name,
      employeePosition: emp.position || null,
      employeeDocument: emp.document_id || null,
      employeeStartDate: emp.start_date || null,
    } : null;

    setSaving(true);
    const payload = {
      restaurant_id: rid,
      expense_date: form.date,
      category: form.category,
      amount,
      description: form.description.trim() || null,
      method_id: form.method_id || null,
      employee_id: isSalary ? form.employee_id : null,
      employee_name: isSalary ? empName(form.employee_id) : null,
      notes: form.notes.trim() || null,
      paid_from_cash_shift: !!form.fromCashShift,
    };
    let { error } = await supabase.from('cash_expenses').insert(
      receiptMeta ? { ...payload, receipt_meta: receiptMeta } : payload
    );
    if (error && receiptMeta && /receipt_meta/i.test(error.message || '')) {
      ({ error } = await supabase.from('cash_expenses').insert(payload));
    }
    setSaving(false);
    if (error) {
      const desc = /no_open_shift/.test(error.message || '') ? ft('exp_no_open_shift') : error.message;
      return toast({ variant: 'destructive', title: ft('error'), description: desc });
    }
    toast({ title: ft('saved') });
    setOpen(false);
    onChanged?.();
  };

  const remove = async (x) => {
    if (!window.confirm(ft('exp_confirm_delete'))) return;
    const { error } = await supabase.from('cash_expenses').delete().eq('id', x.id).eq('restaurant_id', rid);
    if (error) return toast({ variant: 'destructive', title: ft('error'), description: error.message });
    if (x.schedule_id) {
      try { window.dispatchEvent(new CustomEvent('alas:fixed-expenses-changed')); } catch { /* noop */ }
    }
    onChanged?.();
  };

  const total = expenses.reduce((a, x) => a + Number(x.amount || 0), 0);
  const byCategory = Object.values(expenses.reduce((acc, x) => {
    acc[x.category] = acc[x.category] || { category: x.category, total: 0, count: 0 };
    acc[x.category].total += Number(x.amount || 0); acc[x.category].count += 1;
    return acc;
  }, {})).sort((a, b) => b.total - a.total);
  const methodName = (id) => methods.find((m) => m.id === id)?.name;

  const openReceipt = (x) => {
    const emp = x.employee_id ? findEmp(x.employee_id) : null;
    setPrintDoc(buildSalaryReceiptDoc({
      restaurant,
      employee: emp,
      expense: x,
      methodName: methodName(x.method_id),
      lang,
    }));
  };

  return (
    <div className="space-y-4">
      {hasInventory && <p role="note" className="bg-amber-50 border border-amber-300 text-amber-900 rounded-xl p-3 text-sm font-medium">{ft('exp_inventory_warning')}</p>}
      <FixedExpenseSchedules
        restaurant={restaurant}
        schedules={schedules}
        paidRows={fixedPaidRows}
        methods={methods}
        employees={employees}
        hasOpenShift={hasOpenShift}
        onChanged={onChanged}
      />
      <div className="bg-white rounded-2xl shadow-sm p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-slate-900">{ft('sec_expenses')}</h3>
            <p className="text-sm text-slate-500">{ft('exp_total')}: <span className="font-bold text-red-600">{money(total)}</span></p>
          </div>
          {!open && <Button onClick={openForm} className="bg-orange-600 hover:bg-orange-700 text-white"><Plus className="w-4 h-4 mr-1" />{ft('exp_new')}</Button>}
        </div>

        {open && (
          <div className="border rounded-xl p-4 space-y-3 bg-slate-50">
            <h4 className="font-bold text-slate-800">{ft('exp_new')}</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-sm text-slate-600 space-y-1 block">{ft('exp_date')}
                <Input type="date" value={form.date} onChange={(e) => set('date', e.target.value)} className="bg-white text-slate-900" />
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('exp_category')}
                <select value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value, employee_id: '', propInfo: null }))}
                  className="w-full h-10 px-3 border rounded-md bg-white text-slate-900 text-sm">
                  {EXPENSE_GROUPS.map((g) => {
                    const cats = isOwner ? g.cats : g.cats.filter((c) => c !== 'salary');
                    if (cats.length === 0) return null;
                    return (
                      <optgroup key={g.key} label={ft(g.key)}>
                        {cats.map((c) => <option key={c} value={c}>{ft(`cat_${c}`)}</option>)}
                      </optgroup>
                    );
                  })}
                </select>
              </label>
              {form.category === 'salary' && (
                <label className="text-sm text-slate-600 space-y-1 block">{ft('exp_employee')}
                  <select value={form.employee_id} onChange={(e) => pickEmployee(e.target.value)}
                    className="w-full h-10 px-3 border rounded-md bg-white text-slate-900 text-sm">
                    <option value="">{ft('exp_pick_employee')}</option>
                    {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </label>
              )}
              <label className="text-sm text-slate-600 space-y-1 block">{ft('exp_amount')}
                <Input type="number" inputMode="decimal" min="0" step="0.01" value={form.amount} onChange={(e) => set('amount', e.target.value)} className="bg-white text-slate-900" />
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('exp_method')}
                <select value={form.method_id} onChange={(e) => set('method_id', e.target.value)}
                  className="w-full h-10 px-3 border rounded-md bg-white text-slate-900 text-sm">
                  <option value="">{ft('exp_no_method')}</option>
                  {methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('exp_description')}
                <Input value={form.description} maxLength={200} onChange={(e) => set('description', e.target.value)} className="bg-white text-slate-900" />
              </label>
            </div>
            {form.category === 'salary' && form.propInfo && form.propInfo.isProportional && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                <span>
                  {ft('emp_prop_preview')
                    .replace('{ym}', formatYmLabel(form.propInfo.accruedYm, lang))
                    .replace('{w}', form.propInfo.workedDays)
                    .replace('{t}', form.propInfo.totalDays)
                    .replace('{amt}', money(form.propInfo.amount))}
                </span>
                <Button type="button" size="sm" variant="outline" className="h-7 text-xs bg-white text-slate-900"
                  onClick={() => set('amount', String(form.propInfo.baseSalary))}>
                  {ft('emp_use_full').replace('{amt}', money(form.propInfo.baseSalary))}
                </Button>
              </div>
            )}
            <label className="text-sm text-slate-600 space-y-1 block">{ft('exp_notes')}
              <textarea value={form.notes} maxLength={500} rows={2} onChange={(e) => set('notes', e.target.value)}
                className="w-full px-3 py-2 border rounded-md bg-white text-slate-900 text-sm" />
            </label>
            <label className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer ${hasOpenShift ? 'bg-white border-slate-300' : 'bg-slate-100 border-slate-200 opacity-70'}`}>
              <input
                type="checkbox"
                checked={form.fromCashShift}
                disabled={!hasOpenShift}
                onChange={(e) => set('fromCashShift', e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
              />
              <span className="text-sm">
                <span className="font-semibold text-slate-800 block">{ft('exp_from_cash_shift')}</span>
                <span className="text-xs text-slate-500">{hasOpenShift ? ft('exp_from_cash_hint') : ft('exp_no_open_shift')}</span>
              </span>
            </label>
            <div className="flex gap-2">
              <Button onClick={save} disabled={saving} className="bg-slate-900 text-white">{saving ? ft('saving') : ft('save')}</Button>
              <Button variant="outline" onClick={() => setOpen(false)}>{ft('cancel')}</Button>
            </div>
          </div>
        )}
      </div>

      {byCategory.length > 0 && (
        <div className="bg-white rounded-2xl shadow-sm p-4">
          <h3 className="font-bold text-slate-700 text-sm mb-2">{ft('exp_by_category')}</h3>
          <div className="space-y-1">
            {byCategory.map((c) => (
              <div key={c.category} className="flex justify-between text-sm">
                <span className="text-slate-600">{ft(`cat_${c.category}`)} <span className="text-slate-400">({c.count})</span></span>
                <span className="font-medium text-slate-900">{money(c.total)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
        {expenses.length === 0 ? (
          <div className="p-8 text-center text-slate-400">{ft('exp_none')}</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {expenses.map((x) => (
              <div key={x.id} className="p-4 flex items-start justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                    <span>{ft(`cat_${x.category}`)}{x.employee_name ? ` · ${x.employee_name}` : ''}</span>
                    {x.paid_from_cash_shift && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[11px] font-semibold">
                        {ft('exp_from_cash_badge')}
                      </span>
                    )}
                    {x.schedule_id && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold">
                        {ft('fx_paid_badge')}
                      </span>
                    )}
                  </p>
                  <p className="text-slate-500 text-xs">
                    {x.expense_date}{methodName(x.method_id) ? ` · ${methodName(x.method_id)}` : ''}{x.created_by_name ? ` · ${x.created_by_name}` : ''}
                  </p>
                  {x.description && <p className="text-slate-600 mt-0.5">{x.description}</p>}
                  {x.notes && <p className="text-xs text-slate-400 mt-0.5 whitespace-pre-line">{x.notes}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {x.category === 'salary' && (
                    <Button size="sm" variant="outline" className="h-8 text-xs text-slate-700 bg-white" onClick={() => openReceipt(x)}>
                      <Printer className="w-3.5 h-3.5 mr-1" />{ft('emp_print_receipt')}
                    </Button>
                  )}
                  <span className="font-bold text-red-600">-{money(x.amount)}</span>
                  {isOwner && (
                    <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-slate-400 hover:text-red-600 hover:bg-red-50" onClick={() => remove(x)}>
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <PrintTicketDialog doc={printDoc} open={Boolean(printDoc)} onClose={() => setPrintDoc(null)} />
    </div>
  );
};

export default CashExpenses;
