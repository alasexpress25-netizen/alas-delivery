// Edge Function "mesa": los clientes sentados en una mesa (QR) miran el menu, piden, ven SUS pedidos,
// llaman al mozo y piden la cuenta. Una mesa admite varios clientes (cada dispositivo manda un client token)
// y cada uno ve y paga lo suyo. El cliente NUNCA escribe directo en la base: todo pasa por aca,
// con precios tomados de la base, suscripcion vigente y limites anti-abuso. Mismo patron que "tienda".
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (code: string, status: number, error: string) => json({ error, code }, status);

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/i;
const TABLE = /^[A-Za-z0-9 _.-]{1,20}$/;
const CLIENT = /^[A-Za-z0-9_-]{16,64}$/;

// ---- Limites anti-abuso ----
const TABLE_OPEN_CAP = 20;        // pedidos de clientes abiertos (sin cobrar) por mesa, entre todos los clientes
const ORDER_LIMIT_TABLE = 10;     // pedidos por mesa cada 10 min
const ORDER_LIMIT_LOCAL = 40;     // pedidos de clientes por local cada 10 min
const CALL_LIMIT_TABLE = 6;       // avisos (mozo/cuenta) por mesa cada 10 min
const CALL_DEDUPE_MIN = 3;        // mismo aviso sin atender: no se repite antes de 3 min
const MAX_LINES = 40;
const MAX_QTY = 20;

const minutesAgo = (m: number) => new Date(Date.now() - m * 60000).toISOString();

async function subscriptionOk(rid: string): Promise<boolean> {
  const { data, error } = await sb.rpc("restaurant_subscription_active", { p_restaurant_id: rid });
  if (error) { console.error("subscription check", error); return false; }
  return data === true;
}

// El plan (o la prueba) del local debe incluir el modulo salon
async function salonModuleOk(rid: string): Promise<boolean> {
  const { data, error } = await sb.rpc("restaurant_has_module", { p_restaurant_id: rid, p_module: "salon" });
  if (error) { console.error("module check", error); return false; }
  return data === true;
}

type Ctx = { rid: string; restaurant: any; table: any; waiterId: string | null; waiterName: string | null };

// Valida local + salon + suscripcion + modulo + mesa. Devuelve el contexto o una Response de error.
async function resolve(ref: unknown, mesa: unknown): Promise<Ctx | Response> {
  const r = String(ref ?? ""), m = String(mesa ?? "").trim();
  if (!m || !TABLE.test(m)) return fail("bad_table", 400, "Mesa inválida");
  const col = UUID.test(r) ? "id" : SLUG.test(r) ? "slug" : null;
  if (!col) return fail("bad_restaurant", 400, "Local inválido");
  const { data: rest } = await sb.from("restaurants")
    .select("id, name, slug, logo_url, settings, currency, idioma, salon_enabled").eq(col, r).maybeSingle();
  if (!rest) return fail("restaurant_not_found", 404, "Restaurante no encontrado");
  if (!rest.salon_enabled || !(await subscriptionOk(rest.id)) || !(await salonModuleOk(rest.id))) {
    return fail("salon_unavailable", 403, "Este local no está tomando pedidos desde la mesa por el momento.");
  }
  const { data: table } = await sb.from("tables").select("id, table_number, is_active, status")
    .eq("restaurant_id", rest.id).eq("table_number", m).maybeSingle();
  if (!table || table.is_active === false) return fail("table_not_found", 404, "La mesa no existe o está deshabilitada.");
  const n = parseInt(m, 10);
  if (Number.isFinite(n)) {
    const { data: qr } = await sb.from("qr_codes").select("enabled").eq("restaurant_id", rest.id).eq("type", "table").eq("table_number", n).maybeSingle();
    if (qr && qr.enabled === false) return fail("table_not_found", 404, "La mesa no existe o está deshabilitada.");
  }
  const { data: asg } = await sb.from("table_assignments").select("waiter_id").eq("restaurant_id", rest.id).eq("table_number", m).not("waiter_id", "is", null).limit(1).maybeSingle();
  let waiterName: string | null = null;
  if (asg?.waiter_id) {
    const { data: w } = await sb.from("waiters").select("name, is_active").eq("id", asg.waiter_id).eq("restaurant_id", rest.id).maybeSingle();
    waiterName = w?.name ?? null;
  }
  return { rid: rest.id, restaurant: rest, table, waiterId: asg?.waiter_id ?? null, waiterName };
}
const isErr = (x: Ctx | Response): x is Response => x instanceof Response;

// Una mesa reservada no admite pedidos del cliente.
const reservedBlock = (c: Ctx) =>
  c.table.status === "reservada"
    ? fail("table_reserved", 409, "Esta mesa está reservada. Pedile al mozo que te la habilite.")
    : null;

// ---- Misma regla que el panel del mozo: un item va a cocina si su estacion es cocina ----
const station = (m: any) => String(m.assigned_to || m.category || "cocina").toLowerCase();
const needsKitchen = (items: any[]) => items.some((i) => ["cocina", "kitchen"].includes(station(i)));

// Nombre opcional del cliente: texto corto, sin caracteres de control ni < >
const cleanName = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 30) || null;

async function getMenu(url: URL) {
  const c = await resolve(url.searchParams.get("r"), url.searchParams.get("mesa"));
  if (isErr(c)) return c;
  const blocked = reservedBlock(c);
  if (blocked) return blocked;
  const { data: items, error } = await sb.from("menu_items")
    .select("id, name, price, subcategory, category, description, image_url")
    .eq("restaurant_id", c.rid).eq("show_in_salon", true).order("subcategory").order("name");
  if (error) return fail("menu_error", 500, "Error cargando el menú");
  return json({
    success: true,
    restaurant: {
      id: c.rid, name: c.restaurant.name, logo_url: c.restaurant.logo_url, currency: c.restaurant.currency ?? null,
      primaryColor: c.restaurant.settings?.primaryColor || "#ea580c",
    },
    table: String(c.table.table_number),
    waiter: c.waiterName,
    items: items ?? [],
  });
}

// Cada cliente ve solo SUS pedidos (los del mismo client token)
async function getOrders(url: URL) {
  const c = await resolve(url.searchParams.get("r"), url.searchParams.get("mesa"));
  if (isErr(c)) return c;
  const client = String(url.searchParams.get("client") ?? "");
  if (!CLIENT.test(client)) return json({ success: true, orders: [] });
  const { data } = await sb.from("orders")
    .select("id, items, total_amount, status, kitchen_status, created_at")
    .eq("restaurant_id", c.rid).eq("table_number", String(c.table.table_number)).eq("client_token", client)
    .gte("created_at", minutesAgo(12 * 60)).not("status", "in", "(paid,cancelled)").order("created_at");
  return json({ success: true, orders: (data ?? []).filter((o: any) => Array.isArray(o.items)) });
}

async function createOrder(body: any) {
  const c = await resolve(body?.r, body?.mesa);
  if (isErr(c)) return c;
  const blocked = reservedBlock(c);
  if (blocked) return blocked;
  const client = String(body?.client ?? "");
  if (!CLIENT.test(client)) return fail("bad_client", 400, "Cliente inválido");
  const clientName = cleanName(body?.name);
  const { items } = body ?? {};
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_LINES) return fail("empty_order", 400, "No hay items en el pedido");

  const tn = String(c.table.table_number);
  const [t, l, open] = await Promise.all([
    sb.from("orders").select("id", { count: "exact", head: true }).eq("restaurant_id", c.rid).eq("table_number", tn).eq("source", "qr").gte("created_at", minutesAgo(10)),
    sb.from("orders").select("id", { count: "exact", head: true }).eq("restaurant_id", c.rid).eq("source", "qr").gte("created_at", minutesAgo(10)),
    sb.from("orders").select("id", { count: "exact", head: true }).eq("restaurant_id", c.rid).eq("table_number", tn).eq("source", "qr").gte("created_at", minutesAgo(12 * 60)).not("status", "in", "(paid,cancelled)"),
  ]);
  if ((open.count ?? 0) >= TABLE_OPEN_CAP) return fail("table_full", 429, "Esta mesa llegó al máximo de pedidos. Llamá al mozo.");
  if ((t.count ?? 0) >= ORDER_LIMIT_TABLE || (l.count ?? 0) >= ORDER_LIMIT_LOCAL) {
    return fail("rate_limited", 429, "Demasiados pedidos seguidos. Esperá unos minutos o llamá al mozo.");
  }

  // Precios y estaciones reales desde la base: el cliente no los puede alterar
  const ids = items.map((i: any) => i?.id).filter((x: unknown) => typeof x === "string" && UUID.test(x as string));
  const { data: menu } = await sb.from("menu_items").select("id, name, price, category, assigned_to")
    .eq("restaurant_id", c.rid).eq("show_in_salon", true).in("id", ids);
  const byId = new Map((menu ?? []).map((m: any) => [m.id, m]));
  const merged = new Map<string, any>();
  for (const ci of items) {
    const db = byId.get(ci?.id);
    if (!db) continue;
    const qty = Math.min(MAX_QTY, Math.max(1, parseInt(ci.qty) || 1));
    const prev = merged.get(db.id);
    if (prev) prev.qty = Math.min(MAX_QTY, prev.qty + qty);
    else merged.set(db.id, { id: db.id, name: db.name, qty, price: Number(db.price), category: db.category || "cocina", ...(db.assigned_to ? { assigned_to: db.assigned_to } : {}) });
  }
  const cart = [...merged.values()];
  if (!cart.length) return fail("no_valid_items", 400, "Ningún item válido en el pedido");
  const total = cart.reduce((s, i) => s + i.qty * i.price, 0);
  const toKitchen = needsKitchen(cart);

  const { data: order, error } = await sb.from("orders").insert({
    restaurant_id: c.rid, table_number: tn, items: cart, total_amount: total, status: "pending",
    kitchen_status: toKitchen ? "pending" : "ready", group_name: "General", source: "qr", client_token: client, client_name: clientName,
    waiter_id: c.waiterId, waiter_name: c.waiterName,
  }).select("id").single();
  if (error || !order) { console.error("order insert", error); return fail("order_error", 500, "Error creando el pedido"); }

  const notes: any[] = [];
  if (toKitchen) {
    notes.push({ restaurant_id: c.rid, table_number: tn, type: "new_order", status: "sent", message: `Nueva orden Mesa ${tn}`, group_name: "General", waiter_id: c.waiterId });
    notes.push({ restaurant_id: c.rid, table_number: tn, type: "order", status: "sent", message: `Pedido del cliente Mesa ${tn}`, group_name: "General", waiter_id: c.waiterId });
  } else {
    // Solo bebidas/bar: no pasa por cocina, el mozo lo lleva ya
    notes.push({ restaurant_id: c.rid, table_number: tn, type: "notif_order_ready", status: "sent", message: `Pedido Listo Mesa ${tn}`, group_name: "General", waiter_id: c.waiterId });
  }
  const { error: nErr } = await sb.from("notifications").insert(notes);
  if (nErr) console.error("notifications", nErr);
  if (c.table.status !== "ocupada") await sb.from("tables").update({ status: "ocupada", reserved_by: null, reservation_date: null }).eq("id", c.table.id);

  return json({ success: true, orderId: order.id, total, toKitchen });
}

// El cliente cancela SU pedido: si lleva cocina, hasta que empiece a prepararse; si es solo bebidas/bar, hasta que el mozo lo entregue.
async function cancelOrder(body: any) {
  const c = await resolve(body?.r, body?.mesa);
  if (isErr(c)) return c;
  const client = String(body?.client ?? "");
  if (!CLIENT.test(client)) return fail("bad_client", 400, "Cliente inválido");
  const orderId = String(body?.orderId ?? "");
  if (!UUID.test(orderId)) return fail("bad_order", 400, "Pedido inválido");
  const { data, error } = await sb.rpc("mesa_customer_cancel_order", { p_order_id: orderId, p_client_token: client, p_restaurant_id: c.rid });
  if (error) { console.error("cancel order", error); return fail("cancel_error", 500, "No se pudo cancelar el pedido"); }
  if (data?.ok) return json({ success: true });
  if (data?.code === "already_delivered") return fail("already_delivered", 409, "El mozo ya entregó tu pedido y no puede cancelarse.");
  if (data?.code === "in_kitchen") return fail("in_kitchen", 409, "Tu pedido ya entró a cocina y no puede cancelarse.");
  return fail("order_not_found", 404, "Pedido no encontrado");
}

async function callStaff(body: any) {
  const c = await resolve(body?.r, body?.mesa);
  if (isErr(c)) return c;
  const type = body?.type === "request_bill" ? "request_bill" : body?.type === "call_waiter" ? "call_waiter" : null;
  if (!type) return fail("bad_type", 400, "Aviso inválido");
  const tn = String(c.table.table_number);
  const [dup, all] = await Promise.all([
    sb.from("notifications").select("id", { count: "exact", head: true }).eq("restaurant_id", c.rid).eq("table_number", tn).eq("type", type).eq("status", "sent").gte("created_at", minutesAgo(CALL_DEDUPE_MIN)),
    sb.from("notifications").select("id", { count: "exact", head: true }).eq("restaurant_id", c.rid).eq("table_number", tn).in("type", ["call_waiter", "request_bill"]).gte("created_at", minutesAgo(10)),
  ]);
  if ((dup.count ?? 0) > 0) return json({ success: true, already: true });          // ya avisado, el mozo lo va a ver
  if ((all.count ?? 0) >= CALL_LIMIT_TABLE) return fail("rate_limited", 429, "Ya avisaste varias veces. El mozo va en camino.");
  const { error } = await sb.from("notifications").insert({
    restaurant_id: c.rid, table_number: tn, type, status: "sent", group_name: "General", waiter_id: c.waiterId,
    message: type === "call_waiter" ? `Llaman Mesa ${tn}` : `Piden la cuenta Mesa ${tn}`,
  });
  if (error) { console.error("call insert", error); return fail("call_error", 500, "No se pudo enviar el aviso"); }
  return json({ success: true });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean);
    const a = parts[parts.indexOf("mesa") + 1];
    if (req.method === "GET" && a === "menu") return await getMenu(url);
    if (req.method === "GET" && a === "orders") return await getOrders(url);
    if (req.method === "POST" && (a === "order" || a === "call" || a === "cancel")) {
      let body: any; try { body = await req.json(); } catch { return fail("bad_request", 400, "bad_request"); }
      return a === "order" ? await createOrder(body) : a === "cancel" ? await cancelOrder(body) : await callStaff(body);
    }
    return fail("not_found", 404, "not_found");
  } catch (e) {
    console.error("mesa error", e);
    return fail("internal", 500, "Error interno");
  }
});
