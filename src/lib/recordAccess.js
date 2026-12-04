import { supabase } from '@/lib/customSupabaseClient';
import { getDeviceId } from '@/lib/deviceId';

const EVERY_MS = 30 * 60 * 1000; // como máximo una vez cada 30 min por pestaña y usuario

// Registra IP + device_id en el servidor. Nunca bloquea ni muestra errores.
export async function recordAccess(userId) {
  try {
    const key = `alas_access_${userId}`;
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last < EVERY_MS) return;
    sessionStorage.setItem(key, String(Date.now()));
    const device_id = await getDeviceId();
    await supabase.functions.invoke('record-access', { body: { device_id } });
  } catch { /* el registro es solo para medir */ }
}
