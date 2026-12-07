-- =====================================================================
-- Filtro por fecha / rango para el historial de cierres y cambios de turno
-- Idempotente: se puede volver a correr.
-- =====================================================================

drop function if exists public.cash_shift_history(uuid, int);
drop function if exists public.cash_shift_history(uuid, int, timestamptz, timestamptz);

create or replace function public.cash_shift_history(
  p_restaurant_id uuid,
  p_limit int default 100,
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_lim int := least(greatest(coalesce(p_limit, 100), 1), 500);
  v_rows jsonb;
begin
  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'opened_at', s.opened_at,
    'opened_by_name', s.opened_by_name,
    'opening_amount', s.opening_amount,
    'closed_at', s.closed_at,
    'closed_by_name', s.closed_by_name,
    'expected_cash', s.expected_cash,
    'counted_cash', s.counted_cash,
    'difference', s.difference,
    'close_notes', s.close_notes,
    'handover_agreed', h.agreed,
    'handover_incoming', h.incoming_name,
    'handover_comment', h.comment
  ) order by s.closed_at desc nulls first), '[]'::jsonb)
    into v_rows
    from (
      select *
        from public.cash_shifts
       where restaurant_id = p_restaurant_id
         and closed_at is not null
         and (p_from is null or closed_at >= p_from)
         and (p_to is null or closed_at <= p_to)
       order by closed_at desc
       limit v_lim
    ) s
    left join public.cash_handovers h on h.from_shift_id = s.id;

  return jsonb_build_object('ok', true, 'shifts', v_rows);
end $$;

revoke all on function public.cash_shift_history(uuid, int, timestamptz, timestamptz) from public, anon;
grant execute on function public.cash_shift_history(uuid, int, timestamptz, timestamptz) to authenticated;
