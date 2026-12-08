-- =====================================================================
-- Comisiones y frecuencia de pago de repartidores + alertas de caja
--   1) Frecuencia de pago en delivery_drivers: diario (1), 7, 15 o 30 días
--   2) Categoría 'driver_commission' en cash_expenses (para Caja y Contabilidad)
--   3) Tablas driver_commission_payments y driver_commission_deferrals
--   4) Columnas driver_commission_payment_id / driver_commission_amount en delivery_orders
--   5) RPCs: driver_pending_commissions, driver_pay_commissions,
--            cash_defer_driver_commissions y cash_driver_settlement (con pago opcional)
-- Idempotente: se puede volver a ejecutar sin afectar datos previos.
-- =====================================================================

-- 1) Columnas de compensación y frecuencia de pago en delivery_drivers
alter table public.delivery_drivers
  add column if not exists pay_type text not null default 'salary',
  add column if not exists commission_value numeric(12,2) not null default 0,
  add column if not exists payout_frequency_days int not null default 1;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'delivery_drivers_pay_type_check'
       and conrelid = 'public.delivery_drivers'::regclass
  ) then
    alter table public.delivery_drivers
      add constraint delivery_drivers_pay_type_check
      check (pay_type in ('salary', 'fixed', 'percent'));
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'delivery_drivers_commission_value_check'
       and conrelid = 'public.delivery_drivers'::regclass
  ) then
    alter table public.delivery_drivers
      add constraint delivery_drivers_commission_value_check
      check (commission_value >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'delivery_drivers_payout_frequency_check'
       and conrelid = 'public.delivery_drivers'::regclass
  ) then
    alter table public.delivery_drivers
      add constraint delivery_drivers_payout_frequency_check
      check (payout_frequency_days in (1, 7, 15, 30));
  end if;
end $$;

-- 2) Permitir categoría 'driver_commission' en cash_expenses
do $$
declare r record;
begin
  for r in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.cash_expenses'::regclass
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%category%'
  loop
    execute format('alter table public.cash_expenses drop constraint if exists %I', r.conname);
  end loop;

  alter table public.cash_expenses
    add constraint cash_expenses_category_check
    check (category in (
      'rent', 'internet', 'salary', 'driver_commission', 'electricity', 'gas', 'water',
      'insurance', 'alarm', 'tax_municipal', 'tax_provincial', 'other'
    ));
end $$;

-- 3) Pagos de comisiones a repartidores
create table if not exists public.driver_commission_payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  shift_id uuid null references public.cash_shifts(id) on delete set null,
  driver_id uuid null references public.delivery_drivers(id) on delete set null,
  driver_name text not null check (char_length(btrim(driver_name)) between 1 and 60),
  order_ids uuid[] not null default '{}',
  orders_count int not null default 0 check (orders_count >= 0),
  amount numeric(12,2) not null check (amount >= 0),
  paid_from_cash_shift boolean not null default true,
  expense_id uuid null references public.cash_expenses(id) on delete set null,
  notes text check (notes is null or char_length(notes) <= 300),
  created_by_name text,
  created_at timestamptz not null default now()
);

create index if not exists driver_commission_payments_rest_idx
  on public.driver_commission_payments (restaurant_id, created_at desc);

alter table public.driver_commission_payments enable row level security;

drop policy if exists staff_select on public.driver_commission_payments;
create policy staff_select on public.driver_commission_payments for select to authenticated
  using (public.is_restaurant_manager(restaurant_id) or public.staff_has(restaurant_id, array['cashier']));

revoke all on public.driver_commission_payments from anon;
grant select on public.driver_commission_payments to authenticated;

-- 4) Registro de postergación / negativa de pago de comisiones (con código de cajero y motivo)
create table if not exists public.driver_commission_deferrals (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  shift_id uuid null references public.cash_shifts(id) on delete set null,
  moment text not null check (moment in ('open_shift', 'handover', 'close_shift', 'manual')),
  driver_summary jsonb not null default '[]'::jsonb,
  total_pending_amount numeric(12,2) not null default 0 check (total_pending_amount >= 0),
  is_overdue boolean not null default false,
  cashier_id uuid null references public.cashiers(id) on delete set null,
  cashier_name text not null,
  reason text check (reason is null or char_length(reason) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists driver_commission_deferrals_rest_idx
  on public.driver_commission_deferrals (restaurant_id, created_at desc);

create index if not exists driver_commission_deferrals_shift_idx
  on public.driver_commission_deferrals (shift_id, moment);

alter table public.driver_commission_deferrals enable row level security;

drop policy if exists staff_select on public.driver_commission_deferrals;
create policy staff_select on public.driver_commission_deferrals for select to authenticated
  using (public.is_restaurant_manager(restaurant_id) or public.staff_has(restaurant_id, array['cashier']));

revoke all on public.driver_commission_deferrals from anon;
grant select on public.driver_commission_deferrals to authenticated;

-- 5) Columnas de comisión pagada en delivery_orders
alter table public.delivery_orders
  add column if not exists driver_commission_payment_id uuid null references public.driver_commission_payments(id) on delete set null,
  add column if not exists driver_commission_amount numeric(12,2) null;

create index if not exists delivery_orders_unpaid_comm_idx
  on public.delivery_orders (restaurant_id, status, created_at desc)
  where driver_commission_payment_id is null;

-- 6) Función auxiliar de cálculo por pedido
create or replace function private.driver_calc_order_commission(
  p_pay_type text, p_comm_val numeric, p_order_total numeric
)
returns numeric language sql immutable set search_path = public as $$
  select case
    when p_pay_type = 'fixed' and coalesce(p_comm_val, 0) > 0
      then round(p_comm_val, 2)
    when p_pay_type = 'percent' and coalesce(p_comm_val, 0) > 0
      then round(greatest(coalesce(p_order_total, 0), 0) * p_comm_val / 100.0, 2)
    else 0::numeric(12,2)
  end
$$;

-- 7) Consultar comisiones pendientes de pago por repartidor
create or replace function public.driver_pending_commissions(p_restaurant_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'private' as $$
declare
  v_tz text;
  v_today date;
  v_open_shift_id uuid;
  v_shift_deferred boolean := false;
  v_drivers jsonb;
  v_orders jsonb;
  v_total numeric := 0;
  v_total_orders int := 0;
  v_has_overdue boolean := false;
  v_has_carried_over boolean := false;
begin
  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'America/Argentina/Buenos_Aires')
    into v_tz
    from public.restaurants
   where id = p_restaurant_id;

  v_today := (now() at time zone coalesce(v_tz, 'America/Argentina/Buenos_Aires'))::date;

  select id into v_open_shift_id
    from public.cash_shifts
   where restaurant_id = p_restaurant_id and closed_at is null
   limit 1;

  if v_open_shift_id is not null then
    select exists(
      select 1 from public.driver_commission_deferrals
       where restaurant_id = p_restaurant_id and shift_id = v_open_shift_id
    ) into v_shift_deferred;
  end if;

  with matched_orders as (
    select
      o.id,
      o.created_at,
      coalesce(o.delivered_at, o.created_at) as eff_delivered_at,
      coalesce(o.total_amount, 0) as total_amount,
      coalesce(o.payment_method, 'cash') as payment_method,
      o.driver_settlement_id,
      d.id as driver_id,
      d.name as driver_name,
      d.pay_type,
      d.commission_value,
      coalesce(d.payout_frequency_days, 1) as payout_frequency_days,
      private.driver_calc_order_commission(d.pay_type, d.commission_value, o.total_amount) as comm_amt,
      greatest(0, (v_today - (coalesce(o.delivered_at, o.created_at) at time zone coalesce(v_tz, 'America/Argentina/Buenos_Aires'))::date))::int as order_days
    from public.delivery_orders o
    join public.delivery_drivers d
      on d.restaurant_id = o.restaurant_id
     and lower(btrim(d.name)) = lower(btrim(coalesce(o.driver_name, '')))
    where o.restaurant_id = p_restaurant_id
      and o.status = 'delivered'
      and o.driver_commission_payment_id is null
      and coalesce(o.order_mode, 'delivery') not ilike '%takeaway%'
      and coalesce(o.delivered_at, o.created_at) >= now() - interval '60 days'
      and d.pay_type in ('fixed', 'percent')
      and d.commission_value > 0
  ),
  per_driver as (
    select
      m.driver_id,
      m.driver_name,
      m.pay_type,
      m.commission_value,
      m.payout_frequency_days,
      count(*)::int as orders_count,
      round(sum(m.total_amount), 2) as sales_amount,
      round(sum(m.comm_amt), 2) as commission_amount,
      min(m.eff_delivered_at) as oldest_delivered_at,
      max(m.order_days)::int as days_pending,
      (max(m.order_days) >= 1) as from_previous_day,
      (max(m.order_days) >= m.payout_frequency_days) as is_overdue,
      exists (
        select 1 from public.cash_shifts cs
         where cs.restaurant_id = p_restaurant_id
           and cs.closed_at is not null
           and cs.closed_at >= min(m.eff_delivered_at)
      ) as carried_from_closed_shift,
      array_agg(m.id order by m.eff_delivered_at) as order_ids
    from matched_orders m
    group by m.driver_id, m.driver_name, m.pay_type, m.commission_value, m.payout_frequency_days
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'driver_id', p.driver_id,
      'driver_name', p.driver_name,
      'pay_type', p.pay_type,
      'commission_value', p.commission_value,
      'payout_frequency_days', p.payout_frequency_days,
      'orders_count', p.orders_count,
      'sales_amount', p.sales_amount,
      'commission_amount', p.commission_amount,
      'oldest_delivered_at', p.oldest_delivered_at,
      'days_pending', p.days_pending,
      'from_previous_day', p.from_previous_day,
      'carried_over', (p.from_previous_day or p.carried_from_closed_shift),
      'is_overdue', p.is_overdue,
      'order_ids', p.order_ids
    ) order by p.is_overdue desc, p.commission_amount desc), '[]'::jsonb),
    coalesce(round(sum(p.commission_amount), 2), 0),
    coalesce(sum(p.orders_count), 0)::int,
    coalesce(bool_or(p.is_overdue), false),
    coalesce(bool_or(p.from_previous_day or p.carried_from_closed_shift), false)
  into v_drivers, v_total, v_total_orders, v_has_overdue, v_has_carried_over
  from per_driver p;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id,
    'driver_name', d.name,
    'total_amount', coalesce(o.total_amount, 0),
    'commission_amount', private.driver_calc_order_commission(d.pay_type, d.commission_value, o.total_amount),
    'payment_method', coalesce(o.payment_method, 'cash'),
    'delivered_at', coalesce(o.delivered_at, o.created_at),
    'driver_settlement_id', o.driver_settlement_id
  ) order by coalesce(o.delivered_at, o.created_at) desc), '[]'::jsonb)
  into v_orders
  from public.delivery_orders o
  join public.delivery_drivers d
    on d.restaurant_id = o.restaurant_id
   and lower(btrim(d.name)) = lower(btrim(coalesce(o.driver_name, '')))
  where o.restaurant_id = p_restaurant_id
    and o.status = 'delivered'
    and o.driver_commission_payment_id is null
    and coalesce(o.order_mode, 'delivery') not ilike '%takeaway%'
    and coalesce(o.delivered_at, o.created_at) >= now() - interval '60 days'
    and d.pay_type in ('fixed', 'percent')
    and d.commission_value > 0;

  return jsonb_build_object(
    'ok', true,
    'total_amount', v_total,
    'total_orders', v_total_orders,
    'has_overdue', v_has_overdue,
    'has_carried_over', v_has_carried_over,
    'current_shift_deferred', v_shift_deferred,
    'drivers', v_drivers,
    'orders', v_orders
  );
end $$;

revoke all on function public.driver_pending_commissions(uuid) from public, anon;
grant execute on function public.driver_pending_commissions(uuid) to authenticated;

-- 8) Pagar comisiones pendientes a uno o más repartidores (crea gasto en Caja/Contabilidad)
create or replace function public.driver_pay_commissions(
  p_restaurant_id uuid,
  p_driver_names text[] default null,
  p_order_ids uuid[] default null,
  p_paid_from_cash boolean default true,
  p_notes text default null
)
returns jsonb language plpgsql security definer set search_path to 'public', 'private' as $$
declare
  v_shift public.cash_shifts%rowtype;
  v_shift_id uuid := null;
  v_by text;
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_today date;
  v_tz text;
  v_method_id uuid := null;
  v_rec record;
  v_exp_id uuid;
  v_pay_id uuid;
  v_total_paid numeric := 0;
  v_total_orders int := 0;
  v_paid_names text[] := '{}';
  v_ord record;
begin
  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'America/Argentina/Buenos_Aires')
    into v_tz from public.restaurants where id = p_restaurant_id;
  v_today := (now() at time zone coalesce(v_tz, 'America/Argentina/Buenos_Aires'))::date;

  select * into v_shift from public.cash_shifts
   where restaurant_id = p_restaurant_id and closed_at is null for update;

  if p_paid_from_cash then
    if not found then
      return jsonb_build_object('ok', false, 'code', 'no_open_shift');
    end if;
    v_shift_id := v_shift.id;
    select id into v_method_id from public.payment_methods
     where restaurant_id = p_restaurant_id and is_cash = true and is_active = true
     order by created_at limit 1;
  elsif found then
    v_shift_id := v_shift.id;
  end if;

  v_by := case
    when v_shift_id is not null and v_shift.opened_by_cashier_id is not null and public.staff_has(p_restaurant_id, array['cashier'])
      then coalesce(nullif(btrim(v_shift.opened_by_name), ''), public.cash_actor_name())
    else public.cash_actor_name()
  end;

  perform 1 from public.delivery_orders o
   where o.restaurant_id = p_restaurant_id
     and o.status = 'delivered'
     and o.driver_commission_payment_id is null
     and (p_order_ids is null or o.id = any(p_order_ids))
   for update;

  for v_rec in
    select
      d.id as driver_id,
      d.name as driver_name,
      d.pay_type,
      d.commission_value,
      array_agg(o.id order by coalesce(o.delivered_at, o.created_at)) as order_ids,
      count(*)::int as orders_count,
      round(sum(private.driver_calc_order_commission(d.pay_type, d.commission_value, o.total_amount)), 2) as comm_amount
    from public.delivery_orders o
    join public.delivery_drivers d
      on d.restaurant_id = o.restaurant_id
     and lower(btrim(d.name)) = lower(btrim(coalesce(o.driver_name, '')))
    where o.restaurant_id = p_restaurant_id
      and o.status = 'delivered'
      and o.driver_commission_payment_id is null
      and coalesce(o.order_mode, 'delivery') not ilike '%takeaway%'
      and coalesce(o.delivered_at, o.created_at) >= now() - interval '60 days'
      and d.pay_type in ('fixed', 'percent')
      and d.commission_value > 0
      and (p_order_ids is null or o.id = any(p_order_ids))
      and (
        p_driver_names is null
        or exists (
          select 1 from unnest(p_driver_names) dn
           where lower(btrim(dn)) = lower(btrim(d.name))
        )
      )
    group by d.id, d.name, d.pay_type, d.commission_value
  loop
    if v_rec.comm_amount <= 0 then continue; end if;

    insert into public.cash_expenses (
      restaurant_id, expense_date, category, description, amount, method_id, notes, paid_from_cash_shift
    ) values (
      p_restaurant_id,
      v_today,
      'driver_commission',
      left('Comisión repartidor: ' || v_rec.driver_name || ' (' || v_rec.orders_count || ' ped.)', 200),
      v_rec.comm_amount,
      v_method_id,
      v_notes,
      p_paid_from_cash
    ) returning id into v_exp_id;

    insert into public.driver_commission_payments (
      restaurant_id, shift_id, driver_id, driver_name, order_ids, orders_count,
      amount, paid_from_cash_shift, expense_id, notes, created_by_name
    ) values (
      p_restaurant_id, v_shift_id, v_rec.driver_id, v_rec.driver_name, v_rec.order_ids, v_rec.orders_count,
      v_rec.comm_amount, p_paid_from_cash, v_exp_id, v_notes, v_by
    ) returning id into v_pay_id;

    for v_ord in
      select id, total_amount from public.delivery_orders where id = any(v_rec.order_ids)
    loop
      update public.delivery_orders
         set driver_commission_payment_id = v_pay_id,
             driver_commission_amount = private.driver_calc_order_commission(v_rec.pay_type, v_rec.commission_value, v_ord.total_amount)
       where id = v_ord.id;
    end loop;

    v_total_paid := round(v_total_paid + v_rec.comm_amount, 2);
    v_total_orders := v_total_orders + v_rec.orders_count;
    v_paid_names := array_append(v_paid_names, v_rec.driver_name);
  end loop;

  if v_total_orders = 0 then
    return jsonb_build_object('ok', false, 'code', 'no_pending_commissions');
  end if;

  begin
    perform private.audit_write(
      p_restaurant_id,
      'cashbox',
      'driver_commission_paid',
      'info',
      'driver_commission_payment',
      v_pay_id,
      array_to_string(v_paid_names, ', '),
      v_total_paid,
      v_notes,
      jsonb_build_object('orders_count', v_total_orders, 'paid_from_cash', p_paid_from_cash),
      jsonb_build_object('total_paid', v_total_paid),
      v_by,
      true
    );
  exception when others then null;
  end;

  return jsonb_build_object(
    'ok', true,
    'total_paid', v_total_paid,
    'orders_paid', v_total_orders,
    'drivers', v_paid_names
  );
end $$;

revoke all on function public.driver_pay_commissions(uuid, text[], uuid[], boolean, text) from public, anon;
grant execute on function public.driver_pay_commissions(uuid, text[], uuid[], boolean, text) to authenticated;

-- 9) Actualizar cash_driver_settlement para soportar pago opcional de comisión al rendir
drop function if exists public.cash_driver_settlement(uuid, text, uuid[], numeric, numeric, text);

create or replace function public.cash_driver_settlement(
  p_restaurant_id uuid,
  p_driver_name text,
  p_order_ids uuid[] default '{}',
  p_expected numeric default null,
  p_handed numeric default 0,
  p_notes text default null,
  p_pay_commission boolean default false,
  p_commission_order_ids uuid[] default null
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
  v_comm_res jsonb := null;
  v_comm_paid numeric := 0;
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

  if p_pay_commission then
    v_comm_res := public.driver_pay_commissions(
      p_restaurant_id,
      array[v_driver],
      case when p_commission_order_ids is not null and cardinality(p_commission_order_ids) > 0
           then p_commission_order_ids else null end,
      true,
      coalesce(v_notes, 'Liquidado en rendición')
    );
    if coalesce((v_comm_res ->> 'ok')::boolean, false) then
      v_comm_paid := coalesce((v_comm_res ->> 'total_paid')::numeric, 0);
    end if;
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
    'commission_paid', v_comm_paid,
    'notification_id', v_notif_id
  );
end $$;

revoke all on function public.cash_driver_settlement(uuid, text, uuid[], numeric, numeric, text, boolean, uuid[]) from public, anon;
grant execute on function public.cash_driver_settlement(uuid, text, uuid[], numeric, numeric, text, boolean, uuid[]) to authenticated;

-- 10) Registrar postergación / negativa de pago de comisiones (requiere código de cajero y motivo cuando venció el plazo)
create or replace function public.cash_defer_driver_commissions(
  p_restaurant_id uuid,
  p_moment text,
  p_cashier_id uuid default null,
  p_pin text default null,
  p_reason text default null
)
returns jsonb language plpgsql security definer set search_path to 'public', 'private' as $$
declare
  v_pend jsonb;
  v_total numeric := 0;
  v_overdue boolean := false;
  v_drivers jsonb := '[]'::jsonb;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_shift_id uuid := null;
  v_has_cashiers boolean := false;
  v_chk text;
  v_actor text;
  v_id uuid;
  v_notif_id uuid := null;
begin
  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_moment not in ('open_shift', 'handover', 'close_shift', 'manual') then
    return jsonb_build_object('ok', false, 'code', 'invalid_kind');
  end if;

  v_pend := public.driver_pending_commissions(p_restaurant_id);
  v_total := coalesce((v_pend ->> 'total_amount')::numeric, 0);
  v_overdue := coalesce((v_pend ->> 'has_overdue')::boolean, false);
  v_drivers := coalesce(v_pend -> 'drivers', '[]'::jsonb);

  if v_total <= 0 then
    return jsonb_build_object('ok', true, 'skipped', true);
  end if;

  select exists(
    select 1 from public.cashiers where restaurant_id = p_restaurant_id and is_active = true
  ) into v_has_cashiers;

  if v_overdue then
    if v_reason is null or char_length(v_reason) < 3 then
      return jsonb_build_object('ok', false, 'code', 'reason_required');
    end if;
    if char_length(v_reason) > 500 then
      return jsonb_build_object('ok', false, 'code', 'comment_too_long');
    end if;
    if v_has_cashiers then
      if p_cashier_id is null then
        return jsonb_build_object('ok', false, 'code', 'pick_cashier');
      end if;
      v_chk := private.cashier_check_pin(p_restaurant_id, p_cashier_id, coalesce(p_pin, ''));
      if v_chk <> 'ok' then
        return jsonb_build_object('ok', false, 'code', 'pin_' || v_chk);
      end if;
      select name into v_actor from public.cashiers where id = p_cashier_id;
    else
      v_actor := public.cash_actor_name();
    end if;
  else
    if p_cashier_id is not null then
      v_chk := private.cashier_check_pin(p_restaurant_id, p_cashier_id, coalesce(p_pin, ''));
      if v_chk <> 'ok' then
        return jsonb_build_object('ok', false, 'code', 'pin_' || v_chk);
      end if;
      select name into v_actor from public.cashiers where id = p_cashier_id;
    else
      v_actor := public.cash_actor_name();
    end if;
  end if;

  select id into v_shift_id
    from public.cash_shifts
   where restaurant_id = p_restaurant_id and closed_at is null
   limit 1;

  insert into public.driver_commission_deferrals (
    restaurant_id, shift_id, moment, driver_summary, total_pending_amount,
    is_overdue, cashier_id, cashier_name, reason
  ) values (
    p_restaurant_id, v_shift_id, p_moment, v_drivers, v_total,
    v_overdue, p_cashier_id, coalesce(v_actor, 'Caja'), v_reason
  ) returning id into v_id;

  begin
    perform private.audit_write(
      p_restaurant_id,
      'cashbox',
      'driver_commission_deferred',
      case when v_overdue then 'critical' else 'warning' end,
      'driver_commission_deferral',
      v_id,
      coalesce(v_actor, 'Caja'),
      v_total,
      coalesce(v_reason, 'Postergado para próximo turno/cierre (' || p_moment || ')'),
      jsonb_build_object('moment', p_moment, 'is_overdue', v_overdue),
      jsonb_build_object('drivers', v_drivers),
      coalesce(v_actor, 'Caja'),
      true
    );
  exception when others then null;
  end;

  if v_overdue then
    begin
      insert into public.notifications (restaurant_id, table_number, type, status, group_name, message)
      values (
        p_restaurant_id, 'CAJA', 'cash_difference', 'sent', 'Comisión repartidor vencida',
        'No se pagó comisión vencida ($' || trim_scale(v_total)::text || ') · Cajero: '
          || coalesce(v_actor, '—') || ' · Motivo: "' || left(v_reason, 140) || '"'
      ) returning id into v_notif_id;
    exception when others then v_notif_id := null;
    end;
  end if;

  return jsonb_build_object('ok', true, 'deferral_id', v_id, 'notification_id', v_notif_id);
end $$;

revoke all on function public.cash_defer_driver_commissions(uuid, text, uuid, text, text) from public, anon;
grant execute on function public.cash_defer_driver_commissions(uuid, text, uuid, text, text) to authenticated;
