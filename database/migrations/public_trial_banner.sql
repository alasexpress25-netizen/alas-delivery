-- ============================================================
-- RPC pública: get_public_trial_banner
-- Devuelve { active, days } desde app_config (id = 1) para el
-- banner del login sin exponer el resto de la tabla a anon.
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_public_trial_banner()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT jsonb_build_object(
        'active',
        (
          COALESCE(c.trial_enabled, FALSE)
          AND COALESCE(c.trial_days, 0) > 0
          AND (
            c.trial_signup_deadline IS NULL
            OR (now() AT TIME ZONE 'America/Sao_Paulo')::date <= c.trial_signup_deadline
          )
        ),
        'days', COALESCE(c.trial_days, 0)
      )
      FROM public.app_config c
      WHERE c.id = 1
      LIMIT 1
    ),
    jsonb_build_object('active', FALSE, 'days', 0)
  );
$$;

REVOKE ALL ON FUNCTION public.get_public_trial_banner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_trial_banner() TO anon, authenticated;
