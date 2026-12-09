-- =====================================================================
-- Fase 5: Registro de actividad (Audit Log inmutable, solo dueño/admin)
--   - Tabla append-only public.activity_logs (nadie puede editar ni borrar)
--   - Triggers automáticos en el servidor (no depende del navegador) para:
--       * Cancelaciones de pedidos (salón/QR/mostrador y delivery)
--       * Cambios de estado de cobro y cortesías
--       * Descuentos aplicados en cobros y cambios en reglas de descuento
--       * Borrado de gastos, ingresos y vencimientos fijos
--       * Apertura, cambio de turno, cierre definitivo, movimientos y rendiciones de caja
--       * Eliminación o cambios de sueldo/estado en empleados
--   - RPC activity_log_list con filtros por fecha, persona, tipo, categoría y alerta
-- Idempotente: se puede volver a ejecutar.
-- =====================================================================

-- 1) Tabla inmutable de registro de actividad
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  created_at timestamptz not null default now(),
  category text not null check (category in ('orders', 'payments', 'finance', 'cashbox', 'staff')),
  action text not null check (char_length(btrim(action)) between 1 and 60),
  severity text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  actor_user_id uuid null,
  actor_name text not null check (char_length(btrim(actor_name)) between 1 and 120),
  actor_role text not null default 'system' check (char_length(btrim(actor_role)) between 1 and 40),
  entity_type text not null check (char_length(btrim(entity_type)) between 1 and 50),
  entity_id uuid null,
  target_label text null check (target_label is null or char_length(target_label) <= 160),
  amount numeric(12,2) null,
  reason text null check (reason is null or char_length(reason) <= 500),
  before_data jsonb null,
  after_data jsonb null
);

create index if not exists activity_logs_rest_created_idx
  on public.activity_logs (restaurant_id, created_at desc);

create index if not exists activity_logs_rest_cat_created_idx
  on public.activity_logs (restaurant_id, category, created_at desc);

create index if not exists activity_logs_rest_action_created_idx
  on public.activity_logs (restaurant_id, action, created_at desc);

create index if not exists activity_logs_rest_sev_created_idx
  on public.activity_logs (restaurant_id, severity, created_at desc);

-- 2) RLS estricto: SOLO lectura para el dueño/admin del local; nadie puede insertar/editar/borrar desde la API
alter table public.activity_logs enable row level security;

drop policy if exists owner_select on public.activity_logs;
create policy owner_select on public.activity_logs
  for select to authenticated
  using (public.is_restaurant_manager(restaurant_id));

revoke all on public.activity_logs from public, anon, authenticated;
grant select on public.activity_logs to authenticated;

-- 3) Protección de inmutabilidad en la base: bloquea UPDATE y DELETE (excepto cascade si se elimina el local)
create schema if not exists private;

create or replace function private.prevent_activity_log_mutation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if TG_OP = 'DELETE' then
    -- Permitir únicamente el borrado en cascada cuando el restaurante completo ya fue eliminado
    if not exists (select 1 from public.restaurants r where r.id = old.restaurant_id) then
      return old;
    end if;
  end if;
  raise exception 'activity_logs_immutable';
end $$;

drop trigger if exists trg_activity_logs_immutable on public.activity_logs;
create trigger trg_activity_logs_immutable
  before update or delete on public.activity_logs
  for each row execute function private.prevent_activity_log_mutation();

-- 4) Resolución segura de quién ejecutó la acción (siempre desde JWT / DB, nunca del navegador)
create or replace function private.audit_resolve_actor(
  p_restaurant_id uuid,
  p_fallback text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_app jsonb := coalesce(auth.jwt() -> 'app_metadata', '{}'::jsonb);
  v_usr jsonb := coalesce(auth.jwt() -> 'user_metadata', '{}'::jsonb);
  v_is_staff boolean := coalesce(v_app ->> 'staff', '') = 'true';
  v_role text;
  v_name text;
  v_shift_cashier text;
begin
  if v_uid is null then
    return jsonb_build_object(
      'user_id', null,
      'role', case when lower(coalesce(p_fallback, '')) like '%sistema%' then 'system' else 'customer' end,
      'name', coalesce(nullif(left(btrim(coalesce(p_fallback, '')), 120), ''), 'Cliente')
    );
  end if;

  if v_is_staff then
    v_role := coalesce(nullif(btrim(v_app ->> 'role'), ''), 'staff');
    v_name := nullif(btrim(coalesce(v_app ->> 'name', '')), '');

    -- Si es caja y hay turno abierto por un cajero con PIN, usar el nombre real del cajero de turno
    if v_role = 'cashier' and (v_name is null or lower(v_name) in ('caja', 'cashier', 'caixa')) then
      select nullif(btrim(s.opened_by_name), '')
        into v_shift_cashier
        from public.cash_shifts s
       where s.restaurant_id = p_restaurant_id
         and s.closed_at is null
         and s.opened_by_cashier_id is not null
       limit 1;
      if v_shift_cashier is not null then
        v_name := v_shift_cashier;
      end if;
    end if;

    v_name := coalesce(
      v_name,
      nullif(btrim(coalesce(p_fallback, '')), ''),
      nullif(btrim(coalesce(v_usr ->> 'name', '')), ''),
      initcap(v_role)
    );
  else
    v_role := 'owner';
    v_name := coalesce(
      nullif(btrim(coalesce(v_app ->> 'name', '')), ''),
      nullif(btrim(coalesce(v_usr ->> 'name', '')), ''),
      (select nullif(btrim(p.name), '') from public.profiles p where p.id = v_uid limit 1),
      nullif(btrim(coalesce(auth.jwt() ->> 'email', '')), ''),
      nullif(btrim(coalesce(p_fallback, '')), ''),
      'Admin'
    );
  end if;

  return jsonb_build_object(
    'user_id', v_uid,
    'role', left(v_role, 40),
    'name', left(v_name, 120)
  );
end $$;

create or replace function private.audit_write(
  p_restaurant_id uuid,
  p_category text,
  p_action text,
  p_severity text,
  p_entity_type text,
  p_entity_id uuid,
  p_target_label text,
  p_amount numeric,
  p_reason text,
  p_before jsonb,
  p_after jsonb,
  p_actor_hint text default null,
  p_force_actor boolean default false
)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_actor jsonb;
  v_name text;
  v_role text;
  v_uid uuid;
begin
  if p_restaurant_id is null then return; end if;

  v_actor := private.audit_resolve_actor(p_restaurant_id, p_actor_hint);
  v_uid := nullif(v_actor ->> 'user_id', '')::uuid;
  v_role := coalesce(nullif(v_actor ->> 'role', ''), 'system');
  v_name := case
    when p_force_actor and nullif(btrim(coalesce(p_actor_hint, '')), '') is not null
      then left(btrim(p_actor_hint), 120)
    else coalesce(v_actor ->> 'name', 'Sistema')
  end;

  insert into public.activity_logs (
    restaurant_id, category, action, severity,
    actor_user_id, actor_name, actor_role,
    entity_type, entity_id, target_label,
    amount, reason, before_data, after_data
  ) values (
    p_restaurant_id,
    p_category,
    left(btrim(p_action), 60),
    case when p_severity in ('info', 'warning', 'critical') then p_severity else 'info' end,
    v_uid,
    v_name,
    v_role,
    left(btrim(p_entity_type), 50),
    p_entity_id,
    nullif(left(btrim(coalesce(p_target_label, '')), 160), ''),
    p_amount,
    nullif(left(btrim(coalesce(p_reason, '')), 500), ''),
    p_before,
    p_after
  );
exception when others then
  -- Un fallo en el log nunca debe bloquear la operación principal ni perder datos silenciosamente
  raise warning 'audit_write skipped: %', sqlerrm;
end $$;

-- =====================================================================
-- 5) Triggers automáticos en tablas críticas
-- =====================================================================

-- 5.1) Cancelación de pedidos delivery / retiro
create or replace function private.trg_audit_delivery_cancel()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_sev text;
  v_label text;
begin
  v_sev := case
    when old.status in ('preparing', 'ready_for_packing', 'ready_for_pickup', 'out_for_delivery', 'delivered')
      then 'critical'
    else 'warning'
  end;

  v_label := coalesce(
    nullif(btrim(coalesce(new._customer_name, '')), ''),
    'Delivery #' || upper(left(new.id::text, 6))
  );

  perform private.audit_write(
    new.restaurant_id,
    'orders',
    'order_cancelled',
    v_sev,
    'delivery_order',
    new.id,
    v_label,
    new.total_amount,
    null,
    jsonb_build_object(
      'status', old.status,
      'order_mode', old.order_mode,
      'total_amount', new.total_amount
    ),
    jsonb_build_object(
      'status', new.status
    ),
    null,
    false
  );
  return new;
end $$;

do $$ begin
  if to_regclass('public.delivery_orders') is not null then
    execute $trg$
      drop trigger if exists trg_audit_delivery_cancel on public.delivery_orders;
      create trigger trg_audit_delivery_cancel
        after update of status on public.delivery_orders
        for each row
        when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
        execute function private.trg_audit_delivery_cancel();
    $trg$;
  end if;
end $$;

-- 5.2) Cancelación de pedidos de salón / QR / mostrador
create or replace function private.trg_audit_order_cancel()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_sev text;
  v_label text;
begin
  -- Si proviene de un delivery ya cancelado, delivery_orders ya registró la cancelación
  if new.delivery_id is not null and exists (
    select 1 from public.delivery_orders d where d.id = new.delivery_id and d.status = 'cancelled'
  ) then
    return new;
  end if;

  v_sev := case
    when old.kitchen_status in ('cooking', 'ready', 'delivered') or old.status = 'delivered'
      then 'critical'
    else 'warning'
  end;

  v_label := case
    when upper(coalesce(new.table_number, '')) in ('MOSTRADOR', 'DELIVERY', 'RETIRO')
      then initcap(lower(new.table_number)) || coalesce(' · ' || nullif(btrim(new.group_name), ''), '')
    else 'Mesa ' || coalesce(nullif(btrim(new.table_number), ''), '-') || coalesce(' · ' || nullif(btrim(new.group_name), ''), '')
  end;

  perform private.audit_write(
    new.restaurant_id,
    'orders',
    'order_cancelled',
    v_sev,
    'order',
    new.id,
    v_label,
    new.total_amount,
    null,
    jsonb_build_object(
      'status', old.status,
      'kitchen_status', old.kitchen_status,
      'table_number', new.table_number,
      'source', new.source,
      'total_amount', new.total_amount
    ),
    jsonb_build_object(
      'status', new.status,
      'kitchen_status', new.kitchen_status
    ),
    null,
    false
  );
  return new;
end $$;

do $$ begin
  if to_regclass('public.orders') is not null then
    execute $trg$
      drop trigger if exists trg_audit_order_cancel on public.orders;
      create trigger trg_audit_order_cancel
        after update of status, kitchen_status on public.orders
        for each row
        when (
          (new.status = 'cancelled' or new.kitchen_status = 'cancelled')
          and not (old.status = 'cancelled' or old.kitchen_status = 'cancelled')
        )
        execute function private.trg_audit_order_cancel();
    $trg$;
  end if;
end $$;

-- 5.3) Cambios de estado de cobro, cortesías y descuentos en pagos
create or replace function private.trg_audit_payment_events()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_label text;
  v_action text;
  v_sev text;
  v_disc_amt numeric := 0;
  v_disc_pct numeric := 0;
  v_method_name text;
begin
  v_label := coalesce(nullif(btrim(new.table_number), ''), '-')
    || coalesce(' · ' || nullif(btrim(new.group_name), ''), '');

  if TG_OP = 'INSERT' then
    v_disc_amt := round(greatest(coalesce(new.amount, 0) - coalesce(new.final_amount, 0), 0), 2);
    v_disc_pct := coalesce(
      nullif(new.extra_discount_pct, 0),
      case when coalesce(new.amount, 0) > 0 and v_disc_amt > 0.01
        then round((v_disc_amt / new.amount) * 100, 1)
        else 0 end
    );

    if coalesce(new.extra_discount_pct, 0) > 0 or v_disc_amt > 0.01 then
      select name into v_method_name from public.payment_methods where id = new.method_id;
      v_sev := case when coalesce(v_disc_pct, 0) >= 20 or v_disc_amt >= 50 then 'critical' else 'warning' end;

      perform private.audit_write(
        new.restaurant_id,
        'payments',
        'discount_applied',
        v_sev,
        'payment',
        new.id,
        v_label,
        v_disc_amt,
        v_method_name,
        jsonb_build_object(
          'original_amount', new.amount,
          'extra_discount_pct', coalesce(new.extra_discount_pct, 0)
        ),
        jsonb_build_object(
          'final_amount', new.final_amount,
          'discount_amount', v_disc_amt,
          'discount_pct', v_disc_pct,
          'method', v_method_name
        ),
        nullif(btrim(coalesce(new.collected_by_name, '')), ''),
        false
      );
    end if;
    return new;
  end if;

  if TG_OP = 'UPDATE' and new.status is distinct from old.status then
    v_action := case when new.status = 'courtesy' then 'payment_courtesy' else 'payment_status_changed' end;
    v_sev := case
      when new.status in ('courtesy', 'not_paid') then 'critical'
      when new.status in ('cancelled', 'not_delivered', 'rejected') then 'warning'
      else 'info'
    end;

    perform private.audit_write(
      new.restaurant_id,
      'payments',
      v_action,
      v_sev,
      'payment',
      new.id,
      v_label,
      new.final_amount,
      new.status_reason,
      jsonb_build_object(
        'status', coalesce(old.status, 'paid'),
        'final_amount', old.final_amount
      ),
      jsonb_build_object(
        'status', new.status,
        'reason', new.status_reason
      ),
      nullif(btrim(coalesce(new.status_changed_by_name, '')), ''),
      false
    );
  end if;
  return new;
end $$;

do $$ begin
  if to_regclass('public.payments') is not null then
    execute $trg$
      drop trigger if exists trg_audit_payment_events on public.payments;
      create trigger trg_audit_payment_events
        after insert or update of status on public.payments
        for each row execute function private.trg_audit_payment_events();
    $trg$;
  end if;
end $$;

-- 5.4) Cambios en configuración de medios de pago / descuentos / recargos
create or replace function private.trg_audit_payment_method()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_rid uuid := coalesce(new.restaurant_id, old.restaurant_id);
begin
  if TG_OP = 'UPDATE'
     and old.name is not distinct from new.name
     and old.kind is not distinct from new.kind
     and old.modifier_type is not distinct from new.modifier_type
     and old.modifier_value is not distinct from new.modifier_value
     and old.is_active is not distinct from new.is_active then
    return new;
  end if;

  perform private.audit_write(
    v_rid,
    'payments',
    'discount_config_changed',
    case when TG_OP = 'DELETE' then 'warning' else 'info' end,
    'payment_method',
    coalesce(new.id, old.id),
    coalesce(new.name, old.name),
    coalesce(new.modifier_value, old.modifier_value),
    null,
    case when TG_OP in ('UPDATE', 'DELETE') then jsonb_build_object(
      'name', old.name, 'kind', old.kind, 'modifier_type', old.modifier_type,
      'modifier_value', old.modifier_value, 'is_active', old.is_active
    ) else null end,
    case when TG_OP in ('INSERT', 'UPDATE') then jsonb_build_object(
      'name', new.name, 'kind', new.kind, 'modifier_type', new.modifier_type,
      'modifier_value', new.modifier_value, 'is_active', new.is_active
    ) else null end,
    null,
    false
  );
  return coalesce(new, old);
end $$;

do $$ begin
  if to_regclass('public.payment_methods') is not null then
    execute $trg$
      drop trigger if exists trg_audit_payment_method on public.payment_methods;
      create trigger trg_audit_payment_method
        after insert or update or delete on public.payment_methods
        for each row execute function private.trg_audit_payment_method();
    $trg$;
  end if;
end $$;

-- 5.5) Borrado de gastos, ingresos y vencimientos de gastos fijos
create or replace function private.trg_audit_expense_deleted()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  perform private.audit_write(
    old.restaurant_id,
    'finance',
    'expense_deleted',
    'critical',
    'cash_expense',
    old.id,
    coalesce(nullif(btrim(old.description), ''), old.employee_name, old.category),
    old.amount,
    old.notes,
    jsonb_build_object(
      'expense_date', old.expense_date,
      'category', old.category,
      'amount', old.amount,
      'description', old.description,
      'employee_name', old.employee_name,
      'paid_from_cash_shift', old.paid_from_cash_shift
    ),
    null,
    null,
    false
  );
  return old;
end $$;

do $$ begin
  if to_regclass('public.cash_expenses') is not null then
    execute $trg$
      drop trigger if exists trg_audit_expense_deleted on public.cash_expenses;
      create trigger trg_audit_expense_deleted
        after delete on public.cash_expenses
        for each row execute function private.trg_audit_expense_deleted();
    $trg$;
  end if;
end $$;

create or replace function private.trg_audit_income_deleted()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  perform private.audit_write(
    old.restaurant_id,
    'finance',
    'income_deleted',
    'critical',
    'cash_income',
    old.id,
    coalesce(nullif(btrim(old.description), ''), old.kind || ' (' || old.channel || ')'),
    old.amount,
    null,
    jsonb_build_object(
      'occurred_at', old.occurred_at,
      'kind', old.kind,
      'channel', old.channel,
      'amount', old.amount,
      'description', old.description
    ),
    null,
    null,
    false
  );
  return old;
end $$;

do $$ begin
  if to_regclass('public.cash_incomes') is not null then
    execute $trg$
      drop trigger if exists trg_audit_income_deleted on public.cash_incomes;
      create trigger trg_audit_income_deleted
        after delete on public.cash_incomes
        for each row execute function private.trg_audit_income_deleted();
    $trg$;
  end if;
end $$;

create or replace function private.trg_audit_fixed_schedule_deleted()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  perform private.audit_write(
    old.restaurant_id,
    'finance',
    'fixed_expense_deleted',
    'warning',
    'fixed_expense_schedule',
    old.id,
    old.title,
    old.amount,
    old.notes,
    jsonb_build_object(
      'title', old.title,
      'category', old.category,
      'frequency', old.frequency,
      'due_day', old.due_day,
      'amount', old.amount
    ),
    null,
    null,
    false
  );
  return old;
end $$;

do $$ begin
  if to_regclass('public.fixed_expense_schedules') is not null then
    execute $trg$
      drop trigger if exists trg_audit_fixed_schedule_deleted on public.fixed_expense_schedules;
      create trigger trg_audit_fixed_schedule_deleted
        after delete on public.fixed_expense_schedules
        for each row execute function private.trg_audit_fixed_schedule_deleted();
    $trg$;
  end if;
end $$;

-- 5.6) Caja: apertura, cierre definitivo, cambio de turno, retiros/ingresos y rendición de repartidor
-- Usamos CONSTRAINT TRIGGER DEFERRABLE INITIALLY DEFERRED en cash_shifts para distinguir cierre vs cambio de turno
create or replace function private.trg_audit_cash_shift_deferred()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_sev text;
begin
  if TG_OP = 'INSERT' then
    -- Si fue creado por un cambio de turno, cash_handovers ya lo registra
    if exists (select 1 from public.cash_handovers h where h.to_shift_id = new.id) then
      return null;
    end if;
    perform private.audit_write(
      new.restaurant_id,
      'cashbox',
      'shift_opened',
      'info',
      'cash_shift',
      new.id,
      coalesce(nullif(btrim(new.opened_by_name), ''), 'Caja'),
      new.opening_amount,
      null,
      null,
      jsonb_build_object(
        'opening_amount', new.opening_amount,
        'opened_by', new.opened_by_name
      ),
      nullif(btrim(coalesce(new.opened_by_name, '')), ''),
      true
    );
    return null;
  end if;

  if TG_OP = 'UPDATE' and old.closed_at is null and new.closed_at is not null then
    -- Si cerró por traspaso a otro cajero, cash_handovers ya lo registra
    if exists (select 1 from public.cash_handovers h where h.from_shift_id = new.id) then
      return null;
    end if;

    v_sev := case when coalesce(new.difference, 0) <> 0 then 'critical' else 'info' end;
    perform private.audit_write(
      new.restaurant_id,
      'cashbox',
      'shift_closed',
      v_sev,
      'cash_shift',
      new.id,
      coalesce(nullif(btrim(new.closed_by_name), ''), nullif(btrim(new.opened_by_name), ''), 'Caja'),
      new.counted_cash,
      new.close_notes,
      jsonb_build_object(
        'opening_amount', new.opening_amount,
        'expected_cash', new.expected_cash
      ),
      jsonb_build_object(
        'counted_cash', new.counted_cash,
        'difference', new.difference,
        'closed_by', new.closed_by_name
      ),
      nullif(btrim(coalesce(new.closed_by_name, '')), ''),
      true
    );
  end if;
  return null;
end $$;

do $$ begin
  if to_regclass('public.cash_shifts') is not null then
    execute $trg$
      drop trigger if exists trg_audit_cash_shift_opened on public.cash_shifts;
      create constraint trigger trg_audit_cash_shift_opened
        after insert on public.cash_shifts
        deferrable initially deferred
        for each row execute function private.trg_audit_cash_shift_deferred();

      drop trigger if exists trg_audit_cash_shift_closed on public.cash_shifts;
      create constraint trigger trg_audit_cash_shift_closed
        after update of closed_at on public.cash_shifts
        deferrable initially deferred
        for each row execute function private.trg_audit_cash_shift_deferred();
    $trg$;
  end if;
end $$;

create or replace function private.trg_audit_cash_handover()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_sev text;
  v_label text;
begin
  v_sev := case when (not new.agreed) or coalesce(new.difference, 0) <> 0 then 'critical' else 'info' end;
  v_label := coalesce(nullif(btrim(new.outgoing_name), ''), '—') || ' → ' || coalesce(nullif(btrim(new.incoming_name), ''), '?');

  perform private.audit_write(
    new.restaurant_id,
    'cashbox',
    'shift_handover',
    v_sev,
    'cash_handover',
    new.id,
    v_label,
    new.counted_cash,
    new.comment,
    jsonb_build_object(
      'outgoing', new.outgoing_name,
      'expected_cash', new.expected_cash
    ),
    jsonb_build_object(
      'incoming', new.incoming_name,
      'counted_cash', new.counted_cash,
      'difference', new.difference,
      'agreed', new.agreed
    ),
    coalesce(nullif(btrim(new.outgoing_name), ''), nullif(btrim(new.incoming_name), '')),
    true
  );
  return new;
end $$;

do $$ begin
  if to_regclass('public.cash_handovers') is not null then
    execute $trg$
      drop trigger if exists trg_audit_cash_handover on public.cash_handovers;
      create trigger trg_audit_cash_handover
        after insert on public.cash_handovers
        for each row execute function private.trg_audit_cash_handover();
    $trg$;
  end if;
end $$;

create or replace function private.trg_audit_cash_movement()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  perform private.audit_write(
    new.restaurant_id,
    'cashbox',
    case when new.kind = 'withdrawal' then 'cash_withdrawal' else 'cash_deposit' end,
    case when new.kind = 'withdrawal' then 'warning' else 'info' end,
    'cash_movement',
    new.id,
    new.reason,
    new.amount,
    new.reason,
    null,
    jsonb_build_object(
      'kind', new.kind,
      'amount', new.amount,
      'reason', new.reason
    ),
    nullif(btrim(coalesce(new.created_by_name, '')), ''),
    true
  );
  return new;
end $$;

do $$ begin
  if to_regclass('public.cash_movements') is not null then
    execute $trg$
      drop trigger if exists trg_audit_cash_movement on public.cash_movements;
      create trigger trg_audit_cash_movement
        after insert on public.cash_movements
        for each row execute function private.trg_audit_cash_movement();
    $trg$;
  end if;
end $$;

create or replace function private.trg_audit_driver_settlement()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_sev text;
begin
  v_sev := case when coalesce(new.difference, 0) <> 0 then 'critical' else 'info' end;
  perform private.audit_write(
    new.restaurant_id,
    'cashbox',
    'driver_settlement',
    v_sev,
    'cash_driver_settlement',
    new.id,
    new.driver_name,
    new.handed_amount,
    new.notes,
    jsonb_build_object(
      'expected_amount', new.expected_amount,
      'orders_count', new.orders_count
    ),
    jsonb_build_object(
      'handed_amount', new.handed_amount,
      'difference', new.difference
    ),
    nullif(btrim(coalesce(new.created_by_name, '')), ''),
    true
  );
  return new;
end $$;

do $$ begin
  if to_regclass('public.cash_driver_settlements') is not null then
    execute $trg$
      drop trigger if exists trg_audit_driver_settlement on public.cash_driver_settlements;
      create trigger trg_audit_driver_settlement
        after insert on public.cash_driver_settlements
        for each row execute function private.trg_audit_driver_settlement();
    $trg$;
  end if;
end $$;

-- 5.7) Empleados: eliminación o cambio de sueldo/estado
create or replace function private.trg_audit_employee_changes()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if TG_OP = 'DELETE' then
    perform private.audit_write(
      old.restaurant_id,
      'staff',
      'employee_deleted',
      'critical',
      'employee',
      old.id,
      old.name,
      old.monthly_salary,
      null,
      jsonb_build_object(
        'name', old.name,
        'position', old.position,
        'monthly_salary', old.monthly_salary,
        'is_active', old.is_active
      ),
      null,
      null,
      false
    );
    return old;
  end if;

  if TG_OP = 'UPDATE' and (
    old.monthly_salary is distinct from new.monthly_salary
    or old.is_active is distinct from new.is_active
  ) then
    perform private.audit_write(
      new.restaurant_id,
      'staff',
      'employee_updated',
      'warning',
      'employee',
      new.id,
      new.name,
      new.monthly_salary,
      null,
      jsonb_build_object(
        'monthly_salary', old.monthly_salary,
        'is_active', old.is_active
      ),
      jsonb_build_object(
        'monthly_salary', new.monthly_salary,
        'is_active', new.is_active
      ),
      null,
      false
    );
  end if;
  return new;
end $$;

do $$ begin
  if to_regclass('public.employees') is not null then
    execute $trg$
      drop trigger if exists trg_audit_employee_changes on public.employees;
      create trigger trg_audit_employee_changes
        after update or delete on public.employees
        for each row execute function private.trg_audit_employee_changes();
    $trg$;
  end if;
end $$;

-- =====================================================================
-- 6) RPC segura de consulta para dueño/admin
-- =====================================================================
create or replace function public.activity_log_list(
  p_restaurant_id uuid,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_category text default null,
  p_action text default null,
  p_actor text default null,
  p_severity text default null,
  p_limit int default 200
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lim int := least(greatest(coalesce(p_limit, 200), 1), 500);
  v_cat text := nullif(btrim(coalesce(p_category, '')), '');
  v_act text := nullif(btrim(coalesce(p_action, '')), '');
  v_actor text := nullif(btrim(coalesce(p_actor, '')), '');
  v_sev text := nullif(btrim(coalesce(p_severity, '')), '');
  v_rows jsonb;
  v_actors jsonb;
  v_critical_count int := 0;
begin
  if not public.is_restaurant_manager(p_restaurant_id) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc), '[]'::jsonb)
    into v_rows
    from (
      select a.id, a.created_at, a.category, a.action, a.severity,
             a.actor_name, a.actor_role, a.entity_type, a.entity_id,
             a.target_label, a.amount, a.reason, a.before_data, a.after_data
        from public.activity_logs a
       where a.restaurant_id = p_restaurant_id
         and (p_from is null or a.created_at >= p_from)
         and (p_to is null or a.created_at <= p_to)
         and (v_cat is null or a.category = v_cat)
         and (v_act is null or a.action = v_act)
         and (v_actor is null or a.actor_name = v_actor)
         and (v_sev is null or a.severity = v_sev)
       order by a.created_at desc
       limit v_lim
    ) q;

  select coalesce(jsonb_agg(actor_name order by actor_name), '[]'::jsonb)
    into v_actors
    from (
      select distinct a.actor_name
        from public.activity_logs a
       where a.restaurant_id = p_restaurant_id
         and a.created_at >= now() - interval '90 days'
    ) d;

  select count(*)
    into v_critical_count
    from public.activity_logs a
   where a.restaurant_id = p_restaurant_id
     and a.severity = 'critical'
     and (p_from is null or a.created_at >= p_from)
     and (p_to is null or a.created_at <= p_to);

  return jsonb_build_object(
    'ok', true,
    'rows', v_rows,
    'actors', v_actors,
    'critical_count', v_critical_count
  );
end $$;

revoke all on function public.activity_log_list(uuid, timestamptz, timestamptz, text, text, text, text, int) from public, anon;
grant execute on function public.activity_log_list(uuid, timestamptz, timestamptz, text, text, text, text, int) to authenticated;

notify pgrst, 'reload schema';
