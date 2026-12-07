import React, { useState, useEffect, Suspense, lazy } from 'react';
import { Helmet } from 'react-helmet';
import { useSearchParams, Routes, Route, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/contexts/SupabaseAuthContext';
import { SettingsProvider } from '@/contexts/SettingsContext';
import { Toaster } from '@/components/ui/toaster';
import Login from '@/components/Login';
import { Loader2 } from 'lucide-react';
import SubscriptionBlocker from '@/components/SubscriptionBlocker';
import { supabase } from '@/lib/customSupabaseClient';
import { getOwnerToken } from '@/lib/ownerApi';

// Lazy load heavy components for better initial load performance
const PrivacyPolicy = lazy(() => import('@/components/PrivacyPolicy'));
const AdminPanel = lazy(() => import('@/components/AdminPanel'));
const AdminOwner = lazy(() => import('@/components/AdminOwner'));
const KitchenPanel = lazy(() => import('@/components/KitchenPanel'));
const CashierPanel = lazy(() => import('@/components/CashierPanel'));
const DeliveryPanel = lazy(() => import('@/components/DeliveryPanel'));
const DriverPanel = lazy(() => import('@/components/DriverPanel'));
const WaiterPanel = lazy(() => import('@/components/WaiterPanel'));
const ClientView = lazy(() => import('@/components/ClientView'));

const LoadingFallback = () => {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    // Si la carga se cuelga (red lenta, token por renovar, archivo viejo tras una actualización), se ofrece
    // recargar y, si sigue colgada, se recarga sola una vez (lo mismo que hacés a mano con F5).
    const t1 = setTimeout(() => setSlow(true), 8000);
    const t2 = setTimeout(() => {
      try {
        const last = Number(sessionStorage.getItem('alas_autoreload') || 0);
        if (Date.now() - last > 60000) {
          sessionStorage.setItem('alas_autoreload', String(Date.now()));
          window.location.reload();
        }
      } catch { /* sin sessionStorage: solo queda el botón */ }
    }, 20000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);
  return (
    <div className="h-screen flex items-center justify-center bg-app-canvas text-white">
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="w-10 h-10 animate-spin text-orange-500"/>
        <p className="text-sm text-slate-400 animate-pulse">Cargando...</p>
        {slow && (
          <button onClick={() => window.location.reload()} className="mt-2 px-4 py-2 rounded-xl bg-orange-500 text-white text-sm font-semibold">
            Tarda demasiado · Recargar
          </button>
        )}
      </div>
    </div>
  );
};

const AppContent = () => {
  const { restaurant, setClientRestaurant, loading, user, signOut, accountEditMode } = useAuth();
  const [activeRole, setActiveRole] = useState(null);
  const [pendingRole, setPendingRole] = useState(null);
  const [ownerToken, setOwnerTokenState] = useState(() => getOwnerToken());
  const isStaffSession = user?.app_metadata?.staff === true;
  const staffSessionRole = isStaffSession ? user.app_metadata.role : null;
  const [searchParams] = useSearchParams();

  // Handle Deep Linking via URL Parameters
  useEffect(() => {
    const roleParam = searchParams.get('role');
    const restaurantParam = searchParams.get('r') || searchParams.get('restaurantId');
    const mesaParam = searchParams.get('mesa');
    
    if (restaurantParam) {
       const loadAndSetRole = async () => {
         if (!restaurant || restaurant.id !== restaurantParam) {
           await setClientRestaurant(restaurantParam);
         }
         // El acceso de staff ahora exige PIN: el deep link solo preselecciona el perfil
         if (['kitchen', 'cashier', 'delivery', 'driver', 'waiter'].includes(roleParam)) {
             setPendingRole(roleParam);
         }
       };
       loadAndSetRole();

       // Handle mesa/table QR deep link
       if (mesaParam) {
           sessionStorage.setItem('qr_mesa', mesaParam);
           sessionStorage.setItem('qr_restaurant_id', restaurantParam);
       }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleRoleSelect = (roleData) => {
    setActiveRole(roleData);
  };

  // Una sesion staff (PIN) abre su panel automaticamente; al terminar la sesion, vuelve al login
  useEffect(() => {
    if (staffSessionRole) {
      setActiveRole((prev) => (prev?.role === staffSessionRole ? prev : { role: staffSessionRole }));
    } else {
      setActiveRole((prev) => (prev && prev.role !== 'owner' ? null : prev));
    }
  }, [staffSessionRole]);

  const handleLogoutRole = async () => {
    if (isStaffSession) await signOut();
    setActiveRole(null);
  };

  // Panel del propietario (token firmado de corta duración; cada llamada la valida el servidor)
  if (ownerToken) {
    return (
      <div className="min-h-screen bg-app-canvas font-sans">
        <div className="container mx-auto px-2 sm:px-4 py-6">
          <Suspense fallback={<LoadingFallback />}>
            <AdminOwner onLogout={() => setOwnerTokenState(null)} />
          </Suspense>
        </div>
      </div>
    );
  }

  if (loading) return <LoadingFallback />;

  // Cliente sentado en una mesa (QR ?mesa=N&r=...): pantalla publica, sin login. El personal con sesion abre su panel.
  const clientTable = searchParams.get('mesa');
  const clientRestaurant = searchParams.get('r') || searchParams.get('restaurantId');
  if (clientTable && clientRestaurant && !isStaffSession) {
    return (
      <Suspense fallback={<LoadingFallback />}>
        <ClientView restaurantRef={clientRestaurant} table={clientTable} />
      </Suspense>
    );
  }

  const content = (
      <div className="min-h-screen bg-app-canvas text-slate-900 font-sans">
        <div className="container mx-auto px-2 sm:px-4 py-6">
          <Suspense fallback={<LoadingFallback />}>
            {(!activeRole || (accountEditMode && !isStaffSession)) ? (
              <Login key={pendingRole || 'none'} initialRole={pendingRole} onRoleSelect={handleRoleSelect} onOwnerAccess={setOwnerTokenState} />
            ) : (
              <>
                {activeRole.role === 'owner' && <AdminPanel onLogout={handleLogoutRole} restaurant={restaurant} />}
                
                {activeRole.role === 'kitchen' && (
                    restaurant ? <KitchenPanel onLogout={handleLogoutRole} restaurant={restaurant} /> : <LoadingFallback />
                )}
                
                {activeRole.role === 'cashier' && (
                    restaurant ? <CashierPanel onLogout={handleLogoutRole} restaurant={restaurant} /> : <LoadingFallback />
                )}
                
                {activeRole.role === 'delivery' && (
                    restaurant ? <DeliveryPanel onLogout={handleLogoutRole} restaurant={restaurant} /> : <LoadingFallback />
                )}
                
                {activeRole.role === 'driver' && (
                    restaurant ? <DriverPanel onLogout={handleLogoutRole} restaurant={restaurant} /> : <LoadingFallback />
                )}

                {activeRole.role === 'waiter' && (
                    restaurant ? <WaiterPanel onLogout={handleLogoutRole} restaurant={restaurant} /> : <LoadingFallback />
                )}
              </>
            )}
          </Suspense>
        </div>
      </div>
  );

  // Staff roles accessed via QR skip subscription check; owner editing account from Login bypasses blocker until finished
  const isStaffRole = activeRole && ['kitchen', 'cashier', 'delivery', 'driver', 'waiter'].includes(activeRole.role);

  return restaurant && !isStaffRole && !(accountEditMode && !isStaffSession) ? (
      <SubscriptionBlocker>
          {content}
      </SubscriptionBlocker>
  ) : (
      content
  );
};

function App() {
  return (
    <AuthProvider>
      <SettingsProvider>
        <Helmet>
          <title>Alas Delivery</title>
          <meta name="description" content="Sistema de gestión para negocios de envío y retiro" />
          <meta name="theme-color" content="#0f172a" />
        </Helmet>
        
        
        <Routes>
          <Route path="/privacidad" element={<Suspense fallback={<LoadingFallback />}><PrivacyPolicy /></Suspense>} />
          <Route path="*" element={<AppContent />} />
        </Routes>
        
        <Toaster />
      </SettingsProvider>
    </AuthProvider>
  );
}

export default App;
