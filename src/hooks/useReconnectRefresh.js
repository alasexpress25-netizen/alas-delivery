import { useEffect, useRef } from 'react';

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

// useReconnectRefresh(refetch): recarga cuando vuelve internet ('online'), cuando la página vuelve
// de la caché ('pageshow') y cuando el equipo despierta de la suspensión (el temporizador de 5 s
// salta más de 20 s). Usa siempre la última versión de refetch.
export const useReconnectRefresh = (refetch) => {
  const ref = useRef(refetch);
  useEffect(() => { ref.current = refetch; }, [refetch]);

  useEffect(() => {
    const run = () => { try { ref.current?.(); } catch (e) { console.warn('[reconnect] refetch', e); } };
    const onOnline = () => run();
    const onShow = (e) => { if (e.persisted) run(); };
    window.addEventListener('online', onOnline);
    window.addEventListener('pageshow', onShow);
    let last = Date.now();
    const iv = setInterval(() => {
      const now = Date.now();
      if (now - last > 20000 && document.visibilityState === 'visible') run();
      last = now;
    }, 5000);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pageshow', onShow);
      clearInterval(iv);
    };
  }, []);
};
