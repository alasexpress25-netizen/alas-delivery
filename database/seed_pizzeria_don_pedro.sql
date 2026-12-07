-- ============================================================
-- PIZZERÍA DON PEDRO - Datos de ejemplo completos
-- ============================================================
-- Ejecutar en Supabase SQL Editor
-- IMPORTANTE: Este script crea un usuario de auth, restaurante, perfil,
-- métodos de pago y un menú completo de pizzería.
--
-- Credenciales de acceso:
--   Email: donpedro@demo.com
--   Password: DonPedro2026!
--   PIN Maestro: 1234
-- ============================================================

-- ═══════════════════════════════════════════════════════════
-- PASO 1: Usuario ya creado desde Supabase Dashboard
-- ═══════════════════════════════════════════════════════════
-- Usuario: donpedro@demo.com / DonPedro2026!
-- UUID: bb890732-c305-4330-a37e-866cd33b9a89
-- (Creado manualmente desde Authentication > Users > Add User)


-- ═══════════════════════════════════════════════════════════
-- PASO 2: Crear el restaurante (pizzería)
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
  'f0f0f0f0-1111-2222-3333-444444444444',
  'Pizzería Don Pedro',
  'Av. San Martín 1250, Buenos Aires',
  '+5491155551234',
  'donpedro@demo.com',
  'bb890732-c305-4330-a37e-866cd33b9a89',
  '1234',
  'DONPEDRO.PIZZA.MP',
  '{"currency": "ARS", "language": "es"}',
  'donpedro-pizza',
  'America/Argentina/Buenos_Aires',
  0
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
  'bb890732-c305-4330-a37e-866cd33b9a89',
  'f0f0f0f0-1111-2222-3333-444444444444',
  'owner',
  'Pedro García'
)
ON CONFLICT (id) DO NOTHING;


-- ═══════════════════════════════════════════════════════════
-- PASO 4: Crear métodos de pago
-- ═══════════════════════════════════════════════════════════
INSERT INTO payment_methods (restaurant_id, name, kind, modifier_type, modifier_value, is_active) VALUES
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Efectivo', 'cash',         'none',     0,  true),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Tarjeta Débito', 'card_debit',   'none',     0,  true),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Tarjeta Crédito', 'card_credit',  'tax',      10, true),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Transferencia', 'transfer',    'discount', 5,  true),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Mercado Pago', 'mercado_pago',     'none',     0,  true);


-- ═══════════════════════════════════════════════════════════
-- PASO 5: Crear el menú completo
-- ═══════════════════════════════════════════════════════════

-- ─────────────────────────────────────
-- PIZZAS CLÁSICAS
-- ─────────────────────────────────────
INSERT INTO menu_items (restaurant_id, name, price, subcategory, category, assigned_to, description, show_in_delivery, show_in_counter, image_url) VALUES
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Muzzarella',               4500,  'Pizzas Clásicas', 'Cocina', 'Cocina', 'Mozzarella fundida sobre salsa de tomate casera', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Napolitana',               5200,  'Pizzas Clásicas', 'Cocina', 'Cocina', 'Mozzarella, tomate fresco en rodajas, ajo y orégano', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Fugazzeta',                5000,  'Pizzas Clásicas', 'Cocina', 'Cocina', 'Doble masa rellena de muzzarella y cebolla', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Fugazza',                  4200,  'Pizzas Clásicas', 'Cocina', 'Cocina', 'Masa crocante con abundante cebolla y aceitunas', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Anchoas',                  5500,  'Pizzas Clásicas', 'Cocina', 'Cocina', 'Muzzarella con anchoas importadas', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Jamón y Morrones',         5800,  'Pizzas Clásicas', 'Cocina', 'Cocina', 'Muzzarella, jamón cocido y morrones asados', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Calabresa',                5200,  'Pizzas Clásicas', 'Cocina', 'Cocina', 'Muzzarella con longaniza calabresa en rodajas', true, true, NULL);

-- ─────────────────────────────────────
-- PIZZAS ESPECIALES
-- ─────────────────────────────────────
INSERT INTO menu_items (restaurant_id, name, price, subcategory, category, assigned_to, description, show_in_delivery, show_in_counter, image_url) VALUES
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Cuatro Quesos',            6500,  'Pizzas Especiales', 'Cocina', 'Cocina', 'Muzzarella, roquefort, parmesano y provolone', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Don Pedro Especial',       7200,  'Pizzas Especiales', 'Cocina', 'Cocina', 'Jamón crudo, rúcula, tomates cherry y parmesano', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Roquefort y Nuez',         6800,  'Pizzas Especiales', 'Cocina', 'Cocina', 'Muzzarella, roquefort y nueces caramelizadas', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Capresse',                 6200,  'Pizzas Especiales', 'Cocina', 'Cocina', 'Tomate fresco, mozzarella de búfala, albahaca y oliva', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Pollo BBQ',                6800,  'Pizzas Especiales', 'Cocina', 'Cocina', 'Pollo desmenuzado, salsa BBQ, cebolla morada y cilantro', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Vegetariana',              6000,  'Pizzas Especiales', 'Cocina', 'Cocina', 'Champiñones, morrones, aceitunas, cebolla y rúcula', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Hawaiana',                 6200,  'Pizzas Especiales', 'Cocina', 'Cocina', 'Muzzarella, jamón y ananá grillado', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Pepperoni',                6500,  'Pizzas Especiales', 'Cocina', 'Cocina', 'Abundante pepperoni importado con muzzarella', true, true, NULL);

-- ─────────────────────────────────────
-- EMPANADAS
-- ─────────────────────────────────────
INSERT INTO menu_items (restaurant_id, name, price, subcategory, category, assigned_to, description, show_in_delivery, show_in_counter, image_url) VALUES
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Empanada de Carne',        1200,  'Empanadas', 'Cocina', 'Cocina', 'Carne cortada a cuchillo, cebolla, huevo y aceitunas', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Empanada de Pollo',        1200,  'Empanadas', 'Cocina', 'Cocina', 'Pollo desmenuzado con salsa blanca y choclo', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Empanada de Jamón y Queso',1200,  'Empanadas', 'Cocina', 'Cocina', 'Jamón cocido y queso muzzarella', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Empanada de Humita',       1200,  'Empanadas', 'Cocina', 'Cocina', 'Choclo cremoso con salsa blanca', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Empanada de Verdura',      1200,  'Empanadas', 'Cocina', 'Cocina', 'Espinaca, ricota y nuez moscada', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Docena de Empanadas Surtidas', 12000, 'Empanadas', 'Cocina', 'Cocina', '12 empanadas surtidas a elección', true, true, NULL);

-- ─────────────────────────────────────
-- CALZONES Y ESPECIALES AL HORNO
-- ─────────────────────────────────────
INSERT INTO menu_items (restaurant_id, name, price, subcategory, category, assigned_to, description, show_in_delivery, show_in_counter, image_url) VALUES
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Calzone de Jamón y Queso', 5500,  'Calzones', 'Cocina', 'Cocina', 'Masa rellena de jamón, queso y salsa de tomate', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Calzone Capresse',         6000,  'Calzones', 'Cocina', 'Cocina', 'Relleno de tomate, mozzarella y albahaca', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Calzone Pollo y Champiñones', 6500, 'Calzones', 'Cocina', 'Cocina', 'Pollo, champiñones salteados y salsa blanca', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Fainá Grande',             2500,  'Calzones', 'Cocina', 'Cocina', 'Fainá de garbanzos al horno de leña', true, true, NULL);

-- ─────────────────────────────────────
-- PASTAS
-- ─────────────────────────────────────
INSERT INTO menu_items (restaurant_id, name, price, subcategory, category, assigned_to, description, show_in_delivery, show_in_counter, image_url) VALUES
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Fideos con Tuco',          5500,  'Pastas', 'Cocina', 'Cocina', 'Fideos caseros con salsa de tomate y carne', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Fideos con Estofado',      6500,  'Pastas', 'Cocina', 'Cocina', 'Fideos caseros con estofado de carne', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Ñoquis con Bolognesa',     6000,  'Pastas', 'Cocina', 'Cocina', 'Ñoquis de papa con salsa bolognesa casera', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Ravioles de Ricota',       6200,  'Pastas', 'Cocina', 'Cocina', 'Ravioles caseros rellenos de ricota y espinaca', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Sorrentinos de Jamón y Queso', 6500, 'Pastas', 'Cocina', 'Cocina', 'Sorrentinos rellenos de jamón y muzzarella, con filetto', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Lasagna Don Pedro',        7000,  'Pastas', 'Cocina', 'Cocina', 'Capas de pasta, carne, bechamel y muzzarella gratinada', true, true, NULL);

-- ─────────────────────────────────────
-- MILANESAS
-- ─────────────────────────────────────
INSERT INTO menu_items (restaurant_id, name, price, subcategory, category, assigned_to, description, show_in_delivery, show_in_counter, image_url) VALUES
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Milanesa de Carne',        5500,  'Milanesas', 'Cocina', 'Cocina', 'Milanesa de carne con guarnición a elección', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Milanesa de Pollo',        5500,  'Milanesas', 'Cocina', 'Cocina', 'Milanesa de suprema de pollo', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Milanesa Napolitana',      6500,  'Milanesas', 'Cocina', 'Cocina', 'Milanesa con salsa, jamón y muzzarella gratinada', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Milanesa a Caballo',       6800,  'Milanesas', 'Cocina', 'Cocina', 'Milanesa con dos huevos fritos encima', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Suprema Maryland',         7200,  'Milanesas', 'Cocina', 'Cocina', 'Suprema con banana, crema y papas bastón', true, true, NULL);

-- ─────────────────────────────────────
-- SANDWICHES Y HAMBURGUESAS
-- ─────────────────────────────────────
INSERT INTO menu_items (restaurant_id, name, price, subcategory, category, assigned_to, description, show_in_delivery, show_in_counter, image_url) VALUES
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Hamburguesa Clásica',      4500,  'Hamburguesas', 'Cocina', 'Cocina', 'Medallón de carne 180g, lechuga, tomate y aderezos', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Hamburguesa Don Pedro',    6200,  'Hamburguesas', 'Cocina', 'Cocina', 'Doble carne, cheddar, panceta crocante, huevo y cebolla caramelizada', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Hamburguesa BBQ',          5800,  'Hamburguesas', 'Cocina', 'Cocina', 'Carne, cheddar, cebolla crispy y salsa BBQ', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Sandwich de Milanesa',     5000,  'Hamburguesas', 'Cocina', 'Cocina', 'Milanesa en pan ciabatta con lechuga, tomate y mayonesa', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Sandwich de Lomito',       6000,  'Hamburguesas', 'Cocina', 'Cocina', 'Lomito grillado, jamón, queso, huevo, lechuga y tomate', true, true, NULL);

-- ─────────────────────────────────────
-- GUARNICIONES
-- ─────────────────────────────────────
INSERT INTO menu_items (restaurant_id, name, price, subcategory, category, assigned_to, description, show_in_delivery, show_in_counter, image_url) VALUES
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Papas Fritas',             2800,  'Guarniciones', 'Cocina', 'Cocina', 'Papas bastón crocantes', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Papas con Cheddar y Panceta', 3800, 'Guarniciones', 'Cocina', 'Cocina', 'Papas fritas con cheddar fundido y panceta crocante', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Ensalada Mixta',           2200,  'Guarniciones', 'Cocina', 'Cocina', 'Lechuga, tomate, cebolla y zanahoria', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Ensalada César',           3500,  'Guarniciones', 'Cocina', 'Cocina', 'Lechuga, croutons, parmesano y aderezo césar', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Aros de Cebolla',          2800,  'Guarniciones', 'Cocina', 'Cocina', 'Aros de cebolla rebozados y fritos', true, true, NULL);

-- ─────────────────────────────────────
-- BEBIDAS (asignadas a Bar)
-- ─────────────────────────────────────
INSERT INTO menu_items (restaurant_id, name, price, subcategory, category, assigned_to, description, show_in_delivery, show_in_counter, image_url) VALUES
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Coca-Cola 500ml',          1800,  'Gaseosas', 'Bebidas', 'Mozos', 'Coca-Cola línea 500ml', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Coca-Cola 1.5L',           3200,  'Gaseosas', 'Bebidas', 'Mozos', 'Coca-Cola línea 1.5 litros', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Sprite 500ml',             1800,  'Gaseosas', 'Bebidas', 'Mozos', 'Sprite 500ml', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Fanta 500ml',              1800,  'Gaseosas', 'Bebidas', 'Mozos', 'Fanta naranja 500ml', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Agua Mineral 500ml',       1200,  'Gaseosas', 'Bebidas', 'Mozos', 'Agua mineral sin gas', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Agua Saborizada 500ml',    1500,  'Gaseosas', 'Bebidas', 'Mozos', 'Agua saborizada', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Cerveza Quilmes 1L',       3500,  'Cervezas', 'Bebidas', 'Mozos', 'Cerveza Quilmes litro retornable', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Cerveza Brahma 1L',        3200,  'Cervezas', 'Bebidas', 'Mozos', 'Cerveza Brahma litro retornable', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Cerveza Artesanal IPA',    4000,  'Cervezas', 'Bebidas', 'Mozos', 'Cerveza artesanal IPA pinta', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Cerveza Artesanal Honey',  4000,  'Cervezas', 'Bebidas', 'Mozos', 'Cerveza artesanal Honey pinta', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Vino Tinto (copa)',        2500,  'Vinos', 'Bebidas', 'Mozos', 'Copa de vino tinto Malbec', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Vino Tinto (botella)',     6500,  'Vinos', 'Bebidas', 'Mozos', 'Botella de Malbec selección', true, true, NULL);

-- ─────────────────────────────────────
-- POSTRES
-- ─────────────────────────────────────
INSERT INTO menu_items (restaurant_id, name, price, subcategory, category, assigned_to, description, show_in_delivery, show_in_counter, image_url) VALUES
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Flan Casero',              2800,  'Postres', 'Postres', 'Cocina', 'Flan casero con dulce de leche y crema', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Tiramisú',                 3500,  'Postres', 'Postres', 'Cocina', 'Tiramisú artesanal con café y mascarpone', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Brownie con Helado',       3800,  'Postres', 'Postres', 'Cocina', 'Brownie tibio de chocolate con helado de vainilla', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Panqueques con DDL',       3000,  'Postres', 'Postres', 'Cocina', 'Panqueques rellenos de dulce de leche', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Helado (3 bochas)',        3200,  'Postres', 'Postres', 'Cocina', 'Tres bochas de helado artesanal a elección', true, true, NULL);

-- ─────────────────────────────────────
-- COMBOS / PROMOS
-- ─────────────────────────────────────
INSERT INTO menu_items (restaurant_id, name, price, subcategory, category, assigned_to, description, show_in_delivery, show_in_counter, image_url) VALUES
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Promo Pizza + Fainá + Bebida 1.5L', 8500, 'Promos', 'Cocina', 'Cocina', 'Pizza muzzarella grande + fainá + gaseosa 1.5L', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Promo 2 Pizzas Grandes',   10500, 'Promos', 'Cocina', 'Cocina', 'Elegí 2 pizzas grandes a elección (clásicas)', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Promo Docena Empanadas + Bebida', 13500, 'Promos', 'Cocina', 'Cocina', 'Docena de empanadas surtidas + gaseosa 1.5L', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Promo Hamburguesa + Papas + Bebida', 7500, 'Promos', 'Cocina', 'Cocina', 'Hamburguesa clásica + papas fritas + gaseosa 500ml', true, true, NULL),
  ('f0f0f0f0-1111-2222-3333-444444444444', 'Promo Familiar Don Pedro', 18000, 'Promos', 'Cocina', 'Cocina', '2 pizzas especiales + fainá + 6 empanadas + gaseosa 1.5L', true, true, NULL);


-- ═══════════════════════════════════════════════════════════
-- VERIFICACIÓN
-- ═══════════════════════════════════════════════════════════
-- Ejecutar para verificar que todo se creó correctamente:

-- SELECT name, email, phone, address, pin_code FROM restaurants WHERE id = 'f0f0f0f0-1111-2222-3333-444444444444';
-- SELECT COUNT(*) as total_items FROM menu_items WHERE restaurant_id = 'f0f0f0f0-1111-2222-3333-444444444444';
-- SELECT subcategory, COUNT(*) as items FROM menu_items WHERE restaurant_id = 'f0f0f0f0-1111-2222-3333-444444444444' GROUP BY subcategory ORDER BY subcategory;
-- SELECT name FROM payment_methods WHERE restaurant_id = 'f0f0f0f0-1111-2222-3333-444444444444';
-- SELECT role, name FROM profiles WHERE restaurant_id = 'f0f0f0f0-1111-2222-3333-444444444444';
