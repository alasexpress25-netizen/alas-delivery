import React, { useState, useEffect, useCallback, useRef } from 'react';
import StoreHours from '@/components/StoreHours';
import SoldOutButton from '@/components/SoldOutButton';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import DeviceReminder from '@/components/DeviceReminder';
import AiKeySettings from '@/components/AiKeySettings';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Bell, UtensilsCrossed, LogOut, DollarSign, LayoutDashboard, Archive, Percent, Globe, Clock, Check, Menu, X, HelpCircle, ShieldCheck, Truck, ShoppingCart, FileText, QrCode, Shield, Armchair, Users, Package, Bot, Briefcase, Calculator, AlertTriangle, CalendarClock, ChefHat, History, Gift, Bike } from 'lucide-react';
import { Button } from '@/components/ui/button';
import RestaurantLogo from '@/components/RestaurantLogo';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { useSettings } from '@/contexts/SettingsContext';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

import MenuAdmin from './MenuAdmin';
import AdminCashbox from './AdminCashbox';
import AdminDashboard from './AdminDashboard';
import AdminDiscounts from './AdminDiscounts';
import SubscriptionPanel from './SubscriptionPanel';
import AdminQuickSale from './AdminQuickSale';
import AdminDelivery from './AdminDelivery';
import AdminQR from './AdminQR';
import FiscalIdDialog from './FiscalIdDialog';
import AdminTables from './AdminTables';
import AdminStaff from './AdminStaff';
import AdminEmployees from './AdminEmployees';
import AdminAccounting from './AdminAccounting';
import KitchenPanel from './KitchenPanel';
import DriverPanel from './DriverPanel';
import AdminActivityLog from './AdminActivityLog';
import { useActivityT } from '@/lib/activityI18n';
import { useFinT } from '@/lib/financeI18n';
import PushAlertsBanner from '@/components/PushAlertsBanner';
import InventoryManager from './InventoryManager';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useInvT } from '@/lib/inventoryI18n';
import { fetchEntitlements, hasModule } from '@/lib/subscription';
import { useSalonT } from '@/lib/salonI18n';
import { evaluateSchedules } from '@/lib/fixedExpenses';
import { FixedDueStatusBadge } from '@/components/FixedExpenseSchedules';
import AdminPromotions from './AdminPromotions';
import { usePromotionsT } from '@/lib/promotionsI18n';

const AdminPanel = ({ onLogout, restaurant }) => {
  const { toast } = useToast();
  const { t, lang, setLang, timezone, setScope, formatTime, getCurrentDateLocal } = useSettings();
  const [notifications, setNotifications] = useState([]);
  const [dueAlerts, setDueAlerts] = useState([]);
  const [openExpensesTick, setOpenExpensesTick] = useState(0);
  const [isTimezoneOpen, setIsTimezoneOpen] = useState(false);
  const [selectedZone, setSelectedZone] = useState(restaurant?.timezone || 'UTC');
  const [selectedCountry, setSelectedCountry] = useState(restaurant?.country || '');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showLangSelector, setShowLangSelector] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('dashboard');
  const lastFetchRef = useRef(Date.now());
  const st = useSalonT();
  const iv = useInvT();
  const ft = useFinT();
  const pt = usePromotionsT();
  const at = useActivityT();
  const { refreshRestaurant } = useAuth();
  const [entitlements, setEntitlements] = useState(null);
  const [salonEnabled, setSalonEnabled] = useState(!!restaurant?.salon_enabled);

  // Módulos del local (los decide la base). Las pestañas del salón existen solo si el plan o la prueba lo incluyen.
  const reloadEntitlements = useCallback(() => {
    if (!restaurant?.id) return Promise.resolve();
    return fetchEntitlements(supabase, restaurant.id).then(setEntitlements).catch(() => setEntitlements(null));
  }, [restaurant?.id]);
  useEffect(() => { reloadEntitlements(); }, [reloadEntitlements]);
  useEffect(() => { setSalonEnabled(!!restaurant?.salon_enabled); }, [restaurant?.salon_enabled]);
  const salonModule = hasModule(entitlements, 'salon');
  const salonActive = salonModule && salonEnabled;
  const inventoryModule = hasModule(entitlements, 'inventory') && restaurant?.inventory_enabled !== false;
  const deliveryOn = restaurant?.delivery_enabled !== false;

  // Si el dueño apaga un módulo mientras está en su pestaña, vuelve al inicio
  useEffect(() => {
    if (((activeTab === 'delivery' || activeTab === 'conductor') && !deliveryOn) || (activeTab === 'inventario' && !inventoryModule)
        || ((activeTab === 'mesas' || activeTab === 'personal') && !salonModule)) setActiveTab('dashboard');
  }, [activeTab, deliveryOn, inventoryModule, salonModule]);

  useEffect(() => {
      setScope('admin');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchNotifications = useCallback(async () => {
    if (!restaurant) return;
    try {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('restaurant_id', restaurant.id)
        .eq('status', 'sent')
        .neq('type', 'stock_movement') // los movimientos de stock se avisan en la caja; el dueño ve el stock mínimo
        .order('created_at', { ascending: false });
      if (error) throw error;
      if (data) setNotifications(data);
      lastFetchRef.current = Date.now();
    } catch (err) {
      // Silent error for UX
    }
  }, [restaurant]);

  const fetchDueAlerts = useCallback(async () => {
    if (!restaurant?.id) return;
    try {
      const sinceFixed = new Date(Date.now() - 430 * 86400000).toISOString().slice(0, 10);
      const [sch, fixPaid] = await Promise.all([
        supabase.from('fixed_expense_schedules').select('*').eq('restaurant_id', restaurant.id).eq('is_active', true),
        supabase.from('cash_expenses').select('*').eq('restaurant_id', restaurant.id)
          .not('schedule_id', 'is', null).gte('expense_date', sinceFixed),
      ]);
      if (sch.error || fixPaid.error) return;
      const list = evaluateSchedules(sch.data || [], fixPaid.data || [], getCurrentDateLocal())
        .filter((x) => x.status === 'overdue' || x.status === 'due_soon');
      setDueAlerts(list);
    } catch {
      // tabla aún no creada en producción
    }
  }, [restaurant?.id, getCurrentDateLocal]);

  useEffect(() => {
    fetchDueAlerts();
    window.addEventListener('alas:fixed-expenses-changed', fetchDueAlerts);
    return () => window.removeEventListener('alas:fixed-expenses-changed', fetchDueAlerts);
  }, [fetchDueAlerts]);

  // Si se corta internet o el equipo despierta, recarga los avisos
  useReconnectRefresh(() => { fetchNotifications(); fetchDueAlerts(); });

  // Realtime subscription
  useEffect(() => {
    if(!restaurant) return;
    fetchNotifications();

    const channel = supabase
      .channel(`admin_notif_panel_${restaurant.id}`)
      .on('postgres_changes', 
        { event: '*', schema: 'public', table: 'notifications', filter: `restaurant_id=eq.${restaurant.id}` }, 
        (payload) => {
          if (payload.eventType === 'INSERT') {
             if (payload.new.status === 'sent') {
                 setNotifications(prev => [payload.new, ...prev]);
                 toast({
                    title: "🔔 " + t('notif_new'),
                    description: payload.new.message || payload.new.type,
                 });
             }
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
    const interval = setInterval(() => { fetchNotifications(); fetchDueAlerts(); }, 30000);
    return () => clearInterval(interval);
  }, [restaurant, fetchNotifications, fetchDueAlerts]);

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

  const handleMarkAsRead = async (id) => {
      setNotifications(prev => prev.filter(n => n.id !== id));
      try {
        await supabase.from('notifications').update({ status: 'read' }).eq('id', id);
      } catch (e) {
         console.error("Error marking notification as read", e);
      }
  };

  const updateTimezone = async () => {
      try {
        // Build update payload with timezone and country
        const updatePayload = { timezone: selectedZone };
        if (selectedCountry) {
          updatePayload.country = selectedCountry;
          updatePayload.currency = selectedCountry === 'BR' ? 'BRL' : 'ARS';
          updatePayload.idioma = selectedCountry === 'BR' ? 'pt' : 'es';
          updatePayload.country_configured = true;
        }
        const { error } = await supabase.from('restaurants').update(updatePayload).eq('id', restaurant.id);
        if (error) throw error;
        toast({ title: t('timezone_saved'), description: selectedZone });
        if (selectedCountry) {
          toast({ title: t('country_saved') || 'País actualizado' });
        }
        setIsTimezoneOpen(false);
        window.location.reload(); 
      } catch (err) {
        toast({ variant: "destructive", title: t('error'), description: err.message });
      }
  };

  const timezones = [
      "UTC", "America/Buenos_Aires", "America/New_York", "America/Sao_Paulo", "America/Mexico_City", "America/Bogota", "Europe/Madrid", "Europe/London", "Europe/Paris"
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-4 sm:space-y-8 pb-20 md:pb-10">
      <SoldOutButton restaurantId={restaurant?.id} />
      <DeviceReminder />
      <PushAlertsBanner variant="light" externalId={restaurant?.id ? `owner_${restaurant.id}` : null} tags={{ role: 'owner', restaurant_id: restaurant?.id || '' }} restaurantId={restaurant?.id} />
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-white border border-white/80 p-4 sm:p-6 rounded-3xl surface-satin gap-4 relative">
        <div className="flex justify-between w-full sm:w-auto items-center">
            <div className="flex items-center gap-4">
                <RestaurantLogo logoUrl={restaurant?.logo_url} name={restaurant?.name} className="w-14 h-14 sm:w-20 sm:h-20" textClass="text-2xl sm:text-3xl" ringClass="border-2 border-slate-100 shadow-md" />
                <div className="flex flex-col items-center">
                  <img
                    src={`${import.meta.env.BASE_URL}icons/icon-192x192.png`}
                    alt="Alas Delivery Logo"
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full shadow object-cover border border-slate-100"
                  />
                  <span className="text-[8px] font-bold text-orange-600 uppercase tracking-widest mt-0.5">Alas Delivery</span>
                </div>
                <div className="h-10 w-px bg-slate-200 mx-1"></div>

                <div>
                    <h1 className="text-xl sm:text-3xl font-bold text-slate-900 truncate max-w-[150px] sm:max-w-md">{restaurant.name}</h1>
                    <p className="text-slate-500 text-xs sm:text-sm">{t('dashboard_title')}</p>
                </div>
            </div>
            <div className="flex items-center gap-1 sm:hidden">
              <Button
                variant="ghost"
                size="icon"
                className="relative text-slate-700 hover:text-orange-600 hover:bg-orange-50"
                onClick={() => setShowNotifications((s) => !s)}
                title={t('notifications_center')}
              >
                <Bell className="w-5 h-5" />
                {(notifications.length + dueAlerts.length) > 0 && (
                  <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white text-xs font-bold rounded-full flex items-center justify-center tabular-nums">
                    {notifications.length + dueAlerts.length}
                  </span>
                )}
              </Button>
              <Button variant="ghost" size="icon" onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}>
                  {isMobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
              </Button>
            </div>
        </div>
        
        <div className={`${isMobileMenuOpen ? 'flex' : 'hidden'} sm:flex flex-col sm:flex-row w-full sm:w-auto items-stretch sm:items-center gap-2 mt-4 sm:mt-0 border-t sm:border-0 pt-4 sm:pt-0`}>
            {/* Notification Bell (Desktop) */}
            <Button
              variant="ghost"
              size="icon"
              className="hidden sm:inline-flex relative text-slate-700 hover:text-orange-600 hover:bg-orange-50"
              onClick={() => setShowNotifications((s) => !s)}
              title={t('notifications_center')}
            >
              <Bell className="w-5 h-5" />
              {(notifications.length + dueAlerts.length) > 0 && (
                <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white text-xs font-bold rounded-full flex items-center justify-center tabular-nums">
                  {notifications.length + dueAlerts.length}
                </span>
              )}
            </Button>
            {/* Language Selector */}
            <div className="relative">
                <Button variant="ghost" onClick={() => setShowLangSelector(!showLangSelector)} className="w-full sm:w-auto justify-start">
                     <Globe className="w-4 h-4 mr-2" />
                     {lang.toUpperCase()}
                </Button>
                 {showLangSelector && (
                    <div className="absolute top-full left-0 sm:left-auto sm:right-0 mt-2 bg-white shadow-xl rounded-lg border border-slate-100 p-1 flex flex-col z-50 min-w-[100px]">
                        {['es', 'en', 'pt'].map(l => (
                            <button 
                              key={l} 
                              onClick={() => { setLang(l); setShowLangSelector(false); }}
                              className={`px-3 py-2 text-left text-sm hover:bg-slate-50 rounded ${lang === l ? 'font-bold text-orange-600' : 'text-slate-600'}`}
                            >
                                {l.toUpperCase()}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {/* Help Button */}
            <Dialog open={isHelpOpen} onOpenChange={setIsHelpOpen}>
              <DialogTrigger asChild>
                  <Button variant="ghost" size="icon" className="text-slate-500 hover:text-orange-600 hover:bg-orange-50 w-full sm:w-10">
                      <HelpCircle className="w-5 h-5" />
                  </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl">
                 <DialogHeader><DialogTitle>{t('help_support')}</DialogTitle></DialogHeader>
                  <div className="text-center p-4 space-y-3">
                      <p className="text-slate-600">
                        {({ pt: 'Entre em contato conosco para suporte técnico.', en: 'Contact us for technical support.' })[lang] || 'Contactanos para soporte técnico.'}
                      </p>
                      <a
                        href="https://alastecno.com"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2 bg-orange-500 text-white rounded-lg hover:bg-orange-600 transition-colors font-medium"
                      >
                        {({ pt: 'Visitar alastecno.com', en: 'Visit alastecno.com' })[lang] || 'Visitar alastecno.com'}
                      </a>
                  </div>
              </DialogContent>
            </Dialog>

            <FiscalIdDialog restaurant={restaurant} />

            {/* Se abre en otra pestaña para no perder la sesión del panel */}
            <a
              href={`${import.meta.env.BASE_URL}privacidad`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-start sm:justify-center gap-2 h-10 px-4 rounded-xl border border-slate-200/90 bg-white text-slate-700 text-sm font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_0_#e2e8f0] hover:bg-slate-50 hover:text-slate-900 active:translate-y-[1.5px] transition-all w-full sm:w-auto"
            >
              <Shield className="w-4 h-4" /> <span>{t('privacy_link')}</span>
            </a>

            <Dialog open={isTimezoneOpen} onOpenChange={setIsTimezoneOpen}>
                <DialogTrigger asChild>
                    <Button variant="outline" className="justify-start sm:justify-center gap-2 w-full sm:w-auto">
                        <Globe className="w-4 h-4" /> 
                        <span>{timezone.split('/')[1] || timezone}</span>
                    </Button>
                </DialogTrigger>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle className="text-slate-900">{t('regional_settings')}</DialogTitle>
                    </DialogHeader>
                    <div className="py-4 space-y-4">
                        {/* Country Selector */}
                        <div>
                            <label className="text-sm font-medium mb-2 block text-slate-700">{t('country_label') || 'País'}</label>
                            <select 
                                className="w-full p-2 border rounded-lg bg-white text-slate-900" 
                                value={selectedCountry} 
                                onChange={(e) => setSelectedCountry(e.target.value)}
                            >
                                <option value="">{t('select_country') || 'Seleccionar País'}</option>
                                <option value="AR">🇦🇷 {t('country_argentina') || 'Argentina'} (ARS)</option>
                                <option value="BR">🇧🇷 {t('country_brazil') || 'Brasil'} (BRL)</option>
                            </select>
                            {restaurant?.country && (
                                <p className="text-xs text-green-600 mt-1">✓ {t('country_label')}: {restaurant.country === 'AR' ? '🇦🇷 Argentina' : '🇧🇷 Brasil'}</p>
                            )}
                        </div>

                        {/* Timezone Selector */}
                        <div>
                            <label className="text-sm font-medium mb-2 block text-slate-700">{t('select_timezone')}</label>
                            <select className="w-full p-2 border rounded-lg bg-white text-slate-900" value={selectedZone} onChange={(e) => setSelectedZone(e.target.value)}>
                                {timezones.map(tz => (<option key={tz} value={tz}>{tz}</option>))}
                            </select>
                            <div className="mt-2 p-3 bg-slate-50 rounded text-sm text-slate-500 flex items-center gap-2">
                                <Clock className="w-4 h-4" />
                                {t('time')}: {new Date().toLocaleTimeString('en-US', { timeZone: selectedZone })}
                            </div>
                        </div>
                    </div>
                    <Button onClick={updateTimezone} className="w-full">
                        <Check className="w-4 h-4 mr-2" /> {t('save')}
                    </Button>
                </DialogContent>
            </Dialog>

            <Button variant="ghost" onClick={onLogout} className="justify-start sm:justify-center text-red-600 hover:bg-red-50 w-full sm:w-auto">
                <LogOut className="w-5 h-5 mr-2 sm:mr-0" /> <span className="sm:hidden">{t('logout')}</span>
            </Button>
        </div>

        {showNotifications && (
          <div className="absolute top-full right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-2xl border border-slate-200 z-50 max-h-96 overflow-y-auto">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <Bell className="w-4 h-4 text-orange-500" />
                {t('notifications_center')}
                {(notifications.length + dueAlerts.length) > 0 && (
                  <span className="bg-red-500 text-white text-xs px-2 py-0.5 rounded-full tabular-nums">{notifications.length + dueAlerts.length}</span>
                )}
              </h3>
              <Button variant="ghost" size="icon" className="h-7 w-7 text-slate-400 hover:text-slate-700" onClick={() => setShowNotifications(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            {(notifications.length + dueAlerts.length) === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">{t('no_alerts')}</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {dueAlerts.map((item) => (
                  <div key={`due_${item.schedule.id}`} className={`p-3.5 hover:bg-slate-50 ${item.status === 'overdue' ? 'bg-red-50/60' : 'bg-amber-50/50'}`}>
                    <div className="flex justify-between items-start gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <CalendarClock className={`w-4 h-4 mt-0.5 shrink-0 ${item.status === 'overdue' ? 'text-red-600' : 'text-amber-600'}`} />
                        <div className="min-w-0 space-y-1">
                          <p className="text-xs font-bold text-slate-800">{ft('fx_title')}</p>
                          <p className="text-sm font-semibold text-slate-900 truncate">{item.schedule.title}</p>
                          <FixedDueStatusBadge item={item} ft={ft} />
                        </div>
                      </div>
                      <Button size="sm" variant="outline" className="shrink-0 text-xs" onClick={() => { setShowNotifications(false); setActiveTab('caja'); setOpenExpensesTick((n) => n + 1); }}>
                        {ft('fx_go_expenses')}
                      </Button>
                    </div>
                  </div>
                ))}
                {notifications.map(notif => (
                  <div key={notif.id} className={`p-3.5 hover:bg-slate-50 ${(notif.type === 'alert' || notif.type === 'cash_difference') ? 'bg-red-50/60' : ''}`}>
                    <div className="flex justify-between items-start gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="mt-0.5 shrink-0">
                          {notif.type === 'request_bill' ? <DollarSign className="w-4 h-4 text-green-600" /> :
                           notif.type === 'call_waiter' ? <Bell className="w-4 h-4 text-orange-500" /> :
                           (notif.type === 'alert' || notif.type === 'cash_difference') ? <AlertTriangle className="w-4 h-4 text-red-600" /> :
                           <UtensilsCrossed className="w-4 h-4 text-orange-500" />}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800">{notif.group_name || 'Pedido'}</p>
                          {notif.message && <p className="text-sm text-slate-700 break-words">{notif.message}</p>}
                          <p className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatTime(notif.created_at)}
                          </p>
                        </div>
                      </div>
                      <Button size="sm" variant="ghost" className="shrink-0 text-slate-600 hover:text-slate-900" onClick={() => handleMarkAsRead(notif.id)} title={t('seen')}>
                        <Check className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <div className="bg-white/95 border border-white/80 p-2 rounded-2xl surface-satin mb-6 overflow-x-auto md:overflow-visible tabs-scroll">
          <TabsList className="w-full justify-start h-auto flex-nowrap md:flex-wrap bg-transparent border-0 shadow-none gap-2 min-w-max md:min-w-0 p-1">
            <TabTrigger value="dashboard" icon={LayoutDashboard} label={t('tab_dashboard')} badge={notifications.length} />
            <TabTrigger value="quick-sale" icon={ShoppingCart} label={t('tab_quick_sale')} />
            <TabTrigger value="caja" icon={Archive} label={t('tab_cashbox')} badge={dueAlerts.length} />
            <TabTrigger value="contabilidad" icon={Calculator} label={({ pt: 'Contabilidade', en: 'Accounting' })[lang] || 'Contabilidad'} />
            {deliveryOn && <TabTrigger value="delivery" icon={Truck} label={t('tab_delivery')} />}
            {deliveryOn && <TabTrigger value="conductor" icon={Bike} label={t('driver_role')} />}
            {salonModule && <TabTrigger value="mesas" icon={Armchair} label={st('tables')} />}
            {salonActive && <TabTrigger value="personal" icon={Users} label={st('staff')} />}
            <TabTrigger value="cocina" icon={ChefHat} label={t('kitchen')} />
            <TabTrigger value="empleados" icon={Briefcase} label={ft('employees')} badge={dueAlerts.filter((x) => x.schedule?.category === 'salary' || x.schedule?.employee_id).length} />
            <TabTrigger value="actividad" icon={History} label={at('tab_activity')} />
            {inventoryModule && <TabTrigger value="inventario" icon={Package} label={iv('inventory')} />}
            <TabTrigger value="menu" icon={UtensilsCrossed} label={t('tab_menu')} />
            <TabTrigger value="promociones" icon={Gift} label={pt('tab_promotions')} />
            <TabTrigger value="descuentos" icon={Percent} label={t('tab_config')} />
            <TabTrigger value="qr" icon={QrCode} label={t('tab_qr')} />
            <TabTrigger value="ia" icon={Bot} label={t('tab_ai')} />
            <TabTrigger value="subscription" icon={ShieldCheck} label={t('tab_subscription')} />
          </TabsList>
        </div>

        {/* Notification Panel */}
        {(notifications.length + dueAlerts.length) > 0 && (
          <div className="bg-white p-5 rounded-3xl surface-satin border border-orange-200/80 space-y-3 mb-6">
              <h3 className="font-bold text-slate-800 flex items-center gap-2 text-lg">
                  <Bell className="w-5 h-5 text-orange-500" />
                  {t('notif_center')} <span className="bg-red-500 text-white text-xs px-2 py-0.5 rounded-full tabular-nums">{notifications.length + dueAlerts.length}</span>
              </h3>
              <div className="grid gap-2">
                  {dueAlerts.map((item) => (
                      <div key={`panel_due_${item.schedule.id}`} className={`flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border shadow-sm ${item.status === 'overdue' ? 'bg-red-50/70 border-red-200' : 'bg-amber-50/70 border-amber-200'}`}>
                          <div className="flex items-center gap-4 min-w-0">
                              <div className="bg-white p-2 rounded-full border border-slate-200 shrink-0">
                                <CalendarClock className={`w-6 h-6 ${item.status === 'overdue' ? 'text-red-600' : 'text-amber-600'}`} />
                              </div>
                              <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-bold text-base text-slate-900">{item.schedule.title}</span>
                                    <FixedDueStatusBadge item={item} ft={ft} />
                                  </div>
                                  <p className="text-xs text-slate-600">{ft(`cat_${item.schedule.category}`)}</p>
                              </div>
                          </div>
                          <Button size="sm" className="h-10 px-5 bg-slate-900 text-white hover:bg-slate-800" onClick={() => { setActiveTab('caja'); setOpenExpensesTick((n) => n + 1); }}>
                              {ft('fx_go_expenses')}
                          </Button>
                      </div>
                  ))}
                  {notifications.map(notif => (
                      <div key={notif.id} className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100 hover:bg-orange-50 transition-colors shadow-sm">
                          <div className="flex items-center gap-4">
                              <div className="bg-white p-2 rounded-full border border-slate-200">
                                {notif.type === 'request_bill' ? <DollarSign className="w-6 h-6 text-green-600" /> : 
                                 notif.type === 'call_waiter' ? <Bell className="w-6 h-6 text-orange-500" /> :
                                 (notif.type === 'alert' || notif.type === 'cash_difference') ? <AlertTriangle className="w-6 h-6 text-red-600" /> :
                                 <UtensilsCrossed className="w-6 h-6 text-orange-500" />}
                              </div>
                              <div>
                                  <div className="flex items-center gap-2 mb-1">
                                      <span className="font-bold text-lg text-slate-900">{notif.group_name || `Pedido`}</span>
                                  </div>
                                  {notif.message && (
                                    <p className="text-slate-600 font-medium text-sm">{notif.message}</p>
                                  )}
                                  <p className="text-xs text-slate-400 mt-1 flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {formatTime(notif.created_at)}
                                  </p>
                              </div>
                          </div>
                          <div className="flex gap-2">
                               <Button size="sm" className="h-10 px-6 bg-slate-900 text-white hover:bg-slate-800" onClick={() => handleMarkAsRead(notif.id)}>
                                    <Check className="w-4 h-4 mr-2" /> {t('seen')}
                               </Button>
                          </div>
                      </div>
                  ))}
              </div>
          </div>
        )}

        <TabsContent value="dashboard" className="space-y-6">
          <AdminDashboard notifications={notifications} restaurant={restaurant} onNotificationRead={handleMarkAsRead} entitlements={entitlements} onEntitlementsReload={reloadEntitlements} onGoSubscribe={() => setActiveTab('subscription')} />
        </TabsContent>
        <TabsContent value="quick-sale"><AdminQuickSale restaurant={restaurant} /></TabsContent>
        <TabsContent value="caja"><AdminCashbox restaurant={restaurant} hasInventory={inventoryModule} openExpensesTick={openExpensesTick} /></TabsContent>
        <TabsContent value="contabilidad"><AdminAccounting restaurant={restaurant} onOpenExpenses={() => { setActiveTab('caja'); setOpenExpensesTick((n) => n + 1); }} /></TabsContent>
        {deliveryOn && <TabsContent value="delivery"><StoreHours restaurantId={restaurant?.id} /><AdminDelivery restaurant={restaurant} /></TabsContent>}
        {deliveryOn && <TabsContent value="conductor"><DriverPanel restaurant={restaurant} embedded /></TabsContent>}
        <TabsContent value="menu"><div className="bg-slate-100 p-2 sm:p-4 rounded-xl"><MenuAdmin restaurant={restaurant} onGoSubscribe={() => setActiveTab('subscription')} /></div></TabsContent>
        <TabsContent value="promociones"><AdminPromotions restaurant={restaurant} /></TabsContent>
        <TabsContent value="descuentos">
          <AdminDiscounts restaurant={restaurant} />
        </TabsContent>
        {salonModule && <TabsContent value="mesas"><AdminTables restaurant={restaurant} salonEnabled={salonEnabled} onGoModules={() => setActiveTab('dashboard')} onSalonEnabledChange={(v) => { setSalonEnabled(v); refreshRestaurant?.(); if (!v && activeTab === 'personal') setActiveTab('mesas'); }} /></TabsContent>}
        {salonActive && <TabsContent value="personal"><AdminStaff restaurant={restaurant} /></TabsContent>}
        <TabsContent value="cocina"><KitchenPanel restaurant={restaurant} embedded /></TabsContent>
        <TabsContent value="empleados"><AdminEmployees restaurant={restaurant} /></TabsContent>
        <TabsContent value="actividad"><AdminActivityLog restaurant={restaurant} /></TabsContent>
        {inventoryModule && <TabsContent value="inventario"><div className="bg-slate-100 text-slate-900 p-2 sm:p-4 rounded-xl"><InventoryManager restaurant={restaurant} role="owner" /></div></TabsContent>}
        <TabsContent value="qr"><AdminQR restaurant={restaurant} salonActive={salonActive} deliveryActive={deliveryOn} /></TabsContent>
        <TabsContent value="ia">
          <div className="bg-white p-5 sm:p-6 rounded-3xl surface-satin border border-white/80 max-w-2xl">
            <AiKeySettings restaurantId={restaurant?.id} />
          </div>
        </TabsContent>
        <TabsContent value="subscription">
             <SubscriptionPanel restaurant={restaurant} />
        </TabsContent>
      </Tabs>
    </div>
  );
};

const TabTrigger = ({ value, icon: Icon, label, badge }) => (
  <TabsTrigger value={value} className="px-3.5 sm:px-4 py-2 sm:py-2.5 text-xs sm:text-sm font-semibold data-[state=active]:bg-gradient-to-b data-[state=active]:from-orange-500 data-[state=active]:to-orange-600 data-[state=active]:text-white data-[state=active]:shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_3px_0_#9a3412,0_8px_16px_-6px_rgba(234,88,12,0.45)] text-slate-600 hover:bg-slate-100 rounded-xl flex items-center gap-1.5 sm:gap-2 transition-all duration-150">
    <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
    {label}
    {badge > 0 && <span className="ml-1 bg-red-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold tabular-nums">{badge}</span>}
  </TabsTrigger>
);

export default AdminPanel;
