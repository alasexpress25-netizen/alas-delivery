-- =====================================================================
-- Seguridad y Auditoría de Cajeros y PIN
--   - Exige PIN personal (Administrador o Cajero) para ingresar al popup
--     de "Cajeros y PIN" y valida cada cambio en el servidor:
--       * Administrador (con su PIN de admin): puede crear cajeros,
--         activar/desactivar y definir o cambiar el PIN de cualquiera.
--       * Cajero (con su PIN personal): solo ve su propio perfil y solo
--         puede cambiar su propio PIN.
--   - Registra cada cambio de PIN, alta o cambio de estado de cajero en
--     public.activity_logs (nunca guarda dígitos del PIN).
--   - Bloquea mutaciones directas sin PIN en public.cashiers y set_cashier_pin.
-- Idempotente: se puede volver a ejecutar.
-- =====================================================================

create schema if not exists private;

-- 1) Tabla de control de intentos fallidos para verificación de PIN admin desde caja
create table if not exists private.cashier_gate_attempts (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  scope text not null,
  fails int not null default 0,
  locked_until timestamptz null,
  updated_at timestamptz not null default now(),
  primary key (restaurant_id, scope)
);

revoke all on table private.cashier_gate_attempts from public, anon, authenticated;

-- 2) Helper interno: nombre del administrador que realiza la acción
create or replace function private.cashier_actor_admin_name(p_restaurant_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
begin
  if v_uid is not null and public.is_restaurant_manager(p_restaurant_id) then
    select coalesce(
      nullif(btrim(coalesce(auth.jwt() -> 'app_metadata' ->> 'name', '')), ''),
      nullif(btrim(coalesce(auth.jwt() -> 'user_metadata' ->> 'name', '')), ''),
      (select nullif(btrim(p.name), '') from public.profiles p where p.id = v_uid limit 1),
      nullif(btrim(coalesce(auth.jwt() ->> 'email', '')), ''),
      'Admin'
    ) into v_name;
    return left(coalesce(v_name, 'Admin'), 120);
  end if;

  select nullif(btrim(p.name), '')
    into v_name
    from public.restaurants r
    join public.profiles p on p.id = r.owner_id
   where r.id = p_restaurant_id
   limit 1;

  return left(coalesce(v_name, 'Admin'), 120);
end $$;

revoke execute on function private.cashier_actor_admin_name(uuid) from public, anon, authenticated;

-- 3) Helper interno: verificar PIN de administrador en servidor (con bloqueo 15 min)
create or replace function private.cashier_gate_verify_admin(
  p_restaurant_id uuid,
  p_pin text
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_pin text := btrim(coalesce(p_pin, ''));
  v_res jsonb;
  v_reason text;
  v_att private.cashier_gate_attempts%rowtype;
  v_hash_col text;
  v_role_col text;
  v_hash text;
  v_match boolean := false;
  v_fails int;
begin
  if p_restaurant_id is null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  -- Caso A: sesión de dueño / administrador (usa directamente verify_owner_pin nativo)
  if public.is_restaurant_manager(p_restaurant_id) then
    if v_pin = '' then
      return jsonb_build_object('ok', false, 'code', 'pin_wrong');
    end if;

    v_res := public.verify_owner_pin(v_pin);
    if coalesce((v_res ->> 'ok')::boolean, false) then
      return jsonb_build_object(
        'ok', true,
        'mode', 'admin',
        'actor_name', private.cashier_actor_admin_name(p_restaurant_id)
      );
    end if;

    v_reason := coalesce(v_res ->> 'reason', 'wrong');
    if v_reason = 'not_set' then
      return jsonb_build_object('ok', false, 'code', 'admin_pin_not_set');
    elsif v_reason = 'locked' then
      return jsonb_build_object('ok', false, 'code', 'pin_locked');
    else
      return jsonb_build_object('ok', false, 'code', 'pin_wrong');
    end if;
  end if;

  -- Caso B: sesión de caja (un administrador se autentica con su PIN en la terminal de caja)
  select * into v_att
    from private.cashier_gate_attempts
   where restaurant_id = p_restaurant_id and scope = 'admin_pin'
   for update;

  if found and v_att.locked_until is not null and v_att.locked_until > now() then
    return jsonb_build_object('ok', false, 'code', 'pin_locked');
  end if;

  if to_regclass('private.staff_pins') is null then
    return jsonb_build_object('ok', false, 'code', 'admin_pin_not_set');
  end if;

  select column_name into v_role_col
    from information_schema.columns
   where table_schema = 'private'
     and table_name = 'staff_pins'
     and column_name in ('role', 'staff_role')
   order by case column_name when 'role' then 1 else 2 end
   limit 1;

  select column_name into v_hash_col
    from information_schema.columns
   where table_schema = 'private'
     and table_name = 'staff_pins'
     and column_name in ('pin_hash', 'hash', 'code_hash', 'secret', 'pin')
   order by case column_name
     when 'pin_hash' then 1
     when 'hash' then 2
     when 'code_hash' then 3
     when 'secret' then 4
     else 5 end
   limit 1;

  if v_role_col is null or v_hash_col is null then
    return jsonb_build_object('ok', false, 'code', 'admin_pin_not_set');
  end if;

  execute format(
    'select %I::text from private.staff_pins where restaurant_id = $1 and %I = ''owner'' limit 1',
    v_hash_col, v_role_col
  ) into v_hash using p_restaurant_id;

  if v_hash is null or btrim(v_hash) = '' then
    return jsonb_build_object('ok', false, 'code', 'admin_pin_not_set');
  end if;

  if v_pin <> '' then
    if left(v_hash, 1) = '$' then
      v_match := (crypt(v_pin, v_hash) = v_hash);
    elsif length(v_hash) = 64 and v_hash ~* '^[0-9a-f]+$' then
      v_match := (encode(digest(v_pin, 'sha256'), 'hex') = lower(v_hash));
    end if;
  end if;

  if v_match then
    delete from private.cashier_gate_attempts
     where restaurant_id = p_restaurant_id and scope = 'admin_pin';
    return jsonb_build_object(
      'ok', true,
      'mode', 'admin',
      'actor_name', private.cashier_actor_admin_name(p_restaurant_id)
    );
  end if;

  v_fails := case
    when v_att.updated_at is null or v_att.updated_at < now() - interval '15 minutes' then 1
    else coalesce(v_att.fails, 0) + 1
  end;

  insert into private.cashier_gate_attempts (restaurant_id, scope, fails, locked_until, updated_at)
  values (
    p_restaurant_id,
    'admin_pin',
    v_fails,
    case when v_fails >= 5 then now() + interval '15 minutes' else null end,
    now()
  )
  on conflict (restaurant_id, scope) do update set
    fails = excluded.fails,
    locked_until = excluded.locked_until,
    updated_at = excluded.updated_at;

  return jsonb_build_object('ok', false, 'code', case when v_fails >= 5 then 'pin_locked' else 'pin_wrong' end);
end $$;

revoke execute on function private.cashier_gate_verify_admin(uuid, text) from public, anon, authenticated;

-- 4) Helper interno: escritura de registro de auditoría sin exponer PINs
create or replace function private.cashier_audit_log(
  p_restaurant_id uuid,
  p_action text,
  p_severity text,
  p_actor_name text,
  p_actor_role text,
  p_entity_type text,
  p_entity_id uuid,
  p_target_label text,
  p_before jsonb,
  p_after jsonb
)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if p_restaurant_id is null or to_regclass('public.activity_logs') is null then
    return;
  end if;

  insert into public.activity_logs (
    restaurant_id, category, action, severity,
    actor_user_id, actor_name, actor_role,
    entity_type, entity_id, target_label,
    amount, reason, before_data, after_data
  ) values (
    p_restaurant_id,
    'cashbox',
    left(btrim(p_action), 60),
    case when p_severity in ('info', 'warning', 'critical') then p_severity else 'info' end,
    auth.uid(),
    left(coalesce(nullif(btrim(p_actor_name), ''), 'Admin'), 120),
    left(coalesce(nullif(btrim(p_actor_role), ''), 'owner'), 40),
    left(btrim(p_entity_type), 50),
    p_entity_id,
    nullif(left(btrim(coalesce(p_target_label, '')), 160), ''),
    null,
    null,
    p_before,
    p_after
  );
exception when others then
  raise warning 'cashier_audit_log skipped: %', sqlerrm;
end $$;

revoke execute on function private.cashier_audit_log(uuid, text, text, text, text, text, uuid, text, jsonb, jsonb) from public, anon, authenticated;

-- 5) Helper interno: actualiza private.cashier_pins y verifica con cashier_check_pin
create or replace function private.cashier_write_pin_hash(
  p_restaurant_id uuid,
  p_cashier_id uuid,
  p_new_pin text
)
returns void
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_hash_col text;
  v_has_updated_at boolean := false;
  v_sample text;
  v_new_hash text;
  v_sql text;
  v_chk text;
begin
  -- Si es sesión de dueño/admin y existe public.set_cashier_pin, reutilizar la función nativa
  if public.is_restaurant_manager(p_restaurant_id)
     and to_regprocedure('public.set_cashier_pin(uuid,text)') is not null then
    perform public.set_cashier_pin(p_cashier_id, p_new_pin);
    return;
  end if;

  select column_name into v_hash_col
    from information_schema.columns
   where table_schema = 'private'
     and table_name = 'cashier_pins'
     and column_name in ('pin_hash', 'hash', 'code_hash', 'secret', 'pin')
   order by case column_name
     when 'pin_hash' then 1
     when 'hash' then 2
     when 'code_hash' then 3
     when 'secret' then 4
     else 5 end
   limit 1;

  if v_hash_col is null then
    raise exception 'cashier_pins_schema_unavailable';
  end if;

  select exists (
    select 1 from information_schema.columns
     where table_schema = 'private' and table_name = 'cashier_pins' and column_name = 'updated_at'
  ) into v_has_updated_at;

  execute format('select %I::text from private.cashier_pins where cashier_id = $1 limit 1', v_hash_col)
    into v_sample using p_cashier_id;

  if v_sample is null then
    execute format('select %I::text from private.cashier_pins where restaurant_id = $1 limit 1', v_hash_col)
      into v_sample using p_restaurant_id;
  end if;

  if v_sample is null then
    execute format('select %I::text from private.cashier_pins limit 1', v_hash_col)
      into v_sample;
  end if;

  if v_sample is not null and length(v_sample) = 64 and v_sample ~* '^[0-9a-f]+$' and left(v_sample, 1) <> '$' then
    v_new_hash := encode(digest(p_new_pin, 'sha256'), 'hex');
  else
    v_new_hash := crypt(p_new_pin, gen_salt('bf'));
  end if;

  if v_has_updated_at then
    v_sql := format('update private.cashier_pins set %I = $1, updated_at = now() where cashier_id = $2 and restaurant_id = $3', v_hash_col);
  else
    v_sql := format('update private.cashier_pins set %I = $1 where cashier_id = $2 and restaurant_id = $3', v_hash_col);
  end if;
  execute v_sql using v_new_hash, p_cashier_id, p_restaurant_id;

  if not found then
    execute format('insert into private.cashier_pins (restaurant_id, cashier_id, %I) values ($1, $2, $3)', v_hash_col)
      using p_restaurant_id, p_cashier_id, v_new_hash;
  end if;

  -- Autoverificación en la misma transacción para garantizar compatibilidad de hash
  v_chk := private.cashier_check_pin(p_restaurant_id, p_cashier_id, p_new_pin);
  if v_chk <> 'ok' then
    raise exception 'cashier_pin_verify_failed_%', v_chk;
  end if;
end $$;

revoke execute on function private.cashier_write_pin_hash(uuid, uuid, text) from public, anon, authenticated;

-- 6) RPC pública: desbloquear el popup de "Cajeros y PIN" verificando PIN personal en servidor
create or replace function public.cashier_gate_verify(
  p_restaurant_id uuid,
  p_mode text,
  p_pin text,
  p_cashier_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_mode text := lower(btrim(coalesce(p_mode, '')));
  v_chk text;
  v_cashier public.cashiers%rowtype;
begin
  if p_restaurant_id is null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  if v_mode = 'admin' then
    return private.cashier_gate_verify_admin(p_restaurant_id, p_pin);
  end if;

  if v_mode = 'cashier' then
    if p_cashier_id is null then
      return jsonb_build_object('ok', false, 'code', 'pick_cashier');
    end if;

    select * into v_cashier
      from public.cashiers
     where id = p_cashier_id and restaurant_id = p_restaurant_id;

    if not found or not coalesce(v_cashier.is_active, false) then
      return jsonb_build_object('ok', false, 'code', 'pin_not_found');
    end if;

    v_chk := private.cashier_check_pin(p_restaurant_id, p_cashier_id, coalesce(p_pin, ''));
    if v_chk <> 'ok' then
      return jsonb_build_object('ok', false, 'code', 'pin_' || v_chk);
    end if;

    return jsonb_build_object(
      'ok', true,
      'mode', 'cashier',
      'cashier', jsonb_build_object('id', v_cashier.id, 'name', v_cashier.name)
    );
  end if;

  return jsonb_build_object('ok', false, 'code', 'invalid_kind');
end $$;

revoke all on function public.cashier_gate_verify(uuid, text, text, uuid) from public, anon;
grant execute on function public.cashier_gate_verify(uuid, text, text, uuid) to authenticated;

-- 7) RPC pública: definir/cambiar PIN de cajero con verificación de PIN del actor + auditoría
create or replace function public.cashier_set_pin_audited(
  p_restaurant_id uuid,
  p_target_cashier_id uuid,
  p_new_pin text,
  p_actor_mode text,
  p_actor_pin text,
  p_actor_cashier_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_mode text := lower(btrim(coalesce(p_actor_mode, '')));
  v_new_pin text := btrim(coalesce(p_new_pin, ''));
  v_target public.cashiers%rowtype;
  v_actor_name text;
  v_actor_role text;
  v_admin_res jsonb;
  v_chk text;
  v_had_pin boolean := false;
begin
  if p_restaurant_id is null or p_target_cashier_id is null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  if v_new_pin !~ '^[0-9]{4,8}$' then
    return jsonb_build_object('ok', false, 'code', 'pin_bad');
  end if;

  select * into v_target
    from public.cashiers
   where id = p_target_cashier_id and restaurant_id = p_restaurant_id
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'pin_not_found');
  end if;

  if v_mode = 'admin' then
    v_admin_res := private.cashier_gate_verify_admin(p_restaurant_id, p_actor_pin);
    if not coalesce((v_admin_res ->> 'ok')::boolean, false) then
      return v_admin_res;
    end if;
    v_actor_name := coalesce(nullif(btrim(v_admin_res ->> 'actor_name'), ''), 'Admin');
    v_actor_role := 'owner';

  elsif v_mode = 'cashier' then
    -- Un cajero SOLO puede cambiar su propio PIN personal
    if p_actor_cashier_id is null then
      return jsonb_build_object('ok', false, 'code', 'pick_cashier');
    end if;
    if p_actor_cashier_id <> p_target_cashier_id then
      return jsonb_build_object('ok', false, 'code', 'forbidden');
    end if;
    if not coalesce(v_target.is_active, false) then
      return jsonb_build_object('ok', false, 'code', 'pin_not_found');
    end if;

    v_chk := private.cashier_check_pin(p_restaurant_id, p_actor_cashier_id, coalesce(p_actor_pin, ''));
    if v_chk <> 'ok' then
      return jsonb_build_object('ok', false, 'code', 'pin_' || v_chk);
    end if;
    v_actor_name := v_target.name;
    v_actor_role := 'cashier';

  else
    return jsonb_build_object('ok', false, 'code', 'invalid_kind');
  end if;

  select exists (
    select 1 from private.cashier_pins
     where restaurant_id = p_restaurant_id and cashier_id = p_target_cashier_id
  ) into v_had_pin;

  perform private.cashier_write_pin_hash(p_restaurant_id, p_target_cashier_id, v_new_pin);

  perform private.cashier_audit_log(
    p_restaurant_id,
    'cashier_pin_changed',
    'warning',
    v_actor_name,
    v_actor_role,
    'cashier',
    p_target_cashier_id,
    v_target.name,
    jsonb_build_object('had_pin', v_had_pin),
    jsonb_build_object('has_pin', true, 'changed_by', v_mode)
  );

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.cashier_set_pin_audited(uuid, uuid, text, text, text, uuid) from public, anon;
grant execute on function public.cashier_set_pin_audited(uuid, uuid, text, text, text, uuid) to authenticated;

-- 8) RPC pública: crear cajero (solo administrador con su PIN verificado) + auditoría
create or replace function public.cashier_create_audited(
  p_restaurant_id uuid,
  p_name text,
  p_admin_pin text
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_admin_res jsonb;
  v_id uuid;
begin
  if p_restaurant_id is null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 60 then
    return jsonb_build_object('ok', false, 'code', 'invalid_name');
  end if;

  v_admin_res := private.cashier_gate_verify_admin(p_restaurant_id, p_admin_pin);
  if not coalesce((v_admin_res ->> 'ok')::boolean, false) then
    return v_admin_res;
  end if;

  insert into public.cashiers (restaurant_id, name, is_active)
  values (p_restaurant_id, v_name, true)
  returning id into v_id;

  perform private.cashier_audit_log(
    p_restaurant_id,
    'cashier_created',
    'info',
    coalesce(nullif(btrim(v_admin_res ->> 'actor_name'), ''), 'Admin'),
    'owner',
    'cashier',
    v_id,
    v_name,
    null,
    jsonb_build_object('is_active', true)
  );

  return jsonb_build_object('ok', true, 'id', v_id, 'name', v_name);
end $$;

revoke all on function public.cashier_create_audited(uuid, text, text) from public, anon;
grant execute on function public.cashier_create_audited(uuid, text, text) to authenticated;

-- 9) RPC pública: activar/desactivar cajero (solo administrador con su PIN verificado) + auditoría
create or replace function public.cashier_toggle_audited(
  p_restaurant_id uuid,
  p_cashier_id uuid,
  p_admin_pin text
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_admin_res jsonb;
  v_row public.cashiers%rowtype;
  v_next boolean;
begin
  if p_restaurant_id is null or p_cashier_id is null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if not (public.is_restaurant_manager(p_restaurant_id) or public.staff_has(p_restaurant_id, array['cashier'])) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  v_admin_res := private.cashier_gate_verify_admin(p_restaurant_id, p_admin_pin);
  if not coalesce((v_admin_res ->> 'ok')::boolean, false) then
    return v_admin_res;
  end if;

  select * into v_row
    from public.cashiers
   where id = p_cashier_id and restaurant_id = p_restaurant_id
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'pin_not_found');
  end if;

  v_next := not coalesce(v_row.is_active, true);
  update public.cashiers set is_active = v_next where id = v_row.id;

  perform private.cashier_audit_log(
    p_restaurant_id,
    'cashier_toggled',
    'warning',
    coalesce(nullif(btrim(v_admin_res ->> 'actor_name'), ''), 'Admin'),
    'owner',
    'cashier',
    v_row.id,
    v_row.name,
    jsonb_build_object('is_active', coalesce(v_row.is_active, true)),
    jsonb_build_object('is_active', v_next)
  );

  return jsonb_build_object('ok', true, 'is_active', v_next);
end $$;

revoke all on function public.cashier_toggle_audited(uuid, uuid, text) from public, anon;
grant execute on function public.cashier_toggle_audited(uuid, uuid, text) to authenticated;

-- 10) Endurecer acceso directo: impedir saltar el PIN y el registro llamando directo a cashiers o set_cashier_pin
alter table public.cashiers enable row level security;

drop policy if exists cashier_read_own_rest on public.cashiers;
create policy cashier_read_own_rest on public.cashiers
  for select to authenticated
  using (public.is_restaurant_manager(restaurant_id) or public.staff_has(restaurant_id, array['cashier']));

revoke insert, update, delete on public.cashiers from public, anon, authenticated;
grant select on public.cashiers to authenticated;

do $$
begin
  revoke execute on function public.set_cashier_pin(uuid, text) from public, anon, authenticated;
exception when undefined_function then null;
end $$;
