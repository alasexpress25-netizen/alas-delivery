import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { Loader2, ShieldAlert, RefreshCw, LogOut, SearchCheck, Check, CreditCard } from 'lucide-react';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import SubscriptionPanel from './SubscriptionPanel';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useSettings } from '@/contexts/SettingsContext';
import { useToast } from '@/components/ui/use-toast';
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
    PLAN_ID: "e3094dececfb4a0bab40dd30403da3ca", // Reemplazar con el plan ID real de Brasil
    CURRENCY: "BRL",
    LABEL: "Mercado Pago Brasil"
  }
};

const SubscriptionBlocker = ({ children }) => {
    const { restaurant, loading: authLoading, signOut } = useAuth();
    const { lang } = useSettings();
    const { toast } = useToast();
    const [status, setStatus] = useState('loading'); 
    const [verifying, setVerifying] = useState(false);
    const [paymentSuccess, setPaymentSuccess] = useState(false);
    const [searchParams, setSearchParams] = useSearchParams();
    const navigate = useNavigate();
    const paymentProcessedRef = React.useRef(false);
    const t = translations[lang] || translations.es;

    // Determine country: from restaurant config, fallback by language
    const country = restaurant?.country || (lang === 'pt' ? 'BR' : 'AR');
    const mpConfig = MP_CONFIG[country] || MP_CONFIG.AR;

    // 1. Verificación Local Robusta
    const checkLocalSubscription = async () => {
        if (!restaurant) return;
        try {
            // AUDITORÍA: Buscamos columna 'estado'.
            // Aceptamos 'active' (nuestra norma) Y 'authorized' (MP crudo) para evitar bloqueos falsos.
            const { data } = await supabase
                .from('empresa_subscriptions')
                .select('estado, end_date')
                .eq('restaurant_id', restaurant.id)
                .in('estado', ['authorized', 'active']) 
                .gte('end_date', new Date().toISOString()) 
                .limit(1)
                .maybeSingle();

            if (data) {
                setStatus('active');
                // Limpiar URL si venimos de MP
                if (searchParams.get('from') === 'mp') {
                     setSearchParams({}, { replace: true });
                }
            } else if (status !== 'active') {
                setStatus('inactive');
            }
        } catch (err) {
            console.error("Check failed", err);
            if (status !== 'active') setStatus('inactive');
        }
    };

    // 2. Handle Payment Success from MercadoPago
    const handlePaymentSuccess = async (preapprovalId) => {
        // Prevent processing more than once
        if (paymentProcessedRef.current) return;
        paymentProcessedRef.current = true;

        // Immediately show success screen
        setPaymentSuccess(true);
        setStatus('processing');
        
        const endDate = new Date();
        endDate.setMonth(endDate.getMonth() + 1);
        let dbUpdated = false;
        
        // UPDATE directo con columnas REALES de la tabla empresa_subscriptions
        try {
            const { error } = await supabase
                .from('empresa_subscriptions')
                .update({
                    estado: 'active',
                    start_date: new Date().toISOString(),
                    end_date: endDate.toISOString(),
                    subscription_id: preapprovalId
                })
                .eq('restaurant_id', restaurant.id);
            
            if (!error) {
                dbUpdated = true;
                console.log('Subscription updated via UPDATE');
            } else {
                console.warn('UPDATE failed, trying UPSERT:', error);
                // Fallback: upsert
                const { error: upsertErr } = await supabase
                    .from('empresa_subscriptions')
                    .upsert({
                        restaurant_id: restaurant.id,
                        estado: 'active',
                        start_date: new Date().toISOString(),
                        end_date: endDate.toISOString(),
                        subscription_id: preapprovalId
                    }, {
                        onConflict: 'restaurant_id'
                    });
                if (!upsertErr) {
                    dbUpdated = true;
                    console.log('Subscription updated via UPSERT');
                } else {
                    console.error('UPSERT also failed:', upsertErr);
                }
            }
        } catch (e) {
            console.error('DB update exception:', e);
        }

        // Limpiar URL usando React Router (para que searchParams se actualice)
        setSearchParams({}, { replace: true });
        setStatus('active');
        
        if (dbUpdated) {
            toast({
                title: t.payment_accepted + " 🎉",
                description: t.subscription_active_msg,
                className: "bg-green-50 border-green-200 text-green-800"
            });
        } else {
            toast({
                title: "Pago en proceso",
                description: "El pago fue realizado. Usa 'Verificar Pago' si no se refleja.",
                className: "bg-yellow-50 border-yellow-200 text-yellow-800"
            });
        }
    };

    // 3. Verificación Remota (Trigger Manual)
    const handleVerifyStatus = async () => {
        if (!restaurant) return;
        setVerifying(true);
        try {
            toast({ title: "Verificando...", description: "Consultando estado en Mercado Pago." });
            
            // Llama a verify-subscription, que a su vez llama a subscription-webhook
            const { data, error } = await supabase.functions.invoke('verify-subscription', {
                body: {
                    email: restaurant.email,
                    restaurant_id: restaurant.id,
                    lang: lang
                }
            });

            if (error) throw new Error(error.message || "Error de conexión");

            if (data?.status === 'active') {
                setStatus('active'); 
                toast({ 
                    title: "¡Suscripción Activa!", 
                    description: "Tu pago se ha sincronizado correctamente.",
                    className: "bg-green-50 border-green-200 text-green-800"
                });
                
                // Re-verificar DB local para asegurar persistencia
                setTimeout(checkLocalSubscription, 1500);
            } else {
                setStatus('inactive');
                toast({ 
                    variant: "destructive",
                    title: "No activo", 
                    description: "No encontramos una suscripción activa." 
                });
            }

        } catch (err) {
            console.error("Verification error:", err);
            toast({ 
                variant: "destructive", 
                title: "Error", 
                description: "Hubo un problema verificando el estado." 
            });
        } finally {
            setVerifying(false);
        }
    };

    const handleLogout = async () => {
        await signOut();
        navigate('/'); 
    };

    useEffect(() => {
        if (!authLoading && restaurant) {
            // Check for MercadoPago return parameters
            const preapprovalId = searchParams.get('preapproval_id');

            // If coming from MP with preapproval_id (MP doesn't always send status=authorized)
            if (preapprovalId) {
                handlePaymentSuccess();
            } else {
                checkLocalSubscription();
            }
        } else if (!authLoading && !restaurant) {
            setStatus('active'); 
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [restaurant, authLoading]);

    // Auto-verify al volver de MP
    useEffect(() => {
        const fromMP = searchParams.get('from') === 'mp';
        if (fromMP && restaurant && status !== 'active') {
            // Pequeño delay para dar tiempo a MP de procesar
            const timer = setTimeout(handleVerifyStatus, 1500);
            return () => clearTimeout(timer);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchParams, restaurant]);

    // Show payment success screen FIRST (before loading check to avoid getting stuck)
    if (paymentSuccess) {
        return (
            <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
                <motion.div 
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="max-w-md w-full bg-white rounded-2xl shadow-2xl p-8 text-center"
                >
                    <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-6">
                        <Check className="w-10 h-10 text-green-600" />
                    </div>
                    <h1 className="text-2xl font-bold text-green-800 mb-2">{t.payment_accepted}</h1>
                    <p className="text-slate-600 mb-6">{t.subscription_active_msg}</p>
                    <Button 
                        onClick={() => { setPaymentSuccess(false); setStatus('active'); }}
                        className="w-full bg-green-600 hover:bg-green-700 text-white"
                    >
                        {t.continue_to_panel}
                    </Button>
                </motion.div>
            </div>
        );
    }

    // Loading state (only if not processing a payment)
    if (authLoading || status === 'loading') {
        return (
            <div className="h-screen flex flex-col items-center justify-center bg-slate-50 text-slate-400">
                <Loader2 className="w-10 h-10 animate-spin mb-4 text-blue-600" />
                <p className="animate-pulse">Cargando estado...</p>
            </div>
        );
    }

    if (status === 'active') return <>{children}</>;

    return (
        <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
            <motion.div 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="max-w-5xl w-full bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col md:flex-row min-h-[600px]"
            >
                {/* Left Panel */}
                <div className="bg-slate-50 p-8 md:w-5/12 flex flex-col justify-center relative border-r border-slate-100">
                     <div className="absolute top-6 left-6">
                        <h3 className="font-bold text-slate-400 text-xs tracking-widest uppercase">Estado de Cuenta</h3>
                     </div>

                     <div className="text-center my-8">
                        <div className="inline-flex items-center justify-center w-20 h-20 bg-red-100 rounded-full mb-6 relative">
                            <ShieldAlert className="w-10 h-10 text-red-600" />
                            <span className="absolute bottom-0 right-0 w-6 h-6 bg-red-500 border-4 border-white rounded-full"></span>
                        </div>
                        <h1 className="text-2xl font-bold text-slate-900 mb-2">{t.subscription_expired_title}</h1>
                        <p className="text-slate-500 mb-8 leading-relaxed">
                            {t.subscription_expired_msg}
                        </p>

                        {/* Botón principal: Suscribirme con Mercado Pago */}
                        <Button 
                            onClick={() => {
                                const externalReference = `restaurant_${restaurant?.id}`;
                                const checkoutUrl = `${mpConfig.CHECKOUT_URL}?preapproval_plan_id=${mpConfig.PLAN_ID}&external_reference=${externalReference}`;
                                window.location.href = checkoutUrl;
                            }}
                            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold h-12 text-base mb-6 shadow-lg"
                        >
                            <CreditCard className="w-5 h-5 mr-2" /> {t.subscribe_with_mp || 'Suscribirme con'} {mpConfig.LABEL}
                        </Button>

                        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm text-left">
                            <div className="flex items-start gap-3 mb-4">
                                <div className="p-2 bg-blue-50 rounded-lg text-blue-600">
                                    <RefreshCw className="w-5 h-5" />
                                </div>
                                <div>
                                    <h4 className="font-bold text-slate-900 text-sm">{t.already_paid_question}</h4>
                                    <p className="text-xs text-slate-500 mt-1">{t.sync_payment}</p>
                                </div>
                            </div>
                            <Button 
                                onClick={handleVerifyStatus} 
                                disabled={verifying}
                                className="w-full bg-slate-900 hover:bg-slate-800 text-white transition-all h-10"
                            >
                                {verifying ? (
                                    <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {t.verifying}</>
                                ) : (
                                    <><SearchCheck className="w-4 h-4 mr-2" /> {t.verify_payment}</>
                                )}
                            </Button>
                        </div>
                     </div>

                     <div className="mt-auto pt-6 border-t border-slate-200 flex justify-between items-center">
                        <div className="text-xs text-slate-400">
                            ID: <span className="font-mono text-slate-500">{restaurant?.id?.slice(0,8)}...</span>
                        </div>
                        <Button variant="ghost" size="sm" onClick={handleLogout} className="text-red-500 hover:text-red-700 hover:bg-red-50">
                            <LogOut className="w-4 h-4 mr-2" /> Cerrar Sesión
                        </Button>
                     </div>
                </div>

                {/* Right Panel */}
                <div className="p-8 md:w-7/12 bg-white flex flex-col relative overflow-y-auto">
                     <div className="text-center mb-8">
                        <h2 className="text-2xl font-bold text-slate-900">{t.renew_access}</h2>
                        <p className="text-slate-500">{t.choose_plan}</p>
                     </div>
                     
                     <div className="flex-1 flex flex-col justify-center">
                        <SubscriptionPanel restaurant={restaurant} />
                     </div>

                     <div className="mt-8 flex items-center justify-center gap-2 text-xs text-slate-400">
                        <ShieldAlert className="w-3 h-3" /> Transacciones seguras vía Mercado Pago
                     </div>
                </div>
            </motion.div>
        </div>
    );
};

export default SubscriptionBlocker;