import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { translations } from '@/lib/translations';
import { recordAccess } from '@/lib/recordAccess';

const AuthContext = createContext(undefined);

export const AuthProvider = ({ children }) => {
  const { toast } = useToast();
  const [user, setUser] = useState(null); // Auth User
  const [session, setSession] = useState(null);
  const [restaurant, setRestaurant] = useState(null); // Active Restaurant Context
  const [loading, setLoading] = useState(true);
  const [accountEditMode, setAccountEditModeState] = useState(() => {
    try { return sessionStorage.getItem('alas_account_edit_mode') === '1'; } catch { return false; }
  });

  const setAccountEditMode = useCallback((next) => {
    const enabled = Boolean(next);
    setAccountEditModeState(enabled);
    try {
      if (enabled) sessionStorage.setItem('alas_account_edit_mode', '1');
      else sessionStorage.removeItem('alas_account_edit_mode');
    } catch { /* ignore */ }
  }, []);

  // Helper to get current language and translation
  const getTranslation = (key) => {
    const lang = localStorage.getItem('app_lang_global') || 'es';
    const dict = translations[lang] || translations['es'];
    return dict[key] || key;
  };

  // Helper to load restaurant details based on user profile
  const loadRestaurantContext = async (userId, userObj) => {
    try {
      // Sesion de staff (PIN): el restaurante viene en los claims, no en un perfil
      if (userObj?.app_metadata?.staff) {
        const { data: staffRest } = await supabase
          .from('restaurants')
          .select('*')
          .eq('id', userObj.app_metadata.restaurant_id)
          .maybeSingle();
        setRestaurant(staffRest || null);
        return;
      }

      // PASO 1: Lectura rápida — ¿perfil completo con restaurante?
      const { data: profile } = await supabase
        .from('profiles')
        .select('*, restaurants(*)')
        .eq('id', userId)
        .maybeSingle();
      
      if (profile && profile.restaurant_id && profile.restaurants) {
        let restData = profile.restaurants;
        const metaCountry = userObj?.user_metadata?.country;
        if (!restData.country && metaCountry && ['AR', 'BR'].includes(metaCountry)) {
          const { data: withCountry, error: countryErr } = await supabase
            .from('restaurants')
            .update({
              country: metaCountry,
              currency: metaCountry === 'BR' ? 'BRL' : 'ARS',
              idioma: metaCountry === 'BR' ? 'pt' : 'es',
              country_configured: true,
            })
            .eq('id', restData.id)
            .select('*')
            .maybeSingle();
          if (!countryErr && withCountry) restData = withCountry;
        }
        const pendingSync = userObj?.user_metadata?.pending_email_sync;
        if (
          pendingSync &&
          userObj?.email &&
          userObj.email.toLowerCase() === String(pendingSync).toLowerCase()
        ) {
          if (String(restData.email || '').toLowerCase() !== userObj.email.toLowerCase()) {
            const { data: synced, error: syncErr } = await supabase
              .from('restaurants')
              .update({ email: userObj.email })
              .eq('id', restData.id)
              .select('*')
              .maybeSingle();
            if (!syncErr && synced) restData = synced;
          }
          supabase.auth.updateUser({ data: { pending_email_sync: null } }).catch(() => {});
        }
        setRestaurant(restData);
        return;
      }

      // PASO 2: Llamar RPC que hace todo server-side (SECURITY DEFINER)
      // Maneja: restaurante huérfano, perfil faltante, creación nueva, trial
      const meta = userObj?.user_metadata;
      const { data: rpcRestaurant, error: rpcError } = await supabase.rpc('auto_setup_restaurant', {
        p_user_id: userId,
        p_business_name: meta?.restaurant_name || meta?.business_name || '',
        p_business_email: meta?.restaurant_email || meta?.business_email || userObj?.email || ''
      });

      if (rpcError) {
        console.error("Error in auto_setup_restaurant RPC:", rpcError);
        setRestaurant(null);
        return;
      }

      if (rpcRestaurant) {
        let finalRest = rpcRestaurant;
        if (!finalRest.country && meta?.country && ['AR', 'BR'].includes(meta.country)) {
          const { data: withCountry, error: countryErr } = await supabase
            .from('restaurants')
            .update({
              country: meta.country,
              currency: meta.country === 'BR' ? 'BRL' : 'ARS',
              idioma: meta.country === 'BR' ? 'pt' : 'es',
              country_configured: true,
            })
            .eq('id', finalRest.id)
            .select('*')
            .maybeSingle();
          if (!countryErr && withCountry) finalRest = withCountry;
        }
        setRestaurant(finalRest);
      } else {
        setRestaurant(null);
      }
    } catch (error) {
      console.error("Error loading restaurant context", error);
      setRestaurant(null);
    }
  };

  const handleSession = useCallback(async (currentSession) => {
    setSession(currentSession);
    const currentUser = currentSession?.user ?? null;
    setUser(currentUser);
    
    // Only try to load restaurant context if we are NOT in a password recovery flow
    // (Recovery flow needs to allow password update without full restaurant context initially)
    const isRecovery = window.location.hash.includes('type=recovery');
    
    try {
      if (currentUser && !isRecovery) {
        await loadRestaurantContext(currentUser.id, currentUser);
        if (!currentUser.app_metadata?.staff) recordAccess(currentUser.id); // Etapa 4: no bloquea ni espera
      } else {
        setRestaurant(null);
      }
    } finally {
      setLoading(false); // pase lo que pase, nunca dejar la pantalla en "Cargando..."
    }
  }, []);

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession()
      .then(({ data: { session } }) => handleSession(session))
      .catch((e) => { console.error('getSession falló', e); if (alive) setLoading(false); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      // Importante: NO hacer consultas a Supabase dentro de este callback (ni esperarlas). Al abrir la app con el
      // token vencido, Supabase lo renueva y mantiene un bloqueo interno; si el callback consulta la base antes de
      // que termine, se traba para siempre y queda el "Cargando...". Se difiere al siguiente ciclo.
      setTimeout(() => { if (alive) handleSession(session); }, 0);
    });
    return () => { alive = false; subscription.unsubscribe(); };
  }, [handleSession]);

  const registerRestaurant = useCallback(async (email, password, restaurantName) => {
    try {
        // Sign Up with metadata — do NOT insert into DB yet (no session until email confirmed)
        const { data: authData, error: authError } = await supabase.auth.signUp({ 
          email, 
          password,
          options: {
            emailRedirectTo: `${window.location.origin}${import.meta.env.BASE_URL}`,
            data: {
              restaurant_name: restaurantName,
              restaurant_email: email,
            },
          },
        });
        if (authError) throw authError;
        
        // Check if user already existed (identities empty usually means existing user in Supabase)
        if (authData.user && authData.user.identities && authData.user.identities.length === 0) {
            throw new Error(getTranslation('email_already_registered'));
        }

        if (!authData.user) throw new Error(getTranslation('user_creation_failed'));

        // Email confirmation required — restaurant will be auto-created on first login
        return { success: true, emailSent: true };
    } catch (error) {
        let msg = error.message;
        if (error.code === 'weak_password') msg = getTranslation('weak_password');
        if (error.code === '23505') msg = getTranslation('user_has_restaurant');
        
        toast({ variant: "destructive", title: getTranslation('registration_error'), description: msg });
        return { error };
    }
  }, [toast]);

  const setClientRestaurant = useCallback(async (restaurantId) => {
      // For QR Code visitors who aren't logged in - validate restaurant exists
      // Solo datos publicos (vista public_restaurants); el detalle completo llega tras el login
      const { data, error } = await supabase
        .from('public_restaurants')
        .select('*')
        .eq('id', restaurantId)
        .maybeSingle();

      if (error || !data) {
        console.warn('[Auth] Restaurant not found or inactive:', restaurantId);
        setRestaurant(null);
        return;
      }
      setRestaurant(data);
  }, []);

  const refreshRestaurant = useCallback(async () => {
      if (!restaurant?.id) return;
      const { data } = await supabase.from('restaurants').select('*').eq('id', restaurant.id).single();
      if (data) setRestaurant(data);
  }, [restaurant?.id]);

  const signIn = useCallback(async ({ email, password }) => {
      try {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        
        if (error) {
            console.error("Supabase Auth Error:", error.message);
            let msg = getTranslation('invalid_credentials');
            if (error.message.includes("Email not confirmed")) msg = getTranslation('verify_email');
            if (error.message.includes("Invalid login credentials")) msg = getTranslation('invalid_email_password');
            
            toast({ variant: "destructive", title: getTranslation('login_error'), description: msg });
            return { error };
        }

        // Check if session was actually created (if email confirmation is required, session might be null)
        if (!data.session) {
             toast({ title: getTranslation('verify_email_title'), description: getTranslation('confirmation_email_sent') });
             return { error: { message: "Email not confirmed" } };
        }

        return { success: true };
      } catch (err) {
          console.error("Unexpected Auth Error:", err);
          toast({ variant: "destructive", title: getTranslation('error'), description: getTranslation('unexpected_error') });
          return { error: err };
      }
  }, [toast]);

  // Login y registro sin contraseña: Supabase envía un código de 6 dígitos al correo.
  // createUser=false (login): un correo inexistente NO crea cuenta.
  // createUser=true (registro): crea el usuario y guarda el nombre del local en los metadatos;
  // el local se crea solo en el primer login (auto_setup_restaurant).
  const sendOtp = useCallback(async ({ email, restaurantName, country, createUser }) => {
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: !!createUser,
          emailRedirectTo: `${window.location.origin}${import.meta.env.BASE_URL}`,
          ...(createUser ? { data: { restaurant_name: restaurantName, restaurant_email: email, ...(country ? { country } : {}) } } : {}),
        },
      });
      if (error) {
        const noAccount = error.code === 'otp_disabled' || /signups not allowed/i.test(error.message || '');
        if (!noAccount) {
          toast({ variant: 'destructive', title: getTranslation('error'), description: getTranslation('otp_send_error') });
        }
        return { error, noAccount };
      }
      return { success: true };
    } catch (err) {
      toast({ variant: 'destructive', title: getTranslation('error'), description: getTranslation('unexpected_error') });
      return { error: err };
    }
  }, [toast]);

  const verifyOtp = useCallback(async ({ email, token }) => {
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
      if (error || !data?.session) {
        toast({ variant: 'destructive', title: getTranslation('login_error'), description: getTranslation('otp_invalid') });
        return { error: error || new Error('no_session') };
      }
      return { success: true };
    } catch (err) {
      toast({ variant: 'destructive', title: getTranslation('error'), description: getTranslation('unexpected_error') });
      return { error: err };
    }
  }, [toast]);

  const requestEmailChange = useCallback(async (newEmail) => {
    const clean = String(newEmail || '').trim().toLowerCase();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      return { error: new Error(getTranslation('change_email_invalid_error')) };
    }
    if (user?.email && user.email.toLowerCase() === clean) {
      return { error: new Error(getTranslation('change_email_same_error')) };
    }
    try {
      const { error } = await supabase.auth.updateUser(
        {
          email: clean,
          data: { ...(user?.user_metadata || {}), pending_email_sync: clean },
        },
        { emailRedirectTo: `${window.location.origin}${import.meta.env.BASE_URL}` }
      );
      if (error) return { error };
      return { success: true };
    } catch (err) {
      return { error: err };
    }
  }, [user]);

  const confirmEmailChangeOtp = useCallback(async (newEmail, token) => {
    const clean = String(newEmail || '').trim().toLowerCase();
    const code = String(token || '').trim();
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: clean,
        token: code,
        type: 'email_change',
      });
      if (error) return { error };
      const confirmedEmail = data?.user?.email || clean;
      if (restaurant?.id && !user?.app_metadata?.staff) {
        const { data: updatedRest, error: restErr } = await supabase
          .from('restaurants')
          .update({ email: confirmedEmail })
          .eq('id', restaurant.id)
          .select('*')
          .maybeSingle();
        if (!restErr && updatedRest) setRestaurant(updatedRest);
        supabase.auth.updateUser({ data: { pending_email_sync: null } }).catch(() => {});
      }
      return { success: true, email: confirmedEmail };
    } catch (err) {
      return { error: err };
    }
  }, [restaurant?.id, user?.app_metadata?.staff]);

  const syncRestaurantEmail = useCallback(async () => {
    if (!restaurant?.id || !user?.email || user?.app_metadata?.staff) return { error: new Error('unauthorized') };
    try {
      const { data: updatedRest, error } = await supabase
        .from('restaurants')
        .update({ email: user.email })
        .eq('id', restaurant.id)
        .select('*')
        .maybeSingle();
      if (error) return { error };
      if (updatedRest) setRestaurant(updatedRest);
      return { success: true, email: user.email };
    } catch (err) {
      return { error: err };
    }
  }, [restaurant?.id, user?.email, user?.app_metadata?.staff]);

  const updateRestaurantProfile = useCallback(async ({ name, country }) => {
    if (!restaurant?.id || user?.app_metadata?.staff) {
      return { error: new Error('unauthorized') };
    }
    const cleanName = String(name || '').trim();
    const cleanCountry = String(country || '').trim().toUpperCase();
    if (!cleanName) return { error: new Error(getTranslation('name_required')) };
    if (!['AR', 'BR'].includes(cleanCountry)) return { error: new Error(getTranslation('country_required')) };
    try {
      const { data: updatedRest, error } = await supabase
        .from('restaurants')
        .update({
          name: cleanName,
          country: cleanCountry,
          currency: cleanCountry === 'BR' ? 'BRL' : 'ARS',
          idioma: cleanCountry === 'BR' ? 'pt' : 'es',
          country_configured: true,
        })
        .eq('id', restaurant.id)
        .select('*')
        .maybeSingle();
      if (error) return { error };
      if (updatedRest) setRestaurant(updatedRest);
      return { success: true, restaurant: updatedRest };
    } catch (err) {
      return { error: err };
    }
  }, [restaurant?.id, user?.app_metadata?.staff]);

  const signOut = useCallback(async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        // If session is not found (403), it means we are already logged out on server
        if (error.status === 403 || error.code === 'session_not_found') {
           console.warn("Session already invalid on server, clearing local state.");
        } else {
           throw error;
        }
      }
    } catch (error) {
      console.error("Error signing out:", error);
    } finally {
      // Always clear local state
      setAccountEditMode(false);
      setRestaurant(null);
      setUser(null);
      setSession(null);
    }
  }, [setAccountEditMode]);

  const value = useMemo(() => ({
    user,
    session,
    restaurant,
    loading,
    accountEditMode,
    setAccountEditMode,
    registerRestaurant,
    setClientRestaurant,
    refreshRestaurant,
    signIn,
    sendOtp,
    verifyOtp,
    requestEmailChange,
    confirmEmailChangeOtp,
    syncRestaurantEmail,
    updateRestaurantProfile,
    signOut
  }), [user, session, restaurant, loading, accountEditMode, setAccountEditMode, registerRestaurant, setClientRestaurant, refreshRestaurant, signIn, sendOtp, verifyOtp, requestEmailChange, confirmEmailChangeOtp, syncRestaurantEmail, updateRestaurantProfile, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};