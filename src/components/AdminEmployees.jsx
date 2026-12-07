import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, UserPlus, Pencil, UserX, UserCheck, Trash2, Briefcase, CheckCircle2, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { useFinT } from '@/lib/financeI18n';
import { useReconnectRefresh } from '@/hooks/useReconnectRefresh';

const EMPTY = { name: '', position: '', phone: '', document_id: '', start_date: '', monthly_salary: '', notes: '' };
const money = (n) => `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Empleados del negocio: datos de personal y sueldo mensual. Es independiente de "Mozos" (usuarios con PIN del salón).
// El sueldo mensual se usa para completar el monto al cargar un gasto de tipo "Sueldo de empleado" en la Caja.
const AdminEmployees = ({ restaurant }) => {
  const { toast } = useToast();
  const ft = useFinT();
  const { getCurrentDateLocal } = useSettings();
  const rid = restaurant?.id;
  const [list, setList] = useState([]);
  const [paidIds, setPaidIds] = useState(new Set());   // empleados con sueldo cargado este mes
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);              // null = cerrado; { id?, ...campos }
  const [saving, setSaving] = useState(false);

  const fail = useCallback((err) => {
    toast({ variant: 'destructive', title: ft('error'), description: err?.message || String(err) });
  }, [toast, ft]);

  const load = useCallback(async () => {
    if (!rid) return;
    const monthStart = `${getCurrentDateLocal().slice(0, 7)}-01`;
    const [e, p] = await Promise.all([
      supabase.from('employees').select('*').eq('restaurant_id', rid).order('is_active', { ascending: false }).order('name'),
      supabase.from('cash_expenses').select('employee_id').eq('restaurant_id', rid).eq('category', 'salary').gte('expense_date', monthStart).not('employee_id', 'is', null),
    ]);
    if (e.error) fail(e.error);
    setList(e.data || []);
    setPaidIds(new Set((p.data || []).map((x) => x.employee_id)));
    setLoading(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rid, fail]);

  useEffect(() => { load(); }, [load]);
  useReconnectRefresh(load);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const openEdit = (emp) => setForm({
    id: emp.id, name: emp.name || '', position: emp.position || '', phone: emp.phone || '', document_id: emp.document_id || '',
    start_date: emp.start_date || '', monthly_salary: String(emp.monthly_salary ?? ''), notes: emp.notes || '',
  });

  const save = async () => {
    const name = form.name.trim();
    if (!name) return toast({ variant: 'destructive', title: ft('error'), description: ft('emp_need_name') });
    const salary = Number(String(form.monthly_salary).replace(',', '.')) || 0;
    const row = {
      name,
      position: form.position.trim() || null,
      phone: form.phone.trim() || null,
      document_id: form.document_id.trim() || null,
      start_date: form.start_date || null,
      monthly_salary: salary < 0 ? 0 : salary,
      notes: form.notes.trim() || null,
    };
    setSaving(true);
    const res = form.id
      ? await supabase.from('employees').update(row).eq('id', form.id).eq('restaurant_id', rid)
      : await supabase.from('employees').insert({ ...row, restaurant_id: rid, is_active: true });
    setSaving(false);
    if (res.error) return fail(res.error);
    toast({ title: ft('saved') });
    setForm(null);
    load();
  };

  const toggleActive = async (emp) => {
    const { error } = await supabase.from('employees').update({ is_active: !emp.is_active }).eq('id', emp.id).eq('restaurant_id', rid);
    if (error) return fail(error);
    load();
  };

  const remove = async (emp) => {
    if (!window.confirm(ft('emp_confirm_delete'))) return;
    const { error } = await supabase.from('employees').delete().eq('id', emp.id).eq('restaurant_id', rid);
    if (error) return fail(error);
    load();
  };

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
        <p className="text-xs text-slate-500">{ft('emp_hint')}</p>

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
              <label className="text-sm text-slate-600 space-y-1 block">{ft('emp_document')}
                <Input value={form.document_id} maxLength={40} onChange={(e) => set('document_id', e.target.value)} className="bg-white text-slate-900" />
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('emp_start')}
                <Input type="date" value={form.start_date} onChange={(e) => set('start_date', e.target.value)} className="bg-white text-slate-900" />
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('emp_salary')}
                <Input type="number" inputMode="decimal" min="0" step="0.01" value={form.monthly_salary} onChange={(e) => set('monthly_salary', e.target.value)} className="bg-white text-slate-900" />
              </label>
            </div>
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
            {list.map((emp) => (
              <div key={emp.id} className={`border rounded-xl p-3 space-y-2 ${emp.is_active ? '' : 'opacity-60 bg-slate-50'}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">{emp.name}</span>
                      {emp.position && <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{emp.position}</span>}
                      {!emp.is_active && <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">{ft('emp_inactive')}</span>}
                    </div>
                    <p className="text-sm text-slate-600 mt-0.5">
                      {ft('emp_salary')}: <span className="font-semibold text-slate-900">{money(emp.monthly_salary)}</span>
                      {emp.phone ? ` · ${emp.phone}` : ''}{emp.document_id ? ` · ${emp.document_id}` : ''}
                      {emp.start_date ? ` · ${ft('emp_since')} ${emp.start_date}` : ''}
                    </p>
                    {emp.notes && <p className="text-xs text-slate-500 mt-1 whitespace-pre-line">{emp.notes}</p>}
                    {emp.is_active && Number(emp.monthly_salary) > 0 && (
                      paidIds.has(emp.id)
                        ? <p className="text-xs text-green-700 mt-1 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" />{ft('emp_paid')}</p>
                        : <p className="text-xs text-amber-700 mt-1 flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{ft('emp_unpaid')}</p>
                    )}
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <Button size="sm" variant="outline" className="h-8" onClick={() => openEdit(emp)}><Pencil className="w-3.5 h-3.5 mr-1" />{ft('edit')}</Button>
                    <Button size="sm" variant="ghost" className="h-8" onClick={() => toggleActive(emp)}>
                      {emp.is_active ? <><UserX className="w-3.5 h-3.5 mr-1" />{ft('emp_deactivate')}</> : <><UserCheck className="w-3.5 h-3.5 mr-1" />{ft('emp_reactivate')}</>}
                    </Button>
                    <Button size="sm" variant="ghost" className="h-8 text-red-600 hover:bg-red-50" onClick={() => remove(emp)}><Trash2 className="w-3.5 h-3.5" /></Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminEmployees;
