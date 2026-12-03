import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useSettings } from '@/contexts/SettingsContext';
import { Loader2, ShieldCheck, CalendarX } from 'lucide-react';
import { motion } from 'framer-motion';
import { translations } from '@/lib/translations';
import { getMpConfig, buildCheckoutUrl, isSubscriptionCurrent, fetchLatestSubscription } from '@/lib/subscription';

const CANCELLED_TXT = {
  es: 'Suscripción cancelada: tu acceso sigue activo hasta el',
  en: 'Subscription cancelled: your access stays active until',
  pt: 'Assinatura cancelada: seu acesso continua ativo até',
};

// `subscription` viene del padre (SubscriptionBlocker) para que ambos paneles
// usen exactamente el mismo cálculo de estado. Si no se pasa, el panel no muestra estado.
const SubscriptionPanel = ({ restaurant, subscription: subscriptionProp = null }) => {
  const { lang, formatDateShort } = useSettings();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [plans, setPlans] = useState([]);
  const [processingId, setProcessingId] = useState(null);
  const t = translations[lang] || translations.es;

  const mpConfig = getMpConfig(restaurant, lang);
  const currency = mpConfig.CURRENCY;
  // Si el padre no pasa la suscripción (p. ej. la pestaña del AdminPanel), la lee aquí.
  const [ownSub, setOwnSub] = useState(null);
  useEffect(() => {
    if (subscriptionProp || !restaurant?.id) return;
    let alive = true;
    const read = () => fetchLatestSubscription(supabase, restaurant.id)
      .then((d) => { if (alive) setOwnSub(d); });
    (async () => {
      try { await read(); } catch (e) { console.error('Error fetching subscription:', e); }
      // Sincroniza con Mercado Pago (corrige avisos perdidos) y vuelve a leer la base.
      try {
        const { error } = await supabase.functions.invoke('verify-subscription', {
          body: { restaurant_id: restaurant.id },
        });
        if (error) throw error;
        await read();
      } catch (e) { console.error('verify-subscription:', e); }
    })();
    return () => { alive = false; };
  }, [restaurant?.id, subscriptionProp]);
  const subscription = subscriptionProp || ownSub;
  const current = isSubscriptionCurrent(subscription);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data } = await supabase
          .from('subscription_plans')
          .select('*')
          .eq('active', true)
          .order('price_mensual');
        if (alive) setPlans(data || []);
      } catch (error) {
        console.error('Error fetching plans:', error);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [restaurant?.id]);

  const handleSubscribe = (plan) => {
    setProcessingId(plan?.id ?? 'default');
    toast({
      title: t.processing_payment,
      description: `${t.redirecting_to_mp} (${mpConfig.LABEL})`,
    });
    window.location.href = buildCheckoutUrl(mpConfig, restaurant.id);
  };

  if (loading) {
    return <div className="p-8 text-center text-slate-400"><Loader2 className="w-8 h-8 animate-spin mx-auto" /></div>;
  }

  // Vigente de verdad (estado válido Y fecha sin vencer)
  if (current) {
    return (
      <div className="grid gap-4 w-full">
        <div className="bg-green-50 border border-green-200 rounded-xl p-6 text-center">
          <ShieldCheck className="w-12 h-12 text-green-600 mx-auto mb-3" />
          <h2 className="text-xl font-bold text-green-800">{t.active_plan}</h2>
          <p className="text-green-700">{subscription.subscription_plans?.name}</p>
          <p className="text-xs text-slate-500 mt-2">{t.expires}: {formatDateShort(subscription.end_date)}</p>
          {subscription.estado === 'cancelled' && (
            <p className="text-xs font-medium text-amber-700 mt-2">{CANCELLED_TXT[lang] || CANCELLED_TXT.es} {formatDateShort(subscription.end_date)}</p>
          )}
        </div>
      </div>
    );
  }

  // Si no hay planes cargados, igual se ofrece un único botón de pago
  const list = plans.length ? plans : [{ id: 'default', name: t.generic_plan }];

  return (
    <div className="grid gap-4 w-full">
      <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-center">
        <CalendarX className="w-8 h-8 text-red-500 mx-auto mb-2" />
        <h2 className="text-lg font-bold text-red-700">{t.plan_expired}</h2>
        <p className="text-xs text-red-600 mt-1">
          {subscription?.end_date ? `${t.expired_on} ${formatDateShort(subscription.end_date)}` : t.no_end_date}
        </p>
      </div>

      {list.map((plan) => {
        const showPrice = currency === 'BRL' ? plan.price_brl : plan.price_ars;
        return (
          <motion.div key={plan.id} whileHover={{ y: -2 }} className="bg-white border rounded-xl p-4 shadow-sm relative w-full">
            <h3 className="font-bold text-slate-900">{plan.name}</h3>
            {showPrice != null && (
              <p className="text-2xl font-black text-slate-900 mt-1 mb-3">
                ${Number(showPrice).toLocaleString()} <span className="text-xs font-normal text-slate-500">{currency}</span>
              </p>
            )}
            <div className="text-sm text-slate-500 mb-4 bg-blue-50 p-2 rounded text-center border border-blue-100">
              <p>{t.pay_with_email}</p>
              <p className="font-bold text-blue-700 truncate">{restaurant?.email}</p>
            </div>
            <Button
              className="w-full bg-[#009EE3] hover:bg-[#007EB5] text-white font-medium"
              onClick={() => handleSubscribe(plan)}
              disabled={!!processingId}
            >
              {processingId === plan.id ? <Loader2 className="w-4 h-4 animate-spin" /> : `${t.pay_with_mp} (${mpConfig.LABEL.split(' ').pop()})`}
            </Button>
          </motion.div>
        );
      })}
    </div>
  );
};

export default SubscriptionPanel;
