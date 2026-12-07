import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useFinT } from '@/lib/financeI18n';

const money = (n) => `$${Number(n || 0).toFixed(2)}`;
const CHANNELS = ['salon', 'delivery', 'counter'];

// Ingresos cargados a mano: ventas anotadas en papel (por ejemplo, si se cortó la luz o internet) u otros ingresos.
// Suman al resultado de la Caja pero quedan separados de los cobros del sistema.
const CashIncomes = ({ restaurant, incomes, methods, defaultDate, onChanged }) => {
  const { toast } = useToast();
  const ft = useFinT();
  const { user } = useAuth();
  const isOwner = !user?.app_metadata?.staff;
  const { getDateRangeForDay, toInputDateTime, formatDateTime } = useSettings();
  const rid = restaurant?.id;
  const nowTime = () => toInputDateTime(new Date().toISOString()).slice(11, 16) || '12:00';
  const blank = () => ({ kind: 'paper_sale', channel: 'salon', date: defaultDate, time: nowTime(), amount: '', method_id: '', description: '' });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const openForm = () => { setForm(blank()); setOpen(true); };

  const save = async () => {
    const amount = Number(String(form.amount).replace(',', '.'));
    if (!form.date || !form.method_id || !(amount > 0)) return toast({ variant: 'destructive', title: ft('error'), description: ft('inc_need') });
    // Fecha y hora en la zona horaria del local: medianoche local del día + la hora elegida
    const [hh, mm] = (form.time || '12:00').split(':').map(Number);
    const occurred = new Date(Date.parse(getDateRangeForDay(form.date).start) + ((hh || 0) * 60 + (mm || 0)) * 60000).toISOString();
    setSaving(true);
    const { error } = await supabase.from('cash_incomes').insert({
      restaurant_id: rid,
      occurred_at: occurred,
      kind: form.kind,
      channel: form.channel,
      method_id: form.method_id,
      amount,
      description: form.description.trim() || null,
    });
    setSaving(false);
    if (error) return toast({ variant: 'destructive', title: ft('error'), description: error.message });
    toast({ title: ft('saved') });
    setOpen(false);
    onChanged?.();
  };

  const remove = async (x) => {
    if (!window.confirm(ft('inc_confirm_delete'))) return;
    const { error } = await supabase.from('cash_incomes').delete().eq('id', x.id).eq('restaurant_id', rid);
    if (error) return toast({ variant: 'destructive', title: ft('error'), description: error.message });
    onChanged?.();
  };

  const total = incomes.reduce((a, x) => a + Number(x.amount || 0), 0);
  const methodName = (id) => methods.find((m) => m.id === id)?.name;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl shadow-sm p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-slate-900">{ft('sec_incomes')}</h3>
            <p className="text-sm text-slate-500">{ft('inc_total')}: <span className="font-bold text-green-700">{money(total)}</span></p>
          </div>
          {!open && <Button onClick={openForm} className="bg-orange-600 hover:bg-orange-700 text-white"><Plus className="w-4 h-4 mr-1" />{ft('inc_new')}</Button>}
        </div>
        <p className="text-xs text-slate-500">{ft('inc_hint')}</p>

        {open && (
          <div className="border rounded-xl p-4 space-y-3 bg-slate-50">
            <h4 className="font-bold text-slate-800">{ft('inc_new')}</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-sm text-slate-600 space-y-1 block">{ft('inc_kind')}
                <select value={form.kind} onChange={(e) => set('kind', e.target.value)} className="w-full h-10 px-3 border rounded-md bg-white text-slate-900 text-sm">
                  <option value="paper_sale">{ft('inc_paper')}</option>
                  <option value="other_income">{ft('inc_other')}</option>
                </select>
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('inc_channel')}
                <select value={form.channel} onChange={(e) => set('channel', e.target.value)} className="w-full h-10 px-3 border rounded-md bg-white text-slate-900 text-sm">
                  {CHANNELS.map((c) => <option key={c} value={c}>{ft(`ch_${c}`)}</option>)}
                </select>
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('inc_when')}
                <div className="flex gap-2">
                  <Input type="date" value={form.date} onChange={(e) => set('date', e.target.value)} className="bg-white text-slate-900" />
                  <Input type="time" value={form.time} onChange={(e) => set('time', e.target.value)} className="bg-white text-slate-900 max-w-[120px]" />
                </div>
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('inc_amount')}
                <Input type="number" inputMode="decimal" min="0" step="0.01" value={form.amount} onChange={(e) => set('amount', e.target.value)} className="bg-white text-slate-900" />
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('inc_method')}
                <select value={form.method_id} onChange={(e) => set('method_id', e.target.value)} className="w-full h-10 px-3 border rounded-md bg-white text-slate-900 text-sm">
                  <option value="">—</option>
                  {methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
              <label className="text-sm text-slate-600 space-y-1 block">{ft('inc_description')}
                <Input value={form.description} maxLength={200} onChange={(e) => set('description', e.target.value)} className="bg-white text-slate-900" />
              </label>
            </div>
            <div className="flex gap-2">
              <Button onClick={save} disabled={saving} className="bg-slate-900 text-white">{saving ? ft('saving') : ft('save')}</Button>
              <Button variant="outline" onClick={() => setOpen(false)}>{ft('cancel')}</Button>
            </div>
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
        {incomes.length === 0 ? (
          <div className="p-8 text-center text-slate-400">{ft('inc_none')}</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {incomes.map((x) => (
              <div key={x.id} className="p-4 flex items-start justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-bold text-slate-900">
                    {x.kind === 'other_income' ? ft('inc_other') : ft('inc_paper')} · {ft(`ch_${x.channel}`)}
                  </p>
                  <p className="text-slate-500 text-xs">
                    {formatDateTime(x.occurred_at)}{methodName(x.method_id) ? ` · ${methodName(x.method_id)}` : ''}{x.created_by_name ? ` · ${ft('inc_by')}: ${x.created_by_name}` : ''}
                  </p>
                  {x.description && <p className="text-slate-600 mt-0.5">{x.description}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-bold text-green-700">+{money(x.amount)}</span>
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
    </div>
  );
};

export default CashIncomes;
