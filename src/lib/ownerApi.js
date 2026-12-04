import { supabase } from '@/lib/customSupabaseClient';

const KEY = 'alas_owner_token';

export const getOwnerToken = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };
export const setOwnerToken = (t) => { try { sessionStorage.setItem(KEY, t); } catch { /* ignorar */ } };
export const clearOwnerToken = () => { try { sessionStorage.removeItem(KEY); } catch { /* ignorar */ } };

const errorBody = async (error) => {
  try { return await error.context?.json?.(); } catch { return null; }
};

// Login del propietario: devuelve { ok, token } o { ok:false, error, minutes, left }
export async function ownerLogin(password) {
  const { data, error } = await supabase.functions.invoke('admin-login', { body: { password } });
  if (!error && data?.token) { setOwnerToken(data.token); return { ok: true, token: data.token }; }
  const body = (await errorBody(error)) || data || {};
  return { ok: false, error: body.error || 'unknown', minutes: body.minutes, left: body.left };
}

// Llamada al panel. Si el token venció o es inválido, lanza { unauthorized: true }.
export async function ownerCall(action, params = {}) {
  const token = getOwnerToken();
  if (!token) throw { unauthorized: true };
  const { data, error } = await supabase.functions.invoke('admin-api', {
    body: { action, ...params },
    headers: { 'x-admin-token': token },
  });
  if (error) {
    const status = error.context?.status;
    const body = await errorBody(error);
    if (status === 401) throw { unauthorized: true };
    throw { message: body?.error || error.message || 'error', code: body?.error, detail: body?.detail };
  }
  return data;
}
