import { createClient } from '@supabase/supabase-js';

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://fpiocfqsroszjgesleat.supabase.co';
export const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZwaW9jZnFzcm9zempnZXNsZWF0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzEyMDk1NTQsImV4cCI6MjA4Njc4NTU1NH0.G6ZUIcQu37pM9EMQTGuD81sBl3DlDf93darkyL0Xed8';

const DEFAULT_FETCH_TIMEOUT_MS = 12000;
const RETRYABLE_RPC_OR_AUTH_PATHS = [
  '/auth/v1/token',
  '/auth/v1/user',
  '/rest/v1/rpc/restaurant_access_state',
  '/rest/v1/rpc/restaurant_entitlements',
  '/rest/v1/rpc/auto_setup_restaurant',
  '/rest/v1/rpc/get_public_trial_banner',
  '/rest/v1/rpc/waiter_login_list',
];

const getRequestMeta = (input, init) => {
  const url = typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.href
      : input?.url || '';
  const method = String(init?.method || (typeof input === 'object' && input?.method) || 'GET').toUpperCase();
  return { url, method };
};

const isSafeToRetry = (input, init) => {
  if (typeof Request !== 'undefined' && input instanceof Request && input.bodyUsed) return false;
  const { url, method } = getRequestMeta(input, init);
  if (method === 'GET' || method === 'HEAD') return true;
  if (method === 'POST') {
    return RETRYABLE_RPC_OR_AUTH_PATHS.some((path) => url.includes(path));
  }
  return false;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const resilientFetch = async (input, init = {}) => {
  const canRetry = isSafeToRetry(input, init);
  const maxAttempts = canRetry ? 2 : 1;
  const outerSignal = init?.signal;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (outerSignal?.aborted) {
      throw outerSignal.reason instanceof Error
        ? outerSignal.reason
        : new DOMException('Aborted', 'AbortError');
    }

    const controller = new AbortController();
    let timedOut = false;
    let callerAborted = false;

    const onOuterAbort = () => {
      callerAborted = true;
      controller.abort();
    };

    if (outerSignal) {
      outerSignal.addEventListener('abort', onOuterAbort, { once: true });
    }

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, DEFAULT_FETCH_TIMEOUT_MS);

    try {
      const response = await globalThis.fetch(input, {
        ...init,
        signal: controller.signal,
      });
      return response;
    } catch (err) {
      if (callerAborted) throw err;
      const isTransient = timedOut || err?.name === 'AbortError' || err?.name === 'TypeError';
      if (isTransient && attempt + 1 < maxAttempts) {
        await sleep(250);
        continue;
      }
      if (timedOut) {
        const timeoutErr = new Error('Network request timed out');
        timeoutErr.name = 'TimeoutError';
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (outerSignal) {
        outerSignal.removeEventListener('abort', onOuterAbort);
      }
    }
  }
};

export const withTimeout = (promise, ms = DEFAULT_FETCH_TIMEOUT_MS, label = 'operation') => {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${ms}ms`);
      err.name = 'TimeoutError';
      reject(err);
    }, ms);
  });
  return Promise.race([Promise.resolve(promise), timeoutPromise]).finally(() => clearTimeout(timer));
};

const customSupabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
  global: {
    fetch: resilientFetch,
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});

let recoverInFlight = null;
let lastRecoverAt = 0;

/**
 * Recovers Supabase auth session (if expired/near expiry) and Realtime WebSocket
 * after Android/mobile background suspension. Safe to call from multiple hooks/panels.
 */
export const recoverSupabaseConnection = async ({ hiddenDurationMs = 0, forceSocketReset = false } = {}) => {
  const now = Date.now();
  if (recoverInFlight) return recoverInFlight;
  if (!forceSocketReset && now - lastRecoverAt < 1500) return { skipped: true };

  recoverInFlight = (async () => {
    lastRecoverAt = Date.now();
    try {
      const { data } = await withTimeout(
        customSupabaseClient.auth.getSession(),
        10000,
        'auth.getSession'
      );
      let activeSession = data?.session || null;

      if (activeSession?.expires_at) {
        const msLeft = activeSession.expires_at * 1000 - Date.now();
        if (msLeft < 90_000) {
          const refreshed = await withTimeout(
            customSupabaseClient.auth.refreshSession(),
            10000,
            'auth.refreshSession'
          ).catch(() => null);
          if (refreshed?.data?.session) {
            activeSession = refreshed.data.session;
          }
        }
      }

      const rt = customSupabaseClient.realtime;
      const channels = customSupabaseClient.getChannels?.() || [];
      if (rt && channels.length > 0) {
        if (activeSession?.access_token && typeof rt.setAuth === 'function') {
          try { rt.setAuth(activeSession.access_token); } catch { /* ignore */ }
        }
        const staleOrDisconnected =
          forceSocketReset ||
          hiddenDurationMs >= 25000 ||
          !rt.isConnected?.() ||
          channels.some((c) => c.state !== 'joined' && c.state !== 'joining');

        if (staleOrDisconnected) {
          if (forceSocketReset || hiddenDurationMs >= 25000) {
            try { await rt.disconnect?.(); } catch { /* ignore */ }
          }
          try { rt.connect?.(); } catch { /* ignore */ }
          channels.forEach((ch) => {
            if (ch && ch.state !== 'joined' && ch.state !== 'joining') {
              try { ch.subscribe?.(); } catch { /* ignore */ }
            }
          });
        }
      }

      return { ok: true, session: activeSession };
    } catch (err) {
      console.warn('[recoverSupabaseConnection]', err?.message || err);
      return { ok: false, error: err };
    } finally {
      recoverInFlight = null;
    }
  })();

  return recoverInFlight;
};

export default customSupabaseClient;

export {
  customSupabaseClient,
  customSupabaseClient as supabase,
};

