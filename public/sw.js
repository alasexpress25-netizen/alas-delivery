/* eslint-disable no-restricted-globals */
/* global clients */
// Service Worker for PWA + Push Notifications

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || event.request.mode !== 'navigate') return;
  let sameOrigin = false;
  try {
    sameOrigin = new URL(event.request.url).origin === self.location.origin;
  } catch {
    return;
  }
  if (!sameOrigin) return;

  event.respondWith((async () => {
    try {
      return await fetch(event.request);
    } catch {
      // Brief pause + single retry when Android wakes the network radio on PWA reopen
      await new Promise((r) => setTimeout(r, 350));
      try {
        return await fetch(event.request);
      } catch {
        return new Response(
          '<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="display:flex;align-items:center;justify-content:center;height:100vh;margin:0;font-family:sans-serif;background:#0f172a;color:white"><div style="text-align:center;padding:24px"><h2>📶 Sin conexión</h2><p style="color:#94a3b8;margin-bottom:20px">Revisá tu internet e intentá de nuevo</p><button onclick="location.reload()" style="background:#ea580c;color:white;border:none;padding:12px 24px;border-radius:12px;font-weight:700;font-size:15px;cursor:pointer">Reintentar</button><script>window.addEventListener("online",function(){location.reload();});</script></div></body></html>',
          { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      }
    }
  })());
});

// ==================== PUSH NOTIFICATIONS ====================
self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data = { title: '🔔 Notificación', body: event.data.text() || 'Tenés una actualización' };
    }
  }

  const title = data.title || '🔔 Notificación';
  const options = {
    body: data.body || 'Tenés una actualización',
    icon: data.icon || '/icons/icon-192x192.png',
    badge: '/icons/icon-192x192.png',
    tag: data.tag || 'general',
    data: data.data || {},
    vibrate: [200, 100, 200],
    requireInteraction: true,
    actions: [
      { action: 'open', title: 'Ver' },
      { action: 'dismiss', title: 'Cerrar' }
    ]
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow('/');
    })
  );
});