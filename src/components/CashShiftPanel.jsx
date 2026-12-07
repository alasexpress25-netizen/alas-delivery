import React, { useState, useEffect, useCallback } from 'react';
import { ArrowDownCircle, ArrowUpCircle, Lock, Unlock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { useShiftT } from '@/lib/cashShiftI18n';
import { useReconnectRefresh } from '@/hooks/useReconnectRefresh';

const money = (n) => `$${Number(n || 0).toFixed(2)}`;
const toNum = (v) => Number(String(v).replace(',', '.'));

// Fase 3.2: turno de caja abierto, retiros e ingresos de efectivo.
// Las reglas (un solo turno abierto, permisos, montos) las valida el servidor con cash_open_shift y cash_add_movement.
// El cierre con efectivo contado y diferencia llega en la etapa 3.5.
const CashShiftPanel = ({ restaurant }) => {
  const st = useShiftT();
  const { toast } = useToast();
  const { formatDateTime } = useSettings();
  const rid = restaurant?.id;
  const [loading, setLoading] = useState(true);
  const [shift, setShift] = useState(null);
  const [movements, setMovements] = useState([]);
  const [openingAmount, setOpeningAmount] = useState('');
  const [form, setForm] = useState(null); // { kind: 'withdrawal' | 'deposit', amount, reason }
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!rid) return;
    const { data: s } = await supabase.from('cash_shifts').select('*')
      .eq('restaurant_id', rid).is('closed_at', null).maybeSingle();
    setShift(s || null);
    if (s) {
      const { data: m } = await supabase.from('cash_movements').select('*')
        .eq('shift_id', s.id).order('created_at', { ascending: false });
      setMovements(m || []);
    } else {
      setMovements([]);
    }
    setLoading(false);
  }, [rid]);

  useEffect(() => { load(); }, [load]);
  useReconnectRefresh(load);
  // Respaldo: si otro cajero abre o registra algo, se ve en menos de 30 s
  useEffect(() => {
    if (!rid) return undefined;
    const i = setInterval(load, 30000);
    return () => clearInterval(i);
  }, [rid, load]);

  const fail = (code) => toast({ variant: 'destructive', title: st('err_generic'), description: st(`err_${code}`) });

  const openShift = async () => {
    const amount = toNum(openingAmount === '' ? 0 : openingAmount);
    if (!Number.isFinite(amount) || amount < 0) return fail('invalid_amount');
    setSaving(true);
    const { data, error } = await supabase.rpc('cash_open_shift', { p_restaurant_id: rid, p_opening_amount: amount });
    setSaving(false);
    if (error) return toast({ variant: 'destructive', title: st('err_generic'), description: error.message });
    if (!data?.ok) { if (data?.code === 'already_open') load(); return fail(data?.code || 'generic'); }
    toast({ title: st('shift_opened') });
    setOpeningAmount('');
    load();
  };

  const saveMovement = async () => {
    const amount = toNum(form.amount);
    if (!(amount > 0)) return toast({ variant: 'destructive', title: st('err_generic'), description: st('err_need_amount') });
    if (!form.reason.trim()) return fail('invalid_reason');
    setSaving(true);
    const { data, error } = await supabase.rpc('cash_add_movement', {
      p_restaurant_id: rid, p_kind: form.kind, p_amount: amount, p_reason: form.reason.trim(),
    });
    setSaving(false);
    if (error) return toast({ variant: 'destructive', title: st('err_generic'), description: error.message });
    if (!data?.ok) { if (data?.code === 'no_open_shift') load(); return fail(data?.code || 'generic'); }
    toast({ title: st('mov_saved') });
    setForm(null);
    load();
  };

  if (loading) return null;

  // Sin turno abierto: aviso y apertura
  if (!shift) {
    return (
      <div className="bg-amber-50 border border-amber-300 rounded-2xl p-5 space-y-3">
        <div className="flex items-start gap-3">
          <Lock className="w-5 h-5 text-amber-700 mt-0.5 shrink-0" />
          <div>
            <h3 className="font-bold text-amber-900">{st('shift_none_title')}</h3>
            <p className="text-sm text-amber-800">{st('shift_none_hint')}</p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1 max-w-xs">
            <label className="text-xs font-semibold text-amber-900">{st('shift_opening')}</label>
            <Input type="text" inputMode="decimal" value={openingAmount} placeholder="0.00"
              onChange={(e) => setOpeningAmount(e.target.value)} className="bg-white text-slate-900" />
          </div>
          <Button onClick={openShift} disabled={saving} className="bg-amber-600 hover:bg-amber-700 text-white">
            <Unlock className="w-4 h-4 mr-2" />{st('shift_open_btn')}
          </Button>
        </div>
      </div>
    );
  }

  const sum = (k) => movements.filter((m) => m.kind === k).reduce((a, m) => a + Number(m.amount || 0), 0);

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-emerald-200 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-900 flex items-center gap-2">
            <Unlock className="w-5 h-5 text-emerald-600" />{st('shift_title')}
          </h3>
          <p className="text-xs text-slate-500">
            {st('shift_open_since')} {formatDateTime(shift.opened_at)}{shift.opened_by_name ? ` ${st('shift_by')} ${shift.opened_by_name}` : ''}
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setForm({ kind: 'withdrawal', amount: '', reason: '' })}>
            <ArrowUpCircle className="w-4 h-4 mr-1 text-red-600" />{st('mov_new_withdrawal')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setForm({ kind: 'deposit', amount: '', reason: '' })}>
            <ArrowDownCircle className="w-4 h-4 mr-1 text-emerald-600" />{st('mov_new_deposit')}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3 text-sm">
        <div className="bg-slate-50 rounded-xl p-3"><p className="text-xs text-slate-500">{st('shift_initial')}</p><p className="font-bold truncate">{money(shift.opening_amount)}</p></div>
        <div className="bg-red-50 rounded-xl p-3"><p className="text-xs text-red-700">{st('shift_withdrawals')}</p><p className="font-bold text-red-800 truncate">-{money(sum('withdrawal'))}</p></div>
        <div className="bg-emerald-50 rounded-xl p-3"><p className="text-xs text-emerald-700">{st('shift_deposits')}</p><p className="font-bold text-emerald-800 truncate">{money(sum('deposit'))}</p></div>
      </div>

      {form && (
        <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50">
          <h4 className="font-bold text-sm text-slate-800">{st(form.kind === 'withdrawal' ? 'mov_new_withdrawal' : 'mov_new_deposit')}</h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-600">{st('mov_amount')}</label>
              <Input type="text" inputMode="decimal" value={form.amount} placeholder="0.00" autoFocus
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} className="bg-white text-slate-900" />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold text-slate-600">{st('mov_reason')}</label>
              <Input type="text" value={form.reason} maxLength={200} placeholder={st('mov_reason_ph')}
                onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} className="bg-white text-slate-900" />
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={saveMovement} disabled={saving} className="bg-blue-600 hover:bg-blue-700 text-white">{st('mov_save')}</Button>
            <Button size="sm" variant="ghost" onClick={() => setForm(null)} disabled={saving}>{st('mov_cancel')}</Button>
          </div>
        </div>
      )}

      <div>
        <h4 className="font-bold text-sm text-slate-700 mb-2">{st('mov_list')}</h4>
        {movements.length === 0 ? (
          <p className="text-sm text-slate-400">{st('mov_none')}</p>
        ) : (
          <div className="divide-y divide-slate-100 text-sm">
            {movements.map((m) => (
              <div key={m.id} className="py-2 flex justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-slate-800 truncate">
                    <span className={`font-semibold ${m.kind === 'withdrawal' ? 'text-red-700' : 'text-emerald-700'}`}>{st(`mov_${m.kind}`)}</span> · {m.reason}
                  </p>
                  <p className="text-xs text-slate-500">{formatDateTime(m.created_at)}{m.created_by_name ? ` · ${st('mov_by')}: ${m.created_by_name}` : ''}</p>
                </div>
                <span className={`font-bold whitespace-nowrap ${m.kind === 'withdrawal' ? 'text-red-700' : 'text-emerald-700'}`}>
                  {m.kind === 'withdrawal' ? '-' : '+'}{money(m.amount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default CashShiftPanel;
