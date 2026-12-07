// Envía avisos push (OneSignal, prioridad alta) a mozo, cocina, delivery, repartidor, caja, dueño y cliente de la mesa.
// Entradas (POST):
//  - { action: 'notification', id }   -> trigger sobre `notifications` (avisos del mozo).
//  - { action: 'event', kind, id }    -> triggers de la base.
//       kind: kitchen_new | delivery_new | driver_ready | cashier_payment | client_ready | stock_low | cash_difference
//  - { action: 'escalate' }           -> la despierta un cron cada minuto: reavisa las llamadas / pedidos de cuenta sin atender hace 2 min.
//  - { action: 'test' }               -> la pide el propio personal o el dueño logueado (JWT) para probar que sus avisos llegan.
//  - { action: 'devices', restaurant_id } -> la pide el dueño (JWT): qué personas / puestos tienen al menos un dispositivo suscrito.
// verify_jwt está apagado porque los triggers y el cron no tienen JWT: la autenticación y las validaciones se hacen acá adentro.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const OS_API = 'https://api.onesignal.com';
const OS_URL = `${OS_API}/notifications`;
const SITE_URL = 'https://alasdelivery.alastecno.com/';
const WAITER_TYPES = ['notif_order_ready', 'call_waiter', 'request_bill', 'helper_took', 'order'];
const CALL_TYPES = ['call_waiter', 'request_bill'];
const STAFF_ROLES = ['kitchen', 'cashier', 'delivery', 'driver'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLIENT_TOKEN = /^[A-Za-z0-9_-]{16,64}$/;
const FRESH_MS = 2 * 60 * 1000;
const CLIENT_READY_MAX_AGE_MS = 12 * 60 * 60 * 1000; // un pedido de mesa más viejo que esto ya no avisa
const LATE_AFTER_MS = 2 * 60 * 1000;                 // una llamada sin atender se reavisa a los 2 min…
const LATE_MAX_AGE_MS = 30 * 60 * 1000;              // …pero no si ya es muy vieja (por ejemplo tras una caída)

const TXT: Record<string, Record<string, string>> = {
  es: {
    table: 'Mesa',
    notif_order_ready: 'Pedido listo para entregar',
    call_waiter: 'Te llaman',
    request_bill: 'Piden la cuenta',
    helper_took: 'Un compañero se encarga de tu comanda',
    order: 'Nuevo pedido del cliente',
    test_title: 'Prueba de avisos',
    test_body: 'Si ves esto, vas a recibir los avisos de tu puesto.',
    kitchen_new: '🍳 Nuevo pedido en cocina',
    delivery_new: '🛵 Nuevo pedido de delivery',
    delivery_new_body: 'Entró un pedido para confirmar.',
    driver_ready: '📦 Pedido listo para retirar',
    cashier_payment: '💵 Piden pagar',
    client_ready: '🍽️ ¡Tu pedido está listo!',
    client_ready_body: 'El mozo ya te lo lleva.',
    stock_low: '📉 Stock mínimo',
    cash_difference: '⚠️ Diferencia de caja',
    late_call_mine: 'Te siguen llamando desde hace más de 2 min',
    late_bill_mine: 'Siguen esperando la cuenta desde hace más de 2 min',
    late_call_other: 'Llamada sin atender hace más de 2 min',
    late_bill_other: 'Cuenta sin atender hace más de 2 min',
    late_of: 'mesa de',
    delivery_word: 'Delivery',
  },
  pt: {
    table: 'Mesa',
    notif_order_ready: 'Pedido pronto para entregar',
    call_waiter: 'Estão chamando',
    request_bill: 'Pedem a conta',
    helper_took: 'Um colega assume o seu pedido',
    order: 'Novo pedido do cliente',
    test_title: 'Teste de avisos',
    test_body: 'Se você vê isto, vai receber os avisos do seu posto.',
    kitchen_new: '🍳 Novo pedido na cozinha',
    delivery_new: '🛵 Novo pedido de delivery',
    delivery_new_body: 'Entrou um pedido para confirmar.',
    driver_ready: '📦 Pedido pronto para retirar',
    cashier_payment: '💵 Pedem para pagar',
    client_ready: '🍽️ Seu pedido está pronto!',
    client_ready_body: 'O garçom já está levando.',
    stock_low: '📉 Estoque mínimo',
    cash_difference: '⚠️ Diferença no caixa',
    late_call_mine: 'Continuam chamando você há mais de 2 min',
    late_bill_mine: 'Continuam esperando a conta há mais de 2 min',
    late_call_other: 'Chamada sem atender há mais de 2 min',
    late_bill_other: 'Conta sem atender há mais de 2 min',
    late_of: 'mesa de',
    delivery_word: 'Delivery',
  },
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// UUID determinístico a partir de un texto: sirve de idempotency_key y evita que dos avisos distintos del mismo pedido choquen.
async function uuidFrom(text: string) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x40;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

async function sendPush(externalIds: string[], title: string, body: string, idempotencyKey: string, tag: string, ttl = 300, url = SITE_URL) {
  const appId = Deno.env.get('ONESIGNAL_APP_ID');
  const key = Deno.env.get('ONESIGNAL_REST_API_KEY');
  if (!appId || !key) throw new Error('Faltan los secretos ONESIGNAL_APP_ID / ONESIGNAL_REST_API_KEY');
  if (!externalIds.length) return { sent: 0, delivered: false, skipped: 'sin_destinatarios' };
  const res = await fetch(OS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Key ${key}` },
    body: JSON.stringify({
      app_id: appId,
      target_channel: 'push',
      include_aliases: { external_id: externalIds },
      headings: { en: title },
      contents: { en: body },
      url,
      priority: 10, // prioridad alta: Android lo entrega aunque el equipo esté en reposo
      ttl,
      web_push_topic: tag,
      idempotency_key: idempotencyKey,
    }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OneSignal ${res.status}: ${JSON.stringify(out).slice(0, 300)}`);
  // OneSignal responde 200 con id vacío y "errors" cuando ningún dispositivo estaba suscrito: se avisa para no dar un falso "enviado".
  const delivered = !!out?.id;
  if (!delivered) console.warn('[onesignal-push] sin dispositivos para', externalIds.join(','), JSON.stringify(out?.errors ?? out).slice(0, 300));
  return { sent: externalIds.length, delivered, onesignal: out };
}

// ¿Esa persona / puesto tiene al menos un dispositivo con avisos activos? true | false | null (no se pudo consultar).
async function hasActiveDevice(externalId: string): Promise<boolean | null> {
  const appId = Deno.env.get('ONESIGNAL_APP_ID');
  const key = Deno.env.get('ONESIGNAL_REST_API_KEY');
  if (!appId || !key) return null;
  try {
    const res = await fetch(`${OS_API}/apps/${appId}/users/by/external_id/${encodeURIComponent(externalId)}`, {
      headers: { Authorization: `Key ${key}` },
    });
    if (res.status === 404) return false;
    if (!res.ok) { console.warn('[onesignal-push] devices', externalId, res.status); return null; }
    const u = await res.json().catch(() => ({}));
    const subs: Array<Record<string, unknown>> = Array.isArray(u?.subscriptions) ? u.subscriptions : [];
    return subs.some((s) => String(s?.type || '').toLowerCase().includes('push') && s?.enabled !== false && Number(s?.notification_types ?? 1) > 0);
  } catch (e) {
    console.warn('[onesignal-push] devices', externalId, e instanceof Error ? e.message : e);
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  let payload: Record<string, unknown> = {};
  try { payload = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }

  const langOf = async (restaurantId: string) => {
    const { data: r } = await sb.from('restaurants').select('country').eq('id', restaurantId).maybeSingle();
    return TXT[String(r?.country || '').toUpperCase() === 'BR' ? 'pt' : 'es'];
  };

  // Usuario logueado que llama (JWT en Authorization) o null
  const userOf = async () => {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!jwt) return null;
    const { data, error } = await sb.auth.getUser(jwt);
    return error || !data?.user ? null : data.user;
  };

  // Locales que administra el usuario: misma regla que is_restaurant_manager() de la base (owner_id o perfil owner/admin).
  const managedBy = async (userId: string): Promise<string[]> => {
    const [{ data: own }, { data: prof }] = await Promise.all([
      sb.from('restaurants').select('id').eq('owner_id', userId).order('created_at'),
      sb.from('profiles').select('restaurant_id,role').eq('id', userId).in('role', ['owner', 'admin']),
    ]);
    const ids = new Set<string>();
    (own || []).forEach((r: { id: string }) => ids.add(r.id));
    (prof || []).forEach((r: { restaurant_id: string | null }) => { if (r.restaurant_id) ids.add(r.restaurant_id); });
    return [...ids];
  };

  try {
    // ---- Prueba: la pide el propio personal o el dueño logueado ----
    if (payload.action === 'test') {
      const user = await userOf();
      if (!user) return json({ error: 'no_auth' }, 401);
      const meta = user.app_metadata || {};
      let target: string | null = null;
      let restaurantId: string | null = null;
      if (meta.waiter_id) {
        const { data: w } = await sb.from('waiters').select('restaurant_id').eq('id', meta.waiter_id).maybeSingle();
        if (w) { target = `waiter_${meta.waiter_id}`; restaurantId = w.restaurant_id; }
      } else if (meta.staff === true && STAFF_ROLES.includes(String(meta.role)) && UUID.test(String(meta.restaurant_id || ''))) {
        target = `${meta.role}_${meta.restaurant_id}`;
        restaurantId = String(meta.restaurant_id);
      } else {
        // Dueño: el local es el que indica (si es suyo) o, si no, el primero que tenga
        const wanted = String(payload.restaurant_id || '');
        const mine = await managedBy(user.id);
        const rid = mine.includes(wanted) ? wanted : mine[0];
        if (rid) { target = `owner_${rid}`; restaurantId = rid; }
      }
      if (!target || !restaurantId) return json({ error: 'not_staff' }, 403);
      const t = await langOf(restaurantId);
      const out = await sendPush([target], `✅ ${t.test_title}`, t.test_body, crypto.randomUUID(), 'test');
      return json({ ok: true, ...out });
    }

    // ---- Dispositivos: el dueño pide ver quién tiene los avisos activos ----
    if (payload.action === 'devices') {
      const user = await userOf();
      if (!user) return json({ error: 'no_auth' }, 401);
      const rid = String(payload.restaurant_id || '');
      if (!UUID.test(rid)) return json({ error: 'bad_id' }, 400);
      const { data: r } = await sb.from('restaurants').select('id,delivery_enabled').eq('id', rid).maybeSingle();
      if (!r || !(await managedBy(user.id)).includes(rid)) return json({ error: 'forbidden' }, 403);
      const { data: ws } = await sb.from('waiters').select('id,name').eq('restaurant_id', rid).eq('is_active', true).order('created_at');
      const entries: Array<{ kind: string; role?: string; id?: string; name?: string; ext: string }> = [
        ...(ws || []).map((w: { id: string; name: string }) => ({ kind: 'waiter', id: w.id, name: w.name, ext: `waiter_${w.id}` })),
        { kind: 'role', role: 'cashier', ext: `cashier_${rid}` },
        { kind: 'role', role: 'kitchen', ext: `kitchen_${rid}` },
        ...(r.delivery_enabled ? [
          { kind: 'role', role: 'delivery', ext: `delivery_${rid}` },
          { kind: 'role', role: 'driver', ext: `driver_${rid}` },
        ] : []),
        { kind: 'role', role: 'owner', ext: `owner_${rid}` },
      ];
      const devices = await Promise.all(entries.map(async (e) => ({
        kind: e.kind, role: e.role, id: e.id, name: e.name, subscribed: await hasActiveDevice(e.ext),
      })));
      return json({ ok: true, devices });
    }

    // ---- Reaviso: lo despierta el cron cada minuto ----
    if (payload.action === 'escalate') {
      const nowMs = Date.now();
      // Se "reclaman" las filas de una sola vez: solo las que siguen sin atender y todavía no se reavisaron.
      const { data: rows, error: eerr } = await sb
        .from('notifications')
        .update({ escalated_at: new Date(nowMs).toISOString() })
        .eq('status', 'sent').is('escalated_at', null).in('type', CALL_TYPES)
        .lte('created_at', new Date(nowMs - LATE_AFTER_MS).toISOString())
        .gte('created_at', new Date(nowMs - LATE_MAX_AGE_MS).toISOString())
        .select('id,type,table_number,restaurant_id,waiter_id');
      if (eerr) throw eerr;

      const waitersCache = new Map<string, Array<{ id: string; name: string }>>();
      const results: Array<{ id: string; ok: boolean }> = [];
      for (const n of rows || []) {
        try {
          let list = waitersCache.get(n.restaurant_id);
          if (!list) {
            const { data: ws } = await sb.from('waiters').select('id,name').eq('restaurant_id', n.restaurant_id).eq('is_active', true);
            list = ws || [];
            waitersCache.set(n.restaurant_id, list);
          }
          // Dueño de la llamada: el mozo indicado o el asignado a la mesa
          let ownerId: string | null = n.waiter_id || null;
          if (!ownerId) {
            const { data: a } = await sb.from('table_assignments').select('waiter_id')
              .eq('restaurant_id', n.restaurant_id).eq('table_number', n.table_number)
              .not('waiter_id', 'is', null).limit(1);
            ownerId = a && a[0]?.waiter_id ? a[0].waiter_id : null;
          }
          const owner = ownerId ? list.find((w) => w.id === ownerId) : undefined;
          const others = list.filter((w) => w.id !== ownerId);
          const t = await langOf(n.restaurant_id);
          const isBill = n.type === 'request_bill';
          const title = `⏰ ${t.table} ${n.table_number ?? ''}`.trim();

          if (ownerId) {
            await sendPush([`waiter_${ownerId}`], title, isBill ? t.late_bill_mine : t.late_call_mine,
              await uuidFrom(`late_mine:${n.id}`), `late_${n.id}_m`);
          }
          if (others.length) {
            const base = isBill ? t.late_bill_other : t.late_call_other;
            const body = owner?.name ? `${base} (${t.late_of} ${owner.name})` : base;
            await sendPush(others.map((w) => `waiter_${w.id}`), title, body,
              await uuidFrom(`late_other:${n.id}`), `late_${n.id}_o`);
          }
          results.push({ id: n.id, ok: true });
        } catch (e) {
          console.error('[onesignal-push] escalate', n.id, e instanceof Error ? e.message : e);
          // Si falló el envío se libera la fila para reintentar el minuto siguiente (la idempotency_key evita duplicados).
          await sb.from('notifications').update({ escalated_at: null }).eq('id', n.id);
          results.push({ id: n.id, ok: false });
        }
      }
      return json({ ok: true, escalated: results.filter((x) => x.ok).length, results });
    }

    // ---- Aviso del mozo: lo dispara el trigger al insertar en `notifications` ----
    if (payload.action === 'notification') {
      const id = String(payload.id || '');
      if (!UUID.test(id)) return json({ error: 'bad_id' }, 400);

      // Se "reclama" la fila una sola vez: solo si es reciente, está en estado 'sent', es de tipo mozo y no se envió antes.
      const since = new Date(Date.now() - FRESH_MS).toISOString();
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

      const t = await langOf(claimed.restaurant_id);
      const title = `🔔 ${t.table} ${claimed.table_number ?? ''}`.trim();
      const out = await sendPush(ids.map((x) => `waiter_${x}`), title, t[claimed.type] || t.order, claimed.id, `n_${claimed.id}`);
      return json({ ok: true, ...out });
    }

    // ---- Eventos de cocina, delivery, repartidor, caja, cliente y stock: los disparan los triggers de la base ----
    if (payload.action === 'event') {
      const kind = String(payload.kind || '');
      const id = String(payload.id || '');
      if (!UUID.test(id)) return json({ error: 'bad_id' }, 400);
      const since = Date.now() - FRESH_MS;
      const fresh = (iso?: string | null) => !!iso && new Date(iso).getTime() >= since;

      let role = '';
      let restaurantId = '';
      let dedupId = id;
      let targets: string[] = []; // si queda vacío, se usa `<rol>_<local>`
      let openUrl = SITE_URL;     // a dónde lleva el aviso al tocarlo
      const titleKey = kind;
      let body = '';

      if (kind === 'kitchen_new') {
        const { data: o } = await sb.from('orders')
          .select('id,restaurant_id,table_number,source,delivery_id,status,kitchen_status,created_at').eq('id', id).maybeSingle();
        if (!o || o.kitchen_status !== 'pending' || o.status !== 'pending' || !fresh(o.created_at)) return json({ ok: true, skipped: 'no_aplica' });
        role = 'kitchen'; restaurantId = o.restaurant_id;
        if (o.delivery_id) dedupId = o.delivery_id; // un pedido de delivery puede tener varias filas en orders: un solo aviso
        const t = await langOf(restaurantId);
        body = o.source === 'delivery' || o.delivery_id ? t.delivery_word : `${t.table} ${o.table_number ?? ''}`.trim();
      } else if (kind === 'delivery_new') {
        const { data: d } = await sb.from('delivery_orders')
          .select('id,restaurant_id,status,created_at').eq('id', id).maybeSingle();
        if (!d || d.status !== 'pending' || !fresh(d.created_at)) return json({ ok: true, skipped: 'no_aplica' });
        role = 'delivery'; restaurantId = d.restaurant_id;
        body = (await langOf(restaurantId)).delivery_new_body;
      } else if (kind === 'driver_ready') {
        const { data: d } = await sb.from('delivery_orders')
          .select('id,restaurant_id,status,delivery_address,updated_at').eq('id', id).maybeSingle();
        if (!d || d.status !== 'ready_for_packing' || !fresh(d.updated_at)) return json({ ok: true, skipped: 'no_aplica' });
        role = 'driver'; restaurantId = d.restaurant_id;
        body = String(d.delivery_address || '').slice(0, 90);
      } else if (kind === 'cashier_payment') {
        const { data: p } = await sb.from('table_payment_requests')
          .select('id,restaurant_id,table_number,method_name,amount,status,created_at').eq('id', id).maybeSingle();
        if (!p || p.status !== 'pending' || !fresh(p.created_at)) return json({ ok: true, skipped: 'no_aplica' });
        role = 'cashier'; restaurantId = p.restaurant_id;
        const t = await langOf(restaurantId);
        body = [`${t.table} ${p.table_number ?? ''}`.trim(), p.method_name, p.amount != null ? String(p.amount) : ''].filter(Boolean).join(' · ');
      } else if (kind === 'client_ready') {
        // El pedido tarda en cocinarse, así que no se exige que sea "reciente" (2 min): se pide que siga abierto y no sea viejo.
        const { data: o } = await sb.from('orders')
          .select('id,restaurant_id,table_number,client_token,status,kitchen_status,created_at').eq('id', id).maybeSingle();
        if (!o || !o.client_token || !CLIENT_TOKEN.test(String(o.client_token))) return json({ ok: true, skipped: 'no_aplica' });
        if (o.kitchen_status !== 'ready' || ['paid', 'cancelled', 'delivered'].includes(String(o.status))) return json({ ok: true, skipped: 'no_aplica' });
        if (Date.now() - new Date(o.created_at).getTime() > CLIENT_READY_MAX_AGE_MS) return json({ ok: true, skipped: 'viejo' });
        role = 'client'; restaurantId = o.restaurant_id;
        targets = [`client_${o.client_token}`];
        const t = await langOf(restaurantId);
        body = `${t.table} ${o.table_number ?? ''} · ${t.client_ready_body}`.trim();
        openUrl = `${SITE_URL}?r=${encodeURIComponent(restaurantId)}&mesa=${encodeURIComponent(String(o.table_number ?? ''))}`;
      } else if (kind === 'stock_low') {
        // Producto que llegó al stock mínimo: avisa a la caja y al dueño. `id` es el de la fila de `notifications`.
        const { data: n } = await sb.from('notifications')
          .select('id,restaurant_id,type,message,created_at').eq('id', id).maybeSingle();
        if (!n || n.type !== 'stock_low' || !fresh(n.created_at)) return json({ ok: true, skipped: 'no_aplica' });
        role = 'cashier'; restaurantId = n.restaurant_id;
        targets = [`cashier_${restaurantId}`, `owner_${restaurantId}`];
        body = String(n.message || '').replace(/^Stock m[ií]nimo:\s*/i, '').slice(0, 120);
      } else if (kind === 'cash_difference') {
        // Diferencia en cambio de turno o cierre: avisa a la caja y al dueño. `id` es el de la fila de `notifications`.
        const { data: n } = await sb.from('notifications')
          .select('id,restaurant_id,type,table_number,message,created_at').eq('id', id).maybeSingle();
        if (!n || (n.type !== 'cash_difference' && !(n.type === 'alert' && n.table_number === 'CAJA')) || !fresh(n.created_at)) return json({ ok: true, skipped: 'no_aplica' });
        role = 'cashier'; restaurantId = n.restaurant_id;
        targets = [`cashier_${restaurantId}`, `owner_${restaurantId}`];
        body = String(n.message || '').slice(0, 140);
      } else {
        return json({ error: 'unknown_kind' }, 400);
      }

      // Se "reclama" una sola vez por tipo y pedido: si ya se envió, no se repite (aunque llamen a esta URL desde afuera).
      const { error: ierr } = await sb.from('push_event_log').insert({ key: `${kind}:${dedupId}` });
      if (ierr) {
        if ((ierr as { code?: string }).code === '23505') return json({ ok: true, skipped: 'ya_enviado' });
        throw ierr;
      }

      const t = await langOf(restaurantId);
      const out = await sendPush(
        targets.length ? targets : [`${role}_${restaurantId}`], t[titleKey], body || t.delivery_new_body,
        await uuidFrom(`${kind}:${dedupId}`), `${kind}_${dedupId}`, 600, openUrl,
      );
      return json({ ok: true, ...out });
    }

    return json({ error: 'unknown_action' }, 400);
  } catch (e) {
    console.error('[onesignal-push]', e instanceof Error ? e.message : e);
    return json({ error: 'push_failed', detail: e instanceof Error ? e.message : String(e) }, 500);
  }
});
