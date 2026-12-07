-- ============================================================
-- TEMPLATE SEED - Nueva Empresa Alas
-- ============================================================
-- Ejecutar en Supabase SQL Editor
-- 
-- INSTRUCCIONES:
-- 1. Crear el usuario desde Supabase Dashboard (Authentication > Users > Add User)
-- 2. Copiar el UUID generado
-- 3. Reemplazar estos valores en todo el archivo:
--    - __UUID_USUARIO__     → UUID del usuario creado en el Dashboard
--    - __UUID_RESTAURANT__  → Generar uno nuevo (ej: https://www.uuidgenerator.net/)
--    - __NOMBRE_RESTAURANT__ → Nombre del restaurante
--    - __DIRECCION__        → Dirección del local
--    - __TELEFONO__         → Teléfono con formato +549...
--    - __EMAIL__            → Email del usuario
--    - __PIN__              → PIN maestro (4 dígitos)
--    - __ALIAS_MP__         → Alias de Mercado Pago/transferencia
--    - __SLUG__             → URL amigable (sin espacios, minúsculas)
--    - __NOMBRE_OWNER__     → Nombre del dueño
-- 4. Ejecutar el SQL completo
-- ============================================================

-- ═══════════════════════════════════════════════════════════
-- PASO 1: Usuario creado desde Supabase Dashboard
-- ═══════════════════════════════════════════════════════════
-- Email: __EMAIL__
-- UUID: __UUID_USUARIO__
-- (Creado manualmente desde Authentication > Users > Add User)


-- ═══════════════════════════════════════════════════════════
-- PASO 2: Crear el restaurante
-- ═══════════════════════════════════════════════════════════
INSERT INTO restaurants (
  id,
  name,
  address,
  phone,
  email,
  owner_id,
  pin_code,
  transfer_alias,
  settings,
  slug,
  timezone,
  total_tables
) VALUES (
  '__UUID_RESTAURANT__',
  '__NOMBRE_RESTAURANT__',
  '__DIRECCION__',
  '__TELEFONO__',
  '__EMAIL__',
  '__UUID_USUARIO__',
  '__PIN__',
  '__ALIAS_MP__',
  '{"currency": "ARS", "language": "es"}',
  '__SLUG__',
  'America/Argentina/Buenos_Aires',
  8
)
ON CONFLICT (id) DO NOTHING;


-- ═══════════════════════════════════════════════════════════
-- PASO 3: Crear el perfil del administrador
-- ═══════════════════════════════════════════════════════════
INSERT INTO profiles (
  id,
  restaurant_id,
  role,
  name
) VALUES (
  '__UUID_USUARIO__',
  '__UUID_RESTAURANT__',
  'owner',
  '__NOMBRE_OWNER__'
)
ON CONFLICT (id) DO NOTHING;


-- ═══════════════════════════════════════════════════════════
-- PASO 4: Crear métodos de pago
-- ═══════════════════════════════════════════════════════════
INSERT INTO payment_methods (restaurant_id, name, kind, modifier_type, modifier_value, is_active) VALUES
  ('__UUID_RESTAURANT__', 'Efectivo', 'cash',         'none',     0,  true),
  ('__UUID_RESTAURANT__', 'Tarjeta Débito', 'card_debit',   'none',     0,  true),
  ('__UUID_RESTAURANT__', 'Tarjeta Crédito', 'card_credit',  'tax',      10, true),
  ('__UUID_RESTAURANT__', 'Transferencia', 'transfer',    'discount', 5,  true),
  ('__UUID_RESTAURANT__', 'Mercado Pago', 'mercado_pago',     'none',     0,  true);


-- ═══════════════════════════════════════════════════════════
-- PASO 5: Activar suscripción (1 año)
-- ═══════════════════════════════════════════════════════════
INSERT INTO empresa_subscriptions (restaurant_id, estado, start_date, end_date)
VALUES (
  '__UUID_RESTAURANT__',
  'active',
  CURRENT_DATE,
  CURRENT_DATE + INTERVAL '1 year'
)
ON CONFLICT (restaurant_id) DO UPDATE SET
  estado = 'active',
  end_date = CURRENT_DATE + INTERVAL '1 year';


-- ═══════════════════════════════════════════════════════════
-- PASO 6: Crear menú de ejemplo (PERSONALIZAR)
-- ═══════════════════════════════════════════════════════════
-- Columnas disponibles:
--   restaurant_id, name, price, subcategory, category, assigned_to, 
--   description, show_in_delivery, show_in_counter, image_url
--
-- category: 'Cocina', 'Bebidas', 'Postres' (u otra)
-- assigned_to: 'Cocina' o 'Mozos' (CHECK constraint, NO otros valores)
-- show_in_delivery: true/false (visible en delivery)
-- show_in_counter: true/false (visible en mostrador)

-- Ejemplo: Descomentar y adaptar según el tipo de negocio
-- INSERT INTO menu_items (restaurant_id, name, price, subcategory, category, assigned_to, description, show_in_delivery, show_in_counter, image_url) VALUES
--   ('__UUID_RESTAURANT__', 'Producto 1',  1000, 'Categoría', 'Cocina', 'Cocina', 'Descripción', true, true, NULL),
--   ('__UUID_RESTAURANT__', 'Bebida 1',    500,  'Gaseosas',  'Bebidas', 'Mozos', 'Descripción', true, true, NULL);


-- ═══════════════════════════════════════════════════════════
-- VERIFICACIÓN
-- ═══════════════════════════════════════════════════════════
-- SELECT name, email, phone, address FROM restaurants WHERE id = '__UUID_RESTAURANT__';
-- SELECT COUNT(*) as total_items FROM menu_items WHERE restaurant_id = '__UUID_RESTAURANT__';
-- SELECT estado, end_date FROM empresa_subscriptions WHERE restaurant_id = '__UUID_RESTAURANT__';
-- SELECT role, name FROM profiles WHERE restaurant_id = '__UUID_RESTAURANT__';
