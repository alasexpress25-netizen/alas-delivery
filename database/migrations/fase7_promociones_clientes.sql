-- =====================================================================
-- Fase 7: Clientes frecuentes, Promociones, Cupones y Envío por Email
-- Idempotente: se puede volver a ejecutar sin perder datos.
-- =====================================================================

-- 1) Extender delivery_customers con email, consentimientos y contador de compras
alter table public.delivery_customers
  add column if not exists email text,
  add column if not exists promo_consent boolean not null default false,
  add column if not exists notify_consent boolean not null default false,
  add column if not exists consent_at timestamptz,
  add column if not exists is_registered boolean not null default false,
  add column if not exists registered_at timestamptz,
  add column if not exists purchase_count int not null default 0,
  add column if not exists total_spent numeric(12,2) not null default 0,
  add column if not exists last_purchase_at timestamptz;

create index if not exists delivery_customers_rest_email_idx
  on public.delivery_customers (restaurant_id, lower(email))
  where email is not null;

create index if not exists delivery_customers_rest_phone_idx
  on public.delivery_customers (restaurant_id, phone)
  where phone is not null;

create index if not exists delivery_customers_rest_registered_idx
  on public.delivery_customers (restaurant_id, is_registered, promo_consent, purchase_count desc);

-- 2) Extender delivery_orders para registrar email, consentimiento y cupón aplicado
alter table public.delivery_orders
  add column if not exists customer_email text,
  add column if not exists coupon_code text,
  add column if not exists discount_amount numeric(12,2) not null default 0,
  add column if not exists promo_consent boolean;

-- 3) Configuración de fidelización / promociones por restaurante
create table if not exists public.promo_settings (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  loyalty_enabled boolean not null default true,
  purchases_required int not null default 5 check (purchases_required between 1 and 1000),
  reward_discount_type text not null default 'percent' check (reward_discount_type in ('percent', 'fixed')),
  reward_discount_value numeric(12,2) not null default 15 check (reward_discount_value >= 0),
  reward_min_order numeric(12,2) not null default 0 check (reward_min_order >= 0),
  reward_valid_days int not null default 30 check (reward_valid_days between 1 and 3650),
  reward_repeat boolean not null default true,
  tiers jsonb not null default '[]'::jsonb,
  welcome_message text,
  updated_at timestamptz not null default now()
);

alter table public.promo_settings enable row level security;

drop policy if exists owner_all on public.promo_settings;
create policy owner_all on public.promo_settings for all to authenticated
  using (public.is_restaurant_manager(restaurant_id))
  with check (public.is_restaurant_manager(restaurant_id));

revoke all on public.promo_settings from anon;
grant select, insert, update, delete on public.promo_settings to authenticated;

-- 4) Cupones de descuento (manuales, de campaña y automáticos por fidelización)
create table if not exists public.promo_coupons (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  code text not null check (char_length(btrim(code)) between 2 and 40),
  title text not null default '',
  description text not null default '',
  discount_type text not null default 'percent' check (discount_type in ('percent', 'fixed')),
  discount_value numeric(12,2) not null check (discount_value > 0),
  min_order_amount numeric(12,2) not null default 0 check (min_order_amount >= 0),
  max_uses int null check (max_uses is null or max_uses >= 1),
  used_count int not null default 0 check (used_count >= 0),
  per_customer_limit int not null default 1 check (per_customer_limit >= 1),
  min_purchases_required int not null default 0 check (min_purchases_required >= 0),
  expires_at timestamptz null,
  is_active boolean not null default true,
  customer_id uuid null references public.delivery_customers(id) on delete set null,
  customer_email text null,
  source text not null default 'manual' check (source in ('manual', 'loyalty', 'campaign')),
  created_at timestamptz not null default now()
);

create unique index if not exists promo_coupons_rest_code_uidx
  on public.promo_coupons (restaurant_id, upper(btrim(code)));

create index if not exists promo_coupons_rest_active_idx
  on public.promo_coupons (restaurant_id, is_active, created_at desc);

create index if not exists promo_coupons_customer_idx
  on public.promo_coupons (customer_id, is_active)
  where customer_id is not null;

alter table public.promo_coupons enable row level security;

drop policy if exists owner_all on public.promo_coupons;
create policy owner_all on public.promo_coupons for all to authenticated
  using (public.is_restaurant_manager(restaurant_id))
  with check (public.is_restaurant_manager(restaurant_id));

revoke all on public.promo_coupons from anon;
grant select, insert, update, delete on public.promo_coupons to authenticated;

-- 5) Registro de canjes de cupones
create table if not exists public.promo_coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  coupon_id uuid not null references public.promo_coupons(id) on delete cascade,
  customer_id uuid null references public.delivery_customers(id) on delete set null,
  customer_email text null,
  customer_phone text null,
  delivery_order_id uuid null references public.delivery_orders(id) on delete set null,
  discount_applied numeric(12,2) not null default 0 check (discount_applied >= 0),
  redeemed_at timestamptz not null default now()
);

create unique index if not exists promo_redemptions_coupon_order_uidx
  on public.promo_coupon_redemptions (coupon_id, delivery_order_id)
  where delivery_order_id is not null;

create index if not exists promo_redemptions_rest_idx
  on public.promo_coupon_redemptions (restaurant_id, redeemed_at desc);

alter table public.promo_coupon_redemptions enable row level security;

drop policy if exists owner_all on public.promo_coupon_redemptions;
create policy owner_all on public.promo_coupon_redemptions for all to authenticated
  using (public.is_restaurant_manager(restaurant_id))
  with check (public.is_restaurant_manager(restaurant_id));

revoke all on public.promo_coupon_redemptions from anon;
grant select, insert, delete on public.promo_coupon_redemptions to authenticated;

-- 6) Eventos de compras contadas para fidelización (idempotente por pedido)
create table if not exists public.loyalty_purchase_events (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  customer_id uuid not null references public.delivery_customers(id) on delete cascade,
  delivery_order_id uuid not null unique references public.delivery_orders(id) on delete cascade,
  purchase_number int not null check (purchase_number >= 1),
  awarded_coupon_id uuid null references public.promo_coupons(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists loyalty_purchase_events_cust_idx
  on public.loyalty_purchase_events (customer_id, created_at desc);

alter table public.loyalty_purchase_events enable row level security;

drop policy if exists owner_all on public.loyalty_purchase_events;
create policy owner_all on public.loyalty_purchase_events for select to authenticated
  using (public.is_restaurant_manager(restaurant_id));

revoke all on public.loyalty_purchase_events from anon;
grant select on public.loyalty_purchase_events to authenticated;

-- 7) Historial de campañas enviadas por email / push
create table if not exists public.promo_campaigns (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  subject text not null check (char_length(btrim(subject)) between 1 and 200),
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  coupon_id uuid null references public.promo_coupons(id) on delete set null,
  coupon_code text null,
  target_filter text not null default 'all_opted_in',
  min_purchases int not null default 0,
  recipients_count int not null default 0,
  emails_sent int not null default 0,
  pushes_sent int not null default 0,
  created_by uuid null,
  created_at timestamptz not null default now()
);

create index if not exists promo_campaigns_rest_idx
  on public.promo_campaigns (restaurant_id, created_at desc);

alter table public.promo_campaigns enable row level security;

drop policy if exists owner_all on public.promo_campaigns;
create policy owner_all on public.promo_campaigns for all to authenticated
  using (public.is_restaurant_manager(restaurant_id))
  with check (public.is_restaurant_manager(restaurant_id));

revoke all on public.promo_campaigns from anon;
grant select, insert, delete on public.promo_campaigns to authenticated;

-- =====================================================================
-- Helpers internos de normalización y emisión de cupones de fidelización
-- =====================================================================
create or replace function public.promo_norm_phone(p_phone text)
returns text language sql immutable as $$
  select nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '')
$$;

create or replace function public.promo_norm_email(p_email text)
returns text language sql immutable as $$
  select nullif(lower(btrim(coalesce(p_email, ''))), '')
$$;

-- Emite un cupón de recompensa único para el cliente si no existe ya uno igual para ese hito
create or replace function public.promo_issue_loyalty_coupon(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_customer_email text,
  p_title text,
  p_discount_type text,
  p_discount_value numeric,
  p_min_order numeric,
  p_valid_days int
) returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_code text;
  v_id uuid;
  v_try int := 0;
begin
  if p_discount_value is null or p_discount_value <= 0 then
    return null;
  end if;

  loop
    v_try := v_try + 1;
    v_code := 'VIP-' || upper(substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 6));
    exit when not exists (
      select 1 from public.promo_coupons
       where restaurant_id = p_restaurant_id
         and upper(btrim(code)) = v_code
    ) or v_try >= 8;
  end loop;

  insert into public.promo_coupons (
    restaurant_id, code, title, description,
    discount_type, discount_value, min_order_amount,
    max_uses, per_customer_limit, min_purchases_required,
    expires_at, is_active, customer_id, customer_email, source
  ) values (
    p_restaurant_id,
    v_code,
    coalesce(nullif(btrim(p_title), ''), 'Cupón Cliente Frecuente'),
    'Recompensa automática por compras acumuladas',
    case when p_discount_type = 'fixed' then 'fixed' else 'percent' end,
    case when p_discount_type = 'percent' then least(p_discount_value, 100) else p_discount_value end,
    greatest(0, coalesce(p_min_order, 0)),
    1,
    1,
    0,
    now() + make_interval(days => greatest(1, coalesce(p_valid_days, 30))),
    true,
    p_customer_id,
    public.promo_norm_email(p_customer_email),
    'loyalty'
  ) returning id into v_id;

  return v_id;
end $$;

revoke all on function public.promo_issue_loyalty_coupon(uuid, uuid, text, text, text, numeric, numeric, int) from public, anon, authenticated;

-- =====================================================================
-- RPC 1: Registrar cliente en base de datos con consentimiento
-- =====================================================================
create or replace function public.register_customer_club(
  p_restaurant_id uuid,
  p_name text,
  p_phone text,
  p_address text default null,
  p_email text default null,
  p_promo_consent boolean default false,
  p_notify_consent boolean default false
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_phone_raw text := nullif(btrim(coalesce(p_phone, '')), '');
  v_phone_digits text := public.promo_norm_phone(p_phone);
  v_addr text := nullif(btrim(coalesce(p_address, '')), '');
  v_email text := public.promo_norm_email(p_email);
  v_promo boolean := coalesce(p_promo_consent, false);
  v_notify boolean := coalesce(p_notify_consent, false);
  v_cust public.delivery_customers%rowtype;
  v_set public.promo_settings%rowtype;
  v_coupons jsonb := '[]'::jsonb;
begin
  if not exists (select 1 from public.restaurants where id = p_restaurant_id) then
    return jsonb_build_object('ok', false, 'code', 'restaurant_not_found');
  end if;

  if v_name is null or char_length(v_name) > 120 then
    return jsonb_build_object('ok', false, 'code', 'invalid_name');
  end if;

  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_email');
  end if;

  if v_promo and v_email is null then
    return jsonb_build_object('ok', false, 'code', 'email_required_for_promos');
  end if;

  if v_email is null and v_phone_digits is null then
    return jsonb_build_object('ok', false, 'code', 'contact_required');
  end if;

  -- Buscar cliente existente por email o por últimos dígitos del teléfono
  if v_email is not null then
    select * into v_cust from public.delivery_customers
     where restaurant_id = p_restaurant_id
       and lower(btrim(coalesce(email, ''))) = v_email
     order by is_registered desc, created_at asc
     limit 1;
  end if;

  if v_cust.id is null and v_phone_digits is not null then
    select * into v_cust from public.delivery_customers
     where restaurant_id = p_restaurant_id
       and (
         public.promo_norm_phone(phone) = v_phone_digits
         or (char_length(v_phone_digits) >= 8 and right(coalesce(public.promo_norm_phone(phone), ''), 8) = right(v_phone_digits, 8))
       )
     order by is_registered desc, created_at asc
     limit 1;
  end if;

  if v_cust.id is null then
    insert into public.delivery_customers (
      restaurant_id, name, phone, address, email,
      promo_consent, notify_consent, consent_at,
      is_registered, registered_at
    ) values (
      p_restaurant_id,
      v_name,
      coalesce(v_phone_raw, ''),
      v_addr,
      v_email,
      v_promo,
      v_notify,
      case when v_promo or v_notify then now() else null end,
      true,
      now()
    ) returning * into v_cust;
  else
    update public.delivery_customers
       set name = coalesce(v_name, name),
           phone = coalesce(v_phone_raw, phone),
           address = coalesce(v_addr, address),
           email = coalesce(v_email, email),
           promo_consent = case when v_promo then true else promo_consent end,
           notify_consent = case when v_notify then true else notify_consent end,
           consent_at = case when (v_promo or v_notify) and consent_at is null then now() else consent_at end,
           is_registered = true,
           registered_at = coalesce(registered_at, now())
     where id = v_cust.id
     returning * into v_cust;
  end if;

  select * into v_set from public.promo_settings where restaurant_id = p_restaurant_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'code', c.code,
    'title', c.title,
    'discount_type', c.discount_type,
    'discount_value', c.discount_value,
    'min_order_amount', c.min_order_amount,
    'expires_at', c.expires_at,
    'source', c.source
  ) order by c.created_at desc), '[]'::jsonb)
    into v_coupons
    from public.promo_coupons c
   where c.restaurant_id = p_restaurant_id
     and c.is_active = true
     and (c.expires_at is null or c.expires_at > now())
     and (c.max_uses is null or c.used_count < c.max_uses)
     and (
       c.customer_id = v_cust.id
       or (v_cust.email is not null and lower(btrim(coalesce(c.customer_email, ''))) = lower(btrim(v_cust.email)))
     );

  return jsonb_build_object(
    'ok', true,
    'customer_id', v_cust.id,
    'name', v_cust.name,
    'email', v_cust.email,
    'phone', v_cust.phone,
    'address', v_cust.address,
    'is_registered', v_cust.is_registered,
    'promo_consent', v_cust.promo_consent,
    'notify_consent', v_cust.notify_consent,
    'purchase_count', v_cust.purchase_count,
    'settings', jsonb_build_object(
      'loyalty_enabled', coalesce(v_set.loyalty_enabled, true),
      'purchases_required', coalesce(v_set.purchases_required, 5),
      'reward_discount_type', coalesce(v_set.reward_discount_type, 'percent'),
      'reward_discount_value', coalesce(v_set.reward_discount_value, 15),
      'reward_repeat', coalesce(v_set.reward_repeat, true),
      'tiers', coalesce(v_set.tiers, '[]'::jsonb)
    ),
    'coupons', v_coupons
  );
end $$;

revoke all on function public.register_customer_club(uuid, text, text, text, text, boolean, boolean) from public;
grant execute on function public.register_customer_club(uuid, text, text, text, text, boolean, boolean) to anon, authenticated;

-- =====================================================================
-- RPC 2: Consultar estado de fidelización y cupones disponibles
-- =====================================================================
create or replace function public.get_customer_loyalty_status(
  p_restaurant_id uuid,
  p_email text default null,
  p_phone text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_email text := public.promo_norm_email(p_email);
  v_phone_digits text := public.promo_norm_phone(p_phone);
  v_cust public.delivery_customers%rowtype;
  v_set public.promo_settings%rowtype;
  v_coupons jsonb := '[]'::jsonb;
begin
  select * into v_set from public.promo_settings where restaurant_id = p_restaurant_id;

  if v_email is not null then
    select * into v_cust from public.delivery_customers
     where restaurant_id = p_restaurant_id
       and lower(btrim(coalesce(email, ''))) = v_email
     order by is_registered desc, purchase_count desc
     limit 1;
  end if;

  if v_cust.id is null and v_phone_digits is not null then
    select * into v_cust from public.delivery_customers
     where restaurant_id = p_restaurant_id
       and (
         public.promo_norm_phone(phone) = v_phone_digits
         or (char_length(v_phone_digits) >= 8 and right(coalesce(public.promo_norm_phone(phone), ''), 8) = right(v_phone_digits, 8))
       )
     order by is_registered desc, purchase_count desc
     limit 1;
  end if;

  if v_cust.id is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id,
      'code', c.code,
      'title', c.title,
      'discount_type', c.discount_type,
      'discount_value', c.discount_value,
      'min_order_amount', c.min_order_amount,
      'expires_at', c.expires_at,
      'source', c.source
    ) order by c.created_at desc), '[]'::jsonb)
      into v_coupons
      from public.promo_coupons c
     where c.restaurant_id = p_restaurant_id
       and c.is_active = true
       and (c.expires_at is null or c.expires_at > now())
       and (c.max_uses is null or c.used_count < c.max_uses)
       and (
         c.customer_id = v_cust.id
         or (v_cust.email is not null and lower(btrim(coalesce(c.customer_email, ''))) = lower(btrim(v_cust.email)))
       );
  end if;

  return jsonb_build_object(
    'ok', true,
    'registered', coalesce(v_cust.is_registered, false),
    'promo_consent', coalesce(v_cust.promo_consent, false),
    'notify_consent', coalesce(v_cust.notify_consent, false),
    'purchase_count', coalesce(v_cust.purchase_count, 0),
    'settings', jsonb_build_object(
      'loyalty_enabled', coalesce(v_set.loyalty_enabled, true),
      'purchases_required', coalesce(v_set.purchases_required, 5),
      'reward_discount_type', coalesce(v_set.reward_discount_type, 'percent'),
      'reward_discount_value', coalesce(v_set.reward_discount_value, 15),
      'reward_repeat', coalesce(v_set.reward_repeat, true),
      'tiers', coalesce(v_set.tiers, '[]'::jsonb)
    ),
    'coupons', v_coupons
  );
end $$;

revoke all on function public.get_customer_loyalty_status(uuid, text, text) from public;
grant execute on function public.get_customer_loyalty_status(uuid, text, text) to anon, authenticated;

-- =====================================================================
-- RPC 3: Validar cupón en el servidor (rechaza vencidos, usados, etc.)
-- =====================================================================
create or replace function public.validate_promo_coupon(
  p_restaurant_id uuid,
  p_code text,
  p_subtotal numeric,
  p_email text default null,
  p_phone text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_sub numeric := round(greatest(0, coalesce(p_subtotal, 0)), 2);
  v_email text := public.promo_norm_email(p_email);
  v_phone_digits text := public.promo_norm_phone(p_phone);
  v_c public.promo_coupons%rowtype;
  v_cust public.delivery_customers%rowtype;
  v_cust_uses int := 0;
  v_discount numeric := 0;
  v_final numeric := 0;
begin
  if v_code = '' then
    return jsonb_build_object('ok', false, 'code', 'empty_code');
  end if;

  select * into v_c
    from public.promo_coupons
   where restaurant_id = p_restaurant_id
     and upper(btrim(code)) = v_code
   limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if not v_c.is_active then
    return jsonb_build_object('ok', false, 'code', 'inactive');
  end if;

  if v_c.expires_at is not null and v_c.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;

  if v_c.max_uses is not null and v_c.used_count >= v_c.max_uses then
    return jsonb_build_object('ok', false, 'code', 'max_uses_reached');
  end if;

  if v_sub < coalesce(v_c.min_order_amount, 0) then
    return jsonb_build_object('ok', false, 'code', 'min_order_not_met', 'min_order_amount', v_c.min_order_amount);
  end if;

  -- Identificar cliente si dio email o teléfono
  if v_email is not null then
    select * into v_cust from public.delivery_customers
     where restaurant_id = p_restaurant_id
       and lower(btrim(coalesce(email, ''))) = v_email
     order by is_registered desc, purchase_count desc limit 1;
  end if;
  if v_cust.id is null and v_phone_digits is not null then
    select * into v_cust from public.delivery_customers
     where restaurant_id = p_restaurant_id
       and (
         public.promo_norm_phone(phone) = v_phone_digits
         or (char_length(v_phone_digits) >= 8 and right(coalesce(public.promo_norm_phone(phone), ''), 8) = right(v_phone_digits, 8))
       )
     order by is_registered desc, purchase_count desc limit 1;
  end if;

  -- Si el cupón es personal de un cliente, verificar titularidad
  if v_c.customer_id is not null or v_c.customer_email is not null then
    if v_cust.id is null then
      if v_c.customer_email is null or v_email is distinct from public.promo_norm_email(v_c.customer_email) then
        return jsonb_build_object('ok', false, 'code', 'customer_mismatch');
      end if;
    else
      if (v_c.customer_id is not null and v_cust.id <> v_c.customer_id)
         and (v_c.customer_email is null or lower(btrim(coalesce(v_cust.email, ''))) <> public.promo_norm_email(v_c.customer_email)) then
        return jsonb_build_object('ok', false, 'code', 'customer_mismatch');
      end if;
    end if;
  end if;

  -- Límite por cliente
  if v_c.per_customer_limit is not null and (v_cust.id is not null or v_email is not null or v_phone_digits is not null) then
    select count(*) into v_cust_uses
      from public.promo_coupon_redemptions r
     where r.coupon_id = v_c.id
       and (
         (v_cust.id is not null and r.customer_id = v_cust.id)
         or (v_email is not null and public.promo_norm_email(r.customer_email) = v_email)
         or (
           v_phone_digits is not null and (
             public.promo_norm_phone(r.customer_phone) = v_phone_digits
             or (
               char_length(v_phone_digits) >= 8
               and right(coalesce(public.promo_norm_phone(r.customer_phone), ''), 8) = right(v_phone_digits, 8)
             )
           )
         )
       );
    if v_cust_uses >= v_c.per_customer_limit then
      return jsonb_build_object('ok', false, 'code', 'already_used');
    end if;
  end if;

  -- Requisito de compras acumuladas
  if coalesce(v_c.min_purchases_required, 0) > 0 then
    if v_cust.id is null or not coalesce(v_cust.is_registered, false) or coalesce(v_cust.purchase_count, 0) < v_c.min_purchases_required then
      return jsonb_build_object(
        'ok', false,
        'code', 'min_purchases_not_met',
        'min_purchases_required', v_c.min_purchases_required,
        'current_purchases', coalesce(v_cust.purchase_count, 0)
      );
    end if;
  end if;

  if v_c.discount_type = 'percent' then
    v_discount := round(v_sub * (least(v_c.discount_value, 100) / 100.0), 2);
  else
    v_discount := round(v_c.discount_value, 2);
  end if;

  v_discount := least(v_sub, greatest(0, v_discount));
  v_final := greatest(0, round(v_sub - v_discount, 2));

  return jsonb_build_object(
    'ok', true,
    'coupon_id', v_c.id,
    'code', v_c.code,
    'title', v_c.title,
    'discount_type', v_c.discount_type,
    'discount_value', v_c.discount_value,
    'discount_amount', v_discount,
    'final_total', v_final
  );
end $$;

revoke all on function public.validate_promo_coupon(uuid, text, numeric, text, text) from public;
grant execute on function public.validate_promo_coupon(uuid, text, numeric, text, text) to anon, authenticated;

-- =====================================================================
-- RPC 4: Vincular datos de registro/cupón a un pedido recién creado
-- =====================================================================
create or replace function public.record_order_promo_details(
  p_restaurant_id uuid,
  p_delivery_order_id uuid,
  p_email text default null,
  p_phone text default null,
  p_name text default null,
  p_address text default null,
  p_promo_consent boolean default false,
  p_notify_consent boolean default false,
  p_coupon_code text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_ord public.delivery_orders%rowtype;
  v_email text := public.promo_norm_email(p_email);
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_reg jsonb;
  v_cust_id uuid;
  v_val jsonb;
  v_coupon_id uuid;
  v_discount numeric := 0;
  v_new_total numeric;
begin
  select * into v_ord
    from public.delivery_orders
   where id = p_delivery_order_id
     and restaurant_id = p_restaurant_id
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'order_not_found');
  end if;

  if v_ord.created_at < now() - interval '60 minutes' then
    return jsonb_build_object('ok', false, 'code', 'order_window_expired');
  end if;

  if (coalesce(p_promo_consent, false) or coalesce(p_notify_consent, false) or v_email is not null) then
    v_reg := public.register_customer_club(
      p_restaurant_id,
      coalesce(nullif(btrim(p_name), ''), v_ord._customer_name, 'Cliente'),
      coalesce(v_phone, v_ord._customer_phone, ''),
      coalesce(nullif(btrim(p_address), ''), v_ord.delivery_address),
      v_email,
      coalesce(p_promo_consent, false),
      coalesce(p_notify_consent, false)
    );
    if coalesce((v_reg->>'ok')::boolean, false) then
      v_cust_id := (v_reg->>'customer_id')::uuid;
    end if;
  end if;

  v_cust_id := coalesce(v_cust_id, v_ord.customer_id);

  update public.delivery_orders
     set customer_id = coalesce(v_cust_id, customer_id),
         customer_email = coalesce(v_email, customer_email),
         promo_consent = coalesce(p_promo_consent, promo_consent)
   where id = v_ord.id;

  -- Validar y aplicar cupón si vino código y todavía no se aplicó a esta orden
  if nullif(btrim(coalesce(p_coupon_code, '')), '') is not null
     and nullif(btrim(coalesce(v_ord.coupon_code, '')), '') is null then
    v_val := public.validate_promo_coupon(
      p_restaurant_id,
      p_coupon_code,
      coalesce(v_ord.total_amount, 0),
      v_email,
      coalesce(v_phone, v_ord._customer_phone)
    );

    if coalesce((v_val->>'ok')::boolean, false) then
      v_coupon_id := (v_val->>'coupon_id')::uuid;
      v_discount := coalesce((v_val->>'discount_amount')::numeric, 0);
      v_new_total := greatest(0, round(coalesce(v_ord.total_amount, 0) - v_discount, 2));

      -- Bloquear fila del cupón para evitar carrera
      perform 1 from public.promo_coupons
       where id = v_coupon_id
         and is_active = true
         and (max_uses is null or used_count < max_uses)
       for update;

      if found then
        insert into public.promo_coupon_redemptions (
          restaurant_id, coupon_id, customer_id, customer_email, customer_phone,
          delivery_order_id, discount_applied
        ) values (
          p_restaurant_id, v_coupon_id, v_cust_id, v_email,
          coalesce(v_phone, v_ord._customer_phone),
          v_ord.id, v_discount
        ) on conflict (coupon_id, delivery_order_id) where delivery_order_id is not null do nothing;

        if found then
          update public.promo_coupons
             set used_count = used_count + 1
           where id = v_coupon_id;

          update public.delivery_orders
             set coupon_code = v_val->>'code',
                 discount_amount = v_discount,
                 total_amount = v_new_total
           where id = v_ord.id;
        end if;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'customer_id', v_cust_id,
    'coupon', coalesce(v_val, '{}'::jsonb)
  );
end $$;

revoke all on function public.record_order_promo_details(uuid, uuid, text, text, text, text, boolean, boolean, text) from public;
grant execute on function public.record_order_promo_details(uuid, uuid, text, text, text, text, boolean, boolean, text) to anon, authenticated;

-- =====================================================================
-- Trigger automático e idempotente de compras acumuladas y premios
-- Solo cuenta compras si el cliente está registrado con consentimiento
-- =====================================================================
create or replace function public.process_delivery_order_loyalty()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_cust public.delivery_customers%rowtype;
  v_set public.promo_settings%rowtype;
  v_new_count int;
  v_awarded_id uuid := null;
  v_tier jsonb;
  v_tier_purchases int;
  v_tier_val numeric;
  v_tier_type text;
  v_tier_days int;
  v_tier_min numeric;
  v_tier_title text;
begin
  if new.status <> 'delivered' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'delivered' then
    return new;
  end if;

  -- Idempotencia: nunca contar un mismo pedido dos veces
  if exists (select 1 from public.loyalty_purchase_events where delivery_order_id = new.id) then
    return new;
  end if;

  -- Buscar cliente asociado
  if new.customer_id is not null then
    select * into v_cust from public.delivery_customers where id = new.customer_id;
  end if;

  if v_cust.id is null and public.promo_norm_email(new.customer_email) is not null then
    select * into v_cust from public.delivery_customers
     where restaurant_id = new.restaurant_id
       and lower(btrim(coalesce(email, ''))) = public.promo_norm_email(new.customer_email)
     order by is_registered desc limit 1;
  end if;

  if v_cust.id is null and public.promo_norm_phone(new._customer_phone) is not null then
    select * into v_cust from public.delivery_customers
     where restaurant_id = new.restaurant_id
       and public.promo_norm_phone(phone) = public.promo_norm_phone(new._customer_phone)
     order by is_registered desc limit 1;
  end if;

  if v_cust.id is null then
    return new;
  end if;

  -- Regla clave: solo suma contador si el cliente se registró y aceptó notificaciones/promos
  if not (coalesce(v_cust.is_registered, false) and (coalesce(v_cust.promo_consent, false) or coalesce(v_cust.notify_consent, false))) then
    return new;
  end if;

  update public.delivery_customers
     set purchase_count = purchase_count + 1,
         total_spent = total_spent + coalesce(new.total_amount, 0),
         last_purchase_at = now()
   where id = v_cust.id
   returning purchase_count into v_new_count;

  select * into v_set from public.promo_settings where restaurant_id = new.restaurant_id;

  if coalesce(v_set.loyalty_enabled, true) then
    -- Regla principal configurable por el administrador
    if v_set.restaurant_id is not null and coalesce(v_set.reward_discount_value, 0) > 0 then
      if (coalesce(v_set.reward_repeat, true) and (v_new_count % greatest(1, v_set.purchases_required) = 0))
         or (not coalesce(v_set.reward_repeat, true) and v_new_count = greatest(1, v_set.purchases_required)) then
        v_awarded_id := public.promo_issue_loyalty_coupon(
          new.restaurant_id,
          v_cust.id,
          v_cust.email,
          'Premio por ' || v_new_count::text || ' compras',
          v_set.reward_discount_type,
          v_set.reward_discount_value,
          v_set.reward_min_order,
          v_set.reward_valid_days
        );
      end if;
    end if;

    -- Niveles adicionales ("después de cuántas compras + qué descuento")
    if v_set.tiers is not null and jsonb_typeof(v_set.tiers) = 'array' then
      for v_tier in select * from jsonb_array_elements(v_set.tiers) loop
        begin
          v_tier_purchases := coalesce((v_tier->>'purchases')::int, 0);
          v_tier_val := coalesce((v_tier->>'discount_value')::numeric, 0);
          v_tier_type := coalesce(v_tier->>'discount_type', 'percent');
          v_tier_days := coalesce((v_tier->>'valid_days')::int, 30);
          v_tier_min := coalesce((v_tier->>'min_order')::numeric, 0);
          v_tier_title := coalesce(nullif(btrim(v_tier->>'title'), ''), 'Beneficio ' || v_tier_purchases::text || ' compras');

          if v_tier_purchases > 0 and v_tier_val > 0 and v_new_count = v_tier_purchases then
            v_awarded_id := coalesce(
              public.promo_issue_loyalty_coupon(
                new.restaurant_id, v_cust.id, v_cust.email,
                v_tier_title, v_tier_type, v_tier_val, v_tier_min, v_tier_days
              ),
              v_awarded_id
            );
          end if;
        exception when others then
          -- Ignorar nivel mal formado sin trabar entrega
          null;
        end;
      end loop;
    end if;
  end if;

  insert into public.loyalty_purchase_events (
    restaurant_id, customer_id, delivery_order_id, purchase_number, awarded_coupon_id
  ) values (
    new.restaurant_id, v_cust.id, new.id, v_new_count, v_awarded_id
  ) on conflict (delivery_order_id) do nothing;

  return new;
exception when others then
  return new; -- Nunca trabar una entrega por un fallo secundario de fidelización
end $$;

drop trigger if exists trg_delivery_order_loyalty on public.delivery_orders;
create trigger trg_delivery_order_loyalty
  after insert or update of status on public.delivery_orders
  for each row execute function public.process_delivery_order_loyalty();

revoke execute on function public.process_delivery_order_loyalty() from public, anon, authenticated;
