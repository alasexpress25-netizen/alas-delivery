-- =====================================================================
-- Fase 3.1b - Tipos de método de pago predeterminados
-- Reemplaza la detección de "efectivo" por nombre (regex) por un tipo fijo (kind).
--  - Cada método de pago tiene un tipo de una lista cerrada.
--  - is_cash se calcula SIEMPRE desde el tipo (kind = 'cash'); no se edita a mano.
--  - El nombre sigue siendo texto de visualización, pero ya no decide nada.
-- Corre DESPUÉS de caja_turnos_base.sql. Idempotente.
-- =====================================================================

-- Tipos permitidos: cash, card_debit, card_credit, transfer, pix, mercado_pago, other
alter table public.payment_methods add column if not exists kind text;

-- Sugiere el tipo a partir del nombre. Solo se usa para datos viejos y para
-- inserciones que no mandan tipo (seeds, pantallas sin actualizar).
create or replace function public.payment_kind_from_name(p_name text)
returns text language sql immutable set search_path = public as $$
  select case
    when p_name ~* '^\s*(efectivo|dinheiro|cash)(\s|$)'      then 'cash'
    when p_name ~* 'd[eé]bit'                                 then 'card_debit'
    when p_name ~* 'cr[eé]dit'                                then 'card_credit'
    when p_name ~* 'transfer'                                 then 'transfer'
    when p_name ~* '(^|[^a-z])pix([^a-z]|$)'                  then 'pix'
    when p_name ~* 'mercado'                                  then 'mercado_pago'
    else 'other'
  end
$$;

-- Datos existentes
update public.payment_methods
   set kind = public.payment_kind_from_name(name)
 where kind is null;

alter table public.payment_methods alter column kind set not null;

alter table public.payment_methods drop constraint if exists payment_methods_kind_check;
alter table public.payment_methods add constraint payment_methods_kind_check
  check (kind in ('cash', 'card_debit', 'card_credit', 'transfer', 'pix', 'mercado_pago', 'other'));

-- Trigger nuevo: completa el tipo si falta y deja is_cash coherente con el tipo.
drop trigger if exists trg_payment_method_default_cash on public.payment_methods;
drop function if exists public.payment_method_default_cash();

create or replace function public.payment_method_sync_kind()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.kind is null then
    new.kind := public.payment_kind_from_name(new.name);
  end if;
  new.is_cash := (new.kind = 'cash');
  return new;
end $$;

drop trigger if exists trg_payment_method_sync_kind on public.payment_methods;
create trigger trg_payment_method_sync_kind before insert or update on public.payment_methods
  for each row execute function public.payment_method_sync_kind();

-- Alinea los is_cash ya guardados con el tipo
update public.payment_methods set is_cash = (kind = 'cash') where is_cash is distinct from (kind = 'cash');

-- Control: métodos que quedaron como "other" (revisar y corregir el tipo desde el panel)
-- select restaurant_id, name, kind, is_cash from public.payment_methods where is_active order by restaurant_id, name;
