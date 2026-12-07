-- =====================================================================
-- Fase 3.4: Rendición de repartidores
--   - Lista de repartidores por local (delivery_drivers)
--   - Seguimiento de repartidor y fecha de entrega en delivery_orders
--   - Enlace opcional delivery_order_id en payments (para evitar doble conteo)
--   - Tabla cash_driver_settlements y RPCs:
--       * cash_unsettled_deliveries
--       * cash_driver_settlement
--   - Actualiza private.cash_shift_totals, cash_shift_summary y cash_shift_detail
-- Idempotente: se puede volver a ejecutar.
-- =====================================================================

-- 1) Repartidores del local
create table if not exists public.delivery_drivers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists delivery_drivers_rest_idx
  on public.delivery_drivers (restaurant_id, is_active, created_at);

alter table public.delivery_drivers enable row level security;

drop policy if exists owner_all on public.delivery_drivers;
create policy owner_all on public.delivery_drivers for all to authenticated
  using (public.is_restaurant_manager(restaurant_id))
  with check (public.is_restaurant_manager(restaurant_id));

drop policy if exists cashier_manage on public.delivery_drivers;
create policy cashier_manage on public.delivery_drivers for all to authenticated
  using (public.staff_has(restaurant_id, array['cashier']))
  with check (public.staff_has(restaurant_id, array['cashier']));

drop policy if exists staff_select on public.delivery_drivers;
create policy staff_select on public.delivery_drivers for select to authenticated
  using (public.staff_has(restaurant_id, array['delivery', 'driver']));

revoke all on public.delivery_drivers from anon;
grant select, insert, update on public.delivery_drivers to authenticated;

-- 2) Rendiciones de repartidores ligadas al turno de caja
create table if not exists public.cash_driver_settlements (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  shift_id uuid not null references public.cash_shifts(id) on delete restrict,
  driver_name text not null check (char_length(btrim(driver_name)) between 1 and 60),
  order_ids uuid[] not null default '{}',
  orders_count int not null default 0 check (orders_count >= 0),
  expected_amount numeric(12,2) not null check (expected_amount >= 0),
  handed_amount numeric(12,2) not null check (handed_amount >= 0),
  difference numeric(12,2) not null,
  in_shift_payments_amount numeric(12,2) not null default 0 check (in_shift_payments_amount >= 0),
  notes text check (notes is null or char_length(notes) <= 300),
  created_by_name text,
  created_at timestamptz not null default now()
);

create index if not exists cash_driver_settlements_shift_idx
  on public.cash_driver_settlements (shift_id, created_at desc);

create index if not exists cash_driver_settlements_rest_idx
  on public.cash_driver_settlements (restaurant_id, created_at desc);

alter table public.cash_driver_settlements enable row level security;

drop policy if exists staff_select on public.cash_driver_settlements;
create policy staff_select on public.cash_driver_settlements for select to authenticated
  using (public.is_restaurant_manager(restaurant_id) or public.staff_has(restaurant_id, array['cashier']));

revoke all on public.cash_driver_settlements from anon;
grant select on public.cash_driver_settlements to authenticated;

-- 3) Columnas en delivery_orders y payments
alter table public.delivery_orders
  add column if not exists driver_name text null,
  add column if not exists delivered_at timestamptz null,
  add column if not exists driver_settlement_id uuid null references public.cash_driver_settlements(id) on delete set null;

create index if not exists delivery_orders_unsettled_idx
  on public.delivery_orders (restaurant_id, status, created_at desc)
  where driver_settlement_id is null;

alter table public.payments
  add column if not exists delivery_order_id uuid null references public.delivery_orders(id) on delete set null;

create index if not exists payments_delivery_order_idx
  on public.payments (delivery_order_id)
  where delivery_order_id is not null;

-- Sellar delivered_at automáticamente al marcar entregado
create or replace function public.delivery_stamp_delivered_at()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 'delivered' and new.delivered_at is null then
    new.delivered_at := now();
  end if;
  return new;
end $$;

drop trigger if exists trg_delivery_stamp_delivered_at on public.delivery_orders;
create trigger trg_delivery_stamp_delivered_at
  before insert or update of status on public.delivery_orders
  for each row execute function public.delivery_stamp_delivered_at();

-- 4) Actualizar cálculo de totales del turno (incluye rendiciones sin duplicar cobros de delivery)
create or replace function private.cash_shift_totals(p_shift uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'private' as $$
declare
  s public.cash_shifts%rowtype;
  v_end timestamptz;
  v_salon numeric := 0; v_delivery numeric := 0; v_counter numeric := 0; v_other numeric := 0;
  v_dep numeric := 0; v_wd numeric := 0; v_exp numeric := 0;
  v_drv_exp numeric := 0; v_drv_hand numeric := 0; v_drv_diff numeric := 0; v_drv_net numeric := 0;
begin
  select * into s from public.cash_shifts where id = p_shift;
  if not found then return null; end if;
  v_end := coalesce(s.closed_at, now());

  select
    coalesce(sum(case when pm.is_cash and ch = 'salon'    then amt end), 0),
    coalesce(sum(case when pm.is_cash and ch = 'delivery' then amt end), 0),
    coalesce(sum(case when pm.is_cash and ch = 'counter'  then amt end), 0),
    coalesce(sum(case when not coalesce(pm.is_cash, false) then amt end), 0)
  into v_salon, v_delivery, v_counter, v_other
  from (
    select p.method_id,
           coalesce(p.final_amount, 0) amt,
           case upper(coalesce(p.table_number, ''))
             when 'MOSTRADOR' then 'counter'
             when 'DELIVERY' then 'delivery'
             when 'RETIRO' then 'delivery'
             else 'salon' end ch
      from public.payments p
     where p.restaurant_id = s.restaurant_id
       and p.created_at >= s.opened_at and p.created_at <= v_end
       and coalesce(p.status, 'paid') = 'paid'
  ) x left join public.payment_methods pm on pm.id = x.method_id;

  select coalesce(sum(case when kind = 'deposit' then amount end), 0),
         coalesce(sum(case when kind = 'withdrawal' then amount end), 0)
    into v_dep, v_wd
    from public.cash_movements where shift_id = p_shift;

  select coalesce(sum(amount), 0)
    into v_exp
    from public.cash_expenses
   where shift_id = p_shift and paid_from_cash_shift = true;

  select coalesce(sum(expected_amount), 0),
         coalesce(sum(handed_amount), 0),
         coalesce(sum(difference), 0),
         coalesce(sum(handed_amount - in_shift_payments_amount), 0)
    into v_drv_exp, v_drv_hand, v_drv_diff, v_drv_net
    from public.cash_driver_settlements
   where shift_id = p_shift;

  return jsonb_build_object(
    'opening', s.opening_amount,
    'cash_salon', v_salon, 'cash_delivery', v_delivery, 'cash_counter', v_counter,
    'cash_sales', v_salon + v_delivery + v_counter,
    'other_methods', v_other,
    'deposits', v_dep, 'withdrawals', v_wd,
    'cash_expenses', v_exp,
    'driver_expected', v_drv_exp,
    'driver_handed', v_drv_hand,
    'driver_diff', v_drv_diff,
    'driver_settlement_net', v_drv_net,
    'expected', round(s.opening_amount + v_salon + v_delivery + v_counter + v_dep + v_drv_net - v_wd - v_exp, 2)
  );
end $$;

-- 5) Listar pedidos de delivery entregados en efectivo pendientes de rendición
create or replace function public.cash_unsettled_deliveries(p_restaurant_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_rows jsonb;
begin
  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id,
    'created_at', o.created_at,
    'delivered_at', coalesce(o.delivered_at, o.created_at),
    'driver_name', nullif(btrim(coalesce(o.driver_name, '')), ''),
    'customer_name', coalesce(nullif(btrim(o._customer_name), ''), nullif(btrim(c.name), ''), 'Cliente'),
    'address', coalesce(nullif(btrim(o.delivery_address), ''), nullif(btrim(c.address), ''), ''),
    'total_amount', coalesce(o.total_amount, 0)
  ) order by coalesce(o.delivered_at, o.created_at) desc), '[]'::jsonb)
    into v_rows
    from public.delivery_orders o
    left join public.delivery_customers c on c.id = o.customer_id
   where o.restaurant_id = p_restaurant_id
     and o.status = 'delivered'
     and o.driver_settlement_id is null
     and coalesce(o.payment_method, 'cash') = 'cash'
     and coalesce(o.order_mode, 'delivery') not ilike '%takeaway%'
     and coalesce(o.delivered_at, o.created_at) >= now() - interval '7 days';

  return jsonb_build_object('ok', true, 'orders', v_rows);
end $$;

revoke all on function public.cash_unsettled_deliveries(uuid) from public, anon;
grant execute on function public.cash_unsettled_deliveries(uuid) to authenticated;

-- 6) Registrar rendición de repartidor en el turno abierto
create or replace function public.cash_driver_settlement(
  p_restaurant_id uuid,
  p_driver_name text,
  p_order_ids uuid[] default '{}',
  p_expected numeric default null,
  p_handed numeric default 0,
  p_notes text default null
)
returns jsonb language plpgsql security definer set search_path to 'public', 'private' as $$
declare
  s public.cash_shifts%rowtype;
  v_driver text := btrim(coalesce(p_driver_name, ''));
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_ids uuid[] := '{}';
  v_cnt int := 0;
  v_orders_sum numeric := 0;
  v_expected numeric := 0;
  v_handed numeric := round(coalesce(p_handed, -1), 2);
  v_diff numeric := 0;
  v_in_shift numeric := 0;
  v_shift_deliv numeric := 0;
  v_claimed numeric := 0;
  v_by text;
  v_id uuid;
  v_notif_id uuid := null;
begin
  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if char_length(v_driver) < 1 or char_length(v_driver) > 60 then
    return jsonb_build_object('ok', false, 'code', 'invalid_driver');
  end if;
  if v_handed is null or v_handed < 0 or v_handed > 999999999 then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount');
  end if;
  if v_notes is not null and char_length(v_notes) > 300 then
    return jsonb_build_object('ok', false, 'code', 'comment_too_long');
  end if;

  select * into s from public.cash_shifts
   where restaurant_id = p_restaurant_id and closed_at is null for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_open_shift');
  end if;

  select array_agg(distinct x) into v_ids from unnest(coalesce(p_order_ids, '{}')) x;
  v_ids := coalesce(v_ids, '{}');

  if cardinality(v_ids) > 0 then
    perform 1 from public.delivery_orders
     where id = any(v_ids) and restaurant_id = p_restaurant_id for update;

    select count(*), coalesce(sum(coalesce(total_amount, 0)), 0)
      into v_cnt, v_orders_sum
      from public.delivery_orders
     where id = any(v_ids)
       and restaurant_id = p_restaurant_id
       and status = 'delivered'
       and driver_settlement_id is null
       and coalesce(payment_method, 'cash') = 'cash'
       and coalesce(order_mode, 'delivery') not ilike '%takeaway%';

    if v_cnt <> cardinality(v_ids) then
      return jsonb_build_object('ok', false, 'code', 'orders_already_settled');
    end if;

    v_expected := round(v_orders_sum, 2);

    -- Calcular cuánto de esos pedidos ya sumó en payments (DELIVERY) dentro de este mismo turno
    select coalesce(sum(coalesce(p.final_amount, 0)), 0)
      into v_shift_deliv
      from public.payments p
      join public.payment_methods pm on pm.id = p.method_id
     where p.restaurant_id = p_restaurant_id
       and upper(coalesce(p.table_number, '')) in ('DELIVERY', 'RETIRO')
       and p.created_at >= s.opened_at
       and coalesce(p.status, 'paid') = 'paid'
       and pm.is_cash = true;

    select coalesce(sum(in_shift_payments_amount), 0)
      into v_claimed
      from public.cash_driver_settlements
     where shift_id = s.id;

    select coalesce(sum(coalesce(o.total_amount, 0)), 0)
      into v_in_shift
      from public.delivery_orders o
     where o.id = any(v_ids)
       and (
         exists (
           select 1 from public.payments p
           join public.payment_methods pm on pm.id = p.method_id
            where p.delivery_order_id = o.id
              and p.created_at >= s.opened_at
              and coalesce(p.status, 'paid') = 'paid'
              and pm.is_cash = true
         )
         or (
           o.created_at >= s.opened_at
           and not exists (select 1 from public.payments p2 where p2.delivery_order_id = o.id)
           and exists (
             select 1 from public.payments p3
             join public.payment_methods pm3 on pm3.id = p3.method_id
              where p3.restaurant_id = p_restaurant_id
                and p3.delivery_order_id is null
                and upper(coalesce(p3.table_number, '')) = 'DELIVERY'
                and p3.created_at >= s.opened_at
                and coalesce(p3.status, 'paid') = 'paid'
                and pm3.is_cash = true
                and round(coalesce(p3.final_amount, 0), 2) = round(coalesce(o.total_amount, 0), 2)
           )
         )
       );

    v_in_shift := least(round(v_in_shift, 2), greatest(round(v_shift_deliv - v_claimed, 2), 0));
  else
    if p_expected is null or p_expected < 0 or p_expected > 999999999 then
      return jsonb_build_object('ok', false, 'code', 'invalid_amount');
    end if;
    v_expected := round(p_expected, 2);
    v_in_shift := 0;
  end if;

  v_diff := round(v_handed - v_expected, 2);
  v_by := case
    when s.opened_by_cashier_id is not null and public.staff_has(p_restaurant_id, array['cashier'])
      then coalesce(nullif(btrim(s.opened_by_name), ''), public.cash_actor_name())
    else public.cash_actor_name()
  end;

  insert into public.cash_driver_settlements (
    restaurant_id, shift_id, driver_name, order_ids, orders_count,
    expected_amount, handed_amount, difference, in_shift_payments_amount, notes, created_by_name
  ) values (
    p_restaurant_id, s.id, v_driver, v_ids, v_cnt,
    v_expected, v_handed, v_diff, v_in_shift, v_notes, v_by
  ) returning id into v_id;

  if cardinality(v_ids) > 0 then
    update public.delivery_orders
       set driver_settlement_id = v_id,
           driver_name = coalesce(nullif(btrim(driver_name), ''), v_driver)
     where id = any(v_ids) and restaurant_id = p_restaurant_id;
  end if;

  if v_diff <> 0 then
    begin
      insert into public.notifications (restaurant_id, table_number, type, status, group_name, message)
      values (
        p_restaurant_id, 'CAJA', 'cash_difference', 'sent', 'Repartidor',
        'Rendición repartidor (' || v_driver || '): '
          || case when v_diff > 0 then '+' else '' end || trim_scale(v_diff)::text
          || ' · esperado ' || trim_scale(v_expected)::text
          || ' / rindió ' || trim_scale(v_handed)::text
          || coalesce(' · "' || left(v_notes, 100) || '"', '')
      ) returning id into v_notif_id;
    exception when others then v_notif_id := null;
    end;
  end if;

  return jsonb_build_object(
    'ok', true,
    'settlement_id', v_id,
    'expected_amount', v_expected,
    'handed_amount', v_handed,
    'difference', v_diff,
    'notification_id', v_notif_id
  );
end $$;

revoke all on function public.cash_driver_settlement(uuid, text, uuid[], numeric, numeric, text) from public, anon;
grant execute on function public.cash_driver_settlement(uuid, text, uuid[], numeric, numeric, text) to authenticated;

-- 7) Incluir rendiciones en cash_shift_summary y cash_shift_detail
create or replace function public.cash_shift_summary(p_restaurant_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'private' as $$
declare s public.cash_shifts%rowtype; v_pay jsonb; v_mov jsonb; v_exp jsonb; v_drv jsonb;
begin
  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden'); end if;
  select * into s from public.cash_shifts where restaurant_id = p_restaurant_id and closed_at is null;
  if not found then return jsonb_build_object('ok', true, 'shift', null); end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'created_at', p.created_at, 'table_number', p.table_number,
           'group_name', p.group_name, 'collected_by_name', p.collected_by_name,
           'amount', coalesce(p.final_amount, 0), 'method', pm.name, 'is_cash', coalesce(pm.is_cash, false),
           'channel', case upper(coalesce(p.table_number, ''))
                        when 'MOSTRADOR' then 'counter' when 'DELIVERY' then 'delivery'
                        when 'RETIRO' then 'delivery' else 'salon' end
         ) order by p.created_at desc), '[]'::jsonb)
    into v_pay
    from public.payments p left join public.payment_methods pm on pm.id = p.method_id
   where p.restaurant_id = s.restaurant_id and p.created_at >= s.opened_at
     and coalesce(p.status, 'paid') = 'paid';

  select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at desc), '[]'::jsonb)
    into v_mov from public.cash_movements m where m.shift_id = s.id;

  select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc), '[]'::jsonb)
    into v_exp from public.cash_expenses e where e.shift_id = s.id and e.paid_from_cash_shift = true;

  select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at desc), '[]'::jsonb)
    into v_drv from public.cash_driver_settlements d where d.shift_id = s.id;

  return jsonb_build_object(
    'ok', true,
    'shift', to_jsonb(s),
    'payments', v_pay,
    'movements', v_mov,
    'cash_expenses', v_exp,
    'driver_settlements', v_drv,
    'totals', private.cash_shift_totals(s.id)
  );
end $$;

create or replace function public.cash_shift_detail(p_shift_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'private' as $$
declare
  s public.cash_shifts%rowtype;
  v_end timestamptz;
  v_pay jsonb;
  v_mov jsonb;
  v_exp jsonb;
  v_drv jsonb;
  v_ho jsonb;
begin
  select * into s from public.cash_shifts where id = p_shift_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if not (public.is_restaurant_manager(s.restaurant_id) or public.staff_has(s.restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  v_end := coalesce(s.closed_at, now());

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'created_at', p.created_at, 'table_number', p.table_number,
           'group_name', p.group_name, 'collected_by_name', p.collected_by_name,
           'amount', coalesce(p.final_amount, 0), 'method', pm.name, 'is_cash', coalesce(pm.is_cash, false),
           'channel', case upper(coalesce(p.table_number, ''))
                        when 'MOSTRADOR' then 'counter' when 'DELIVERY' then 'delivery'
                        when 'RETIRO' then 'delivery' else 'salon' end
         ) order by p.created_at desc), '[]'::jsonb)
    into v_pay
    from public.payments p left join public.payment_methods pm on pm.id = p.method_id
   where p.restaurant_id = s.restaurant_id
     and p.created_at >= s.opened_at and p.created_at <= v_end
     and coalesce(p.status, 'paid') = 'paid';

  select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at desc), '[]'::jsonb)
    into v_mov from public.cash_movements m where m.shift_id = s.id;

  select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc), '[]'::jsonb)
    into v_exp from public.cash_expenses e where e.shift_id = s.id and e.paid_from_cash_shift = true;

  select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at desc), '[]'::jsonb)
    into v_drv from public.cash_driver_settlements d where d.shift_id = s.id;

  select to_jsonb(h) into v_ho from public.cash_handovers h where h.from_shift_id = s.id limit 1;

  return jsonb_build_object(
    'ok', true,
    'shift', to_jsonb(s),
    'payments', v_pay,
    'movements', v_mov,
    'cash_expenses', v_exp,
    'driver_settlements', v_drv,
    'handover', v_ho,
    'totals', private.cash_shift_totals(s.id)
  );
end $$;

-- 8) Evitar mostrar emails en avisos y cierres cuando el dueño no tiene nombre en metadata
create or replace function public.cash_actor_name()
returns text language sql stable security definer set search_path to 'public' as $$
  select coalesce(
    nullif(btrim(auth.jwt() -> 'app_metadata' ->> 'name'), ''),
    nullif(btrim(auth.jwt() -> 'user_metadata' ->> 'name'), ''),
    (select nullif(btrim(p.name), '') from public.profiles p where p.id = auth.uid() limit 1),
    case when (auth.jwt() -> 'app_metadata' ->> 'role') = 'cashier' then 'Caja' else 'Admin' end
  )
$$;
