# Prompt para agregar rol Conductor (Driver) a la app

Necesito agregar un nuevo rol "Conductor" (driver) a mi app. La app tiene la misma estructura que Alas Delivery Max con estos componentes: App.jsx, Login.jsx, AdminPanel.jsx, AdminDelivery.jsx, DeliveryPanel.jsx, y el archivo de traducciones en src/lib/translations.js.

## ¿Qué quiero?

1. **Nuevo rol `driver` (Conductor)** — Un rol separado de "Delivery" pensado para el repartidor en moto.
2. **DriverPanel** — Una pantalla especial para el conductor que:
   - Solo muestra pedidos en estado `ready_for_pickup` y `out_for_delivery`
   - Solo tiene UN botón de acción: "Entregado" (NO puede cambiar a ningún otro estado)
   - Tiene botón de **Google Maps** que abre navegación a la dirección del cliente
   - Tiene botón de **Llamar** al teléfono del cliente
   - Muestra: datos del cliente, items, total, método de pago, notas
   - Se actualiza en tiempo real vía Supabase channels
   - Envía notificación push al cliente cuando marca "entregado" (usa el endpoint `/api/delivery/notify-status`)
3. **Acceso por QR sin PIN** — El conductor accede escaneando un QR, sin necesidad de PIN (acceso directo como cocina)
4. **Pestaña "QRs" en AdminPanel** — Nueva tab que genera QR codes para los roles: Cocina, Cajero, Delivery y Conductor. Cada QR tiene botones de Copiar link, Abrir y Descargar PNG. Usa `https://api.qrserver.com/v1/create-qr-code/` para generar las imágenes.
5. **Traducciones** en los 3 idiomas (ES, EN, PT).

## Cambios necesarios por archivo:

### 1. CREAR `src/components/DriverPanel.jsx`

Componente que recibe `{ onLogout, restaurant }`. Usa icono `Bike` de lucide-react. Fetch de `delivery_orders` filtrado por `restaurant_id` y `status IN ('ready_for_pickup', 'out_for_delivery')` de las últimas 24 horas. Fetch de `delivery_customers` para resolver nombres, teléfonos y direcciones. Suscripción realtime al canal `driver_orders_{restaurant.id}` en tabla `delivery_orders`. Función `markAsDelivered(orderId)` que hace UPDATE status='delivered' y notifica al cliente via fetch POST. Función `openGoogleMaps(address)` que abre `https://www.google.com/maps/dir/?api=1&destination={encodedAddress}`. Stats: cuenta de ready_for_pickup y out_for_delivery. Cards con: ID, status badge, método de pago badge, cliente (nombre, teléfono clickeable con tel:, dirección), total, items, notas, botones (Google Maps, Llamar, Entregado). Estado vacío con icono Bike y mensaje.

### 2. CREAR `src/components/AdminQR.jsx`

Componente que recibe `{ restaurant }`. Genera URLs de deep link con formato: `{window.location.origin}/?role={role}&r={restaurant.id}`. Genera QR usando: `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data={encodedUrl}&bgcolor=ffffff&color=0f172a&margin=8`. Define 4 roles: kitchen (Flame, red), cashier (Wallet, cyan), delivery (Truck, green), driver (Bike, emerald). Cada card tiene: icono, label, descripción, imagen QR, URL truncada, botones (Copiar, Abrir, Descargar PNG). Grid 1 col mobile, 2 cols desktop.

### 3. MODIFICAR `src/App.jsx`

Agregar lazy import: `const DriverPanel = lazy(() => import('@/components/DriverPanel'));`

En el useEffect de deep linking, agregar después del bloque de delivery:

```jsx
else if (roleParam === 'driver') {
    setActiveRole({ role: 'driver', name: 'Conductor' });
}
```

En el render condicional, agregar después del bloque de delivery:

```jsx
{activeRole.role === 'driver' && (
    restaurant ? <DriverPanel onLogout={handleLogoutRole} restaurant={restaurant} /> : <LoadingFallback />
)}
```

### 4. MODIFICAR `src/components/Login.jsx`

Agregar `Bike` al import de lucide-react.

En `handleRoleAuth`, agregar después del bloque de delivery:

```jsx
else if (roleMode === 'driver') {
    onRoleSelect({ role: 'driver', name: t('driver_role') });
}
```

En `getRoleTitle`, agregar:

```jsx
case 'driver': return t('driver_role');
```

En la grilla de roles (role_select), agregar una 5ta card después de la card de Delivery:

```jsx
<RoleCard
    icon={<Bike className="w-8 h-8 text-emerald-600" />}
    title={t('driver_role')}
    desc="Conductor"
    color="bg-emerald-100"
    onClick={() => setRoleMode('driver')}
/>
```

Cambiar la grilla de `grid-cols-2 md:grid-cols-4 max-w-4xl` a `grid-cols-2 md:grid-cols-5 max-w-5xl`.

En el formulario de auth por rol, agregar bloque para driver (acceso directo sin PIN):

```jsx
{roleMode === 'driver' && (
    <p className="text-center text-slate-500 py-4">{t('direct_access_driver')}</p>
)}
```

### 5. MODIFICAR `src/components/AdminPanel.jsx`

Agregar import: `import AdminQR from './AdminQR';`

Agregar `QrCode` al import de lucide-react.

Agregar TabTrigger entre AFIP y Suscripción:

```jsx
<TabTrigger value="qr" icon={QrCode} label={t('tab_qr')} />
```

Agregar TabsContent:

```jsx
<TabsContent value="qr"><AdminQR restaurant={restaurant} /></TabsContent>
```

### 6. MODIFICAR `src/lib/translations.js`

Agregar estas keys en las 3 secciones de idioma.

**Español (es) — Agregar después de `delivery_qr_desc`:**

```
qr_role_driver: "Conductor",
driver_qr_desc: "Acceso directo para el repartidor (solo marcar entregado)",
```

**Español (es) — Agregar después de `delivery_panel`:**

```
driver_role: "Conductor",
driver_panel: "Panel de Conductor",
direct_access_driver: "Acceso directo para repartidores.",
driver_desc: "Solo entregas asignadas",
driver_no_orders: "Sin entregas pendientes",
driver_no_orders_desc: "Cuando haya pedidos listos para entregar, aparecerán aquí.",
driver_ready_pickup: "Listos para retirar",
driver_on_way: "En camino",
driver_marked_delivered: "Pedido marcado como entregado",
```

**English (en) — Agregar después de `delivery_qr_desc`:**

```
qr_role_driver: "Driver",
driver_qr_desc: "Direct access for driver (mark delivered only)",
```

**English (en) — Agregar después de `delivery_panel`:**

```
driver_role: "Driver",
driver_panel: "Driver Panel",
direct_access_driver: "Direct access for drivers.",
driver_desc: "Assigned deliveries only",
driver_no_orders: "No pending deliveries",
driver_no_orders_desc: "When orders are ready to deliver, they will appear here.",
driver_ready_pickup: "Ready for pickup",
driver_on_way: "On the way",
driver_marked_delivered: "Order marked as delivered",
```

**Português (pt) — Agregar después de `delivery_qr_desc`:**

```
qr_role_driver: "Motorista",
driver_qr_desc: "Acesso direto para o entregador (apenas marcar entregue)",
```

**Português (pt) — Agregar después de `delivery_panel`:**

```
driver_role: "Motorista",
driver_panel: "Painel do Motorista",
direct_access_driver: "Acesso direto para entregadores.",
driver_desc: "Apenas entregas atribuídas",
driver_no_orders: "Sem entregas pendentes",
driver_no_orders_desc: "Quando houver pedidos prontos para entregar, aparecerão aqui.",
driver_ready_pickup: "Prontos para retirar",
driver_on_way: "A caminho",
driver_marked_delivered: "Pedido marcado como entregue",
```

## Tablas de Supabase que ya existen (no crear):

- `delivery_orders` con campos: id, restaurant_id, customer_id, status, items, total_amount, delivery_address, delivery_notes, payment_method, order_mode, order_source, created_at
- `delivery_customers` con campos: id, restaurant_id, name, phone, address

## Notas importantes:

- La key de traducción `tab_qr` ya existe, solo hay que agregar la tab en AdminPanel
- El deep link usa el parámetro `?role=driver&r={restaurantId}`
- El DriverPanel es un componente independiente y simplificado, NO reutiliza AdminDelivery
- El conductor NO puede: confirmar, cancelar, procesar, ni cambiar estados. SOLO puede marcar "Entregado"
- El acceso del conductor es directo sin PIN (igual que cocina)
- Para la notificación push al marcar entregado, usar el endpoint del chat-platform: POST a `https://restogomax-production-2288.up.railway.app/api/delivery/notify-status` con body: `{ tenantId, orderId, customerId, customerName, customerPhone, status: 'delivered', totalAmount, language: 'es' }`
