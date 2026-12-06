-- Estados extra de cobro en Caja: 'not_paid' (No pagó) y 'courtesy' (Cortesía / familiar).
-- Estos dos NO cancelan el pedido (se consumió); solo lo sacan del total cobrado.
-- Correr DESPUÉS de cancelacion_y_estado_de_cobro.sql. Es idempotente.

alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments add constraint payments_status_check
  check (status in ('paid', 'cancelled', 'not_delivered', 'rejected', 'not_paid', 'courtesy'));

create or replace function public.cashier_set_payment_status(p_payment_id uuid, p_status text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.payments%rowtype;
  v_by text;
  v_delivery uuid;
begin
  if p_status not in ('paid', 'cancelled', 'not_delivered', 'rejected', 'not_paid', 'courtesy') then
    raise exception 'invalid_status';
  end if;
  select * into v from public.payments where id = p_payment_id for update;
  if not found then raise exception 'not_found'; end if;
  if not (public.is_restaurant_manager(v.restaurant_id) or public.staff_has(v.restaurant_id, array['cashier'])) then
    raise exception 'forbidden';
  end if;

  v_by := coalesce(
    nullif(auth.jwt() -> 'app_metadata' ->> 'name', ''),
    nullif(auth.jwt() -> 'user_metadata' ->> 'name', ''),
    nullif(auth.jwt() ->> 'email', ''),
    'Caja');

  update public.payments
     set status = p_status,
         status_reason = case when p_status = 'paid' then null else nullif(trim(coalesce(p_reason, '')), '') end,
         status_changed_at = now(),
         status_changed_by_name = v_by
   where id = p_payment_id;

  if p_status in ('cancelled', 'not_delivered', 'rejected') and v.order_id is not null then
    select delivery_id into v_delivery from public.orders where id = v.order_id;
    if v_delivery is not null then
      update public.delivery_orders set status = 'cancelled' where id = v_delivery and status <> 'cancelled';
    end if;
  end if;
  return jsonb_build_object('ok', true, 'status', p_status);
end $$;

revoke all on function public.cashier_set_payment_status(uuid, text, text) from public, anon;
grant execute on function public.cashier_set_payment_status(uuid, text, text) to authenticated;
