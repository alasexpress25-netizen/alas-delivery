# Desplegar la función `bot` (proyecto fpiocfqsroszjgesleat)

Importante: apagar **Verify JWT** (el chat la llama sin sesión).

## Opción A: panel de Supabase (sin instalar nada)
1. Supabase → Edge Functions → Deploy a new function → Via Editor.
2. Nombre: `bot`.
3. Borrar el contenido de ejemplo y pegar TODO `bot-un-solo-archivo.ts`.
4. Apagar "Verify JWT" y desplegar.

## Opción B: CLI
```bash
npm i -g supabase
supabase login
supabase functions deploy bot --no-verify-jwt --project-ref fpiocfqsroszjgesleat
```
(desde la carpeta de este zip; usa `supabase/functions/bot/*.ts`)

## Secret opcional
`PUBLIC_URL` = dirección de tu sitio (por ejemplo https://tu-sitio.pages.dev), sin barra al final.
Si no lo pones, el bot usa el sitio desde donde se abre el chat.

## Comprobar
```bash
curl https://fpiocfqsroszjgesleat.supabase.co/functions/v1/bot/config/<slug-del-restaurante>
```
Debe devolver `restaurantId`, `businessName`, etc. Luego abrir `/chat/<slug>` en el sitio.

## Rutas de la función
- Chat: `GET config/:ref`, `POST join`, `POST message`, `POST history`, `GET cart/:clientKey`, `GET latest-order`
- Voz (nuevo): `POST voice/:ref/message`, `GET voice/:ref/latest-order?botClientKey=`
  (`:ref` = slug o id del restaurante)

## Voz: clave de Groq
La clave sale de Vault (proveedor `groq_voice`, por restaurante). Si el restaurante no tiene,
se usan los secrets `GROQ_API_KEY_VOICE` o `GROQ_API_KEY`. Sin clave, saludos y menú funcionan igual.
Tabla usada: `delivery_voice_states` (ya creada).

## Qué hace
- Estado de cada conversación en `delivery_bot_states` (columna `state_json`); historial en `delivery_bot_messages`.
- Precios y nombres se recalculan siempre desde la base; el precio del navegador se ignora.
- Candado en la base contra pedidos duplicados; si la creación falla, el cliente puede reintentar.
- Sin AFIP. Los avisos "preparando" y "listo" los envía la función `push`.

## Pruebas locales (opcional)
`pruebas/` tiene un simulador de la base en memoria: 53 pruebas del chat (incluye verificación por teléfono, bloqueo y suscripción) y 29 de la voz. No toca Supabase real.
El archivo único se regenera con `python3 pruebas/bundle.py` (ajustar rutas si se mueve de carpeta).

## Verificación por teléfono (parte D)
Cuando alguien escribe el nombre de un cliente existente, el chat NO muestra nombre, teléfono ni dirección.
Pide los últimos 4 dígitos del teléfono. 3 fallos bloquean a ese cliente 30 minutos (tabla `delivery_verify_attempts`,
ya creada en Supabase, solo accesible por la función). Si dos clientes comparten los 4 dígitos, pide el número completo.

## Suscripción vigente (parte E)
La función SQL `restaurant_subscription_active(uuid)` (ya creada en Supabase) decide si un local puede recibir pedidos:
estado `active`, `authorized` o `cancelled` Y `end_date` sin vencer (misma regla que `verify-subscription`).
Bloquean con 403 (`code: subscription_inactive`): `tienda` (ver menú y crear pedido, YA desplegada), y `bot`
(config, join, message y voz/message). Siguen funcionando para pedidos ya hechos: latest-order, history, track.
Si la consulta falla, bloquea (no deja pasar pedidos por error).
