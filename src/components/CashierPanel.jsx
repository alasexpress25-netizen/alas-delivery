import React, { useState, useEffect, useCallback, useRef } from 'react';
import SoldOutButton from '@/components/SoldOutButton';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import { pinInputProps } from '@/lib/pinInput';
import StaffPushBar from '@/components/StaffPushBar';
import { logoutPush } from '@/lib/onesignal';
import { Wallet, LogOut, DollarSign, Bell, Check, Settings, FileText, Armchair, Package, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import RestaurantLogo from '@/components/RestaurantLogo';
import { useSettings } from '@/contexts/SettingsContext';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import AdminQuickSale from './AdminQuickSale';
import AdminCashbox from './AdminCashbox';
import CashierTables from './CashierTables';
import InventoryManager from './InventoryManager';
import { useInvT } from '@/lib/inventoryI18n';
import { fetchEntitlements, hasModule } from '@/lib/subscription';
import { useCashierT } from '@/lib/cashierI18n';
import TabBadge from '@/components/ui/TabBadge';
import { useCashierBadges } from '@/hooks/useCashierBadges';
import { useAppBadge } from '@/lib/appBadge';

const CASHIER_TXT = {
  es: { counter: 'Mostrador', orderFallback: 'Pedido', pinLocked: 'Demasiados intentos. Espera 15 minutos.' },
  pt: { counter: 'Balcão', orderFallback: 'Pedido', pinLocked: 'Muitas tentativas. Aguarde 15 minutos.' },
  en: { counter: 'Counter', orderFallback: 'Order', pinLocked: 'Too many attempts. Wait 15 minutes.' },
};

const CashierPanel = ({ onLogout, restaurant }) => {
  const handleLogout = async () => { await logoutPush(); onLogout?.(); };
  const { t, lang } = useSettings();
  const cTxt = CASHIER_TXT[lang] || CASHIER_TXT.es;
  const { toast } = useToast();
  const ct = useCashierT();
  const iv = useInvT();
  const [entitlements, setEntitlements] = useState(null);
  const [activeTab, setActiveTab] = useState('quick_sale');
  const [notifications, setNotifications] = useState([]);
  const [showNotifications, setShowNotifications] = useState(false);
  
  // PIN Change Dialog States
  const [showPinDialog, setShowPinDialog] = useState(false);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const lastFetchRef = useRef(Date.now());

  useEffect(() => {
    if (!restaurant?.id) return;
    fetchEntitlements(supabase, restaurant.id).then(setEntitlements).catch(() => setEntitlements(null));
  }, [restaurant?.id]);
  const salonOn = hasModule(entitlements, 'salon') && restaurant?.salon_enabled === true;
  const inventoryOn = hasModule(entitlements, 'inventory') && restaurant?.inventory_enabled !== false;

  // Contadores de pendientes en las solapas (mesas que piden cobrar y movimientos de stock nuevos)
  // y el mismo total sobre el icono de la app instalada.
  const badges = useCashierBadges({ restaurantId: restaurant?.id, salonOn, inventoryOn, activeTab });
  useAppBadge(badges.total);

  const fetchNotifications = useCallback(async () => {
    if (!restaurant) return;
    const { data } = await supabase
      .from('notifications')
      .select('*')
      .eq('restaurant_id', restaurant.id)
      .eq('status', 'sent')
      .neq('type', 'stock_movement') // los movimientos de stock se avisan en la solapa Inventario
      .order('created_at', { ascending: false })
      .limit(20);
    
    if (data) setNotifications(data);
    lastFetchRef.current = Date.now();
  }, [restaurant]);

  // Si se corta internet o el equipo despierta, recarga los avisos
  useReconnectRefresh(fetchNotifications);

  // Realtime subscription
  useEffect(() => {
    if (!restaurant) return;
    
    fetchNotifications();
    
    const channel = supabase
      .channel(`cashier_notifications_${restaurant.id}`)
      .on('postgres_changes', 
        { event: '*', schema: 'public', table: 'notifications', filter: `restaurant_id=eq.${restaurant.id}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            if (payload.new.type === 'stock_movement' || payload.new.status !== 'sent') return;
            setNotifications(prev => [payload.new, ...prev]);
            playNotificationSound();
            toast({
              title: t('notif_new'),
              description: payload.new.message,
            });
          } else if (payload.eventType === 'UPDATE') {
            if (payload.new.status !== 'sent') {
              setNotifications(prev => prev.filter(n => n.id !== payload.new.id));
            } else {
              setNotifications(prev => prev.map(n => n.id === payload.new.id ? payload.new : n));
            }
          }
        }
      )
      .subscribe(reconnectHandler(fetchNotifications));
    
    return () => { supabase.removeChannel(channel); };
  }, [restaurant, t, toast, fetchNotifications]);

  // Polling de respaldo cada 30s
  useEffect(() => {
    if (!restaurant) return;
    const interval = setInterval(() => { fetchNotifications(); }, 30000);
    return () => clearInterval(interval);
  }, [restaurant, fetchNotifications]);

  // Refetch al volver a primer plano
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchRef.current > 5000) {
        fetchNotifications();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [fetchNotifications]);

  // Wake Lock (mantener pantalla encendida para panel de staff)
  useEffect(() => {
    let wakeLock = null;
    const requestWakeLock = async () => {
      try {
        if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
      } catch (e) { console.log('Wake Lock no disponible:', e); }
    };
    requestWakeLock();
    const handleVis = () => { if (document.visibilityState === 'visible') requestWakeLock(); };
    document.addEventListener('visibilitychange', handleVis);
    return () => {
      document.removeEventListener('visibilitychange', handleVis);
      if (wakeLock) wakeLock.release().catch(() => {});
    };
  }, []);

  const handleMarkAsRead = async (notificationId) => {
    await supabase
      .from('notifications')
      .update({ status: 'read' })
      .eq('id', notificationId);
    
    setNotifications(prev => prev.filter(n => n.id !== notificationId));
  };

  const playNotificationSound = () => {
    try {
      const audio = new Audio('/notification.mp3');
      audio.volume = 0.5;
      audio.play();
    } catch (e) {
      console.log('Could not play notification sound');
    }
  };

  // Handle PIN change
  const handlePinChange = async () => {
    if (!/^\d{4,8}$/.test(newPin)) {
      toast({ variant: "destructive", title: t('error'), description: t('pin_must_be_4_digits') });
      return;
    }

    if (newPin !== confirmPin) {
      toast({ variant: "destructive", title: t('error'), description: t('pins_do_not_match') });
      return;
    }

    // La verificacion del PIN actual y el cambio se hacen en el servidor (el PIN esta hasheado)
    const { error } = await supabase.rpc('staff_change_own_pin', {
      p_current: String(currentPin || '').trim(),
      p_new: newPin,
    });

    if (error) {
      const wrong = /pin_wrong/.test(error.message);
      const locked = /pin_locked/.test(error.message);
      toast({
        variant: "destructive",
        title: t('error'),
        description: wrong ? t('current_pin_incorrect') : locked ? cTxt.pinLocked : (error.message || t('pin_update_failed')),
      });
      return;
    }

    toast({ title: t('success'), description: t('pin_updated_successfully') });
    closePinDialog();
  };

  const closePinDialog = () => {
    setShowPinDialog(false);
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <SoldOutButton restaurantId={restaurant?.id} />
      <StaffPushBar role="cashier" restaurantId={restaurant?.id} />
      {/* Header */}
      <div className="bg-white/90 backdrop-blur-md shadow-[0_6px_24px_-8px_rgba(15,23,42,0.1)] border-b border-slate-200/80 sticky top-0 z-10">
        <div className="container mx-auto px-4 py-4">
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-3">
              <RestaurantLogo logoUrl={restaurant?.logo_url} name={restaurant?.name} className="w-14 h-14" textClass="text-2xl" />
              <div>
                <h1 className="text-xl font-extrabold text-slate-900">{restaurant?.name}</h1>
                <p className="text-sm text-slate-500">{t('cashier')} — {cTxt.counter}</p>
              </div>
              <div className="flex flex-col items-center pl-3 border-l border-slate-200">
                <img src={`${import.meta.env.BASE_URL}icons/icon-192x192.png`} alt="Alas Delivery" className="w-7 h-7 rounded-full object-cover border border-slate-100" />
                <span className="text-[8px] font-bold text-orange-600 uppercase tracking-widest mt-0.5">Alas Delivery</span>
              </div>
            </div>
            
            <div className="flex items-center gap-2">
              <Button 
                variant="ghost" 
                size="icon" 
                className="relative"
                onClick={() => setShowNotifications(!showNotifications)}
              >
                <Bell className="w-5 h-5" />
                {notifications.length > 0 && (
                  <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center">
                    {notifications.length}
                  </span>
                )}
              </Button>
              
              <Button 
                variant="ghost" 
                size="icon"
                onClick={() => setShowPinDialog(true)}
                title={t('settings')}
              >
                <Settings className="w-5 h-5" />
              </Button>
              
              {showNotifications && (
                <div className="absolute top-16 right-4 w-80 bg-white rounded-xl shadow-2xl border border-slate-200 z-50 max-h-96 overflow-y-auto">
                  <div className="p-4 border-b border-slate-100">
                    <h3 className="font-bold text-slate-900">{t('notifications_center')}</h3>
                  </div>
                  {notifications.length === 0 ? (
                    <div className="p-4 text-center text-slate-400">{t('no_alerts')}</div>
                  ) : (
                    notifications.map(notif => (
                      <div key={notif.id} className={`p-4 border-b border-slate-50 hover:bg-slate-50 ${(notif.type === 'alert' || notif.type === 'cash_difference') ? 'bg-red-50/50' : ''}`}>
                        <div className="flex justify-between items-start gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            {(notif.type === 'alert' || notif.type === 'cash_difference') && <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />}
                            <div className="min-w-0">
                              <p className="font-medium text-slate-900 text-sm">{notif.message}</p>
                              <p className="text-xs text-slate-400">{notif.group_name || cTxt.orderFallback}</p>
                            </div>
                          </div>
                          <Button size="sm" variant="ghost" onClick={() => handleMarkAsRead(notif.id)}>
                            <Check className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
              
              <Button variant="outline" onClick={handleLogout} className="text-slate-600 hover:text-slate-900">
                <LogOut className="w-4 h-4 mr-2" />
                {t('logout')}
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="container mx-auto px-4 py-6">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className={`grid w-full ${[true, true, salonOn, inventoryOn].filter(Boolean).length >= 4 ? 'grid-cols-4' : [true, true, salonOn, inventoryOn].filter(Boolean).length === 3 ? 'grid-cols-3' : 'grid-cols-2'} bg-white shadow-sm p-2 rounded-xl`}>
            <TabsTrigger 
              value="quick_sale" 
              className="data-[state=active]:bg-cyan-100 data-[state=active]:text-cyan-700 flex items-center gap-2"
            >
              <DollarSign className="w-4 h-4" />
              <span>{t('tab_quick_sale')}</span>
            </TabsTrigger>
            <TabsTrigger 
              value="cashbox" 
              className="data-[state=active]:bg-cyan-100 data-[state=active]:text-cyan-700 flex items-center gap-2"
            >
              <Wallet className="w-4 h-4" />
              <span>{t('tab_cashbox')}</span>
            </TabsTrigger>
            {salonOn && (
              <TabsTrigger
                value="tables"
                className="data-[state=active]:bg-cyan-100 data-[state=active]:text-cyan-700 flex items-center gap-2"
              >
                <Armchair className="w-4 h-4" />
                <span>{ct('tab')}</span>
                <TabBadge count={badges.tables} />
              </TabsTrigger>
            )}
            {inventoryOn && (
              <TabsTrigger
                value="inventory"
                className="data-[state=active]:bg-cyan-100 data-[state=active]:text-cyan-700 flex items-center gap-2"
              >
                <Package className="w-4 h-4" />
                <span>{iv('inventory')}</span>
                <TabBadge count={badges.stock} />
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="quick_sale">
            <AdminQuickSale restaurant={restaurant} />
          </TabsContent>
          {salonOn && (
            <TabsContent value="tables">
              <CashierTables restaurant={restaurant} />
            </TabsContent>
          )}
          {inventoryOn && (
            <TabsContent value="inventory">
              <InventoryManager restaurant={restaurant} role="cashier" />
            </TabsContent>
          )}
          <TabsContent value="cashbox">
            <AdminCashbox restaurant={restaurant} />
          </TabsContent>
        </Tabs>
      </div>

      {/* PIN Change Dialog */}
      <Dialog open={showPinDialog} onOpenChange={setShowPinDialog}>
        <DialogContent className="sm:max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="text-slate-900">{t('change_cashier_pin')}</DialogTitle>
          </DialogHeader>
          
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-slate-900 mb-1 block">{t('current_pin')}</label>
              <input 
                {...pinInputProps('cashier-pin')} placeholder="••••"
                value={currentPin} onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
                className="w-full p-3 border border-slate-300 rounded-lg text-center text-xl tracking-widest text-slate-900 bg-white focus:ring-2 focus:ring-cyan-500 outline-none"
                maxLength={4}
              />
            </div>
            <div>
              <label className="text-sm font-medium text-slate-900 mb-1 block">{t('new_pin')}</label>
              <input 
                {...pinInputProps('cashier-pin')} placeholder="••••"
                value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                className="w-full p-3 border border-slate-300 rounded-lg text-center text-xl tracking-widest text-slate-900 bg-white focus:ring-2 focus:ring-cyan-500 outline-none"
                maxLength={4}
              />
            </div>
            <div>
              <label className="text-sm font-medium text-slate-900 mb-1 block">{t('confirm_new_pin')}</label>
              <input 
                {...pinInputProps('cashier-pin')} placeholder="••••"
                value={confirmPin} onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                className="w-full p-3 border border-slate-300 rounded-lg text-center text-xl tracking-widest text-slate-900 bg-white focus:ring-2 focus:ring-cyan-500 outline-none"
                maxLength={4}
              />
            </div>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={closePinDialog} className="text-slate-900">{t('cancel')}</Button>
            <Button onClick={handlePinChange} className="bg-cyan-600 hover:bg-cyan-700 text-white">{t('save')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default CashierPanel;
