# Alas — Documento para el Webmaster

> **Objetivo**: Este documento describe las dos aplicaciones **Alas Delivery** y **Alas Max** para que el administrador web pueda crear las páginas correspondientes en el sitio.

---

## 1. ¿Qué es Alas?

Alas es una **plataforma SaaS de gestión integral para negocios gastronómicos** (pizzerías, heladerías, restaurantes, etc.) que operan con envío a domicilio, retiro en mostrador y venta presencial. Funciona como **aplicación web progresiva (PWA)** instalable en cualquier dispositivo (celular, tablet, PC) sin necesidad de descargar desde tiendas de apps.

El backend corre sobre **Supabase** (base de datos en tiempo real) y cuenta con un servidor externo para facturación electrónica, notificaciones push y bots de atención.

---

## 2. Las dos versiones

| Característica | Alas Delivery | Alas Max |
|---|---|---|
| Gestión de pedidos delivery | Si | Si |
| Venta mostrador (POS) | Si | Si |
| Panel de cocina | Si | Si |
| Panel de conductor | Si | Si |
| Facturación electrónica AFIP | Si | Si |
| Multilenguaje (ES / EN / PT) | Si | Si |
| Bot de texto (chat) para personas con discapacidad | No | **Si** |
| Bot de voz para personas con discapacidad | No | **Si** |

> **Alas Max** es la versión ampliada que incluye **bots de asistencia por texto y por voz**, diseñados para que personas con discapacidad visual, motriz u otras puedan realizar pedidos de forma autónoma e inclusiva.

---

## 3. Funcionalidades principales

### 3.1 Sistema de roles

La app maneja **5 roles** con accesos independientes. Cada rol tiene su propia pantalla y puede accederse por QR, link directo o login tradicional:

| Rol | Acceso | Descripción |
|---|---|---|
| **Administrador (Owner)** | Email + contraseña + PIN maestro | Control total del negocio |
| **Cajero** | PIN de 4 dígitos | Venta rápida, caja e invoicing |
| **Cocina** | Acceso directo (sin PIN) | Monitor de comandas en tiempo real |
| **Delivery** | Acceso directo (sin PIN) | Gestión de pedidos de envío |
| **Conductor** | Acceso directo (sin PIN) | Vista simplificada para el repartidor en moto |

---

### 3.2 Panel de Administración (9 secciones)

| Sección | Descripción |
|---|---|
| **Dashboard** | Estado general del negocio: alertas activas, pedidos en curso (pendientes, preparando, en camino) con actualización en tiempo real. Configuración del restaurante (nombre, dirección, teléfono, alias de transferencia, PIN). |
| **Venta Rápida (POS)** | Interfaz de punto de venta para clientes presenciales. Menú visual con búsqueda, carrito, selección de método de pago con cálculo automático de recargos/descuentos. Envía la comanda a cocina automáticamente. |
| **Caja** | Historial diario de cobros con selector de fecha. Resumen de totales e ingresos del día. Detalle expandible por transacción. |
| **Delivery** | Ciclo completo del pedido: pendiente → confirmado → preparando → listo para embalar → en camino → entregado. Notificaciones push al cliente en cada cambio de estado. Link a Google Maps. Enlace a la tienda online del negocio. Control de stock automático. |
| **Menú** | ABM de productos con nombre, precio, subcategoría, descripción, tiempo estimado de preparación. Carga de imágenes con drag & drop (auto-redimensionadas a WebP). Toggle de visibilidad para mostrador y/o delivery. |
| **Descuentos y Métodos de Pago** | Configuración de métodos de pago (Efectivo, Débito, Crédito, Transferencia, MercadoPago) con recargo o descuento porcentual por método. |
| **AFIP (Facturación Electrónica)** | Asistente de 5 pasos: datos fiscales, certificados digitales, punto de venta, prueba de homologación y activación en producción. Emite Factura A, B y C. Impresión en A4, ticket 80mm y 58mm. QR fiscal según RG 4291/2018. |
| **Códigos QR** | Generación de QR para los 4 roles operativos (cocina, cajero, delivery, conductor). Cada QR abre la app directamente en el panel correspondiente. Opciones de copiar link, abrir y descargar PNG. |
| **Suscripción** | Visualización del plan activo, fecha de vencimiento y pago vía MercadoPago. |

---

### 3.3 Panel de Cocina

- **Monitor a pantalla completa** con tema oscuro optimizado para pantallas de cocina.
- Comandas en tiempo real con temporizador de preparación.
- **Anuncios por voz (TTS)**: la app lee en voz alta las nuevas comandas automáticamente ("¡Atención cocina! Hay una nueva comanda...").
- Sonido de alerta al recibir pedidos nuevos.
- Flujo de preparación: pendiente → cocinando → listo.
- Diferencia entre pedidos delivery, retiro y mostrador.

---

### 3.4 Panel de Cajero

- Venta rápida (POS) igual que en el admin.
- Historial de caja del día.
- Emisión de facturación electrónica AFIP.
- PIN propio independiente del administrador.

---

### 3.5 Panel de Delivery

- Gestión completa de pedidos de envío desde la recepción hasta la entrega.
- Seguimiento de estado en tiempo real.
- Base de datos de clientes con dirección y teléfono.
- Navegación a la dirección del cliente vía Google Maps.

---

### 3.6 Panel del Conductor (Repartidor)

- Interfaz **ultra-simplificada y mobile-first** para el repartidor en moto.
- Solo muestra pedidos "listos para retirar" y "en camino".
- Botón de **Google Maps** para navegar a la dirección.
- Botón de **Llamar** al cliente (un toque).
- Único botón de acción: **"Entregado"**, que notifica al cliente automáticamente.

---

### 3.7 Sistema de facturación electrónica (AFIP Argentina)

- Integración completa con AFIP para emitir facturas tipo A, B y C.
- Soporte de certificados digitales (.crt / .key).
- Generación de CAE y QR fiscal.
- Impresión adaptada a 3 formatos: A4, ticket térmico 80mm y 58mm.
- Historial de facturas emitidas con paginación.

---

## 4. Características técnicas destacadas

| Característica | Detalle |
|---|---|
| **PWA instalable** | Se instala desde el navegador como app nativa en celular, tablet o PC. No requiere App Store ni Play Store. |
| **Tiempo real** | Todos los paneles se actualizan instantáneamente sin recargar la página (Supabase Realtime). |
| **Notificaciones push** | Alertas al cliente sobre el estado de su pedido. Alertas al cajero y cocina sobre nuevos pedidos. |
| **Voz (TTS)** | Lectura automática de comandas en la cocina usando Web Speech API. |
| **Multilenguaje** | Español, Inglés y Portugués. Detección automática del idioma del dispositivo. Cada rol puede tener su propio idioma. |
| **Multi-tenant** | Un mismo sistema sirve a múltiples negocios, cada uno con su propia configuración, menú, empleados y datos aislados. |
| **Responsive** | Diseño adaptable a cualquier tamaño de pantalla. Menú hamburguesa en móvil. Botones grandes para uso en cocina. |
| **Tienda online** | Cada negocio tiene su propia tienda online accesible por link (`/tienda/nombre-del-negocio`). |

---

## 5. Integraciones externas

| Servicio | Uso |
|---|---|
| **AFIP** | Facturación electrónica argentina |
| **MercadoPago** | Cobro de suscripciones y pagos |
| **Google Maps** | Navegación para repartidores |
| **Supabase** | Base de datos, autenticación, storage de imágenes, tiempo real |
| **Web Push (VAPID)** | Notificaciones push al navegador del cliente |
| **QR Server API** | Generación de códigos QR |

---

## 6. Exclusivo de Alas Max

### 6.1 Bot de texto (Chat)

Asistente conversacional integrado que permite a personas con discapacidad motriz o cognitiva realizar pedidos mediante un **chat de texto** guiado. El bot interpreta las intenciones del usuario y lo guía paso a paso por el menú, armado del pedido, selección de método de pago y confirmación.

### 6.2 Bot de voz

Asistente por **reconocimiento y síntesis de voz** pensado para personas con discapacidad visual. El usuario interactúa hablando y el bot responde en voz alta, permitiendo navegar el menú, armar un pedido y confirmar la compra sin necesidad de leer ni tocar la pantalla.

> Ambos bots están diseñados bajo principios de **accesibilidad e inclusión**, facilitando la autonomía de personas que de otro modo necesitarían asistencia para realizar un pedido.

---

## 7. Modelo de negocio

- **SaaS por suscripción** mensual.
- Precios en **ARS** (pesos argentinos) y **BRL** (reales brasileños).
- Pago mediante **MercadoPago**.
- La app bloquea el acceso si la suscripción no está activa, mostrando opciones de pago y verificación.

---

## 8. Público objetivo

- Pizzerías, heladerías, rotiserías y negocios gastronómicos con delivery.
- Locales con venta presencial en mostrador.
- Negocios que necesitan facturación electrónica AFIP.
- Emprendimientos que buscan una solución completa sin invertir en desarrollo propio.
- **(Alas Max)** Negocios comprometidos con la inclusión y la accesibilidad.

---

## 9. Resumen para las páginas web

### Página de Alas Delivery

**Tagline sugerido**: *"Gestión integral para tu negocio gastronómico: pedidos, delivery, cocina, caja y facturación en una sola app."*

**Puntos clave para destacar**:
- App instalable (PWA), no requiere descarga de tiendas.
- 5 roles con acceso por QR.
- Cocina en tiempo real con alertas por voz.
- Seguimiento de pedidos con notificaciones push al cliente.
- Facturación electrónica AFIP completa.
- Punto de venta (POS) para mostrador.
- Tienda online para cada negocio.
- Multilenguaje: Español, Inglés, Portugués.

---

### Página de Alas Max

**Tagline sugerido**: *"Todo lo que hace Alas Delivery, más la inclusión que tu negocio necesita."*

**Puntos clave para destacar**:
- Todas las funcionalidades de Alas Delivery.
- **Bot de texto** para pedidos asistidos por chat.
- **Bot de voz** para pedidos asistidos por voz.
- Diseñado para personas con discapacidad visual, motriz y cognitiva.
- Compromiso con la accesibilidad y la autonomía del usuario.

---

*Documento generado el 11 de febrero de 2026 para uso interno del equipo de desarrollo web.*
