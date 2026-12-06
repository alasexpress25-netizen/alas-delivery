import React, { useState, useEffect, useCallback } from 'react';
import { BellRing, BellOff, HelpCircle, RefreshCw, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { usePushT } from '@/lib/pushI18n';

// Para el dueño: quién tiene al menos un dispositivo con avisos activos y quién no (así se ve a tiempo,
// no cuando ya se perdió un pedido). Los puestos compartidos (caja, cocina…) cuentan como "con avisos" si algún equipo está suscrito.
const PushDevicesCard = ({ restaurantId }) => {
  const pt = usePushT();
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!restaurantId) return;
    setLoading(true);
    setFailed(false);
    const { data, error } = await supabase.functions.invoke('onesignal-push', { body: { action: 'devices', restaurant_id: restaurantId } });
    if (error || data?.error || !Array.isArray(data?.devices)) setFailed(true);
    else setRows(data.devices);
    setLoading(false);
  }, [restaurantId]);

  useEffect(() => { load(); }, [load]);

  const missing = (rows || []).filter((r) => r.subscribed === false).length;
  const label = (r) => (r.kind === 'waiter' ? `${pt('role_waiter')} ${r.name || ''}`.trim() : pt(`role_${r.role}`));

  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BellRing className="w-5 h-5 text-orange-600" />
          <h3 className="font-bold text-slate-900">{pt('devices_title')}</h3>
          {rows && missing > 0 && (
            <span className="rounded-full bg-red-500 text-white text-[11px] font-bold px-2 py-0.5">{missing}</span>
          )}
        </div>
        <button onClick={load} disabled={loading} className="text-sm text-slate-600 hover:text-slate-900 flex items-center gap-1 disabled:opacity-60">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}{pt('devices_refresh')}
        </button>
      </div>

      {failed && <p className="text-sm text-amber-600">{pt('devices_error')}</p>}

      {rows && (
        <>
          <ul className="divide-y">
            {rows.map((r) => {
              const ok = r.subscribed === true;
              const none = r.subscribed === false;
              return (
                <li key={`${r.kind}-${r.id || r.role}`} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <span className="text-slate-800">{label(r)}</span>
                  <span className={`flex items-center gap-1.5 font-medium ${ok ? 'text-emerald-600' : none ? 'text-red-600' : 'text-slate-400'}`}>
                    {ok ? <BellRing className="w-4 h-4" /> : none ? <BellOff className="w-4 h-4" /> : <HelpCircle className="w-4 h-4" />}
                    {ok ? pt('devices_ok') : none ? pt('devices_none') : pt('devices_unknown')}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-slate-500">{missing > 0 ? pt('devices_hint') : pt('devices_all_ok')}</p>
        </>
      )}
    </div>
  );
};

export default PushDevicesCard;
