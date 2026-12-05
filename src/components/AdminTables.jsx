import React, { useState, useEffect, useCallback } from 'react';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import { Loader2, Plus, Trash2, Users, CalendarPlus, Phone, Check, X, Armchair } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { useSettings } from '@/contexts/SettingsContext';
import { supabase } from '@/lib/customSupabaseClient';
import { useSalonT } from '@/lib/salonI18n';

const MAX_TABLE = 999;
const MAX_RANGE = 100;

// "5" -> [5]   "1-10" -> [1..10]   cualquier otra cosa -> null
export const parseTableInput = (raw) => {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{1,3})(?:\s*-\s*(\d{1,3}))?$/);
  if (!m) return null;
  const from = parseInt(m[1], 10);
  const to = m[2] ? parseInt(m[2], 10) : from;
  if (from < 1 || to < from || to > MAX_TABLE || to - from + 1 > MAX_RANGE) return null;
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
};

const STATUS_STYLE = {
  libre: 'bg-green-100 text-green-700',
  ocupada: 'bg-red-100 text-red-700',
  reservada: 'bg-amber-100 text-amber-700',
};
const RES_STYLE = {
  pendiente: 'bg-slate-100 text-slate-600',
  confirmada: 'bg-blue-100 text-blue-700',
  sentada: 'bg-green-100 text-green-700',
};
const RES_KEY = { pendiente: 'pending', confirmada: 'confirmed', sentada: 'seated' };

const emptyForm = { table_number: '', customer_name: '', phone: '', party_size: '', reserved_for: '', notes: '' };

const AdminTables = ({ restaurant, salonEnabled, onSalonEnabledChange }) => {
  const { toast } = useToast();
  const { lang } = useSettings();
  const st = useSalonT();
  const [tables, setTables] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tableInput, setTableInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const rid = restaurant?.id;

  const fail = useCallback((err) => {
    toast({ variant: 'destructive', title: st('error'), description: err?.message || String(err) });
  }, [toast, st]);

  const load = useCallback(async () => {
    if (!rid) return;
    const since = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
    const [tRes, rRes] = await Promise.all([
      supabase.from('tables').select('*').eq('restaurant_id', rid),
      supabase.from('reservations').select('*').eq('restaurant_id', rid)
        .in('status', ['pendiente', 'confirmada', 'sentada']).gte('reserved_for', since)
        .order('reserved_for', { ascending: true }).limit(100),
    ]);
    if (tRes.error) fail(tRes.error); else setTables((tRes.data || []).sort((a, b) => parseInt(a.table_number, 10) - parseInt(b.table_number, 10)));
    if (rRes.error) fail(rRes.error); else setReservations(rRes.data || []);
    setLoading(false);
  }, [rid, fail]);

  useEffect(() => { load(); }, [load]);

  // Si se corta internet o el equipo despierta, recarga mesas y reservas
  useReconnectRefresh(load);

  // Tiempo real: mesas y reservas (también las cambia el mozo y el cron del servidor)
  useEffect(() => {
    if (!rid) return undefined;
    const ch = supabase.channel(`admin_tables_${rid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tables', filter: `restaurant_id=eq.${rid}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reservations', filter: `restaurant_id=eq.${rid}` }, load)
      .subscribe(reconnectHandler(load));
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { supabase.removeChannel(ch); document.removeEventListener('visibilitychange', onVis); };
  }, [rid, load]);

  const toggleSalon = async () => {
    const next = !salonEnabled;
    const { error } = await supabase.from('restaurants').update({ salon_enabled: next }).eq('id', rid);
    if (error) return fail(error);
    onSalonEnabledChange?.(next);
  };

  const addTables = async () => {
    const nums = parseTableInput(tableInput);
    if (!nums) return toast({ variant: 'destructive', title: st('error'), description: st('bad_number') });
    setBusy(true);
    try {
      const have = new Set(tables.map((x) => String(x.table_number)));
      const fresh = nums.filter((n) => !have.has(String(n)));
      if (fresh.length) {
        const { error } = await supabase.from('tables').insert(
          fresh.map((n) => ({ restaurant_id: rid, table_number: String(n), is_active: true, status: 'libre' })));
        if (error) throw error;
      }
      // QR de cada mesa (el índice de qr_codes es parcial: se insertan solo las que faltan)
      const { data: qrs, error: qErr } = await supabase.from('qr_codes').select('table_number').eq('restaurant_id', rid).eq('type', 'table');
      if (qErr) throw qErr;
      const haveQr = new Set((qrs || []).map((q) => q.table_number));
      const missing = nums.filter((n) => !haveQr.has(n));
      if (missing.length) {
        const { error } = await supabase.from('qr_codes').insert(missing.map((n) => ({
          restaurant_id: rid, type: 'table', table_number: n, label: `${st('table')} ${n}`,
          description: st('qr_table_desc'), enabled: true })));
        if (error) throw error;
      }
      setTableInput('');
      toast({ title: st('created') });
      await load();
    } catch (err) { fail(err); } finally { setBusy(false); }
  };

  const patchTable = async (tb, patch) => {
    const { error } = await supabase.from('tables').update(patch).eq('id', tb.id).eq('restaurant_id', rid);
    if (error) return fail(error);
    setTables((prev) => prev.map((x) => (x.id === tb.id ? { ...x, ...patch } : x)));
  };

  const setStatus = (tb, status) => patchTable(tb, status === 'libre'
    ? { status, reserved_by: null, reservation_date: null } : { status });

  const removeTable = async (tb) => {
    if (!window.confirm(`${st('confirm_remove_table')} (${st('table')} ${tb.table_number})`)) return;
    try {
      const num = parseInt(tb.table_number, 10);
      const ops = [
        supabase.from('table_assignments').delete().eq('restaurant_id', rid).eq('table_number', tb.table_number),
        supabase.from('qr_codes').delete().eq('restaurant_id', rid).eq('type', 'table').eq('table_number', num),
      ];
      for (const r of await Promise.all(ops)) if (r.error) throw r.error;
      const { error } = await supabase.from('tables').delete().eq('id', tb.id).eq('restaurant_id', rid);
      if (error) throw error;
      setTables((prev) => prev.filter((x) => x.id !== tb.id));
    } catch (err) { fail(err); }
  };

  const saveReservation = async () => {
    if (!form.table_number || !form.customer_name.trim() || !form.reserved_for) {
      return toast({ variant: 'destructive', title: st('error'), description: st('need_fields') });
    }
    const when = new Date(form.reserved_for);
    if (Number.isNaN(when.getTime())) return toast({ variant: 'destructive', title: st('error'), description: st('need_fields') });
    setBusy(true);
    try {
      const { error } = await supabase.from('reservations').insert({
        restaurant_id: rid,
        table_number: form.table_number,
        customer_name: form.customer_name.trim(),
        phone: form.phone.trim() || null,
        party_size: form.party_size ? Math.min(100, Math.max(1, parseInt(form.party_size, 10) || 1)) : null,
        reserved_for: when.toISOString(),
        notes: form.notes.trim() || null,
        status: 'pendiente',
      });
      if (error) throw error;
      setForm(emptyForm); setShowForm(false);
      toast({ title: st('created') });
      await load();
    } catch (err) { fail(err); } finally { setBusy(false); }
  };

  const setReservation = async (res, status) => {
    const { error } = await supabase.from('reservations').update({ status, updated_at: new Date().toISOString() }).eq('id', res.id).eq('restaurant_id', rid);
    if (error) return fail(error);
    const tb = tables.find((x) => String(x.table_number) === String(res.table_number));
    if (tb && status === 'sentada') await patchTable(tb, { status: 'ocupada', reserved_by: null, reservation_date: null });
    if (tb && status === 'cancelada' && tb.status === 'reservada') await patchTable(tb, { status: 'libre', reserved_by: null, reservation_date: null });
    load();
  };

  const fmt = (iso) => new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : lang === 'pt' ? 'pt-BR' : 'es-AR', {
    weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: restaurant?.timezone || undefined,
  }).format(new Date(iso));

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-orange-500" /></div>;

  const statusLabel = (tb) => (tb.is_active === false ? st('inactive')
    : tb.status === 'ocupada' ? st('busy') : tb.status === 'reservada' ? st('reserved') : st('free'));

  return (
    <div className="space-y-6">
      {/* Interruptor del dueño */}
      <div className="bg-white rounded-2xl shadow-sm p-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-slate-900">{salonEnabled ? st('salon_on') : st('salon_off')}</h2>
          {!salonEnabled && <p className="text-sm text-slate-500">{st('salon_hint')}</p>}
        </div>
        <Button onClick={toggleSalon} variant={salonEnabled ? 'outline' : 'default'} className={salonEnabled ? '' : 'bg-orange-600 hover:bg-orange-700 text-white'}>
          {salonEnabled ? st('deactivate') : st('activate')}
        </Button>
      </div>

      {salonEnabled && (
        <>
          <div className="bg-white rounded-2xl shadow-sm p-4 space-y-4">
            <div className="flex items-center gap-2"><Armchair className="w-5 h-5 text-orange-600" /><h3 className="font-bold text-slate-900">{st('tables')} ({tables.length})</h3></div>
            <div className="flex gap-2">
              <Input value={tableInput} onChange={(e) => setTableInput(e.target.value)} placeholder={st('add_tables_ph')}
                onKeyDown={(e) => e.key === 'Enter' && addTables()} className="max-w-xs" inputMode="numeric" />
              <Button onClick={addTables} disabled={busy} className="bg-orange-600 hover:bg-orange-700 text-white">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4 mr-1" />}{st('add')}
              </Button>
            </div>
            {tables.length === 0 ? <p className="text-sm text-slate-500">{st('no_tables')}</p> : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {tables.map((tb) => (
                  <div key={tb.id} className={`border rounded-xl p-3 space-y-2 ${tb.is_active === false ? 'opacity-60 bg-slate-50' : 'bg-white'}`}>
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{st('table')} {tb.table_number}</span>
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${tb.is_active === false ? 'bg-slate-200 text-slate-600' : STATUS_STYLE[tb.status] || STATUS_STYLE.libre}`}>{statusLabel(tb)}</span>
                    </div>
                    {tb.status === 'reservada' && tb.reserved_by && <p className="text-xs text-slate-500 truncate">{tb.reserved_by}{tb.reservation_date ? ` · ${fmt(tb.reservation_date)}` : ''}</p>}
                    <div className="flex flex-wrap gap-1">
                      {tb.is_active !== false && (tb.status === 'libre' || tb.status === 'reservada' || !tb.status
                        ? <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setStatus(tb, 'ocupada')}>{st('set_busy')}</Button>
                        : <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setStatus(tb, 'libre')}>{st('set_free')}</Button>)}
                      <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => patchTable(tb, { is_active: tb.is_active === false })}>
                        {tb.is_active === false ? st('enable') : st('disable')}
                      </Button>
                      <Button size="sm" variant="ghost" className="h-7 px-2 text-red-500 hover:bg-red-50" onClick={() => removeTable(tb)} title={st('remove')}><Trash2 className="w-3.5 h-3.5" /></Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl shadow-sm p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2"><CalendarPlus className="w-5 h-5 text-orange-600" /><h3 className="font-bold text-slate-900">{st('reservations')}</h3></div>
              <Button size="sm" variant="outline" onClick={() => setShowForm((v) => !v)}>{showForm ? st('cancel') : st('new_reservation')}</Button>
            </div>

            {showForm && (
              <div className="grid sm:grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl">
                <select className="p-2 border rounded-md bg-white text-slate-900 text-sm" value={form.table_number} onChange={(e) => setForm({ ...form, table_number: e.target.value })}>
                  <option value="">{st('pick_table')}</option>
                  {tables.filter((x) => x.is_active !== false).map((x) => <option key={x.id} value={x.table_number}>{st('table')} {x.table_number}</option>)}
                </select>
                <Input placeholder={st('name')} value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} />
                <Input placeholder={st('phone')} type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                <Input placeholder={st('people')} type="number" min="1" max="100" value={form.party_size} onChange={(e) => setForm({ ...form, party_size: e.target.value })} />
                <Input type="datetime-local" aria-label={st('when')} value={form.reserved_for} onChange={(e) => setForm({ ...form, reserved_for: e.target.value })} />
                <Input placeholder={st('notes')} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                <Button onClick={saveReservation} disabled={busy} className="sm:col-span-2 bg-orange-600 hover:bg-orange-700 text-white">{st('save')}</Button>
              </div>
            )}

            {reservations.length === 0 ? <p className="text-sm text-slate-500">{st('no_reservations')}</p> : (
              <div className="space-y-2">
                {reservations.map((r) => (
                  <div key={r.id} className="border rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900">{st('table')} {r.table_number}</span>
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${RES_STYLE[r.status]}`}>{st(RES_KEY[r.status])}</span>
                        <span className="text-sm text-slate-600">{fmt(r.reserved_for)}</span>
                      </div>
                      <p className="text-sm text-slate-700">{r.customer_name}
                        {r.party_size ? <span className="text-slate-500"> · <Users className="inline w-3 h-3" /> {r.party_size}</span> : null}
                        {r.phone ? <a href={`tel:${r.phone}`} className="text-slate-500 ml-2"><Phone className="inline w-3 h-3" /> {r.phone}</a> : null}
                      </p>
                      {r.notes && <p className="text-xs text-slate-400">{r.notes}</p>}
                    </div>
                    <div className="flex gap-1">
                      {r.status === 'pendiente' && <Button size="sm" variant="outline" className="h-8" onClick={() => setReservation(r, 'confirmada')}><Check className="w-3.5 h-3.5 mr-1" />{st('confirm')}</Button>}
                      {r.status !== 'sentada' && <Button size="sm" variant="outline" className="h-8" onClick={() => setReservation(r, 'sentada')}>{st('seat')}</Button>}
                      <Button size="sm" variant="ghost" className="h-8 text-red-500 hover:bg-red-50" onClick={() => setReservation(r, 'cancelada')}><X className="w-3.5 h-3.5 mr-1" />{st('cancel')}</Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default AdminTables;
