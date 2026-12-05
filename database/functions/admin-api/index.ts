// admin-api: todas las lecturas y cambios del panel del propietario (con service_role).
// Exige el token firmado que emite admin-login, en el header x-admin-token.
// (token.ts no cambia.) Cambios de esta version: dias de prueba de Salon e Inventario en set_config,
// y acciones list_requests / resolve_request (solicitudes de baja de modulos).
import { createClient } from "npm:@supabase/supabase-js@2";
import { verifyToken } from "./token.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-admin-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const secret = Deno.env.get("ADMIN_SECRET") ?? "";
  if (secret.length < 6) return json({ error: "not_configured" }, 500);
  if (!(await verifyToken(secret, req.headers.get("x-admin-token") ?? ""))) return json({ error: "unauthorized" }, 401);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const action = String(body.action ?? "");
  const rid = String(body.restaurant_id ?? "");
  const needRid = () => UUID_RE.test(rid);

  try {
    switch (action) {
      case "ping":
        return json({ ok: true });

      case "get_config": {
        const { data, error } = await db.from("app_config").select("*").eq("id", 1).single();
        if (error) throw error;
        return json({ config: data });
      }

      case "set_config": {
        const days = Number(body.trial_days);
        const deadline = String(body.trial_signup_deadline ?? "");
        if (typeof body.trial_enabled !== "boolean") return json({ error: "bad_enabled" }, 400);
        if (!Number.isInteger(days) || days < 1 || days > 365) return json({ error: "bad_days" }, 400);
        if (!DATE_RE.test(deadline) || Number.isNaN(Date.parse(deadline))) return json({ error: "bad_deadline" }, 400);
        const patch: Record<string, unknown> = {
          trial_enabled: body.trial_enabled, trial_days: days, trial_signup_deadline: deadline, updated_at: new Date().toISOString(),
        };
        // Dias de prueba de cada modulo (opcionales: si no vienen, no se tocan)
        for (const k of ["salon_trial_days", "inventory_trial_days"]) {
          if (body[k] !== undefined) {
            const n = Number(body[k]);
            if (!Number.isInteger(n) || n < 1 || n > 365) return json({ error: "bad_module_days" }, 400);
            patch[k] = n;
          }
        }
        const { data, error } = await db.from("app_config").update(patch).eq("id", 1).select("*").single();
        if (error) throw error;
        return json({ config: data });
      }

      case "list_users": {
        const { data, error } = await db.rpc("admin_users");
        if (error) throw error;
        return json({ users: data });
      }

      case "list_flags": {
        const { data, error } = await db.rpc("admin_flags");
        if (error) throw error;
        return json({ flags: data });
      }

      case "list_expired": {
        const { data, error } = await db.rpc("admin_expired_rows");
        if (error) throw error;
        return json({ expired: data });
      }

      case "list_requests": {
        const { data, error } = await db.from("module_requests")
          .select("id, restaurant_id, module, kind, status, requester_email, email_sent, created_at, resolved_at, restaurants(name, country)")
          .order("created_at", { ascending: false }).limit(200);
        if (error) throw error;
        return json({ requests: data });
      }

      case "resolve_request": {
        const id = String(body.id ?? "");
        if (!UUID_RE.test(id)) return json({ error: "bad_request" }, 400);
        const { error } = await db.from("module_requests").update({ status: "done", resolved_at: new Date().toISOString() }).eq("id", id);
        if (error) throw error;
        return json({ ok: true });
      }

      case "extend_trial": {
        const days = Number(body.days);
        if (!needRid() || !Number.isInteger(days) || days < 1 || days > 365) return json({ error: "bad_request" }, 400);
        const { data: r, error: e1 } = await db.from("restaurants").select("subscription_expires_at").eq("id", rid).maybeSingle();
        if (e1 || !r) return json({ error: "not_found" }, 404);
        const base = Math.max(Date.now(), r.subscription_expires_at ? Date.parse(r.subscription_expires_at) : 0);
        const next = new Date(base + days * 86_400_000).toISOString();
        const { error } = await db.from("restaurants").update({ subscription_expires_at: next }).eq("id", rid);
        if (error) throw error;
        return json({ ok: true, subscription_expires_at: next });
      }

      case "remove_trial": {
        if (!needRid()) return json({ error: "bad_request" }, 400);
        const { error } = await db.from("restaurants").update({ subscription_expires_at: null }).eq("id", rid);
        if (error) throw error;
        return json({ ok: true });
      }

      case "mark_review": {
        const status = body.status === null ? null : String(body.status);
        if (!needRid() || (status !== null && status !== "reviewed" && status !== "approved")) return json({ error: "bad_request" }, 400);
        if (status === null) {
          const { error } = await db.from("admin_reviews").delete().eq("restaurant_id", rid);
          if (error) throw error;
        } else {
          const { error } = await db.from("admin_reviews").upsert({ restaurant_id: rid, status, updated_at: new Date().toISOString() });
          if (error) throw error;
        }
        return json({ ok: true });
      }

      case "delete_restaurant": {
        if (!needRid()) return json({ error: "bad_request" }, 400);
        // Confirmación: hay que escribir el nombre exacto del local
        const { data: r } = await db.from("restaurants").select("name").eq("id", rid).maybeSingle();
        if (!r) return json({ error: "not_found" }, 404);
        if (String(body.confirm_name ?? "").trim() !== String(r.name ?? "").trim()) return json({ error: "name_mismatch" }, 400);

        const { data: owner, error } = await db.rpc("admin_delete_restaurant", { p_id: rid });
        if (error) {
          if (/not_eligible/.test(error.message)) return json({ error: "not_eligible" }, 409);
          console.error("admin_delete_restaurant", error.message);
          return json({ error: "delete_failed", detail: error.message }, 500);
        }
        // Si el dueño no tiene otro local, se borra también su usuario
        if (owner) {
          const { count } = await db.from("restaurants").select("id", { count: "exact", head: true }).eq("owner_id", owner);
          if ((count ?? 0) === 0) {
            const { error: delErr } = await db.auth.admin.deleteUser(owner as string);
            if (delErr) console.error("deleteUser", delErr.message);
          }
        }
        return json({ ok: true });
      }

      default:
        return json({ error: "bad_action" }, 400);
    }
  } catch (e) {
    console.error("admin-api", action, e);
    return json({ error: "internal" }, 500);
  }
});
