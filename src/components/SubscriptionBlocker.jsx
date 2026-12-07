import React, { useState, useEffect, useRef, useCallback } from 'react';
import { supabase, withTimeout } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { Loader2, ShieldAlert, RefreshCw, LogOut, SearchCheck, Check, CreditCard, Clock, Sparkles, Mail } from 'lucide-react';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import SubscriptionPanel from './SubscriptionPanel';
import ChangeAccountEmailDialog from './ChangeAccountEmailDialog';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useSettings } from '@/contexts/SettingsContext';
import { useToast } from '@/components/ui/use-toast';
import { motion } from 'framer-motion';
import { translations } from '@/lib/translations';
import { getMpConfig, buildCheckoutUrl, isSubscriptionCurrent, fetchLatestSubscription, fetchAccessInfo, trialDaysLeft, fetchPlansWithFull, isFullPackage, planCheckoutId } from '@/lib/subscription';

const TRIAL_TXT = {
    es: { left: (n) => `Prueba gratis: te quedan ${n} ${n === 1 ? 'día' : 'días'}`, cta: 'Suscribirme' },
    en: { left: (n) => `Free trial: ${n} ${n === 1 ? 'day' : 'days'} left`, cta: 'Subscribe' },
    pt: { left: (n) => `Teste grátis: ${n === 1 ? 'resta 1 dia' : `restam ${n} dias`}`, cta: 'Assinar' },
};

const SubscriptionBlocker = ({ children }) => {
    const { restaurant, user, loading: authLoading, signOut, retryAuthRecovery } = useAuth();
    const { lang } = useSettings();
    const { toast } = useToast();
    const [status, setStatus] = useState('loading');
    const [subscription, setSubscription] = useState(null);
    const [access, setAccess] = useState(null); // { state: 'paid' | 'trial' | 'expired', trialEndsAt }
    const [plans, setPlans] = useState([]);
    const [fullPendingMsg, setFullPendingMsg] = useState(false);
    const [emailDialogOpen, setEmailDialogOpen] = useState(false);
    const [verifying, setVerifying] = useState(false);
    const [paymentSuccess, setPaymentSuccess] = useState(false);
    const [slowLoading, setSlowLoading] = useState(false);
    const [searchParams, setSearchParams] = useSearchParams();
    const navigate = useNavigate();
    const returnHandledRef = useRef(false);
    const statusRef = useRef('loading');
    const checkedRestaurantIdRef = useRef(null);
    const checkInFlightRef = useRef(null);
    statusRef.current = status;
    const t = translations[lang] || translations.es;
    const mpConfig = getMpConfig(restaurant, lang);
    const country = restaurant?.country || (lang === 'pt' ? 'BR' : 'AR');
    const fullPlan = plans.find((p) => isFullPackage(p)) || null;
    const basePlan = plans.find((p) => !p.is_addon && !isFullPackage(p) && planCheckoutId(p, country)) || null;
    const commonCheckoutId = basePlan ? planCheckoutId(basePlan, country) : mpConfig.PLAN_ID;
    const fullCheckoutId = fullPlan ? planCheckoutId(fullPlan, country) : null;
    const fullPrice = fullPlan ? (mpConfig.CURRENCY === 'BRL' ? fullPlan.price_brl : fullPlan.price_ars) : null;

    // Una sola fuente de verdad: la función restaurant_access_state de la base
    // (la misma que usan tienda y bot). Devuelve { ok, state }.
    // ok = tiene acceso (paid o trial). Si ya estaba activo para este local, revalida en segundo plano
    // sin volver a bloquear la pantalla; si falla por red/timeout en el arranque, reintenta y muestra recuperación.
    const checkLocalSubscription = useCallback(async ({ silent = false } = {}) => {
        if (!restaurant?.id) return { ok: false, state: 'expired' };
        if (checkInFlightRef.current) return checkInFlightRef.current;

        const sameRestAlreadyActive = statusRef.current === 'active' && checkedRestaurantIdRef.current === restaurant.id;
        if (!silent && !sameRestAlreadyActive) {
            setStatus('loading');
        }

        const run = async () => {
            for (let attempt = 0; attempt < 2; attempt += 1) {
                try {
                    const sub = await withTimeout(
                        fetchLatestSubscription(supabase, restaurant.id),
                        12000,
                        'fetchLatestSubscription'
                    );
                    setSubscription(sub);
                    let info;
                    try {
                        info = await withTimeout(
                            fetchAccessInfo(supabase, restaurant.id),
                            12000,
                            'fetchAccessInfo'
                        );
                    } catch (e) {
                        console.error('Access state failed', e);
                        info = { state: isSubscriptionCurrent(sub) ? 'paid' : 'expired', trialEndsAt: null };
                    }
                    setAccess(info);
                    const ok = info.state === 'paid' || info.state === 'trial';
                    checkedRestaurantIdRef.current = restaurant.id;
                    setStatus(ok ? 'active' : 'inactive');
                    return { ok, state: info.state };
                } catch (err) {
                    console.error(`Subscription check attempt ${attempt + 1} failed`, err);
                    if (attempt === 0) {
                        await new Promise((r) => setTimeout(r, 500));
                    }
                }
            }

            if (sameRestAlreadyActive) {
                return { ok: true, state: access?.state || 'paid' };
            }
            setStatus('error');
            return { ok: false, state: 'error' };
        };

        checkInFlightRef.current = run().finally(() => {
            checkInFlightRef.current = null;
        });
        return checkInFlightRef.current;
    }, [restaurant, access?.state]);

    // Verificación remota: verify-subscription consulta a Mercado Pago y el
    // servidor registra el pago. El navegador NUNCA escribe la suscripción.
    const handleVerifyStatus = async ({ fromReturn = false, preapprovalId = null } = {}) => {
        if (!restaurant) return;
        setVerifying(true);
        try {
            if (!fromReturn) toast({ title: t.verifying_toast, description: t.verifying_toast_desc });
            const { data, error } = await supabase.functions.invoke('verify-subscription', {
                body: { email: restaurant.email, restaurant_id: restaurant.id, lang, preapproval_id: preapprovalId || sessionStorage.getItem('mp_preapproval_id') || undefined },
            });
            if (error) throw new Error(error.message || 'Error de conexión');

            // Siempre se vuelve a leer la base: manda lo que quedó registrado.
            const { state } = await checkLocalSubscription();
            // En prueba también hay acceso, pero "pago aceptado" solo si ya está paga.
            if (state === 'paid' || data?.status === 'active') {
                if (fromReturn) setPaymentSuccess(true);
                else toast({ title: t.sub_synced_title, description: t.sub_synced_desc, className: 'bg-green-50 border-green-200 text-green-800' });
            } else if (fromReturn) {
                toast({ title: t.payment_pending_title, description: t.payment_pending_desc, className: 'bg-yellow-50 border-yellow-200 text-yellow-800' });
            } else {
                toast({ variant: 'destructive', title: t.not_active_title, description: t.not_active_desc });
            }
        } catch (err) {
            console.error('Verification error:', err);
            toast({ variant: 'destructive', title: t.error || 'Error', description: t.verify_error_desc });
        } finally {
            setVerifying(false);
        }
    };

    const handleLogout = async () => {
        await signOut();
        navigate('/');
    };

    useEffect(() => {
        if (!restaurant?.id) return;
        let alive = true;
        fetchPlansWithFull(supabase)
            .then((rows) => { if (alive) setPlans(rows || []); })
            .catch(() => {});
        return () => { alive = false; };
    }, [restaurant?.id]);

    const handleSubscribeFull = () => {
        if (fullCheckoutId) {
            window.location.href = buildCheckoutUrl(mpConfig, restaurant?.id, fullCheckoutId);
            return;
        }
        setFullPendingMsg(true);
    };

    useEffect(() => {
        if (authLoading) return;
        if (!restaurant) { setStatus('active'); return; }
        const silent = statusRef.current === 'active' && checkedRestaurantIdRef.current === restaurant.id;
        (async () => {
            const { state } = await checkLocalSubscription({ silent });
            const preId = searchParams.get('preapproval_id');
            if (preId) sessionStorage.setItem('mp_preapproval_id', preId);
            const fromMP = searchParams.get('from') === 'mp' || preId;
            if (fromMP && !returnHandledRef.current) {
                returnHandledRef.current = true;
                setSearchParams({}, { replace: true });
                if (state !== 'paid') {
                    // Aunque haya prueba vigente, al volver de MP se verifica el pago.
                    // Pequeña espera para que MP termine de procesar
                    setTimeout(async () => {
                        await handleVerifyStatus({ fromReturn: true, preapprovalId: preId });
                        sessionStorage.removeItem('mp_preapproval_id');
                    }, 1500);
                }
            }
        })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [restaurant?.id, authLoading]);

    // Si la carga inicial tarda más de 6s, mostrar botón de reintento; y al recuperar red/foco reintentar automático si falló.
    useEffect(() => {
        if (!authLoading && status !== 'loading') {
            setSlowLoading(false);
            return;
        }
        const timer = setTimeout(() => setSlowLoading(true), 6000);
        return () => clearTimeout(timer);
    }, [authLoading, status]);

    useEffect(() => {
        if (status !== 'error') return;
        const retry = () => {
            if (document.visibilityState === 'visible') {
                checkLocalSubscription();
            }
        };
        window.addEventListener('online', retry);
        document.addEventListener('visibilitychange', retry);
        return () => {
            window.removeEventListener('online', retry);
            document.removeEventListener('visibilitychange', retry);
        };
    }, [status, checkLocalSubscription]);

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
                        onClick={() => { setPaymentSuccess(false); }}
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
            <div className="h-screen flex flex-col items-center justify-center bg-slate-50 text-slate-600 p-6 text-center">
                <Loader2 className="w-10 h-10 animate-spin mb-4 text-orange-600" />
                <p className="animate-pulse font-medium">{t.loading_status}</p>
                {slowLoading && (
                    <div className="mt-5 flex flex-col sm:flex-row gap-2">
                        <Button
                            onClick={() => { setSlowLoading(false); authLoading ? retryAuthRecovery?.() : checkLocalSubscription(); }}
                            className="bg-orange-600 hover:bg-orange-700 text-white"
                        >
                            <RefreshCw className="w-4 h-4 mr-2" />
                            {lang === 'en' ? 'Retry' : lang === 'pt' ? 'Tentar novamente' : 'Reintentar'}
                        </Button>
                        <Button variant="outline" onClick={() => window.location.reload()}>
                            {lang === 'en' ? 'Reload' : lang === 'pt' ? 'Recarregar' : 'Recargar página'}
                        </Button>
                    </div>
                )}
            </div>
        );
    }

    if (status === 'error') {
        return (
            <div className="h-screen flex flex-col items-center justify-center bg-slate-900 text-white p-6 text-center">
                <div className="max-w-sm w-full bg-white text-slate-900 rounded-2xl p-6 shadow-2xl space-y-4">
                    <RefreshCw className="w-10 h-10 text-orange-600 mx-auto" />
                    <h2 className="text-lg font-bold">
                        {lang === 'en' ? 'Connection interrupted' : lang === 'pt' ? 'Conexão interrompida' : 'Conexión interrumpida'}
                    </h2>
                    <p className="text-sm text-slate-500">
                        {lang === 'en'
                            ? 'Could not verify your account right now. Check your internet and try again.'
                            : lang === 'pt'
                                ? 'Não foi possível verificar sua conta agora. Verifique a internet e tente novamente.'
                                : 'No pudimos verificar tu conexión en este momento. Revisá tu internet y reintentá.'}
                    </p>
                    <Button
                        onClick={() => checkLocalSubscription()}
                        className="w-full bg-orange-600 hover:bg-orange-700 text-white"
                    >
                        <RefreshCw className="w-4 h-4 mr-2" />
                        {lang === 'en' ? 'Retry' : lang === 'pt' ? 'Tentar novamente' : 'Reintentar'}
                    </Button>
                </div>
            </div>
        );
    }

    if (status === 'active') {
        if (access?.state === 'trial') {
            const tt = TRIAL_TXT[lang] || TRIAL_TXT.es;
            const days = trialDaysLeft(access.trialEndsAt);
            const urgent = days <= 3;
            return (
                <>
                    <div className={`flex flex-wrap items-center justify-center gap-3 px-4 py-2 text-sm font-medium ${urgent ? 'bg-amber-100 text-amber-900' : 'bg-blue-50 text-blue-900'}`}>
                        <span className="inline-flex items-center gap-2"><Clock className="w-4 h-4" />{tt.left(days)}</span>
                        <Button
                            size="sm"
                            onClick={() => { window.location.href = buildCheckoutUrl(mpConfig, restaurant?.id, commonCheckoutId); }}
                            className="h-7 bg-blue-600 hover:bg-blue-700 text-white"
                        >
                            {tt.cta}
                        </Button>
                        {fullCheckoutId && (
                            <Button
                                size="sm"
                                onClick={handleSubscribeFull}
                                className="h-7 bg-orange-600 hover:bg-orange-700 text-white"
                            >
                                <Sparkles className="w-3.5 h-3.5 mr-1" /> {t.full_plan_btn}
                            </Button>
                        )}
                    </div>
                    {children}
                </>
            );
        }
        return <>{children}</>;
    }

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
                        <h3 className="font-bold text-slate-400 text-xs tracking-widest uppercase">{t.acct_status}</h3>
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

                        {/* Suscripción Mensual Común */}
                        <div className="space-y-3 mb-5 text-left">
                            <Button 
                                onClick={() => { window.location.href = buildCheckoutUrl(mpConfig, restaurant?.id, commonCheckoutId); }}
                                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold h-12 text-base shadow-lg"
                            >
                                <CreditCard className="w-5 h-5 mr-2 shrink-0" />
                                <span className="truncate">{t.common_plan_title} · {mpConfig.LABEL}</span>
                            </Button>

                            {/* Suscripción Full (toda la app) */}
                            <div className="rounded-xl border-2 border-orange-500 bg-orange-50/70 p-3.5 space-y-2 shadow-sm">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-extrabold text-orange-700 tracking-wide uppercase flex items-center gap-1">
                                        <Sparkles className="w-3.5 h-3.5" /> {t.full_plan_badge}
                                    </span>
                                    {fullPrice != null && Number(fullPrice) > 0 && (
                                        <span className="text-xs font-extrabold text-slate-900">
                                            ${Number(fullPrice).toLocaleString()} {mpConfig.CURRENCY}
                                        </span>
                                    )}
                                </div>
                                <p className="text-xs text-slate-700">{t.full_plan_desc}</p>
                                <Button
                                    onClick={handleSubscribeFull}
                                    className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold h-11 text-sm shadow"
                                >
                                    <Sparkles className="w-4 h-4 mr-2 shrink-0" /> {t.full_plan_btn}
                                </Button>
                                {fullPendingMsg && !fullCheckoutId && (
                                    <p className="text-xs text-amber-800 bg-amber-100/90 border border-amber-200 rounded-lg p-2">
                                        {lang === 'en'
                                          ? 'The Full plan checkout is not enabled yet. You will be able to subscribe soon.'
                                          : lang === 'pt'
                                            ? 'O plano completo ainda não está disponível para pagamento. Em breve você poderá assiná-lo.'
                                            : 'El plan full todavía no está disponible para pagar en Mercado Pago. Pronto vas a poder contratarlo.'}
                                    </p>
                                )}
                            </div>
                        </div>

                        {/* Email de la cuenta / Mercado Pago + cambio seguro */}
                        <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-3.5 mb-5 text-left space-y-2">
                            <div className="flex items-start gap-2 text-xs text-blue-900">
                                <Mail className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                                <div className="min-w-0">
                                    <p className="text-[11px] font-bold text-blue-900">{t.blocker_email_mismatch_title}</p>
                                    <p className="text-[11px] text-blue-700 mt-0.5 leading-snug">{t.blocker_email_mismatch_desc}</p>
                                    <p className="text-[11px] text-blue-700 mt-1.5">{t.pay_with_email}</p>
                                    <p className="font-bold text-blue-950 truncate">{restaurant?.email || user?.email}</p>
                                </div>
                            </div>
                            {!user?.app_metadata?.staff && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setEmailDialogOpen(true)}
                                    className="w-full h-8 text-xs border-blue-200 bg-white text-blue-700 hover:bg-blue-100"
                                >
                                    {t.change_email_btn}
                                </Button>
                            )}
                        </div>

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
                                onClick={() => handleVerifyStatus()} 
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
                            <LogOut className="w-4 h-4 mr-2" /> {t.logout_btn}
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
                        <SubscriptionPanel restaurant={restaurant} subscription={subscription} access={access} />
                     </div>

                     <div className="mt-8 flex items-center justify-center gap-2 text-xs text-slate-400">
                        <ShieldAlert className="w-3 h-3" /> {t.secure_payments}
                     </div>
                </div>
            </motion.div>
            <ChangeAccountEmailDialog open={emailDialogOpen} onOpenChange={setEmailDialogOpen} />
        </div>
    );
};

export default SubscriptionBlocker;
