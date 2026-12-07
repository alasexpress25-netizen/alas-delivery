-- =====================================================================
-- Fase 3.3 + 3.5 + 3.6:
--   - 3.3: Gastos pagados en efectivo desde la caja (descuentan del turno abierto)
--          + permiso para que el cajero cargue gastos e ingresos manuales
--   - 3.5: Cierre definitivo de turno (fin del día, sin traspaso a otro cajero)
--   - 3.6: Historial y detalle de turnos cerrados
--   - Notificaciones: asegura tipo 'cash_difference' y devuelve notification_id
-- Idempotente: se puede volver a ejecutar.
-- =====================================================================

-- 1) Asegurar que 'cash_difference' esté permitido en notifications_type_check
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type = any (array[
  'order','call','payment','alert','new_order','notif_order_ready','call_waiter','request_bill',
  'order_delivered','promotional','helper_took','payment_request','stock_movement','stock_low',
  'cash_difference'
]));

-- 2) Gastos pagados en efectivo desde la caja (ligados al turno abierto)
alter table public.cash_expenses
  add column if not exists paid_from_cash_shift boolean not null default false,
  add column if not exists shift_id uuid null references public.cash_shifts(id) on delete set null;

create index if not exists cash_expenses_shift_idx
  on public.cash_expenses (shift_id)
  where paid_from_cash_shift = true;

create or replace function public.cash_expense_link_shift()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_shift uuid;
begin
  if coalesce(new.paid_from_cash_shift, false) then
    select id into v_shift
      from public.cash_shifts
     where restaurant_id = new.restaurant_id and closed_at is null
     for update;
    if v_shift is null then
      raise exception 'no_open_shift';
    end if;
    new.shift_id := v_shift;
    if new.method_id is null then
      select id into new.method_id
        from public.payment_methods
       where restaurant_id = new.restaurant_id and is_cash = true and is_active = true
       order by created_at
       limit 1;
    end if;
  else
    new.shift_id := null;
  end if;
  return new;
end $$;

drop trigger if exists trg_cash_expense_link_shift on public.cash_expenses;
create trigger trg_cash_expense_link_shift
  before insert on public.cash_expenses
  for each row execute function public.cash_expense_link_shift();

-- 3) RLS: habilitar al cajero a ver y cargar gastos e ingresos manuales (borrar/editar queda solo para dueño/admin)
drop policy if exists cashier_select on public.cash_expenses;
create policy cashier_select on public.cash_expenses for select to authenticated
  using (public.staff_has(restaurant_id, array['cashier']));

drop policy if exists cashier_insert on public.cash_expenses;
create policy cashier_insert on public.cash_expenses for insert to authenticated
  with check (public.staff_has(restaurant_id, array['cashier']));

drop policy if exists cashier_select on public.cash_incomes;
create policy cashier_select on public.cash_incomes for select to authenticated
  using (public.staff_has(restaurant_id, array['cashier']));

drop policy if exists cashier_insert on public.cash_incomes;
create policy cashier_insert on public.cash_incomes for insert to authenticated
  with check (public.staff_has(restaurant_id, array['cashier']));

-- 4) Actualizar cálculo de totales del turno para descontar gastos pagados desde la caja
create or replace function private.cash_shift_totals(p_shift uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'private' as $$
declare
  s public.cash_shifts%rowtype;
  v_end timestamptz;
  v_salon numeric := 0; v_delivery numeric := 0; v_counter numeric := 0; v_other numeric := 0;
  v_dep numeric := 0; v_wd numeric := 0; v_exp numeric := 0;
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

  return jsonb_build_object(
    'opening', s.opening_amount,
    'cash_salon', v_salon, 'cash_delivery', v_delivery, 'cash_counter', v_counter,
    'cash_sales', v_salon + v_delivery + v_counter,
    'other_methods', v_other,
    'deposits', v_dep, 'withdrawals', v_wd,
    'cash_expenses', v_exp,
    'expected', round(s.opening_amount + v_salon + v_delivery + v_counter + v_dep - v_wd - v_exp, 2)
  );
end $$;

-- 5) Actualizar cash_shift_summary para incluir los gastos pagados desde la caja del turno abierto
create or replace function public.cash_shift_summary(p_restaurant_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'private' as $$
declare s public.cash_shifts%rowtype; v_pay jsonb; v_mov jsonb; v_exp jsonb;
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

  return jsonb_build_object(
    'ok', true,
    'shift', to_jsonb(s),
    'payments', v_pay,
    'movements', v_mov,
    'cash_expenses', v_exp,
    'totals', private.cash_shift_totals(s.id)
  );
end $$;

-- 6) Actualizar cash_handover para devolver notification_id cuando corresponde
create or replace function public.cash_handover(
  p_restaurant_id uuid, p_incoming_cashier_id uuid, p_pin text, p_counted numeric, p_agreed boolean, p_comment text
)
returns jsonb language plpgsql security definer set search_path to 'public', 'private' as $$
declare s public.cash_shifts%rowtype; v_chk text; v_name text; v_tot jsonb; v_exp numeric; v_diff numeric;
        v_comment text := nullif(btrim(coalesce(p_comment, '')), ''); v_new uuid; v_now timestamptz := now();
        v_notif_id uuid := null;
begin
  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden'); end if;
  if p_counted is null or p_counted < -999999999 or p_counted > 999999999 then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount'); end if;
  if p_agreed is null then return jsonb_build_object('ok', false, 'code', 'invalid_agreed'); end if;
  if not p_agreed and (v_comment is null or char_length(v_comment) < 3) then
    return jsonb_build_object('ok', false, 'code', 'comment_required'); end if;
  if v_comment is not null and char_length(v_comment) > 500 then
    return jsonb_build_object('ok', false, 'code', 'comment_too_long'); end if;

  v_chk := private.cashier_check_pin(p_restaurant_id, p_incoming_cashier_id, p_pin);
  if v_chk <> 'ok' then return jsonb_build_object('ok', false, 'code', 'pin_' || v_chk); end if;
  select name into v_name from public.cashiers where id = p_incoming_cashier_id;

  select * into s from public.cash_shifts where restaurant_id = p_restaurant_id and closed_at is null for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'no_open_shift'); end if;

  v_tot := private.cash_shift_totals(s.id);
  v_exp := (v_tot ->> 'expected')::numeric;
  v_diff := round(p_counted, 2) - v_exp;

  update public.cash_shifts
     set closed_at = v_now, closed_by_name = v_name, expected_cash = v_exp,
         counted_cash = round(p_counted, 2), difference = v_diff, close_notes = v_comment
   where id = s.id;

  insert into public.cash_shifts (restaurant_id, opened_at, opening_amount, opened_by_name, opened_by_cashier_id)
  values (p_restaurant_id, v_now, greatest(round(p_counted, 2), 0), v_name, p_incoming_cashier_id) returning id into v_new;

  insert into public.cash_handovers (restaurant_id, from_shift_id, to_shift_id, outgoing_name, incoming_cashier_id,
                                     incoming_name, expected_cash, counted_cash, difference, agreed, comment)
  values (p_restaurant_id, s.id, v_new, s.opened_by_name, p_incoming_cashier_id, v_name,
          v_exp, round(p_counted, 2), v_diff, p_agreed, v_comment);

  -- Aviso a caja y dueño solo si hay diferencia o no hubo acuerdo (un traspaso exacto y conforme no avisa)
  if v_diff <> 0 or not p_agreed then
    begin
      insert into public.notifications (restaurant_id, table_number, type, status, group_name, message)
      values (
        p_restaurant_id, 'CAJA', 'cash_difference', 'sent', 'Caja',
        'Diferencia de caja: ' || case when v_diff > 0 then '+' else '' end || trim_scale(v_diff)::text
          || ' · ' || coalesce(nullif(btrim(s.opened_by_name), ''), '—') || ' → ' || coalesce(v_name, '?')
          || case when p_agreed then '' else ' · no conforme' end
          || coalesce(' · "' || left(v_comment, 120) || '"', '')
      ) returning id into v_notif_id;
    exception when others then v_notif_id := null;
    end;
  end if;

  return jsonb_build_object(
    'ok', true, 'expected', v_exp, 'counted', round(p_counted, 2),
    'difference', v_diff, 'agreed', p_agreed, 'shift_id', v_new, 'notification_id', v_notif_id
  );
end $$;

-- 7) Fase 3.5: Cierre definitivo del turno (fin del día, queda la caja cerrada sin abrir otro turno)
create or replace function public.cash_close_shift(
  p_restaurant_id uuid, p_counted numeric, p_notes text default null
)
returns jsonb language plpgsql security definer set search_path to 'public', 'private' as $$
declare
  s public.cash_shifts%rowtype;
  v_tot jsonb;
  v_exp numeric;
  v_diff numeric;
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_by text;
  v_notif_id uuid := null;
begin
  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_counted is null or p_counted < -999999999 or p_counted > 999999999 then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount');
  end if;
  if v_notes is not null and char_length(v_notes) > 500 then
    return jsonb_build_object('ok', false, 'code', 'comment_too_long');
  end if;

  select * into s from public.cash_shifts
   where restaurant_id = p_restaurant_id and closed_at is null for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_open_shift');
  end if;

  v_tot := private.cash_shift_totals(s.id);
  v_exp := (v_tot ->> 'expected')::numeric;
  v_diff := round(p_counted, 2) - v_exp;
  v_by := case
    when s.opened_by_cashier_id is not null and public.staff_has(p_restaurant_id, array['cashier'])
      then coalesce(nullif(btrim(s.opened_by_name), ''), public.cash_actor_name())
    else public.cash_actor_name()
  end;

  update public.cash_shifts
     set closed_at = now(),
         closed_by_name = v_by,
         expected_cash = v_exp,
         counted_cash = round(p_counted, 2),
         difference = v_diff,
         close_notes = v_notes
   where id = s.id;

  if v_diff <> 0 then
    begin
      insert into public.notifications (restaurant_id, table_number, type, status, group_name, message)
      values (
        p_restaurant_id, 'CAJA', 'cash_difference', 'sent', 'Caja',
        'Cierre de caja con diferencia: ' || case when v_diff > 0 then '+' else '' end || trim_scale(v_diff)::text
          || ' · ' || coalesce(v_by, '—')
          || coalesce(' · "' || left(v_notes, 120) || '"', '')
      ) returning id into v_notif_id;
    exception when others then v_notif_id := null;
    end;
  end if;

  return jsonb_build_object(
    'ok', true, 'shift_id', s.id, 'expected', v_exp, 'counted', round(p_counted, 2),
    'difference', v_diff, 'notification_id', v_notif_id
  );
end $$;

revoke all on function public.cash_close_shift(uuid, numeric, text) from public, anon;
grant execute on function public.cash_close_shift(uuid, numeric, text) to authenticated;

-- 8) Fase 3.6: Historial de turnos cerrados y detalle completo de cada turno
create or replace function public.cash_shift_history(p_restaurant_id uuid, p_limit int default 30)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_lim int := least(greatest(coalesce(p_limit, 30), 1), 100);
        v_rows jsonb;
begin
  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'opened_at', s.opened_at,
    'opened_by_name', s.opened_by_name,
    'opening_amount', s.opening_amount,
    'closed_at', s.closed_at,
    'closed_by_name', s.closed_by_name,
    'expected_cash', s.expected_cash,
    'counted_cash', s.counted_cash,
    'difference', s.difference,
    'close_notes', s.close_notes,
    'handover_agreed', h.agreed,
    'handover_incoming', h.incoming_name,
    'handover_comment', h.comment
  ) order by s.closed_at desc nulls first), '[]'::jsonb)
    into v_rows
    from (
      select * from public.cash_shifts
       where restaurant_id = p_restaurant_id and closed_at is not null
       order by closed_at desc
       limit v_lim
    ) s
    left join public.cash_handovers h on h.from_shift_id = s.id;

  return jsonb_build_object('ok', true, 'shifts', v_rows);
end $$;

revoke all on function public.cash_shift_history(uuid, int) from public, anon;
grant execute on function public.cash_shift_history(uuid, int) to authenticated;

create or replace function public.cash_shift_detail(p_shift_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'private' as $$
declare
  s public.cash_shifts%rowtype;
  v_end timestamptz;
  v_pay jsonb;
  v_mov jsonb;
  v_exp jsonb;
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

  select to_jsonb(h) into v_ho from public.cash_handovers h where h.from_shift_id = s.id limit 1;

  return jsonb_build_object(
    'ok', true,
    'shift', to_jsonb(s),
    'payments', v_pay,
    'movements', v_mov,
    'cash_expenses', v_exp,
    'handover', v_ho,
    'totals', private.cash_shift_totals(s.id)
  );
end $$;

revoke all on function public.cash_shift_detail(uuid) from public, anon;
grant execute on function public.cash_shift_detail(uuid) to authenticated;
