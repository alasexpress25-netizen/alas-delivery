-- =====================================================================
-- Asegura permisos RLS y Realtime para el rol Conductor ('driver')
-- sobre delivery_orders, delivery_customers y delivery_drivers.
-- Idempotente: se puede ejecutar varias veces sin afectar otras políticas.
-- =====================================================================

-- 1) Permisos básicos para sesiones autenticadas (el dueño y staff)
grant select, update on public.delivery_orders to authenticated;
grant select on public.delivery_customers to authenticated;
grant select on public.delivery_drivers to authenticated;

-- 2) Políticas aditivas para el rol 'driver' (se suman por OR a las existentes)
drop policy if exists driver_select_delivery_orders on public.delivery_orders;
create policy driver_select_delivery_orders on public.delivery_orders
  for select to authenticated
  using (public.staff_has(restaurant_id, array['driver', 'delivery']));

drop policy if exists driver_update_delivery_orders on public.delivery_orders;
create policy driver_update_delivery_orders on public.delivery_orders
  for update to authenticated
  using (public.staff_has(restaurant_id, array['driver', 'delivery']))
  with check (public.staff_has(restaurant_id, array['driver', 'delivery']));

drop policy if exists driver_select_delivery_customers on public.delivery_customers;
create policy driver_select_delivery_customers on public.delivery_customers
  for select to authenticated
  using (public.staff_has(restaurant_id, array['driver', 'delivery']));

drop policy if exists staff_select on public.delivery_drivers;
create policy staff_select on public.delivery_drivers
  for select to authenticated
  using (public.staff_has(restaurant_id, array['delivery', 'driver']));

-- 3) Asegurar que delivery_orders y delivery_drivers emitan eventos Realtime
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'delivery_orders'
  ) then
    alter publication supabase_realtime add table public.delivery_orders;
  end if;

  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'delivery_drivers'
  ) then
    alter publication supabase_realtime add table public.delivery_drivers;
  end if;
exception when others then
  null;
end $$;
