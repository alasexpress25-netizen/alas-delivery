-- A) Reaviso: si una llamada / pedido de cuenta sigue sin atender a los 2 min, se repite al mozo y se manda a los otros mozos.
alter table public.notifications add column if not exists escalated_at timestamptz;

create index if not exists notifications_pending_calls_idx
  on public.notifications (created_at)
  where status = 'sent' and escalated_at is null and type in ('call_waiter', 'request_bill');

create or replace function public.escalate_unattended_calls()
returns void language plpgsql security definer set search_path to 'public', 'extensions' as $$
begin
  -- Solo despierta a la función si hay algo para reavisar (evita una llamada por minuto sin motivo)
  if exists (
    select 1 from public.notifications
     where status = 'sent' and escalated_at is null
       and type in ('call_waiter', 'request_bill')
       and created_at <= now() - interval '2 minutes'
       and created_at >  now() - interval '30 minutes'
  ) then
    perform net.http_post(
      url     := 'https://fpiocfqsroszjgesleat.supabase.co/functions/v1/onesignal-push',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body    := jsonb_build_object('action', 'escalate')
    );
  end if;
exception when others then
  null; -- un fallo del reaviso nunca debe afectar a la base
end $$;

revoke execute on function public.escalate_unattended_calls() from public, anon, authenticated;

select cron.schedule('escalate_calls', '* * * * *', 'select public.escalate_unattended_calls()');

-- B) Stock mínimo: al cruzar el mínimo (de arriba hacia abajo) se crea un aviso y se manda push a caja y dueño.
create or replace function public.notify_stock_low()
returns trigger language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_id uuid;
begin
  if new.is_active is not false
     and coalesce(new.min_stock, 0) > 0
     and coalesce(new.stock_quantity, 0) <= new.min_stock
     and coalesce(old.stock_quantity, 0) > coalesce(old.min_stock, 0) then
    insert into public.notifications (restaurant_id, table_number, type, status, group_name, message)
    values (
      new.restaurant_id, 'STOCK', 'stock_low', 'sent', 'Stock',
      'Stock mínimo: ' || coalesce(new.name, '?') || ' (' || trim_scale(coalesce(new.stock_quantity, 0))::text || ')'
    ) returning id into v_id;

    perform net.http_post(
      url     := 'https://fpiocfqsroszjgesleat.supabase.co/functions/v1/onesignal-push',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body    := jsonb_build_object('action', 'event', 'kind', 'stock_low', 'id', v_id)
    );
  end if;
  return new;
exception when others then
  return new; -- un fallo del aviso nunca debe impedir que se actualice el stock
end $$;

revoke execute on function public.notify_stock_low() from public, anon, authenticated;

drop trigger if exists trg_notify_stock_low on public.inventory_products;
create trigger trg_notify_stock_low
  after update of stock_quantity on public.inventory_products
  for each row execute function public.notify_stock_low();
