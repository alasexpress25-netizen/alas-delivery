/**
 * Hook para Push Notifications del cliente QR (mesa)
 * 
 * Suscribe al cliente a Web Push via el chat-platform backend.
 * Así recibe notificaciones del navegador cuando:
 * - Su pedido está listo
 * - Pago confirmado
 * - El mozo le avisa algo
 */

import { useEffect, useRef, useCallback } from 'react';

// URL del chat-platform backend (Railway)
const PUSH_SERVER_URL = `${import.meta.env.VITE_SUPABASE_URL || 'https://fpiocfqsroszjgesleat.supabase.co'}/functions/v1/push`;

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Hook para manejar push notifications del cliente
 * @param {Object} options
 * @param {string} options.restaurantId - ID del restaurante
 * @param {string} options.clientName - Nombre del cliente (guestName)
 * @param {number|string} options.tableNumber - Número de mesa
 * @param {boolean} options.enabled - Si debe activar push (después de que el cliente ponga su nombre)
 */
export function usePushNotifications({ restaurantId, clientName, tableNumber, enabled = false }) {
  const subscribedRef = useRef(false);
  const promptShownRef = useRef(false);

  const subscribe = useCallback(async () => {
    if (!restaurantId || !clientName || subscribedRef.current) return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      console.log('⚠️ Push notifications no soportadas');
      return;
    }

    try {
      // Registrar Service Worker
      const registration = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
      await navigator.serviceWorker.ready;

      // Verificar permiso
      if (Notification.permission === 'denied') {
        console.log('❌ Push notifications denegadas por el usuario');
        return;
      }

      if (Notification.permission === 'default') {
        // Solo mostrar prompt si no lo mostramos ya
        if (promptShownRef.current) return;
        promptShownRef.current = true;
        
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') return;
      }

      // Obtener VAPID key
      let vapidPublicKey;
      try {
        const resp = await fetch(`${PUSH_SERVER_URL}/vapid-key`);
        const data = await resp.json();
        vapidPublicKey = data.publicKey;
      } catch (e) {
        return;
      }

      // Obtener o crear suscripción
      let subscription = await registration.pushManager.getSubscription();
      
      if (subscription) {
        const storedKey = localStorage.getItem(`vapidKey_qr_${restaurantId}`);
        if ((storedKey && storedKey !== vapidPublicKey) || !storedKey) {
          await subscription.unsubscribe();
          subscription = null;
        }
      }

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey)
        });
      }

      localStorage.setItem(`vapidKey_qr_${restaurantId}`, vapidPublicKey);

      // Enviar suscripción al servidor
      await fetch(`${PUSH_SERVER_URL}/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: restaurantId,
          clientName: clientName,
          subscription: subscription.toJSON(),
          source: 'qr_mesa',
          language: 'es',
          timestamp: Date.now()
        })
      });

      subscribedRef.current = true;
      console.log(`✅ Push subscription para mesa ${tableNumber} (${clientName})`);
    } catch (e) {
      console.error('Error suscribiendo a push:', e);
    }
  }, [restaurantId, clientName, tableNumber]);

  useEffect(() => {
    if (enabled && clientName && restaurantId) {
      // Delay para no interrumpir la experiencia inicial
      const timer = setTimeout(() => subscribe(), 3000);
      return () => clearTimeout(timer);
    }
  }, [enabled, clientName, restaurantId, subscribe]);

  /**
   * Envía una notificación push local cuando la app detecta un cambio via Supabase realtime.
   * Esto es para cuando el navegador está en background y el toast no se ve.
   */
  const showLocalNotification = useCallback(async (title, body, tag = 'order-update') => {
    if (Notification.permission !== 'granted') return;
    if (document.visibilityState === 'visible') return; // No notificar si la app está visible

    try {
      const registration = await navigator.serviceWorker.ready;
      registration.showNotification(title, {
        body,
        icon: `${import.meta.env.BASE_URL}icons/icon-192x192.png`,
        badge: `${import.meta.env.BASE_URL}icons/icon-192x192.png`,
        tag,
        vibrate: [200, 100, 200],
        requireInteraction: true
      });
    } catch (e) {
      // Fallback: Notification API directa
      try {
        new Notification(title, { body, icon: `${import.meta.env.BASE_URL}icons/icon-192x192.png`, tag });
      } catch (e2) {
        console.warn('No se pudo mostrar notificación:', e2);
      }
    }
  }, []);

  return { subscribe, showLocalNotification };
}

export default usePushNotifications;
