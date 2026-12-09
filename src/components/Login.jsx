import React, { useState, useEffect } from 'react';
import { pinInputProps } from '@/lib/pinInput';
import { motion } from 'framer-motion';
import { User, ArrowRight, LogOut, Mail, Wallet, Truck, Flame, Bike, Store, UtensilsCrossed, Pencil, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import { Link } from 'react-router-dom';
import { ownerLogin } from '@/lib/ownerApi';
import RestaurantLogo from '@/components/RestaurantLogo';

// Chrome ignora autocomplete="off" en campos type=password. Si el navegador permite ocultar el texto por CSS,
// se usa un campo de texto enmascarado para que no ofrezca autorrelleno; si no, queda type=password.
const OWNER_MASK_OK = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('-webkit-text-security', 'disc');

const LOGIN_TXT = {
  es: {
    ownerTitle: 'Acceso del propietario',
    ownerPassPh: 'Contraseña',
    cancel: 'Cancelar',
    enter: 'Entrar',
    ownerLocked: (m) => `Demasiados intentos. Probá de nuevo en ${m || 15} minutos.`,
    ownerInvalid: 'Contraseña incorrecta.',
    ownerFail: 'No se pudo entrar. Probá de nuevo.',
    pinLocked: 'Demasiados intentos. Espera 15 minutos e intenta de nuevo.',
    pinNotSet: 'El administrador todavía no configuró el PIN de este perfil.',
    pickWaiter: 'Elegí tu nombre.',
    pinFormat: 'Define un PIN de 4 a 8 dígitos.',
    ownerPinCreated: 'PIN de administrador creado',
    selectWaiterOpt: '-- Elegí tu nombre --',
    noWaiters: 'No hay mozos disponibles',
    waiterTitle: 'Mozo',
    descAdmin: 'Administración',
    descCashier: 'Caja / Mostrador',
    descKitchen: 'Cocina',
    descDelivery: 'Repartidores',
    descWaiter: 'Salón',
    descDriver: 'Conductor',
    bizPh: 'La Pizzería de Juan',
  },
  pt: {
    ownerTitle: 'Acesso do proprietário',
    ownerPassPh: 'Senha',
    cancel: 'Cancelar',
    enter: 'Entrar',
    ownerLocked: (m) => `Muitas tentativas. Tente novamente em ${m || 15} minutos.`,
    ownerInvalid: 'Senha incorreta.',
    ownerFail: 'Não foi possível entrar. Tente novamente.',
    pinLocked: 'Muitas tentativas. Aguarde 15 minutos e tente novamente.',
    pinNotSet: 'O administrador ainda não configurou o PIN deste perfil.',
    pickWaiter: 'Escolha seu nome.',
    pinFormat: 'Defina um PIN de 4 a 8 dígitos.',
    ownerPinCreated: 'PIN de administrador criado',
    selectWaiterOpt: '-- Escolha seu nome --',
    noWaiters: 'Não há garçons disponíveis',
    waiterTitle: 'Garçom',
    descAdmin: 'Administração',
    descCashier: 'Caixa / Balcão',
    descKitchen: 'Cozinha',
    descDelivery: 'Entregadores',
    descWaiter: 'Salão',
    descDriver: 'Entregador',
    bizPh: 'Pizzaria do João',
  },
  en: {
    ownerTitle: 'Owner access',
    ownerPassPh: 'Password',
    cancel: 'Cancel',
    enter: 'Sign in',
    ownerLocked: (m) => `Too many attempts. Try again in ${m || 15} minutes.`,
    ownerInvalid: 'Incorrect password.',
    ownerFail: 'Could not sign in. Please try again.',
    pinLocked: 'Too many attempts. Wait 15 minutes and try again.',
    pinNotSet: 'The admin has not set a PIN for this profile yet.',
    pickWaiter: 'Pick your name.',
    pinFormat: 'Set a 4 to 8 digit PIN.',
    ownerPinCreated: 'Admin PIN created',
    selectWaiterOpt: '-- Pick your name --',
    noWaiters: 'No waiters available',
    waiterTitle: 'Waiter',
    descAdmin: 'Administration',
    descCashier: 'Cashier / Counter',
    descKitchen: 'Kitchen',
    descDelivery: 'Dispatch',
    descWaiter: 'Dining Room',
    descDriver: 'Driver',
    bizPh: "John's Pizzeria",
  },
};

const Login = ({ onRoleSelect, initialRole = null, staffOnly = false, onOwnerAccess }) => {
  const {
    restaurant,
    sendOtp,
    verifyOtp,
    signOut,
    user,
    accountEditMode,
    setAccountEditMode,
    updateRestaurantProfile,
    requestEmailChange,
    confirmEmailChangeOtp,
  } = useAuth();
  const { toast } = useToast();
  const { t, setLang, lang } = useSettings();
  const lt = LOGIN_TXT[lang] || LOGIN_TXT.es;
  
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [restName, setRestName] = useState('');
  const [country, setCountry] = useState('');
  const [loading, setLoading] = useState(false);
  const [otpStep, setOtpStep] = useState(false);
  const [otpForEdit, setOtpForEdit] = useState(false);
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [trialBanner, setTrialBanner] = useState(null);

  const [editName, setEditName] = useState('');
  const [editCountry, setEditCountry] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editEmailPending, setEditEmailPending] = useState('');
  const [editEmailCode, setEditEmailCode] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState('');
  
  const [roleMode, setRoleMode] = useState(initialRole);
  const [pin, setPin] = useState('');
  const [waiters, setWaiters] = useState([]);
  const [waiterId, setWaiterId] = useState('');
  const [ownerOpen, setOwnerOpen] = useState(false);
  const [ownerPass, setOwnerPass] = useState('');
  const [ownerBusy, setOwnerBusy] = useState(false);
  const [ownerMsg, setOwnerMsg] = useState('');

  const handleOwnerLogin = async (e) => {
    e.preventDefault();
    if (!ownerPass || ownerBusy) return;
    setOwnerBusy(true); setOwnerMsg('');
    try {
      const res = await ownerLogin(ownerPass);
      if (res.ok) { setOwnerPass(''); setOwnerOpen(false); onOwnerAccess?.(res.token); return; }
      if (res.error === 'locked') setOwnerMsg(lt.ownerLocked(res.minutes));
      else if (res.error === 'invalid') setOwnerMsg(lt.ownerInvalid);
      else setOwnerMsg(lt.ownerFail);
    } finally {
      setOwnerBusy(false); setOwnerPass('');
    }
  };


  // Con Delivery apagado no se entra como repartidor ni conductor (tampoco por enlace directo)
  useEffect(() => {
    if (restaurant?.delivery_enabled === false && ['delivery', 'driver'].includes(roleMode)) setRoleMode(null);
  }, [restaurant?.delivery_enabled, roleMode]);

  useEffect(() => {
    let alive = true;
    supabase.rpc('get_public_trial_banner')
      .then(({ data, error }) => {
        if (!alive || error) return;
        if (data?.active && Number(data?.days) > 0) {
          setTrialBanner({ active: true, days: Number(data.days) });
        } else {
          setTrialBanner(null);
        }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (accountEditMode && restaurant) {
       setMode('edit_profile');
       setEditName(restaurant.name || '');
       setEditCountry(restaurant.country || '');
       setEditEmail(restaurant.email || user?.email || '');
       setEditEmailPending('');
       setEditEmailCode('');
       setEditError('');
    } else if (restaurant) {
       setMode('role_select');
    } else if (!user) {
       setMode((prev) => (['login', 'register', 'edit'].includes(prev) ? prev : 'login'));
    }
  }, [restaurant, user, accountEditMode]);

  // Cuenta regresiva para reenviar el código (Supabase limita el reenvío por correo)
  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const requestCode = async () => {
    const isReg = mode === 'register';
    const { error, noAccount } = await sendOtp({
      email: email.trim().toLowerCase(),
      restaurantName: isReg ? restName.trim() : '',
      country: isReg ? country : '',
      createUser: isReg,
    });
    if (error) {
      if (noAccount) toast({ variant: 'destructive', title: t('login_error'), description: t('otp_no_account') });
      return false;
    }
    setCooldown(60);
    return true;
  };

  const handleAuth = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const fromEdit = mode === 'edit';
      if (await requestCode()) {
        setOtpForEdit(fromEdit);
        setCode('');
        setOtpStep(true);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0) return;
    setLoading(true);
    try { await requestCode(); } finally { setLoading(false); }
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    if (code.length !== 6) return;
    setLoading(true);
    try {
      if (otpForEdit) setAccountEditMode(true);
      const { error } = await verifyOtp({ email: email.trim().toLowerCase(), token: code });
      if (error) {
        if (otpForEdit) setAccountEditMode(false);
        setCode('');
      } else {
        setOtpStep(false);
      }
      // Si sale bien, onAuthStateChange abre la sesión y muestra role_select o edit_profile
    } finally {
      setLoading(false);
    }
  };

  const finishEditToLogin = async (toastMsg) => {
    await signOut();
    setOtpStep(false);
    setOtpForEdit(false);
    setCode('');
    setEditEmailPending('');
    setEditEmailCode('');
    setEditError('');
    setEmail('');
    setMode('login');
    if (toastMsg) toast({ title: toastMsg });
  };

  const handleSaveEditProfile = async (e) => {
    e.preventDefault();
    setEditError('');
    const currentEmail = String(restaurant?.email || user?.email || '').trim().toLowerCase();
    const targetEmail = editEmail.trim().toLowerCase();
    const emailChanged = targetEmail && targetEmail !== currentEmail;

    setEditBusy(true);
    try {
      const { error: profErr } = await updateRestaurantProfile({
        name: editName,
        country: editCountry,
      });
      if (profErr) {
        setEditError(profErr.message || t('error_saving'));
        return;
      }

      if (emailChanged) {
        const { error: mailErr } = await requestEmailChange(targetEmail);
        if (mailErr) {
          setEditError(mailErr.message || t('unexpected_error'));
          return;
        }
        setEditEmailPending(targetEmail);
        toast({ title: t('change_email_title'), description: t('change_email_sent') });
        return;
      }

      await finishEditToLogin(t('edit_saved_toast'));
    } finally {
      setEditBusy(false);
    }
  };

  const handleConfirmEditEmailCode = async (e) => {
    e.preventDefault();
    if (!editEmailPending || editEmailCode.trim().length < 6) return;
    setEditError('');
    setEditBusy(true);
    try {
      const { error } = await confirmEmailChangeOtp(editEmailPending, editEmailCode.trim());
      if (error) {
        setEditError(error.message || t('otp_invalid'));
        return;
      }
      await finishEditToLogin(t('change_email_success'));
    } finally {
      setEditBusy(false);
    }
  };

  // Mozo: cargar la lista de nombres (solo id y nombre de mozos activos) para elegir antes del PIN
  useEffect(() => {
    if (roleMode !== 'waiter' || !restaurant) return;
    let cancelled = false;
    supabase.rpc('waiter_login_list', { p_restaurant_id: restaurant.id }).then(({ data }) => {
      if (!cancelled) setWaiters(Array.isArray(data) ? data : []);
    });
    return () => { cancelled = true; };
  }, [roleMode, restaurant]);

  const pinError = (reason) => {
    if (reason === 'locked') return lt.pinLocked;
    if (reason === 'not_set') return lt.pinNotSet;
    return t('pin_incorrect');
  };

  const handleRoleAuth = async (e) => {
    if (e) e.preventDefault();
    if (!restaurant || !roleMode || loading) return;
    const enteredPin = String(pin || '').trim();
    if (!enteredPin) return;
    if (roleMode === 'waiter' && !waiterId) {
      toast({ variant: 'destructive', title: t('error'), description: lt.pickWaiter });
      return;
    }

    setLoading(true);
    try {
      if (roleMode === 'owner') {
        // El owner ya tiene sesión real; el PIN es una segunda barrera en el dispositivo.
        const { data, error } = await supabase.rpc('verify_owner_pin', { p_pin: enteredPin });
        if (error) throw error;
        if (data?.ok) {
          onRoleSelect({ role: 'owner', name: t('admin') });
        } else if (data?.reason === 'not_set') {
          // Primer uso: el PIN ingresado queda como PIN de administrador
          if (!/^[0-9]{4,8}$/.test(enteredPin)) {
            toast({ variant: 'destructive', title: t('error'), description: lt.pinFormat });
          } else {
            const { error: setErr } = await supabase.rpc('set_staff_pin', { p_role: 'owner', p_pin: enteredPin });
            if (setErr) throw setErr;
            toast({ title: lt.ownerPinCreated });
            onRoleSelect({ role: 'owner', name: t('admin') });
          }
        } else {
          toast({ variant: 'destructive', title: t('pin_incorrect'), description: pinError(data?.reason) });
        }
      } else {
        // Cocina, caja, delivery y conductor: sesión staff emitida por la Edge Function
        const { data, error } = await supabase.functions.invoke('staff-login', {
          body: { restaurant_id: restaurant.id, role: roleMode, pin: enteredPin, ...(roleMode === 'waiter' ? { waiter_id: waiterId } : {}) },
        });
        let reason = data?.error;
        if (error && !reason) {
          try { reason = (await error.context?.json?.())?.error; } catch { /* ignore */ }
        }
        if (error || !data?.ok) {
          toast({ variant: 'destructive', title: t('pin_incorrect'), description: pinError(reason) });
        } else {
          const { error: sessErr } = await supabase.auth.setSession(data.session);
          if (sessErr) throw sessErr;
          // App.jsx detecta la sesión staff y abre el panel correspondiente
        }
      }
    } catch (err) {
      console.error('Role auth error', err);
      toast({ variant: 'destructive', title: t('error'), description: t('unexpected_error') });
    } finally {
      setPin('');
      setLoading(false);
    }
  };

  const getRoleTitle = (role) => {
      switch(role) {
          case 'owner': return t('admin');
          case 'kitchen': return t('kitchen');
          case 'cashier': return t('cashier');
          case 'delivery': return t('delivery_role');
          case 'driver': return t('driver_role');
          case 'waiter': return lt.waiterTitle;
          default: return role;
      }
  };

  // 1. Pantalla de código (6 dígitos) — login y registro
  if (otpStep) {
      return (
          <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-app-canvas">
              <motion.div
                initial={{ opacity: 0, y: 18, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                className="w-full max-w-md bg-white rounded-3xl border border-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_28px_60px_-15px_rgba(0,0,0,0.65)] p-8"
              >
                  <div className="text-center space-y-5">
                      <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-b from-orange-400 to-orange-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_6px_0_#9a3412,0_12px_24px_-6px_rgba(234,88,12,0.45)] mx-auto">
                          <Mail className="w-8 h-8 text-white" />
                      </div>
                      <div>
                          <h3 className="text-xl font-bold text-slate-900">{t('otp_title')}</h3>
                          <p className="text-sm text-slate-500 mt-2">
                              {t('otp_sent_to')}{' '}
                              <span className="font-semibold text-orange-600">{email}</span>
                          </p>
                      </div>

                      <form onSubmit={handleVerify} className="space-y-4">
                          <input
                              type="text"
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              autoFocus
                              maxLength={6}
                              value={code}
                              onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ''))}
                              className="w-full p-3.5 border border-slate-200 bg-slate-50/70 rounded-xl text-center font-mono tabular-nums text-3xl tracking-[0.5em] text-slate-900 shadow-[inset_0_2px_4px_rgba(15,23,42,0.06)] focus:bg-white focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none transition-all"
                              placeholder="······"
                              required
                          />
                          <Button type="submit" disabled={loading || code.length !== 6} className="w-full btn-3d-primary border-0 text-white h-12 text-base font-bold rounded-xl">
                              {loading ? <span className="animate-spin">⏳</span> : t('otp_verify_btn')}
                          </Button>
                      </form>

                      <div className="flex flex-col items-center gap-2 text-sm">
                          <button
                              type="button"
                              onClick={handleResend}
                              disabled={cooldown > 0 || loading}
                              className="text-violet-600 font-medium hover:underline disabled:text-slate-400 disabled:no-underline"
                          >
                              {cooldown > 0 ? `${t('otp_resend_in')} ${cooldown}s` : t('otp_resend')}
                          </button>
                          <button
                              type="button"
                              onClick={() => { setOtpStep(false); setOtpForEdit(false); setAccountEditMode(false); setCode(''); setCooldown(0); }}
                              className="text-slate-500 hover:text-slate-900 flex items-center gap-1"
                          >
                              <ArrowRight className="w-4 h-4 rotate-180" /> {t('otp_change_email')}
                          </button>
                      </div>

                      <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-left">
                          <p className="text-xs text-amber-700">{t('check_spam_folder')}</p>
                      </div>
                  </div>
              </motion.div>
          </div>
      );
  }

  // 2. Formulario Editar cuenta (luego de validar OTP en pestaña Editar)
  if (mode === 'edit_profile' && accountEditMode && restaurant) {
      return (
          <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-app-canvas">
              <motion.div
                initial={{ opacity: 0, y: 18, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="w-full max-w-md bg-white rounded-3xl border border-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_28px_60px_-15px_rgba(0,0,0,0.65)] p-6 sm:p-8"
              >
                  <div className="mb-5">
                      <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                          <Pencil className="w-5 h-5 text-orange-600" />
                          {t('edit_form_title')}
                      </h2>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">{t('edit_form_desc')}</p>
                  </div>

                  {!editEmailPending ? (
                      <form onSubmit={handleSaveEditProfile} className="space-y-4">
                          <div>
                              <label className="text-xs font-semibold text-slate-600 mb-1.5 block">{t('business_name')}</label>
                              <input
                                type="text"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                className="w-full px-4 py-2.5 border border-slate-200 bg-slate-50/70 rounded-xl text-slate-900 focus:bg-white focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none transition-all"
                                required
                              />
                          </div>

                          <div>
                              <label className="text-xs font-semibold text-slate-600 mb-1.5 block">{t('country_label')}</label>
                              <select
                                value={editCountry}
                                onChange={(e) => setEditCountry(e.target.value)}
                                required
                                className="w-full px-4 py-2.5 border border-slate-200 rounded-xl bg-slate-50/70 text-slate-900 focus:bg-white focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none transition-all"
                              >
                                <option value="">{t('select_country')}</option>
                                <option value="AR">🇦🇷 {t('country_argentina')}</option>
                                <option value="BR">🇧🇷 {t('country_brazil')}</option>
                              </select>
                          </div>

                          <div>
                              <label className="text-xs font-semibold text-slate-600 mb-1.5 block">{t('email')}</label>
                              <input
                                type="email"
                                value={editEmail}
                                onChange={(e) => setEditEmail(e.target.value)}
                                className="w-full px-4 py-2.5 border border-slate-200 bg-slate-50/70 rounded-xl text-slate-900 focus:bg-white focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none transition-all"
                                required
                              />
                              <div className="mt-2 rounded-xl bg-sky-50 border border-sky-200/80 p-2.5 text-left flex items-start gap-2">
                                <Mail className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                                <div className="text-[11px] leading-snug text-sky-900">
                                  <p className="font-bold">{t('mp_email_notice_title')}</p>
                                  <p className="text-sky-800/90 mt-0.5">{t('mp_email_notice_desc')}</p>
                                  <p className="text-sky-700 mt-1">{t('edit_email_confirm_hint')}</p>
                                </div>
                              </div>
                          </div>

                          {editError && <p className="text-xs text-red-600 font-medium">{editError}</p>}

                          <div className="space-y-2 pt-1">
                              <Button type="submit" disabled={editBusy} className="w-full btn-3d-primary border-0 text-white h-11 text-sm font-bold rounded-xl">
                                  {editBusy ? t('saving') : t('edit_save_btn')}
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                disabled={editBusy}
                                onClick={() => finishEditToLogin()}
                                className="w-full text-slate-500 hover:text-slate-800"
                              >
                                  {t('edit_cancel_btn')}
                              </Button>
                          </div>
                      </form>
                  ) : (
                      <form onSubmit={handleConfirmEditEmailCode} className="space-y-4">
                          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 flex items-start gap-2">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                              <div>
                                  <p className="font-bold break-all">{editEmailPending}</p>
                                  <p className="mt-1 leading-relaxed">{t('change_email_sent')}</p>
                              </div>
                          </div>

                          <div>
                              <label className="text-xs font-semibold text-slate-700 mb-1.5 block">{t('change_email_code_label')}</label>
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                value={editEmailCode}
                                onChange={(e) => setEditEmailCode(e.target.value.replace(/[^0-9]/g, ''))}
                                placeholder="······"
                                className="w-full p-3 border border-slate-200 bg-slate-50 rounded-xl text-center font-mono tabular-nums text-2xl tracking-[0.45em] text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                              />
                          </div>

                          {editError && <p className="text-xs text-red-600 font-medium">{editError}</p>}

                          <Button type="submit" disabled={editBusy || editEmailCode.length < 6} className="w-full btn-3d-primary border-0 text-white h-11 text-sm font-bold rounded-xl">
                              {t('change_email_verify_btn')}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={editBusy}
                            onClick={() => finishEditToLogin()}
                            className="w-full text-slate-700"
                          >
                              {t('edit_finish_to_login')}
                          </Button>
                      </form>
                  )}
              </motion.div>
          </div>
      );
  }

  // 3. Login / Register / Edit Screen
  if (mode === 'login' || mode === 'register' || mode === 'edit') {
      return (
          <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-app-canvas">
              {/* Logo and Title */}
              <div className="mb-5 text-center">
                  <div className="w-24 h-24 bg-white rounded-[1.5rem] p-1.5 flex items-center justify-center mx-auto mb-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_6px_0_#cbd5e1,0_20px_40px_-10px_rgba(0,0,0,0.65)] border border-white/90">
                      <img
                        src={`${import.meta.env.BASE_URL}icons/icon-192x192.png`}
                        alt="Alas Delivery"
                        className="w-full h-full object-contain rounded-[1.15rem]"
                      />
                  </div>
                  <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">Alas Delivery</h1>
                  <p className="text-slate-400 text-sm mt-1.5">{t('app_tagline')}</p>
              </div>

              {/* Dynamic Free Trial Banner (synced from Supabase app_config) */}
              {trialBanner?.active && trialBanner.days > 0 && (
                  <div className="w-full max-w-md mb-4 rounded-2xl bg-emerald-950/75 border border-emerald-500/35 px-4 py-3 text-center">
                      <p className="text-sm font-bold text-emerald-200">{t('trial_banner_title')}</p>
                      <p className="text-xs text-emerald-300/90 mt-0.5 font-semibold tabular-nums">
                          {trialBanner.days} {t('trial_banner_days')}
                      </p>
                  </div>
              )}

              {/* Card with 3 Tabs */}
              <motion.div
                initial={{ opacity: 0, y: 18, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                className="w-full max-w-md bg-white rounded-3xl border border-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_28px_60px_-15px_rgba(0,0,0,0.65)] overflow-hidden"
              >
                  {/* Language Switcher */}
                  <div className="flex justify-end items-center gap-1 p-4 pb-0">
                      <div className="flex items-center gap-1 bg-slate-100 rounded-xl p-1 shadow-[inset_0_1px_2px_rgba(15,23,42,0.08)] border border-slate-200/70">
                          {['es','en','pt'].map(l => (
                              <button 
                                key={l} 
                                onClick={() => setLang(l)} 
                                className={`text-xs font-bold uppercase px-3 py-1.5 rounded-lg transition-all duration-150 ${
                                  lang === l 
                                    ? 'bg-white text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_0_#cbd5e1,0_4px_8px_-2px_rgba(15,23,42,0.12)]' 
                                    : 'text-slate-500 hover:text-slate-800'
                                }`}
                              >
                                {l}
                              </button>
                          ))}
                      </div>
                  </div>

                  {/* Tabs: Entrar | Registrar | Editar */}
                  <div className="px-5 pt-3">
                    <div className="grid grid-cols-3 gap-1.5 bg-slate-100/90 p-1.5 rounded-2xl shadow-[inset_0_1px_2px_rgba(15,23,42,0.08)] border border-slate-200/70">
                        <button
                            type="button"
                            onClick={() => setMode('login')}
                            className={`flex items-center justify-center gap-1.5 px-1.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl whitespace-nowrap shrink-0 min-w-0 transition-all duration-150 ${
                                mode === 'login' 
                                    ? 'bg-white text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_0_#cbd5e1,0_6px_12px_-4px_rgba(15,23,42,0.14)]' 
                                    : 'text-slate-500 hover:text-slate-800'
                            }`}
                        >
                            <User className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{t('login_tab')}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setMode('register')}
                            className={`flex items-center justify-center gap-1.5 px-1.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl whitespace-nowrap shrink-0 min-w-0 transition-all duration-150 ${
                                mode === 'register' 
                                    ? 'bg-white text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_0_#cbd5e1,0_6px_12px_-4px_rgba(15,23,42,0.14)]' 
                                    : 'text-slate-500 hover:text-slate-800'
                            }`}
                        >
                            <Store className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{t('register_tab')}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setMode('edit')}
                            className={`flex items-center justify-center gap-1.5 px-1.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl whitespace-nowrap shrink-0 min-w-0 transition-all duration-150 ${
                                mode === 'edit' 
                                    ? 'bg-white text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_0_#cbd5e1,0_6px_12px_-4px_rgba(15,23,42,0.14)]' 
                                    : 'text-slate-500 hover:text-slate-800'
                            }`}
                        >
                            <Pencil className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{t('edit_tab')}</span>
                        </button>
                    </div>
                  </div>

                  {/* Form Content */}
                  <div className="p-6">
                      <form onSubmit={handleAuth} className="space-y-4">
                          {mode === 'edit' && (
                              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-left">
                                  <p className="text-xs font-bold text-slate-800">{t('edit_intro_title')}</p>
                                  <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">{t('edit_intro_desc')}</p>
                              </div>
                          )}
                          {mode === 'register' && (
                              <div>
                                  <label className="text-xs font-semibold text-slate-600 mb-1.5 block">{t('business_name')}</label>
                                  <input 
                                    value={restName} onChange={(e) => setRestName(e.target.value)} 
                                    className="w-full px-4 py-2.5 border border-slate-200 bg-slate-50/70 rounded-xl text-slate-900 shadow-[inset_0_1px_2px_rgba(15,23,42,0.06)] focus:bg-white focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none transition-all" 
                                    placeholder={lt.bizPh} required 
                                  />
                              </div>
                          )}
                          {mode === 'register' && (
                              <div>
                                  <label className="text-xs font-semibold text-slate-600 mb-1.5 block">{t('country_label')}</label>
                                  <select
                                    value={country} onChange={(e) => setCountry(e.target.value)} required
                                    className="w-full px-4 py-2.5 border border-slate-200 rounded-xl bg-slate-50/70 text-slate-900 shadow-[inset_0_1px_2px_rgba(15,23,42,0.06)] focus:bg-white focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none transition-all"
                                  >
                                    <option value="">{t('select_country')}</option>
                                    <option value="AR">🇦🇷 {t('country_argentina')}</option>
                                    <option value="BR">🇧🇷 {t('country_brazil')}</option>
                                  </select>
                                  {country === 'BR' && <p className="text-[11px] text-slate-500 mt-1">{t('country_pix_hint')}</p>}
                              </div>
                          )}
                          <div>
                              <label className="text-xs font-semibold text-slate-600 mb-1.5 block">{t('email')}</label>
                              <input 
                                type="email" value={email} onChange={(e) => setEmail(e.target.value)} 
                                className="w-full px-4 py-2.5 border border-slate-200 bg-slate-50/70 rounded-xl text-slate-900 shadow-[inset_0_1px_2px_rgba(15,23,42,0.06)] focus:bg-white focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none transition-all" 
                                placeholder={t('email_placeholder')} required 
                              />
                              {mode === 'register' && (
                                <p className="mt-2 text-[11px] leading-snug text-slate-500">
                                  {t('mp_email_register_optional')}
                                </p>
                              )}
                          </div>

                          <Button type="submit" disabled={loading} className="w-full btn-3d-primary border-0 text-white h-12 text-base font-bold rounded-xl">
                              {loading ? <span className="animate-spin">⏳</span> : t('otp_send_btn')}
                          </Button>
                          <p className="text-[11px] text-slate-400 text-center">{t('otp_hint')}</p>
                          {mode === 'register' && (
                            <p className="text-[11px] text-slate-500 text-center">
                              {t('privacy_accept')}{' '}<Link to="/privacidad" className="underline text-orange-600 font-medium">{t('privacy_link')}</Link>
                            </p>
                          )}
                      </form>
                  </div>
              </motion.div>

              {/* Footer */}
              <p className="text-slate-500 text-sm mt-7">Alas Delivery © {new Date().getFullYear()} — {t('all_rights_reserved')}</p>
              <Link to="/privacidad" className="mt-2 text-xs text-slate-400 underline hover:text-slate-200">{t('privacy_link')}</Link>
              {onOwnerAccess && (
                <button type="button" onClick={() => { setOwnerOpen(true); setOwnerMsg(''); }} className="mt-3 text-[11px] text-slate-600 hover:text-slate-400">admin</button>
              )}

              {ownerOpen && (
                <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setOwnerOpen(false)}>
                  <form onSubmit={handleOwnerLogin} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm bg-white rounded-3xl p-6 space-y-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_28px_60px_-15px_rgba(0,0,0,0.6)]">
                    <h3 className="text-lg font-bold text-slate-900">{lt.ownerTitle}</h3>
                    <input
                      type={OWNER_MASK_OK ? 'text' : 'password'}
                      name="owner-access-code" autoFocus autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                      data-lpignore="true" data-1p-ignore="true" data-form-type="other"
                      style={OWNER_MASK_OK ? { WebkitTextSecurity: 'disc' } : undefined}
                      value={ownerPass} onChange={(e) => setOwnerPass(e.target.value)}
                      placeholder={lt.ownerPassPh} className="w-full px-4 py-2.5 border border-slate-200 bg-slate-50/70 rounded-xl text-slate-900 shadow-[inset_0_1px_2px_rgba(15,23,42,0.06)] focus:bg-white focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none" />
                    {ownerMsg && <p className="text-sm text-red-600">{ownerMsg}</p>}
                    <div className="flex gap-2.5">
                      <Button type="button" variant="outline" className="flex-1 text-slate-700" onClick={() => setOwnerOpen(false)}>{lt.cancel}</Button>
                      <Button type="submit" disabled={ownerBusy || !ownerPass} className="flex-1 btn-3d-primary border-0 text-white">
                        {ownerBusy ? <span className="animate-spin">⏳</span> : lt.enter}
                      </Button>
                    </div>
                  </form>
                </div>
              )}
          </div>
      );
  }

  // 4. Role Selection — Only 4 roles
  if (mode === 'role_select' && !roleMode) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-app-canvas">
            <div className="flex items-center justify-center gap-3.5 mb-2">
                <RestaurantLogo
                    logoUrl={restaurant?.logo_url}
                    name={restaurant?.name}
                    className="w-16 h-16"
                    textClass="text-2xl"
                    ringClass="border-2 border-white/25 shadow-[0_12px_28px_-6px_rgba(0,0,0,0.6)]"
                />
                <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">{restaurant?.name}</h1>
            </div>
            <p className="text-slate-400 mb-8 text-sm sm:text-base">{t('select_profile')}</p>
            
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 md:gap-5 max-w-5xl w-full">
            <RoleCard 
                icon={<User className="w-7 h-7 text-orange-600" />} 
                title={t('admin')} 
                desc={lt.descAdmin} 
                color="bg-gradient-to-b from-orange-50 to-orange-100 border border-orange-200/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_4px_0_#fed7aa]" 
                onClick={() => setRoleMode('owner')} 
            />
            <RoleCard 
                icon={<Wallet className="w-7 h-7 text-cyan-600" />} 
                title={t('cashier')} 
                desc={lt.descCashier} 
                color="bg-gradient-to-b from-cyan-50 to-cyan-100 border border-cyan-200/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_4px_0_#a5f3fc]" 
                onClick={() => setRoleMode('cashier')} 
            />
            <RoleCard 
                icon={<Flame className="w-7 h-7 text-red-600" />} 
                title={t('kitchen')} 
                desc={lt.descKitchen} 
                color="bg-gradient-to-b from-red-50 to-red-100 border border-red-200/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_4px_0_#fecaca]" 
                onClick={() => setRoleMode('kitchen')} 
            />
            {restaurant?.delivery_enabled !== false && (
            <RoleCard 
                icon={<Truck className="w-7 h-7 text-green-600" />} 
                title={t('delivery_role')} 
                desc={lt.descDelivery} 
                color="bg-gradient-to-b from-green-50 to-green-100 border border-green-200/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_4px_0_#bbf7d0]" 
                onClick={() => setRoleMode('delivery')} 
            />
            )}
            {restaurant?.salon_enabled !== false && (
            <RoleCard 
                icon={<UtensilsCrossed className="w-7 h-7 text-amber-600" />} 
                title={lt.waiterTitle} 
                desc={lt.descWaiter} 
                color="bg-gradient-to-b from-amber-50 to-amber-100 border border-amber-200/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_4px_0_#fde68a]" 
                onClick={() => setRoleMode('waiter')} 
            />
            )}
            {restaurant?.delivery_enabled !== false && (
            <RoleCard 
                icon={<Bike className="w-7 h-7 text-emerald-600" />} 
                title={t('driver_role')} 
                desc={lt.descDriver} 
                color="bg-gradient-to-b from-emerald-50 to-emerald-100 border border-emerald-200/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_4px_0_#a7f3d0]" 
                onClick={() => setRoleMode('driver')} 
            />
            )}
            </div>

            <Button variant="outline" onClick={signOut} className="mt-10 bg-slate-900/80 text-slate-300 border-slate-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_3px_0_#020617] hover:bg-slate-800 hover:text-white">
                <LogOut className="w-4 h-4 mr-2" /> {t('logout')}
            </Button>
        </div>
      );
  }

  // 5. Role Auth (PIN)
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-app-canvas">
    <motion.div
      initial={{ opacity: 0, scale: 0.96, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="w-full max-w-md p-8 bg-white rounded-3xl border border-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_28px_60px_-15px_rgba(0,0,0,0.65)] relative"
    >
        <Button variant="ghost" className="absolute top-3 left-3 text-slate-500 hover:text-slate-900" onClick={() => setRoleMode(null)}>{t('back')}</Button>
        <h2 className="text-2xl font-extrabold text-center mb-6 mt-2 text-slate-900 capitalize">
             {getRoleTitle(roleMode)}
        </h2>

        <form onSubmit={handleRoleAuth} className="space-y-4">
             {roleMode === 'waiter' && (
               <select
                 value={waiterId}
                 onChange={(e) => setWaiterId(e.target.value)}
                 className="w-full p-3 border border-slate-200 rounded-xl text-slate-900 bg-slate-50/70 shadow-[inset_0_1px_2px_rgba(15,23,42,0.06)] focus:bg-white focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none"
               >
                 <option value="">{waiters.length ? lt.selectWaiterOpt : lt.noWaiters}</option>
                 {waiters.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
               </select>
             )}
             <input 
                {...pinInputProps('role-pin')}
                placeholder={t('pin_security')}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ''))}
                className="w-full p-3.5 border border-slate-200 bg-slate-50/70 rounded-xl text-center font-mono tabular-nums text-2xl tracking-[0.4em] text-slate-900 shadow-[inset_0_2px_4px_rgba(15,23,42,0.06)] focus:bg-white focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none transition-all"
                autoFocus
                maxLength={8}
             />

             <Button 
                type="button" 
                onClick={handleRoleAuth} 
                disabled={loading}
                className="w-full btn-3d-primary border-0 text-white h-12 text-base font-bold rounded-xl"
             >
                 {t('login_btn')} <ArrowRight className="w-4 h-4 ml-2" />
             </Button>
        </form>

    </motion.div>
    </div>
  );
};

const RoleCard = ({ icon, title, desc, color, onClick }) => (
  <motion.button
    type="button"
    whileHover={{ y: -4, scale: 1.02 }} 
    whileTap={{ y: 3, scale: 0.98 }}
    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
    onClick={onClick} 
    className="cursor-pointer bg-white p-6 rounded-3xl border border-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_6px_0_#cbd5e1,0_18px_36px_-10px_rgba(0,0,0,0.45)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,1),0_8px_0_#cbd5e1,0_24px_44px_-10px_rgba(234,88,12,0.28)] active:shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_2px_0_#cbd5e1,0_8px_16px_-6px_rgba(0,0,0,0.4)] flex flex-col items-center gap-3.5 text-center transition-shadow duration-150"
  >
    <div className={`w-16 h-16 ${color} rounded-2xl flex items-center justify-center`}>
      {icon}
    </div>
    <div>
      <h2 className="text-lg font-bold text-slate-900">{title}</h2>
      <p className="text-slate-500 text-xs sm:text-sm mt-0.5">{desc}</p>
    </div>
  </motion.button>
);

export default Login;
