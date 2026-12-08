-- =====================================================================
-- Modalidad de pago y comisión por repartidor (delivery_drivers)
--   - pay_type: 'salary' (a sueldo), 'fixed' (monto fijo por pedido),
--               'percent' (% por pedido)
--   - commission_value: monto fijo ($) o porcentaje (%) según pay_type
-- Idempotente: se puede volver a ejecutar sin afectar datos previos.
-- =====================================================================

alter table public.delivery_drivers
  add column if not exists pay_type text not null default 'salary',
  add column if not exists commission_value numeric(12,2) not null default 0;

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
end $$;
