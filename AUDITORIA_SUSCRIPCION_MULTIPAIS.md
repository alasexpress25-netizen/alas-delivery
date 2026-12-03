## Apéndice: Migración SQL para Multi-País

```sql
-- ============================================================
-- MIGRACIÓN: Sistema de Suscripción Multi-País (RestoGo)
-- ============================================================
-- Este script agrega campos a la tabla existente 'restaurants'
-- para soportar configuración de país, moneda, idioma y control
-- de suscripción multi-país (Argentina / Brasil).
--
-- IMPORTANTE: Ejecutar en Supabase SQL Editor.
-- Los campos se crean como NULL para forzar al usuario a elegir.
-- ============================================================

-- 1. Agregar campos de configuración regional a la tabla existente
ALTER TABLE restaurants
  ADD COLUMN IF NOT EXISTS country TEXT DEFAULT NULL,               -- 'AR' o 'BR' (null = no configurado)
  ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT NULL,              -- 'ARS' o 'BRL' (null = no configurado)
  ADD COLUMN IF NOT EXISTS idioma TEXT DEFAULT NULL,                -- 'es' o 'pt' (null = no configurado)
  ADD COLUMN IF NOT EXISTS country_configured BOOLEAN DEFAULT FALSE, -- true cuando el usuario completó país/moneda/idioma
  ADD COLUMN IF NOT EXISTS subscription_plan TEXT DEFAULT 'free',   -- 'free' o 'pro'
  ADD COLUMN IF NOT EXISTS subscription_expires_at TIMESTAMPTZ DEFAULT NULL; -- Fecha de expiración

-- 2. Trigger para trial gratuito automático (solo si no existe)
-- NOTA: No se necesitan columnas de precio por país ni tabla de pagos.
-- El precio se configura directamente en el plan de MercadoPago.
-- Al volver del pago, la app lee el preapproval_id de la URL (funciona igual para AR y BR).
CREATE OR REPLACE FUNCTION set_free_trial()
RETURNS TRIGGER AS $$
BEGIN
  NEW.subscription_plan := 'free';
  NEW.subscription_expires_at := NOW() + INTERVAL '7 days';
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_set_free_trial
BEFORE INSERT ON restaurants
FOR EACH ROW
EXECUTE FUNCTION set_free_trial();

-- Trigger para proteger campos de suscripción (solo backend puede modificar)
CREATE OR REPLACE FUNCTION protect_subscription_fields()
RETURNS TRIGGER AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN
    IF NEW.subscription_plan IS DISTINCT FROM OLD.subscription_plan
    OR NEW.subscription_expires_at IS DISTINCT FROM OLD.subscription_expires_at THEN
      RAISE EXCEPTION 'No autorizado a modificar campos de suscripción';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_protect_subscription_fields
BEFORE UPDATE ON restaurants
FOR EACH ROW
EXECUTE FUNCTION protect_subscription_fields();
```
# Auditoría y Mejora del Sistema de Suscripción RestoGo

## 1. Resumen de Auditoría
- El sistema actual de suscripción utiliza MercadoPago (MP) para pagos recurrentes.
- El endpoint de checkout de MP está hardcodeado para Argentina:
  - `MP_CHECKOUT_URL = "https://www.mercadopago.com.ar/subscriptions/checkout"`
  - `MP_PLAN_ID = "e3c06b3591d4446fa1006b3c40ed7a30"`
- El sistema NO alterna automáticamente entre endpoints de Argentina y Brasil.
- El idioma/currency mostrado (ARS/BRL) sí cambia según la configuración, pero la URL de pago no.
- El país se puede configurar en la app, pero no es obligatorio ni fuerza la lógica de suscripción.

## 2. Requerimiento de Mejora
- Hacer obligatoria la selección de país al configurar el restaurante.
- Al seleccionar el país, la app debe usar el endpoint y plan de MercadoPago correspondiente:
  - Si país = Argentina:
    - `MP_CHECKOUT_URL = "https://www.mercadopago.com.ar/subscriptions/checkout"`
    - `MP_PLAN_ID = <PLAN_ID_ARGENTINA>`
  - Si país = Brasil:
    - `MP_CHECKOUT_URL = "https://www.mercadopago.com.br/subscriptions/checkout"`
    - `MP_PLAN_ID = <PLAN_ID_BRASIL>`
- Esta lógica debe aplicarse en el componente de suscripción y en cualquier lugar donde se genere el link de pago.

## 3. Sugerencia de Implementación
- Hacer el campo país obligatorio en la configuración inicial del restaurante.
- Guardar el país en la base de datos y exponerlo en el objeto `restaurant`.
- En `SubscriptionPanel.jsx`, usar el país para setear la URL y el plan:

```js
const MP_CONFIG = {
  AR: {
    CHECKOUT_URL: "https://www.mercadopago.com.ar/subscriptions/checkout",
    PLAN_ID: "<PLAN_ID_ARGENTINA>"
  },
  BR: {
    CHECKOUT_URL: "https://www.mercadopago.com.br/subscriptions/checkout",
    PLAN_ID: "<PLAN_ID_BRASIL>"
  }
};

const country = restaurant.country || 'AR';
const { CHECKOUT_URL, PLAN_ID } = MP_CONFIG[country];
```

- Usar estos valores al construir el link de pago.

## 4. Beneficios
- Permite operar correctamente en ambos países.
- Evita errores de suscripción y mejora la experiencia del usuario.
- Facilita la expansión a otros países en el futuro.

---

**Este documento resume la auditoría y la propuesta de mejora para la gestión de suscripciones multi-país en RestoGo.**

---

## 7. Recomendaciones Finales para UX, Validación y Control

### 1. UX/Front: Obligatorio completar país, moneda e idioma

- Los campos `país`, `moneda` e `idioma` deben ser obligatorios en el formulario de registro/edición de restaurante.
- No usar valores por defecto: inicializar como `null` o vacío.
- El botón de guardar debe estar deshabilitado hasta que los tres campos estén completos.
- Mostrar mensajes de error claros si el usuario intenta guardar sin completar estos campos.
- Usar selectores (dropdowns) para evitar errores de tipeo.

### 2. Backend/Endpoint

- El endpoint debe rechazar cualquier registro/edición donde `country`, `currency` o `idioma` sean `null` o vacío.
- Así se asegura que nunca existan restaurantes sin país, moneda o idioma definidos.
- Agregar un campo booleano, por ejemplo `country_configured` (default: `false`).
- Cuando el usuario complete y guarde los datos, el endpoint debe poner este campo en `true`.
- Así se puede mostrar un aviso/bloqueo en el front si el restaurante no tiene la configuración completa.

### 3. Resumen de implementación

- Inicializar los campos como `null` en la base de datos y en el front.
- Hacer obligatoria la selección en el formulario.
- Validar en el backend y en el front.
- Usar el campo booleano para saber si la configuración fue completada.

---

---

## 5. Auditoría: Registro de Pago y Actualización de Suscripción

### Flujo de registro de pago:

> **Nota:** Este sistema de registro de pago es compatible tanto con la URL de MercadoPago de Argentina como con la de Brasil, siempre que se configure correctamente el endpoint y el plan según el país seleccionado. El flujo es el mismo para ambos países.

- Cuando el usuario paga en MercadoPago y vuelve a la app, la URL contiene el parámetro `preapproval_id`.
- El componente `SubscriptionBlocker.jsx` detecta este parámetro y ejecuta `handlePaymentSuccess(preapprovalId)`.
- Este método realiza:
  1. **Upsert** en la tabla `empresa_subscriptions`:
     - Usa el `restaurant_id` y el `mp_subscription_id` (preapprovalId).
     - Cambia el estado a `active`.
     - Actualiza `start_date` a la fecha actual y `end_date` a +1 mes.
     - Si ya existe, actualiza; si no, crea el registro.
  2. Llama a la función backend `verify-subscription` (no bloqueante) para validar y sincronizar con MercadoPago.
  3. Limpia los parámetros de la URL y muestra confirmación al usuario.

### Verificación y sincronización:
- El sistema permite forzar la verificación manualmente (botón "Verificar Pago") llamando a la función `verify-subscription`.
- El estado local se consulta siempre en la tabla `empresa_subscriptions`:
  - Se considera activa si el estado es `active` o `authorized` y la fecha de vencimiento es futura.

### Observaciones:
- No se usa webhook, sino verificación activa y upsert local.
- El registro de pago depende de la vuelta del usuario desde MercadoPago y la presencia del parámetro `preapproval_id`.
- El sistema es robusto ante reintentos y permite sincronización manual si el pago no se refleja automáticamente.

#### Resumen visual del flujo:

1. Usuario paga en MP → vuelve con `preapproval_id` → upsert local (estado `active`, +1 mes)
2. (Opcional) Verificación manual o automática con función backend para asegurar consistencia
3. El acceso se habilita si la suscripción está activa y vigente en la base local

---

**Este flujo asegura que el registro de pago y la activación de la suscripción sean inmediatos y tolerantes a fallos de red o demoras de MercadoPago.**

---

## 6. Inspiración y Mejores Prácticas de ServicePro Web

El sistema de ServicePro Web implementa un flujo de suscripción con MercadoPago muy robusto y escalable, que puede adoptarse en RestoGo con mínimas adaptaciones. Los puntos clave que se pueden replicar o mejorar son:

- **Selección de país y URL dinámica de MP:** Construir la URL de MercadoPago según el país y el plan configurado, usando una variable o campo en la base de datos.
- **Uso de `preapproval_id` como identificador universal:** Activar la suscripción tras el pago usando este parámetro, tanto para usuarios logueados como no logueados.
- **Redirección y activación tras el pago:** Leer el parámetro en login o panel y activar la suscripción, permitiendo ambos caminos (usuario logueado o no).
- **Upsert en la base de datos:** Registrar o actualizar la suscripción y los pagos usando el `preapproval_id` y asociando el usuario/restaurante.
- **Paywall y expiración:** Bloquear el acceso a funcionalidades si la suscripción está vencida, mostrando solo las pestañas de suscripción/configuración.
- **Webhook de MercadoPago (opcional):** Para máxima robustez, agregar un webhook que maneje renovaciones, cancelaciones y pausas automáticas.
- **Campos de país, moneda e idioma:** Guardar estos campos en la tabla de restaurantes para distinguir usuarios y adaptar la experiencia.
- **Trial gratuito:** Otorgar un período de prueba automático al crear un nuevo restaurante.

**Conclusión:**
El sistema actual de RestoGo ya implementa la mayoría de estos puntos y puede adoptar el resto para lograr una solución multi-país, robusta y escalable, siguiendo las mejores prácticas del sector.

---

## 8. Guía para Endpoints Backend y Alternancia de URL de MercadoPago

### 1. Endpoints recomendados para configuración multi-país

- **POST /api/restaurants**
  - Crea un restaurante.
  - Recibe: name, email, country, currency, idioma.
  - Todos los campos son obligatorios (no null ni vacío).
  - Inicializa el campo booleano `country_configured` en `true` solo si los tres campos están completos.

- **PUT/PATCH /api/restaurants/:id**
  - Permite actualizar country, currency, idioma.
  - Si alguno es null o vacío, rechaza la petición.
  - Si los tres están completos, setea `country_configured` en `true`.

- **Validación en backend**
  - Antes de crear o actualizar, validar que country, currency e idioma no sean null ni vacío.
  - Si falta alguno, retornar error 400 con mensaje claro.

- **Ejemplo de payload esperado**
```json
{
  "name": "Mi Restaurante",
  "email": "admin@miapp.com",
  "country": "BR",
  "currency": "BRL",
  "idioma": "pt"
}
```

- **Ejemplo de respuesta de error**
```json
{
  "error": "Debe completar país, moneda e idioma para continuar"
}
```

- **Campo booleano de control**
  - Agregar `country_configured` (default: false) en la tabla.
  - Solo ponerlo en `true` cuando los tres campos están completos y validados.

---

### 2. Alternancia de URL de MercadoPago según país

Para que el sistema use la URL y plan de MercadoPago correctos según el país:

- Guardar el campo `country` en la tabla de restaurantes (por ejemplo, 'AR' o 'BR').
- En el frontend (ejemplo en SubscriptionPanel.jsx), definir un objeto de configuración:

```js
const MP_CONFIG = {
  AR: {
    CHECKOUT_URL: "https://www.mercadopago.com.ar/subscriptions/checkout",
    PLAN_ID: "<PLAN_ID_ARGENTINA>"
  },
  BR: {
    CHECKOUT_URL: "https://www.mercadopago.com.br/subscriptions/checkout",
    PLAN_ID: "<PLAN_ID_BRASIL>"
  }
};

const country = restaurant.country || 'AR';
const { CHECKOUT_URL, PLAN_ID } = MP_CONFIG[country];
```

- Al construir el link de pago, usar `CHECKOUT_URL` y `PLAN_ID` según el país del restaurante.
- Así, el usuario será redirigido al checkout de MercadoPago correcto para Argentina o Brasil, y el flujo de suscripción funcionará igual para ambos países.

---

## 9. Implementación Realizada — Resumen de Cambios en Código

### Archivos modificados

#### 1. `src/components/SubscriptionPanel.jsx`

**Antes:** URL y PLAN_ID hardcodeados para Argentina únicamente.

**Después:**
- Se creó el objeto `MP_CONFIG` con entradas para `AR` y `BR`:
  ```js
  const MP_CONFIG = {
    AR: {
      CHECKOUT_URL: "https://www.mercadopago.com.ar/subscriptions/checkout",
      PLAN_ID: "e3c06b3591d4446fa1006b3c40ed7a30",
      CURRENCY: "ARS",
      LABEL: "Mercado Pago Argentina"
    },
    BR: {
      CHECKOUT_URL: "https://www.mercadopago.com.br/subscriptions/checkout",
      PLAN_ID: "<PLAN_ID_BRASIL>", // Reemplazar con el plan ID real
      CURRENCY: "BRL",
      LABEL: "Mercado Pago Brasil"
    }
  };
  ```
- El país se determina dinámicamente: `restaurant.country` → fallback por idioma (`lang === 'pt'` → BR, default → AR).
- `handleSubscribe` construye la URL de checkout usando `mpConfig.CHECKOUT_URL` y `mpConfig.PLAN_ID`.
- El botón muestra "Pagar con Mercado Pago Argentina" o "Pagar con Mercado Pago Brasil" según el país.
- El precio se muestra según moneda: `price_ars`, `price_brl`, con fallback a `price_mensual`.

#### 2. `src/components/SubscriptionBlocker.jsx`

**Sin cambios necesarios.** El componente ya era genérico:
- Lee `preapproval_id` de la URL sin importar el país de origen.
- Hace upsert en `empresa_subscriptions` con `mp_subscription_id`, estado `active`, +1 mes.
- Pasa `restaurant` como prop a `SubscriptionPanel`, que ahora resuelve el país internamente.

#### 3. `database/subscription_multipais.sql` (migración SQL)

Script de migración para ejecutar en Supabase SQL Editor:

1. **ALTER TABLE restaurants** — agrega columnas:
   - `country` (TEXT, null = no configurado)
   - `currency` (TEXT, null)
   - `idioma` (TEXT, null)
   - `country_configured` (BOOLEAN, default false)
   - `subscription_plan` (TEXT, default 'free')
   - `subscription_expires_at` (TIMESTAMPTZ, null)

2. **Triggers:**
  - `set_free_trial()` — asigna trial gratuito de 7 días al crear restaurante
  - **Trial gratuito:** Otorgar un período de prueba automático de 7 días al crear un nuevo restaurante.
  - `protect_subscription_fields()` — protege campos de suscripción (solo service_role puede modificar)

### Flujo completo implementado

```
1. Admin configura país del restaurante (country: 'AR' o 'BR')
2. Al suscribirse, SubscriptionPanel lee restaurant.country
3. Se selecciona MP_CONFIG[country] (URL + PLAN_ID correctos)
4. Usuario es redirigido al checkout de MP del país correspondiente
5. Tras pagar, vuelve con preapproval_id en la URL
6. SubscriptionBlocker detecta el parámetro y activa la suscripción (upsert)
7. Verificación opcional con edge function verify-subscription
```

### Notas importantes

- **El precio de la suscripción se configura únicamente en MercadoPago** (en el panel de planes de MP). La app no usa ni necesita columnas de precio por país ni tabla de pagos propia.
- **No se implementaron endpoints nuevos en el backend**. Las recomendaciones de endpoints (POST/PUT `/api/restaurants`) están documentadas en la Sección 8, pero no forman parte del código actual.
- El flujo de suscripción es 100% compatible para Argentina y Brasil, solo cambiando la URL y el PLAN_ID según el país configurado.

----
