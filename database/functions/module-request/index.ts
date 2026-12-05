// module-request: el dueño pide la baja de un modulo contratado (Salon o Inventario).
// Guarda la solicitud en module_requests (fuente de verdad) y avisa por correo a soporte tecnico.
// El correo sale por SMTP (Google). Secretos: SMTP_USER y SMTP_PASS (contrasena de aplicacion) obligatorios;
// SMTP_HOST (smtp.gmail.com), SMTP_PORT (465), MAIL_FROM y SUPPORT_EMAIL opcionales.
// Supabase bloquea la salida por los puertos 25 y 587: usar 465.
// Sin SMTP_USER/SMTP_PASS la solicitud igual queda guardada y se ve en el admin maestro (Solicitudes de baja).
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const LABEL: Record<string, string> = { salon: "Atención en el salón", inventory: "Inventario" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "unauthorized" }, 401);

  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const module = String(body?.module ?? "");
  if (!["salon", "inventory"].includes(module)) return json({ error: "bad_module" }, 400);

  const sb = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  // Local del dueño (owner_id o perfil owner/admin). El personal con PIN no puede pedir bajas.
  if (user.app_metadata?.staff === true) return json({ error: "forbidden" }, 403);
  let { data: rest } = await sb.from("restaurants").select("id, name, country").eq("owner_id", user.id).limit(1).maybeSingle();
  if (!rest) {
    const { data: prof } = await sb.from("profiles").select("restaurant_id, role").eq("id", user.id).maybeSingle();
    if (prof?.restaurant_id && ["owner", "admin"].includes(String(prof.role))) {
      ({ data: rest } = await sb.from("restaurants").select("id, name, country").eq("id", prof.restaurant_id).maybeSingle());
    }
  }
  if (!rest) return json({ error: "forbidden" }, 403);

  // Solo tiene sentido pedir la baja de un modulo realmente contratado
  const { data: paid } = await sb.rpc("restaurant_paid_modules", { p_restaurant_id: rest.id });
  if (!Array.isArray(paid) || !paid.includes(module)) return json({ ok: true, skipped: "not_paid" });

  // No repetir: si ya hay una solicitud pendiente de ese modulo, no se vuelve a avisar
  const { data: dup } = await sb.from("module_requests").select("id").eq("restaurant_id", rest.id).eq("module", module).eq("status", "pending").limit(1).maybeSingle();
  if (dup) return json({ ok: true, duplicate: true });

  const { data: reqRow, error } = await sb.from("module_requests")
    .insert({ restaurant_id: rest.id, module, kind: "cancel", requested_by: user.id, requester_email: user.email ?? null })
    .select("id").single();
  if (error || !reqRow) { console.error("module-request insert", error); return json({ error: "internal" }, 500); }

  // Correo a soporte tecnico (mejor esfuerzo: si falla, la solicitud ya esta guardada)
  let sent = false;
  const smtpUser = Deno.env.get("SMTP_USER");
  // Google muestra la contrasena de aplicacion en grupos de 4: se aceptan los espacios
  const smtpPass = Deno.env.get("SMTP_PASS")?.replace(/\s+/g, "");
  if (smtpUser && smtpPass) {
    const to = Deno.env.get("SUPPORT_EMAIL") || "alastecno24@gmail.com";
    const from = Deno.env.get("MAIL_FROM") || `Alas Delivery <${smtpUser}>`;
    const when = new Date().toLocaleString("es-AR", { timeZone: "America/Sao_Paulo" });
    const html = `<p>El cliente solicitó la baja de un módulo. Hay que comunicarse con él para gestionarla.</p>
      <ul>
        <li><b>Local:</b> ${esc(rest.name)}</li>
        <li><b>Módulo:</b> ${esc(LABEL[module])}</li>
        <li><b>Correo del cliente:</b> ${esc(user.email)}</li>
        <li><b>País:</b> ${esc(rest.country)}</li>
        <li><b>Fecha:</b> ${esc(when)} (hora de São Paulo)</li>
        <li><b>ID del local:</b> ${esc(rest.id)}</li>
      </ul>`;
    try {
      const port = Number(Deno.env.get("SMTP_PORT") || 465);
      const transport = nodemailer.createTransport({
        host: Deno.env.get("SMTP_HOST") || "smtp.gmail.com",
        port, secure: port === 465, auth: { user: smtpUser, pass: smtpPass },
        connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
      });
      await transport.sendMail({
        from, to, replyTo: user.email ?? undefined,
        subject: `Solicitud de baja: ${LABEL[module]} — ${rest.name}`, html,
      });
      sent = true;
    } catch (e) { console.error("smtp", e instanceof Error ? e.message : e); }
    if (sent) await sb.from("module_requests").update({ email_sent: true }).eq("id", reqRow.id);
  } else {
    console.warn("smtp: faltan SMTP_USER / SMTP_PASS");
  }
  return json({ ok: true, email_sent: sent });
});
