-- Contadores de pendientes (caja) y aviso push al cliente cuando su pedido está listo.
-- Es aditivo: no cambia ni borra datos. Se puede ejecutar más de una vez.

-- 1) Nuevos tipos de aviso: movimiento de stock y stock mínimo (los muestra la solapa Inventario de la caja)
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type = any (array[
  'order','call','payment','alert','new_order','notif_order_ready','call_waiter','request_bill',
  'order_delivered','promotional','helper_took','payment_request','stock_movement','stock_low'
]));

-- 2) Cada movimiento de stock (entrada o retiro) genera un aviso para el cajero.
--    No avisa si el movimiento lo hizo la propia caja (ya lo sabe).
create or replace function public.notify_stock_movement()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if coalesce(new.created_by_role, '') <> 'cashier' then
    insert into public.notifications (restaurant_id, table_number, type, status, group_name, message)
    values (
      new.restaurant_id, 'STOCK', 'stock_movement', 'sent', 'Stock',
      'Stock: ' || coalesce(new.entry_type, 'movimiento') || coalesce(' · ' || nullif(new.created_by_name, ''), '')
    );
  end if;
  return new;
exception when others then
  return new; -- un fallo del aviso nunca debe impedir que se guarde el movimiento
end $$;

drop trigger if exists trg_notify_stock_movement on public.stock_entries;
create trigger trg_notify_stock_movement
  after insert on public.stock_entries
  for each row execute function public.notify_stock_movement();

-- 3) Push al cliente de la mesa cuando su pedido pasa a "listo".
--    Usa la misma función onesignal-push (acción 'event', tipo 'client_ready').
create or replace function public.notify_push_client_ready()
returns trigger language plpgsql security definer set search_path to 'public', 'extensions' as $$
begin
  if new.client_token is not null
     and new.kitchen_status = 'ready'
     and old.kitchen_status is distinct from 'ready'
     and new.status not in ('paid', 'cancelled') then
    perform net.http_post(
      url     := 'https://fpiocfqsroszjgesleat.supabase.co/functions/v1/onesignal-push',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body    := jsonb_build_object('action', 'event', 'kind', 'client_ready', 'id', new.id)
    );
  end if;
  return new;
exception when others then
  return new; -- un fallo del push nunca debe impedir que se actualice el pedido
end $$;

drop trigger if exists trg_push_client_ready on public.orders;
create trigger trg_push_client_ready
  after update of kitchen_status on public.orders
  for each row execute function public.notify_push_client_ready();

revoke execute on function public.notify_stock_movement() from public, anon, authenticated;
revoke execute on function public.notify_push_client_ready() from public, anon, authenticated;
