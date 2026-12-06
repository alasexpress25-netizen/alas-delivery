-- =====================================================================
-- Cancelación de pedidos + estado del cobro en Caja
-- Ejecutar una sola vez (es idempotente: se puede volver a correr).
-- =====================================================================

-- 1) Estado del cobro. Todos los cobros existentes quedan como 'paid' (cobrado).
alter table public.payments
  add column if not exists status text not null default 'paid',
  add column if not exists status_reason text,
  add column if not exists status_changed_at timestamptz,
  add column if not exists status_changed_by_name text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'payments_status_check') then
    alter table public.payments
      add constraint payments_status_check
      check (status in ('paid', 'cancelled', 'not_delivered', 'rejected'));
  end if;
end $$;

-- 2) Un pedido cancelado no puede "resucitar" por una pantalla desactualizada
--    (ej: cocina marcando "listo" sobre una tarjeta vieja).
create or replace function public.guard_cancelled_delivery()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.status = 'cancelled' and new.status is distinct from 'cancelled' then
    new.status := 'cancelled';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_cancelled on public.delivery_orders;
create trigger trg_guard_cancelled
  before update of status on public.delivery_orders
  for each row execute function public.guard_cancelled_delivery();

-- 3) Cuando un pedido pasa a 'cancelled' (lo cancele quien lo cancele: cliente, admin,
--    delivery, caja o bot) se corta la cocina y se anula el cobro pendiente.
create or replace function public.delivery_cancel_cascade()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Cocina: la tarjeta deja de ser "por preparar" y se corta el contador
  update public.orders
     set status = 'cancelled', kitchen_status = 'cancelled',
         preparing_started_at = null, estimated_ready_at = null
   where delivery_id = new.id and status is distinct from 'cancelled';

  -- Caja: el cobro que seguía como "cobrado" pasa a "cancelado" (la Caja puede revertirlo)
  update public.payments
     set status = 'cancelled',
         status_reason = coalesce(status_reason, 'Pedido cancelado'),
         status_changed_at = now(),
         status_changed_by_name = coalesce(status_changed_by_name, 'Sistema')
   where status = 'paid'
     and order_id in (select id from public.orders where delivery_id = new.id);

  update public.delivery_orders
     set preparing_started_at = null, estimated_ready_at = null
   where id = new.id and (preparing_started_at is not null or estimated_ready_at is not null);
  return new;
end $$;

drop trigger if exists trg_cancel_cascade on public.delivery_orders;
create trigger trg_cancel_cascade
  after update of status on public.delivery_orders
  for each row
  when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
  execute function public.delivery_cancel_cascade();

-- 4) El cliente cancela desde la página de rastreo (la llama la función "tienda").
--    Solo se puede mientras el pedido no salió de cocina.
create or replace function public.customer_cancel_order(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  select status into v_status from public.delivery_orders where id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_status = 'cancelled' then return jsonb_build_object('ok', true, 'already', true, 'status', v_status); end if;
  if v_status not in ('pending', 'confirmed', 'preparing') then
    return jsonb_build_object('ok', false, 'code', 'not_cancellable', 'status', v_status);
  end if;

  -- Primero el cobro con el motivo correcto; después el pedido (el trigger corta la cocina)
  update public.payments
     set status = 'cancelled', status_reason = 'Cancelado por el cliente',
         status_changed_at = now(), status_changed_by_name = 'Cliente'
   where status = 'paid'
     and order_id in (select id from public.orders where delivery_id = p_order_id);

  update public.delivery_orders set status = 'cancelled' where id = p_order_id;
  return jsonb_build_object('ok', true, 'status', 'cancelled');
end $$;

revoke all on function public.customer_cancel_order(uuid) from public, anon, authenticated;
grant execute on function public.customer_cancel_order(uuid) to service_role;

-- 5) El cajero (o el admin) cambia el estado de un cobro desde la Caja.
--    paid = cobrado | cancelled = cancelado | not_delivered = no entregado | rejected = rechazado
--    Si el cobro es de un delivery/retiro y pasa a no-cobrado, el pedido también queda cancelado.
create or replace function public.cashier_set_payment_status(p_payment_id uuid, p_status text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.payments%rowtype;
  v_by text;
  v_delivery uuid;
begin
  if p_status not in ('paid', 'cancelled', 'not_delivered', 'rejected') then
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

  if p_status <> 'paid' and v.order_id is not null then
    select delivery_id into v_delivery from public.orders where id = v.order_id;
    if v_delivery is not null then
      update public.delivery_orders set status = 'cancelled' where id = v_delivery and status <> 'cancelled';
    end if;
  end if;
  return jsonb_build_object('ok', true, 'status', p_status);
end $$;

revoke all on function public.cashier_set_payment_status(uuid, text, text) from public, anon;
grant execute on function public.cashier_set_payment_status(uuid, text, text) to authenticated;
