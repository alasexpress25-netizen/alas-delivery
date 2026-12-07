-- =====================================================================
-- Ajuste: permitir al cliente de mesa (QR) cancelar pedidos SOLO DE BEBIDAS / BAR
-- hasta que el mozo los entregue (status = 'delivered').
-- Los pedidos con al menos un plato de cocina siguen pudiendo cancelarse
-- solo mientras la cocina no haya empezado a prepararlos.
-- Idempotente: se puede volver a correr.
-- =====================================================================

create or replace function public.mesa_customer_cancel_order(
  p_order_id uuid,
  p_client_token text,
  p_restaurant_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.orders%rowtype;
  v_needs_kitchen boolean;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or o.restaurant_id <> p_restaurant_id or o.source <> 'qr'
     or o.client_token is null or o.client_token <> p_client_token then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if o.status = 'cancelled' then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  if o.status = 'delivered' or o.kitchen_status = 'delivered' then
    return jsonb_build_object('ok', false, 'code', 'already_delivered');
  end if;

  if o.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'in_kitchen');
  end if;

  -- Misma regla que mesa y WaiterPanel: va a cocina si algún ítem tiene estación cocina/kitchen.
  v_needs_kitchen := exists (
    select 1
    from jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) as it
    where lower(coalesce(nullif(it->>'assigned_to', ''), nullif(it->>'category', ''), 'cocina')) in ('cocina', 'kitchen')
  );

  if v_needs_kitchen and o.kitchen_status in ('cooking', 'ready', 'delivered') then
    return jsonb_build_object('ok', false, 'code', 'in_kitchen');
  end if;

  update public.orders
     set status = 'cancelled',
         kitchen_status = 'cancelled',
         preparing_started_at = null,
         estimated_ready_at = null
   where id = p_order_id;

  -- Si la mesa ya no tiene otros pedidos listos sin entregar, marcar como leídos los avisos notif_order_ready
  if not exists (
    select 1 from public.orders
     where restaurant_id = o.restaurant_id
       and table_number = o.table_number
       and status = 'pending'
       and kitchen_status = 'ready'
  ) then
    update public.notifications
       set status = 'read'
     where restaurant_id = o.restaurant_id
       and table_number = o.table_number
       and type = 'notif_order_ready'
       and status = 'sent';
  end if;

  -- Si la mesa ya no tiene otros pedidos pendientes de entrar a cocina, marcar como leídos new_order / order
  if not exists (
    select 1 from public.orders
     where restaurant_id = o.restaurant_id
       and table_number = o.table_number
       and status = 'pending'
       and kitchen_status = 'pending'
  ) then
    update public.notifications
       set status = 'read'
     where restaurant_id = o.restaurant_id
       and table_number = o.table_number
       and type in ('new_order', 'order')
       and status = 'sent';
  end if;

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.mesa_customer_cancel_order(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.mesa_customer_cancel_order(uuid, text, uuid) to service_role;
