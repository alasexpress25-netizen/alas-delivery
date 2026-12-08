-- =====================================================================
-- Empleados: regla de fecha de pago (día fijo o N° día hábil),
-- sincronización automática con gastos fijos, cálculo proporcional
-- y metadata para recibo de sueldo en cash_expenses.
-- Idempotente: se puede volver a ejecutar sin afectar datos previos.
-- =====================================================================

-- 1) Columnas de email y fecha/regla de pago en employees
alter table public.employees
  add column if not exists email text null,
  add column if not exists pay_rule_type text not null default 'fixed_day',
  add column if not exists pay_day smallint not null default 5;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'employees_pay_rule_type_check'
       and conrelid = 'public.employees'::regclass
  ) then
    alter table public.employees
      add constraint employees_pay_rule_type_check
      check (pay_rule_type in ('fixed_day', 'business_day'));
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'employees_pay_day_check'
       and conrelid = 'public.employees'::regclass
  ) then
    alter table public.employees
      add constraint employees_pay_day_check
      check (pay_day between 1 and 31);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'employees_email_check'
       and conrelid = 'public.employees'::regclass
  ) then
    alter table public.employees
      add constraint employees_email_check
      check (email is null or char_length(email) <= 120);
  end if;
end $$;

-- 2) Regla de día hábil y vínculo al empleado en fixed_expense_schedules
alter table public.fixed_expense_schedules
  add column if not exists pay_rule_type text not null default 'fixed_day',
  add column if not exists employee_id uuid null references public.employees(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'fixed_expense_schedules_pay_rule_check'
       and conrelid = 'public.fixed_expense_schedules'::regclass
  ) then
    alter table public.fixed_expense_schedules
      add constraint fixed_expense_schedules_pay_rule_check
      check (pay_rule_type in ('fixed_day', 'business_day'));
  end if;
end $$;

create unique index if not exists fixed_expense_schedules_emp_uidx
  on public.fixed_expense_schedules (restaurant_id, employee_id)
  where employee_id is not null;

-- 3) Detalle opcional para recibos de sueldo en cash_expenses
alter table public.cash_expenses
  add column if not exists receipt_meta jsonb null;

-- 4) Backfill: crear gasto fijo para empleados activos con sueldo configurado que aún no lo tengan
insert into public.fixed_expense_schedules (
  restaurant_id, employee_id, title, category, frequency, pay_rule_type, due_day, amount, is_active
)
select
  e.restaurant_id,
  e.id,
  'Sueldo · ' || e.name,
  'salary',
  'monthly',
  coalesce(e.pay_rule_type, 'fixed_day'),
  coalesce(e.pay_day, 5),
  coalesce(e.monthly_salary, 0),
  true
from public.employees e
where e.is_active = true
  and coalesce(e.monthly_salary, 0) > 0
  and not exists (
    select 1 from public.fixed_expense_schedules fs
     where fs.restaurant_id = e.restaurant_id and fs.employee_id = e.id
  );

-- 5) Actualizar pay_fixed_expense para propagar employee_id/employee_name,
--    pago desde caja (opcional) y detalle del recibo (receipt_meta)
drop function if exists public.pay_fixed_expense(uuid, text, date, numeric, uuid, text);
drop function if exists public.pay_fixed_expense(uuid, text, date, numeric, uuid, text, boolean, jsonb);

create or replace function public.pay_fixed_expense(
  p_schedule_id uuid,
  p_period_key text,
  p_expense_date date,
  p_amount numeric,
  p_method_id uuid default null,
  p_notes text default null,
  p_paid_from_cash_shift boolean default false,
  p_receipt_meta jsonb default null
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
  v_emp_name text;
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

  if s.employee_id is not null then
    select name into v_emp_name from public.employees where id = s.employee_id;
  end if;

  insert into public.cash_expenses (
    restaurant_id, expense_date, category, description, amount,
    method_id, employee_id, employee_name, notes,
    paid_from_cash_shift, schedule_id, period_key, receipt_meta
  ) values (
    s.restaurant_id, p_expense_date, s.category, s.title, v_amt,
    coalesce(p_method_id, s.method_id),
    s.employee_id,
    case when s.employee_id is not null then coalesce(v_emp_name, s.title) else null end,
    coalesce(v_notes, s.notes),
    coalesce(p_paid_from_cash_shift, false),
    s.id,
    p_period_key,
    p_receipt_meta
  ) returning id into v_id;

  return jsonb_build_object('ok', true, 'expense_id', v_id);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'already_paid');
end $$;

revoke all on function public.pay_fixed_expense(uuid, text, date, numeric, uuid, text, boolean, jsonb) from public, anon;
grant execute on function public.pay_fixed_expense(uuid, text, date, numeric, uuid, text, boolean, jsonb) to authenticated;
