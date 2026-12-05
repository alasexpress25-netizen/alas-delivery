# RestoGo Delivery

Aplicación de restaurantes y delivery (panel de administración, cocina, caja, delivery, conductor, tienda pública).

## Backend: todo vive en Supabase

| Dato | Valor |
|---|---|
| Proyecto Supabase (id) | `fpiocfqsroszjgesleat` |
| URL | `https://fpiocfqsroszjgesleat.supabase.co` |
| Cuenta / usuario | `alasexpresshelp@gmail.com` |

No hay servidor propio. El código del backend no está en este repo: base de datos, políticas RLS,
funciones SQL y Edge Functions se administran desde el panel de Supabase.

### Edge Functions desplegadas

| Función | Para qué sirve |
|---|---|
| `staff-login` | Login por PIN de cocina, caja, delivery y conductor (emite la sesión con `restaurant_id` y `role`). |
| `tienda` | Tienda pública: menú, crear pedido, estado y seguimiento (`/tienda/store/:slug`, `/order/:id/status`, `/track/:id`). |
| `push` | Notificaciones web push a clientes: `vapid-key`, `subscribe`, `unsubscribe`, `notify` (personal) y `dispatch` (interno). También emite por Realtime los avisos "preparando" y "listo" al chat del bot. |
| `bot` | Bot de pedidos (chat y voz) sin servidor propio. Chat: `join`, `message`, `history`, `config/:ref`, `cart/:clientKey`, `latest-order`. Voz (mozo virtual con Groq): `voice/:ref/message`, `voice/:ref/latest-order`. La clave de Groq sale de Vault (proveedor `groq_voice`). Estado de voz en `delivery_voice_states`. Estado en `delivery_bot_states`, historial en `delivery_bot_messages` (se limpian a las 24 h con pg_cron). |
| `mp-webhook` | Webhook de Mercado Pago: sincroniza las suscripciones en `empresa_subscriptions`. |
| `verify-subscription` | Verifica la suscripción del restaurante desde el frontend. |

### Cómo funcionan los avisos

- **Entre empleados:** Supabase Realtime sobre las tablas `orders`, `delivery_orders`, `notifications`, etc. (respeta RLS por restaurante y rol).
- **Chat del bot:** el cliente abre `/chat/<slug>`; los mensajes van por HTTP a la función `bot` y los avisos en vivo (pedido preparando / listo, cuenta regresiva) llegan por Realtime Broadcast en el canal `bot:<restaurant_id>_<client_id>`.
- **A clientes:** un trigger en `delivery_orders` (cambio de `status`) llama a la función `push/dispatch`, que envía el web push
  a las suscripciones guardadas en `push_subscriptions`. Las claves VAPID y el secreto del trigger están en Supabase Vault.

### Secretos de Edge Functions (Supabase → Edge Functions → Secrets)

`MP_ACCESS_TOKEN_AR`, `MP_ACCESS_TOKEN_BR` (y opcional `MP_WEBHOOK_SECRET_AR` / `_BR`).
URL de notificaciones en Mercado Pago: `https://fpiocfqsroszjgesleat.supabase.co/functions/v1/mp-webhook`

## Frontend

React + Vite + Tailwind. Páginas estáticas públicas en `public/` (`tienda.html`, `chat.html`, `voice-chat.html`, `voice-track.html`, `ecommerce-track.html`).
Los enlaces `/tienda/<slug>`, `/chat/<slug>`, `/voice-chat/<slug>`, `/voice-track/<id>`, `/track/<id>` y `/ecommerce-track/<id>` se redirigen a esas páginas desde `index.html`.

```bash
npm install
npm run dev       # desarrollo
npm run build     # genera dist/
```

Variables opcionales (ver `.env.example`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

### Hosting: GitHub Pages

El sitio se publica solo con GitHub Actions (`.github/workflows/deploy.yml`) en cada push a `main`.
Dominio: `alasdelivery.alastecno.com` (archivo `public/CNAME`). `public/404.html` resuelve los enlaces `/tienda/<slug>`, `/chat/<slug>`, etc. y las rutas de la app.
Pasos únicos: Settings → Pages → Source: **GitHub Actions**; DNS: CNAME `alasdelivery` → `<usuario>.github.io`; activar Enforce HTTPS.
Después: agregar `https://alasdelivery.alastecno.com` en Supabase → Authentication → URL Configuration y cargar el secret `PUBLIC_URL`.

## Hecho y verificado

- Partes A-E desplegadas en Supabase: `bot` v4 (chat + voz, verificación por últimos 4 dígitos, suscripción vigente) y `tienda` v2.
- Estado actualizado del proyecto: tabla `project_notes` (slug `estado-proyecto`) en Supabase.

## Pendiente

- Mercado Pago: cargar secrets (`MP_ACCESS_TOKEN_BR` / `_AR`, `MP_WEBHOOK_SECRET_*`, `PUBLIC_URL`) y configurar el webhook en la app "Alas Delivery".
- Probar un pedido real de punta a punta (chat -> tienda -> cocina) y un push real a un celular.
- Voz: probar con navegador real y clave de Groq (solo `donpedro-pizza` tiene clave en Vault).
- Publicar en GitHub Pages y agregar la URL en Supabase -> Authentication -> URL Configuration.
- Revocar las claves expuestas (Firebase `alasexpress25`, Groq) una vez probado todo; repo nuevo sin historial.

## Suscripción vigente
La tienda, el chat y la voz solo funcionan si el local tiene suscripción vigente (`restaurant_subscription_active` en Supabase).
Si no, las páginas muestran "Este local no está recibiendo pedidos por el momento".
