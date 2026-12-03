-- ============================================================
-- RPC: activate_subscription
-- Activa/actualiza la suscripción de un restaurante.
-- Ejecuta como SECURITY DEFINER (bypasea RLS).
-- ============================================================

CREATE OR REPLACE FUNCTION public.activate_subscription(
    p_restaurant_id UUID,
    p_preapproval_id TEXT DEFAULT NULL,
    p_external_reference TEXT DEFAULT NULL,
    p_end_date TIMESTAMPTZ DEFAULT (CURRENT_DATE + INTERVAL '1 month')
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO empresa_subscriptions (
        restaurant_id,
        estado,
        preapproval_id,
        external_reference,
        start_date,
        end_date,
        plataforma_pago
    ) VALUES (
        p_restaurant_id,
        'active',
        p_preapproval_id,
        p_external_reference,
        NOW(),
        p_end_date,
        'MercadoPago_AR'
    )
    ON CONFLICT (restaurant_id) DO UPDATE SET
        estado = 'active',
        preapproval_id = COALESCE(EXCLUDED.preapproval_id, empresa_subscriptions.preapproval_id),
        external_reference = COALESCE(EXCLUDED.external_reference, empresa_subscriptions.external_reference),
        start_date = NOW(),
        end_date = EXCLUDED.end_date,
        plataforma_pago = 'MercadoPago_AR';
END;
$$;

-- Permitir que usuarios autenticados llamen esta función
GRANT EXECUTE ON FUNCTION public.activate_subscription(UUID, TEXT, TEXT, TIMESTAMPTZ) TO authenticated;
