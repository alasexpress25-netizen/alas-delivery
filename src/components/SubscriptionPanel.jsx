import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useSettings } from '@/contexts/SettingsContext';
import { Loader2, ShieldCheck } from 'lucide-react';
import { motion } from 'framer-motion';
import { translations } from '@/lib/translations';

// MercadoPago checkout configuration per country
const MP_CONFIG = {
  AR: {
    CHECKOUT_URL: "https://www.mercadopago.com.ar/subscriptions/checkout",
    PLAN_ID: "d551f696c9a94904ae2d1eadaa8d9919",
    CURRENCY: "ARS",
    LABEL: "Mercado Pago Argentina"
  },
  BR: {
    CHECKOUT_URL: "https://www.mercadopago.com.br/subscriptions/checkout",
    PLAN_ID: "e3094dececfb4a0bab40dd30403da3ca", 
    CURRENCY: "BRL",
    LABEL: "Mercado Pago Brasil"
  }
};

const SubscriptionPanel = ({ restaurant }) => {
  const { lang, formatDateShort } = useSettings();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [plans, setPlans] = useState([]);
  const [currentSubscription, setCurrentSubscription] = useState(null);
  const [processingId, setProcessingId] = useState(null);
  const t = translations[lang] || translations.es;

  // Determine country: from restaurant config, fallback by language
  const country = restaurant?.country || (lang === 'pt' ? 'BR' : 'AR');
  const mpConfig = MP_CONFIG[country] || MP_CONFIG.AR;
  const currency = mpConfig.CURRENCY;

  useEffect(() => {
    if(restaurant) {
      fetchData();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const { data: plansData } = await supabase
        .from('subscription_plans')
        .select('*')
        .eq('active', true)
        .order('price_mensual');
      setPlans(plansData || []);

      const { data: subData } = await supabase
        .from('empresa_subscriptions')
        .select('*, subscription_plans(name, price_mensual)')
        .eq('restaurant_id', restaurant.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      setCurrentSubscription(subData);
    } catch (error) {
      console.error("Error fetching data:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleSubscribe = async (plan) => {
    setProcessingId(plan.id);
    
    try {
        // Construct MercadoPago checkout URL based on country
        const externalReference = `restaurant_${restaurant.id}`;
        
        const checkoutUrl = `${mpConfig.CHECKOUT_URL}?preapproval_plan_id=${mpConfig.PLAN_ID}&external_reference=${externalReference}`;
        
        toast({ 
            title: t.processing_payment, 
            description: `${t.redirecting_to_mp} (${mpConfig.LABEL})`
        });
        
        // Redirect to MercadoPago (country-specific)
        window.location.href = checkoutUrl;
        
    } catch (error) {
        console.error("Subscription Error:", error);
        toast({ 
            variant: "destructive", 
            title: t.error, 
            description: error.message || "No se pudo iniciar el proceso de pago." 
        });
        setProcessingId(null);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-slate-400"><Loader2 className="w-8 h-8 animate-spin mx-auto"/></div>;
  }

  if (currentSubscription && ['authorized', 'active'].includes(currentSubscription.estado)) {
      return (
          <div className="grid gap-4 w-full">
              <div className="bg-green-50 border border-green-200 rounded-xl p-6 text-center">
                  <ShieldCheck className="w-12 h-12 text-green-600 mx-auto mb-3" />
                  <h2 className="text-xl font-bold text-green-800">{t.active_plan}</h2>
                  <p className="text-green-700">{currentSubscription.subscription_plans?.name}</p>
                  <p className="text-xs text-slate-500 mt-2">{t.expires}: {formatDateShort(currentSubscription.end_date)}</p>
              </div>
          </div>
      );
  }

  return (
    <div className="grid gap-4 w-full">
      {/* Subscription Plans */}
      {plans.map((plan) => {
          const showPrice = currency === 'BRL' ? plan.price_brl : plan.price_ars;
          return (
            <motion.div key={plan.id} whileHover={{ y: -2 }} className="bg-white border rounded-xl p-4 shadow-sm relative w-full">
                <h3 className="font-bold text-slate-900">{plan.name}</h3>
                <p className="text-2xl font-black text-slate-900 mt-1 mb-3">
                    ${showPrice?.toLocaleString()} <span className="text-xs font-normal text-slate-500">{currency}</span>
                </p>
                <div className="text-sm text-slate-500 mb-4 bg-blue-50 p-2 rounded text-center border border-blue-100">
                    <p>⚠️ Debes pagar con el email:</p>
                    <p className="font-bold text-blue-700 truncate">{restaurant.email}</p>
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