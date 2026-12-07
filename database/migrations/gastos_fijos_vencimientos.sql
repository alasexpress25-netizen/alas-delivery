-- =====================================================================
-- Fase 4: Vencimientos de gastos fijos (mensual, bimestral y anual)
-- - Configura gastos recurrentes con día/mes de vencimiento
-- - Enlaza el pago a cash_expenses sin permitir duplicados por período
-- Idempotente: se puede volver a correr.
-- =====================================================================

create table if not exists public.fixed_expense_schedules (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  category text not null check (category in (
    'rent', 'internet', 'salary', 'electricity', 'gas', 'water',
    'insurance', 'alarm', 'tax_municipal', 'tax_provincial', 'other')),
  frequency text not null default 'monthly' check (frequency in ('monthly', 'bimonthly', 'annual')),
  due_day smallint not null check (due_day between 1 and 31),
  due_month smallint null check (due_month is null or due_month between 1 and 12),
  anchor_ym text not null default to_char(current_date, 'YYYY-MM') check (anchor_ym ~ '^\d{4}-\d{2}$'),
  amount numeric(12,2) not null default 0 check (amount >= 0),
  method_id uuid null references public.payment_methods(id) on delete set null,
  notes text null check (notes is null or char_length(notes) <= 500),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists fixed_expense_schedules_rest_idx
  on public.fixed_expense_schedules (restaurant_id, is_active, due_day);

-- Enlace en cash_expenses + índice único para impedir pagar dos veces el mismo período
alter table public.cash_expenses
  add column if not exists schedule_id uuid null references public.fixed_expense_schedules(id) on delete set null,
  add column if not exists period_key text null;

create index if not exists cash_expenses_schedule_idx
  on public.cash_expenses (restaurant_id, schedule_id)
  where schedule_id is not null;

create unique index if not exists cash_expenses_schedule_period_uidx
  on public.cash_expenses (schedule_id, period_key)
  where schedule_id is not null and period_key is not null;

-- RLS
alter table public.fixed_expense_schedules enable row level security;

drop policy if exists owner_all on public.fixed_expense_schedules;
create policy owner_all on public.fixed_expense_schedules for all to authenticated
  using (public.is_restaurant_manager(restaurant_id))
  with check (public.is_restaurant_manager(restaurant_id));

drop policy if exists cashier_select on public.fixed_expense_schedules;
create policy cashier_select on public.fixed_expense_schedules for select to authenticated
  using (public.staff_has(restaurant_id, array['cashier']));

revoke all on public.fixed_expense_schedules from anon;
grant select, insert, update, delete on public.fixed_expense_schedules to authenticated;

-- Registrar el pago de un vencimiento creando el gasto en cash_expenses (sin duplicar período)
create or replace function public.pay_fixed_expense(
  p_schedule_id uuid,
  p_period_key text,
  p_expense_date date,
  p_amount numeric,
  p_method_id uuid default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  s public.fixed_expense_schedules%rowtype;
  v_id uuid;
  v_amt numeric(12,2);
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
begin
  select * into s from public.fixed_expense_schedules where id = p_schedule_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if not (public.is_restaurant_manager(s.restaurant_id)
          or (public.staff_has(s.restaurant_id, array['cashier']) and s.category <> 'salary')) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  if p_period_key is null or p_period_key !~ '^\d{4}(-\d{2})?$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_period');
  end if;

  if p_expense_date is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_date');
  end if;

  v_amt := round(coalesce(p_amount, 0), 2);
  if v_amt <= 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount');
  end if;

  if exists (
    select 1 from public.cash_expenses
     where schedule_id = s.id and period_key = p_period_key
  ) then
    return jsonb_build_object('ok', false, 'code', 'already_paid');
  end if;

  insert into public.cash_expenses (
    restaurant_id, expense_date, category, description, amount,
    method_id, notes, paid_from_cash_shift, schedule_id, period_key
  ) values (
    s.restaurant_id, p_expense_date, s.category, s.title, v_amt,
    coalesce(p_method_id, s.method_id), coalesce(v_notes, s.notes),
    false, s.id, p_period_key
  ) returning id into v_id;

  return jsonb_build_object('ok', true, 'expense_id', v_id);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'already_paid');
end $$;

revoke all on function public.pay_fixed_expense(uuid, text, date, numeric, uuid, text) from public, anon;
grant execute on function public.pay_fixed_expense(uuid, text, date, numeric, uuid, text) to authenticated;
