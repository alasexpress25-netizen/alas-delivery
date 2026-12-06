// Número de pendientes en el icono de la app instalada (como el de WhatsApp) y, de respaldo, en el título de la pestaña.
// - Android / Windows / Mac (Chrome, Edge): navigator.setAppBadge pone el número sobre el icono de la app instalada.
// - iPhone (app agregada a inicio): funciona en iOS 16.4+ si el usuario aceptó las notificaciones.
// - Navegador común: no hay icono, pero el título queda "(3) Alas Delivery" y se ve en la pestaña.
// Solo se actualiza mientras la app está abierta (aunque sea en segundo plano). Con la app cerrada, el aviso lo da el push.
import { useEffect } from 'react';

export function setAttentionBadge(count) {
  const n = Math.max(0, Math.min(99, Number(count) || 0));
  try {
    if (n > 0 && typeof navigator.setAppBadge === 'function') Promise.resolve(navigator.setAppBadge(n)).catch(() => {});
    else if (n === 0 && typeof navigator.clearAppBadge === 'function') Promise.resolve(navigator.clearAppBadge()).catch(() => {});
  } catch { /* el navegador no lo soporta */ }
  try {
    const base = document.title.replace(/^\(\d+\)\s*/, '');
    document.title = n > 0 ? `(${n}) ${base}` : base;
  } catch { /* sin documento */ }
}

// Mantiene el número del icono igual al total de pendientes y lo borra al salir del panel.
export function useAppBadge(count) {
  useEffect(() => { setAttentionBadge(count); }, [count]);
  useEffect(() => () => setAttentionBadge(0), []);
}
