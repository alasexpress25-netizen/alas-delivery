-- =====================================================================
-- Fase 7B: Extensión de Promociones, Club de Clientes y Cupones a Mesas (Salón)
-- Requisito previo: haber ejecutado fase7_promociones_clientes.sql
-- Idempotente: se puede volver a ejecutar sin perder datos.
-- =====================================================================

-- 1) Extender orders (salón) con datos de cliente registrado y cupón aplicado
alter table public.orders
  add column if not exists customer_id uuid null references public.delivery_customers(id) on delete set null,
  add column if not exists customer_email text,
  add column if not exists coupon_code text,
  add column if not exists discount_amount numeric(12,2) not null default 0;

create index if not exists orders_rest_table_customer_idx
  on public.orders (restaurant_id, table_number, customer_id)
  where customer_id is not null;

-- 2) Permitir registrar eventos de fidelización desde mesas (salón) sin duplicar por tanda
alter table public.loyalty_purchase_events
  alter column delivery_order_id drop not null;

alter table public.loyalty_purchase_events
  add column if not exists salon_order_id uuid null references public.orders(id) on delete set null,
  add column if not exists visit_key text null;

create unique index if not exists loyalty_events_salon_order_uidx
  on public.loyalty_purchase_events (salon_order_id)
  where salon_order_id is not null;

create unique index if not exists loyalty_events_visit_key_uidx
  on public.loyalty_purchase_events (visit_key)
  where visit_key is not null;

-- 3) Permitir vincular canjes de cupones a comandas de salón (mesas)
alter table public.promo_coupon_redemptions
  add column if not exists salon_order_id uuid null references public.orders(id) on delete set null;

create unique index if not exists promo_redemptions_coupon_salon_order_uidx
  on public.promo_coupon_redemptions (coupon_id, salon_order_id)
  where salon_order_id is not null;

-- 4) Vínculo por mesa + dispositivo (client_token) para que futuras tandas queden asociadas al cliente
create table if not exists public.table_customer_links (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_number text not null,
  client_token text not null,
  customer_id uuid not null references public.delivery_customers(id) on delete cascade,
  customer_email text null,
  updated_at timestamptz not null default now(),
  unique (restaurant_id, table_number, client_token)
);

create index if not exists table_customer_links_cust_idx
  on public.table_customer_links (customer_id, updated_at desc);

alter table public.table_customer_links enable row level security;

drop policy if exists owner_all on public.table_customer_links;
create policy owner_all on public.table_customer_links for all to authenticated
  using (public.is_restaurant_manager(restaurant_id))
  with check (public.is_restaurant_manager(restaurant_id));

revoke all on public.table_customer_links from anon, authenticated;

-- Trigger BEFORE INSERT en orders: hereda cliente vinculado si el mismo celular pide otra tanda en la mesa
create or replace function public.attach_table_customer_on_order()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_link record;
begin
  if new.delivery_id is not null then
    return new;
  end if;

  if new.customer_id is null
     and nullif(btrim(coalesce(new.client_token, '')), '') is not null
     and nullif(btrim(coalesce(new.table_number, '')), '') is not null then
    select customer_id, customer_email into v_link
      from public.table_customer_links
     where restaurant_id = new.restaurant_id
       and table_number = btrim(new.table_number)
       and client_token = btrim(new.client_token)
       and updated_at > now() - interval '24 hours'
     limit 1;

    if found then
      new.customer_id := v_link.customer_id;
      new.customer_email := coalesce(new.customer_email, v_link.customer_email);
    end if;
  end if;

  return new;
exception when others then
  return new;
end $$;

drop trigger if exists trg_orders_attach_table_customer on public.orders;
create trigger trg_orders_attach_table_customer
  before insert on public.orders
  for each row execute function public.attach_table_customer_on_order();

revoke execute on function public.attach_table_customer_on_order() from public, anon, authenticated;

-- =====================================================================
-- RPC: Vincular / registrar cliente desde una mesa (QR) con consentimiento explícito
-- =====================================================================
create or replace function public.link_table_customer(
  p_restaurant_id uuid,
  p_table_number text,
  p_client_token text,
  p_name text,
  p_phone text default null,
  p_email text default null,
  p_promo_consent boolean default false,
  p_notify_consent boolean default false
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_table text := nullif(btrim(coalesce(p_table_number, '')), '');
  v_token text := nullif(btrim(coalesce(p_client_token, '')), '');
  v_reg jsonb;
  v_cust_id uuid;
  v_cust_email text;
  v_cust_name text;
begin
  if v_table is null or v_token is null or char_length(v_token) < 16 then
    return jsonb_build_object('ok', false, 'code', 'bad_table_client');
  end if;

  v_reg := public.register_customer_club(
    p_restaurant_id,
    p_name,
    coalesce(p_phone, ''),
    null,
    p_email,
    coalesce(p_promo_consent, false),
    coalesce(p_notify_consent, false)
  );

  if not coalesce((v_reg->>'ok')::boolean, false) then
    return v_reg;
  end if;

  v_cust_id := (v_reg->>'customer_id')::uuid;
  v_cust_email := nullif(btrim(coalesce(v_reg->>'email', '')), '');
  v_cust_name := nullif(btrim(coalesce(v_reg->>'name', '')), '');

  insert into public.table_customer_links (
    restaurant_id, table_number, client_token, customer_id, customer_email, updated_at
  ) values (
    p_restaurant_id, v_table, v_token, v_cust_id, v_cust_email, now()
  )
  on conflict (restaurant_id, table_number, client_token)
  do update set
    customer_id = excluded.customer_id,
    customer_email = coalesce(excluded.customer_email, public.table_customer_links.customer_email),
    updated_at = now();

  -- Vincular también a las comandas abiertas que ya haya enviado desde esa mesa/dispositivo
  update public.orders
     set customer_id = v_cust_id,
         customer_email = coalesce(v_cust_email, customer_email),
         client_name = coalesce(nullif(btrim(client_name), ''), v_cust_name)
   where restaurant_id = p_restaurant_id
     and table_number = v_table
     and client_token = v_token
     and status not in ('paid', 'cancelled')
     and created_at > now() - interval '24 hours';

  return v_reg;
end $$;

revoke all on function public.link_table_customer(uuid, text, text, text, text, text, boolean, boolean) from public, anon;
grant execute on function public.link_table_customer(uuid, text, text, text, text, text, boolean, boolean) to authenticated, service_role;

-- =====================================================================
-- RPC: Consultar cupones aplicados y cliente vinculado en una mesa
-- =====================================================================
create or replace function public.get_table_promo_status(
  p_restaurant_id uuid,
  p_table_number text,
  p_client_token text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_table text := nullif(btrim(coalesce(p_table_number, '')), '');
  v_token text := nullif(btrim(coalesce(p_client_token, '')), '');
  v_applied jsonb := '[]'::jsonb;
  v_linked jsonb := null;
  v_total_discount numeric := 0;
begin
  if v_table is null then
    return jsonb_build_object('ok', false, 'code', 'bad_table');
  end if;

  -- Si llama un usuario autenticado sin service_role, exigir rol de caja o admin del local
  if auth.uid() is not null then
    if public._caller_restaurant(array['cashier']) is distinct from p_restaurant_id
       and not public.is_restaurant_manager(p_restaurant_id) then
      return jsonb_build_object('ok', false, 'code', 'unauthorized');
    end if;
  elsif v_token is null or char_length(v_token) < 16 then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'order_id', o.id,
           'coupon_code', o.coupon_code,
           'discount_amount', o.discount_amount,
           'total_amount', o.total_amount,
           'customer_email', o.customer_email,
           'customer_id', o.customer_id
         ) order by o.created_at), '[]'::jsonb),
         coalesce(sum(o.discount_amount), 0)
    into v_applied, v_total_discount
    from public.orders o
   where o.restaurant_id = p_restaurant_id
     and o.table_number = v_table
     and o.status not in ('paid', 'cancelled')
     and o.created_at > now() - interval '48 hours'
     and (v_token is null or o.client_token = v_token)
     and (nullif(btrim(coalesce(o.coupon_code, '')), '') is not null or coalesce(o.discount_amount, 0) > 0);

  select jsonb_build_object(
           'customer_id', c.id,
           'name', c.name,
           'email', c.email,
           'phone', c.phone,
           'purchase_count', c.purchase_count,
           'is_registered', c.is_registered,
           'promo_consent', c.promo_consent
         )
    into v_linked
    from public.table_customer_links l
    join public.delivery_customers c on c.id = l.customer_id
   where l.restaurant_id = p_restaurant_id
     and l.table_number = v_table
     and (v_token is null or l.client_token = v_token)
     and l.updated_at > now() - interval '24 hours'
   order by l.updated_at desc
   limit 1;

  return jsonb_build_object(
    'ok', true,
    'promotions_active', public.promo_is_loyalty_ready(p_restaurant_id),
    'has_active_coupons', public.promo_has_active_coupons(p_restaurant_id),
    'applied_orders', v_applied,
    'total_discount', v_total_discount,
    'linked_customer', v_linked
  );
end $$;

revoke all on function public.get_table_promo_status(uuid, text, text) from public, anon;
grant execute on function public.get_table_promo_status(uuid, text, text) to authenticated, service_role;

-- =====================================================================
-- RPC: Validar y aplicar cupón de descuento a una mesa (cliente QR o cajero)
-- Rechaza cupones usados, vencidos, inactivos, truchos o de otro comercio.
-- =====================================================================
create or replace function public.apply_table_promo_coupon(
  p_restaurant_id uuid,
  p_table_number text,
  p_client_token text default null,
  p_order_ids uuid[] default null,
  p_code text default null,
  p_email text default null,
  p_phone text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_table text := nullif(btrim(coalesce(p_table_number, '')), '');
  v_token text := nullif(btrim(coalesce(p_client_token, '')), '');
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_eff_email text := public.promo_norm_email(p_email);
  v_eff_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_open_count int := 0;
  v_elig_ids uuid[];
  v_subtotal numeric := 0;
  v_val jsonb;
  v_coupon_id uuid;
  v_discount numeric := 0;
  v_remaining numeric := 0;
  v_cust_id uuid;
  v_ord record;
  v_idx int := 0;
  v_len int := 0;
  v_share numeric := 0;
begin
  if v_table is null then
    return jsonb_build_object('ok', false, 'code', 'bad_table');
  end if;

  if v_code = '' then
    return jsonb_build_object('ok', false, 'code', 'empty_code');
  end if;

  -- Seguridad:
  -- - Con p_client_token: solo puede tocar órdenes de su propio client_token.
  -- - Sin p_client_token (cajero/admin): requiere sesión con permiso del local.
  if v_token is not null then
    if char_length(v_token) < 16 then
      return jsonb_build_object('ok', false, 'code', 'bad_client');
    end if;
  else
    if auth.uid() is null then
      return jsonb_build_object('ok', false, 'code', 'unauthorized');
    end if;
    if public._caller_restaurant(array['cashier']) is distinct from p_restaurant_id
       and not public.is_restaurant_manager(p_restaurant_id) then
      return jsonb_build_object('ok', false, 'code', 'unauthorized');
    end if;
  end if;

  -- Contar comandas abiertas de la mesa/selección
  select count(*)
    into v_open_count
    from public.orders o
   where o.restaurant_id = p_restaurant_id
     and o.table_number = v_table
     and o.status not in ('paid', 'cancelled')
     and o.created_at > now() - interval '48 hours'
     and (v_token is null or o.client_token = v_token)
     and (p_order_ids is null or o.id = any(p_order_ids));

  if v_open_count = 0 then
    return jsonb_build_object('ok', false, 'code', 'no_open_orders');
  end if;

  -- Seleccionar y bloquear solo órdenes abiertas que aún NO tengan cupón aplicado
  select array_agg(o.id order by o.created_at),
         coalesce(sum(o.total_amount), 0)
    into v_elig_ids, v_subtotal
    from public.orders o
   where o.restaurant_id = p_restaurant_id
     and o.table_number = v_table
     and o.status not in ('paid', 'cancelled')
     and o.created_at > now() - interval '48 hours'
     and (v_token is null or o.client_token = v_token)
     and (p_order_ids is null or o.id = any(p_order_ids))
     and nullif(btrim(coalesce(o.coupon_code, '')), '') is null;

  if v_elig_ids is null or array_length(v_elig_ids, 1) = 0 then
    return jsonb_build_object('ok', false, 'code', 'order_already_discounted');
  end if;

  -- Evitar aplicar cupón si hay una solicitud de pago pendiente de confirmación en caja para esas comandas
  if exists (
    select 1 from public.table_payment_requests r
     where r.restaurant_id = p_restaurant_id
       and r.table_number = v_table
       and r.status = 'pending'
       and r.order_ids && v_elig_ids
  ) then
    return jsonb_build_object('ok', false, 'code', 'payment_pending');
  end if;

  -- Si el cliente está vinculado a la mesa, heredar su email/id para validar cupones personales/nivel
  if v_eff_email is null and v_eff_phone is null then
    select l.customer_id, coalesce(l.customer_email, c.email), nullif(btrim(coalesce(c.phone, '')), '')
      into v_cust_id, v_eff_email, v_eff_phone
      from public.table_customer_links l
      left join public.delivery_customers c on c.id = l.customer_id
     where l.restaurant_id = p_restaurant_id
       and l.table_number = v_table
       and (v_token is null or l.client_token = v_token)
       and l.updated_at > now() - interval '24 hours'
     order by l.updated_at desc
     limit 1;
  end if;

  if v_eff_email is null then
    select public.promo_norm_email(o.customer_email), o.customer_id
      into v_eff_email, v_cust_id
      from public.orders o
     where o.id = any(v_elig_ids)
       and (o.customer_email is not null or o.customer_id is not null)
     limit 1;
  end if;

  if v_cust_id is null and v_eff_email is not null then
    select id into v_cust_id
      from public.delivery_customers
     where restaurant_id = p_restaurant_id
       and lower(btrim(coalesce(email, ''))) = v_eff_email
     order by is_registered desc, purchase_count desc
     limit 1;
  end if;

  -- Validación estricta en servidor (mismo comercio, activo, no vencido, límite de usos, no usado por este cliente)
  v_val := public.validate_promo_coupon(
    p_restaurant_id,
    v_code,
    v_subtotal,
    v_eff_email,
    v_eff_phone
  );

  if not coalesce((v_val->>'ok')::boolean, false) then
    return v_val;
  end if;

  v_coupon_id := (v_val->>'coupon_id')::uuid;
  v_discount := least(v_subtotal, greatest(0, coalesce((v_val->>'discount_amount')::numeric, 0)));

  if v_discount <= 0 then
    return jsonb_build_object('ok', false, 'code', 'zero_discount');
  end if;

  -- Bloquear fila del cupón para evitar doble uso concurrente
  perform 1 from public.promo_coupons
   where id = v_coupon_id
     and is_active = true
     and (max_uses is null or used_count < max_uses)
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'max_uses_reached');
  end if;

  -- Registrar canje ligado a la primera orden de la tanda
  insert into public.promo_coupon_redemptions (
    restaurant_id, coupon_id, customer_id, customer_email, customer_phone,
    salon_order_id, discount_applied
  ) values (
    p_restaurant_id, v_coupon_id, v_cust_id, v_eff_email, v_eff_phone,
    v_elig_ids[1], v_discount
  ) on conflict (coupon_id, salon_order_id) where salon_order_id is not null do nothing;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'already_used');
  end if;

  update public.promo_coupons
     set used_count = used_count + 1
   where id = v_coupon_id;

  -- Distribuir el descuento proporcionalmente sobre las comandas abiertas elegibles
  v_len := array_length(v_elig_ids, 1);
  v_remaining := v_discount;
  v_idx := 0;

  for v_ord in
    select id, total_amount
      from public.orders
     where id = any(v_elig_ids)
     order by created_at asc
     for update
  loop
    v_idx := v_idx + 1;
    if v_idx = v_len or v_subtotal <= 0 then
      v_share := least(coalesce(v_ord.total_amount, 0), v_remaining);
    else
      v_share := least(
        coalesce(v_ord.total_amount, 0),
        round(v_discount * (coalesce(v_ord.total_amount, 0) / v_subtotal), 2)
      );
      v_share := least(v_share, v_remaining);
    end if;

    v_remaining := round(greatest(0, v_remaining - v_share), 2);

    update public.orders
       set coupon_code = v_val->>'code',
           discount_amount = coalesce(discount_amount, 0) + v_share,
           total_amount = greatest(0, round(coalesce(total_amount, 0) - v_share, 2)),
           customer_id = coalesce(customer_id, v_cust_id),
           customer_email = coalesce(customer_email, v_eff_email)
     where id = v_ord.id;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'coupon_id', v_coupon_id,
    'code', v_val->>'code',
    'title', v_val->>'title',
    'discount_type', v_val->>'discount_type',
    'discount_value', (v_val->>'discount_value')::numeric,
    'discount_amount', v_discount,
    'original_subtotal', v_subtotal,
    'final_total', greatest(0, round(v_subtotal - v_discount, 2))
  );
end $$;

revoke all on function public.apply_table_promo_coupon(uuid, text, text, uuid[], text, text, text) from public, anon;
grant execute on function public.apply_table_promo_coupon(uuid, text, text, uuid[], text, text, text) to authenticated, service_role;

-- =====================================================================
-- Trigger automático e idempotente para compras en Mesas (Salón)
-- Al cobrarse la mesa (orders.status -> 'paid'):
--   - Suma 1 visita/compra por transacción de cobro y por cliente registrado con consentimiento
--   - Acumula total_spent de todas las comandas cobradas al cliente
--   - Emite cupón automático si alcanza el hito configurado
-- =====================================================================
create or replace function public.process_salon_order_loyalty()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_cust public.delivery_customers%rowtype;
  v_set public.promo_settings%rowtype;
  v_link record;
  v_visit_key text;
  v_event_id uuid;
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
  if new.status <> 'paid' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'paid' then
    return new;
  end if;

  -- Ignorar órdenes espejo de delivery o venta rápida (tienen su propio registro)
  if new.delivery_id is not null or coalesce(new.source, '') = 'quick_sale' then
    return new;
  end if;

  -- Si ya procesamos exactamente esta comanda de salón, no volver a sumar
  if exists (select 1 from public.loyalty_purchase_events where salon_order_id = new.id) then
    return new;
  end if;

  -- Resolver cliente registrado asociado a la comanda o a la mesa/dispositivo
  if new.customer_id is not null then
    select * into v_cust from public.delivery_customers where id = new.customer_id;
  end if;

  if v_cust.id is null
     and nullif(btrim(coalesce(new.client_token, '')), '') is not null
     and nullif(btrim(coalesce(new.table_number, '')), '') is not null then
    select customer_id into v_link
      from public.table_customer_links
     where restaurant_id = new.restaurant_id
       and table_number = btrim(new.table_number)
       and client_token = btrim(new.client_token)
     limit 1;
    if found then
      select * into v_cust from public.delivery_customers where id = v_link.customer_id;
    end if;
  end if;

  if v_cust.id is null and public.promo_norm_email(new.customer_email) is not null then
    select * into v_cust from public.delivery_customers
     where restaurant_id = new.restaurant_id
       and lower(btrim(coalesce(email, ''))) = public.promo_norm_email(new.customer_email)
     order by is_registered desc limit 1;
  end if;

  if v_cust.id is null then
    return new;
  end if;

  -- Regla clave: solo cuenta si está registrado y aceptó promos o notificaciones
  if not (coalesce(v_cust.is_registered, false) and (coalesce(v_cust.promo_consent, false) or coalesce(v_cust.notify_consent, false))) then
    return new;
  end if;

  -- Acumular gasto real de esta comanda cobrada
  update public.delivery_customers
     set total_spent = total_spent + coalesce(new.total_amount, 0),
         last_purchase_at = now()
   where id = v_cust.id;

  -- Clave única por transacción de cobro y cliente:
  -- si cobró 3 rondas juntas en la mesa, cuenta como 1 compra (1 visita).
  v_visit_key := 'salon:' || txid_current()::text || ':' || v_cust.id::text;

  insert into public.loyalty_purchase_events (
    restaurant_id, customer_id, salon_order_id, visit_key, purchase_number, awarded_coupon_id
  ) values (
    new.restaurant_id, v_cust.id, new.id, v_visit_key, v_cust.purchase_count + 1, null
  )
  on conflict (visit_key) where visit_key is not null do nothing
  returning id into v_event_id;

  -- Si v_event_id es null, otra comanda del mismo cobro ya sumó la visita y evaluó el premio
  if v_event_id is null then
    return new;
  end if;

  update public.delivery_customers
     set purchase_count = purchase_count + 1,
         last_purchase_at = now()
   where id = v_cust.id
   returning purchase_count into v_new_count;

  update public.loyalty_purchase_events
     set purchase_number = v_new_count
   where id = v_event_id;

  select * into v_set from public.promo_settings where restaurant_id = new.restaurant_id;

  if public.promo_is_loyalty_ready(new.restaurant_id) then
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
          null;
        end;
      end loop;
    end if;
  end if;

  if v_awarded_id is not null then
    update public.loyalty_purchase_events
       set awarded_coupon_id = v_awarded_id
     where id = v_event_id;
  end if;

  return new;
exception when others then
  return new; -- Nunca trabar el cobro de una mesa
end $$;

drop trigger if exists trg_salon_order_loyalty on public.orders;
create trigger trg_salon_order_loyalty
  after update of status on public.orders
  for each row execute function public.process_salon_order_loyalty();

revoke execute on function public.process_salon_order_loyalty() from public, anon, authenticated;

-- =====================================================================
-- 5) Extensión a Mostrador / Venta Rápida (AdminQuickSale)
-- =====================================================================
alter table if exists public.quick_sales
  add column if not exists customer_id uuid null references public.delivery_customers(id) on delete set null,
  add column if not exists customer_email text,
  add column if not exists coupon_code text,
  add column if not exists discount_amount numeric(12,2) not null default 0;

alter table public.promo_coupon_redemptions
  add column if not exists quick_sale_ref text null;

create unique index if not exists promo_redemptions_coupon_qs_uidx
  on public.promo_coupon_redemptions (coupon_id, quick_sale_ref)
  where quick_sale_ref is not null;

-- Buscar cliente registrado desde mostrador/caja (por email o teléfono)
create or replace function public.lookup_counter_customer(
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
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  if public._caller_restaurant(array['cashier']) is distinct from p_restaurant_id
     and not public.is_restaurant_manager(p_restaurant_id) then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;

  if v_email is null and v_phone_digits is null then
    return jsonb_build_object('ok', false, 'code', 'contact_required');
  end if;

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

  if v_cust.id is null then
    return jsonb_build_object('ok', true, 'found', false);
  end if;

  select * into v_set from public.promo_settings where restaurant_id = p_restaurant_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'code', c.code,
    'title', c.title,
    'discount_type', c.discount_type,
    'discount_value', c.discount_value,
    'min_order_amount', c.min_order_amount,
    'expires_at', c.expires_at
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
    'found', true,
    'customer', jsonb_build_object(
      'id', v_cust.id,
      'name', v_cust.name,
      'email', v_cust.email,
      'phone', v_cust.phone,
      'is_registered', v_cust.is_registered,
      'promo_consent', v_cust.promo_consent,
      'notify_consent', v_cust.notify_consent,
      'purchase_count', v_cust.purchase_count
    ),
    'purchases_required', coalesce(v_set.purchases_required, 5),
    'coupons', v_coupons
  );
end $$;

revoke all on function public.lookup_counter_customer(uuid, text, text) from public, anon;
grant execute on function public.lookup_counter_customer(uuid, text, text) to authenticated, service_role;

-- Registrar/canjear cupón y sumar compra de fidelización en Venta Rápida / Mostrador
create or replace function public.redeem_quick_sale_promo(
  p_restaurant_id uuid,
  p_sale_ref text,
  p_name text default null,
  p_email text default null,
  p_phone text default null,
  p_register_consent boolean default false,
  p_coupon_code text default null,
  p_subtotal numeric default 0,
  p_method_factor numeric default 1
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_ref text := nullif(btrim(coalesce(p_sale_ref, '')), '');
  v_email text := public.promo_norm_email(p_email);
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_phone_digits text := public.promo_norm_phone(p_phone);
  v_code text := upper(btrim(coalesce(p_coupon_code, '')));
  v_sub numeric := round(greatest(0, coalesce(p_subtotal, 0)), 2);
  v_factor numeric := greatest(0, coalesce(p_method_factor, 1));
  v_reg jsonb;
  v_cust public.delivery_customers%rowtype;
  v_val jsonb;
  v_coupon_id uuid;
  v_discount numeric := 0;
  v_net_sub numeric;
  v_final numeric;
  v_visit_key text;
  v_event_id uuid;
  v_new_count int;
  v_set public.promo_settings%rowtype;
  v_awarded_id uuid := null;
  v_awarded_coupon jsonb := null;
  v_tier jsonb;
  v_tier_purchases int;
  v_tier_val numeric;
  v_tier_type text;
  v_tier_days int;
  v_tier_min numeric;
  v_tier_title text;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  if public._caller_restaurant(array['cashier']) is distinct from p_restaurant_id
     and not public.is_restaurant_manager(p_restaurant_id) then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;

  if v_ref is null or char_length(v_ref) < 8 then
    return jsonb_build_object('ok', false, 'code', 'bad_sale_ref');
  end if;

  -- 1) Si el cliente aceptó registrarse en el club en mostrador (checkbox explícito)
  if coalesce(p_register_consent, false) then
    v_reg := public.register_customer_club(
      p_restaurant_id,
      coalesce(nullif(btrim(p_name), ''), 'Cliente Mostrador'),
      coalesce(v_phone, ''),
      null,
      v_email,
      true,
      true
    );
    if not coalesce((v_reg->>'ok')::boolean, false) then
      return v_reg;
    end if;
    select * into v_cust from public.delivery_customers where id = (v_reg->>'customer_id')::uuid;
  else
    -- Solo identificar si ya existía registrado (sin registrar a la fuerza si no marcó la casilla)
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
  end if;

  -- 2) Validar y canjear cupón si se ingresó código
  if v_code <> '' then
    v_val := public.validate_promo_coupon(
      p_restaurant_id,
      v_code,
      v_sub,
      coalesce(v_email, v_cust.email),
      coalesce(v_phone, v_cust.phone)
    );
    if not coalesce((v_val->>'ok')::boolean, false) then
      return v_val;
    end if;

    v_coupon_id := (v_val->>'coupon_id')::uuid;
    v_discount := least(v_sub, greatest(0, coalesce((v_val->>'discount_amount')::numeric, 0)));

    perform 1 from public.promo_coupons
     where id = v_coupon_id
       and is_active = true
       and (max_uses is null or used_count < max_uses)
     for update;

    if not found then
      return jsonb_build_object('ok', false, 'code', 'max_uses_reached');
    end if;

    insert into public.promo_coupon_redemptions (
      restaurant_id, coupon_id, customer_id, customer_email, customer_phone,
      quick_sale_ref, discount_applied
    ) values (
      p_restaurant_id,
      v_coupon_id,
      v_cust.id,
      coalesce(v_email, v_cust.email),
      coalesce(v_phone, v_cust.phone),
      v_ref,
      v_discount
    ) on conflict (coupon_id, quick_sale_ref) where quick_sale_ref is not null do nothing;

    if not found then
      return jsonb_build_object('ok', false, 'code', 'already_used');
    end if;

    update public.promo_coupons
       set used_count = used_count + 1
     where id = v_coupon_id;
  end if;

  v_net_sub := greatest(0, round(v_sub - v_discount, 2));
  v_final := greatest(0, round(v_net_sub * v_factor, 2));

  -- 3) Sumar compra al contador solo si está registrado y aceptó promos/notificaciones
  if v_cust.id is not null
     and coalesce(v_cust.is_registered, false)
     and (coalesce(v_cust.promo_consent, false) or coalesce(v_cust.notify_consent, false)) then
    v_visit_key := 'qs:' || p_restaurant_id::text || ':' || v_ref;

    insert into public.loyalty_purchase_events (
      restaurant_id, customer_id, visit_key, purchase_number, awarded_coupon_id
    ) values (
      p_restaurant_id, v_cust.id, v_visit_key, v_cust.purchase_count + 1, null
    )
    on conflict (visit_key) where visit_key is not null do nothing
    returning id into v_event_id;

    if v_event_id is not null then
      update public.delivery_customers
         set purchase_count = purchase_count + 1,
             total_spent = total_spent + v_final,
             last_purchase_at = now()
       where id = v_cust.id
       returning purchase_count into v_new_count;

      update public.loyalty_purchase_events
         set purchase_number = v_new_count
       where id = v_event_id;

      select * into v_set from public.promo_settings where restaurant_id = p_restaurant_id;

      if public.promo_is_loyalty_ready(p_restaurant_id) then
        if v_set.restaurant_id is not null and coalesce(v_set.reward_discount_value, 0) > 0 then
          if (coalesce(v_set.reward_repeat, true) and (v_new_count % greatest(1, v_set.purchases_required) = 0))
             or (not coalesce(v_set.reward_repeat, true) and v_new_count = greatest(1, v_set.purchases_required)) then
            v_awarded_id := public.promo_issue_loyalty_coupon(
              p_restaurant_id,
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
                    p_restaurant_id, v_cust.id, v_cust.email,
                    v_tier_title, v_tier_type, v_tier_val, v_tier_min, v_tier_days
                  ),
                  v_awarded_id
                );
              end if;
            exception when others then
              null;
            end;
          end loop;
        end if;
      end if;

      if v_awarded_id is not null then
        update public.loyalty_purchase_events
           set awarded_coupon_id = v_awarded_id
         where id = v_event_id;

        select jsonb_build_object(
          'id', id,
          'code', code,
          'discount_type', discount_type,
          'discount_value', discount_value
        ) into v_awarded_coupon
        from public.promo_coupons where id = v_awarded_id;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'customer_id', v_cust.id,
    'customer_email', coalesce(v_cust.email, v_email),
    'purchase_count', coalesce(v_new_count, v_cust.purchase_count, 0),
    'coupon_code', case when v_discount > 0 then v_val->>'code' else null end,
    'coupon_title', case when v_discount > 0 then v_val->>'title' else null end,
    'discount_amount', v_discount,
    'net_subtotal', v_net_sub,
    'final_amount', v_final,
    'awarded_coupon', v_awarded_coupon
  );
end $$;

revoke all on function public.redeem_quick_sale_promo(uuid, text, text, text, text, boolean, text, numeric, numeric) from public, anon;
grant execute on function public.redeem_quick_sale_promo(uuid, text, text, text, text, boolean, text, numeric, numeric) to authenticated, service_role;

-- =====================================================================
-- 6) Activación real: solo mostrar promociones/cupones si están encendidos y con datos
-- =====================================================================
create or replace function public.promo_is_loyalty_ready(p_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1
      from public.promo_settings s
     where s.restaurant_id = p_restaurant_id
       and s.loyalty_enabled = true
       and (
         (coalesce(s.purchases_required, 0) >= 1 and coalesce(s.reward_discount_value, 0) > 0)
         or exists (
           select 1
             from jsonb_array_elements(case when jsonb_typeof(s.tiers) = 'array' then s.tiers else '[]'::jsonb end) t
            where coalesce((t->>'purchases')::int, 0) > 0
              and coalesce((t->>'discount_value')::numeric, 0) > 0
         )
       )
  );
$$;

revoke all on function public.promo_is_loyalty_ready(uuid) from public;
grant execute on function public.promo_is_loyalty_ready(uuid) to anon, authenticated, service_role;

create or replace function public.promo_has_active_coupons(p_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1
      from public.promo_coupons c
     where c.restaurant_id = p_restaurant_id
       and c.is_active = true
       and coalesce(c.discount_value, 0) > 0
       and (c.expires_at is null or c.expires_at > now())
       and (c.max_uses is null or c.used_count < c.max_uses)
  );
$$;

revoke all on function public.promo_has_active_coupons(uuid) from public;
grant execute on function public.promo_has_active_coupons(uuid) to anon, authenticated, service_role;

-- Capacidades para pantallas internas de caja/mostrador
create or replace function public.get_promo_capabilities(p_restaurant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  if public._caller_restaurant(array['cashier']) is distinct from p_restaurant_id
     and not public.is_restaurant_manager(p_restaurant_id) then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;

  return jsonb_build_object(
    'ok', true,
    'promotions_active', public.promo_is_loyalty_ready(p_restaurant_id),
    'has_active_coupons', public.promo_has_active_coupons(p_restaurant_id)
  );
end $$;

revoke all on function public.get_promo_capabilities(uuid) from public, anon;
grant execute on function public.get_promo_capabilities(uuid) to authenticated, service_role;

-- Actualizar get_customer_loyalty_status para NO reportar fidelización activa si está apagada o vacía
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
  v_loyalty_ready boolean := public.promo_is_loyalty_ready(p_restaurant_id);
  v_has_coupons boolean := public.promo_has_active_coupons(p_restaurant_id);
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
    'promotions_active', v_loyalty_ready,
    'has_active_coupons', v_has_coupons,
    'registered', coalesce(v_cust.is_registered, false),
    'promo_consent', coalesce(v_cust.promo_consent, false),
    'notify_consent', coalesce(v_cust.notify_consent, false),
    'purchase_count', coalesce(v_cust.purchase_count, 0),
    'settings', jsonb_build_object(
      'loyalty_enabled', v_loyalty_ready,
      'purchases_required', coalesce(v_set.purchases_required, 5),
      'reward_discount_type', coalesce(v_set.reward_discount_type, 'percent'),
      'reward_discount_value', coalesce(v_set.reward_discount_value, 0),
      'reward_repeat', coalesce(v_set.reward_repeat, true),
      'tiers', coalesce(v_set.tiers, '[]'::jsonb)
    ),
    'coupons', v_coupons
  );
end $$;

revoke all on function public.get_customer_loyalty_status(uuid, text, text) from public;
grant execute on function public.get_customer_loyalty_status(uuid, text, text) to anon, authenticated;

-- Actualizar register_customer_club para devolver el mismo estado real de promociones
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
  v_loyalty_ready boolean := public.promo_is_loyalty_ready(p_restaurant_id);
  v_has_coupons boolean := public.promo_has_active_coupons(p_restaurant_id);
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
    'promotions_active', v_loyalty_ready,
    'has_active_coupons', v_has_coupons,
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
      'loyalty_enabled', v_loyalty_ready,
      'purchases_required', coalesce(v_set.purchases_required, 5),
      'reward_discount_type', coalesce(v_set.reward_discount_type, 'percent'),
      'reward_discount_value', coalesce(v_set.reward_discount_value, 0),
      'reward_repeat', coalesce(v_set.reward_repeat, true),
      'tiers', coalesce(v_set.tiers, '[]'::jsonb)
    ),
    'coupons', v_coupons
  );
end $$;

revoke all on function public.register_customer_club(uuid, text, text, text, text, boolean, boolean) from public;
grant execute on function public.register_customer_club(uuid, text, text, text, text, boolean, boolean) to anon, authenticated;

-- Actualizar trigger de delivery para no emitir premios si promociones está apagado o vacío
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

  if exists (select 1 from public.loyalty_purchase_events where delivery_order_id = new.id) then
    return new;
  end if;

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

  if not (coalesce(v_cust.is_registered, false) and (coalesce(v_cust.promo_consent, false) or coalesce(v_cust.notify_consent, false))) then
    return new;
  end if;

  update public.delivery_customers
     set purchase_count = purchase_count + 1,
         total_spent = total_spent + coalesce(new.total_amount, 0),
         last_purchase_at = now()
   where id = v_cust.id
   returning purchase_count into v_new_count;

  if public.promo_is_loyalty_ready(new.restaurant_id) then
    select * into v_set from public.promo_settings where restaurant_id = new.restaurant_id;

    if coalesce(v_set.reward_discount_value, 0) > 0 then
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
  return new;
end $$;

revoke execute on function public.process_delivery_order_loyalty() from public, anon, authenticated;
