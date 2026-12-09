import React, { useState, useEffect, useCallback, useRef } from 'react';
import SoldOutButton from '@/components/SoldOutButton';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import StaffPushBar from '@/components/StaffPushBar';
import { logoutPush } from '@/lib/onesignal';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import RestaurantLogo from '@/components/RestaurantLogo';
import { useSettings } from '@/contexts/SettingsContext';
import { ChefHat, CheckCircle2, Flame, LogOut, Coffee, AlertCircle, Timer, Volume2, VolumeX, XCircle, RefreshCw, Printer } from 'lucide-react';
import { useKitchenVoice } from '@/hooks/useKitchenVoice';
import { useToast } from '@/components/ui/use-toast';
import { motion, AnimatePresence } from 'framer-motion';
import PrintTicketDialog, { PrintWidthToggle } from '@/components/PrintTicketDialog';
import { usePrintT } from '@/lib/printI18n';
import { getSavedPrintWidth } from '@/lib/printThermal';

const KITCHEN_EXTRA_I18N = {
  es: {
    cancelled_tab: 'Cancelados',
    no_cancelled: 'No hay pedidos cancelados',
    cancelled_banner: 'Pedido cancelado — no preparar',
    start_preparing: 'Empezar a preparar',
    time_left: 'Tiempo restante',
    refresh: 'Actualizar',
    preparing_toast: 'Preparando',
    est_time: 'Tiempo estimado',
    takeaway_badge: '🏪 Retiro',
    late_badge: 'ATRASADO',
    packing_title: 'Pedido en Embalaje',
    packing_desc: 'Cocina terminó su parte. El pedido está listo para ser embalado.',
    client_notified_title: '🔔 Cliente notificado',
    client_notified_desc: 'Se envió la notificación al cliente.',
    cancelled_toast: '❌ Pedido cancelado',
    do_not_prepare: 'no lo prepares',
    do_not_prepare_cap: 'No lo prepares',
    table_lbl: 'Mesa',
  },
  pt: {
    cancelled_tab: 'Cancelados',
    no_cancelled: 'Não há pedidos cancelados',
    cancelled_banner: 'Pedido cancelado — não preparar',
    start_preparing: 'Começar a preparar',
    time_left: 'Tempo restante',
    refresh: 'Atualizar',
    preparing_toast: 'Preparando',
    est_time: 'Tempo estimado',
    takeaway_badge: '🏪 Retirada',
    late_badge: 'ATRASADO',
    packing_title: 'Pedido na Embalagem',
    packing_desc: 'A cozinha terminou sua parte. O pedido está pronto para embalar.',
    client_notified_title: '🔔 Cliente notificado',
    client_notified_desc: 'Notificação enviada ao cliente.',
    cancelled_toast: '❌ Pedido cancelado',
    do_not_prepare: 'não prepare',
    do_not_prepare_cap: 'Não prepare',
    table_lbl: 'Mesa',
  },
  en: {
    cancelled_tab: 'Cancelled',
    no_cancelled: 'No cancelled orders',
    cancelled_banner: 'Order cancelled — do not prepare',
    start_preparing: 'Start preparing',
    time_left: 'Time remaining',
    refresh: 'Refresh',
    preparing_toast: 'Preparing',
    est_time: 'Estimated time',
    takeaway_badge: '🏪 Pickup',
    late_badge: 'LATE',
    packing_title: 'Order in Packing',
    packing_desc: 'Kitchen finished. The order is ready to be packed.',
    client_notified_title: '🔔 Customer notified',
    client_notified_desc: 'Notification sent to customer.',
    cancelled_toast: '❌ Order cancelled',
    do_not_prepare: 'do not prepare',
    do_not_prepare_cap: 'Do not prepare',
    table_lbl: 'Table',
  },
};


// Solo órdenes con al menos un item de categoría "cocina" o assigned_to "Cocina"
const isKitchenOrder = (order) =>
  Array.isArray(order.items) && order.items.some(item => {
    const assignedTo = item.assigned_to || item.category || '';
    return assignedTo.toLowerCase() === 'cocina' || assignedTo.toLowerCase() === 'kitchen';
  });

// Un pedido cancelado (por el cliente, el local o la caja) deja de prepararse
const isCancelledOrder = (o) => o.status === 'cancelled' || o.kitchen_status === 'cancelled';

const KitchenPanel = ({ onLogout, restaurant, embedded = false }) => {
  const handleLogout = async () => { await logoutPush(); onLogout?.(); };
  const { t, lang, setScope, getBusinessDayStart, formatTime } = useSettings();
  const kt = KITCHEN_EXTRA_I18N[lang] || KITCHEN_EXTRA_I18N.es;
  const pt = usePrintT();
  const { toast } = useToast();
  const [orders, setOrders] = useState([]);
  const [view, setView] = useState('todo'); // todo, done
  const [printDoc, setPrintDoc] = useState(null);
  const [printWidth, setPrintWidth] = useState(getSavedPrintWidth);
  const { voiceEnabled, toggleVoice, announceNewOrder, dictateOrder } = useKitchenVoice();
  const lastFetchRef = useRef(Date.now());
  // Para avisar a cocina cuando un pedido se cancela (la primera carga no avisa)
  const knownCancelledRef = useRef(new Set());
  const cancelInitRef = useRef(false);

  useEffect(() => {
    if (!embedded) setScope('kitchen');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embedded]);

  const fetchOrders = useCallback(async () => {
    if (!restaurant) return;
    try {
      const businessDayStart = getBusinessDayStart();
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .eq('restaurant_id', restaurant.id) // STRICT MULTI-TENANT FILTER
        .gte('created_at', businessDayStart)
        .order('created_at', { ascending: true }); // Oldest first for kitchen

      if (error) throw error;
      if (data) {
        // Filtramos pedidos que tengan ítems válidos
        const validOrders = data.filter(o => Array.isArray(o.items) && o.items.length > 0);
        
        // Para pedidos delivery, obtener order_mode de delivery_orders
        const deliveryIds = validOrders
          .filter(o => o.source === 'delivery' && o.delivery_id)
          .map(o => o.delivery_id);
        
        let deliveryModes = {};
        if (deliveryIds.length > 0) {
          const { data: deliveryData } = await supabase
            .from('delivery_orders')
            .select('id, order_mode, order_source, preparing_started_at, estimated_ready_at')
            .in('id', deliveryIds);
          if (deliveryData) {
            deliveryData.forEach(d => {
              deliveryModes[d.id] = {
                order_mode: d.order_mode,
                order_source: d.order_source,
                preparing_started_at: d.preparing_started_at,
                estimated_ready_at: d.estimated_ready_at,
              };
            });
          }
        }
        
        // Enriquecer pedidos con order_mode
        const enrichedOrders = validOrders.map(o => {
          if (o.delivery_id && deliveryModes[o.delivery_id]) {
            return { ...o, ...deliveryModes[o.delivery_id] };
          }
          return o;
        });
        
        // Deduplicate: if multiple orders share the same delivery_id, keep only the oldest one.
        // This prevents showing duplicate kitchen cards when bot + admin both created an order.
        const seenDeliveryIds = new Set();
        const deduplicatedOrders = enrichedOrders.filter(o => {
          if (!o.delivery_id) return true; // non-delivery orders always pass
          if (seenDeliveryIds.has(o.delivery_id)) return false; // duplicate
          seenDeliveryIds.add(o.delivery_id);
          return true;
        });
        
        setOrders(deduplicatedOrders);

        // Aviso de pedido cancelado: sonido + mensaje para que cocina frene lo que está haciendo
        const cancelledNow = deduplicatedOrders.filter(o => isCancelledOrder(o) && isKitchenOrder(o));
        if (cancelInitRef.current) {
          const fresh = cancelledNow.filter(o => !knownCancelledRef.current.has(o.id));
          if (fresh.length > 0) {
            try { new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3').play().catch(() => {}); } catch (e) {}
            fresh.forEach(o => toast({
              title: `${kt.cancelled_toast} #${o.table_number}`,
              description: o.group_name ? `${o.group_name} — ${kt.do_not_prepare}` : kt.do_not_prepare_cap,
              className: 'bg-red-600 text-white border-none',
            }));
          }
        }
        cancelledNow.forEach(o => knownCancelledRef.current.add(o.id));
        cancelInitRef.current = true;
      }
      lastFetchRef.current = Date.now();
    } catch (e) {
      console.error("Error fetching kitchen orders:", e);
    }
  }, [restaurant, getBusinessDayStart, toast, kt.cancelled_toast, kt.do_not_prepare, kt.do_not_prepare_cap]);

  const playNotificationSound = () => {
    try {
      const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3');
      audio.play().catch(e => console.log('Audio play failed', e));
    } catch (e) {}
  };

  // Si se corta internet o el equipo despierta, recarga los pedidos
  useReconnectRefresh(fetchOrders);

  useEffect(() => {
    if (!restaurant) return;
    fetchOrders();

    // Canal de orders filtrado en el servidor por local (no recibe eventos de otros locales).
    // Se mantiene el chequeo en el cliente como segunda barrera; el polling de respaldo cubre los DELETE.
    const ordersChannel = supabase
      .channel(`kitchen_orders_${restaurant.id}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: `restaurant_id=eq.${restaurant.id}` },
        (payload) => {
          // Filtrado client-side por restaurant_id
          const row = payload.new || payload.old;
          if (row && row.restaurant_id !== restaurant.id) return;
          console.log('[Kitchen RT] orders change:', payload.eventType, row?.id?.slice(0,8));
          fetchOrders();
          if (payload.eventType === 'INSERT') {
            playNotificationSound();
            const orderNum = payload.new.table_number || (payload.new.id ? payload.new.id.slice(0, 6).toUpperCase() : '');
            announceNewOrder(orderNum);
            toast({
              title: t('new_order_alert'),
              description: `${kt.table_lbl} ${payload.new.table_number}`,
              className: "bg-orange-500 text-white border-none"
            });
          }
        }
      )
      .subscribe(reconnectHandler(fetchOrders, (status) => {
        console.log('[Kitchen RT] orders channel:', status);
      }));

    // Canal de delivery_orders filtrado en el servidor por local
    const deliveryChannel = supabase
      .channel(`kitchen_delivery_${restaurant.id}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'delivery_orders', filter: `restaurant_id=eq.${restaurant.id}` },
        (payload) => {
          const row = payload.new || payload.old;
          if (row && row.restaurant_id !== restaurant.id) return;
          console.log('[Kitchen RT] delivery_orders change:', payload.eventType, row?.id?.slice(0,8));
          fetchOrders();
          if (payload.eventType === 'INSERT') {
            playNotificationSound();
          }
        }
      )
      .subscribe(reconnectHandler(fetchOrders, (status) => {
        console.log('[Kitchen RT] delivery channel:', status);
      }));

    return () => {
      supabase.removeChannel(ordersChannel);
      supabase.removeChannel(deliveryChannel);
    };
  }, [restaurant, fetchOrders, announceNewOrder, toast, t]);

  // Polling de respaldo cada 15s
  useEffect(() => {
    if (!restaurant) return;
    const interval = setInterval(() => {
      console.log('[Kitchen] Polling refresh...');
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

  // Wake Lock (mantener pantalla encendida para panel de cocina; AdminPanel ya lo gestiona si está embebido)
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

  const updateOrderStatus = async (orderId, newStatus) => {
    if (!restaurant) return;
    const order = orders.find(o => o.id === orderId);
    const isQuickSale = order && (order.source === 'quick_sale' || String(order.table_number || '').toUpperCase() === 'MOSTRADOR');
    const orderPatch = newStatus === 'ready' && isQuickSale
      ? { kitchen_status: newStatus, status: 'delivered' }
      : { kitchen_status: newStatus };

    const { error } = await supabase
      .from('orders')
      .update(orderPatch)
      .eq('id', orderId)
      .neq('status', 'cancelled');

    if (!error) {
      if (newStatus === 'ready') {
        if (order) {
          // 1. Notificar a mozos/admin
          await supabase.from('notifications').insert({
            restaurant_id: restaurant.id,
            table_number: order.table_number,
            type: 'notif_order_ready',
            message: `Pedido Listo Mesa ${order.table_number}`,
            status: 'sent',
            group_name: order.group_name || 'Kitchen',
            waiter_id: order.waiter_id || null
          });

          // 2. Si es un delivery, actualizar automáticamente su estado a "Embalando" (ready_for_packing)
          if (order.source === 'delivery' && order.delivery_id) {
            const { error: deliveryError } = await supabase
              .from('delivery_orders')
              .update({ status: 'ready_for_packing' })
              .eq('id', order.delivery_id)
              .neq('status', 'cancelled');
            
            if (deliveryError) {
              console.error('Error al actualizar estado del delivery:', deliveryError);
            } else {
              toast({ title: kt.packing_title, description: kt.packing_desc });
            }

            // 3. Notify client via API (Tarea 4)
            notifyClientOrderReady(order);
          }
        }
      }
      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...orderPatch } : o));
    }
  };

  // Tarea 4: el aviso push al cliente lo dispara la base de datos (trigger) al pasar
  // delivery_orders a 'ready_for_packing'. Aqui solo se detiene el contador de preparacion.
  const notifyClientOrderReady = async (order) => {
    try {
      const { error } = await supabase
        .from('delivery_orders')
        .update({ preparing_started_at: null })
        .eq('id', order.delivery_id || order.id);
      if (error) throw error;
      toast({ title: kt.client_notified_title, description: kt.client_notified_desc });
    } catch (e) {
      console.warn('Error notifying client:', e);
    }
  };

  // Tarea 5: Start preparing with countdown
  const startPreparing = async (orderId, estimatedMinutes = 30) => {
    try {
      const order = orders.find(o => o.id === orderId);
      const deliveryId = order?.delivery_id;

      // Update local order to cooking
      await supabase
        .from('orders')
        .update({ kitchen_status: 'cooking' })
        .eq('id', orderId)
        .neq('status', 'cancelled');

      if (deliveryId) {
        const now = new Date();
        const startedAt = now.toISOString();
        const readyAt = new Date(now.getTime() + (estimatedMinutes || 30) * 60000).toISOString();
        const { error: dErr } = await supabase
          .from('delivery_orders')
          .update({ status: 'preparing', preparing_started_at: startedAt, estimated_ready_at: readyAt })
          .eq('id', deliveryId)
          .neq('status', 'cancelled');
        if (!dErr) {
          await supabase
            .from('orders')
            .update({ preparing_started_at: startedAt, estimated_ready_at: readyAt })
            .eq('delivery_id', deliveryId);
          setOrders(prev => prev.map(o => o.id === orderId ? {
            ...o,
            kitchen_status: 'cooking',
            preparing_started_at: startedAt,
            estimated_ready_at: readyAt,
          } : o));
          toast({ title: `🔥 ${kt.preparing_toast}`, description: `${kt.est_time}: ${estimatedMinutes} min` });
          return;
        }
        console.warn('Error actualizando delivery:', dErr);
      }

      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, kitchen_status: 'cooking' } : o));
    } catch (e) {
      console.warn('Error starting preparation:', e);
    }
  };

  if (!restaurant) {
    return (
      <div className="h-screen flex items-center justify-center text-white">
        <div className="flex items-center gap-2">
          <AlertCircle className="w-6 h-6 text-red-500" />
          <span>{t('loading_kitchen_data')}</span>
        </div>
      </div>
    );
  }

  // Solo órdenes con al menos un item de categoría "cocina" o assigned_to "Cocina"
  const onlyKitchenOrders = (orderArr) => orderArr.filter(isKitchenOrder);

  const todoOrders = onlyKitchenOrders(
    orders.filter(o => !isCancelledOrder(o) && (o.kitchen_status === 'pending' || o.kitchen_status === 'cooking'))
  );
  const doneOrders = onlyKitchenOrders(
    orders.filter(o => !isCancelledOrder(o) && (o.kitchen_status === 'ready' || o.kitchen_status === 'delivered'))
  );
  const cancelledOrders = onlyKitchenOrders(orders.filter(isCancelledOrder));

  const openKitchenPrint = (order, cocinaItems) => {
    const isDeliv = order.source === 'delivery' && order.delivery_id;
    const isTake = order.order_mode?.includes('takeaway');
    const channelLabel = isDeliv
      ? `${isTake ? pt('pickup_lbl') : pt('delivery_lbl')} #${order.table_number}`
      : String(order.table_number || '').toUpperCase() === 'MOSTRADOR'
        ? pt('counter_lbl')
        : `${pt('table_lbl')} #${order.table_number}`;
    setPrintDoc({
      kind: 'kitchen',
      restaurantName: restaurant?.name,
      channelLabel,
      date: order.created_at,
      customerName: order.customer_name || order.group_name,
      waiterName: order.waiter_name,
      items: cocinaItems,
    });
  };

  return (
    <div className={embedded
      ? 'bg-slate-900 text-slate-100 rounded-3xl p-4 sm:p-6 shadow-xl border border-slate-800 space-y-4'
      : 'min-h-screen bg-app-canvas text-slate-100 pb-20'
    }>
      {!embedded && <SoldOutButton restaurantId={restaurant?.id} />}
      {!embedded && <StaffPushBar role="kitchen" restaurantId={restaurant?.id} />}
      {/* Header */}
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-orange-500/15 border border-orange-500/30 flex items-center justify-center">
              <Flame className="w-5 h-5 text-orange-400" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold text-white">{t('kitchen_monitor')}</h2>
              <p className="text-xs text-slate-400">
                {todoOrders.length} {t('todo_orders')} · {doneOrders.length} {t('done_orders')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <PrintWidthToggle value={printWidth} onChange={setPrintWidth} />
            <Button
              variant="ghost"
              size="sm"
              onClick={fetchOrders}
              className="text-slate-300 hover:text-white hover:bg-slate-800 gap-1.5"
              title={kt.refresh}
            >
              <RefreshCw className="w-4 h-4" />
              <span className="hidden sm:inline">{kt.refresh}</span>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleVoice}
              className={`transition-all ${voiceEnabled ? 'text-green-400 hover:text-green-300 bg-green-900/30 hover:bg-green-900/50' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
              title={t('kitchen_voice_toggle')}
            >
              {voiceEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
            </Button>
          </div>
        </div>
      ) : (
        <div className="bg-slate-900/85 backdrop-blur-md p-4 shadow-[0_12px_32px_-10px_rgba(0,0,0,0.6)] border-b border-slate-800/90 flex justify-between items-center sticky top-0 z-10">
          <div className="flex items-center gap-3">
            <RestaurantLogo logoUrl={restaurant?.logo_url} name={restaurant?.name} className="w-14 h-14" textClass="text-2xl" ringClass="border-2 border-slate-700 shadow-lg" />
            <div>
              <h1 className="text-xl font-extrabold flex items-center gap-2 text-white">
                {t('kitchen_monitor')} <Flame className="w-5 h-5 text-orange-500" />
              </h1>
              <p className="text-xs text-slate-400">{restaurant?.name || 'Loading...'}</p>
            </div>
            <div className="flex flex-col items-center pl-3 border-l border-slate-700/80">
              <img src={`${import.meta.env.BASE_URL}icons/icon-192x192.png`} alt="Alas Delivery" className="w-7 h-7 rounded-full object-cover border border-slate-600" />
              <span className="text-[8px] font-bold text-orange-400 uppercase tracking-widest mt-0.5">Alas Delivery</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <PrintWidthToggle value={printWidth} onChange={setPrintWidth} />
            <Button
              variant="ghost"
              onClick={toggleVoice}
              className={`transition-all ${voiceEnabled ? 'text-green-400 hover:text-green-300 bg-green-900/30 hover:bg-green-900/50' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
              title={t('kitchen_voice_toggle')}
            >
              {voiceEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
            </Button>
            <Button variant="ghost" onClick={handleLogout} className="text-slate-400 hover:text-white hover:bg-slate-800">
              <LogOut className="w-5 h-5" />
            </Button>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className={`flex flex-wrap ${embedded ? 'py-1' : 'p-4'} gap-3 justify-center`}>
        <button
          onClick={() => setView('todo')}
          className={`px-6 py-2.5 rounded-2xl font-bold transition-all duration-150 flex items-center gap-2 tabular-nums ${view === 'todo' ? 'bg-gradient-to-b from-orange-500 to-orange-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_0_#9a3412,0_12px_24px_-6px_rgba(234,88,12,0.5)] -translate-y-[1px]' : 'bg-slate-800/90 text-slate-400 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_3px_0_#020617] hover:bg-slate-800 hover:text-slate-200 active:translate-y-[2px]'}`}
        >
          <ChefHat className="w-5 h-5" />
          {t('todo_orders')} ({todoOrders.length})
        </button>
        <button
          onClick={() => setView('done')}
          className={`px-6 py-2.5 rounded-2xl font-bold transition-all duration-150 flex items-center gap-2 tabular-nums ${view === 'done' ? 'bg-gradient-to-b from-emerald-500 to-emerald-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_0_#065f46,0_12px_24px_-6px_rgba(16,185,129,0.45)] -translate-y-[1px]' : 'bg-slate-800/90 text-slate-400 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_3px_0_#020617] hover:bg-slate-800 hover:text-slate-200 active:translate-y-[2px]'}`}
        >
          <CheckCircle2 className="w-5 h-5" />
          {t('done_orders')} ({doneOrders.length})
        </button>
        <button
          onClick={() => setView('cancelled')}
          className={`px-6 py-2.5 rounded-2xl font-bold transition-all duration-150 flex items-center gap-2 tabular-nums ${view === 'cancelled' ? 'bg-gradient-to-b from-red-500 to-red-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_0_#7f1d1d,0_12px_24px_-6px_rgba(239,68,68,0.5)] -translate-y-[1px]' : 'bg-slate-800/90 text-slate-400 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_3px_0_#020617] hover:bg-slate-800 hover:text-slate-200 active:translate-y-[2px]'}`}
        >
          <XCircle className="w-5 h-5" />
          {kt.cancelled_tab} ({cancelledOrders.length})
        </button>
      </div>

      {/* Grid */}
      <div className={`${embedded ? 'pt-2' : 'p-4'} grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4`}>
        <AnimatePresence>
          {view === 'todo' ? (
            todoOrders.length === 0 ? (
              <div className="col-span-full flex flex-col items-center justify-center py-20 text-slate-600">
                <Coffee className="w-16 h-16 mb-4 opacity-50" />
                <p className="text-xl font-medium">{t('all_clear')}</p>
              </div>
            ) : (
              todoOrders.map(order => (
                <OrderCard key={order.id} order={order} onUpdateStatus={updateOrderStatus} onStartPreparing={startPreparing} onPrint={openKitchenPrint} pt={pt} t={t} kt={kt} formatTime={formatTime} restaurant={restaurant} dictateOrder={dictateOrder} voiceEnabled={voiceEnabled} />
              ))
            )
          ) : view === 'cancelled' ? (
            cancelledOrders.length === 0 ? (
              <div className="col-span-full text-center py-20 text-slate-600">{kt.no_cancelled}</div>
            ) : (
              cancelledOrders.slice().reverse().map(order => (
                <OrderCard key={order.id} order={order} onUpdateStatus={updateOrderStatus} onStartPreparing={startPreparing} onPrint={openKitchenPrint} pt={pt} t={t} kt={kt} formatTime={formatTime} readonly cancelled restaurant={restaurant} />
              ))
            )
          ) : (
            doneOrders.length === 0 ? (
              <div className="col-span-full text-center py-20 text-slate-600">{t('no_deliveries')}</div>
            ) : (
              doneOrders.slice().reverse().map(order => (
                <OrderCard key={order.id} order={order} onUpdateStatus={updateOrderStatus} onStartPreparing={startPreparing} onPrint={openKitchenPrint} pt={pt} t={t} kt={kt} formatTime={formatTime} readonly restaurant={restaurant} />
              ))
            )
          )}
        </AnimatePresence>
      </div>
      <PrintTicketDialog doc={printDoc} open={Boolean(printDoc)} onClose={() => setPrintDoc(null)} />
    </div>
  );
};

const OrderCard = ({ order, onUpdateStatus, onStartPreparing, onPrint, pt, t, kt, formatTime, readonly, cancelled, restaurant, dictateOrder, voiceEnabled }) => {
  const elapsedMinutes = Math.floor((new Date() - new Date(order.created_at)) / 60000);
  const isLate = elapsedMinutes > 15;
  const isDelivery = order.source === 'delivery' && order.delivery_id;
  const isTakeaway = order.order_mode?.includes('takeaway');
  const isPending = order.kitchen_status === 'pending';

  // Solo mostrar ítems de categoría cocina o assigned_to Cocina
  const cocinaItems = order.items.filter(item => {
    const assignedTo = item.assigned_to || item.category || '';
    return assignedTo.toLowerCase() === 'cocina' || assignedTo.toLowerCase() === 'kitchen';
  });

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      className={`relative p-5 rounded-xl border-l-4 shadow-xl ${cancelled ? 'bg-red-950/40 border-red-500' : readonly ? 'bg-slate-800 border-green-500 opacity-60' : 'bg-slate-800 border-orange-500'}`}
    >
      {cancelled && (
        <div className="mb-3 -mt-1 bg-red-600 text-white text-sm font-extrabold uppercase tracking-wide text-center py-1.5 rounded-lg flex items-center justify-center gap-2">
          <XCircle className="w-4 h-4" /> {kt.cancelled_banner}
        </div>
      )}
      <div className="flex justify-between items-start mb-4">
        <div>
          <h3 className="text-2xl font-bold text-white flex items-center gap-2">
            #{order.table_number}
            {isDelivery && !isTakeaway && <span className="bg-blue-600 text-white text-xs px-2 py-0.5 rounded">🛵 Delivery</span>}
            {isDelivery && isTakeaway && <span className="bg-amber-600 text-white text-xs px-2 py-0.5 rounded">{kt.takeaway_badge}</span>}
            {isLate && !readonly && <span className="bg-red-500 text-white text-xs px-2 py-0.5 rounded animate-pulse">{kt.late_badge}</span>}
          </h3>
          <p className="text-xs text-slate-400 font-mono mt-1">{formatTime ? formatTime(order.created_at) : formatTimeLocal(order.created_at)} ({elapsedMinutes}m)</p>
          {order.customer_name && (
            <p className="text-xs text-slate-300 mt-0.5">👤 {order.customer_name}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!cancelled && onPrint && (
            <button
              type="button"
              onClick={() => onPrint(order, cocinaItems)}
              title={pt?.('print_kitchen') || 'Comanda'}
              className="bg-slate-700 hover:bg-slate-600 text-slate-100 p-2.5 rounded-lg transition-all hover:scale-105 active:scale-95"
            >
              <Printer className="w-5 h-5" />
            </button>
          )}
          {!readonly && (
            <button
              onClick={() => onUpdateStatus(order.id, 'ready')}
              className="bg-green-600 hover:bg-green-500 text-white p-3 rounded-lg shadow-lg shadow-green-900/20 transition-all hover:scale-105 active:scale-95"
            >
              <CheckCircle2 className="w-6 h-6" />
            </button>
          )}
        </div>
      </div>

      <div className="space-y-3">
        {cocinaItems.map((item, idx) => (
          <div key={idx} className="flex justify-between items-baseline border-b border-slate-700 pb-2 last:border-0">
            <div className="flex items-start gap-2">
              <span className="font-bold text-orange-400 text-lg min-w-[24px]">{item.qty}x</span>
              <span className="text-slate-200 text-lg leading-tight">{item.name}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Countdown Timer for delivery orders */}
      {order.estimated_ready_at && !readonly && (
        <PrepCountdown
          estimatedReadyAt={order.estimated_ready_at}
          onExpired={() => onUpdateStatus(order.id, 'ready')}
          timeLabel={kt.time_left}
        />
      )}

      {!readonly && (
        <div className="mt-4 pt-4 border-t border-slate-700 space-y-2">
          {/* Delivery orders: show "Start Preparing" button if pending */}
          {isDelivery && isPending && (
            <Button
              className="w-full bg-orange-600 hover:bg-orange-500 text-white font-bold h-12 text-lg"
              onClick={() => {
                onStartPreparing(order.id, getEstimatedPrepTime(order));
                if (dictateOrder) {
                  const orderNum = order.table_number || (order.id ? order.id.slice(0, 6).toUpperCase() : '');
                  dictateOrder(orderNum, cocinaItems, {
                    isDelivery: isDelivery && !isTakeaway,
                    isTakeaway,
                    customerName: order.customer_name,
                  });
                }
              }}
            >
              <Flame className="w-5 h-5 mr-2" /> {kt.start_preparing} (~{getEstimatedPrepTime(order)}min)
            </Button>
          )}
          <Button
            className="w-full bg-green-600 hover:bg-green-500 text-white font-bold h-12 text-lg"
            onClick={() => onUpdateStatus(order.id, 'ready')}
          >
            {t('mark_ready')}
          </Button>
        </div>
      )}

      {readonly && !cancelled && order.kitchen_status === 'delivered' && (
        <div className="absolute top-2 right-2 bg-slate-700 text-xs px-2 py-1 rounded text-slate-300">
          {t('delivered')}
        </div>
      )}
    </motion.div>
  );
};

// Helper: estimate prep time from order items
function getEstimatedPrepTime(order) {
  if (!order.items) return 30;
  const maxPrepTime = order.items.reduce((max, item) => {
    const pt = item.prep_time_minutes || 0;
    return pt > max ? pt : max;
  }, 0);
  return maxPrepTime > 0 ? maxPrepTime : 30;
}

// Helper: format time in a safe way
function formatTimeLocal(dateStr) {
  try {
    return new Date(dateStr).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  } catch { return ''; }
}

// Countdown component for preparation time (Tarea 5)
const PrepCountdown = ({ estimatedReadyAt, onExpired, timeLabel = 'Tiempo restante' }) => {
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    const update = () => {
      const diff = Math.max(0, Math.floor((new Date(estimatedReadyAt) - new Date()) / 1000));
      setRemaining(diff);
      if (diff <= 0 && onExpired) {
        onExpired();
      }
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estimatedReadyAt]);

  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  const isUrgent = remaining < 120;

  return (
    <div className={`mt-3 p-3 rounded-lg ${isUrgent ? 'bg-red-900/50 border border-red-500' : 'bg-slate-700/50 border border-slate-600'}`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Timer className={`w-4 h-4 ${isUrgent ? 'text-red-400 animate-pulse' : 'text-orange-400'}`} />
          <span className="text-sm text-slate-300">{timeLabel}</span>
        </div>
        <span className={`font-mono font-bold text-lg ${isUrgent ? 'text-red-400' : 'text-orange-300'}`}>
          {mins}:{secs.toString().padStart(2, '0')}
        </span>
      </div>
      {/* Progress bar */}
      <div className="mt-2 h-1.5 bg-slate-600 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${isUrgent ? 'bg-red-500' : 'bg-orange-500'}`}
          style={{ width: `${Math.min(100, (remaining / (30 * 60)) * 100)}%` }}
        />
      </div>
    </div>
  );
};

export default KitchenPanel;