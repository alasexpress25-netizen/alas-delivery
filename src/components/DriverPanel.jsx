import React, { useState, useEffect, useCallback, useRef } from 'react';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import StaffPushBar from '@/components/StaffPushBar';
import { logoutPush } from '@/lib/onesignal';
import { Bike, LogOut, MapPin, Phone, CheckCircle, Package, Clock, CreditCard, Banknote, Loader2, PackageCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import RestaurantLogo from '@/components/RestaurantLogo';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';

const DriverPanel = ({ onLogout, restaurant }) => {
  const handleLogout = async () => { await logoutPush(); onLogout?.(); };
  const { toast } = useToast();
  const { t, formatTime } = useSettings();
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const lastFetchRef = useRef(Date.now());

  // Fetch customers
  const fetchCustomers = useCallback(async () => {
    if (!restaurant) return;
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
  }, [restaurant]);

  // Fetch orders (only ready_for_pickup and out_for_delivery from last 24h)
  const fetchOrders = useCallback(async () => {
    if (!restaurant) return;
    setIsLoading(true);
    try {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data, error } = await supabase
        .from('delivery_orders')
        .select('*')
        .eq('restaurant_id', restaurant.id)
        .in('status', ['ready_for_packing', 'out_for_delivery'])
        .gte('created_at', since)
        .order('created_at', { ascending: false });
      if (error) throw error;
      // Solo mostrar pedidos de delivery, NO retiro en local (takeaway)
      const deliveryOnly = (data || []).filter(o => 
        !o.order_mode?.includes('takeaway')
      );
      setOrders(deliveryOnly);
    } catch (err) {
      console.error('Error fetching orders:', err);
    } finally {
      setIsLoading(false);
      lastFetchRef.current = Date.now();
    }
  }, [restaurant]);

  // Si se corta internet o el equipo despierta, recarga los pedidos
  useReconnectRefresh(fetchOrders);

  // Realtime subscription
  useEffect(() => {
    if (!restaurant) return;
    fetchCustomers();
    fetchOrders();

    // Sin filtro server-side para garantizar recepción de eventos RT
    const channel = supabase
      .channel(`driver_orders_${restaurant.id}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'delivery_orders' },
        (payload) => {
          // Filtrado client-side por restaurant_id
          const row = payload.new || payload.old;
          if (row && row.restaurant_id !== restaurant.id) return;
          console.log('[Driver RT] delivery_orders change:', payload.eventType, row?.id?.slice(0,8));
          fetchOrders();
        }
      )
      .subscribe(reconnectHandler(() => { fetchOrders(); fetchCustomers(); }, (status) => {
        console.log('[Driver RT] channel:', status);
      }));

    return () => { supabase.removeChannel(channel); };
  }, [restaurant, fetchOrders, fetchCustomers]);

  // Polling de respaldo cada 15s
  useEffect(() => {
    if (!restaurant) return;
    const interval = setInterval(() => {
      console.log('[Driver] Polling refresh...');
      fetchOrders();
    }, 15000);
    return () => clearInterval(interval);
  }, [restaurant, fetchOrders]);

  // Refetch al volver a primer plano
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchRef.current > 5000) {
        fetchOrders();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [fetchOrders]);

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

  const getCustomer = (customerId) => {
    return customers.find(c => c.id === customerId) || {};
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
      const { error } = await supabase
        .from('delivery_orders')
        .update({ status: 'out_for_delivery' })
        .eq('id', order.id);

      if (error) throw error;

      setOrders(prev => prev.map(o => o.id === order.id ? { ...o, status: 'out_for_delivery' } : o));
      toast({ title: '🚀', description: t('driver_picked_up') || 'Pedido recogido, en camino' });
    } catch (err) {
      console.error('Error marking picked up:', err);
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    }
  };

  const markAsDelivered = async (order) => {
    try {
      const { error } = await supabase
        .from('delivery_orders')
        .update({ status: 'delivered' })
        .eq('id', order.id);
      if (error) throw error;

      toast({ title: '✅ ' + t('driver_marked_delivered') });

      // El aviso push al cliente lo envia la base de datos (trigger) al cambiar el estado.
    } catch (err) {
      console.error('Error marking as delivered:', err);
      toast({ variant: 'destructive', title: t('error'), description: err.message });
    }
  };

  const readyOrders = orders.filter(o => o.status === 'ready_for_packing');
  const onWayOrders = orders.filter(o => o.status === 'out_for_delivery');

  const getStatusBadge = (status) => {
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
    return (
      <span className="px-2 py-1 text-xs font-medium rounded-full bg-slate-100 text-slate-600 flex items-center gap-1">
        {icons[method] || <CreditCard className="w-3 h-3" />}
        {method || 'N/A'}
      </span>
    );
  };

  const parseItems = (items) => {
    if (!items) return [];
    if (Array.isArray(items)) return items;
    try { return JSON.parse(items); } catch { return []; }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-20 md:pb-10">
      <StaffPushBar role="driver" restaurantId={restaurant?.id} />
      {/* Header */}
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
        <Button
          variant="ghost"
          onClick={handleLogout}
          className="justify-start sm:justify-center text-red-600 hover:bg-red-50 w-full sm:w-auto"
        >
          <LogOut className="w-5 h-5 mr-2 sm:mr-0" />
          <span className="sm:hidden">{t('logout')}</span>
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-white p-5 rounded-2xl surface-satin border border-amber-200/80">
          <div className="flex items-center gap-2 text-amber-600 mb-1.5">
            <Package className="w-5 h-5" />
            <span className="text-sm font-semibold">{t('driver_ready_pickup')}</span>
          </div>
          <p className="text-3xl font-extrabold text-slate-900 tabular-nums">{readyOrders.length}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl surface-satin border border-sky-200/80">
          <div className="flex items-center gap-2 text-sky-600 mb-1.5">
            <Clock className="w-5 h-5" />
            <span className="text-sm font-semibold">{t('driver_on_way')}</span>
          </div>
          <p className="text-3xl font-extrabold text-slate-900 tabular-nums">{onWayOrders.length}</p>
        </div>
      </div>

      {/* Orders */}
      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-8 h-8 animate-spin text-emerald-500" />
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-white rounded-2xl shadow-sm p-12 text-center">
          <Bike className="w-16 h-16 text-slate-300 mx-auto mb-4" />
          <h3 className="text-lg font-bold text-slate-900 mb-2">{t('driver_no_orders')}</h3>
          <p className="text-slate-500 text-sm">{t('driver_no_orders_desc')}</p>
        </div>
      ) : (
        <div className="grid gap-4">
          {orders.map(order => {
            const customer = getCustomer(order.customer_id);
            const items = parseItems(order.items);
            const address = order.delivery_address || customer.address || '';

            return (
              <div key={order.id} className="bg-white rounded-2xl shadow-sm p-4 sm:p-6 space-y-4">
                {/* Order Header */}
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">#{order.id?.slice(-6)}</span>
                    {getStatusBadge(order.status)}
                  </div>
                  <div className="flex items-center gap-2">
                    {getPaymentBadge(order.payment_method)}
                    <span className="text-xs text-slate-400">{formatTime(order.created_at)}</span>
                  </div>
                </div>

                {/* Customer Info */}
                <div className="bg-slate-50 rounded-xl p-3 space-y-2">
                  <div className="flex items-center gap-2 text-slate-700">
                    <span className="font-medium text-sm">{customer.name || 'Cliente'}</span>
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
                  {order.status === 'ready_for_packing' ? (
                    <Button
                      size="sm"
                      onClick={() => markAsPickedUp(order)}
                      className="flex-1 min-w-[120px] gap-2 bg-blue-600 hover:bg-blue-700 text-white"
                    >
                      <Package className="w-4 h-4" />
                      {t('driver_pick_up') || 'Recoger Pedido'}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      onClick={() => markAsDelivered(order)}
                      className="flex-1 min-w-[120px] gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      <CheckCircle className="w-4 h-4" />
                      {t('delivered') || 'Entregado'}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default DriverPanel;
