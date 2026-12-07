-- =====================================================================
-- Fase 8: Recetas, costo por plato, empaque por canal y descuento
--         automático e idempotente al entregar pedidos.
-- Idempotente: se puede volver a ejecutar sin romper datos.
-- =====================================================================

-- 1) Tablas de recetas por plato del menú
create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  notes text null check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, menu_item_id)
);

create index if not exists recipes_rest_idx on public.recipes (restaurant_id);
create index if not exists recipes_menu_idx on public.recipes (menu_item_id);

create table if not exists public.recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  inventory_product_id uuid not null references public.inventory_products(id) on delete cascade,
  quantity numeric(12,4) not null check (quantity > 0),
  unit_label text not null default 'unidad' check (char_length(btrim(unit_label)) between 1 and 30),
  waste_pct numeric(5,2) not null default 0 check (waste_pct >= 0 and waste_pct < 100),
  channel_scope text not null default 'always' check (channel_scope in ('always', 'takeaway', 'dine_in')),
  item_kind text not null default 'ingredient' check (item_kind in ('ingredient', 'packaging')),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists recipe_ingredients_recipe_idx on public.recipe_ingredients (recipe_id, sort_order);
create index if not exists recipe_ingredients_prod_idx on public.recipe_ingredients (inventory_product_id);
create index if not exists recipe_ingredients_rest_idx on public.recipe_ingredients (restaurant_id);

-- 2) Registro de idempotencia: cada pedido entregado descuenta una sola vez
create table if not exists public.recipe_order_deductions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  source_table text not null check (source_table in ('orders', 'delivery_orders')),
  source_id uuid not null,
  channel text not null check (channel in ('salon', 'delivery', 'counter')),
  stock_entry_id uuid null references public.stock_entries(id) on delete set null,
  total_cost numeric(12,2) not null default 0,
  deducted_at timestamptz not null default now(),
  unique (source_table, source_id)
);

create index if not exists recipe_order_deductions_rest_idx
  on public.recipe_order_deductions (restaurant_id, deducted_at desc);

-- 3) Extender stock_entries para vincular descuentos automáticos por pedido
alter table public.stock_entries
  add column if not exists order_source_table text null,
  add column if not exists order_source_id uuid null,
  add column if not exists order_label text null;

alter table public.stock_entries drop constraint if exists stock_entries_type_chk;
alter table public.stock_entries
  add constraint stock_entries_type_chk
  check (entry_type in ('purchase', 'withdrawal', 'adjustment_in', 'adjustment_out', 'recipe_sale'));

create index if not exists stock_entries_order_idx
  on public.stock_entries (order_source_table, order_source_id)
  where order_source_id is not null;

-- 4) RLS para recipes, recipe_ingredients y recipe_order_deductions
alter table public.recipes enable row level security;
alter table public.recipe_ingredients enable row level security;
alter table public.recipe_order_deductions enable row level security;

drop policy if exists owner_all on public.recipes;
create policy owner_all on public.recipes for all to authenticated
  using (public.is_restaurant_manager(restaurant_id))
  with check (public.is_restaurant_manager(restaurant_id));

drop policy if exists staff_read on public.recipes;
create policy staff_read on public.recipes for select to authenticated
  using (public.staff_has(restaurant_id, array['cashier', 'waiter', 'kitchen']));

drop policy if exists inventory_module_gate on public.recipes;
create policy inventory_module_gate on public.recipes as restrictive for all to authenticated
  using (public.restaurant_has_module(restaurant_id, 'inventory'))
  with check (public.restaurant_has_module(restaurant_id, 'inventory'));

drop policy if exists owner_all on public.recipe_ingredients;
create policy owner_all on public.recipe_ingredients for all to authenticated
  using (public.is_restaurant_manager(restaurant_id))
  with check (public.is_restaurant_manager(restaurant_id));

drop policy if exists staff_read on public.recipe_ingredients;
create policy staff_read on public.recipe_ingredients for select to authenticated
  using (public.staff_has(restaurant_id, array['cashier', 'waiter', 'kitchen']));

drop policy if exists inventory_module_gate on public.recipe_ingredients;
create policy inventory_module_gate on public.recipe_ingredients as restrictive for all to authenticated
  using (public.restaurant_has_module(restaurant_id, 'inventory'))
  with check (public.restaurant_has_module(restaurant_id, 'inventory'));

drop policy if exists owner_read on public.recipe_order_deductions;
create policy owner_read on public.recipe_order_deductions for select to authenticated
  using (public.is_restaurant_manager(restaurant_id));

revoke all on public.recipes from anon;
grant select, insert, update, delete on public.recipes to authenticated;

revoke all on public.recipe_ingredients from anon;
grant select, insert, update, delete on public.recipe_ingredients to authenticated;

revoke all on public.recipe_order_deductions from anon;
grant select on public.recipe_order_deductions to authenticated;

-- 5) Conversión automática de unidades (kg <-> g <-> mg, L <-> ml <-> cl, docena <-> unidad)
create or replace function private.recipe_norm_unit(p_u text)
returns text
language sql
immutable
as $$
  select case lower(btrim(coalesce(p_u, 'unidad')))
    when 'kg' then 'kg' when 'kilo' then 'kg' when 'kilos' then 'kg' when 'kilogramo' then 'kg' when 'kilogramos' then 'kg'
    when 'g' then 'g' when 'gr' then 'g' when 'grs' then 'g' when 'gramo' then 'g' when 'gramos' then 'g'
    when 'mg' then 'mg' when 'miligramo' then 'mg' when 'miligramos' then 'mg'
    when 'lb' then 'lb' when 'libra' then 'lb' when 'libras' then 'lb'
    when 'oz' then 'oz' when 'onza' then 'oz' when 'onzas' then 'oz'
    when 'l' then 'l' when 'lt' then 'l' when 'lts' then 'l' when 'litro' then 'l' when 'litros' then 'l'
    when 'ml' then 'ml' when 'cc' then 'ml' when 'mililitro' then 'ml' when 'mililitros' then 'ml'
    when 'cl' then 'cl' when 'centilitro' then 'cl' when 'centilitros' then 'cl'
    when 'u' then 'unidad' when 'un' then 'unidad' when 'uni' then 'unidad' when 'unidad' then 'unidad' when 'unidades' then 'unidad' when 'unit' then 'unidad' when 'units' then 'unidad' when 'pza' then 'unidad' when 'pz' then 'unidad' when 'pieza' then 'unidad' when 'piezas' then 'unidad'
    when 'doc' then 'docena' when 'docena' then 'docena' when 'docenas' then 'docena' when 'dz' then 'docena'
    else lower(btrim(coalesce(p_u, 'unidad')))
  end;
$$;

create or replace function private.recipe_unit_factor(p_from text, p_to text)
returns numeric
language plpgsql
immutable
as $$
declare
  f text := private.recipe_norm_unit(p_from);
  t text := private.recipe_norm_unit(p_to);
  v_from_g numeric;
  v_to_g numeric;
  v_from_ml numeric;
  v_to_ml numeric;
begin
  if f = t then return 1; end if;

  -- Masa (base: gramos)
  v_from_g := case f when 'kg' then 1000 when 'g' then 1 when 'mg' then 0.001 when 'lb' then 453.59237 when 'oz' then 28.349523 else null end;
  v_to_g   := case t when 'kg' then 1000 when 'g' then 1 when 'mg' then 0.001 when 'lb' then 453.59237 when 'oz' then 28.349523 else null end;
  if v_from_g is not null and v_to_g is not null then
    return v_from_g / v_to_g;
  end if;

  -- Volumen (base: mililitros)
  v_from_ml := case f when 'l' then 1000 when 'cl' then 10 when 'ml' then 1 else null end;
  v_to_ml   := case t when 'l' then 1000 when 'cl' then 10 when 'ml' then 1 else null end;
  if v_from_ml is not null and v_to_ml is not null then
    return v_from_ml / v_to_ml;
  end if;

  -- Conteo (docena <-> unidad)
  if f = 'docena' and t = 'unidad' then return 12; end if;
  if f = 'unidad' and t = 'docena' then return 1.0 / 12.0; end if;

  -- Unidades incompatibles: 1:1 como respaldo seguro
  return 1;
end $$;

-- 6) Actualizar register_stock_entry para guardar prev_cost en compras (detección de subas de costo)
create or replace function public.register_stock_entry(
  p_type text, p_supplier_id uuid, p_items jsonb, p_notes text default null,
  p_reason text default null, p_entry_date date default current_date
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_rid uuid := public._caller_restaurant(array['cashier','waiter']);
  v_meta jsonb := coalesce(auth.jwt() -> 'app_metadata', '{}'::jsonb);
  v_staff boolean := coalesce(v_meta ->> 'staff', '') = 'true';
  v_role text; v_name text; v_n int; v_cnt int; v_total numeric := 0;
  v_out jsonb := '[]'::jsonb; r record; p public.inventory_products%rowtype;
  v_sign int; v_after numeric; v_cost numeric; v_prev_cost numeric; v_id uuid;
begin
  if v_rid is null then raise exception 'sin permiso'; end if;
  if not public.restaurant_has_module(v_rid, 'inventory') then raise exception 'modulo inventario no contratado'; end if;
  if p_type not in ('purchase','withdrawal','adjustment_in','adjustment_out') then raise exception 'tipo de movimiento invalido'; end if;
  if p_type <> 'purchase' and nullif(btrim(coalesce(p_reason,'')), '') is null then raise exception 'indica el motivo'; end if;
  if p_entry_date is null or p_entry_date > current_date + 1 or p_entry_date < current_date - 400 then raise exception 'fecha invalida'; end if;
  if jsonb_typeof(p_items) <> 'array' then raise exception 'items invalidos'; end if;
  v_n := jsonb_array_length(p_items);
  if v_n < 1 or v_n > 50 then raise exception 'cantidad de lineas invalida'; end if;
  if p_supplier_id is not null and not exists (select 1 from public.suppliers where id = p_supplier_id and restaurant_id = v_rid) then
    raise exception 'proveedor invalido';
  end if;

  if v_staff then
    v_role := v_meta ->> 'role';
    if v_role = 'waiter' then
      select name into v_name from public.waiters where id = public.current_waiter_id() and restaurant_id = v_rid;
    else
      v_name := nullif(v_meta ->> 'name', '');
    end if;
    v_name := coalesce(v_name, initcap(v_role));
  else
    v_role := 'owner';
    v_name := coalesce((select nullif(name,'') from public.profiles where id = auth.uid()), 'Owner');
  end if;

  v_sign := case when p_type in ('purchase','adjustment_in') then 1 else -1 end;

  create temp table if not exists _stock_lines (pid uuid primary key, qty numeric, unit_cost numeric) on commit drop;
  delete from _stock_lines;
  for r in select * from jsonb_array_elements(p_items) e loop
    begin
      insert into _stock_lines (pid, qty, unit_cost)
      values ((r.e ->> 'product_id')::uuid, (r.e ->> 'qty')::numeric, coalesce(nullif(r.e ->> 'unit_cost','')::numeric, 0))
      on conflict (pid) do update set qty = _stock_lines.qty + excluded.qty,
        unit_cost = case when excluded.unit_cost > 0 then excluded.unit_cost else _stock_lines.unit_cost end;
    exception when invalid_text_representation or numeric_value_out_of_range or not_null_violation then
      raise exception 'linea invalida';
    end;
  end loop;
  if exists (select 1 from _stock_lines where qty is null or qty <= 0 or qty > 1000000 or unit_cost < 0 or unit_cost > 100000000) then
    raise exception 'cantidad o costo invalido';
  end if;
  select count(*) into v_cnt from _stock_lines;
  if (select count(*) from public.inventory_products ip join _stock_lines l on l.pid = ip.id
        where ip.restaurant_id = v_rid and ip.is_active) <> v_cnt then
    raise exception 'producto invalido o inactivo';
  end if;

  perform set_config('app.stock_write', 'on', true);
  for p in
    select ip.* from public.inventory_products ip join _stock_lines l on l.pid = ip.id
    where ip.restaurant_id = v_rid order by ip.id for update of ip
  loop
    select qty, unit_cost into r from _stock_lines where pid = p.id;
    v_after := coalesce(p.stock_quantity, 0) + v_sign * r.qty;
    if v_after < 0 then raise exception 'stock insuficiente: %', p.name; end if;
    v_prev_cost := coalesce(p.cost_price, 0);
    v_cost := case when p_type = 'purchase' then r.unit_cost else v_prev_cost end;
    if p_type = 'purchase' then v_total := v_total + r.qty * r.unit_cost; end if;
    update public.inventory_products
       set stock_quantity = v_after,
           cost_price = case when p_type = 'purchase' and r.unit_cost > 0 then r.unit_cost else cost_price end,
           updated_at = now()
     where id = p.id;
    v_out := v_out || jsonb_build_object(
      'product_id', p.id, 'name', p.name, 'unit', p.unit_label, 'qty', r.qty,
      'unit_cost', v_cost, 'prev_cost', v_prev_cost,
      'stock_before', coalesce(p.stock_quantity, 0), 'stock_after', v_after
    );
  end loop;
  perform set_config('app.stock_write', 'off', true);

  insert into public.stock_entries (restaurant_id, supplier_id, receiver_name, entry_date, total_cost, notes, entry_type, items,
                                    withdrawal_reason, created_by, created_by_role, created_by_name)
  values (v_rid, p_supplier_id, v_name, p_entry_date, round(v_total, 2), nullif(btrim(coalesce(p_notes,'')), ''), p_type, v_out,
          nullif(btrim(coalesce(p_reason,'')), ''), auth.uid(), v_role, v_name)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'total_cost', round(v_total, 2), 'items', v_out);
end $$;

-- 7) No saturar los avisos de caja por cada descuento automático de entrega
--    (los avisos de stock mínimo / faltante se siguen disparando normalmente).
create or replace function public.notify_stock_movement()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.entry_type = 'recipe_sale' then
    return new;
  end if;
  if coalesce(new.created_by_role, '') <> 'cashier' then
    insert into public.notifications (restaurant_id, table_number, type, status, group_name, message)
    values (
      new.restaurant_id, 'STOCK', 'stock_movement', 'sent', 'Stock',
      'Stock: ' || coalesce(new.entry_type, 'movimiento') || coalesce(' · ' || nullif(new.created_by_name, ''), '')
    );
  end if;
  return new;
exception when others then
  return new;
end $$;

-- 8) Descuento automático e idempotente de recetas al entregar pedidos
--    - No bloquea jamás la entrega aunque el stock sea 0 o insuficiente (descuenta hasta 0)
--    - Dispara aviso stock_low si un insumo queda en 0 o bajo mínimo
--    - Aplica despiece de empaque por canal ('always' | 'takeaway' | 'dine_in')
create or replace function private.deduct_recipes_for_order(
  p_restaurant_id uuid,
  p_source_table text,
  p_source_id uuid,
  p_channel text,
  p_items jsonb,
  p_order_label text default null
) returns void
language plpgsql
security definer
set search_path to 'public', 'private', 'extensions'
as $$
declare
  v_deduction_id uuid;
  v_item jsonb;
  v_qty numeric;
  v_menu_id uuid;
  v_inv_id uuid;
  v_raw_id text;
  v_recipe_id uuid;
  v_ing record;
  v_factor numeric;
  v_base_qty numeric;
  v_waste_qty numeric;
  v_req_qty numeric;
  v_prod public.inventory_products%rowtype;
  v_before numeric;
  v_after numeric;
  v_shortfall numeric;
  v_unit_cost numeric;
  v_line_cost numeric;
  v_line_waste_cost numeric;
  v_total_cost numeric := 0;
  v_out jsonb := '[]'::jsonb;
  v_entry_id uuid;
  v_notif_id uuid;
  v_local_date date;
  v_tz text;
begin
  if p_restaurant_id is null or p_source_id is null then return; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then return; end if;
  if not public.restaurant_has_module(p_restaurant_id, 'inventory') then return; end if;

  -- Idempotencia atómica: si este pedido ya se procesó, salir inmediatamente
  insert into public.recipe_order_deductions (restaurant_id, source_table, source_id, channel)
  values (p_restaurant_id, p_source_table, p_source_id, p_channel)
  on conflict (source_table, source_id) do nothing
  returning id into v_deduction_id;

  if v_deduction_id is null then return; end if;

  -- Acumulador temporal por insumo
  create temp table if not exists _recipe_deduct_acc (
    product_id uuid primary key,
    req_qty numeric not null default 0,
    waste_qty numeric not null default 0
  ) on commit drop;
  delete from _recipe_deduct_acc;

  for v_item in select * from jsonb_array_elements(p_items) loop
    begin
      v_qty := greatest(0, coalesce(nullif(v_item ->> 'qty', '')::numeric, nullif(v_item ->> 'quantity', '')::numeric, 0));
    exception when others then
      v_qty := 0;
    end;
    if v_qty <= 0 then continue; end if;

    v_raw_id := coalesce(nullif(btrim(v_item ->> 'product_id'), ''), nullif(btrim(v_item ->> 'id'), ''));

    -- Caso A: ítem directo de inventario (legacy / tienda)
    if coalesce(v_item ->> 'source', '') = 'inventory' then
      v_inv_id := null;
      if v_raw_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        v_inv_id := v_raw_id::uuid;
      end if;
      if v_inv_id is not null and exists (
        select 1 from public.inventory_products where id = v_inv_id and restaurant_id = p_restaurant_id
      ) then
        insert into _recipe_deduct_acc (product_id, req_qty, waste_qty)
        values (v_inv_id, v_qty, 0)
        on conflict (product_id) do update
          set req_qty = _recipe_deduct_acc.req_qty + excluded.req_qty;
      end if;
      continue;
    end if;

    -- Caso B: plato del menú con receta
    v_menu_id := null;
    if v_raw_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select m.id into v_menu_id
        from public.menu_items m
       where m.id = v_raw_id::uuid and m.restaurant_id = p_restaurant_id;
    end if;
    if v_menu_id is null and nullif(btrim(coalesce(v_item ->> 'name', '')), '') is not null then
      select m.id into v_menu_id
        from public.menu_items m
       where m.restaurant_id = p_restaurant_id
         and lower(btrim(m.name)) = lower(btrim(v_item ->> 'name'))
       order by m.created_at asc
       limit 1;
    end if;
    if v_menu_id is null then continue; end if;

    select r.id into v_recipe_id
      from public.recipes r
     where r.restaurant_id = p_restaurant_id and r.menu_item_id = v_menu_id;
    if v_recipe_id is null then continue; end if;

    for v_ing in
      select ri.*, ip.unit_label as prod_unit
        from public.recipe_ingredients ri
        join public.inventory_products ip on ip.id = ri.inventory_product_id
       where ri.recipe_id = v_recipe_id
         and ri.restaurant_id = p_restaurant_id
         and ip.restaurant_id = p_restaurant_id
         and (
           ri.channel_scope = 'always'
           or (ri.channel_scope = 'takeaway' and p_channel in ('delivery', 'counter'))
           or (ri.channel_scope = 'dine_in' and p_channel = 'salon')
         )
    loop
      v_factor := private.recipe_unit_factor(v_ing.unit_label, v_ing.prod_unit);
      v_base_qty := v_qty * v_ing.quantity * v_factor;
      v_waste_qty := v_base_qty * (coalesce(v_ing.waste_pct, 0) / 100.0);
      v_req_qty := v_base_qty + v_waste_qty;
      if v_req_qty > 0 then
        insert into _recipe_deduct_acc (product_id, req_qty, waste_qty)
        values (v_ing.inventory_product_id, v_req_qty, v_waste_qty)
        on conflict (product_id) do update
          set req_qty = _recipe_deduct_acc.req_qty + excluded.req_qty,
              waste_qty = _recipe_deduct_acc.waste_qty + excluded.waste_qty;
      end if;
    end loop;
  end loop;

  if not exists (select 1 from _recipe_deduct_acc) then
    return;
  end if;

  select nullif(btrim(timezone), '') into v_tz from public.restaurants where id = p_restaurant_id;
  v_local_date := coalesce((now() at time zone coalesce(v_tz, 'UTC'))::date, current_date);

  perform set_config('app.stock_write', 'on', true);
  for v_prod in
    select ip.*
      from public.inventory_products ip
      join _recipe_deduct_acc a on a.product_id = ip.id
     where ip.restaurant_id = p_restaurant_id
     order by ip.id
     for update of ip
  loop
    select req_qty, waste_qty into v_req_qty, v_waste_qty
      from _recipe_deduct_acc where product_id = v_prod.id;

    v_before := coalesce(v_prod.stock_quantity, 0);
    v_after := greatest(0, round(v_before - v_req_qty, 4));
    v_shortfall := greatest(0, round(v_req_qty - v_before, 4));
    v_unit_cost := coalesce(v_prod.cost_price, 0);
    v_line_cost := round(v_req_qty * v_unit_cost, 2);
    v_line_waste_cost := round(v_waste_qty * v_unit_cost, 2);
    v_total_cost := v_total_cost + v_line_cost;

    update public.inventory_products
       set stock_quantity = v_after,
           updated_at = now()
     where id = v_prod.id;

    -- Si quedó en 0 por falta de stock previo y no tenía mínimo > 0 (o tuvo faltante sin aviso reciente), avisar sin trabar
    if v_after = 0 and (
      (v_before > 0 and coalesce(v_prod.min_stock, 0) = 0)
      or (v_shortfall > 0 and not exists (
        select 1 from public.notifications n
         where n.restaurant_id = p_restaurant_id
           and n.type = 'stock_low'
           and n.status = 'sent'
           and n.message ilike '%' || v_prod.name || '%'
           and n.created_at > now() - interval '60 minutes'
      ))
    ) then
      begin
        insert into public.notifications (restaurant_id, table_number, type, status, group_name, message)
        values (
          p_restaurant_id, 'STOCK', 'stock_low', 'sent', 'Stock',
          'Sin stock al entregar: ' || coalesce(v_prod.name, '?') || ' (faltaron ' || trim_scale(v_shortfall)::text || ' ' || coalesce(v_prod.unit_label, '') || ')'
        ) returning id into v_notif_id;

        perform net.http_post(
          url     := 'https://fpiocfqsroszjgesleat.supabase.co/functions/v1/onesignal-push',
          headers := '{"Content-Type":"application/json"}'::jsonb,
          body    := jsonb_build_object('action', 'event', 'kind', 'stock_low', 'id', v_notif_id)
        );
      exception when others then
        null;
      end;
    end if;

    v_out := v_out || jsonb_build_object(
      'product_id', v_prod.id,
      'name', v_prod.name,
      'unit', v_prod.unit_label,
      'qty', round(v_req_qty, 4),
      'waste_qty', round(v_waste_qty, 4),
      'waste_cost', v_line_waste_cost,
      'shortfall', v_shortfall,
      'unit_cost', v_unit_cost,
      'stock_before', v_before,
      'stock_after', v_after
    );
  end loop;
  perform set_config('app.stock_write', 'off', true);

  insert into public.stock_entries (
    restaurant_id, supplier_id, receiver_name, entry_date, total_cost, notes, entry_type,
    items, withdrawal_reason, created_by, created_by_role, created_by_name,
    order_source_table, order_source_id, order_label
  )
  values (
    p_restaurant_id, null, 'Sistema', v_local_date, round(v_total_cost, 2),
    coalesce(nullif(btrim(p_order_label), ''), 'Entrega de pedido'),
    'recipe_sale', v_out, 'Entrega de pedido', null, 'system', 'Sistema',
    p_source_table, p_source_id, p_order_label
  )
  returning id into v_entry_id;

  update public.recipe_order_deductions
     set stock_entry_id = v_entry_id,
         total_cost = round(v_total_cost, 2)
   where id = v_deduction_id;
end $$;

revoke execute on function private.deduct_recipes_for_order(uuid, text, uuid, text, jsonb, text) from public, anon, authenticated;

-- 9) Triggers en delivery_orders y orders
create or replace function private.trg_recipe_deduct_delivery()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
declare
  v_label text;
begin
  if new.status = 'delivered' and (tg_op = 'INSERT' or old.status is distinct from 'delivered') then
    v_label := case when coalesce(new.order_mode, '') ilike '%takeaway%' then 'Retiro' else 'Delivery' end
      || coalesce(' · ' || nullif(btrim(new._customer_name), ''), '');
    perform private.deduct_recipes_for_order(
      new.restaurant_id, 'delivery_orders', new.id, 'delivery', new.items, v_label
    );
  end if;
  return new;
exception when others then
  -- Nunca bloquear la entrega al repartidor / operador
  perform set_config('app.stock_write', 'off', true);
  return new;
end $$;

drop trigger if exists trg_recipe_deduct_delivery on public.delivery_orders;
create trigger trg_recipe_deduct_delivery
  after insert or update of status on public.delivery_orders
  for each row execute function private.trg_recipe_deduct_delivery();

create or replace function private.trg_recipe_deduct_order()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
declare
  v_is_counter boolean;
  v_should_deduct boolean := false;
  v_channel text;
  v_label text;
begin
  -- Los pedidos de delivery se descuentan únicamente desde delivery_orders (cero duplicados)
  if new.delivery_id is not null then
    return new;
  end if;
  if new.status = 'cancelled' or new.kitchen_status = 'cancelled' then
    return new;
  end if;

  v_is_counter := new.source = 'quick_sale' or upper(coalesce(new.table_number, '')) = 'MOSTRADOR';

  if v_is_counter then
    v_should_deduct := (new.status = 'delivered' or new.kitchen_status = 'ready');
    v_channel := 'counter';
    v_label := 'Mostrador' || coalesce(' · ' || nullif(btrim(new.group_name), ''), '');
  else
    v_should_deduct := (new.status in ('delivered', 'paid'))
      and (tg_op = 'INSERT' or old.status is distinct from new.status);
    v_channel := 'salon';
    v_label := 'Mesa ' || coalesce(nullif(btrim(new.table_number), ''), '?');
  end if;

  if v_should_deduct then
    perform private.deduct_recipes_for_order(
      new.restaurant_id, 'orders', new.id, v_channel, new.items, v_label
    );
  end if;

  return new;
exception when others then
  -- Nunca bloquear la entrega al mozo ni el cobro
  perform set_config('app.stock_write', 'off', true);
  return new;
end $$;

drop trigger if exists trg_recipe_deduct_order on public.orders;
create trigger trg_recipe_deduct_order
  after insert or update of status, kitchen_status on public.orders
  for each row execute function private.trg_recipe_deduct_order();

revoke execute on function private.trg_recipe_deduct_delivery() from public, anon, authenticated;
revoke execute on function private.trg_recipe_deduct_order() from public, anon, authenticated;

-- 10) Realtime
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='recipes') then
    alter publication supabase_realtime add table public.recipes;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='recipe_ingredients') then
    alter publication supabase_realtime add table public.recipe_ingredients;
  end if;
end $$;
