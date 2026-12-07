-- =====================================================================
-- 1) Empleados, gastos del negocio e ingresos cargados a mano (Caja)
-- 2) Cancelación de pedidos: solo mientras la cocina NO empezó a prepararlos
-- Idempotente: se puede volver a correr.
-- =====================================================================

-- ---------- 1) EMPLEADOS (datos de personal para sueldos; distinto de "waiters", que son los usuarios con PIN) ----------
create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  position text check (position is null or char_length(position) <= 80),
  phone text check (phone is null or char_length(phone) <= 40),
  document_id text check (document_id is null or char_length(document_id) <= 40),
  start_date date,
  monthly_salary numeric(12,2) not null default 0 check (monthly_salary >= 0),
  notes text check (notes is null or char_length(notes) <= 1000),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists employees_restaurant_idx on public.employees (restaurant_id, is_active);

-- ---------- GASTOS ----------
create table if not exists public.cash_expenses (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  expense_date date not null default current_date,
  category text not null check (category in (
    'rent', 'internet', 'salary', 'electricity', 'gas', 'water',
    'insurance', 'alarm', 'tax_municipal', 'tax_provincial', 'other')),
  description text check (description is null or char_length(description) <= 200),
  amount numeric(12,2) not null check (amount > 0),
  method_id uuid references public.payment_methods(id) on delete set null,
  employee_id uuid references public.employees(id) on delete set null,
  employee_name text,            -- copia del nombre: el gasto conserva el nombre aunque se borre el empleado
  notes text check (notes is null or char_length(notes) <= 500),
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists cash_expenses_rest_date_idx on public.cash_expenses (restaurant_id, expense_date);

-- ---------- INGRESOS CARGADOS A MANO (ventas anotadas en papel si se cortó la luz o internet, u otros ingresos) ----------
create table if not exists public.cash_incomes (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  kind text not null default 'paper_sale' check (kind in ('paper_sale', 'other_income')),
  channel text not null default 'salon' check (channel in ('salon', 'delivery', 'counter')),
  method_id uuid references public.payment_methods(id) on delete set null,
  amount numeric(12,2) not null check (amount > 0),
  description text check (description is null or char_length(description) <= 200),
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists cash_incomes_rest_date_idx on public.cash_incomes (restaurant_id, occurred_at);

-- Quién lo cargó (sale del usuario logueado, no del navegador)
create or replace function public.set_created_by_name()
returns trigger language plpgsql set search_path = public as $$
begin
  new.created_by_name := coalesce(
    nullif(auth.jwt() -> 'app_metadata' ->> 'name', ''),
    nullif(auth.jwt() -> 'user_metadata' ->> 'name', ''),
    nullif(auth.jwt() ->> 'email', ''),
    'Admin');
  return new;
end $$;

drop trigger if exists trg_expenses_created_by on public.cash_expenses;
create trigger trg_expenses_created_by before insert on public.cash_expenses
  for each row execute function public.set_created_by_name();
drop trigger if exists trg_incomes_created_by on public.cash_incomes;
create trigger trg_incomes_created_by before insert on public.cash_incomes
  for each row execute function public.set_created_by_name();

-- ---------- RLS: solo el dueño / admin del local ----------
alter table public.employees enable row level security;
alter table public.cash_expenses enable row level security;
alter table public.cash_incomes enable row level security;

drop policy if exists owner_all on public.employees;
create policy owner_all on public.employees for all to authenticated
  using (public.is_restaurant_manager(restaurant_id)) with check (public.is_restaurant_manager(restaurant_id));
drop policy if exists owner_all on public.cash_expenses;
create policy owner_all on public.cash_expenses for all to authenticated
  using (public.is_restaurant_manager(restaurant_id)) with check (public.is_restaurant_manager(restaurant_id));
drop policy if exists owner_all on public.cash_incomes;
create policy owner_all on public.cash_incomes for all to authenticated
  using (public.is_restaurant_manager(restaurant_id)) with check (public.is_restaurant_manager(restaurant_id));

revoke all on public.employees, public.cash_expenses, public.cash_incomes from anon;
grant select, insert, update, delete on public.employees, public.cash_expenses, public.cash_incomes to authenticated;

-- ---------- 2) CANCELACIÓN: solo antes de que la cocina empiece ----------
-- Regla única (la usan la tienda, el seguimiento del pedido y el cliente de mesa):
--   se puede cancelar mientras la cocina NO apretó "En preparación".
--   Si ya está cocinando (o listo/entregado) -> code 'in_kitchen' y no se cancela.
-- Se bloquea primero la fila de cocina (orders) y después la del delivery, en el mismo orden que usa
-- la cocina al empezar, para que "cancelar" y "empezar a preparar" a la vez no se pisen.

create or replace function public.customer_cancel_order(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_status text; v_kitchen text;
begin
  select kitchen_status into v_kitchen from public.orders where delivery_id = p_order_id order by created_at limit 1 for update;
  select status into v_status from public.delivery_orders where id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_status = 'cancelled' then return jsonb_build_object('ok', true, 'already', true, 'status', v_status); end if;

  -- La cocina ya empezó (o terminó): ya no se puede cancelar
  if v_status = 'preparing' or v_kitchen in ('cooking', 'ready', 'delivered') then
    return jsonb_build_object('ok', false, 'code', 'in_kitchen', 'status', 'preparing');
  end if;
  if v_status not in ('pending', 'confirmed') then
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

-- Cliente sentado en la mesa (QR): cancela SU pedido mientras la cocina no empezó.
create or replace function public.mesa_customer_cancel_order(p_order_id uuid, p_client_token text, p_restaurant_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders%rowtype;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or o.restaurant_id <> p_restaurant_id or o.source <> 'qr'
     or o.client_token is null or o.client_token <> p_client_token then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if o.status = 'cancelled' then return jsonb_build_object('ok', true, 'already', true); end if;

  if o.kitchen_status in ('cooking', 'ready', 'delivered') or o.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'in_kitchen');
  end if;

  update public.orders
     set status = 'cancelled', kitchen_status = 'cancelled',
         preparing_started_at = null, estimated_ready_at = null
   where id = p_order_id;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.mesa_customer_cancel_order(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.mesa_customer_cancel_order(uuid, text, uuid) to service_role;
