-- Prueba gratis por modulo (Salon e Inventario) + solicitudes de baja.
-- Delivery no cambia: usa la prueba general del local (app_config.trial_days).

-- 1) Dias de prueba de cada modulo, configurables desde el admin maestro
alter table public.app_config
  add column if not exists salon_trial_days int not null default 10 check (salon_trial_days between 1 and 365),
  add column if not exists inventory_trial_days int not null default 10 check (inventory_trial_days between 1 and 365);

-- 2) Una prueba por local y modulo (no se repite). Solo se escribe desde funciones.
create table if not exists public.module_trials (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  module text not null check (module in ('salon','inventory')),
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  primary key (restaurant_id, module)
);
alter table public.module_trials enable row level security;
drop policy if exists owner_read on public.module_trials;
create policy owner_read on public.module_trials for select to authenticated
  using (public.is_restaurant_manager(restaurant_id));

-- 3) Solicitudes de baja de un modulo contratado (las atiende soporte tecnico)
create table if not exists public.module_requests (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  module text not null check (module in ('salon','inventory')),
  kind text not null default 'cancel',
  status text not null default 'pending' check (status in ('pending','done')),
  requested_by uuid,
  requester_email text,
  email_sent boolean not null default false,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
alter table public.module_requests enable row level security;   -- sin politicas: solo service_role
create index if not exists module_requests_rest_idx on public.module_requests (restaurant_id, status);

-- 4) Modulos pagos (planes vigentes) y modulos efectivos (pagos + base en prueba + pruebas de modulo vigentes)
create or replace function public.restaurant_paid_modules(p_restaurant_id uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select case when public.restaurant_access_state(p_restaurant_id) = 'paid' then
    coalesce(nullif(
      array(select distinct m
              from public.empresa_subscriptions s
              left join public.subscription_plans p on p.id = s.subscription_plan_id
              cross join lateral unnest(coalesce(p.modules, array['delivery']::text[])) m
             where s.restaurant_id = p_restaurant_id
               and s.estado in ('active','authorized','cancelled')
               and s.end_date is not null and s.end_date >= now()
             order by m),
      array[]::text[]), array['delivery']::text[])
  else array[]::text[] end
$$;

create or replace function public.restaurant_modules(p_restaurant_id uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select case when public.restaurant_access_state(p_restaurant_id) = 'expired' then array[]::text[]
  else array(
    select distinct m from unnest(
      public.restaurant_paid_modules(p_restaurant_id)
      || array(select t.module from public.module_trials t where t.restaurant_id = p_restaurant_id and t.ends_at > now())
      || case when public.restaurant_access_state(p_restaurant_id) = 'trial' then array['delivery']::text[] else array[]::text[] end
    ) m order by m) end
$$;

-- 5) Entitlements: agrega modulos pagos, pruebas y dias de promo
create or replace function public.restaurant_entitlements(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_restaurant_manager(p_restaurant_id)
          or nullif(auth.jwt() -> 'app_metadata' ->> 'restaurant_id', '')::uuid = p_restaurant_id) then
    raise exception 'no autorizado' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'state', public.restaurant_access_state(p_restaurant_id),
    'modules', to_jsonb(public.restaurant_modules(p_restaurant_id)),
    'paid_modules', to_jsonb(public.restaurant_paid_modules(p_restaurant_id)),
    'trials', (select coalesce(jsonb_object_agg(t.module, jsonb_build_object('ends_at', t.ends_at, 'active', t.ends_at > now())), '{}'::jsonb)
                 from public.module_trials t where t.restaurant_id = p_restaurant_id),
    'promo_days', (select jsonb_build_object('salon', c.salon_trial_days, 'inventory', c.inventory_trial_days)
                     from public.app_config c where c.id = 1));
end $$;

-- 6) El dueño inicia la prueba de un modulo (una sola vez por modulo)
create or replace function public.start_module_trial(p_module text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_rid uuid; v_days int; v_end timestamptz;
begin
  v_rid := public._caller_restaurant(array[]::text[]);
  if v_rid is null or not public.is_restaurant_manager(v_rid) then raise exception 'sin permiso'; end if;
  if p_module not in ('salon','inventory') then raise exception 'modulo invalido'; end if;
  if public.restaurant_access_state(v_rid) = 'expired' then raise exception 'suscripcion vencida'; end if;
  if p_module = any (public.restaurant_paid_modules(v_rid)) then return jsonb_build_object('status', 'paid'); end if;
  select ends_at into v_end from public.module_trials where restaurant_id = v_rid and module = p_module;
  if found then
    return jsonb_build_object('status', case when v_end > now() then 'active' else 'used' end, 'ends_at', v_end);
  end if;
  select case p_module when 'salon' then salon_trial_days else inventory_trial_days end into v_days from public.app_config where id = 1;
  v_end := now() + make_interval(days => coalesce(v_days, 10));
  insert into public.module_trials (restaurant_id, module, ends_at) values (v_rid, p_module, v_end);
  return jsonb_build_object('status', 'started', 'ends_at', v_end);
end $$;
revoke all on function public.start_module_trial(text) from public, anon;
grant execute on function public.start_module_trial(text) to authenticated;
