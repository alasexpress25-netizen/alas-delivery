-- Fase 10: modulo inventory (proveedores, productos, movimientos de stock)

-- 1) Columnas nuevas
alter table public.inventory_products add column if not exists is_active boolean not null default true;
alter table public.stock_entries
  add column if not exists created_by uuid,
  add column if not exists created_by_role text,
  add column if not exists created_by_name text;

-- 2) Restricciones de datos
alter table public.inventory_products
  add constraint inventory_products_price_chk check (price >= 0),
  add constraint inventory_products_cost_chk check (coalesce(cost_price, 0) >= 0),
  add constraint inventory_products_min_chk check (coalesce(min_stock, 0) >= 0),
  add constraint inventory_products_stock_chk check (coalesce(stock_quantity, 0) >= 0);
alter table public.stock_entries
  add constraint stock_entries_type_chk check (entry_type in ('purchase','withdrawal','adjustment_in','adjustment_out'));
create unique index if not exists inventory_products_sku_uq on public.inventory_products (restaurant_id, lower(sku)) where sku is not null and sku <> '';
create index if not exists stock_entries_rest_created_idx on public.stock_entries (restaurant_id, created_at desc);
create index if not exists stock_entries_created_by_idx on public.stock_entries (created_by);
create index if not exists inventory_products_rest_active_idx on public.inventory_products (restaurant_id, is_active);

-- 3) El stock solo cambia a traves de register_stock_entry
create or replace function public.inventory_guard_stock() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.stock_write', true), '') <> 'on' then new.stock_quantity := 0; end if;
  elsif new.stock_quantity is distinct from old.stock_quantity
        and coalesce(current_setting('app.stock_write', true), '') <> 'on' then
    raise exception 'el stock solo se modifica registrando un movimiento';
  end if;
  return new;
end $$;
drop trigger if exists trg_inventory_guard_stock on public.inventory_products;
create trigger trg_inventory_guard_stock before insert or update on public.inventory_products
  for each row execute function public.inventory_guard_stock();

-- 4) RLS: puerta por modulo + lectura del personal; los movimientos no se editan ni se borran
drop policy if exists owner_all on public.stock_entries;
create policy owner_read on public.stock_entries for select to authenticated using (public.is_restaurant_manager(restaurant_id));
create policy staff_read_own on public.stock_entries for select to authenticated
  using (public.staff_has(restaurant_id, array['cashier','waiter']) and created_by = auth.uid());
create policy staff_read on public.suppliers for select to authenticated using (public.staff_has(restaurant_id, array['cashier','waiter']));
create policy staff_read on public.inventory_products for select to authenticated using (public.staff_has(restaurant_id, array['cashier','waiter']));

create policy inventory_module_gate on public.suppliers as restrictive for all to authenticated
  using (public.restaurant_has_module(restaurant_id, 'inventory')) with check (public.restaurant_has_module(restaurant_id, 'inventory'));
create policy inventory_module_gate on public.inventory_products as restrictive for all to authenticated
  using (public.restaurant_has_module(restaurant_id, 'inventory')) with check (public.restaurant_has_module(restaurant_id, 'inventory'));
create policy inventory_module_gate on public.stock_entries as restrictive for all to authenticated
  using (public.restaurant_has_module(restaurant_id, 'inventory')) with check (public.restaurant_has_module(restaurant_id, 'inventory'));

-- 5) Funcion atomica: registra el movimiento y actualiza el stock en una sola transaccion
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
  v_sign int; v_after numeric; v_cost numeric; v_id uuid;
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

  -- Quien registra: identidad real de la sesion, nunca un texto enviado por el cliente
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

  -- Lineas agrupadas por producto; se bloquean en orden para que dos usuarios a la vez no se pisen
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
    v_cost := case when p_type = 'purchase' then r.unit_cost else coalesce(p.cost_price, 0) end;
    if p_type = 'purchase' then v_total := v_total + r.qty * r.unit_cost; end if;
    update public.inventory_products
       set stock_quantity = v_after,
           cost_price = case when p_type = 'purchase' and r.unit_cost > 0 then r.unit_cost else cost_price end,
           updated_at = now()
     where id = p.id;
    v_out := v_out || jsonb_build_object('product_id', p.id, 'name', p.name, 'unit', p.unit_label, 'qty', r.qty,
               'unit_cost', v_cost, 'stock_before', coalesce(p.stock_quantity, 0), 'stock_after', v_after);
  end loop;
  perform set_config('app.stock_write', 'off', true);

  insert into public.stock_entries (restaurant_id, supplier_id, receiver_name, entry_date, total_cost, notes, entry_type, items,
                                    withdrawal_reason, created_by, created_by_role, created_by_name)
  values (v_rid, p_supplier_id, v_name, p_entry_date, round(v_total, 2), nullif(btrim(coalesce(p_notes,'')), ''), p_type, v_out,
          nullif(btrim(coalesce(p_reason,'')), ''), auth.uid(), v_role, v_name)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'total_cost', round(v_total, 2), 'items', v_out);
end $$;
revoke all on function public.register_stock_entry(text, uuid, jsonb, text, text, date) from public, anon;
grant execute on function public.register_stock_entry(text, uuid, jsonb, text, text, date) to authenticated;

-- 6) Realtime
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='inventory_products') then
    alter publication supabase_realtime add table public.inventory_products; end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='stock_entries') then
    alter publication supabase_realtime add table public.stock_entries; end if;
end $$;