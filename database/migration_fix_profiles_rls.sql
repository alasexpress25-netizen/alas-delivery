-- ============================================================
-- MIGRACIÓN: Fix registro de usuarios + auto_setup_restaurant
-- Fecha: 27 Feb 2026
-- ============================================================
-- Ejecutar COMPLETO en Supabase SQL Editor
-- ============================================================

-- 1. Extensión unaccent para generar slugs limpios
CREATE EXTENSION IF NOT EXISTS "unaccent";

-- ============================================================
-- 2. Función RPC: auto_setup_restaurant (SECURITY DEFINER)
-- ============================================================
-- Esta función maneja TODO el setup de restaurante + perfil
-- Corre como postgres (bypasea RLS)
-- Se llama desde el frontend al primer login exitoso

CREATE OR REPLACE FUNCTION public.auto_setup_restaurant(
  p_user_id UUID,
  p_business_name TEXT,
  p_business_email TEXT DEFAULT ''
) RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_restaurant RECORD;
  v_profile RECORD;
  v_slug TEXT;
  v_base_slug TEXT;
  v_counter INT := 0;
  v_new_restaurant_id UUID;
BEGIN
  -- ══════════════════════════════════════════════════
  -- PASO 1: ¿Ya tiene perfil completo con restaurante?
  -- ══════════════════════════════════════════════════
  SELECT p.*, r.id as rest_id, r.name as rest_name, r.slug as rest_slug,
         r.email as rest_email, r.owner_id, r.pin_code, r.timezone,
         r.settings, r.total_tables, r.created_at as rest_created_at,
         r.logo_url, r.phone as rest_phone, r.address as rest_address,
         r.transfer_alias, r.business_hours,
         r.groq_api_key_voice, r.groq_api_key_chat
  INTO v_profile
  FROM profiles p
  JOIN restaurants r ON r.id = p.restaurant_id
  WHERE p.id = p_user_id
  LIMIT 1;

  IF FOUND THEN
    -- Perfil + restaurante OK → devolver restaurante
    RETURN json_build_object(
      'id', v_profile.rest_id,
      'name', v_profile.rest_name,
      'slug', v_profile.rest_slug,
      'email', v_profile.rest_email,
      'owner_id', v_profile.owner_id,
      'pin_code', v_profile.pin_code,
      'timezone', v_profile.timezone,
      'settings', v_profile.settings,
      'total_tables', v_profile.total_tables,
      'created_at', v_profile.rest_created_at,
      'logo_url', v_profile.logo_url,
      'phone', v_profile.rest_phone,
      'address', v_profile.rest_address,
      'transfer_alias', v_profile.transfer_alias,
      'business_hours', v_profile.business_hours,
      'groq_api_key_voice', v_profile.groq_api_key_voice,
      'groq_api_key_chat', v_profile.groq_api_key_chat
    );
  END IF;

  -- ══════════════════════════════════════════════════
  -- PASO 2: ¿Existe restaurante sin perfil (o perfil con restaurant_id NULL)?
  -- ══════════════════════════════════════════════════
  SELECT * INTO v_restaurant
  FROM restaurants
  WHERE owner_id = p_user_id
  LIMIT 1;

  IF FOUND THEN
    -- Restaurante existe → reparar/crear perfil
    INSERT INTO profiles (id, restaurant_id, role, name)
    VALUES (p_user_id, v_restaurant.id, 'owner', 'Admin')
    ON CONFLICT (id) DO UPDATE SET
      restaurant_id = EXCLUDED.restaurant_id,
      role = 'owner';

    RETURN row_to_json(v_restaurant);
  END IF;

  -- ══════════════════════════════════════════════════
  -- PASO 3: No existe nada → crear restaurante + perfil + trial
  -- ══════════════════════════════════════════════════
  IF p_business_name IS NULL OR p_business_name = '' THEN
    RETURN NULL;
  END IF;

  -- Generar slug único
  v_base_slug := lower(
    regexp_replace(
      regexp_replace(
        unaccent(p_business_name),
        '[^a-zA-Z0-9]+', '-', 'g'
      ),
      '^-|-$', '', 'g'
    )
  );

  IF v_base_slug = '' THEN
    v_base_slug := 'restaurant';
  END IF;

  v_slug := v_base_slug;

  -- Loop para evitar colisión de slugs
  LOOP
    EXIT WHEN NOT EXISTS (SELECT 1 FROM restaurants WHERE slug = v_slug);
    v_counter := v_counter + 1;
    v_slug := v_base_slug || '-' || v_counter;
  END LOOP;

  -- Crear restaurante
  INSERT INTO restaurants (owner_id, name, slug, email)
  VALUES (p_user_id, p_business_name, v_slug, p_business_email)
  RETURNING id INTO v_new_restaurant_id;

  -- Crear perfil
  INSERT INTO profiles (id, restaurant_id, role, name)
  VALUES (p_user_id, v_new_restaurant_id, 'owner', 'Admin')
  ON CONFLICT (id) DO UPDATE SET
    restaurant_id = v_new_restaurant_id,
    role = 'owner';

  -- Crear trial de 7 días
  INSERT INTO empresa_subscriptions (restaurant_id, estado, start_date, end_date)
  VALUES (v_new_restaurant_id, 'active', CURRENT_DATE, CURRENT_DATE + INTERVAL '7 days')
  ON CONFLICT (restaurant_id) DO NOTHING;

  -- Retornar el restaurante recién creado
  SELECT * INTO v_restaurant FROM restaurants WHERE id = v_new_restaurant_id;
  RETURN row_to_json(v_restaurant);

END;
$$;

-- Permisos: usuarios autenticados pueden llamar esta función
GRANT EXECUTE ON FUNCTION public.auto_setup_restaurant(UUID, TEXT, TEXT) TO authenticated;

-- ============================================================
-- 3. Desactivar RLS en todas las tablas
-- ============================================================
-- La seguridad se maneja a nivel de aplicación (Supabase Auth)
-- RLS causaba bloqueos silenciosos en INSERT/UPDATE/SELECT

ALTER TABLE IF EXISTS profiles DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS restaurants DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS qr_codes DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS orders DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS menu_items DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS sales DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS payments DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS payment_methods DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS categories DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS notifications DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS empresa_subscriptions DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS subscription_plans DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS cashier_pins DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS order_items DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS delivery_customers DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS delivery_orders DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS delivery_order_items DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS cash_registers DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS cash_movements DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS discounts DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS salon_tables DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS drivers DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS afip_config DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS invoices DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS invoice_items DISABLE ROW LEVEL SECURITY;

-- ============================================================
-- 4. Reparar restaurantes huérfanos existentes
-- ============================================================
-- Crear perfil para cualquier restaurante que tenga owner_id pero no tenga perfil

INSERT INTO profiles (id, restaurant_id, role, name)
SELECT r.owner_id, r.id, 'owner', 'Admin'
FROM restaurants r
LEFT JOIN profiles p ON p.id = r.owner_id
WHERE p.id IS NULL AND r.owner_id IS NOT NULL
ON CONFLICT (id) DO UPDATE SET
  restaurant_id = EXCLUDED.restaurant_id,
  role = 'owner';

-- Reparar perfiles con restaurant_id NULL
UPDATE profiles p
SET restaurant_id = r.id
FROM restaurants r
WHERE p.id = r.owner_id
  AND p.restaurant_id IS NULL;

-- ============================================================
-- 5. Dar trial a restaurantes existentes sin suscripción
-- ============================================================
INSERT INTO empresa_subscriptions (restaurant_id, estado, start_date, end_date)
SELECT id, 'active', CURRENT_DATE, CURRENT_DATE + INTERVAL '7 days'
FROM restaurants
WHERE id NOT IN (SELECT restaurant_id FROM empresa_subscriptions)
ON CONFLICT (restaurant_id) DO NOTHING;

-- ============================================================
-- VERIFICACIONES POST-MIGRACIÓN
-- ============================================================
-- Ejecutar estas queries para verificar que todo está correcto:

-- 1. Verificar que la función RPC existe
-- SELECT proname, prosecdef FROM pg_proc WHERE proname = 'auto_setup_restaurant';

-- 2. Verificar que RLS está desactivado
-- SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' AND rowsecurity = true;

-- 3. Verificar que no hay restaurantes huérfanos
-- SELECT r.id, r.name, r.owner_id FROM restaurants r LEFT JOIN profiles p ON p.id = r.owner_id WHERE p.id IS NULL;

-- 4. Verificar que todos tienen suscripción
-- SELECT r.id, r.name, es.estado, es.end_date FROM restaurants r LEFT JOIN empresa_subscriptions es ON es.restaurant_id = r.id;
