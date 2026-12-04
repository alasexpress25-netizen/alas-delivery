// ID de dispositivo propio: localStorage + cookie + IndexedDB.
// Si uno de los tres sobrevive, se restaura en los otros dos.
const KEY = 'alas_device_id';
const ID_RE = /^[A-Za-z0-9-]{16,64}$/;
const valid = (v) => typeof v === 'string' && ID_RE.test(v);

const readLS = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const writeLS = (v) => { try { localStorage.setItem(KEY, v); } catch { /* ignorar */ } };

const readCookie = () => {
  try {
    const m = document.cookie.match(new RegExp('(?:^|; )' + KEY + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : null;
  } catch { return null; }
};
const writeCookie = (v) => {
  try {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${KEY}=${encodeURIComponent(v)}; max-age=63072000; path=/; SameSite=Lax${secure}`;
  } catch { /* ignorar */ }
};

const openDb = () => new Promise((resolve, reject) => {
  const req = indexedDB.open('alas_device', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
const readIDB = async () => {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const r = db.transaction('kv', 'readonly').objectStore('kv').get(KEY);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => resolve(null);
    });
  } catch { return null; }
};
const writeIDB = async (v) => {
  try {
    const db = await openDb();
    await new Promise((resolve) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(v, KEY);
      tx.oncomplete = resolve;
      tx.onerror = resolve;
    });
  } catch { /* ignorar */ }
};

const generate = () => {
  try { if (crypto?.randomUUID) return crypto.randomUUID(); } catch { /* seguir */ }
  const b = new Uint8Array(16);
  (crypto || window.crypto).getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
};

let cached = null;
export function getDeviceId() {
  if (!cached) {
    cached = (async () => {
      const found = [readLS(), readCookie(), await readIDB()].find(valid);
      const id = found || generate();
      writeLS(id); writeCookie(id); await writeIDB(id);
      return id;
    })().catch(() => { cached = null; return ''; });
  }
  return cached;
}
