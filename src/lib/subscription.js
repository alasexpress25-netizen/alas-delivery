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
    PLAN_ID: 'd551f696c9a94904ae2d1eadaa8d9919',
    CURRENCY: 'ARS',
    LABEL: 'Mercado Pago Argentina',
  },
  BR: {
    CHECKOUT_URL: 'https://www.mercadopago.com.br/subscriptions/checkout',
    PLAN_ID: 'f08b6ef6ecca40649c990cce56b40580',
    CURRENCY: 'BRL',
    LABEL: 'Mercado Pago Brasil',
  },
};

export function getMpConfig(restaurant, lang) {
  const country = restaurant?.country || (lang === 'pt' ? 'BR' : 'AR');
  return MP_CONFIG[country] || MP_CONFIG.AR;
}

export function buildCheckoutUrl(mpConfig, restaurantId) {
  return `${mpConfig.CHECKOUT_URL}?preapproval_plan_id=${mpConfig.PLAN_ID}&external_reference=restaurant_${restaurantId}`;
}
