import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useSettings } from '@/contexts/SettingsContext';
import { Loader2, CalendarX, Clock } from 'lucide-react';
import { motion } from 'framer-motion';
import ModuleSummary from '@/components/ModuleSummary';
import { translations } from '@/lib/translations';
import { getMpConfig, buildCheckoutUrl, isSubscriptionCurrent, fetchLatestSubscription, fetchAccessInfo, trialDaysLeft, planCheckoutId, MODULE_LABELS, fetchActiveSubscriptions, offerablePlans, isFullPackage } from '@/lib/subscription';

const CANCELLED_TXT = {
  es: 'Suscripción cancelada: tu acceso sigue activo hasta el',
  en: 'Subscription cancelled: your access stays active until',
  pt: 'Assinatura cancelada: seu acesso continua ativo até',
};

const MULTI_TXT = {
  es: { addons: 'Sumá un complemento', baseFirst: 'Primero contratá la base; los complementos se suman después.' },
  en: { addons: 'Add an add-on', baseFirst: 'Subscribe to the base plan first; add-ons are added afterwards.' },
  pt: { addons: 'Adicione um complemento', baseFirst: 'Assine primeiro a base; os complementos são adicionados depois.' },
};

const FULL_TXT = {
  es: { badge: '20 % OFF', promo: 'Aprovechá el beneficio del 20 % de descuento por tiempo ilimitado, desbloqueá tu app y dejala full.',
        blocked: (d) => `Ya tenés una suscripción al día${d ? ` (hasta el ${d})` : ''}. Esperá a que venza y renová con el plan full.`,
        pending: 'El plan full todavía no está disponible para pagar. Pronto vas a poder contratarlo.' },
  en: { badge: '20% OFF', promo: 'Take advantage of the 20% discount for unlimited time: unlock your app and go full.',
        blocked: (d) => `You already have an active subscription${d ? ` (until ${d})` : ''}. Wait for it to expire and renew with the full plan.`,
        pending: 'The full plan is not available for payment yet. You will be able to subscribe soon.' },
  pt: { badge: '20% OFF', promo: 'Aproveite o benefício de 20% de desconto por tempo ilimitado, desbloqueie seu app e deixe-o completo.',
        blocked: (d) => `Você já tem uma assinatura em dia${d ? ` (até ${d})` : ''}. Aguarde o vencimento e renove com o plano completo.` },
};

const TRIAL_TXT = {
  es: {
    title: 'Prueba gratis activa',
    left: (n) => `Te quedan ${n} ${n === 1 ? 'día' : 'días'}`,
    until: 'Hasta el',
    note: 'Para seguir después de la prueba y poder subir fotos, suscribite.',
    ended: 'Tu prueba gratis terminó el',
  },
  en: {
    title: 'Free trial active',
    left: (n) => `${n} ${n === 1 ? 'day' : 'days'} left`,
    until: 'Until',
    note: 'Subscribe to keep going after the trial and to upload photos.',
    ended: 'Your free trial ended on',
  },
  pt: {
    title: 'Teste grátis ativo',
    left: (n) => (n === 1 ? 'Resta 1 dia' : `Restam ${n} dias`),
    until: 'Até',
    note: 'Assine para continuar depois do teste e poder enviar fotos.',
    ended: 'Seu teste grátis terminou em',
  },
};

// `subscription` y `access` vienen del padre (SubscriptionBlocker) para que ambos paneles
// usen exactamente el mismo cálculo de estado. Si no se pasan (pestaña del AdminPanel), los lee aquí.
const SubscriptionPanel = ({ restaurant, subscription: subscriptionProp = null, access: accessProp = null }) => {
  const { lang, formatDateShort } = useSettings();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [plans, setPlans] = useState([]);
  const [processingId, setProcessingId] = useState(null);
  const [fullBlocked, setFullBlocked] = useState(false);
  const [fullPending, setFullPending] = useState(false);
  const t = translations[lang] || translations.es;

  const mpConfig = getMpConfig(restaurant, lang);
  const currency = mpConfig.CURRENCY;
  // Si el padre no pasa la suscripción ni el acceso, se leen aquí.
  const [ownSub, setOwnSub] = useState(null);
  const [ownAccess, setOwnAccess] = useState(null);
  const [activeSubs, setActiveSubs] = useState([]);
  const mt = MULTI_TXT[lang] || MULTI_TXT.es;
  const needsOwn = !accessProp; // el bloqueador pasa todo; la pestaña del AdminPanel no pasa nada
  useEffect(() => {
    if (!needsOwn || !restaurant?.id) return;
    let alive = true;
    const read = async () => {
      const [sub, acc, subs] = await Promise.all([
        fetchLatestSubscription(supabase, restaurant.id),
        fetchAccessInfo(supabase, restaurant.id).catch((e) => { console.error('access state:', e); return null; }),
        fetchActiveSubscriptions(supabase, restaurant.id).catch((e) => { console.error('active subs:', e); return []; }),
      ]);
      if (alive) { setOwnSub(sub); setOwnAccess(acc); setActiveSubs(subs); }
    };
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
  }, [restaurant?.id, needsOwn]);
  const subscription = subscriptionProp || ownSub;
  const access = accessProp || ownAccess;
  // Estado: lo decide la base. Si aún no llegó, se usa la regla local de suscripción paga.
  const state = access?.state ?? (isSubscriptionCurrent(subscription) ? 'paid' : 'expired');
  const current = state === 'paid';
  const trial = state === 'trial';
  const tt = TRIAL_TXT[lang] || TRIAL_TXT.es;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data } = await supabase
          .from('subscription_plans')
          .select('*')
          .eq('active', true)
          .order('sort_order')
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
    // Paquete completo: no se puede contratar con una suscripción vigente (se pagaría doble). Hay que esperar a que venza.
    if (plan?.id !== 'default' && isFullPackage(plan) && current && activeSubs.length > 0) {
      setFullBlocked(true);
      return;
    }
    // Paquete sin id de Mercado Pago: se avisa en la tarjeta en lugar de dejar el botón apagado.
    if (plan?.id !== 'default' && isFullPackage(plan) && !planCheckoutId(plan, restaurant?.country || (lang === 'pt' ? 'BR' : 'AR'))) {
      setFullPending(true);
      return;
    }
    setProcessingId(plan?.id ?? 'default');
    toast({
      title: t.processing_payment,
      description: `${t.redirecting_to_mp} (${mpConfig.LABEL})`,
    });
    // Plan elegido → su plan de Mercado Pago en el país del local. El plan "default" usa el único de MP_CONFIG.
    const mpPlanId = plan?.id === 'default' ? mpConfig.PLAN_ID : planCheckoutId(plan, restaurant?.country || (lang === 'pt' ? 'BR' : 'AR'));
    if (!mpPlanId) { setProcessingId(null); return; }
    window.location.href = buildCheckoutUrl(mpConfig, restaurant.id, mpPlanId);
  };

  if (loading) {
    return <div className="p-8 text-center text-slate-400"><Loader2 className="w-8 h-8 animate-spin mx-auto" /></div>;
  }

  // Planes que se pueden contratar ahora (base si no hay; complementos si hay base)
  const offer = offerablePlans(plans, current ? activeSubs : []);
  const country = restaurant?.country || (lang === 'pt' ? 'BR' : 'AR');

  const PlanCard = ({ plan }) => {
    const showPrice = currency === 'BRL' ? plan.price_brl : plan.price_ars;
    const full = plan.id !== 'default' && isFullPackage(plan);
    const unavailable = !full && plan.id !== 'default' && !planCheckoutId(plan, country);
    const ft = FULL_TXT[lang] || FULL_TXT.es;
    return (
      <motion.div whileHover={{ y: -2 }} className={`bg-white rounded-xl p-4 shadow-sm relative w-full ${full ? 'border-2 border-orange-500' : 'border'}`}>
        {full && <span className="absolute -top-3 right-4 bg-orange-600 text-white text-xs font-bold px-3 py-1 rounded-full shadow">{ft.badge}</span>}
        <h3 className="font-bold text-slate-900">{plan.name}</h3>
        {full && <p className="text-sm font-medium text-orange-700 mt-1">{ft.promo}</p>}
        {Array.isArray(plan.modules) && plan.modules.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1">
            {plan.modules.map((m) => (
              <span key={m} className="text-xs bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full">{MODULE_LABELS[m]?.[lang] || MODULE_LABELS[m]?.es || m}</span>
            ))}
          </div>
        )}
        {showPrice != null && Number(showPrice) > 0 && (
          <p className="text-2xl font-black text-slate-900 mt-1 mb-3">
            ${Number(showPrice).toLocaleString()} <span className="text-xs font-normal text-slate-500">{currency} / {lang === 'en' ? 'mo' : lang === 'pt' ? 'mês' : 'mes'}</span>
          </p>
        )}
        {full && fullBlocked && current && activeSubs.length > 0 && (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 mb-3">
            {ft.blocked(activeSubs[0]?.end_date ? formatDateShort(activeSubs[0].end_date) : null)}
          </p>
        )}
        {full && fullPending && !planCheckoutId(plan, country) && !(fullBlocked && current && activeSubs.length > 0) && (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 mb-3">{ft.pending}</p>
        )}
        <div className="text-sm text-slate-500 mb-4 bg-blue-50 p-2 rounded text-center border border-blue-100">
          <p>{t.pay_with_email}</p>
          <p className="font-bold text-blue-700 truncate">{restaurant?.email}</p>
        </div>
        <Button
          className="w-full bg-[#009EE3] hover:bg-[#007EB5] text-white font-medium"
          onClick={() => handleSubscribe(plan)}
          disabled={!!processingId || unavailable}
        >
          {processingId === plan.id ? <Loader2 className="w-4 h-4 animate-spin" /> : `${t.pay_with_mp} (${mpConfig.LABEL.split(' ').pop()})`}
        </Button>
      </motion.div>
    );
  };

  // Vigente de verdad (estado válido Y fecha sin vencer): lista de suscripciones + complementos disponibles
  if (current) {
    return (
      <div className="grid gap-4 w-full">
        <ModuleSummary restaurant={restaurant} access={access} />
        {offer.length > 0 && (
          <>
            <h3 className="font-bold text-slate-800 px-1">{mt.addons}</h3>
            {offer.map((plan) => <PlanCard key={plan.id} plan={plan} />)}
          </>
        )}
      </div>
    );
  }

  // Prueba o vencida: se ofrece la base. Si no hay planes cargados, un único botón de pago.
  // El botón de respaldo (plan único de MP_CONFIG) se muestra mientras ningún plan base tenga id de Mercado Pago.
  const baseList = offerablePlans(plans, []);
  const hasPayableBase = baseList.some((p) => !isFullPackage(p) && planCheckoutId(p, country));
  const list = hasPayableBase ? baseList : [{ id: 'default', name: t.generic_plan }, ...baseList.filter((p) => isFullPackage(p))];

  return (
    <div className="grid gap-4 w-full">
      {trial ? (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-center">
          <Clock className="w-8 h-8 text-blue-600 mx-auto mb-2" />
          <h2 className="text-lg font-bold text-blue-800">{tt.title}</h2>
          <p className="text-sm font-medium text-blue-700 mt-1">{tt.left(trialDaysLeft(access?.trialEndsAt))}</p>
          {access?.trialEndsAt && <p className="text-xs text-blue-600 mt-1">{tt.until} {formatDateShort(access.trialEndsAt)}</p>}
          <p className="text-xs text-slate-500 mt-2">{tt.note}</p>
        </div>
      ) : (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-center">
          <CalendarX className="w-8 h-8 text-red-500 mx-auto mb-2" />
          <h2 className="text-lg font-bold text-red-700">{t.plan_expired}</h2>
          <p className="text-xs text-red-600 mt-1">
            {subscription?.end_date
              ? `${t.expired_on} ${formatDateShort(subscription.end_date)}`
              : access?.trialEndsAt
                ? `${tt.ended} ${formatDateShort(access.trialEndsAt)}`
                : t.no_end_date}
          </p>
        </div>
      )}

      <ModuleSummary restaurant={restaurant} access={access} />

      {list.map((plan) => <PlanCard key={plan.id} plan={plan} />)}
      {plans.some((p) => p.is_addon) && <p className="text-xs text-slate-500 text-center">{mt.baseFirst}</p>}
    </div>
  );
};

export default SubscriptionPanel;
