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
  event.respondWith(fetch(event.request).catch(() => {
    if (event.request.mode === 'navigate') {
      return new Response(
        '<html><body style="display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;background:#0f172a;color:white"><div style="text-align:center"><h2>📶 Sin conexión</h2><p>Revisá tu internet e intentá de nuevo</p></div></body></html>',
        { headers: { 'Content-Type': 'text/html' } }
      );
    }
  }));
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
    icon: data.icon || '/alas-delivery/icons/icon-192x192.png',
    badge: '/alas-delivery/icons/icon-192x192.png',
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
      if (clients.openWindow) return clients.openWindow('/alas-delivery/');
    })
  );
});