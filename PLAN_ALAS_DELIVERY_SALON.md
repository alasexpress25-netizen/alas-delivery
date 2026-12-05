# Plan: integrar el salón de RestoGo en Alas Delivery

Objetivo: que Alas Delivery, además de delivery/retiro, cubra la **atención en el local**: mesas, mozos, pedidos desde la mesa por QR, reservas y cobro de salón.

Método de trabajo: una fase = una sesión. Cada fase tiene entregables y criterio de aceptación. Al cerrar una fase se tilda el checkbox y se anota lo decidido en la sección "Registro".

---

## 1. Diagnóstico (lo que encontré en los dos repos)

### 1.1 Arquitectura: la diferencia más importante

| | **Alas Delivery** | **RestoGo** |
|---|---|---|
| Backend | Solo Supabase: Edge Functions (`staff-login`, `tienda`, `push`, `bot`, `mp-webhook`, `verify-subscription`) | Supabase + servidor Express propio (`chat-platform/`: AFIP, rutas QR, tienda, bot) |
| Login de staff | Por PIN, validado en servidor (`staff-login`) → sesión real con `app_metadata` (`staff`, `role`, `restaurant_id`). PIN de owner vía RPC `verify_owner_pin` | PIN comparado **en el navegador** (`waiters.pin_code`; owner/cajero con `restaurant.pin_code \|\| '1234'`) |
| Roles | owner, kitchen, cashier, delivery, driver | owner, kitchen, cashier, delivery, driver, **waiter**, **client** |
| Hosting | GitHub Pages | Railway / Hostinger |

Consecuencia: **no se puede copiar RestoGo encima de Alas.** Alas tiene la base de seguridad más sólida (sesiones reales, suscripción, RLS por rol) y el salón hay que adaptarlo a ese modelo.

### 1.2 Lo que Alas ya tiene (y se reutiliza)

- `orders.table_number`, y `KitchenPanel` ya muestra "Mesa N" y notifica "pedido listo" con `waiter_id`.
- `AdminQR` ya genera QR de mesa con la URL `?mesa=N&r=<restaurant_id>`, y `App.jsx` guarda `qr_mesa` en `sessionStorage`… pero **no existe ninguna pantalla de cliente que lo consuma**.
- Notificaciones tipo `call_waiter` en el dashboard del admin, `usePushNotifications` con origen `qr_mesa`, y ítems de menú asignables a "Mozos".
- Venta rápida de mostrador (`table_number: 'MOSTRADOR'`) y delivery (`'DELIVERY'`).

En resumen: la "mitad cocina" del salón ya está; falta todo el lado mesas/mozos/cliente.

### 1.3 Lo que falta en Alas (viene de RestoGo)

| Área | Componentes / hooks de RestoGo |
|---|---|
| Mesas y reservas | `TablesManager`, `ReservationManager`, `TableStatusBadge`, `useTablesSync`, `useRestaurantTables` |
| Mozos | `WaiterLogin`, `WaiterPanel`, `WaiterTablesView`, `WaiterQuickSale`, `AdminStaff`, `TableAssignmentManager` |
| Cliente en mesa | `ClientView` (pide, ve sus pedidos, llama al mozo) |
| Cobro de salón | `AdminCashRegister`, `CashRegister`, `SalesForm`, `SalesHistory`, `CashboxHistory` |
| Fuera de alcance por defecto | `AdminAfipSetup`, `CashierInvoice`, `InvoicePrintView` (facturación AFIP, depende del servidor Express) |

Tablas que usa el salón y que Alas no usa hoy: **`tables`, `waiters`, `table_assignments`** (y `sales`, que hay que decidir si se necesita).

### 1.4 Riesgos detectados

1. **No hay DDL de `tables`, `waiters` ni `table_assignments` en ningún repo.** El `schema.sql` de RestoGo solo trae `restaurants`, `delivery_customers`, `delivery_orders`, `qr_codes`. Solo existe la descripción en `DOCUMENTACION_CAMBIOS_MESAS.md`. Hay que revisar qué existe realmente en el Supabase de Alas (`fpiocfqsroszjgesleat`). Yo no pude consultarlo desde esta sesión (mi conexión a Supabase no tiene permiso), así que esa auditoría es la Fase 0.
2. **PIN de mozo en el cliente** (`pin_code` legible desde el navegador): hay que reemplazarlo por validación en servidor.
3. **`ClientView` inserta directo en `orders`** desde el navegador del cliente. En Alas la tienda pública pasa por una Edge Function (con chequeo de suscripción vigente); el pedido por QR de mesa debe seguir el mismo patrón.
4. **15 componentes existen en ambos repos con código distinto** (`AdminPanel`, `AdminQuickSale`, `CashierPanel`, `KitchenPanel`, `Login`, `DriverPanel`, etc.). No se pisan: se hace merge manual, tomando como base la versión de Alas.
5. **Credenciales en el zip de RestoGo** (`chat-platform/firebase-credentials/*.json`, `.env.hostinger`): no se copian a Alas. Ya estaba previsto revocar las claves expuestas.
6. `translations.js` tiene ~1.800 claves en cada repo con diferencias: hay que fusionar sin perder las de Alas (es/pt/en).

---

## 2. Decisiones tomadas

1. **Una sola app.** Alas Delivery es la app maestra (PWA estática, sin Express ni Socket.IO). RestoGo solo aporta funciones. Cada local activa delivery, salón o ambos con un flag en `restaurants`.
2. **AFIP: fuera** (ya se quitó de Alas y no se agrega).
3. **Cliente en la mesa:** envía el pedido directo a cocina desde su app, y puede llamar al mozo o pedir la cuenta.
4. **Reservas:** mesa, nombre del cliente, hora, día y **teléfono** (RestoGo hoy no guarda teléfono: se agrega la columna).
5. **PIN y sesiones:** exactamente como Alas Delivery (`staff-login`, sesión real, hash en servidor). El rol `waiter` se suma a ese modelo.
6. **Backend:** solo Supabase (SQL + RLS + Edge Functions en TypeScript/Deno). No se trae código de servidor de RestoGo.

7. **Suscripciones por módulos** (decidido 5-dic-2026, ver sección 2.1): el producto se vende en módulos y cada plan es una combinación de módulos. Todo se define en `lib/subscription.js` y en la base.

Pendiente de confirmar (asumo lo siguiente salvo que digas otra cosa): idiomas es/pt/en en todo el salón; el salón entra en todos los planes de suscripción.

### 2.1 Suscripciones por módulos

**Módulos** (lo que el cliente puede contratar):

| Módulo | Qué incluye |
|---|---|
| `delivery` | Alas Delivery actual: tienda pública, cocina, caja, repartidores, venta de mostrador. Para locales tipo pizzería, sin mozos ni mesas. |
| `salon` | Restaurante completo: mesas, mozos, QR de mesa, reservas, cobro de salón. |
| `inventory` | Proveedores y stock (módulo nuevo, ver Fase 10). |

**Planes** = combinaciones de módulos, cada una con su precio. Ejemplos que quiere Sebastian:
- Alas Delivery solo (`delivery`).
- Alas Delivery + inventario (`delivery` + `inventory`).
- Restaurante completo (`delivery` + `salon`), sin inventario.
- Todo (`delivery` + `salon` + `inventory`).
Se crean tantos planes como hagan falta; agregar uno nuevo es cargar una fila, sin tocar código.

**Prueba gratuita:** todos los planes se pueden probar gratis. Hoy la prueba es de 7 días (`restaurants.subscription_expires_at`).

**Diseño propuesto:**
1. `subscription_plans` (ya existe, con `name`, `price_ars`, `price_brl`): agregar `modules text[]` (módulos incluidos), `active boolean` y `sort_order`.
2. Un plan de Mercado Pago por plan y país: columnas `mp_plan_id_ar` y `mp_plan_id_br` en `subscription_plans`. `buildCheckoutUrl` recibe el plan elegido. `mp-webhook` y `verify-subscription` leen `preapproval_plan_id` de la suscripción de MP, lo buscan en esas columnas y guardan el plan en `empresa_subscriptions.subscription_plan_id`.
3. Función SQL `restaurant_has_module(restaurant_id, module)`: devuelve true si hay suscripción vigente cuyo plan incluye el módulo, o prueba vigente con ese módulo. **Es la única fuente de verdad**: la usan las Edge Functions (`tienda`, `mesa`), las políticas RLS de las tablas del módulo y el frontend.
4. `lib/subscription.js`: `fetchEntitlements(supabase, restaurantId)` devuelve `{ state, modules, trialEndsAt }` y `hasModule(ent, 'salon')`. Las pestañas y paneles de cada módulo se muestran solo si `hasModule`.
5. `salon_enabled` y `delivery_enabled` (Fase 1) pasan a ser el **interruptor del dueño**, no el permiso: un módulo está activo si el plan lo incluye **y** el dueño lo encendió.
6. Cambio de plan (subir o bajar): el dueño elige otro plan en `SubscriptionPanel`; al bajar, los datos del módulo que se pierde se conservan pero quedan en solo lectura o inaccesibles hasta que vuelva a contratarlo (a decidir, ver pendientes).

**Pendientes de decidir:**
- ~~Durante la prueba gratuita~~ **Asumido en la Fase 7b: la prueba da todos los módulos.** Si se prefiere probar solo un plan, se cambia `restaurant_modules`.
- ~~Al bajar de plan o vencer~~ **Asumido: los datos del módulo se conservan y quedan inaccesibles** (política restrictiva de RLS); no se borra nada.
- ~~Locales existentes~~ **Hecho: una suscripción vieja sin plan cuenta como solo `delivery`.** El local de pruebas Pizzería Don Pedro quedó con "Todo incluido".
- **Decidido (5-dic-2026): modelo de suscripciones sumadas.** Hay una suscripción base (`Alas Delivery`) y complementos (`Salón`, `Inventario`, con `subscription_plans.is_addon = true`). El cliente contrata base + los complementos que quiera y puede mantener o cancelar cada uno por separado. Así no hay cambio de plan ni suscripciones viejas que cancelar. Migración `modulos_02_suscripciones_multiples` ya aplicada en la base (varias filas de `empresa_subscriptions` por local).
- **Verificado (5-dic-2026):** `mp-webhook` v36 y `verify-subscription` v35 ya tratan cada preapproval de MP como una fila de `empresa_subscriptions` (base y complementos independientes) y `restaurant_modules` junta los módulos de todas las vigentes. **Frontend actualizado:** `subscription.js` (`fetchActiveSubscriptions`, `subscriptionModules`, `offerablePlans`) y `SubscriptionPanel.jsx` (lista las suscripciones vigentes y ofrece los complementos que faltan). Sin base vigente solo se ofrece la base; los complementos se suman después. Falta cargar precios e ids de MP de los 3 planes y activarlos.
- **Forma de probar (decidido):** todas las pruebas juntas al terminar las fases, no fase por fase.

---

## 3. Fases

### Fase 0: Auditoría y preparación (HECHA, ver `AUDITORIA_SALON.md`)
- [x] Inventario del Supabase real (tablas, RLS, realtime, funciones, Edge Functions `staff-login` y `tienda`).
- [x] Decisiones cerradas (sección 2).
- [ ] Crear rama `feature/salon` y un restaurante demo con mesas y mozos.
- **Resultado:** `tables`, `waiters`, `table_assignments` y las columnas de `orders`/`notifications`/`qr_codes` ya existen. Falta seguridad (RLS y login de mozos), reservas con teléfono, flags de modo y la función del cliente en mesa.

### Fase 1: Base de datos y RLS (HECHA, 5-dic-2026)
- [x] `restaurants`: `salon_enabled` y `delivery_enabled`. `menu_items`: `show_in_salon`. `waiters`: `is_active`. Índice único de mesa por local.
- [x] Tabla `reservations` (mesa, nombre, teléfono, personas, día y hora, estado, notas).
- [x] PIN individual por mozo (`private.waiter_pins`) con hash y bloqueo tras 5 fallos en 15 min. Funciones: `set_waiter_pin`, `waiters_pin_status`, `waiter_change_own_pin`, `waiter_verify_pin`, `waiter_get_user`, `waiter_set_user`, `waiter_login_list`, `current_waiter_id`.
- [x] RLS para el rol `waiter` en `orders`, `notifications`, `tables`, `waiters`, `table_assignments`, `reservations`, `menu_items`, `payment_methods`, `payments`, `restaurants`.
- [x] Realtime para `waiters`, `table_assignments`, `reservations`.
- [x] `salon_tick()` cada minuto por pg_cron: reservas vencidas a `no_show` y estado de mesas sincronizado.
- [x] Eliminada la función huérfana `private.verify_pin`.
- **Probado** en una transacción revertida con dos locales: aislamiento entre locales, mozo que no puede crear pedidos a nombre de otro, `anon` sin acceso a las tablas del salón, bloqueo de PIN y ciclo de reservas.
- **Copia de las migraciones:** `database_migrations_salon_fase1.sql` (para guardar en el repo).
- **Queda pendiente para la Fase 4:** políticas del mozo sobre `quick_sales` (venta rápida) si hace falta.

### Fase 2: Autenticación de mozos
- [x] `staff-login` v31 (desplegada 5-dic-2026): acepta `role = 'waiter'` + `waiter_id`; un usuario de auth y un PIN por mozo.
- [x] PIN de mozo: ya cubierto por `set_waiter_pin` y `waiter_change_own_pin` (Fase 1); no se amplían `set_staff_pin` ni `staff_change_own_pin`.
- [x] `Login.jsx`: tarjeta "Mozo" con selección de nombre + PIN; `App.jsx`: ruteo y deep link `?role=waiter`; `WaiterPanel.jsx` provisorio.
- [ ] **Falta:** prueba en el navegador con dos celulares (mozos de ejemplo en Pizzería Don Pedro: "Mozo Ejemplo A" PIN 1111, "Mozo Ejemplo B" PIN 2222).
- **Aceptación:** dos mozos entran a la vez desde sus celulares sin pisarse, y cada pedido queda con su `waiter_id`.

### Fase 3 — Administración del salón (panel owner)
- [x] Pestaña **Mesas** (`AdminTables.jsx`): alta de una mesa o de un rango (`1-10`), estados libre/ocupada/reservada, habilitar/deshabilitar, baja (borra también QR y asignación), reservas con teléfono (confirmar, sentar, cancelar), tiempo real. Interruptor `salon_enabled` del dueño.
- [x] Pestaña **Personal** (`AdminStaff.jsx`): alta y baja de mozos, PIN individual (`set_waiter_pin`), asignación de un mozo por mesa.
- [x] `AdminQR` sincronizado con `tables`: los QR de mesa se crean al agregar mesas; se agrega el QR de acceso de mozos (`?role=waiter`). Se quitó el alta manual de mesas de `AdminQR`.
- [x] Las pestañas aparecen solo si el plan o la prueba incluye `salon` (`hasModule`); Personal y los QR de salón, además, solo con el interruptor encendido.
- Textos en `lib/salonI18n.js` (es/pt/en); se fusionan con `translations.js` en la Fase 7. Compila con `vite build`; sin probar en navegador (las pruebas van al final).
- **Aceptación:** el owner crea 10 mesas, 2 mozos, asigna mesas y genera los QR.

### Fase 4 — Panel del mozo
- [x] `WaiterPanel.jsx` (reemplaza al provisorio): mesas propias o todas, estado de cada mesa con pedidos abiertos y total, aviso visual cuando hay un pedido listo.
- [x] Tomar pedido por mesa: menú del salón (`show_in_salon`) con búsqueda y carrito. Crea la orden en `orders` con `waiter_id` y `waiter_name`; va a `KitchenPanel` (pedidos solo de bar/bebidas quedan directo como listos) y marca la mesa como ocupada. Un mozo puede tomar pedido en la mesa de otro; entregar solo puede los suyos.
- [x] Entregar pedido listo; avisos en tiempo real (`notif_order_ready`, `call_waiter`, `request_bill`) con vibración y notificación en pantalla, marcables como atendidos. Solo ve los dirigidos a él o de mesas sin mozo asignado.
- [x] Pantalla siempre encendida (Wake Lock), refetch al volver a primer plano y cada 30 s, aviso de sin conexión.
- [x] Probado en la base con una sesión de mozo simulada (transacción revertida): crea su pedido, no puede crear ni entregar pedidos de otro mozo, lee menú y mesas, crea y resuelve avisos.
- **4b — Ayuda entre mozos (decidido 5-dic-2026):** un mozo libre puede ayudar en la mesa de otro. El pedido queda a nombre del mozo dueño de la mesa (su facturación y sus avisos) y se registra quién ayudó (`orders.helped_by_waiter_id`, `helped_by_name`). Se entra desde la lista "Todas" o escaneando el QR de la mesa con la sesión de mozo abierta; en la mesa propia el QR no abre el modo ayuda. Se crea con la función `waiter_help_order` (toma mozo y local de la sesión); migración en `migration_mozo_ayuda.sql`. Un mozo no usa el QR como cliente: sigue usando su panel.
- **4c — Aviso y aceptación del ayudante (decidido 5-dic-2026):** cuando cocina marca listo un pedido tomado con ayuda, el aviso le llega a los dos (dueño y ayudante). El ayudante ve **Aceptar / Rechazar**. Si acepta: el aviso "pedido listo" del dueño se apaga, al dueño le llega "Juan se encarga de la comanda de la Mesa N" y el ayudante lo entrega. Si rechaza: al dueño no le llega nada y sigue siendo suyo. Funciones `waiter_claim_order` y `waiter_deliver_order`; migración `migration_mozo_ayuda_aceptar.sql`.
- Textos en `lib/waiterI18n.js`: es y pt completos; en cae a es por ahora (se traduce como actualización cuando se venda en inglés). Los avisos guardados en la base llevan solo datos (ej. el nombre del ayudante) y el texto se arma en el panel según el idioma.
- **Queda para después:** `WaiterQuickSale` (venta rápida del mozo) no se portó; se evalúa en la Fase 6 junto con el cobro. Los avisos `call_waiter` y `request_bill` los genera el cliente en la Fase 5.
- **Aceptación:** flujo completo mozo → cocina → mozo, con avisos en ambos sentidos (se prueba al final, con las demás fases).

### Fase 5 — Cliente en la mesa (QR)
- [x] `ClientView.jsx` en la ruta `?mesa=N&r=...` (pública, sin login; el personal con sesión abre su panel). Menú del salón con búsqueda y carrito, pedidos de la mesa con estado y total, "Llamar al mozo" y "Pedir la cuenta". Textos es/pt en `lib/clientI18n.js`.
- [x] Edge Function `mesa` (desplegada, sin JWT como `tienda`): valida local con salón activo, suscripción vigente, mesa existente/habilitada/no reservada y QR habilitado; precios y estación de cada producto salen de la base. El cliente **no** escribe directo en `orders`. Crea el pedido con el mozo asignado a la mesa; si hay cocina avisa a cocina (`new_order`) y al mozo (`order`), y si es solo bar/bebidas queda listo y avisa al mozo.
- [x] Anti-abuso: 5 pedidos por mesa y 40 por local cada 10 min; avisos de mozo/cuenta sin repetir antes de 3 min y máximo 6 por mesa cada 10 min; máx. 40 líneas y 20 unidades por producto.
- [x] El cliente se entera de que su pedido está listo con aviso en pantalla, vibración y notificación del navegador (si la permitió), consultando cada 8 s mientras la pantalla está visible.
- [x] Migración `migration_fase5_mesa.sql` (aplicada): corrige `notifications.type` para admitir `helper_took` (sin esto fallaba el aviso de la Fase 4c) y agrega índices.
- **Queda para después (5b):** push real con la app cerrada. Hace falta un trigger sobre `orders` que llame a `push` y extender esa función; hoy el trigger solo escucha `delivery_orders`.
- **Aceptación:** escaneo el QR de la mesa 3, pido, cocina lo ve, el mozo recibe el aviso (se prueba al final, con las demás fases).

### Fase 6 — Caja y cobros de salón
- [x] Cobro por mesa en la base (`migration_fase6_cobro.sql`, aplicada): `cashier_open_tables()` lista las mesas con comandas abiertas (mozo, ayudante, aviso de cuenta pedida) y `cashier_collect_table(mesa, comandas, medio, descuento extra)` cobra en una sola transacción, con bloqueo (dos cajeros no cobran la misma comanda). Genera **un pago por mozo responsable** (comisiones), reparte el redondeo en el último, marca las comandas `paid`, libera la mesa si no quedan comandas abiertas y apaga los avisos de la mesa. Los precios salen de la base; el cliente solo elige comandas, medio y descuento.
- [x] `CashierTables.jsx` + `lib/cashierI18n.js` (es/pt; en cae a es): pestaña **Mesas** en `CashierPanel` (visible si el plan incluye `salon`). Lista de mesas con total y marca de "pidió la cuenta", detalle con comandas seleccionables (cobro parcial/por comanda), medio de pago con su recargo o descuento, descuento extra y total. Tiempo real + refresco cada 30 s.
- [x] Los pagos entran en `payments`, así que `AdminCashbox` (historial y totales del día) ya los muestra junto con la venta rápida.
- **Decidido (5-dic-2026): el panel del administrador NO cobra mesas.** Si el dueño quiere cobrar, entra como cajero.
- **6b — Pago desde la mesa (decidido 5-dic-2026):** el cliente toca "Pagar", elige el medio (Efectivo, Tarjeta, Transferencia, **Pix**) y ve el monto con el recargo o descuento del medio. Para Pix y transferencia ve la clave/alias recién cuando pide pagar. Eso crea una solicitud (`table_payment_requests`); **el cliente nunca marca nada como pagado**. El cajero recibe aviso con sonido, ve el banner "El cliente pide pagar con X · $monto", controla que el dinero llegó y toca **Confirmar pago recibido** (cobra con `cashier_resolve_payment_request` → `cashier_collect_table`, un pago por mozo, mesa libre) o **Rechazar** (con motivo opcional). El cliente ve en pantalla "Pago aceptado" (con vibración) o "no se pudo confirmar". Si el cajero cobra por el camino normal, la solicitud cuenta como aceptada. Edge Function `mesa-pago` (sin JWT, monto calculado en servidor, 5 solicitudes por mesa cada 10 min). Migración `migration_fase6b_pago_cliente.sql` (aplicada).
- **Pix:** medio de pago "Pix" cargado para los locales de Brasil; el dueño carga su Chave Pix y titular en Configuración (`restaurants.pix_key`, `pix_holder`). Pix manual (el cajero confirma en su app del banco); Pix automático con QR dinámico y confirmación por banco/Mercado Pago queda como mejora futura.
- **6c — País, Pix y varios clientes por mesa (5-dic-2026, aplicado):** selector de país al registrarse (la base lo lee de los metadatos y crea Pix si es Brasil; si cambia a Brasil después, lo agrega un trigger). Varios clientes por mesa: cada celular manda un `client` y un nombre opcional, ve y paga solo lo suyo; tope de 20 pedidos abiertos por mesa; la caja ve varios pedidos de pago por mesa con el nombre del cliente. QR de mesa descargable con "Escaneá y hacé tu pedido". Edge Functions `mesa` v3 y `mesa-pago` v3. Backend documentado en `BACKEND_SUPABASE.md`. Sin probar en navegador.
- [x] Vista de ventas por canal en el arqueo (`AdminCashbox`, compartido por admin y cajero, 5-dic-2026): tarjetas Salón / Delivery y retiro / Mostrador (tocar una filtra la lista), desglose por medio de pago y etiqueta de canal en cada fila. El canal sale de `payments.table_number` (`MOSTRADOR`, `DELIVERY`/`RETIRO`, el resto = mesas), una sola tabla, sin duplicados. Sin cambios en la base. Queda opcional: el mismo desglose en el dashboard del dueño.
- **Decidido (5-dic-2026): el mostrador queda con el cajero** (el mozo no tiene venta rápida propia). **Idea para más adelante:** una mesa tipo "Barra" con mozo asignado. No llamarla `MOSTRADOR`: ese nombre lo usa la venta rápida (sus pedidos quedan pendientes en `orders`) y la caja los mostraría como cuentas abiertas, con riesgo de cobrar dos veces.
- **Aceptación:** el arqueo de caja del día suma salón + delivery + mostrador sin duplicados (se prueba al final).

### Fase 7 — Pulido y robustez
- [~] **7.2 Realtime con pantalla en reposo (parte 2, 5-dic-2026, código hecho, sin probar en navegador):**
  - Auditoría: Wake Lock ya lo piden `AdminPanel`, `CashierPanel`, `KitchenPanel`, `DriverPanel`, `WaiterPanel` y `AdminDelivery`; los paneles hijos (`AdminTables`, `AdminStaff`, `AdminCashbox`, `CashierTables`, `AdminDashboard`) viven dentro de ellos y los heredan. Cliente de mesa (`ClientView`, `ClientPay`) ya sondea con pantalla visible.
  - Huecos encontrados: `AdminStaff` y `AdminDashboard` sin recarga al volver ni sondeo; `AdminTables` sin sondeo; `AdminCashbox` sin tiempo real (los cobros nuevos no aparecían solos); ningún panel recargaba si el canal se caía y reconectaba.
  - Nuevo `src/hooks/useLiveRefresh.js`: canal realtime + recarga si el canal reconecta + recarga al volver a primer plano, al recuperar red (`online`) y al restaurar la página (`pageshow`) + sondeo de respaldo solo con pantalla visible + máximo una recarga cada 2 s.
  - Aplicado en `AdminStaff`, `AdminTables`, `AdminDashboard`, `AdminCashbox` (ahora escucha `payments`) y `CashierTables` (reemplaza su canal y temporizadores propios).
  - Verificado en la base: `delivery_orders`, `orders`, `notifications`, `payments`, `table_payment_requests`, `tables`, `waiters`, `table_assignments` y `reservations` están en la publicación `supabase_realtime`.
  - **[HECHO, ver la nota siguiente] Parte 2b, texto original:** `KitchenPanel`, `DriverPanel`, `WaiterPanel`, `AdminDelivery`, `AdminPanel` y `CashierPanel` ya tienen su propio realtime + refetch + Wake Lock; no se tocaron para no arriesgar lo que funciona. Falta sumarles la recarga al reconectar el canal (idéntica al hook) y probar en una tablet real. `KitchenPanel` escucha `orders`/`delivery_orders` sin filtro de servidor (filtra en el cliente): conviene filtrar por `restaurant_id` para no recibir eventos de otros locales.
  - **Parte 2b verificada en el código (5-dic-2026):** `src/hooks/useReconnectRefresh.js` (`reconnectHandler` + `useReconnectRefresh`) está aplicado en `KitchenPanel`, `DriverPanel`, `WaiterPanel`, `AdminDelivery`, `AdminPanel`, `CashierPanel`, `AdminStaff`, `AdminTables`, `CashierTables` y `AdminDashboard`. `KitchenPanel` ya filtra en el servidor por `restaurant_id` (`orders` y `delivery_orders`). Se completaron dos huecos: `AdminCashbox` ahora escucha `payments` en tiempo real y recarga al reconectar, y `AdminDashboard` usa el hook que importaba y no llamaba. Compila con `vite build`. **Falta:** probar en una tablet real en reposo 30 min.
- [~] **7.3 Avisos push con OneSignal — parte 1: mozo (5-dic-2026; servidor aplicado, frontend sin probar en navegador ni en celular):**
  - **Por qué:** realtime + Wake Lock solo sirven con la pantalla prendida; con el celular bloqueado el sistema congela la pestaña. Solo Web Push despierta el dispositivo.
  - **OneSignal:** app *Alas Delivery* (App ID `1b2ea857-476f-4ddd-b3f0-193cfb82bba8`, público). Secretos en Supabase: `ONESIGNAL_APP_ID`, `ONESIGNAL_REST_API_KEY` (la clave nunca va al frontend).
  - **Service workers:** el de OneSignal vive en `public/push/onesignal/OneSignalSDKWorker.js` con alcance propio `/push/onesignal/`, para no pisar el `sw.js` de la app (alcance `/`).
  - **Frontend:** `lib/onesignal.js` (init, login, logout, estado, activar), `lib/pushI18n.js` (es/pt/en), `components/PushAlertsBanner.jsx` (franja de estado: activo / desactivado con botón *Activar avisos* / bloqueado con pasos / navegador sin soporte, y botón *Probar*). `WaiterPanel` asocia el dispositivo con `external_id = waiter_<id>` y lo desasocia al salir (importante si el celular se comparte).
  - **Servidor:** Edge Function `onesignal-push` (verify_jwt apagado; autentica adentro) + migración `fase7c_push_onesignal.sql`: columna `notifications.push_sent_at` y trigger `trg_notify_push` (pg_net) que avisa al insertar tipos de mozo (`notif_order_ready`, `call_waiter`, `request_bill`, `helper_took`, `order`). La función "reclama" cada aviso una sola vez (solo recientes, estado `sent`), así que llamarla desde afuera no permite disparar nada que la base no haya generado. Destinatarios: el mozo indicado; si no, el asignado a la mesa; si no, todos los mozos activos del local. Idioma pt si `restaurants.country = 'BR'`.
  - **Verificado:** la función responde (llamada de prueba con id inexistente → `skipped`), trigger y columna creados, la función del trigger no es ejecutable por `anon`/`authenticated`.
  - **Falta:** probar en celular real (Android Chrome con la PWA instalada, pantalla apagada; iPhone solo con la PWA en inicio); confirmar en OneSignal que el *Site URL* coincide con el dominio de producción; la prueba real del botón *Probar*.
  - **7.3b (hecha, verificada 5-dic-2026 en la base y en el código):** `onesignal-push` v2 acepta `action: 'event'` con `kitchen_new`, `delivery_new`, `driver_ready` y `cashier_payment`, con un solo envío por evento (`push_event_log`, clave `<kind>:<id>`). Triggers activos: `trg_push_orders`, `trg_push_delivery_orders`, `trg_push_payment_requests` (función `notify_push_event`, un fallo del push nunca frena el guardado). Frontend: `StaffPushBar` en `KitchenPanel`, `CashierPanel`, `DeliveryPanel` y `DriverPanel` (destinatario `<rol>_<local>`). **Falta:** probar en celulares reales (pantalla apagada) y confirmar el *Site URL* en OneSignal.
- [ ] Fusión de `translations.js` (es/pt/en) sin perder claves de Alas. No bloquea: cada módulo del salón tiene su propio archivo de textos (`salonI18n`, `waiterI18n`, `clientI18n`, `cashierI18n`, `pushI18n`).
- [x] Auto-liberar reservas vencidas en servidor: ya lo hace `salon_tick()` por pg_cron (Fase 1). **Confirmado (5-dic-2026):** el frontend no libera reservas por tiempo; solo hace cambios manuales desde `AdminTables` y `WaiterPanel`.
- [x] Redirecciones en `404.html`/`index.html` y ajustes de PWA/`sw.js`: **no hacen falta** (5-dic-2026). Las rutas nuevas usan query string sobre `/` (`?mesa=N&r=...` y `?role=waiter`), que `App.jsx` ya resuelve, y `sw.js` solo deja pasar las peticiones sin cachear.
- [x] **7.1 Revisión con `get_advisors` (5-dic-2026, aplicada):** `search_path` fijo en 4 funciones, 20 índices en claves foráneas (incluye las del módulo inventario), políticas `own_select`/`own_update` de `profiles` con `(select auth.uid())`. **Se dejó a propósito:** funciones SECURITY DEFINER ejecutables por usuarios con sesión (son las RPC de la app y validan el rol adentro), `waiter_login_list`/`restaurant_access_state`/`can_manage_menu_images` para `anon` (hacen falta antes del login o en políticas de storage), tablas sin política (solo las usan las Edge Functions), vistas `public_menu` y `public_restaurants` (la tienda pública las necesita; cambiarlas rompería la tienda), `unaccent` en `public` (la usa `auto_setup_restaurant`), índices "sin uso" (la base tiene pocos datos), y las políticas permisivas múltiples (fusionarlas es riesgoso; se revisa cuando haya más tráfico). **Pendiente tuyo:** activar "Leaked password protection" en Supabase Auth (Authentication → Settings); la app entra por código de correo, así que es de bajo impacto.
- **Aceptación:** una tablet en reposo 30 min vuelve y recibe pedidos nuevos sin recargar.

### Fase 7b — Suscripciones por módulos (ver sección 2.1)
- [x] Migración (`database_migrations_modulos_fase7b.sql`): `subscription_plans.modules`, `sort_order`, `mp_plan_id_ar/br`; funciones `restaurant_modules`, `restaurant_has_module`, `restaurant_entitlements`.
- [x] 4 planes iniciales cargados **inactivos y con precio 0**: falta ponerles precio y los ids de Mercado Pago (`mp_plan_id_ar`, `mp_plan_id_br`) y activarlos. Mientras tanto la app sigue vendiendo el plan único de siempre.
- [x] `lib/subscription.js`: `MODULES`, `fetchEntitlements`, `hasModule`, `planCheckoutId`, checkout por plan.
- [x] `SubscriptionPanel`: muestra módulos por plan y paga el plan elegido (botón deshabilitado si el plan no tiene id de MP para el país).
- [x] `mp-webhook` v35 y `verify-subscription` v34 guardan el plan contratado; `staff-login` v32 exige el módulo `salon` a los mozos.
- [x] Gating en la base: políticas restrictivas en `tables`, `waiters`, `table_assignments`, `reservations`; `waiter_login_list` vacío sin el módulo.
- [x] Gating en la interfaz (Fase 3) y `restaurant_has_module` en la Edge Function `mesa` (verificado 5-dic-2026: `mesa` v6 llama a `restaurant_has_module(..., 'salon')` además de la suscripción vigente).
- [x] Módulo `inventory` (Fase 10) hecho. [ ] Falta cambio de plan en MP (ver pendientes).
- [ ] Falta: probar un pago real de prueba en Mercado Pago con un plan nuevo.
- **Aceptación:** un local con plan `delivery` no ve ni puede usar nada del salón (ni por la interfaz ni por la API); al cambiar a restaurante completo, el salón se habilita sin recargar datos a mano.
- Conviene hacerla **antes de la Fase 8** y, si se puede, antes de la Fase 3 para no armar pestañas que luego haya que condicionar.

### Fase 8 — QA y despliegue
- [ ] Prueba end-to-end con un local real (mesa → cocina → cobro). Necesita navegador y celulares; no se puede hacer desde la base.
- [x] Prueba de aislamiento entre dos locales (5-dic-2026, en la base, en una transacción que se revierte): un mozo del local A (Pizzería Don Pedro) no ve ninguna fila del local B (Papa Pizza) en 19 tablas con `restaurant_id` (`tables`, `waiters`, `table_assignments`, `reservations`, `orders`, `notifications`, `payments`, `table_payment_requests`, `suppliers`, `inventory_products`, `stock_entries`, `payment_methods`, `menu_items`, `qr_codes`, `quick_sales`, `delivery_orders`, `delivery_customers`, `empresa_subscriptions`, `profiles`); no puede crear pedidos en B, no modifica mesas de B y no puede dar de alta proveedores (módulo inventario). El rol `anon` no accede a `tables`, `waiters`, `reservations`, `orders`, `payments`, `table_payment_requests`, `suppliers` ni `inventory_products`. Control positivo: el mozo sí ve los datos de su propio local. No quedaron datos de prueba.
- [x] `README.md` actualizado (salón, funciones, push, módulos) y nota `estado-proyecto` en Supabase ampliada.
- [x] Compilación: `npm ci` + `vite build` sin errores (5-dic-2026).
- [ ] Merge a `main` y deploy por GitHub Actions (lo hace el dueño del repo: `deploy.yml` publica `dist` en cada push a `main`).
- **Antes del merge, probar con dos celulares:** login de mozos (Fase 2), pedido del mozo → cocina → entrega, QR de mesa → cocina → aviso al mozo, pago desde la mesa → confirmación del cajero, avisos push con pantalla apagada y tablet en reposo.
- **Aceptación:** servicio completo en producción con un local piloto.

### Fase 10 — Proveedores y stock (módulo `inventory`)
**Decisión (5-dic-2026):** RestoGo Max (`Restogomax-main`: `AdminInventory`, `AdminSuppliers`, `AdminStockEntry`) es solo una muestra de referencia. Se diseña **de cero y mejorado**, sin arrastrar sus errores. Requisito nuevo: **cada movimiento de stock queda registrado con quién lo hizo** (dueño, cajero o mozo, con su identidad real de sesión, no un nombre escrito a mano) y puede registrarlo cualquiera de ellos.
- **Datos:** las tablas `suppliers`, `inventory_products` y `stock_entries` ya existen en la base de Alas (0 filas) con el mismo esquema que RestoGo Max. Solo tienen la política `owner_all`; falta el gating por módulo `inventory`.
- **Problemas del original que no se deben repetir:** (1) el stock se actualiza desde el navegador, producto por producto, después de insertar el movimiento: dos usuarios a la vez pisan el stock y un fallo a mitad deja el movimiento y el stock desincronizados → pasar a una función SQL atómica (`register_stock_entry`); (2) las políticas de RestoGo son `USING (true)` para cualquier autenticado → en Alas va RLS por local y módulo; (3) los ajustes (`adjustment`) solo restan, no hay ajuste en positivo; (4) el nombre de quien recibe se escribe a mano (`receiver_name`), no se puede confiar → la base guarda el usuario y rol de la sesión (`created_by`, `created_by_role`, `created_by_name`) y no se pueden editar ni borrar movimientos (solo se corrige con otro movimiento).
- **Entregables:** migración (RLS restrictiva `inventory_module_gate` como en el salón + función atómica), pestañas Inventario / Proveedores / Entradas condicionadas por `hasModule(ent, 'inventory')`, textos es/pt/en, alertas de stock mínimo.
- **Fuera de alcance por ahora:** descuento automático de stock por venta y recetas (RestoGo Max no lo tiene).
- **Avance (5-dic-2026):** migración `database/migrations/fase10_inventario.sql` **aplicada** en Supabase (columnas, restricciones, trigger que protege el stock, RLS con puerta por módulo, `register_stock_entry`, realtime). Frontend hecho: `InventoryManager.jsx` (Stock con alerta de mínimo, Movimientos, Proveedores, formulario de movimiento con varias líneas) y `lib/inventoryI18n.js` (es/pt/en). Pestaña *Inventario* en Admin (dueño: edita productos y proveedores), Caja y Mozo (solo registran movimientos y ven los suyos), todas condicionadas por `hasModule(ent, 'inventory')`. El stock inicial se carga con un ajuste de entrada. Compila con `vite build`; **falta probar en navegador** con un local con el complemento (y dos usuarios a la vez).
- **Interruptores del dueño (5-dic-2026):** `restaurants.delivery_enabled`, `salon_enabled` e `inventory_enabled`. Interfaz en *Configuración* (`AdminModules.jsx`); un módulo está activo si el plan lo incluye **y** el dueño lo encendió; siempre debe quedar Delivery o Salón. Con Delivery apagado se ocultan la pestaña Delivery, los perfiles Delivery/Conductor y los QR de tienda; la base y la función `tienda` ya rechazan pedidos (`block_orders_when_delivery_off`). Apagar no borra datos. Inventario apagado solo oculta la interfaz (el acceso en la base sigue dependiendo del plan).
- **Prueba por módulo y baja (5-dic-2026, escrito; migración y funciones aplicadas):** Salón e Inventario tienen prueba gratis propia (por defecto 10 días, la define el admin maestro en *Periodo de prueba*; `app_config.salon_trial_days` / `inventory_trial_days`), una sola vez por local (`module_trials`, función `start_module_trial`). Delivery usa la prueba general del local. Al encender: con plan o prueba vigente → se enciende; primera vez → arranca la prueba; prueba vencida → lleva a la pestaña Suscripción (hoy el único plan de Mercado Pago; luego se enlazará el plan de cada módulo). Al apagar un módulo **contratado** pregunta "¿cancelar tu suscripción?": Sí → Edge Function `module-request` guarda la solicitud (`module_requests`), envía correo a alastecno24@gmail.com (Google SMTP; secretos `SMTP_USER`, `SMTP_PASS`; opcionales `SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM`, `SUPPORT_EMAIL`). La pestaña Suscripción muestra el estado de los tres módulos (`ModuleSummary.jsx`) y apaga el módulo; No → no cambia nada. Las solicitudes se ven en el admin maestro (pestaña *Solicitudes de baja*). Archivos: `database/migrations/modulos_03_prueba_por_modulo.sql`, `database/functions/module-request`, `database/functions/admin-api`.
- **Aceptación:** local con el complemento Inventario carga proveedores y productos, registra una compra y una salida, y el stock queda correcto aun con dos usuarios a la vez; un local sin el complemento no ve ni puede usar nada.

### Fase 9 (opcional, aparte) — AFIP
Facturación electrónica argentina como Edge Function, si la decisión 2 es "sí".

---

## 4. Reglas de trabajo

1. Nunca sobrescribir un archivo de Alas con el de RestoGo: se parte siempre de la versión de Alas y se le agrega lo que falta.
2. Cada migración SQL queda en el repo, numerada y reversible cuando sea posible.
3. No se copian credenciales, `.env.*` ni `firebase-credentials/`.
4. Todo lo que toca seguridad (PIN, RLS, Edge Functions) se prueba con usuarios de roles distintos antes de cerrar la fase.
5. Al final de cada fase se actualiza la sección "Registro" de este archivo.

---

## 5. Registro

| Fase | Estado | Fecha | Notas |
|---|---|---|---|
| 0 | Hecha | 5-dic-2026 | Auditoría en `AUDITORIA_SALON.md`; falta crear la rama |
| 1 | Hecha | 5-dic-2026 | 4 migraciones aplicadas y probadas; copia en `database_migrations_salon_fase1.sql` |
| 2 | Hecha, falta prueba en navegador | 5-dic-2026 | `staff-login` v31 desplegada; frontend entregado |
| 3 | Hecha en código; falta probar con todo al final | 5-dic-2026 | `AdminTables`, `AdminStaff`, `AdminQR`, `AdminPanel` |
| 4 | Hecha en código; falta probar con todo al final | 5-dic-2026 | `WaiterPanel`; políticas del mozo probadas en la base. 4b (ayuda entre mozos): código listo, 4c (aceptar/rechazar): aplicada |
| 5 | Hecha en código y desplegada; falta probar con todo al final | 5-dic-2026 | `ClientView`, función `mesa` v1, `migration_fase5_mesa.sql`; push con app cerrada queda en 5b |
| 6 | Hecha en base, cajero y cliente (6b pago desde la mesa + Pix); 6c (país, Pix en BR, varios clientes por mesa) hecha y aplicada; falta vista por canal | 5-dic-2026 | `CashierTables`, `cashier_collect_table` |
| 7 | Casi hecha; falta fusión de `translations.js` y pruebas en dispositivos | 5-dic-2026 | 7.1, 7.2 (con 2b), 7.3 (mozo + 7.3b), reservas y rutas verificadas |
| 7b | Hecha en base y backend; falta cargar precios y probar pago | 5-dic-2026 | Suscripciones por módulos (sección 2.1) |
| 8 | En curso | 5-dic-2026 | Aislamiento entre locales probado, README y `estado-proyecto` al día, compila; faltan prueba end-to-end y deploy |
| 10 | Hecha en base y código; falta probar en navegador | 5-dic-2026 | `InventoryManager`, `register_stock_entry` |
