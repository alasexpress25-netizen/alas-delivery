import React, { useState, useEffect, useCallback } from 'react';
import { pinInputProps } from '@/lib/pinInput';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import { Loader2, UserPlus, KeyRound, UserX, UserCheck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSalonT } from '@/lib/salonI18n';
import PushDevicesCard from '@/components/PushDevicesCard';

// Personal del salón: mozos (alta, baja, PIN individual) y mozo asignado a cada mesa.
const AdminStaff = ({ restaurant }) => {
  const { toast } = useToast();
  const st = useSalonT();
  const [waiters, setWaiters] = useState([]);
  const [pins, setPins] = useState({});          // waiter_id -> has_pin
  const [tables, setTables] = useState([]);
  const [assign, setAssign] = useState({});      // table_number -> waiter_id
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState('');
  const [pinFor, setPinFor] = useState(null);    // waiter_id con el campo de PIN abierto
  const [pinValue, setPinValue] = useState('');
  const rid = restaurant?.id;

  const fail = useCallback((err) => {
    toast({ variant: 'destructive', title: st('error'), description: err?.message || String(err) });
  }, [toast, st]);

  const load = useCallback(async () => {
    if (!rid) return;
    const [w, p, tb, a] = await Promise.all([
      supabase.from('waiters').select('*').eq('restaurant_id', rid).order('created_at'),
      supabase.rpc('waiters_pin_status'),
      supabase.from('tables').select('table_number,is_active').eq('restaurant_id', rid),
      supabase.from('table_assignments').select('table_number,waiter_id').eq('restaurant_id', rid),
    ]);
    for (const r of [w, p, tb, a]) if (r.error) fail(r.error);
    setWaiters(w.data || []);
    setPins(Object.fromEntries((p.data || []).map((x) => [x.waiter_id, x.has_pin])));
    setTables((tb.data || []).sort((x, y) => parseInt(x.table_number, 10) - parseInt(y.table_number, 10)));
    setAssign(Object.fromEntries((a.data || []).filter((x) => x.waiter_id).map((x) => [x.table_number, x.waiter_id])));
    setLoading(false);
  }, [rid, fail]);

  useEffect(() => { load(); }, [load]);

  // Si se corta internet o el equipo despierta, recarga el personal
  useReconnectRefresh(load);

  // Tiempo real (waiters y table_assignments están publicadas)
  useEffect(() => {
    if (!rid) return undefined;
    const ch = supabase.channel(`admin_staff_${rid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'waiters', filter: `restaurant_id=eq.${rid}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'table_assignments', filter: `restaurant_id=eq.${rid}` }, load)
      .subscribe(reconnectHandler(load));
    return () => { supabase.removeChannel(ch); };
  }, [rid, load]);

  const addWaiter = async () => {
    const name = newName.trim();
    if (!name) return;
    const { error } = await supabase.from('waiters').insert({ restaurant_id: rid, name, is_active: true });
    if (error) return fail(error);
    setNewName('');
    load();
  };

  const toggleActive = async (w) => {
    const { error } = await supabase.from('waiters').update({ is_active: !w.is_active }).eq('id', w.id).eq('restaurant_id', rid);
    if (error) return fail(error);
    load();
  };

  const savePin = async (w) => {
    if (!/^\d{4,8}$/.test(pinValue)) return toast({ variant: 'destructive', title: st('error'), description: st('pin_rule') });
    const { error } = await supabase.rpc('set_waiter_pin', { p_waiter_id: w.id, p_pin: pinValue });
    if (error) return fail(error);
    setPinFor(null); setPinValue('');
    toast({ title: st('pin_saved') });
    load();
  };

  const assignTable = async (tableNumber, waiterId) => {
    const prev = assign;
    setAssign((a) => ({ ...a, [tableNumber]: waiterId || undefined }));
    const res = waiterId
      ? await supabase.from('table_assignments').upsert(
          { restaurant_id: rid, table_number: tableNumber, waiter_id: waiterId },
          { onConflict: 'restaurant_id,table_number' })
      : await supabase.from('table_assignments').delete().eq('restaurant_id', rid).eq('table_number', tableNumber);
    if (res.error) { setAssign(prev); fail(res.error); }
  };

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-orange-500" /></div>;

  const activeWaiters = waiters.filter((w) => w.is_active);

  return (
    <div className="space-y-6">
      <PushDevicesCard restaurantId={rid} />
      <div className="bg-white rounded-2xl shadow-sm p-4 space-y-4">
        <div className="flex items-center gap-2"><Users className="w-5 h-5 text-orange-600" /><h3 className="font-bold text-slate-900">{st('staff')} ({activeWaiters.length})</h3></div>
        <div className="flex gap-2">
          <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={st('waiter_name')} maxLength={60}
            onKeyDown={(e) => e.key === 'Enter' && addWaiter()} className="max-w-xs" />
          <Button onClick={addWaiter} className="bg-orange-600 hover:bg-orange-700 text-white"><UserPlus className="w-4 h-4 mr-1" />{st('add_waiter')}</Button>
        </div>

        {waiters.length === 0 ? <p className="text-sm text-slate-500">{st('no_waiters')}</p> : (
          <div className="space-y-2">
            {waiters.map((w) => (
              <div key={w.id} className={`border rounded-xl p-3 space-y-2 ${w.is_active ? '' : 'opacity-60 bg-slate-50'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900">{w.name}</span>
                    {!w.is_active && <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">{st('inactive_w')}</span>}
                    <span className={`text-[11px] px-2 py-0.5 rounded-full ${pins[w.id] ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>{pins[w.id] ? st('has_pin') : st('no_pin')}</span>
                  </div>
                  <div className="flex gap-1">
                    <Button size="sm" variant="outline" className="h-8" onClick={() => { setPinFor(pinFor === w.id ? null : w.id); setPinValue(''); }}>
                      <KeyRound className="w-3.5 h-3.5 mr-1" />{st('set_pin')}
                    </Button>
                    <Button size="sm" variant="ghost" className="h-8" onClick={() => toggleActive(w)}>
                      {w.is_active ? <><UserX className="w-3.5 h-3.5 mr-1" />{st('deactivate_w')}</> : <><UserCheck className="w-3.5 h-3.5 mr-1" />{st('reactivate_w')}</>}
                    </Button>
                  </div>
                </div>
                {pinFor === w.id && (
                  <div className="flex gap-2">
                    <Input {...pinInputProps('waiter-pin')} maxLength={8} value={pinValue}
                      onChange={(e) => setPinValue(e.target.value.replace(/\D/g, ''))} placeholder={st('new_pin')} className="max-w-[220px]"
                      onKeyDown={(e) => e.key === 'Enter' && savePin(w)} />
                    <Button size="sm" onClick={() => savePin(w)} className="bg-slate-900 text-white">{st('save')}</Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl shadow-sm p-4 space-y-3">
        <h3 className="font-bold text-slate-900">{st('assign')}</h3>
        <p className="text-sm text-slate-500">{st('assign_hint')}</p>
        {tables.length === 0 ? <p className="text-sm text-slate-500">{st('no_tables')}</p> : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {tables.map((tb) => {
              const current = assign[tb.table_number] || '';
              // Un mozo dado de baja que sigue asignado se muestra para poder reasignar
              const options = waiters.filter((w) => w.is_active || w.id === current);
              return (
                <label key={tb.table_number} className="flex items-center justify-between gap-2 border rounded-lg px-3 py-2">
                  <span className="font-medium text-slate-800">{st('table')} {tb.table_number}</span>
                  <select className="p-1.5 border rounded-md bg-white text-slate-900 text-sm max-w-[55%]" value={current}
                    onChange={(e) => assignTable(tb.table_number, e.target.value)}>
                    <option value="">{st('unassigned')}</option>
                    {options.map((w) => <option key={w.id} value={w.id}>{w.name}{w.is_active ? '' : ` (${st('inactive_w')})`}</option>)}
                  </select>
                </label>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminStaff;
