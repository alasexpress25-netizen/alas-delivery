-- Aditivo: se agrega `bill_requested_at` (hora del pedido de cuenta más viejo sin atender) para el cronómetro de la caja. El resto queda igual.
create or replace function public.cashier_open_tables()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_rid uuid := public._caller_restaurant(array['cashier']);
begin
  if v_rid is null then raise exception 'sin permiso'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(q) - 'sort_n' order by q.sort_n nulls last, q.table_number)
    from (
      select t.table_number, t.status,
        nullif(regexp_replace(t.table_number, '\D', '', 'g'), '')::int as sort_n,
        (select w.name from public.table_assignments ta join public.waiters w on w.id = ta.waiter_id
          where ta.restaurant_id = v_rid and ta.table_number = t.table_number and ta.waiter_id is not null limit 1) as waiter_name,
        exists (select 1 from public.notifications n
          where n.restaurant_id = v_rid and n.table_number = t.table_number and n.type = 'request_bill'
            and n.status = 'sent' and n.created_at > now() - interval '6 hours') as bill_requested,
        (select min(n.created_at) from public.notifications n
          where n.restaurant_id = v_rid and n.table_number = t.table_number and n.type = 'request_bill'
            and n.status = 'sent' and n.created_at > now() - interval '6 hours') as bill_requested_at,
        (select jsonb_agg(jsonb_build_object('id', r.id, 'method_id', r.method_id, 'method_name', r.method_name,
                                   'order_ids', to_jsonb(r.order_ids), 'amount', r.amount, 'created_at', r.created_at,
                                   'client_token', r.client_token, 'client_name', r.client_name) order by r.created_at)
           from public.table_payment_requests r
          where r.restaurant_id = v_rid and r.table_number = t.table_number and r.status = 'pending'
            and not exists (select 1 from public.orders o where o.id = any (r.order_ids) and o.status in ('paid', 'cancelled'))) as pay_requests,
        (select jsonb_agg(jsonb_build_object(
            'id', o.id, 'items', o.items, 'total_amount', o.total_amount, 'status', o.status,
            'kitchen_status', o.kitchen_status, 'created_at', o.created_at, 'waiter_name', o.waiter_name,
            'helped_by_name', o.helped_by_name, 'source', o.source, 'client_token', o.client_token, 'client_name', o.client_name) order by o.created_at)
          from public.orders o
          where o.restaurant_id = v_rid and o.table_number = t.table_number
            and o.status not in ('paid', 'cancelled') and o.created_at > now() - interval '48 hours') as orders
      from public.tables t
      where t.restaurant_id = v_rid and coalesce(t.is_active, true)
    ) q
    where q.orders is not null
  ), '[]'::jsonb);
end $function$;
