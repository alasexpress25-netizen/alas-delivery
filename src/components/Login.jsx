import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { User, ArrowRight, LogOut, Mail, Wallet, Truck, Flame, Bike, Store, UtensilsCrossed } from 'lucide-react';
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

const Login = ({ onRoleSelect, initialRole = null, staffOnly = false, onOwnerAccess }) => {
  const { restaurant, sendOtp, verifyOtp, signOut, user } = useAuth();
  const { toast } = useToast();
  const { t, setLang, lang } = useSettings();
  
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [restName, setRestName] = useState('');
  const [country, setCountry] = useState('');
  const [loading, setLoading] = useState(false);
  const [otpStep, setOtpStep] = useState(false);
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  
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
      if (res.error === 'locked') setOwnerMsg(`Demasiados intentos. Probá de nuevo en ${res.minutes || 15} minutos.`);
      else if (res.error === 'invalid') setOwnerMsg('Contraseña incorrecta.');
      else setOwnerMsg('No se pudo entrar. Probá de nuevo.');
    } finally {
      setOwnerBusy(false); setOwnerPass('');
    }
  };


  // Con Delivery apagado no se entra como repartidor ni conductor (tampoco por enlace directo)
  useEffect(() => {
    if (restaurant?.delivery_enabled === false && ['delivery', 'driver'].includes(roleMode)) setRoleMode(null);
  }, [restaurant?.delivery_enabled, roleMode]);

  useEffect(() => {
    if (restaurant) {
       setMode('role_select');
    } else if (!user) {
       setMode('login');
    }
  }, [restaurant, user]);

  // Cuenta regresiva para reenviar el código (Supabase limita el reenvío por correo)
  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const requestCode = async () => {
    const { error, noAccount } = await sendOtp({
      email: email.trim().toLowerCase(),
      restaurantName: restName.trim(),
      country: mode === 'register' ? country : '',
      createUser: mode === 'register',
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
      if (await requestCode()) { setCode(''); setOtpStep(true); }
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
      const { error } = await verifyOtp({ email: email.trim().toLowerCase(), token: code });
      if (error) setCode('');
      // Si sale bien, onAuthStateChange abre la sesión y el local se crea solo
    } finally {
      setLoading(false);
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
    if (reason === 'locked') return 'Demasiados intentos. Espera 15 minutos e intenta de nuevo.';
    if (reason === 'not_set') return 'El administrador todavía no configuró el PIN de este perfil.';
    return t('pin_incorrect');
  };

  const handleRoleAuth = async (e) => {
    if (e) e.preventDefault();
    if (!restaurant || !roleMode || loading) return;
    const enteredPin = String(pin || '').trim();
    if (!enteredPin) return;
    if (roleMode === 'waiter' && !waiterId) {
      toast({ variant: 'destructive', title: t('error'), description: 'Elegí tu nombre.' });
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
            toast({ variant: 'destructive', title: t('error'), description: 'Define un PIN de 4 a 8 dígitos.' });
          } else {
            const { error: setErr } = await supabase.rpc('set_staff_pin', { p_role: 'owner', p_pin: enteredPin });
            if (setErr) throw setErr;
            toast({ title: 'PIN de administrador creado' });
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
          case 'waiter': return 'Mozo';
          default: return role;
      }
  };

  // 1. Pantalla de código (6 dígitos) — login y registro
  if (otpStep) {
      return (
          <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-8">
                  <div className="text-center space-y-5">
                      <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-violet-100 mx-auto">
                          <Mail className="w-8 h-8 text-violet-600" />
                      </div>
                      <div>
                          <h3 className="text-xl font-semibold text-slate-900">{t('otp_title')}</h3>
                          <p className="text-sm text-slate-500 mt-2">
                              {t('otp_sent_to')}{' '}
                              <span className="font-medium text-violet-600">{email}</span>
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
                              className="w-full p-3 border rounded-lg text-center text-3xl tracking-[0.5em] text-slate-900 focus:ring-2 focus:ring-violet-500 outline-none"
                              placeholder="······"
                              required
                          />
                          <Button type="submit" disabled={loading || code.length !== 6} className="w-full bg-violet-600 text-white h-12 text-lg hover:bg-violet-700">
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
                              onClick={() => { setOtpStep(false); setCode(''); setCooldown(0); }}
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

  // 3. Login/Register Screen with 2 Tabs
  if (mode === 'login' || mode === 'register') {
      return (
          <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
              {/* Logo and Title */}
              <div className="mb-6 text-center">
                  <div className="w-20 h-20 bg-gradient-to-br from-violet-500 to-purple-600 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                      <Store className="w-10 h-10 text-white" />
                  </div>
                  <h1 className="text-3xl font-bold text-white">Alas Delivery</h1>
                  <p className="text-slate-400 text-sm mt-1">{t('app_tagline')}</p>
              </div>

              {/* Card with Tabs */}
              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden">
                  {/* Language Switcher */}
                  <div className="flex justify-end items-center gap-1 p-3 pb-0">
                      <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
                          {['es','en','pt'].map(l => (
                              <button 
                                key={l} 
                                onClick={() => setLang(l)} 
                                className={`text-xs font-bold uppercase px-3 py-1.5 rounded-md transition-all ${
                                  lang === l 
                                    ? 'bg-violet-600 text-white shadow-sm' 
                                    : 'text-slate-500 hover:bg-slate-200'
                                }`}
                              >
                                {l}
                              </button>
                          ))}
                      </div>
                  </div>

                  {/* Tabs */}
                  <div className="flex border-b border-slate-200 px-4 pt-2">
                      <button
                          onClick={() => setMode('login')}
                          className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-all ${
                              mode === 'login' 
                                  ? 'border-violet-600 text-violet-600' 
                                  : 'border-transparent text-slate-500 hover:text-slate-700'
                          }`}
                      >
                          <User className="w-4 h-4" />
                          {t('login_title')}
                      </button>
                      <button
                          onClick={() => setMode('register')}
                          className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-all ${
                              mode === 'register' 
                                  ? 'border-violet-600 text-violet-600' 
                                  : 'border-transparent text-slate-500 hover:text-slate-700'
                          }`}
                      >
                          <Store className="w-4 h-4" />
                          {t('register_tab')}
                      </button>
                  </div>

                  {/* Form Content */}
                  <div className="p-6">
                      <form onSubmit={handleAuth} className="space-y-4">
                          {mode === 'register' && (
                              <div>
                                  <label className="text-xs font-bold text-slate-500 uppercase">{t('business_name')}</label>
                                  <input 
                                    value={restName} onChange={(e) => setRestName(e.target.value)} 
                                    className="w-full px-4 py-2 border rounded-lg text-slate-900 focus:ring-2 focus:ring-violet-500 outline-none" 
                                    placeholder="La Pizzería de Juan" required 
                                  />
                              </div>
                          )}
                          {mode === 'register' && (
                              <div>
                                  <label className="text-xs font-bold text-slate-500 uppercase">{t('country_label')}</label>
                                  <select
                                    value={country} onChange={(e) => setCountry(e.target.value)} required
                                    className="w-full px-4 py-2 border rounded-lg bg-white text-slate-900 focus:ring-2 focus:ring-violet-500 outline-none"
                                  >
                                    <option value="">{t('select_country')}</option>
                                    <option value="AR">🇦🇷 {t('country_argentina')}</option>
                                    <option value="BR">🇧🇷 {t('country_brazil')}</option>
                                  </select>
                                  {country === 'BR' && <p className="text-[11px] text-slate-500 mt-1">{t('country_pix_hint')}</p>}
                              </div>
                          )}
                          <div>
                              <label className="text-xs font-bold text-slate-500 uppercase">{t('email')}</label>
                              <input 
                                type="email" value={email} onChange={(e) => setEmail(e.target.value)} 
                                className="w-full px-4 py-2 border rounded-lg text-slate-900 focus:ring-2 focus:ring-violet-500 outline-none" 
                                placeholder={t('email_placeholder')} required 
                              />
                          </div>

                          <Button type="submit" disabled={loading} className="w-full bg-violet-600 text-white h-12 text-lg hover:bg-violet-700 transition-colors">
                              {loading ? <span className="animate-spin">⏳</span> : t('otp_send_btn')}
                          </Button>
                          <p className="text-[11px] text-slate-400 text-center">{t('otp_hint')}</p>
                          {mode === 'register' && (
                            <p className="text-[11px] text-slate-500 text-center">
                              {t('privacy_accept')}{' '}<Link to="/privacidad" className="underline text-violet-600">{t('privacy_link')}</Link>
                            </p>
                          )}
                      </form>
                  </div>
              </motion.div>

              {/* Footer */}
              <p className="text-slate-500 text-sm mt-6">Alas Delivery © {new Date().getFullYear()} — {t('all_rights_reserved')}</p>
              <Link to="/privacidad" className="mt-2 text-xs text-slate-400 underline hover:text-slate-200">{t('privacy_link')}</Link>
              {onOwnerAccess && (
                <button type="button" onClick={() => { setOwnerOpen(true); setOwnerMsg(''); }} className="mt-3 text-[11px] text-slate-700 hover:text-slate-500">admin</button>
              )}

              {ownerOpen && (
                <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => setOwnerOpen(false)}>
                  <form onSubmit={handleOwnerLogin} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm bg-white rounded-2xl p-6 space-y-4 shadow-2xl">
                    <h3 className="text-lg font-semibold text-slate-900">Acceso del propietario</h3>
                    <input
                      type={OWNER_MASK_OK ? 'text' : 'password'}
                      name="owner-access-code" autoFocus autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                      data-lpignore="true" data-1p-ignore="true" data-form-type="other"
                      style={OWNER_MASK_OK ? { WebkitTextSecurity: 'disc' } : undefined}
                      value={ownerPass} onChange={(e) => setOwnerPass(e.target.value)}
                      placeholder="Contraseña" className="w-full px-4 py-2 border rounded-lg text-slate-900 focus:ring-2 focus:ring-violet-500 outline-none" />
                    {ownerMsg && <p className="text-sm text-red-600">{ownerMsg}</p>}
                    <div className="flex gap-2">
                      <Button type="button" variant="outline" className="flex-1 text-slate-700" onClick={() => setOwnerOpen(false)}>Cancelar</Button>
                      <Button type="submit" disabled={ownerBusy || !ownerPass} className="flex-1 bg-violet-600 text-white hover:bg-violet-700">
                        {ownerBusy ? <span className="animate-spin">⏳</span> : 'Entrar'}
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
        <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
            <div className="flex items-center justify-center gap-3 mb-2">
                <RestaurantLogo
                    logoUrl={restaurant?.logo_url}
                    name={restaurant?.name}
                    className="w-14 h-14"
                    textClass="text-2xl"
                    ringClass="border-2 border-white/20"
                />
                <h1 className="text-3xl font-bold text-white">{restaurant?.name}</h1>
            </div>
            <p className="text-slate-400 mb-8">{t('select_profile')}</p>
            
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4 md:gap-6 max-w-5xl w-full">
            <RoleCard 
                icon={<User className="w-8 h-8 text-orange-600" />} 
                title={t('admin')} 
                desc="Administración" 
                color="bg-orange-100" 
                onClick={() => setRoleMode('owner')} 
            />
            <RoleCard 
                icon={<Wallet className="w-8 h-8 text-cyan-600" />} 
                title={t('cashier')} 
                desc="Caja / Mostrador" 
                color="bg-cyan-100" 
                onClick={() => setRoleMode('cashier')} 
            />
            <RoleCard 
                icon={<Flame className="w-8 h-8 text-red-600" />} 
                title={t('kitchen')} 
                desc="Cocina" 
                color="bg-red-100" 
                onClick={() => setRoleMode('kitchen')} 
            />
            {restaurant?.delivery_enabled !== false && (
            <RoleCard 
                icon={<Truck className="w-8 h-8 text-green-600" />} 
                title={t('delivery_role')} 
                desc="Repartidores" 
                color="bg-green-100" 
                onClick={() => setRoleMode('delivery')} 
            />
            )}
            {restaurant?.salon_enabled !== false && (
            <RoleCard 
                icon={<UtensilsCrossed className="w-8 h-8 text-amber-600" />} 
                title="Mozo" 
                desc="Salón" 
                color="bg-amber-100" 
                onClick={() => setRoleMode('waiter')} 
            />
            )}
            {restaurant?.delivery_enabled !== false && (
            <RoleCard 
                icon={<Bike className="w-8 h-8 text-emerald-600" />} 
                title={t('driver_role')} 
                desc="Conductor" 
                color="bg-emerald-100" 
                onClick={() => setRoleMode('driver')} 
            />
            )}
            </div>

            <Button variant="outline" onClick={signOut} className="mt-12 text-slate-400 border-slate-600 hover:bg-slate-800 hover:text-white">
                <LogOut className="w-4 h-4 mr-2" /> {t('logout')}
            </Button>
        </div>
      );
  }

  // 5. Role Auth (PIN)
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
    <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="w-full max-w-md p-8 bg-white rounded-2xl shadow-2xl relative">
        <Button variant="ghost" className="absolute top-2 left-2" onClick={() => setRoleMode(null)}>{t('back')}</Button>
        <h2 className="text-2xl font-bold text-center mb-6 text-slate-900 capitalize">
             {getRoleTitle(roleMode)}
        </h2>

        <form onSubmit={handleRoleAuth} className="space-y-4">
             {roleMode === 'waiter' && (
               <select
                 value={waiterId}
                 onChange={(e) => setWaiterId(e.target.value)}
                 className="w-full p-3 border rounded-lg text-slate-900 bg-white"
               >
                 <option value="">{waiters.length ? '-- Elegí tu nombre --' : 'No hay mozos disponibles'}</option>
                 {waiters.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
               </select>
             )}
             <input 
                type="password"
                inputMode="numeric"
                autoComplete="off"
                placeholder={t('pin_security')}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ''))}
                className="w-full p-3 border rounded-lg text-center text-xl tracking-widest text-slate-900 focus:ring-2 focus:ring-violet-500 outline-none"
                autoFocus
                maxLength={8}
             />

             <Button 
                type="button" 
                onClick={handleRoleAuth} 
                disabled={loading}
                className="w-full bg-violet-600 text-white h-12 hover:bg-violet-700 transition-colors"
             >
                 {t('login_btn')} <ArrowRight className="w-4 h-4 ml-2" />
             </Button>
        </form>

    </motion.div>
    </div>
  );
};

const RoleCard = ({ icon, title, desc, color, onClick }) => (
  <motion.div 
    whileHover={{ scale: 1.05 }} 
    onClick={onClick} 
    className="cursor-pointer bg-white p-6 rounded-2xl shadow-xl flex flex-col items-center gap-3 border border-transparent hover:border-slate-200 transition-all"
  >
    <div className={`w-16 h-16 ${color} rounded-full flex items-center justify-center`}>
      {icon}
    </div>
    <div className="text-center">
      <h2 className="text-lg font-bold text-slate-900">{title}</h2>
      <p className="text-slate-500 text-sm">{desc}</p>
    </div>
  </motion.div>
);

export default Login;
