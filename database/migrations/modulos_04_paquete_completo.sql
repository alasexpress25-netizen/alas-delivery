-- Plan "Paquete completo": Delivery + Salon + Inventario en una sola suscripcion.
-- Nace inactivo y sin precio (igual que los otros planes): se activa cuando se carguen el precio
-- (con el 20 % de descuento) y los ids de Mercado Pago (mp_plan_id_ar / mp_plan_id_br).
-- El webhook (mp-webhook) lo reconoce por mp_plan_id_ar / mp_plan_id_br, no hace falta tocar nada mas.
insert into public.subscription_plans (name, description, active, is_addon, modules, sort_order, price_mensual, moneda, features)
select 'Paquete completo',
       'Delivery, Salón e Inventario juntos, con 20 % de descuento por tiempo ilimitado.',
       false, false, array['delivery','salon','inventory']::text[], 40, 0, 'ARS', '[]'::jsonb
where not exists (
  select 1 from public.subscription_plans
   where is_addon = false and modules @> array['delivery','salon','inventory']::text[]
);
