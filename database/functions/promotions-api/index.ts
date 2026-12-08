// promotions-api: Registro de clientes frecuentes, validación de cupones y envío de promociones por email.
// Deploy con: supabase functions deploy promotions-api --no-verify-jwt
// (Las acciones de tienda son públicas por restaurante; las acciones de admin verifican JWT + dueño/admin).
// Secretos opcionales para envío de email (usa el primero disponible):
//   - RESEND_API_KEY (+ MAIL_FROM opcional)
//   - SMTP_USER + SMTP_PASS (+ SMTP_HOST, SMTP_PORT=465, MAIL_FROM opcionales; igual que module-request)
// Secretos opcionales para push: ONESIGNAL_APP_ID, ONESIGNAL_REST_API_KEY

import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), {
    status: s,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!)
  );

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TABLE_RE = /^[A-Za-z0-9 _.-]{1,20}$/;
const CLIENT_RE = /^[A-Za-z0-9_-]{16,64}$/;

async function resolveRestaurantId(sb: ReturnType<typeof createClient>, body: Record<string, unknown>): Promise<string | null> {
  const rawId = typeof body.restaurantId === "string" ? body.restaurantId.trim() : "";
  if (rawId && /^[0-9a-f-]{36}$/i.test(rawId)) return rawId;
  const slug = typeof body.slug === "string" ? body.slug.trim() : "";
  if (!slug) return null;
  const { data } = await sb.from("restaurants").select("id").eq("slug", slug).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function verifyManager(
  sb: ReturnType<typeof createClient>,
  url: string,
  anonKey: string,
  authHeader: string,
  restaurantId: string
): Promise<{ ok: true; userId: string } | { ok: false; status: number; error: string }> {
  if (!authHeader) return { ok: false, status: 401, error: "unauthorized" };
  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return { ok: false, status: 401, error: "unauthorized" };
  if (user.app_metadata?.staff === true) return { ok: false, status: 403, error: "forbidden" };

  const { data: owned } = await sb
    .from("restaurants")
    .select("id")
    .eq("id", restaurantId)
    .eq("owner_id", user.id)
    .limit(1)
    .maybeSingle();

  if (owned) return { ok: true, userId: user.id };

  const { data: prof } = await sb
    .from("profiles")
    .select("restaurant_id, role")
    .eq("id", user.id)
    .maybeSingle();

  if (
    prof?.restaurant_id === restaurantId &&
    ["owner", "admin"].includes(String(prof.role || "").toLowerCase())
  ) {
    return { ok: true, userId: user.id };
  }

  return { ok: false, status: 403, error: "forbidden" };
}

function buildPromoEmailHtml(opts: {
  restaurantName: string;
  customerName: string;
  subject: string;
  bodyText: string;
  coupon?: {
    code: string;
    discount_type: string;
    discount_value: number;
    min_order_amount?: number;
    expires_at?: string | null;
  } | null;
  storeUrl?: string | null;
}): string {
  const bodyHtml = esc(opts.bodyText).replace(/\n/g, "<br>");
  const discountLabel = opts.coupon
    ? opts.coupon.discount_type === "percent"
      ? `${opts.coupon.discount_value}% OFF`
      : `$${Number(opts.coupon.discount_value).toFixed(2)} OFF`
    : "";

  const couponBlock = opts.coupon
    ? `<div style="margin:20px 0;padding:18px;border-radius:12px;background:#fff7ed;border:2px dashed #ea580c;text-align:center;">
         <div style="font-size:12px;text-transform:uppercase;letter-spacing:1px;color:#9a3412;font-weight:700;">Cupón de descuento</div>
         <div style="font-size:26px;font-weight:900;letter-spacing:2px;color:#0f172a;margin:6px 0;">${esc(opts.coupon.code)}</div>
         <div style="font-size:15px;font-weight:700;color:#ea580c;">${esc(discountLabel)}</div>
         ${Number(opts.coupon.min_order_amount || 0) > 0 ? `<div style="font-size:12px;color:#64748b;margin-top:4px;">Compra mínima: $${esc(Number(opts.coupon.min_order_amount).toFixed(2))}</div>` : ""}
         ${opts.coupon.expires_at ? `<div style="font-size:12px;color:#64748b;margin-top:2px;">Válido hasta: ${esc(new Date(opts.coupon.expires_at).toLocaleDateString("es-AR"))}</div>` : ""}
       </div>`
    : "";

  const ctaBlock = opts.storeUrl
    ? `<div style="margin-top:22px;text-align:center;">
         <a href="${esc(opts.storeUrl)}" style="display:inline-block;padding:12px 24px;border-radius:10px;background:#ea580c;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;">Ir a la tienda</a>
       </div>`
    : "";

  return `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#f8fafc;color:#0f172a;">
      <div style="background:#ffffff;border-radius:16px;padding:28px;border:1px solid #e2e8f0;">
        <div style="font-size:13px;font-weight:700;color:#ea580c;text-transform:uppercase;letter-spacing:.05em;">${esc(opts.restaurantName)}</div>
        <h2 style="margin:8px 0 14px;font-size:20px;color:#0f172a;">${esc(opts.subject)}</h2>
        <p style="font-size:14px;color:#475569;margin:0 0 12px;">Hola ${esc(opts.customerName || "cliente")},</p>
        <div style="font-size:15px;line-height:1.55;color:#1e293b;">${bodyHtml}</div>
        ${couponBlock}
        ${ctaBlock}
        <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0 12px;">
        <p style="font-size:11px;color:#94a3b8;margin:0;">Recibís este mensaje porque te registraste y aceptaste recibir promociones y cupones de ${esc(opts.restaurantName)}.</p>
      </div>
    </div>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "bad_request" }, 400);
  }

  const action = String(body.action || "");
  const sb = createClient(url, serviceKey, { auth: { persistSession: false } });

  // ── Acciones públicas de tienda y mesas (sin JWT, acotadas al restaurante/mesa/clientToken) ──
  if ([
    "register_customer",
    "check_coupon",
    "customer_status",
    "record_order_promo",
    "link_table_customer",
    "table_promo_status",
    "apply_table_coupon",
  ].includes(action)) {
    const restaurantId = await resolveRestaurantId(sb, body);
    if (!restaurantId) return json({ ok: false, error: "restaurant_not_found" }, 404);

    if (action === "register_customer") {
      const { data, error } = await sb.rpc("register_customer_club", {
        p_restaurant_id: restaurantId,
        p_name: String(body.name ?? ""),
        p_phone: String(body.phone ?? ""),
        p_address: body.address ? String(body.address) : null,
        p_email: body.email ? String(body.email) : null,
        p_promo_consent: Boolean(body.promoConsent),
        p_notify_consent: Boolean(body.notifyConsent),
      });
      if (error) return json({ ok: false, error: "rpc_failed" }, 500);
      return json(data);
    }

    if (action === "customer_status") {
      const { data, error } = await sb.rpc("get_customer_loyalty_status", {
        p_restaurant_id: restaurantId,
        p_email: body.email ? String(body.email) : null,
        p_phone: body.phone ? String(body.phone) : null,
      });
      if (error) return json({ ok: false, error: "rpc_failed" }, 500);
      return json(data);
    }

    if (action === "check_coupon") {
      const subtotal = Number(body.subtotal ?? 0);
      const { data, error } = await sb.rpc("validate_promo_coupon", {
        p_restaurant_id: restaurantId,
        p_code: String(body.code ?? ""),
        p_subtotal: Number.isFinite(subtotal) ? subtotal : 0,
        p_email: body.email ? String(body.email) : null,
        p_phone: body.phone ? String(body.phone) : null,
      });
      if (error) return json({ ok: false, error: "rpc_failed" }, 500);
      return json(data);
    }

    if (action === "record_order_promo") {
      const orderId = typeof body.orderId === "string" ? body.orderId.trim() : "";
      if (!/^[0-9a-f-]{36}$/i.test(orderId)) return json({ ok: false, error: "invalid_order_id" }, 400);
      const { data, error } = await sb.rpc("record_order_promo_details", {
        p_restaurant_id: restaurantId,
        p_delivery_order_id: orderId,
        p_email: body.email ? String(body.email) : null,
        p_phone: body.phone ? String(body.phone) : null,
        p_name: body.name ? String(body.name) : null,
        p_address: body.address ? String(body.address) : null,
        p_promo_consent: Boolean(body.promoConsent),
        p_notify_consent: Boolean(body.notifyConsent),
        p_coupon_code: body.couponCode ? String(body.couponCode) : null,
      });
      if (error) return json({ ok: false, error: "rpc_failed" }, 500);
      return json(data);
    }

    if (action === "link_table_customer") {
      const table = String(body.table ?? "").trim();
      const clientToken = String(body.clientToken ?? "").trim();
      if (!TABLE_RE.test(table) || !CLIENT_RE.test(clientToken)) {
        return json({ ok: false, code: "bad_table_client" }, 400);
      }
      const { data, error } = await sb.rpc("link_table_customer", {
        p_restaurant_id: restaurantId,
        p_table_number: table,
        p_client_token: clientToken,
        p_name: String(body.name ?? ""),
        p_phone: body.phone ? String(body.phone) : null,
        p_email: body.email ? String(body.email) : null,
        p_promo_consent: Boolean(body.promoConsent),
        p_notify_consent: Boolean(body.notifyConsent),
      });
      if (error) return json({ ok: false, error: "rpc_failed" }, 500);
      return json(data);
    }

    if (action === "table_promo_status") {
      const table = String(body.table ?? "").trim();
      const clientToken = String(body.clientToken ?? "").trim();
      if (!TABLE_RE.test(table) || !CLIENT_RE.test(clientToken)) {
        return json({ ok: false, code: "bad_table_client" }, 400);
      }
      const { data, error } = await sb.rpc("get_table_promo_status", {
        p_restaurant_id: restaurantId,
        p_table_number: table,
        p_client_token: clientToken,
      });
      if (error) return json({ ok: false, error: "rpc_failed" }, 500);
      return json(data);
    }

    if (action === "apply_table_coupon") {
      const table = String(body.table ?? "").trim();
      const clientToken = String(body.clientToken ?? "").trim();
      if (!TABLE_RE.test(table) || !CLIENT_RE.test(clientToken)) {
        return json({ ok: false, code: "bad_table_client" }, 400);
      }
      const { data, error } = await sb.rpc("apply_table_promo_coupon", {
        p_restaurant_id: restaurantId,
        p_table_number: table,
        p_client_token: clientToken,
        p_order_ids: null,
        p_code: String(body.code ?? ""),
        p_email: body.email ? String(body.email) : null,
        p_phone: body.phone ? String(body.phone) : null,
      });
      if (error) return json({ ok: false, error: "rpc_failed" }, 500);
      return json(data);
    }
  }

  // ── Acción de administrador: enviar promoción por email (y push opcional) ──
  if (action === "send_promotion") {
    const restaurantId = await resolveRestaurantId(sb, body);
    if (!restaurantId) return json({ ok: false, error: "restaurant_not_found" }, 400);

    const auth = await verifyManager(sb, url, anonKey, req.headers.get("Authorization") ?? "", restaurantId);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

    const subject = String(body.subject ?? "").trim().slice(0, 200);
    const bodyText = String(body.body ?? "").trim().slice(0, 5000);
    if (!subject || !bodyText) return json({ ok: false, error: "subject_and_body_required" }, 400);

    const targetFilter = body.targetFilter === "min_purchases" ? "min_purchases" : "all_opted_in";
    const minPurchases = Math.max(0, Number(body.minPurchases ?? 0) || 0);
    const sendEmail = body.sendEmail !== false;
    const sendPush = Boolean(body.sendPush);
    const storeUrl = typeof body.storeUrl === "string" && /^https?:\/\//i.test(body.storeUrl) ? body.storeUrl : null;

    const { data: rest } = await sb.from("restaurants").select("id, name, slug").eq("id", restaurantId).maybeSingle();
    if (!rest) return json({ ok: false, error: "restaurant_not_found" }, 404);

    let coupon: {
      id: string;
      code: string;
      discount_type: string;
      discount_value: number;
      min_order_amount: number;
      expires_at: string | null;
    } | null = null;

    if (typeof body.couponId === "string" && /^[0-9a-f-]{36}$/i.test(body.couponId)) {
      const { data: cRow } = await sb
        .from("promo_coupons")
        .select("id, code, discount_type, discount_value, min_order_amount, expires_at")
        .eq("id", body.couponId)
        .eq("restaurant_id", restaurantId)
        .maybeSingle();
      if (cRow) coupon = cRow;
    }

    let custQuery = sb
      .from("delivery_customers")
      .select("id, name, email, purchase_count, promo_consent, is_registered")
      .eq("restaurant_id", restaurantId)
      .eq("is_registered", true)
      .eq("promo_consent", true)
      .not("email", "is", null);

    if (targetFilter === "min_purchases" && minPurchases > 0) {
      custQuery = custQuery.gte("purchase_count", minPurchases);
    }

    const { data: rawCusts, error: custErr } = await custQuery;
    if (custErr) return json({ ok: false, error: "customers_query_failed" }, 500);

    const seenEmails = new Set<string>();
    const recipients = (rawCusts || []).filter((c) => {
      const em = String(c.email || "").trim().toLowerCase();
      if (!EMAIL_RE.test(em) || seenEmails.has(em)) return false;
      seenEmails.add(em);
      return true;
    });

    const resendKey = Deno.env.get("RESEND_API_KEY")?.trim();
    const smtpUser = Deno.env.get("SMTP_USER")?.trim();
    const smtpPass = Deno.env.get("SMTP_PASS")?.replace(/\s+/g, "");
    const emailConfigured = Boolean(resendKey || (smtpUser && smtpPass));

    let emailsSent = 0;
    let emailErrors = 0;

    if (sendEmail && emailConfigured && recipients.length > 0) {
      const mailFrom = Deno.env.get("MAIL_FROM") || (smtpUser ? `${rest.name} <${smtpUser}>` : `${rest.name} <onboarding@resend.dev>`);

      if (resendKey) {
        for (const r of recipients) {
          const em = String(r.email).trim().toLowerCase();
          const html = buildPromoEmailHtml({
            restaurantName: rest.name,
            customerName: r.name || "",
            subject,
            bodyText,
            coupon,
            storeUrl,
          });
          try {
            const resp = await fetch("https://api.resend.com/emails", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${resendKey}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                from: mailFrom,
                to: [em],
                subject: `${rest.name}: ${subject}`,
                html,
              }),
            });
            if (resp.ok) {
              emailsSent++;
            } else {
              emailErrors++;
              const errTxt = await resp.text().catch(() => "resend_failed");
              console.error("[promotions-api] send_promotion resend error:", resp.status, errTxt);
            }
          } catch (err) {
            emailErrors++;
            console.error("[promotions-api] send_promotion resend exception:", err);
          }
        }
      } else if (smtpUser && smtpPass) {
        const port = Number(Deno.env.get("SMTP_PORT") || 465);
        const transport = nodemailer.createTransport({
          host: Deno.env.get("SMTP_HOST") || "smtp.gmail.com",
          port,
          secure: port === 465,
          auth: { user: smtpUser, pass: smtpPass },
          connectionTimeout: 10000,
          greetingTimeout: 10000,
          socketTimeout: 15000,
        });
        const smtpFrom = Deno.env.get("MAIL_FROM") || { name: rest.name, address: smtpUser };

        for (const r of recipients) {
          const em = String(r.email).trim().toLowerCase();
          const html = buildPromoEmailHtml({
            restaurantName: rest.name,
            customerName: r.name || "",
            subject,
            bodyText,
            coupon,
            storeUrl,
          });
          try {
            await transport.sendMail({
              from: smtpFrom,
              to: em,
              subject: `${rest.name}: ${subject}`,
              html,
            });
            emailsSent++;
          } catch (err) {
            emailErrors++;
            console.error("[promotions-api] send_promotion smtp error:", err);
          }
        }
      }
    }

    let pushesSent = 0;
    if (sendPush) {
      const osApp = Deno.env.get("ONESIGNAL_APP_ID");
      const osKey = Deno.env.get("ONESIGNAL_REST_API_KEY");
      if (osApp && osKey) {
        try {
          const osResp = await fetch("https://api.onesignal.com/notifications", {
            method: "POST",
            headers: {
              Authorization: `Key ${osKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              app_id: osApp,
              target_channel: "push",
              headings: { en: `${rest.name} — ${subject}`, es: `${rest.name} — ${subject}`, pt: `${rest.name} — ${subject}` },
              contents: { en: bodyText.slice(0, 180), es: bodyText.slice(0, 180), pt: bodyText.slice(0, 180) },
              filters: [
                { field: "tag", key: "restaurant_id", relation: "=", value: restaurantId },
                { operator: "AND" },
                { field: "tag", key: "role", relation: "=", value: "client" },
              ],
              ...(storeUrl ? { url: storeUrl } : {}),
            }),
          });
          if (osResp.ok) {
            const osData = await osResp.json().catch(() => ({}));
            pushesSent = Number(osData?.recipients || 0);
          }
        } catch {
          // Mejor esfuerzo para push
        }
      }
    }

    await sb.from("promo_campaigns").insert({
      restaurant_id: restaurantId,
      subject,
      body: bodyText,
      coupon_id: coupon?.id ?? null,
      coupon_code: coupon?.code ?? null,
      target_filter: targetFilter,
      min_purchases: minPurchases,
      recipients_count: recipients.length,
      emails_sent: emailsSent,
      pushes_sent: pushesSent,
      created_by: auth.userId,
    });

    return json({
      ok: true,
      recipientsCount: recipients.length,
      emailsSent,
      emailErrors,
      pushesSent,
      emailConfigured,
    });
  }

  // ── Acción de administrador: enviar recibo de sueldo por email al empleado ──
  if (action === "send_salary_receipt") {
    const restaurantId = await resolveRestaurantId(sb, body);
    if (!restaurantId) return json({ ok: false, error: "restaurant_not_found" }, 400);

    const auth = await verifyManager(sb, url, anonKey, req.headers.get("Authorization") ?? "", restaurantId);
    if (!auth.ok) {
      console.error("[promotions-api] send_salary_receipt auth failed:", auth.error);
      return json({ ok: false, error: auth.error }, auth.status);
    }

    const receipt = (typeof body.receipt === "object" && body.receipt !== null ? body.receipt : {}) as Record<string, unknown>;
    const employeeId = typeof body.employeeId === "string" ? body.employeeId.trim() : "";

    let empRow: { name?: string; email?: string | null; position?: string | null; document_id?: string | null } | null = null;
    if (employeeId && /^[0-9a-f-]{36}$/i.test(employeeId)) {
      const { data } = await sb
        .from("employees")
        .select("name, email, position, document_id")
        .eq("id", employeeId)
        .eq("restaurant_id", restaurantId)
        .maybeSingle();
      empRow = data;
    }

    const toEmail = String(body.to || empRow?.email || receipt.employeeEmail || "").trim().toLowerCase();
    if (!EMAIL_RE.test(toEmail)) {
      return json({ ok: false, error: "invalid_email" }, 400);
    }

    const { data: rest } = await sb.from("restaurants").select("id, name, address, phone").eq("id", restaurantId).maybeSingle();
    if (!rest) return json({ ok: false, error: "restaurant_not_found" }, 404);

    const employeeName = String(receipt.employeeName || empRow?.name || "").trim() || "Empleado";
    const periodLabel = String(receipt.periodLabel || "").trim();
    const paymentDate = String(receipt.paymentDate || "").trim();
    const baseSalary = Number(receipt.baseSalary || 0);
    const paidAmount = Number(receipt.paidAmount || 0);
    const isProportional = Boolean(receipt.isProportional);
    const workedDays = receipt.workedDays ? Number(receipt.workedDays) : null;
    const totalDays = receipt.totalDays ? Number(receipt.totalDays) : null;
    const position = String(receipt.employeePosition || empRow?.position || "").trim();
    const docId = String(receipt.employeeDocument || empRow?.document_id || "").trim();
    const methodName = String(receipt.methodName || "").trim();
    const notes = String(receipt.notes || "").trim();

    const fmtDmy = (ymd: string) => (/^\d{4}-\d{2}-\d{2}/.test(ymd) ? ymd.slice(0, 10).split("-").reverse().join("/") : ymd);
    const fmtCur = (n: number) => `$${Number(n || 0).toFixed(2)}`;
    const subject = `Recibo de sueldo${periodLabel ? ` · ${periodLabel}` : ""} — ${rest.name}`;

    const html = `
      <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;margin:0 auto;padding:24px;background:#f8fafc;color:#0f172a;">
        <div style="background:#ffffff;border-radius:12px;padding:24px;border:1px solid #cbd5e1;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:16px;">
            <div>
              <div style="font-size:18px;font-weight:800;">${esc(rest.name)}</div>
              ${rest.address ? `<div style="font-size:12px;color:#475569;">${esc(rest.address)}</div>` : ""}
              ${rest.phone ? `<div style="font-size:12px;color:#475569;">Tel: ${esc(rest.phone)}</div>` : ""}
            </div>
            <div style="text-align:right;">
              <div style="font-size:13px;font-weight:800;border:1.5px solid #0f172a;padding:4px 10px;border-radius:4px;display:inline-block;">RECIBO DE SUELDO</div>
              ${paymentDate ? `<div style="font-size:12px;color:#475569;margin-top:4px;">Fecha de pago: <strong>${esc(fmtDmy(paymentDate))}</strong></div>` : ""}
            </div>
          </div>

          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;margin-bottom:16px;font-size:13px;">
            <div><strong>Empleado:</strong> ${esc(employeeName)}</div>
            ${periodLabel ? `<div><strong>Período liquidado:</strong> ${esc(periodLabel)}</div>` : ""}
            ${position ? `<div><strong>Cargo:</strong> ${esc(position)}</div>` : ""}
            ${docId ? `<div><strong>Documento:</strong> ${esc(docId)}</div>` : ""}
            ${methodName ? `<div><strong>Medio de pago:</strong> ${esc(methodName)}</div>` : ""}
          </div>

          <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:13px;">
            <thead>
              <tr style="background:#f1f5f9;">
                <th style="text-align:left;padding:8px;border-bottom:1px solid #e2e8f0;">Concepto</th>
                <th style="text-align:right;padding:8px;border-bottom:1px solid #e2e8f0;">Detalle</th>
                <th style="text-align:right;padding:8px;border-bottom:1px solid #e2e8f0;">Importe</th>
              </tr>
            </thead>
            <tbody>
              ${baseSalary > 0 ? `<tr><td style="padding:8px;border-bottom:1px solid #e2e8f0;">Sueldo mensual base</td><td style="text-align:right;padding:8px;border-bottom:1px solid #e2e8f0;">${esc(periodLabel)}</td><td style="text-align:right;padding:8px;border-bottom:1px solid #e2e8f0;">${esc(fmtCur(baseSalary))}</td></tr>` : ""}
              ${isProportional && workedDays && totalDays ? `<tr><td style="padding:8px;border-bottom:1px solid #e2e8f0;">Liquidación proporcional</td><td style="text-align:right;padding:8px;border-bottom:1px solid #e2e8f0;">${esc(workedDays)} / ${esc(totalDays)} días</td><td style="text-align:right;padding:8px;border-bottom:1px solid #e2e8f0;">${esc(fmtCur(paidAmount))}</td></tr>` : ""}
            </tbody>
          </table>

          <div style="background:#0f172a;color:#ffffff;padding:12px 16px;border-radius:8px;display:flex;justify-content:space-between;font-size:16px;font-weight:800;margin-bottom:12px;">
            <span>NETO ABONADO</span>
            <span>${esc(fmtCur(paidAmount))}</span>
          </div>

          ${notes ? `<div style="border:1px dashed #94a3b8;padding:10px;border-radius:6px;font-size:12px;margin-bottom:12px;"><strong>Obs:</strong> ${esc(notes)}</div>` : ""}

          <p style="font-size:11px;color:#64748b;margin:0;">Comprobante digital de pago de haberes emitido por ${esc(rest.name)}.</p>
        </div>
      </div>`;

    const resendKey = Deno.env.get("RESEND_API_KEY")?.trim();
    const smtpUser = Deno.env.get("SMTP_USER")?.trim();
    const smtpPass = Deno.env.get("SMTP_PASS")?.replace(/\s+/g, "");
    const emailConfigured = Boolean(resendKey || (smtpUser && smtpPass));

    if (!emailConfigured) {
      console.warn("[promotions-api] send_salary_receipt: faltan secretos RESEND_API_KEY o SMTP_USER/SMTP_PASS");
      return json({ ok: true, emailSent: false, emailConfigured: false, to: toEmail });
    }

    const safeName = rest.name.replace(/["<>]/g, "").trim() || "Alas Delivery";
    const mailFrom = Deno.env.get("MAIL_FROM") || (resendKey ? `${safeName} <onboarding@resend.dev>` : { name: safeName, address: smtpUser! });
    try {
      if (resendKey) {
        const resp = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from: mailFrom, to: [toEmail], subject, html }),
        });
        if (!resp.ok) {
          const errTxt = await resp.text().catch(() => "resend_failed");
          console.error("[promotions-api] send_salary_receipt resend error:", resp.status, errTxt);
          return json({ ok: false, error: errTxt, emailConfigured: true, provider: "resend" }, 500);
        }
      } else if (smtpUser && smtpPass) {
        const port = Number(Deno.env.get("SMTP_PORT") || 465);
        const transport = nodemailer.createTransport({
          host: Deno.env.get("SMTP_HOST") || "smtp.gmail.com",
          port,
          secure: port === 465,
          auth: { user: smtpUser, pass: smtpPass },
          connectionTimeout: 10000,
          greetingTimeout: 10000,
          socketTimeout: 15000,
        });
        await transport.sendMail({ from: mailFrom, to: toEmail, subject, html });
      }
      console.info("[promotions-api] send_salary_receipt ok ->", toEmail);
      return json({ ok: true, emailSent: true, emailConfigured: true, to: toEmail });
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      console.error("[promotions-api] send_salary_receipt smtp exception:", msg);
      return json({ ok: false, error: msg, emailConfigured: true, provider: "smtp" }, 500);
    }
  }

  return json({ ok: false, error: "unknown_action" }, 400);
});
