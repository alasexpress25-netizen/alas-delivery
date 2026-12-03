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

-- Crear trigger solo si no existe
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'trg_set_free_trial'
  ) THEN
    CREATE TRIGGER trg_set_free_trial
    BEFORE INSERT ON restaurants
    FOR EACH ROW
    EXECUTE FUNCTION set_free_trial();
  END IF;
END
$$;

-- 3. Trigger para proteger campos de suscripción (solo backend/service_role puede modificar)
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

-- Crear trigger solo si no existe
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'trg_protect_subscription_fields'
  ) THEN
    CREATE TRIGGER trg_protect_subscription_fields
    BEFORE UPDATE ON restaurants
    FOR EACH ROW
    EXECUTE FUNCTION protect_subscription_fields();
  END IF;
END
$$;

-- 4. Función helper para auto-setear currency e idioma según país
CREATE OR REPLACE FUNCTION auto_set_country_fields()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.country = 'AR' THEN
    NEW.currency := 'ARS';
    NEW.idioma := 'es';
  ELSIF NEW.country = 'BR' THEN
    NEW.currency := 'BRL';
    NEW.idioma := 'pt';
  END IF;
  
  -- Marcar como configurado si country no es null
  IF NEW.country IS NOT NULL THEN
    NEW.country_configured := TRUE;
  END IF;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'trg_auto_set_country_fields'
  ) THEN
    CREATE TRIGGER trg_auto_set_country_fields
    BEFORE INSERT OR UPDATE OF country ON restaurants
    FOR EACH ROW
    EXECUTE FUNCTION auto_set_country_fields();
  END IF;
END
$$;
