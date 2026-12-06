// Avisos push con OneSignal (Web SDK v16).
// El service worker de OneSignal está en /push/onesignal/ (alcance propio), así convive con el sw.js de la app.
const APP_ID = import.meta.env.VITE_ONESIGNAL_APP_ID || '1b2ea857-476f-4ddd-b3f0-193cfb82bba8';
const SDK_URL = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';

let initPromise = null;
let loggedAs = null;

const withTimeout = (p, ms, label) => Promise.race([
  p,
  new Promise((_, rej) => setTimeout(() => rej(new Error(`${label || 'OneSignal'}: tiempo agotado`)), ms)),
]);

function ensureScript() {
  if (document.getElementById('onesignal-sdk')) return;
  const s = document.createElement('script');
  s.id = 'onesignal-sdk';
  s.src = SDK_URL;
  s.defer = true;
  document.head.appendChild(s);
}

// Ejecuta fn cuando el SDK está listo (OneSignalDeferred es la cola oficial del SDK).
function withOneSignal(fn) {
  return new Promise((resolve, reject) => {
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OS) => {
      try { resolve(await fn(OS)); } catch (e) { reject(e); }
    });
  });
}

export function initOneSignal() {
  if (initPromise) return initPromise;
  ensureScript();
  initPromise = withTimeout(withOneSignal(async (OS) => {
    await OS.init({
      appId: APP_ID,
      serviceWorkerPath: 'push/onesignal/OneSignalSDKWorker.js',
      serviceWorkerParam: { scope: '/push/onesignal/' },
      allowLocalhostAsSecureOrigin: ['localhost', '127.0.0.1'].includes(window.location.hostname),
      notifyButton: { enable: false },
    });
    return OS;
  }), 10000, 'OneSignal init').catch((e) => { initPromise = null; throw e; });
  return initPromise;
}

// Asocia este dispositivo con la persona (externalId) para poder avisarle a ella.
export async function loginPush(externalId, tags = {}) {
  if (!externalId) return;
  const OS = await initOneSignal();
  // Se compara con lo que OneSignal tiene realmente asociado a este dispositivo (no solo con lo que recordamos acá):
  // si otro puesto inició/cerró sesión en el mismo equipo, el dispositivo quedó atado a otra persona o a ninguna.
  const current = OS.User?.externalId ?? loggedAs;
  if (current !== externalId) {
    await OS.login(externalId);
  }
  loggedAs = externalId;
  if (Object.keys(tags).length) OS.User.addTags(tags);
}

// Al cerrar sesión: el dispositivo deja de recibir los avisos de esa persona.
export async function logoutPush() {
  if (!initPromise) return;
  try {
    const OS = await withTimeout(initPromise, 3000, 'OneSignal logout');
    await withTimeout(OS.logout(), 3000, 'OneSignal logout');
  } catch { /* sin conexión o SDK bloqueado: no frena el cierre de sesión */ }
  loggedAs = null;
}

// Estado de las alertas: active | needs_enable | denied | unsupported | blocked
export async function getPushStatus() {
  let OS;
  try { OS = await initOneSignal(); } catch (e) { console.error('[OneSignal] no pudo iniciar:', e?.message || e); return { state: 'blocked' }; }
  try {
    if (!OS.Notifications.isPushSupported()) return { state: 'unsupported' };
    const native = OS.Notifications.permissionNative; // 'default' | 'granted' | 'denied'
    if (native === 'denied') return { state: 'denied' };
    if (native === 'granted' && OS.User.PushSubscription.optedIn) return { state: 'active' };
    return { state: 'needs_enable' };
  } catch (e) { console.error('[OneSignal] error al leer el estado:', e?.message || e); return { state: 'blocked' }; }
}

// Debe llamarse desde un toque del usuario: el navegador no deja pedir el permiso de otra forma.
export async function enablePush() {
  const OS = await initOneSignal();
  await OS.Notifications.requestPermission();
  if (OS.Notifications.permission) await OS.User.PushSubscription.optIn();
}
