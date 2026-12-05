// Envía avisos push a los mozos a través de OneSignal.
// Dos entradas (POST):
//  - { action: 'notification', id }  -> la llama el trigger de la base cuando se inserta una fila en `notifications`.
//  - { action: 'test' }              -> la llama el mozo logueado (JWT) para probar que sus avisos llegan.
// verify_jwt está apagado porque el trigger no tiene JWT: la autenticación se hace acá adentro.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const OS_URL = 'https://api.onesignal.com/notifications';
const SITE_URL = 'https://alasdelivery.alastecno.com/';
const WAITER_TYPES = ['notif_order_ready', 'call_waiter', 'request_bill', 'helper_took', 'order'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TXT: Record<string, Record<string, string>> = {
  es: {
    table: 'Mesa',
    notif_order_ready: 'Pedido listo para entregar',
    call_waiter: 'Te llaman',
    request_bill: 'Piden la cuenta',
    helper_took: 'Un compañero se encarga de tu comanda',
    order: 'Nuevo pedido del cliente',
    test_title: 'Prueba de avisos',
    test_body: 'Si ves esto, vas a recibir los avisos de tus mesas.',
  },
  pt: {
    table: 'Mesa',
    notif_order_ready: 'Pedido pronto para entregar',
    call_waiter: 'Estão chamando',
    request_bill: 'Pedem a conta',
    helper_took: 'Um colega assume o seu pedido',
    order: 'Novo pedido do cliente',
    test_title: 'Teste de avisos',
    test_body: 'Se você vê isto, vai receber os avisos das suas mesas.',
  },
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function sendPush(externalIds: string[], title: string, body: string, idempotencyKey: string, tag: string) {
  const appId = Deno.env.get('ONESIGNAL_APP_ID');
  const key = Deno.env.get('ONESIGNAL_REST_API_KEY');
  if (!appId || !key) throw new Error('Faltan los secretos ONESIGNAL_APP_ID / ONESIGNAL_REST_API_KEY');
  if (!externalIds.length) return { sent: 0, skipped: 'sin_destinatarios' };
  const res = await fetch(OS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Key ${key}` },
    body: JSON.stringify({
      app_id: appId,
      target_channel: 'push',
      include_aliases: { external_id: externalIds },
      headings: { en: title },
      contents: { en: body },
      url: SITE_URL,
      priority: 10,
      ttl: 300,
      web_push_topic: tag,
      idempotency_key: idempotencyKey,
    }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OneSignal ${res.status}: ${JSON.stringify(out).slice(0, 300)}`);
  return { sent: externalIds.length, onesignal: out };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  let payload: Record<string, unknown> = {};
  try { payload = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }

  try {
    // ---- Prueba: la pide el propio mozo logueado ----
    if (payload.action === 'test') {
      const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      if (!jwt) return json({ error: 'no_auth' }, 401);
      const { data: u, error: uerr } = await sb.auth.getUser(jwt);
      const waiterId = u?.user?.app_metadata?.waiter_id;
      if (uerr || !u?.user || !waiterId) return json({ error: 'not_a_waiter' }, 403);
      const { data: w } = await sb.from('waiters').select('restaurant_id').eq('id', waiterId).maybeSingle();
      const { data: r } = w ? await sb.from('restaurants').select('country').eq('id', w.restaurant_id).maybeSingle() : { data: null };
      const t = TXT[String(r?.country || '').toUpperCase() === 'BR' ? 'pt' : 'es'];
      const out = await sendPush([`waiter_${waiterId}`], `✅ ${t.test_title}`, t.test_body, crypto.randomUUID(), 'test');
      return json({ ok: true, ...out });
    }

    // ---- Aviso real: lo dispara el trigger al insertar en `notifications` ----
    if (payload.action === 'notification') {
      const id = String(payload.id || '');
      if (!UUID.test(id)) return json({ error: 'bad_id' }, 400);

      // Se "reclama" la fila una sola vez: solo si es reciente, está en estado 'sent', es de tipo mozo y no se envió antes.
      // Así, aunque alguien llame a esta URL, solo puede disparar avisos que la base ya generó, y una sola vez.
      const since = new Date(Date.now() - 2 * 60 * 1000).toISOString();
      const { data: claimed, error: cerr } = await sb
        .from('notifications')
        .update({ push_sent_at: new Date().toISOString() })
        .eq('id', id).eq('status', 'sent').is('push_sent_at', null)
        .in('type', WAITER_TYPES).gte('created_at', since)
        .select('id,type,table_number,restaurant_id,waiter_id')
        .maybeSingle();
      if (cerr) throw cerr;
      if (!claimed) return json({ ok: true, skipped: 'no_aplica_o_ya_enviado' });

      // Destinatarios: el mozo indicado; si no, el asignado a la mesa; si no, todos los mozos activos del local.
      let ids: string[] = [];
      if (claimed.waiter_id) {
        ids = [claimed.waiter_id];
      } else {
        const { data: a } = await sb.from('table_assignments').select('waiter_id')
          .eq('restaurant_id', claimed.restaurant_id).eq('table_number', claimed.table_number)
          .not('waiter_id', 'is', null).limit(1);
        if (a && a[0]?.waiter_id) {
          ids = [a[0].waiter_id];
        } else {
          const { data: ws } = await sb.from('waiters').select('id')
            .eq('restaurant_id', claimed.restaurant_id).eq('is_active', true);
          ids = (ws || []).map((w: { id: string }) => w.id);
        }
      }

      const { data: r } = await sb.from('restaurants').select('country').eq('id', claimed.restaurant_id).maybeSingle();
      const t = TXT[String(r?.country || '').toUpperCase() === 'BR' ? 'pt' : 'es'];
      const title = `🔔 ${t.table} ${claimed.table_number ?? ''}`.trim();
      const out = await sendPush(ids.map((x) => `waiter_${x}`), title, t[claimed.type] || t.order, claimed.id, `n_${claimed.id}`);
      return json({ ok: true, ...out });
    }

    return json({ error: 'unknown_action' }, 400);
  } catch (e) {
    console.error('[onesignal-push]', e instanceof Error ? e.message : e);
    return json({ error: 'push_failed', detail: e instanceof Error ? e.message : String(e) }, 500);
  }
});
