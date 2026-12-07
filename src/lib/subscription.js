// Regla única de "suscripción vigente".
// Es la misma que usan la tienda, el bot y verify-subscription en Supabase
// (función SQL restaurant_subscription_active): estado active / authorized /
// cancelled Y end_date sin vencer. Una cancelada conserva acceso hasta fin del período pagado.
export const VALID_STATES = ['active', 'authorized', 'cancelled'];

export function isSubscriptionCurrent(sub, now = new Date()) {
  if (!sub || !VALID_STATES.includes(sub.estado)) return false;
  if (!sub.end_date) return false;
  const end = new Date(sub.end_date);
  return !Number.isNaN(end.getTime()) && end >= now;
}

// Estado de acceso de un local: 'paid' | 'trial' | 'expired'.
// Lo decide UNA sola función en la base (restaurant_access_state), la misma que usan
// la tienda, el bot y verify-subscription. El fin de la prueba es restaurants.subscription_expires_at.
export async function fetchAccessInfo(supabase, restaurantId) {
  const [stateRes, restRes] = await Promise.all([
    supabase.rpc('restaurant_access_state', { p_restaurant_id: restaurantId }),
    supabase.from('restaurants').select('subscription_expires_at').eq('id', restaurantId).maybeSingle(),
  ]);
  if (stateRes.error) throw stateRes.error;
  const state = ['paid', 'trial'].includes(stateRes.data) ? stateRes.data : 'expired';
  return { state, trialEndsAt: restRes.data?.subscription_expires_at ?? null };
}

// Días que quedan de prueba (redondeo hacia arriba: "queda 1 día" hasta que vence).
export function trialDaysLeft(trialEndsAt, now = new Date()) {
  if (!trialEndsAt) return 0;
  const ms = new Date(trialEndsAt).getTime() - now.getTime();
  return Number.isNaN(ms) ? 0 : Math.max(0, Math.ceil(ms / 86400000));
}

// Devuelve la suscripción más reciente del restaurante (o null).
export async function fetchLatestSubscription(supabase, restaurantId) {
  const { data, error } = await supabase
    .from('empresa_subscriptions')
    .select('*, subscription_plans(name, price_mensual)')
    .eq('restaurant_id', restaurantId)
    .order('end_date', { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

// Configuración de checkout de Mercado Pago por país (única fuente).
export const MP_CONFIG = {
  AR: {
    CHECKOUT_URL: 'https://www.mercadopago.com.ar/subscriptions/checkout',
    PLAN_ID: '9caab4f90f0749b49b482b3b87f8d907',
    CURRENCY: 'ARS',
    LABEL: 'Mercado Pago Argentina',
  },
  BR: {
    CHECKOUT_URL: 'https://www.mercadopago.com.br/subscriptions/checkout',
    PLAN_ID: 'e3094dececfb4a0bab40dd30403da3ca',
    CURRENCY: 'BRL',
    LABEL: 'Mercado Pago Brasil',
  },
};

export function getMpConfig(restaurant, lang) {
  const country = restaurant?.country || (lang === 'pt' ? 'BR' : 'AR');
  return MP_CONFIG[country] || MP_CONFIG.AR;
}

// planId: plan de Mercado Pago del plan elegido (ver planCheckoutId). Sin él, el plan único de MP_CONFIG.
export function buildCheckoutUrl(mpConfig, restaurantId, planId = mpConfig.PLAN_ID) {
  return `${mpConfig.CHECKOUT_URL}?preapproval_plan_id=${planId}&external_reference=restaurant_${restaurantId}`;
}

// ---------------------------------------------------------------------------
// Módulos y planes. El producto se vende por módulos; cada plan (subscription_plans.modules)
// es una combinación. Tabla de planes y precios: se administra en la base, no aquí.
// Prueba gratis vigente = todos los módulos. La regla vive en SQL (restaurant_modules).
// ---------------------------------------------------------------------------
export const MODULES = ['delivery', 'salon', 'inventory'];

export const MODULE_LABELS = {
  delivery: { es: 'Delivery', en: 'Delivery', pt: 'Delivery' },
  salon: { es: 'Salón', en: 'Dine-in', pt: 'Salão' },
  inventory: { es: 'Inventario', en: 'Inventory', pt: 'Estoque' },
};

// { state: 'paid' | 'trial' | 'expired', modules: string[] } del local. La decide la base.
export async function fetchEntitlements(supabase, restaurantId) {
  const { data, error } = await supabase.rpc('restaurant_entitlements', { p_restaurant_id: restaurantId });
  if (error) throw error;
  return {
    state: data?.state ?? 'expired',
    modules: Array.isArray(data?.modules) ? data.modules : [],
    // Módulos de planes pagos vigentes (distintos de los que están solo en prueba)
    paidModules: Array.isArray(data?.paid_modules) ? data.paid_modules : [],
    // Pruebas por módulo: { salon: { ends_at, active } }
    trials: data?.trials && typeof data.trials === 'object' ? data.trials : {},
    // Días de prueba que define el admin maestro: { salon: 10, inventory: 10 }
    promoDays: data?.promo_days && typeof data.promo_days === 'object' ? data.promo_days : {},
  };
}

// Un módulo está disponible para el local si el plan (o la prueba) lo incluye.
// Para mostrar una función además hay que respetar el interruptor del dueño (salon_enabled, delivery_enabled).
export const hasModule = (entitlements, module) => !!entitlements?.modules?.includes(module);

// Plan de Mercado Pago de un plan de la plataforma para el país del local (null si no está cargado).
export function planCheckoutId(plan, country) {
  const id = country === 'BR' ? plan?.mp_plan_id_br : plan?.mp_plan_id_ar;
  return id || null;
}

// ---------------------------------------------------------------------------
// Varias suscripciones por local: una base (Alas Delivery) y complementos (Salón, Inventario).
// Cada una es una fila de empresa_subscriptions y se puede mantener o cancelar por separado.
// Los módulos del local son la unión de las vigentes (lo calcula restaurant_modules en la base).
// ---------------------------------------------------------------------------

// Todas las suscripciones vigentes del local (con su plan y módulos), la más lejana primero.
export async function fetchActiveSubscriptions(supabase, restaurantId) {
  const { data, error } = await supabase
    .from('empresa_subscriptions')
    .select('*, subscription_plans(name, modules, is_addon)')
    .eq('restaurant_id', restaurantId)
    .in('estado', VALID_STATES)
    .gte('end_date', new Date().toISOString())
    .order('end_date', { ascending: false });
  if (error) throw error;
  return data || [];
}

// Módulos de una suscripción. Una vieja sin plan cuenta como solo delivery (igual que en la base).
export const subscriptionModules = (sub) => {
  const m = sub?.subscription_plans?.modules;
  return Array.isArray(m) && m.length ? m : ['delivery'];
};

// Planes que se pueden contratar ahora. Sin base vigente solo se ofrece la base: los complementos se suman después.
// Un complemento ya contratado (o cuyos módulos ya están cubiertos) no se vuelve a ofrecer.
// Paquete completo: un plan que incluye todos los módulos. Se ofrece siempre, mientras falte algún módulo por contratar.
export const isFullPackage = (plan) => {
  const mods = Array.isArray(plan?.modules) ? plan.modules : [];
  return MODULES.every((m) => mods.includes(m));
};

export function offerablePlans(plans, activeSubs) {
  const covered = new Set(activeSubs.flatMap(subscriptionModules));
  const hasBase = activeSubs.some((s) => !s.subscription_plans?.is_addon);
  return (plans || []).filter((p) => {
    const mods = Array.isArray(p.modules) ? p.modules : [];
    if (isFullPackage(p)) return MODULES.some((m) => !covered.has(m));
    if (p.is_addon) return hasBase && mods.some((m) => !covered.has(m));
    return !hasBase;
  });
}

export const BR_MP_PLAN_IDS = {
  stock: 'a8fa56c6d6e742ac99e18b1a45ca5dca', // Plano Stock (inventory)
  resto: 'bfdf5c3d4ad54cc6a0f997671056b5df', // Plano Resto (salon)
  full: 'e99b5bda9c834fe0af1efd06b8a0a814',  // Plano Full (delivery + salon + inventory)
};

export const AR_MP_PLAN_IDS = {
  stock: '332ba191daa848e198a7a7a0e28a7d91', // Plan Stock (inventory)
  resto: '5f1a45b49abb4ae6946022e91e52269b', // Plan Resto (salon)
  full: '5621aaac920e46049f9af6f085b37def',  // Plan Full (delivery + salon + inventory)
};

export const FALLBACK_FULL_PLAN = {
  id: 'full_package_preview',
  name: 'Paquete completo',
  is_addon: false,
  active: true,
  modules: ['delivery', 'salon', 'inventory'],
  mp_plan_id_ar: AR_MP_PLAN_IDS.full,
  mp_plan_id_br: BR_MP_PLAN_IDS.full,
  price_ars: null,
  price_brl: null,
};

export const FALLBACK_STOCK_PLAN = {
  id: 'addon_stock_preview',
  name: 'Stock / Inventario',
  is_addon: true,
  active: true,
  modules: ['inventory'],
  mp_plan_id_ar: AR_MP_PLAN_IDS.stock,
  mp_plan_id_br: BR_MP_PLAN_IDS.stock,
  price_ars: null,
  price_brl: null,
};

export const FALLBACK_RESTO_PLAN = {
  id: 'addon_resto_preview',
  name: 'Resto / Salón',
  is_addon: true,
  active: true,
  modules: ['salon'],
  mp_plan_id_ar: AR_MP_PLAN_IDS.resto,
  mp_plan_id_br: BR_MP_PLAN_IDS.resto,
  price_ars: null,
  price_brl: null,
};

const hasExactModules = (plan, expected) => {
  const mods = Array.isArray(plan?.modules) ? plan.modules : [];
  return mods.length === expected.length && expected.every((m) => mods.includes(m));
};

const withConfiguredPlanIds = (plan) => {
  if (!plan || typeof plan !== 'object') return plan;
  if (isFullPackage(plan)) {
    return {
      ...plan,
      is_addon: false,
      active: true,
      mp_plan_id_ar: AR_MP_PLAN_IDS.full,
      mp_plan_id_br: BR_MP_PLAN_IDS.full,
    };
  }
  if (hasExactModules(plan, ['inventory'])) {
    return {
      ...plan,
      is_addon: true,
      active: true,
      mp_plan_id_ar: AR_MP_PLAN_IDS.stock,
      mp_plan_id_br: BR_MP_PLAN_IDS.stock,
    };
  }
  if (hasExactModules(plan, ['salon'])) {
    return {
      ...plan,
      is_addon: true,
      active: true,
      mp_plan_id_ar: AR_MP_PLAN_IDS.resto,
      mp_plan_id_br: BR_MP_PLAN_IDS.resto,
    };
  }
  if (hasExactModules(plan, ['delivery'])) {
    return {
      ...plan,
      is_addon: false,
      active: true,
      mp_plan_id_ar: plan.mp_plan_id_ar || MP_CONFIG.AR.PLAN_ID,
      mp_plan_id_br: plan.mp_plan_id_br || MP_CONFIG.BR.PLAN_ID,
    };
  }
  return plan;
};

// Carga planes activos, aplica los IDs de Mercado Pago (AR y BR) y evita duplicados (ej. Paquete completo).
export async function fetchPlansWithFull(supabase) {
  let rawRows = [];
  try {
    const { data, error } = await supabase
      .from('subscription_plans')
      .select('*')
      .order('sort_order')
      .order('price_mensual');
    if (error) throw error;
    rawRows = Array.isArray(data) ? data : [];
  } catch (err) {
    console.warn('fetchPlansWithFull DB fallback:', err?.message || err);
  }

  // Priorizar filas con is_addon = false para Paquete completo si hubiera duplicado en DB
  const sortedRaw = [...rawRows].sort((a, b) => Number(!!a?.is_addon) - Number(!!b?.is_addon));
  const seenKeys = new Set();
  const visible = [];

  for (const raw of sortedRaw) {
    const plan = withConfiguredPlanIds(raw);
    if (!(plan.active || isFullPackage(plan))) continue;
    const key = isFullPackage(plan)
      ? 'full'
      : hasExactModules(plan, ['delivery'])
        ? 'delivery'
        : hasExactModules(plan, ['salon'])
          ? 'salon'
          : hasExactModules(plan, ['inventory'])
            ? 'inventory'
            : String(plan.id);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    visible.push(plan);
  }

  if (!seenKeys.has('salon')) visible.push(FALLBACK_RESTO_PLAN);
  if (!seenKeys.has('inventory')) visible.push(FALLBACK_STOCK_PLAN);
  if (!seenKeys.has('full')) visible.push(FALLBACK_FULL_PLAN);

  return visible.sort((a, b) => (a.sort_order ?? 99) - (b.sort_order ?? 99));
}




