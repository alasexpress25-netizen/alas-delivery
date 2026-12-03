import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { User, LogIn, Eye, EyeOff, Store, ArrowRight, LogOut, KeyRound, Mail, CheckCircle, Wallet, Truck, Flame, Bike } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useSettings } from '@/contexts/SettingsContext';

const Login = ({ onRoleSelect, initialRole = null, staffOnly = false }) => {
  const { restaurant, signIn, registerRestaurant, resetPassword, signOut, user } = useAuth();
  const { toast } = useToast();
  const { t, setLang, lang } = useSettings();
  
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [restName, setRestName] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState('');
  
  const [roleMode, setRoleMode] = useState(initialRole);
  const [pin, setPin] = useState('');
  

  useEffect(() => {
    if (restaurant) {
       setMode('role_select');
    } else if (!user) {
       setMode('login');
    }
  }, [restaurant, user]);

  const handleAuth = async (e) => {
    e.preventDefault();
    
    if (mode === 'register' && password.length < 6) {
        toast({ variant: "destructive", title: t('error'), description: t('weak_password') });
        return;
    }

    setLoading(true);
    try {
        if (mode === 'login') {
            const { error } = await signIn({ email, password });
            if (error) {
                setPassword('');
                throw error;
            }
        } else if (mode === 'register') {
            const { error, emailSent: wasEmailSent } = await registerRestaurant(email, password, restName);
            if (error) throw error;
            if (wasEmailSent) {
                setRegisteredEmail(email);
                setEmailSent(true);
            }
        } else if (mode === 'forgot_password') {
            const { error, success } = await resetPassword(email);
            if (success) {
                setMode('login');
            }
        }
    } catch (error) {
        console.warn("Auth attempt failed:", error.message);
    } finally {
        setLoading(false);
    }
  };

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
          body: { restaurant_id: restaurant.id, role: roleMode, pin: enteredPin },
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
          default: return role;
      }
  };

  // 1. Email Confirmation Screen (after registration)
  if (emailSent) {
      return (
          <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-8">
                  <div className="text-center space-y-5">
                      {/* Icon */}
                      <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-green-100 mx-auto">
                          <Mail className="w-8 h-8 text-green-600" />
                      </div>
                      
                      {/* Title and email */}
                      <div>
                          <h3 className="text-xl font-semibold text-slate-900">{t('check_email_title')}</h3>
                          <p className="text-sm text-slate-500 mt-2">
                              {t('confirmation_sent_to')}{' '}
                              <span className="font-medium text-violet-600">{registeredEmail}</span>
                          </p>
                      </div>

                      {/* Steps */}
                      <div className="bg-violet-50 rounded-xl p-4 text-left space-y-2">
                          <div className="flex items-start gap-2">
                              <CheckCircle className="w-4 h-4 text-violet-600 mt-0.5 flex-shrink-0" />
                              <p className="text-sm text-slate-700">{t('confirm_step_1')}</p>
                          </div>
                          <div className="flex items-start gap-2">
                              <CheckCircle className="w-4 h-4 text-violet-600 mt-0.5 flex-shrink-0" />
                              <p className="text-sm text-slate-700">{t('confirm_step_2')}</p>
                          </div>
                          <div className="flex items-start gap-2">
                              <CheckCircle className="w-4 h-4 text-violet-600 mt-0.5 flex-shrink-0" />
                              <p className="text-sm text-slate-700">{t('confirm_step_3')}</p>
                          </div>
                      </div>

                      {/* Go to login button */}
                      <Button 
                          onClick={() => { setEmailSent(false); setMode('login'); }} 
                          className="w-full bg-violet-600 text-white h-12 hover:bg-violet-700 rounded-lg"
                      >
                          {t('already_confirmed_login')} →
                      </Button>

                      {/* Spam warning */}
                      <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-left">
                          <p className="text-sm text-amber-800 font-medium mb-1">⚠️ {t('cant_find_email')}</p>
                          <p className="text-xs text-amber-700">{t('check_spam_folder')}</p>
                      </div>
                  </div>
              </motion.div>
          </div>
      );
  }

  // 2. Forgot Password Screen
  if (mode === 'forgot_password') {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
            <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-8">
                <div className="text-center mb-6">
                    <div className="w-16 h-16 bg-orange-50 text-orange-600 rounded-full flex items-center justify-center mx-auto mb-4 border border-orange-100">
                        <KeyRound className="w-8 h-8" />
                    </div>
                    <h2 className="text-2xl font-bold text-slate-900">{t('recover_password')}</h2>
                </div>

                <form onSubmit={handleAuth} className="space-y-4">
                    <div>
                        <label className="text-xs font-bold text-slate-500 uppercase">{t('email')}</label>
                        <div className="relative">
                            <Mail className="absolute left-3 top-2.5 w-5 h-5 text-slate-400" />
                            <input 
                              type="email" value={email} onChange={(e) => setEmail(e.target.value)} 
                              className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-2 focus:ring-violet-500 outline-none text-slate-900" 
                              placeholder={t('email_placeholder')} required 
                            />
                        </div>
                    </div>

                    <Button type="submit" disabled={loading} className="w-full bg-violet-600 hover:bg-violet-700 text-white h-12 text-lg">
                        {loading ? <span className="animate-spin">⏳</span> : t('send_instructions')}
                    </Button>
                </form>

                <div className="mt-6 text-center">
                    <button 
                      onClick={() => setMode('login')}
                      className="text-sm text-slate-500 font-medium hover:text-slate-900 transition-colors flex items-center justify-center gap-1 mx-auto"
                    >
                        <ArrowRight className="w-4 h-4 rotate-180" /> {t('back_login')}
                    </button>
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
                          <div>
                              <label className="text-xs font-bold text-slate-500 uppercase">{t('email')}</label>
                              <input 
                                type="email" value={email} onChange={(e) => setEmail(e.target.value)} 
                                className="w-full px-4 py-2 border rounded-lg text-slate-900 focus:ring-2 focus:ring-violet-500 outline-none" 
                                placeholder={t('email_placeholder')} required 
                              />
                          </div>
                          <div>
                              <label className="text-xs font-bold text-slate-500 uppercase">{t('password')}</label>
                              <div className="relative">
                                  <input 
                                    type={showPassword ? 'text' : 'password'} 
                                    value={password} onChange={(e) => setPassword(e.target.value)} 
                                    className="w-full px-4 py-2 pr-12 border rounded-lg text-slate-900 focus:ring-2 focus:ring-violet-500 outline-none" 
                                    placeholder={t('password_placeholder')} required 
                                    minLength={6}
                                  />
                                  <button 
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                                    title={showPassword ? t('hide_password') : t('show_password')}
                                  >
                                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                                  </button>
                              </div>
                              {mode === 'register' ? (
                                  <p className="text-[10px] text-slate-400 mt-1">{t('weak_password')}</p>
                              ) : (
                                  <div className="text-right mt-1">
                                      <button 
                                          type="button"
                                          onClick={() => setMode('forgot_password')} 
                                          className="text-xs text-violet-500 hover:text-violet-700 hover:underline"
                                      >
                                          {t('forgot_password')}
                                      </button>
                                  </div>
                              )}
                          </div>

                          <Button type="submit" disabled={loading} className="w-full bg-violet-600 text-white h-12 text-lg hover:bg-violet-700 transition-colors">
                              {loading ? <span className="animate-spin">⏳</span> : (mode === 'login' ? t('login_btn') : t('register_btn'))}
                          </Button>
                      </form>
                  </div>
              </motion.div>

              {/* Footer */}
              <p className="text-slate-500 text-sm mt-6">Alas Delivery © {new Date().getFullYear()} — {t('all_rights_reserved')}</p>
          </div>
      );
  }

  // 4. Role Selection — Only 4 roles
  if (mode === 'role_select' && !roleMode) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
            <h1 className="text-3xl font-bold text-white mb-2">{restaurant?.name}</h1>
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
            <RoleCard 
                icon={<Truck className="w-8 h-8 text-green-600" />} 
                title={t('delivery_role')} 
                desc="Repartidores" 
                color="bg-green-100" 
                onClick={() => setRoleMode('delivery')} 
            />
            <RoleCard 
                icon={<Bike className="w-8 h-8 text-emerald-600" />} 
                title={t('driver_role')} 
                desc="Conductor" 
                color="bg-emerald-100" 
                onClick={() => setRoleMode('driver')} 
            />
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
