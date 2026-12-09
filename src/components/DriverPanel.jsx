import React, { useState, useEffect, useCallback, useRef } from 'react';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import StaffPushBar from '@/components/StaffPushBar';
import { logoutPush } from '@/lib/onesignal';
import { Bike, LogOut, MapPin, Phone, CheckCircle, Package, Clock, CreditCard, Banknote, Loader2, PackageCheck, RefreshCw, AlertTriangle, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import RestaurantLogo from '@/components/RestaurantLogo';
import DriversManagerDialog from '@/components/DriversManagerDialog';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { calcOrderDriverEarning, normalizeDriverPay } from '@/lib/driverPay';

const ACTIVE_DELIVERY_STATUSES = ['confirmed', 'preparing', 'ready_for_packing', 'out_for_delivery'];

const DriverPanel = ({ onLogout, restaurant, embedded = false }) => {
  const handleLogout = async () => { await logoutPush(); onLogout?.(); };
  const { toast } = useToast();
  const { t, lang, formatTime } = useSettings();
  const [orders, setOrders] = useState([]);
  const [deliveredOrders, setDeliveredOrders] = useState([]);
  const [unsettledCashOrders, setUnsettledCashOrders] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [driverName, setDriverName] = useState('');
  const [onlyMyOrders, setOnlyMyOrders] = useState(false);
  const [showDriversDlg, setShowDriversDlg] = useState(false);
  const [customers, setCustomers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState(null);
  const lastFetchRef = useRef(Date.now());
  const hasLoadedOnceRef = useRef(false);

  useEffect(() => {
    if (!restaurant?.id) return;
    try {
      setDriverName(localStorage.getItem(`alas_driver_name_${restaurant.id}`) || '');
    } catch { /* ignore */ }
  }, [restaurant?.id]);

  const fetchDrivers = useCallback(async () => {
    if (!restaurant?.id) return;
    try {
      const { data, error } = await supabase
        .from('delivery_drivers')
        .select('*')
        .eq('restaurant_id', restaurant.id)
        .eq('is_active', true)
        .order('name');
      if (error) {
        console.warn('[Driver] Error fetching drivers:', error.message);
        return;
      }
      if (data) setDrivers(data);
    } catch (err) {
      console.warn('[Driver] Unexpected error fetching drivers:', err);
    }
  }, [restaurant?.id]);

  const updateDriverName = (val) => {
    setDriverName(val);
    if (!val?.trim()) setOnlyMyOrders(false);
    if (!restaurant?.id) return;
    try {
      if (val) localStorage.setItem(`alas_driver_name_${restaurant.id}`, val);
      else localStorage.removeItem(`alas_driver_name_${restaurant.id}`);
    } catch { /* ignore */ }
  };

  // Fetch customers
  const fetchCustomers = useCallback(async () => {
    if (!restaurant?.id) return;
    try {
      const { data, error } = await supabase
        .from('delivery_customers')
        .select('*')
        .eq('restaurant_id', restaurant.id);
      if (error) throw error;
      if (data) setCustomers(data);
    } catch (err) {
      console.error('Error fetching customers:', err);
    }
  }, [restaurant?.id]);

  // Fetch active delivery orders (confirmed, preparing, ready_for_packing, out_for_delivery) from last 24h
  const fetchOrders = useCallback(async ({ manual = false } = {}) => {
    if (!restaurant?.id) return;
    if (!hasLoadedOnceRef.current) setIsLoading(true);
    if (manual) setIsRefreshing(true);
    try {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const [activeRes, deliveredRes] = await Promise.all([
        supabase
          .from('delivery_orders')
          .select('*')
          .eq('restaurant_id', restaurant.id)
          .in('status', ACTIVE_DELIVERY_STATUSES)
          .gte('created_at', since)
          .order('created_at', { ascending: false }),
        supabase
          .from('delivery_orders')
          .select('*')
          .eq('restaurant_id', restaurant.id)
          .eq('status', 'delivered')
          .gte('created_at', since)
          .order('created_at', { ascending: false }),
      ]);
      if (activeRes.error) throw activeRes.error;
      if (deliveredRes.error) {
        console.warn('[Driver] Error fetching delivered orders:', deliveredRes.error.message);
      }

      // Solo mostrar pedidos de delivery, NO retiro en local (takeaway)
      const deliveryOnly = (activeRes.data || []).filter(o =>
        !o.order_mode?.includes('takeaway')
      );
      const deliveredDelivery = (deliveredRes.data || [])
        .filter(o => !o.order_mode?.includes('takeaway'))
        .sort((a, b) => new Date(b.delivered_at || b.created_at) - new Date(a.delivered_at || a.created_at));
      setOrders(deliveryOnly);
      setDeliveredOrders(deliveredDelivery);
      setUnsettledCashOrders(deliveredDelivery.filter(o =>
        !o.driver_settlement_id && (o.payment_method || 'cash') === 'cash'
      ));
      setFetchError(null);
    } catch (err) {
      console.error('Error fetching orders:', err);
      setFetchError(err?.message || (lang === 'pt' ? 'Erro ao carregar pedidos de entrega' : lang === 'en' ? 'Failed to load delivery orders' : 'Error al cargar pedidos de delivery'));
    } finally {
      hasLoadedOnceRef.current = true;
      setIsLoading(false);
      setIsRefreshing(false);
      lastFetchRef.current = Date.now();
    }
  }, [restaurant?.id]);

  const refreshAll = useCallback((opts) => {
    fetchOrders(opts);
    fetchCustomers();
    fetchDrivers();
  }, [fetchOrders, fetchCustomers, fetchDrivers]);

  // Si se corta internet o el equipo despierta, recarga los pedidos, clientes y repartidores
  useReconnectRefresh(refreshAll);

  // Realtime subscription (filtrado en el servidor por restaurant_id igual que AdminDelivery y KitchenPanel)
  useEffect(() => {
    if (!restaurant?.id) return;
    refreshAll();

    const ordersChannel = supabase
      .channel(`driver_orders_${restaurant.id}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'delivery_orders', filter: `restaurant_id=eq.${restaurant.id}` },
        (payload) => {
          const row = payload.new || payload.old;
          if (row && row.restaurant_id !== restaurant.id) return;
          console.log('[Driver RT] delivery_orders change:', payload.eventType, row?.id?.slice(0, 8));
          fetchOrders();
          fetchCustomers();
        }
      )
      .subscribe(reconnectHandler(refreshAll, (status) => {
        console.log('[Driver RT] channel:', status);
      }));

    const driversChannel = supabase
      .channel(`driver_list_${restaurant.id}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'delivery_drivers', filter: `restaurant_id=eq.${restaurant.id}` },
        () => { fetchDrivers(); }
      )
      .subscribe(reconnectHandler(fetchDrivers));

    return () => {
      supabase.removeChannel(ordersChannel);
      supabase.removeChannel(driversChannel);
    };
  }, [restaurant?.id, refreshAll, fetchOrders, fetchCustomers, fetchDrivers]);

  // Polling de respaldo cada 15s
  useEffect(() => {
    if (!restaurant?.id) return;
    const interval = setInterval(() => {
      fetchOrders();
    }, 15000);
    return () => clearInterval(interval);
  }, [restaurant?.id, fetchOrders]);

  // Refetch al volver a primer plano
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchRef.current > 5000) {
        refreshAll();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [refreshAll]);

  // Wake Lock (mantener pantalla encendida para panel de staff; AdminPanel ya lo gestiona si está embebido)
  useEffect(() => {
    if (embedded) return undefined;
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
  }, [embedded]);

  const getCustomer = (order) => {
    const cust = customers.find(c => c.id === order.customer_id) || {};
    return {
      name: order._customer_name || cust.name || '',
      phone: order._customer_phone || cust.phone || '',
      address: order.delivery_address || cust.address || '',
    };
  };

  const openGoogleMaps = (address) => {
    if (!address) return;
    const encodedAddress = encodeURIComponent(address);
    const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodedAddress}`;
    window.open(googleMapsUrl, '_blank', 'noopener,noreferrer');
  };

  // Mark order as picked up from restaurant (ready_for_packing -> out_for_delivery)
  const markAsPickedUp = async (order) => {
    try {
      const cleanDrv = driverName.trim();
      const patch = { status: 'out_for_delivery' };
      if (cleanDrv) patch.driver_name = cleanDrv;
      const { error } = await supabase
        .from('delivery_orders')
        .update(patch)
        .eq('id', order.id);

      if (error) throw error;

      setOrders(prev => prev.map(o => o.id === order.id ? { ...o, ...patch } : o));
      toast({ title: '🚀', description: t('driver_picked_up') || 'Pedido recogido, en camino' });
    } catch (err) {
      console.error('Error marking picked up:', err);
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    }
  };

  const markAsDelivered = async (order) => {
    try {
      const cleanDrv = driverName.trim();
      const patch = { status: 'delivered', delivered_at: new Date().toISOString() };
      if (cleanDrv && !order.driver_name) patch.driver_name = cleanDrv;
      const { error } = await supabase
        .from('delivery_orders')
        .update(patch)
        .eq('id', order.id);
      if (error) throw error;

      toast({ title: '✅ ' + t('driver_marked_delivered') });
      fetchOrders();

      // El aviso push al cliente lo envia la base de datos (trigger) al cambiar el estado.
    } catch (err) {
      console.error('Error marking as delivered:', err);
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    }
  };

  const cleanDrv = driverName.trim().toLowerCase();
  const selectedDriver = cleanDrv
    ? drivers.find(d => (d.name || '').trim().toLowerCase() === cleanDrv) || null
    : null;
  const payConfig = normalizeDriverPay(selectedDriver);

  const visibleOrders = onlyMyOrders && cleanDrv
    ? orders.filter(o => (o.driver_name || '').trim().toLowerCase() === cleanDrv)
    : orders;

  const myDeliveredOrders = cleanDrv
    ? deliveredOrders.filter(o => (o.driver_name || '').trim().toLowerCase() === cleanDrv)
    : [];
  const myCommissionTotal = Math.round(
    myDeliveredOrders.reduce((acc, o) => acc + calcOrderDriverEarning(selectedDriver, o.total_amount), 0) * 100
  ) / 100;
  const myDeliveredSalesTotal = Math.round(
    myDeliveredOrders.reduce((acc, o) => acc + Number(o.total_amount || 0), 0) * 100
  ) / 100;

  const myCashOrders = cleanDrv
    ? unsettledCashOrders.filter(o => (o.driver_name || '').trim().toLowerCase() === cleanDrv)
    : unsettledCashOrders;
  const myCashTotal = myCashOrders.reduce((a, o) => a + Number(o.total_amount || 0), 0);

  const readyOrders = visibleOrders.filter(o => o.status === 'ready_for_packing');
  const onWayOrders = visibleOrders.filter(o => o.status === 'out_for_delivery');

  const dl = lang === 'pt'
    ? {
        driversBtn: 'Entregadores',
        commissionLbl: 'Comissão',
        pickDriverHint: 'Escolha seu nome',
        salaried: 'A salário',
        deliveredCount: 'entregues',
        eachOrder: 'c/u',
        myOrdersLabel: 'Só meus pedidos',
        noPendingActive: 'Sem entregas pendentes em andamento',
        myDeliveredTitle: 'Meus pedidos entregues (24h)',
        noDeliveredYet: 'Você ainda não tem pedidos entregues nas últimas 24h.',
        deliveredBadge: 'Entregue',
        settledBadge: 'Acertado',
        unsettledCashBadge: 'A acertar',
        orderTotal: 'Total do pedido',
        earningLbl: 'Ganho',
        commissionSalary: 'Comissão: A salário',
        totalDeliveredLbl: 'Total entregue',
        readErrTitle: 'Não foi possível ler os pedidos de entrega',
        preparingInKitchen: '🍳 Preparando na cozinha...',
        waitingDeliveryProc: '⏳ Aguardando processamento do delivery',
        payCash: 'Dinheiro',
        payCard: 'Cartão',
        payTransfer: 'Transferência / Pix',
        customerFallback: 'Cliente',
      }
    : lang === 'en'
      ? {
          driversBtn: 'Drivers',
          commissionLbl: 'Commission',
          pickDriverHint: 'Pick your name',
          salaried: 'Salaried',
          deliveredCount: 'delivered',
          eachOrder: 'each',
          myOrdersLabel: 'My orders only',
          noPendingActive: 'No active pending deliveries',
          myDeliveredTitle: 'My delivered orders (24h)',
          noDeliveredYet: 'No delivered orders in the last 24h yet.',
          deliveredBadge: 'Delivered',
          settledBadge: 'Settled',
          unsettledCashBadge: 'To settle',
          orderTotal: 'Order total',
          earningLbl: 'Earnings',
          commissionSalary: 'Commission: Salaried',
          totalDeliveredLbl: 'Total delivered',
          readErrTitle: 'Could not load delivery orders',
          preparingInKitchen: '🍳 Preparing in kitchen...',
          waitingDeliveryProc: '⏳ Waiting for delivery processing',
          payCash: 'Cash',
          payCard: 'Card',
          payTransfer: 'Transfer',
          customerFallback: 'Customer',
        }
      : {
          driversBtn: 'Repartidores',
          commissionLbl: 'Comisión',
          pickDriverHint: 'Elegí tu nombre',
          salaried: 'A sueldo',
          deliveredCount: 'entregados',
          eachOrder: 'c/u',
          myOrdersLabel: 'Solo mis pedidos',
          noPendingActive: 'Sin entregas pendientes en curso',
          myDeliveredTitle: 'Mis pedidos entregados (24h)',
          noDeliveredYet: 'Todavía no tenés pedidos entregados en las últimas 24h.',
          deliveredBadge: 'Entregado',
          settledBadge: 'Rendido',
          unsettledCashBadge: 'A rendir',
          orderTotal: 'Total pedido',
          earningLbl: 'Ganancia',
          commissionSalary: 'Comisión: A sueldo',
          totalDeliveredLbl: 'Total entregado',
          readErrTitle: 'No se pudieron leer los pedidos de delivery',
          preparingInKitchen: '🍳 Preparándose en cocina...',
          waitingDeliveryProc: '⏳ Esperando que Delivery procese',
          payCash: 'Efectivo',
          payCard: 'Tarjeta',
          payTransfer: 'Transferencia',
          customerFallback: 'Cliente',
        };

  const getStatusBadge = (status) => {
    if (status === 'confirmed') {
      return <span className="px-2 py-1 text-xs font-bold rounded-full bg-slate-100 text-slate-700">{t('status_confirmed') || 'Confirmado'}</span>;
    }
    if (status === 'preparing') {
      return <span className="px-2 py-1 text-xs font-bold rounded-full bg-orange-100 text-orange-700">{t('status_preparing') || 'En Cocina'}</span>;
    }
    if (status === 'ready_for_packing') {
      return <span className="px-2 py-1 text-xs font-bold rounded-full bg-amber-100 text-amber-700"><PackageCheck className="w-3 h-3 inline mr-1" />{t('driver_ready_pickup') || 'Listo para Retirar'}</span>;
    }
    if (status === 'out_for_delivery') {
      return <span className="px-2 py-1 text-xs font-bold rounded-full bg-blue-100 text-blue-700">{t('driver_on_way')}</span>;
    }
    return null;
  };

  const getPaymentBadge = (method) => {
    const icons = {
      cash: <Banknote className="w-3 h-3" />,
      card: <CreditCard className="w-3 h-3" />,
      transfer: <CreditCard className="w-3 h-3" />,
      mercadopago: <CreditCard className="w-3 h-3" />,
    };
    const labels = {
      cash: dl.payCash,
      card: dl.payCard,
      transfer: dl.payTransfer,
      mercadopago: 'Mercado Pago',
    };
    return (
      <span className="px-2 py-1 text-xs font-medium rounded-full bg-slate-100 text-slate-600 flex items-center gap-1">
        {icons[method] || <CreditCard className="w-3 h-3" />}
        {labels[method] || method || 'N/A'}
      </span>
    );
  };

  const parseItems = (items) => {
    if (!items) return [];
    if (Array.isArray(items)) return items;
    try { return JSON.parse(items); } catch { return []; }
  };

  return (
    <div className={embedded ? 'space-y-6' : 'max-w-7xl mx-auto space-y-6 pb-20 md:pb-10'}>
      {!embedded && <StaffPushBar role="driver" restaurantId={restaurant?.id} />}
      {/* Header */}
      {embedded ? (
        <div className="flex flex-wrap justify-between items-center bg-white border border-white/80 p-4 rounded-2xl surface-satin gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center">
              <Bike className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">{t('driver_panel')}</h2>
              <p className="text-xs text-slate-500">{t('driver_desc')}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowDriversDlg(true)}
              className="gap-1.5"
            >
              <Bike className="w-4 h-4" />
              <span>{dl.driversBtn}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => refreshAll({ manual: true })}
              disabled={isRefreshing}
              className="gap-1.5"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{t('refresh') || 'Actualizar'}</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-white border border-white/80 p-4 sm:p-6 rounded-3xl surface-satin gap-4">
          <div className="flex items-center gap-4">
            <RestaurantLogo logoUrl={restaurant?.logo_url} name={restaurant?.name} className="w-14 h-14 sm:w-16 sm:h-16" textClass="text-2xl" />
            <div>
              <h1 className="text-xl sm:text-3xl font-extrabold text-slate-900">{t('driver_panel')}</h1>
              <p className="text-slate-500 text-xs sm:text-sm">{restaurant?.name}</p>
            </div>
            <div className="flex flex-col items-center pl-3 border-l border-slate-200">
              <img src={`${import.meta.env.BASE_URL}icons/icon-192x192.png`} alt="Alas Delivery" className="w-7 h-7 rounded-full object-cover border border-slate-100" />
              <span className="text-[8px] font-bold text-orange-600 uppercase tracking-widest mt-0.5">Alas Delivery</span>
            </div>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => refreshAll({ manual: true })}
              disabled={isRefreshing}
              className="gap-1.5"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{t('refresh') || 'Actualizar'}</span>
            </Button>
            <Button
              variant="ghost"
              onClick={handleLogout}
              className="justify-start sm:justify-center text-red-600 hover:bg-red-50"
            >
              <LogOut className="w-5 h-5 mr-2 sm:mr-0" />
              <span className="sm:hidden">{t('logout')}</span>
            </Button>
          </div>
        </div>
      )}

      {/* Selector de repartidor */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-sm font-semibold text-slate-700">
          {lang === 'pt' ? 'Quem está entregando?' : lang === 'en' ? 'Who is delivering?' : '¿Quién reparte?'}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {drivers.length > 0 ? (
            drivers.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => updateDriverName(driverName === d.name ? '' : d.name)}
                className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
                  driverName === d.name
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {d.name}
              </button>
            ))
          ) : (
            <input
              type="text"
              value={driverName}
              maxLength={60}
              onChange={(e) => updateDriverName(e.target.value)}
              placeholder={lang === 'pt' ? 'Seu nome (opcional)' : lang === 'en' ? 'Your name (optional)' : 'Tu nombre (opcional)'}
              className="px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-900 bg-white sm:w-64"
            />
          )}
          {cleanDrv && (
            <button
              type="button"
              onClick={() => setOnlyMyOrders(v => !v)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                onlyMyOrders
                  ? 'bg-purple-600 text-white border-purple-600'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {dl.myOrdersLabel} ({visibleOrders.length + myDeliveredOrders.length})
            </button>
          )}
        </div>
      </div>

      {/* Error banner if Supabase query fails (e.g. RLS permission denied) */}
      {fetchError && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start gap-3 text-red-800">
          <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="flex-1 text-sm">
            <p className="font-bold">{dl.readErrTitle}</p>
            <p className="text-xs text-red-700 mt-0.5">{fetchError}</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => refreshAll({ manual: true })}>
            {t('refresh') || 'Reintentar'}
          </Button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white p-4 sm:p-5 rounded-2xl surface-satin border border-amber-200/80">
          <div className="flex items-center gap-2 text-amber-600 mb-1.5">
            <Package className="w-5 h-5 shrink-0" />
            <span className="text-xs sm:text-sm font-semibold truncate">{t('driver_ready_pickup')}</span>
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 tabular-nums">{readyOrders.length}</p>
        </div>
        <div className="bg-white p-4 sm:p-5 rounded-2xl surface-satin border border-sky-200/80">
          <div className="flex items-center gap-2 text-sky-600 mb-1.5">
            <Clock className="w-5 h-5 shrink-0" />
            <span className="text-xs sm:text-sm font-semibold truncate">{t('driver_on_way')}</span>
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 tabular-nums">{onWayOrders.length}</p>
        </div>
        <div className="bg-white p-4 sm:p-5 rounded-2xl surface-satin border border-emerald-200/80">
          <div className="flex items-center gap-2 text-emerald-600 mb-1.5">
            <Banknote className="w-5 h-5 shrink-0" />
            <span className="text-xs sm:text-sm font-semibold truncate">
              {lang === 'pt' ? 'Dinheiro p/ acertar' : lang === 'en' ? 'Cash to settle' : 'Efectivo a rendir'}
            </span>
          </div>
          <p className="text-xl sm:text-3xl font-extrabold text-emerald-700 tabular-nums">${myCashTotal.toFixed(2)}</p>
          <p className="text-[11px] text-slate-400">{myCashOrders.length} {lang === 'en' ? 'orders' : 'pedidos'}</p>
        </div>
        <div className="bg-white p-4 sm:p-5 rounded-2xl surface-satin border border-indigo-200/80">
          <div className="flex items-center gap-2 text-indigo-600 mb-1.5">
            <Wallet className="w-5 h-5 shrink-0" />
            <span className="text-xs sm:text-sm font-semibold truncate">{dl.commissionLbl}</span>
          </div>
          {!cleanDrv ? (
            <>
              <p className="text-xl sm:text-2xl font-extrabold text-slate-400">—</p>
              <p className="text-[11px] text-slate-400">{dl.pickDriverHint}</p>
            </>
          ) : payConfig.mode === 'salary' ? (
            <>
              <p className="text-xl sm:text-2xl font-extrabold text-indigo-700">{dl.salaried}</p>
              <p className="text-[11px] text-slate-400">{myDeliveredOrders.length} {dl.deliveredCount}</p>
            </>
          ) : (
            <>
              <p className="text-xl sm:text-3xl font-extrabold text-indigo-700 tabular-nums">${myCommissionTotal.toFixed(2)}</p>
              <p className="text-[11px] text-slate-500">
                {myDeliveredOrders.length} {dl.deliveredCount} · {payConfig.mode === 'percent' ? `${payConfig.value}%` : `$${payConfig.value.toFixed(2)} ${dl.eachOrder}`}
              </p>
            </>
          )}
        </div>
      </div>

      {/* Orders */}
      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-8 h-8 animate-spin text-emerald-500" />
        </div>
      ) : visibleOrders.length === 0 ? (
        onlyMyOrders && cleanDrv && myDeliveredOrders.length > 0 ? (
          <div className="bg-white/90 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-500 flex items-center gap-2">
            <Bike className="w-4 h-4 text-slate-400 shrink-0" />
            <span>{dl.noPendingActive}</span>
          </div>
        ) : (
          <div className="bg-white rounded-2xl shadow-sm p-12 text-center">
            <Bike className="w-16 h-16 text-slate-300 mx-auto mb-4" />
            <h3 className="text-lg font-bold text-slate-900 mb-2">{t('driver_no_orders')}</h3>
            <p className="text-slate-500 text-sm">{t('driver_no_orders_desc')}</p>
          </div>
        )
      ) : (
        <div className="grid gap-4">
          {visibleOrders.map(order => {
            const customer = getCustomer(order);
            const items = parseItems(order.items);
            const address = customer.address;

            return (
              <div key={order.id} className="bg-white rounded-2xl shadow-sm p-4 sm:p-6 space-y-4">
                {/* Order Header */}
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">#{order.id?.slice(-6)}</span>
                    {getStatusBadge(order.status)}
                    {order.driver_name && (
                      <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-purple-100 text-purple-700">
                        🏍️ {order.driver_name}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {getPaymentBadge(order.payment_method)}
                    <span className="text-xs text-slate-400">{formatTime(order.created_at)}</span>
                  </div>
                </div>

                {/* Customer Info */}
                <div className="bg-slate-50 rounded-xl p-3 space-y-2">
                  <div className="flex items-center gap-2 text-slate-700">
                    <span className="font-medium text-sm">{customer.name || dl.customerFallback}</span>
                  </div>
                  {customer.phone && (
                    <a href={`tel:${customer.phone}`} className="flex items-center gap-2 text-blue-600 text-sm hover:underline">
                      <Phone className="w-4 h-4" />
                      {customer.phone}
                    </a>
                  )}
                  {address && (
                    <div className="flex items-center gap-2 text-slate-600 text-sm">
                      <MapPin className="w-4 h-4" />
                      {address}
                    </div>
                  )}
                </div>

                {/* Items */}
                {items.length > 0 && (
                  <div className="space-y-1">
                    {items.map((item, idx) => (
                      <div key={idx} className="flex justify-between text-sm text-slate-600">
                        <span>{item.quantity || item.qty || 1}x {item.name || item.product_name || 'Item'}</span>
                        <span className="text-slate-400">${((item.price || 0) * (item.quantity || item.qty || 1)).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Total */}
                <div className="flex justify-between items-center border-t pt-3">
                  <span className="font-bold text-slate-900">Total</span>
                  <span className="text-lg font-bold text-emerald-600">${Number(order.total_amount || 0).toFixed(2)}</span>
                </div>

                {/* Notes */}
                {order.delivery_notes && (
                  <div className="bg-yellow-50 border border-yellow-100 rounded-lg p-3 text-sm text-yellow-800">
                    📝 {order.delivery_notes}
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex gap-2 flex-wrap">
                  {address && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openGoogleMaps(address)}
                      className="flex-1 min-w-[120px] gap-2 text-blue-600 border-blue-200 hover:bg-blue-50"
                    >
                      <MapPin className="w-4 h-4" />
                      Google Maps
                    </Button>
                  )}
                  {customer.phone && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => window.open(`tel:${customer.phone}`)}
                      className="flex-1 min-w-[120px] gap-2 text-green-600 border-green-200 hover:bg-green-50"
                    >
                      <Phone className="w-4 h-4" />
                      {t('call') || 'Llamar'}
                    </Button>
                  )}
                  {order.status === 'ready_for_packing' && (
                    <Button
                      size="sm"
                      onClick={() => markAsPickedUp(order)}
                      className="flex-1 min-w-[120px] gap-2 bg-blue-600 hover:bg-blue-700 text-white"
                    >
                      <Package className="w-4 h-4" />
                      {t('driver_pick_up') || 'Recoger Pedido'}
                    </Button>
                  )}
                  {order.status === 'out_for_delivery' && (
                    <Button
                      size="sm"
                      onClick={() => markAsDelivered(order)}
                      className="flex-1 min-w-[120px] gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      <CheckCircle className="w-4 h-4" />
                      {t('delivered') || 'Entregado'}
                    </Button>
                  )}
                  {['confirmed', 'preparing'].includes(order.status) && (
                    <div className="flex-1 min-w-[160px] flex items-center justify-center px-3 py-2 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold">
                      {order.status === 'preparing' ? dl.preparingInKitchen : dl.waitingDeliveryProc}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pedidos entregados por el conductor y ganancia/comisión */}
      {cleanDrv && (onlyMyOrders || myDeliveredOrders.length > 0) && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                <CheckCircle className="w-5 h-5 text-emerald-600" />
                <span>{dl.myDeliveredTitle}</span>
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">{myDeliveredOrders.length}</span>
              </h3>
              {myDeliveredOrders.length > 0 && (
                <p className="text-xs text-slate-500 mt-0.5">
                  {dl.totalDeliveredLbl}: <span className="font-semibold text-slate-700 tabular-nums">${myDeliveredSalesTotal.toFixed(2)}</span>
                </p>
              )}
            </div>
            <span className={`px-3 py-1.5 rounded-full text-xs sm:text-sm font-bold ${
              payConfig.mode === 'salary'
                ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            }`}>
              {payConfig.mode === 'salary'
                ? dl.commissionSalary
                : `${dl.commissionLbl}: $${myCommissionTotal.toFixed(2)}`}
            </span>
          </div>

          {myDeliveredOrders.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-4">{dl.noDeliveredYet}</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {myDeliveredOrders.map((order) => {
                const customer = getCustomer(order);
                const earning = calcOrderDriverEarning(selectedDriver, order.total_amount);
                const isCash = (order.payment_method || 'cash') === 'cash';
                return (
                  <div key={order.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">#{order.id?.slice(-6)}</span>
                        <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-emerald-100 text-emerald-700">{dl.deliveredBadge}</span>
                        {getPaymentBadge(order.payment_method)}
                        {isCash && (
                          <span className={`px-2 py-0.5 text-[11px] font-semibold rounded-full ${
                            order.driver_settlement_id ? 'bg-slate-100 text-slate-600' : 'bg-amber-100 text-amber-800'
                          }`}>
                            {order.driver_settlement_id ? dl.settledBadge : dl.unsettledCashBadge}
                          </span>
                        )}
                        <span className="text-xs text-slate-400">{formatTime(order.delivered_at || order.created_at)}</span>
                      </div>
                      <p className="text-sm text-slate-700 truncate">
                        {customer.name || dl.customerFallback}{customer.address ? <span className="text-slate-400"> · {customer.address}</span> : ''}
                      </p>
                    </div>
                    <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0">
                      <span className="text-xs text-slate-500">
                        {dl.orderTotal}: <strong className="text-slate-800 tabular-nums">${Number(order.total_amount || 0).toFixed(2)}</strong>
                      </span>
                      {payConfig.mode === 'salary' ? (
                        <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700">
                          {dl.commissionSalary}
                        </span>
                      ) : (
                        <span className="text-sm font-extrabold text-emerald-700 tabular-nums">
                          {dl.earningLbl}{payConfig.mode === 'percent' ? ` (${payConfig.value}%)` : ''}: +${earning.toFixed(2)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {embedded && (
        <DriversManagerDialog
          open={showDriversDlg}
          onClose={() => setShowDriversDlg(false)}
          rid={restaurant?.id}
          onChanged={refreshAll}
        />
      )}
    </div>
  );
};

export default DriverPanel;
