import React, { useState, useEffect, useCallback } from 'react';
import { BellRing, BellOff, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { loginPush, getPushStatus, enablePush } from '@/lib/onesignal';
import { usePushT } from '@/lib/pushI18n';

// Franja de estado de los avisos push. Asocia el dispositivo con la persona (externalId), muestra si las alertas
// están activas y, si no, cómo activarlas. El botón "Probar" manda una notificación real a este dispositivo.
const PushAlertsBanner = ({ externalId, tags }) => {
  const pt = usePushT();
  const { toast } = useToast();
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const tagsKey = JSON.stringify(tags || {});

  const refresh = useCallback(async () => {
    const s = await getPushStatus();
    setState(s.state);
  }, []);

  useEffect(() => {
    if (!externalId) return undefined;
    let alive = true;
    loginPush(externalId, JSON.parse(tagsKey)).catch(() => {}).finally(() => { if (alive) refresh(); });
    // Al volver a la app se re-asocia el dispositivo con esta persona (se pierde si en el mismo equipo entró otro puesto)
    const onVis = () => {
      if (document.visibilityState !== 'visible') return;
      loginPush(externalId, JSON.parse(tagsKey)).catch(() => {}).finally(refresh);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; document.removeEventListener('visibilitychange', onVis); };
  }, [externalId, tagsKey, refresh]);

  const onEnable = async () => {
    setBusy(true);
    try { await enablePush(); } catch { /* el estado de abajo lo refleja */ }
    await refresh();
    setBusy(false);
  };

  const onTest = async () => {
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('onesignal-push', { body: { action: 'test' } });
    setBusy(false);
    if (error || data?.error) {
      toast({ variant: 'destructive', title: pt('test_fail'), description: data?.detail || error?.message });
    } else if (data?.onesignal && !data.onesignal.id) {
      // OneSignal aceptó el pedido pero no había ningún dispositivo suscrito para entregarlo
      toast({ variant: 'destructive', title: pt('test_nodevice_title'), description: pt('test_nodevice') });
      refresh();
    } else {
      toast({ title: pt('test_ok') });
    }
  };

  if (!externalId || !state) return null;

  if (state === 'active') {
    return (
      <div className="flex items-center justify-between gap-2 px-4 py-1.5 text-xs bg-emerald-900/40 text-emerald-300 border-t border-emerald-800/50">
        <span className="flex items-center gap-1.5"><BellRing className="w-3.5 h-3.5" />{pt('active')}</span>
        <button onClick={onTest} disabled={busy} className="underline underline-offset-2 disabled:opacity-60">{busy ? pt('testing') : pt('test')}</button>
      </div>
    );
  }

  const tone = state === 'needs_enable' || state === 'denied' ? 'bg-red-900/50 text-red-200 border-red-800/60' : 'bg-slate-800 text-slate-300 border-slate-700';
  return (
    <div className={`flex items-start justify-between gap-3 px-4 py-2 text-xs border-t ${tone}`}>
      <span className="flex items-start gap-1.5"><BellOff className="w-3.5 h-3.5 mt-0.5 shrink-0" />{pt(state)}</span>
      {state === 'needs_enable' && (
        <button onClick={onEnable} disabled={busy} className="shrink-0 rounded-md bg-orange-500 text-white font-semibold px-2.5 py-1 flex items-center gap-1 disabled:opacity-60">
          {busy && <Loader2 className="w-3 h-3 animate-spin" />}{pt('enable')}
        </button>
      )}
      {state === 'blocked' && <button onClick={refresh} className="shrink-0 underline underline-offset-2">{pt('retry')}</button>}
    </div>
  );
};

export default PushAlertsBanner;
