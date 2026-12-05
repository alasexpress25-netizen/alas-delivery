# Alas Delivery

Aplicación de restaurantes: delivery y retiro, y atención en el salón (mesas, mozos, QR de mesa, reservas y cobro). Panel de administración, cocina, caja, delivery, conductor, mozo, tienda pública y cliente en la mesa.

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
| `staff-login` | (ampliada) También valida el PIN individual de cada mozo (`role = 'waiter'` + `waiter_id`) y exige el módulo `salon`. |
| `mesa` | Cliente sentado en la mesa (QR `?mesa=N&r=<local>`): menú del salón, pedir, ver sus pedidos, llamar al mozo y pedir la cuenta. Valida suscripción y módulo `salon`, toma los precios de la base y limita abusos. |
| `mesa-pago` | Pago desde la mesa: el cliente pide pagar con un medio (efectivo, tarjeta, transferencia, Pix); el cajero confirma. El cliente nunca marca nada como pagado. |
| `onesignal-push` | Avisos push (OneSignal) para mozo, cocina, caja, delivery y repartidor, disparados por triggers de la base. Requiere los secretos `ONESIGNAL_APP_ID` y `ONESIGNAL_REST_API_KEY`. |

Otras funciones desplegadas que faltan documentar aquí: `admin-api`, `admin-login`, `record-access`, `r2-media`.

### Cómo funcionan los avisos

- **Entre empleados:** Supabase Realtime sobre las tablas `orders`, `delivery_orders`, `notifications`, etc. (respeta RLS por restaurante y rol).
- **Chat del bot:** el cliente abre `/chat/<slug>`; los mensajes van por HTTP a la función `bot` y los avisos en vivo (pedido preparando / listo, cuenta regresiva) llegan por Realtime Broadcast en el canal `bot:<restaurant_id>_<client_id>`.
- **A clientes:** un trigger en `delivery_orders` (cambio de `status`) llama a la función `push/dispatch`, que envía el web push
  a las suscripciones guardadas en `push_subscriptions`. Las claves VAPID y el secreto del trigger están en Supabase Vault.

### Secretos de Edge Functions (Supabase → Edge Functions → Secrets)

`MP_ACCESS_TOKEN_AR`, `MP_ACCESS_TOKEN_BR` (y opcional `MP_WEBHOOK_SECRET_AR` / `_BR`).
Para el aviso de baja de módulos (`module-request`, Google SMTP): `SMTP_USER` y `SMTP_PASS` (contraseña de aplicación). Opcionales: `SMTP_HOST` (smtp.gmail.com), `SMTP_PORT` (465; Supabase bloquea 25 y 587), `MAIL_FROM`, `SUPPORT_EMAIL` (por defecto alastecno24@gmail.com).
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

## Salón (módulo `salon`)

- **Módulos y planes:** el producto se vende por módulos (`delivery`, `salon`, `inventory`). `restaurant_has_module(restaurant_id, modulo)` es la única fuente de verdad (la usan las Edge Functions, las políticas RLS y `lib/subscription.js`). `restaurants.salon_enabled` es el interruptor del dueño; el plan (o la prueba gratuita) es el permiso.
- **Roles:** owner, kitchen, cashier, delivery, driver y **waiter**. El mozo entra con su PIN individual (hash y bloqueo por intentos en la base). Acceso por QR: `?role=waiter&r=<local>`.
- **Cliente en la mesa:** `?mesa=N&r=<local>` (pantalla pública, sin login). El pedido pasa por la función `mesa`; el cliente no escribe en `orders`.
- **Cobro:** el cajero cobra mesas desde la pestaña *Mesas* de su panel (`cashier_collect_table`, un pago por mozo responsable). El panel del administrador no cobra mesas.
- **Reservas:** mesa, nombre, teléfono, personas, día y hora. Las vencidas pasan a `no_show` por `salon_tick()` (pg_cron, cada minuto).
- **Avisos:** Realtime + recarga al reconectar (`hooks/useReconnectRefresh.js`) y Web Push con OneSignal para que lleguen con la pantalla apagada. El service worker de OneSignal vive en `public/push/onesignal/` para no pisar `sw.js`.
- **Plan y estado de la integración:** ver `PLAN_ALAS_DELIVERY_SALON.md`.

## Inventario (módulo `inventory`)

- Proveedores, productos y movimientos de stock. El stock solo cambia con `register_stock_entry` (atómica); cada movimiento guarda quién lo hizo (sesión real) y no se edita ni se borra. Dueño administra; dueño, cajero y mozo registran. Migración: `database/migrations/fase10_inventario.sql`.

## Hecho y verificado

- Partes A-E desplegadas en Supabase: `bot` v4 (chat + voz, verificación por últimos 4 dígitos, suscripción vigente) y `tienda` v2.
- Estado actualizado del proyecto: tabla `project_notes` (slug `estado-proyecto`) en Supabase.

## Pendiente

- Mercado Pago: cargar secrets (`MP_ACCESS_TOKEN_BR` / `_AR`, `MP_WEBHOOK_SECRET_*`, `PUBLIC_URL`) y configurar el webhook en la app "Alas Delivery".
- Probar un pedido real de punta a punta (chat -> tienda -> cocina) y un push real a un celular.
- Salón: prueba end-to-end con dos celulares (mozo -> cocina -> cobro, QR de mesa, pago desde la mesa) y avisos push con la pantalla apagada.
- Planes por módulos: cargar precios e ids de Mercado Pago (`mp_plan_id_ar` / `mp_plan_id_br`) y activarlos.
- Voz: probar con navegador real y clave de Groq (solo `donpedro-pizza` tiene clave en Vault).
- Publicar en GitHub Pages y agregar la URL en Supabase -> Authentication -> URL Configuration.
- Revocar las claves expuestas (Firebase `alasexpress25`, Groq) una vez probado todo; repo nuevo sin historial.

## Suscripción vigente
La tienda, el chat y la voz solo funcionan si el local tiene suscripción vigente (`restaurant_subscription_active` en Supabase).
Si no, las páginas muestran "Este local no está recibiendo pedidos por el momento".
