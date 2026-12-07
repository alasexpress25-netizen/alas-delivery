import { useEffect, useRef } from 'react';
import { recoverSupabaseConnection } from '@/lib/customSupabaseClient';

// Fase 7.2b — recarga al reconectar.
//
// reconnectHandler(refetch): se pasa a channel.subscribe(...). Si el canal en tiempo real se cae
// (error, timeout o cierre) y después vuelve a estar SUBSCRIBED, se recarga todo, porque pudieron
// perderse eventos mientras estaba caído. La primera conexión no recarga (el panel ya cargó al abrir).
export const reconnectHandler = (refetch, log) => {
  let wasDown = false;
  return (status, err) => {
    if (log) log(status, err);
    if (status === 'SUBSCRIBED') {
      if (wasDown) {
        wasDown = false;
        try { refetch(); } catch (e) { console.warn('[reconnect] refetch', e); }
      }
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      wasDown = true;
    }
  };
};

// useReconnectRefresh(refetch): recarga al volver de segundo plano en Android/iOS (visibilitychange,
// focus, pageshow), cuando vuelve internet ('online') y cuando el equipo despierta de la suspensión.
// Antes de refrescar los datos del panel, coordina la recuperación de sesión y socket Realtime.
export const useReconnectRefresh = (refetch) => {
  const ref = useRef(refetch);
  useEffect(() => { ref.current = refetch; }, [refetch]);

  useEffect(() => {
    let lastRunAt = 0;
    let hiddenAt = document.visibilityState === 'hidden' ? Date.now() : 0;

    const run = async ({ hiddenDurationMs = 0, forceSocketReset = false } = {}) => {
      const now = Date.now();
      if (now - lastRunAt < 1000) return;
      lastRunAt = now;
      try {
        await recoverSupabaseConnection({ hiddenDurationMs, forceSocketReset });
      } catch (e) {
        console.warn('[reconnect] recover', e);
      }
      try {
        await ref.current?.();
      } catch (e) {
        console.warn('[reconnect] refetch', e);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      const hiddenDurationMs = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = 0;
      if (hiddenDurationMs >= 1500) {
        run({ hiddenDurationMs });
      }
    };

    const onFocus = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRunAt > 5000) {
        run({ hiddenDurationMs: 2000 });
      }
    };

    const onOnline = () => run({ forceSocketReset: true });
    const onShow = (e) => { if (e.persisted) run({ forceSocketReset: true }); };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    window.addEventListener('pageshow', onShow);

    let last = Date.now();
    const iv = setInterval(() => {
      const now = Date.now();
      const jump = now - last;
      last = now;
      if (jump > 15000 && document.visibilityState === 'visible') {
        run({ hiddenDurationMs: jump });
      }
    }, 5000);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pageshow', onShow);
      clearInterval(iv);
    };
  }, []);
};

