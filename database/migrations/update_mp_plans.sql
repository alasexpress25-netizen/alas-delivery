-- Limpia duplicados y actualiza los 4 planes e IDs de Mercado Pago (Brasil y Argentina)
-- en public.subscription_plans para que tanto la app como mp-webhook / verify-subscription funcionen exactos.

-- 0) Eliminar (o desactivar si tuviera suscripciones históricas) la fila duplicada de "Paquete completo" con is_addon = true
update public.subscription_plans
   set active = false,
       mp_plan_id_ar = null,
       mp_plan_id_br = null
 where is_addon = true
   and modules = array['delivery','salon','inventory']::text[];

delete from public.subscription_plans dup
 where dup.is_addon = true
   and dup.modules = array['delivery','salon','inventory']::text[]
   and not exists (
     select 1 from public.empresa_subscriptions s
      where s.subscription_plan_id = dup.id
   );

-- 1) Plan Base: Alas Delivery (módulo delivery, is_addon = false)
update public.subscription_plans
   set is_addon = false,
       active = true,
       mp_plan_id_ar = '9caab4f90f0749b49b482b3b87f8d907',
       mp_plan_id_br = 'e3094dececfb4a0bab40dd30403da3ca'
 where modules = array['delivery']::text[];

insert into public.subscription_plans (name, description, active, is_addon, modules, sort_order, price_mensual, moneda, features, mp_plan_id_ar, mp_plan_id_br)
select 'Alas Delivery', 'Delivery y retiro, tienda, cocina, caja y repartidores.', true, false, array['delivery']::text[], 10, 0, 'ARS', '[]'::jsonb,
       '9caab4f90f0749b49b482b3b87f8d907', 'e3094dececfb4a0bab40dd30403da3ca'
where not exists (
  select 1 from public.subscription_plans where modules = array['delivery']::text[]
);

-- 2) Plan Resto (módulo salon, addon)
update public.subscription_plans
   set is_addon = true,
       active = true,
       mp_plan_id_br = 'bfdf5c3d4ad54cc6a0f997671056b5df',
       mp_plan_id_ar = '5f1a45b49abb4ae6946022e91e52269b'
 where modules = array['salon']::text[];

insert into public.subscription_plans (name, description, active, is_addon, modules, sort_order, price_mensual, moneda, features, mp_plan_id_br, mp_plan_id_ar)
select 'Resto', 'Módulo de atención en salón, mesas, mozos y QR.', true, true, array['salon']::text[], 20, 0, 'ARS', '[]'::jsonb,
       'bfdf5c3d4ad54cc6a0f997671056b5df', '5f1a45b49abb4ae6946022e91e52269b'
where not exists (
  select 1 from public.subscription_plans where modules = array['salon']::text[]
);

-- 3) Plan Stock (módulo inventory, addon)
update public.subscription_plans
   set is_addon = true,
       active = true,
       mp_plan_id_br = 'a8fa56c6d6e742ac99e18b1a45ca5dca',
       mp_plan_id_ar = '332ba191daa848e198a7a7a0e28a7d91'
 where modules = array['inventory']::text[];

insert into public.subscription_plans (name, description, active, is_addon, modules, sort_order, price_mensual, moneda, features, mp_plan_id_br, mp_plan_id_ar)
select 'Stock', 'Módulo de inventario, proveedores y movimientos de stock.', true, true, array['inventory']::text[], 30, 0, 'ARS', '[]'::jsonb,
       'a8fa56c6d6e742ac99e18b1a45ca5dca', '332ba191daa848e198a7a7a0e28a7d91'
where not exists (
  select 1 from public.subscription_plans where modules = array['inventory']::text[]
);

-- 4) Plan Full (Paquete completo: delivery + salon + inventory)
update public.subscription_plans
   set is_addon = false,
       active = true,
       mp_plan_id_br = 'e99b5bda9c834fe0af1efd06b8a0a814',
       mp_plan_id_ar = '5621aaac920e46049f9af6f085b37def'
 where is_addon = false
   and modules = array['delivery','salon','inventory']::text[];

insert into public.subscription_plans (name, description, active, is_addon, modules, sort_order, price_mensual, moneda, features, mp_plan_id_br, mp_plan_id_ar)
select 'Paquete completo', 'Delivery, Salón e Inventario juntos, con 20 % de descuento por tiempo ilimitado.', true, false, array['delivery','salon','inventory']::text[], 40, 0, 'ARS', '[]'::jsonb,
       'e99b5bda9c834fe0af1efd06b8a0a814', '5621aaac920e46049f9af6f085b37def'
where not exists (
  select 1 from public.subscription_plans where is_addon = false and modules = array['delivery','salon','inventory']::text[]
);
