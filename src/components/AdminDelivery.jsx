import React, { useState, useEffect, useCallback, useRef } from 'react';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import { Truck, Package, Clock, Check, X, Phone, MapPin, User, Search, RefreshCw, Copy, ExternalLink, Share2, Navigation, Box, CreditCard, Banknote, MessageCircle, Mic, Printer, Bike } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import PrintTicketDialog from '@/components/PrintTicketDialog';
import DriversManagerDialog from '@/components/DriversManagerDialog';
import { usePrintT } from '@/lib/printI18n';



/**
 * AdminDelivery Component
 *
 * This component manages delivery orders.
 * It's designed to work with an external bot that can:
 * 1. Create delivery orders via API (inserts into 'delivery_orders' table)
 * 2. Manage customers (inserts into 'delivery_customers' table)
 * 3. Read menu/inventory items
 *
 * The bot can use these Supabase tables:
 * - delivery_orders: Stores delivery orders with status tracking
 * - delivery_customers: Stores customer information
 * - inventory_products: Read products for delivery
 * - menu_items: Read menu items for delivery
 */

const DEL_TXT = {
  es: {
    linkCopied: 'Link copiado',
    storeLinkCopiedDesc: 'Link de la tienda copiado al portapapeles',
    chatLinkCopiedDesc: 'Link del Bot Chat copiado al portapapeles',
    voiceLinkCopiedDesc: 'Link del Bot Voz copiado al portapapeles',
    shareStoreTitle: '🛒 Tienda Online',
    shareStoreText: 'Hacé tu pedido online con fotos del menú',
    shareChatTitle: '💬 Pedí por chat',
    shareChatText: 'Hacé tu pedido chateando con nuestro asistente',
    shareVoiceTitle: '🎙️ Pedí por voz',
    shareVoiceText: 'Hacé tu pedido hablando con nuestro asistente',
    noKitchenTitle: 'Sin preparación de cocina',
    noKitchenDesc: 'El pedido pasó directamente a Embalando.',
    packing: 'Embalando',
    inKitchen: 'En Cocina',
    customers: 'Clientes',
    openStore: '🛒 Abrir Tienda',
    openBotChat: 'Abrir Bot Chat',
    openBotVoice: 'Abrir Bot Voz',
    copyLink: 'Copiar link',
    copied: '¡Copiado!',
    share: 'Compartir',
    copyStoreTitle: 'Copiar link tienda',
    shareStoreTitleAttr: 'Compartir link tienda',
    copyChatTitle: 'Copiar link bot chat',
    shareChatTitleAttr: 'Compartir link bot chat',
    copyVoiceTitle: 'Copiar link bot voz',
    shareVoiceTitleAttr: 'Compartir link bot voz',
    cash: 'Efectivo',
    transfer: 'Transferencia',
    badgeStore: '🛒 Tienda',
    badgePickup: '🏪 Retiro',
    badgeDelivery: '🛵 Delivery',
    confirmAndCharge: 'Confirmar y Cobrar',
    processOrder: 'Procesar Pedido',
    waitingKitchen: 'Esperando Cocina...',
    readyForPickup: 'Listo para Retirar',
    dispatchOrder: 'Despachar Pedido',
    customerFallback: 'Cliente',
  },
  pt: {
    linkCopied: 'Link copiado',
    storeLinkCopiedDesc: 'Link da loja copiado para a área de transferência',
    chatLinkCopiedDesc: 'Link do Bot Chat copiado para a área de transferência',
    voiceLinkCopiedDesc: 'Link do Bot Voz copiado para a área de transferência',
    shareStoreTitle: '🛒 Loja Online',
    shareStoreText: 'Faça seu pedido online com fotos do cardápio',
    shareChatTitle: '💬 Peça por chat',
    shareChatText: 'Faça seu pedido conversando com nosso assistente',
    shareVoiceTitle: '🎙️ Peça por voz',
    shareVoiceText: 'Faça seu pedido falando com nosso assistente',
    noKitchenTitle: 'Sem preparo na cozinha',
    noKitchenDesc: 'O pedido foi direto para Embalagem.',
    packing: 'Embalando',
    inKitchen: 'Na Cozinha',
    customers: 'Clientes',
    openStore: '🛒 Abrir Loja',
    openBotChat: 'Abrir Bot Chat',
    openBotVoice: 'Abrir Bot Voz',
    copyLink: 'Copiar link',
    copied: 'Copiado!',
    share: 'Compartilhar',
    copyStoreTitle: 'Copiar link da loja',
    shareStoreTitleAttr: 'Compartilhar link da loja',
    copyChatTitle: 'Copiar link do bot chat',
    shareChatTitleAttr: 'Compartilhar link do bot chat',
    copyVoiceTitle: 'Copiar link do bot voz',
    shareVoiceTitleAttr: 'Compartilhar link do bot voz',
    cash: 'Dinheiro',
    transfer: 'Transferência',
    badgeStore: '🛒 Loja',
    badgePickup: '🏪 Retirada',
    badgeDelivery: '🛵 Delivery',
    confirmAndCharge: 'Confirmar e Cobrar',
    processOrder: 'Processar Pedido',
    waitingKitchen: 'Aguardando Cozinha...',
    readyForPickup: 'Pronto para Retirar',
    dispatchOrder: 'Despachar Pedido',
    customerFallback: 'Cliente',
  },
  en: {
    linkCopied: 'Link copied',
    storeLinkCopiedDesc: 'Store link copied to clipboard',
    chatLinkCopiedDesc: 'Chat Bot link copied to clipboard',
    voiceLinkCopiedDesc: 'Voice Bot link copied to clipboard',
    shareStoreTitle: '🛒 Online Store',
    shareStoreText: 'Order online with menu photos',
    shareChatTitle: '💬 Order via chat',
    shareChatText: 'Place your order chatting with our assistant',
    shareVoiceTitle: '🎙️ Order by voice',
    shareVoiceText: 'Place your order speaking with our assistant',
    noKitchenTitle: 'No kitchen prep needed',
    noKitchenDesc: 'Order moved directly to Packing.',
    packing: 'Packing',
    inKitchen: 'In Kitchen',
    customers: 'Customers',
    openStore: '🛒 Open Store',
    openBotChat: 'Open Chat Bot',
    openBotVoice: 'Open Voice Bot',
    copyLink: 'Copy link',
    copied: 'Copied!',
    share: 'Share',
    copyStoreTitle: 'Copy store link',
    shareStoreTitleAttr: 'Share store link',
    copyChatTitle: 'Copy chat bot link',
    shareChatTitleAttr: 'Share chat bot link',
    copyVoiceTitle: 'Copy voice bot link',
    shareVoiceTitleAttr: 'Share voice bot link',
    cash: 'Cash',
    transfer: 'Transfer',
    badgeStore: '🛒 Store',
    badgePickup: '🏪 Pickup',
    badgeDelivery: '🛵 Delivery',
    confirmAndCharge: 'Confirm & Charge',
    processOrder: 'Process Order',
    waitingKitchen: 'Waiting for Kitchen...',
    readyForPickup: 'Ready for Pickup',
    dispatchOrder: 'Dispatch Order',
    customerFallback: 'Customer',
  },
};

const AdminDelivery = ({ restaurant, isAdmin = true }) => {
  const { toast } = useToast();
  const { t, lang, formatTime } = useSettings();
  const dt = DEL_TXT[lang] || DEL_TXT.es;
  const pt = usePrintT();
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isFetchingOrders, setIsFetchingOrders] = useState(false);
  const [tiendaLinkCopied, setTiendaLinkCopied] = useState(false);
  const [tiendaLink, setTiendaLink] = useState('');
  const [botLinks, setBotLinks] = useState({ chat: '', voice: '' });
  const [botCopied, setBotCopied] = useState(null);
  const [drivers, setDrivers] = useState([]);
  const [showDriversDlg, setShowDriversDlg] = useState(false);
  const [printDoc, setPrintDoc] = useState(null);
  const lastFetchRef = useRef(Date.now());

  // Check if share is supported
  const isShareSupported = typeof navigator !== 'undefined' && 'share' in navigator;

  // Generate tienda link
  useEffect(() => {
    if (restaurant && restaurant.slug) {
      setTiendaLink(`${window.location.origin}/tienda.html?slug=${encodeURIComponent(restaurant.slug)}`);
    }
    if (restaurant && (restaurant.slug || restaurant.id)) {
      const ref = encodeURIComponent(restaurant.slug || restaurant.id);
      setBotLinks({
        chat: `${window.location.origin}/chat.html?salon=${ref}`,
        voice: `${window.location.origin}/voice-chat.html?salon=${ref}`,
      });
    }
  }, [restaurant]);

  // Handle copy tienda link
  const handleCopyTiendaLink = async () => {
    if (!tiendaLink) return;
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(tiendaLink);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = tiendaLink;
        textArea.style.position = 'fixed';
        textArea.style.left = '-999999px';
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
      setTiendaLinkCopied(true);
      toast({ title: dt.linkCopied, description: dt.storeLinkCopiedDesc });
      setTimeout(() => setTiendaLinkCopied(false), 2000);
    } catch (error) {
      toast({ variant: 'destructive', title: t('error'), description: t('error') });
    }
  };

  const handleOpenTiendaLink = () => {
    if (!tiendaLink) return;
    window.open(tiendaLink, '_blank', 'noopener,noreferrer');
  };

  const handleShareTiendaLink = async () => {
    if (!tiendaLink) return;
    if ('share' in navigator) {
      try {
        await navigator.share({ title: dt.shareStoreTitle, text: dt.shareStoreText, url: tiendaLink });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    handleCopyTiendaLink();
  };

  // Bots (chat / voz): abrir, copiar y compartir su link
  const copyText = async (text) => {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
    } else {
      const textArea = document.createElement('textarea');
      textArea.value = text;
      textArea.style.position = 'fixed';
      textArea.style.left = '-999999px';
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
    }
  };

  const handleCopyBotLink = async (kind) => {
    const link = botLinks[kind];
    if (!link) return;
    try {
      await copyText(link);
      setBotCopied(kind);
      toast({ title: dt.linkCopied, description: kind === 'chat' ? dt.chatLinkCopiedDesc : dt.voiceLinkCopiedDesc });
      setTimeout(() => setBotCopied(null), 2000);
    } catch (error) {
      toast({ variant: 'destructive', title: t('error'), description: t('error') });
    }
  };

  const handleOpenBotLink = (kind) => {
    const link = botLinks[kind];
    if (link) window.open(link, '_blank', 'noopener,noreferrer');
  };

  const handleShareBotLink = async (kind) => {
    const link = botLinks[kind];
    if (!link) return;
    if ('share' in navigator) {
      try {
        await navigator.share({
          title: kind === 'chat' ? dt.shareChatTitle : dt.shareVoiceTitle,
          text: kind === 'chat' ? dt.shareChatText : dt.shareVoiceText,
          url: link,
        });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    handleCopyBotLink(kind);
  };

  // Function to open Google Maps with delivery address
  const openGoogleMaps = (address) => {
    if (!address) return;

    // Encode the address for URL
    const encodedAddress = encodeURIComponent(address);

    // Google Maps URL with destination address
    // This will open Google Maps in navigation/directions mode
    const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodedAddress}`;

    // Open in new tab (on mobile it will open the Google Maps app if installed)
    window.open(googleMapsUrl, '_blank', 'noopener,noreferrer');
  };

  const fetchOrders = useCallback(async () => {
    if (!restaurant) return;
    setIsFetchingOrders(true);
    try {
      // Use a 24-hour lookback to avoid timezone issues
      // This ensures orders from the last 24 hours are always shown
      const twentyFourHoursAgo = new Date();
      twentyFourHoursAgo.setHours(twentyFourHoursAgo.getHours() - 24);
      const lookbackTime = twentyFourHoursAgo.toISOString();

      console.log('[AdminDelivery] Fetching orders since:', lookbackTime);
      console.log('[AdminDelivery] Restaurant ID:', restaurant.id);

      // Obtener pedidos SIN el join embebido para evitar error de relación
      const { data, error } = await supabase
        .from('delivery_orders')
        .select('*')
        .eq('restaurant_id', restaurant.id)
        .gte('created_at', lookbackTime)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('[AdminDelivery] Error fetching orders:', error);
        toast({
          variant: "destructive",
          title: t('error'),
          description: error?.message || t('error')
        });
        return;
      }

      console.log('[AdminDelivery] Fetched orders count:', data?.length || 0);
      if (data) {
        // Enriquecer cada orden con snapshot del cliente al momento del fetch
        // Esto evita el problema de nombres mezclados cuando delivery_customers se sobreescribe
        const customerIds = [...new Set(data.filter(o => o.customer_id).map(o => o.customer_id))];
        let customerMap = {};
        if (customerIds.length > 0) {
          const { data: custData } = await supabase
            .from('delivery_customers')
            .select('*')
            .in('id', customerIds);
          if (custData) {
            custData.forEach(c => { customerMap[c.id] = c; });
          }
        }

        // Guardar snapshot del cliente directamente en cada orden
        const enrichedOrders = data.map(order => {
          if (order.customer_id && customerMap[order.customer_id]) {
            const cust = customerMap[order.customer_id];
            return {
              ...order,
              _customer_snapshot: {
                id: cust.id,
                name: order._customer_name || cust.name,
                phone: order._customer_phone || cust.phone,
                address: cust.address,
              }
            };
          }
          return order;
        });

        setOrders(enrichedOrders);
      }
      lastFetchRef.current = Date.now();
    } catch (error) {
      console.error('[AdminDelivery] Unexpected error:', error);
      toast({
        variant: "destructive",
        title: t('error'),
        description: error?.message || t('error')
      });
    } finally {
      setIsFetchingOrders(false);
    }
  }, [restaurant, toast, t]);

  // Si se corta internet o el equipo despierta, recarga los pedidos
  useReconnectRefresh(fetchOrders);

  // Realtime subscription
  useEffect(() => {
    if (restaurant) {
      fetchOrders();
      fetchCustomers();
      fetchDrivers();

      // Subscribe to realtime updates for delivery orders
      const channel = supabase
        .channel(`delivery_orders_${restaurant.id}`)
        .on('postgres_changes', 
          { event: '*', schema: 'public', table: 'delivery_orders', filter: `restaurant_id=eq.${restaurant.id}` },
          () => {
            fetchOrders();
          }
        )
        .subscribe(reconnectHandler(fetchOrders));

      return () => { supabase.removeChannel(channel); };
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant, fetchOrders]);

  // Polling de respaldo cada 30s
  useEffect(() => {
    if (!restaurant) return;
    const interval = setInterval(() => { fetchOrders(); }, 30000);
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

  // Wake Lock (mantener pantalla encendida para panel de delivery)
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

  const fetchCustomers = async () => {
    const { data } = await supabase
      .from('delivery_customers')
      .select('*')
      .eq('restaurant_id', restaurant.id)
      .order('name');

    if (data) setCustomers(data);
  };

  const fetchDrivers = async () => {
    const { data } = await supabase
      .from('delivery_drivers')
      .select('*')
      .eq('restaurant_id', restaurant.id)
      .eq('is_active', true)
      .order('name');
    if (data) setDrivers(data);
  };

  const assignDriver = async (orderId, driverName) => {
    const clean = driverName?.trim() || null;
    const { error } = await supabase
      .from('delivery_orders')
      .update({ driver_name: clean })
      .eq('id', orderId);
    if (error) {
      toast({ variant: 'destructive', title: t('error'), description: error.message });
      return;
    }
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, driver_name: clean } : o)));
  };

  const updateOrderStatus = async (orderId, newStatus) => {
    setIsLoading(true);
    try {
      const order = orders.find(o => o.id === orderId);
      let statusToApply = newStatus;

      // Lógica de salto de cocina si no hay items de cocina
      if (newStatus === 'preparing' && order?.items) {
        const hasKitchenItems = order.items.some(item => item.source === 'menu');

        if (!hasKitchenItems) {
          statusToApply = 'ready_for_packing';
          toast({
            title: dt.noKitchenTitle,
            description: dt.noKitchenDesc
          });
        }
      }

      const updateData = { status: statusToApply };
      
      const { error } = await supabase
        .from('delivery_orders')
        .update(updateData)
        .eq('id', orderId);

      if (error) throw error;

      // When confirming order, send to kitchen and register payment
      if (newStatus === 'confirmed') {
        const customer = getCustomerForOrder(order);
        const customerName = customer?.name || 'Cliente';

        // Snapshot: guardar nombre y teléfono del cliente en la delivery_order
        // para que futuras consultas no dependan de delivery_customers (que puede ser sobreescrito)
        try {
          await supabase
            .from('delivery_orders')
            .update({
              _customer_name: customerName,
              _customer_phone: customer?.phone || null,
            })
            .eq('id', orderId);
        } catch (snapshotErr) {
          console.warn('[AdminDelivery] Could not save customer snapshot:', snapshotErr);
        }

        // Check if a kitchen order already exists for this delivery order to avoid DUPLICATES
        // The bot's createOrderWithPayment already calls sendToKitchen which inserts into orders table.
        // If we insert again here, the KitchenPanel will show 2 identical cards.
        //
        // We check THREE indicators to prevent duplication:
        // 1. Does an orders record with this delivery_id already exist?
        // 2. Does the delivery_order have an order_id already linked? (bot sets this after sendToKitchen)
        // 3. Does the delivery_order have order_source='bot' or 'ecommerce'? (these create their own kitchen orders)
        const { data: existingKitchenOrder } = await supabase
          .from('orders')
          .select('id')
          .eq('delivery_id', orderId)
          .limit(1);

        // Also check if the delivery_order itself already has an order_id or was created by bot/ecommerce
        const botOrEcommerceOrder = order?.order_source === 'bot' || order?.order_source === 'ecommerce' || order?.order_id;
        const kitchenOrderAlreadyExists = (existingKitchenOrder && existingKitchenOrder.length > 0) || botOrEcommerceOrder;

        // Check if payment already exists for this order to avoid double payment
        const { data: existingPayment } = await supabase
          .from('payments')
          .select('id')
          .eq('group_name', `Delivery - ${customerName}`)
          .eq('table_number', 'DELIVERY')
          .order('created_at', { ascending: false })
          .limit(1);

        if (order?.items) {
          // Get menu item details to check which ones need to go to kitchen
          const menuItemIds = order.items
            .filter(item => item.source === 'menu' && item.product_id)
            .map(item => item.product_id);

          let kitchenItems = [];

          if (menuItemIds.length > 0) {
            const { data: menuItemsData } = await supabase
              .from('menu_items')
              .select('*')
              .in('id', menuItemIds);

            // Filter items that go to kitchen (exclude bar, bebidas, postres, mozos)
            kitchenItems = order.items.filter(item => {
              if (item.source !== 'menu') return false;

              const menuItem = menuItemsData?.find(m => m.id === item.product_id);
              if (!menuItem) return false;

              const assignedTo = (menuItem.assigned_to || 'cocina').toLowerCase();
              const category = (menuItem.category || '').toLowerCase();

              // An item goes to kitchen if it's NOT: bar, bebidas, postres, mozos
              return assignedTo !== 'bar' &&
                     assignedTo !== 'mozos' &&
                     category !== 'bar' &&
                     category !== 'drink' &&
                     category !== 'bebidas' &&
                     category !== 'postres';
            });

            // Send to kitchen if there are kitchen items AND no kitchen order already exists
            // (bot/ecommerce orders already call sendToKitchen, so we skip to avoid duplicate kitchen cards)
            if (kitchenItems.length > 0 && !kitchenOrderAlreadyExists) {
              const orderItems = kitchenItems.map(item => {
                const menuItem = menuItemsData?.find(m => m.id === item.product_id);
                return {
                  name: item.name,
                  qty: item.qty,
                  price: item.price,
                  category: menuItem?.category || 'cocina'
                };
              });

              const kitchenTotal = kitchenItems.reduce((sum, item) => sum + (item.qty * item.price), 0);

              // Insert order into orders table
              const { error: orderError } = await supabase
                .from('orders')
                .insert({
                  restaurant_id: restaurant.id,
                  table_number: 'DELIVERY',
                  items: orderItems,
                  total_amount: kitchenTotal,
                  status: 'pending',
                  kitchen_status: 'pending',
                  group_name: `Delivery - ${customerName}`,
                  source: 'delivery',
                  delivery_id: orderId
                });

              if (orderError) throw orderError;

              // Create notification for kitchen
              const { error: notifError } = await supabase.from('notifications').insert({
                restaurant_id: restaurant.id,
                table_number: 'DELIVERY',
                type: 'new_order',
                message: `Nueva orden Delivery - ${customerName}`,
                status: 'sent',
                group_name: `Delivery - ${customerName}`
              });

              // Log notification error but don't fail the entire operation
              if (notifError) {
                console.error('Error creating kitchen notification:', notifError);
              }
            }
          }

          // Register payment ONLY if it doesn't already exist
          if (!existingPayment || existingPayment.length === 0) {
            const { data: paymentMethods } = await supabase
              .from('payment_methods')
              .select('*')
              .eq('restaurant_id', restaurant.id)
              .eq('is_active', true)
              .order('name');

            if (paymentMethods && paymentMethods.length > 0) {
              // Find method based on customer choice
              const chosenMethod = order.payment_method; // 'cash' o 'transfer'
              const targetMethod = paymentMethods.find(m =>
                chosenMethod === 'transfer' ? m.kind === 'transfer' : m.kind === 'cash'
              ) || paymentMethods.find(m => {
                // Respaldo para métodos viejos sin tipo claro
                const name = m.name.toLowerCase();
                if (chosenMethod === 'transfer') return name.includes('transfer') || name.includes('banco');
                return name.includes('efectivo') || name.includes('dinheiro') || name.includes('cash');
              }) || paymentMethods[0];

              // Prepare items for payment
              const paymentItems = order.items.map(item => ({
                name: item.name,
                qty: item.qty,
                price: item.price,
                source: item.source
              }));

              // Register payment
              const { error: paymentError } = await supabase.from('payments').insert({
                restaurant_id: restaurant.id,
                table_number: 'DELIVERY',
                group_name: `Delivery - ${customerName}`,
                amount: order.total_amount,
                final_amount: order.total_amount,
                method_id: targetMethod.id,
                items: paymentItems,
                delivery_order_id: orderId
              });

              if (paymentError) throw paymentError;
            }
          }
        }
      }

      // El descuento de inventario (insumos de recetas e ítems directos) lo ejecuta la base de datos
      // de forma atómica e idempotente al marcar el pedido como entregado ('delivered').
      // El aviso push al cliente lo envia la base de datos (trigger) al cambiar el estado.

      toast({ title: t('order_status_updated') });
      toast({ title: t('delivery_updated') });

      // Ensure fetchOrders completes before resetting loading state
      await fetchOrders();
    } catch (error) {
      toast({ variant: "destructive", title: t('error'), description: error.message });
    } finally {
      setIsLoading(false);
    }
  };

  const cancelOrder = async (orderId) => {
    if (!window.confirm(t('confirm_cancel_order'))) return;
    if (!window.confirm(t('confirm_delete'))) return;
    await updateOrderStatus(orderId, 'cancelled');
    // La cocina deja de prepararlo: se cancela también la copia que ve cocina (la base de datos lo hace sola
    // con el trigger de cancelación; esto es el respaldo si la migración todavía no está aplicada).
    await supabase
      .from('orders')
      .update({ status: 'cancelled', kitchen_status: 'cancelled', preparing_started_at: null, estimated_ready_at: null })
      .eq('delivery_id', orderId)
      .neq('status', 'cancelled');
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'pending': return 'bg-yellow-100 text-yellow-700';
      case 'confirmed': return 'bg-blue-100 text-blue-700';
      case 'preparing': return 'bg-orange-100 text-orange-700';
      case 'ready_for_packing': return 'bg-cyan-100 text-cyan-700';
      case 'ready_for_pickup': return 'bg-green-100 text-green-700 ring-2 ring-green-400 animate-pulse';
      case 'out_for_delivery': return 'bg-purple-100 text-purple-700';
      case 'delivered': return 'bg-green-100 text-green-700';
      case 'cancelled': return 'bg-red-100 text-red-700';
      default: return 'bg-slate-100 text-slate-700';
    }
  };

  const getStatusLabel = (status) => {
    switch (status) {
      case 'pending': return t('status_pending');
      case 'confirmed': return t('status_confirmed');
      case 'preparing': return t('status_preparing');
      case 'ready_for_packing': return dt.packing;
      case 'ready_for_pickup': return t('status_ready_for_pickup');
      case 'out_for_delivery': return t('status_out_for_delivery');
      case 'delivered': return t('status_delivered');
      case 'cancelled': return t('status_cancelled');
      default: return status;
    }
  };

  // Función helper para obtener el cliente de un pedido
  // Prioriza snapshot embebido en la orden para evitar mezcla de nombres
  // cuando delivery_customers se sobreescribe por upsert del bot/tienda
  const getCustomerForOrder = (order) => {
    // 1. Preferir snapshot enriquecido al momento del fetch
    if (order._customer_snapshot) return order._customer_snapshot;
    // 2. Fallback: buscar en array de customers cargados
    if (!order.customer_id) return null;
    return customers.find(c => c.id === order.customer_id);
  };

  const filteredOrders = orders.filter(order => {
    const matchesStatus = statusFilter === 'all' || order.status === statusFilter;
    const customer = getCustomerForOrder(order);
    const lowerSearchTerm = searchTerm.toLowerCase();
    const matchesSearch = customer?.name?.toLowerCase().includes(lowerSearchTerm) ||
                         customer?.phone?.includes(searchTerm) ||
                         order.id?.toString().includes(searchTerm);
    return matchesStatus && matchesSearch;
  });

  const orderCounts = {
    pending: orders.filter(o => o.status === 'pending').length,
    preparing: orders.filter(o => o.status === 'preparing').length,
    ready_for_packing: orders.filter(o => o.status === 'ready_for_packing').length,
    out_for_delivery: orders.filter(o => o.status === 'out_for_delivery').length,
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-2xl shadow-sm">
        <div className="flex-1">
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Truck className="w-6 h-6 text-purple-600" />
            {t('delivery')}
          </h2>
          <p className="text-slate-500 text-sm">{t('delivery_management')}</p>
          <p className="text-slate-500 text-sm">{t('delivery_desc')}</p>

          {/* Tienda Link - Only visible for admins */}
          {isAdmin && tiendaLink && (
            <div className="mt-2 flex items-center gap-2 bg-indigo-50 p-3 rounded-lg border border-indigo-100">
              <Button
                size="sm"
                onClick={handleOpenTiendaLink}
                className="bg-indigo-600 hover:bg-indigo-700 text-white h-8 px-3 text-xs font-semibold"
              >
                {dt.openStore}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={handleCopyTiendaLink}
                className="h-8 px-2 hover:bg-indigo-100"
                title={dt.copyStoreTitle}
              >
                {tiendaLinkCopied ? (
                  <><Check className="w-4 h-4 text-green-600 mr-1" /><span className="text-xs text-green-600">{dt.copied}</span></>
                ) : (
                  <><Copy className="w-4 h-4 text-indigo-600 mr-1" /><span className="text-xs text-indigo-600">{dt.copyLink}</span></>
                )}
              </Button>
              {isShareSupported && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleShareTiendaLink}
                  className="h-8 px-2 hover:bg-indigo-100"
                  title={dt.shareStoreTitleAttr}
                >
                  <Share2 className="w-4 h-4 text-indigo-600 mr-1" /><span className="text-xs text-indigo-600">{dt.share}</span>
                </Button>
              )}
            </div>
          )}

          {/* Bots de pedidos (chat y voz) - Only visible for admins */}
          {isAdmin && botLinks.chat && (
            <div className="mt-2 space-y-2">
              <div className="flex flex-wrap items-center gap-2 bg-indigo-50 p-3 rounded-lg border border-indigo-100">
                <Button
                  size="sm"
                  onClick={() => handleOpenBotLink('chat')}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white h-8 px-3 text-xs font-semibold"
                >
                  <MessageCircle className="w-4 h-4 mr-1" /> {dt.openBotChat}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleCopyBotLink('chat')}
                  className="h-8 px-2 hover:bg-indigo-100"
                  title={dt.copyChatTitle}
                >
                  {botCopied === 'chat' ? (
                    <><Check className="w-4 h-4 text-green-600 mr-1" /><span className="text-xs text-green-600">{dt.copied}</span></>
                  ) : (
                    <><Copy className="w-4 h-4 text-indigo-600 mr-1" /><span className="text-xs text-indigo-600">{dt.copyLink}</span></>
                  )}
                </Button>
                {isShareSupported && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleShareBotLink('chat')}
                    className="h-8 px-2 hover:bg-indigo-100"
                    title={dt.shareChatTitleAttr}
                  >
                    <Share2 className="w-4 h-4 text-indigo-600 mr-1" /><span className="text-xs text-indigo-600">{dt.share}</span>
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 bg-indigo-50 p-3 rounded-lg border border-indigo-100">
                <Button
                  size="sm"
                  onClick={() => handleOpenBotLink('voice')}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white h-8 px-3 text-xs font-semibold"
                >
                  <Mic className="w-4 h-4 mr-1" /> {dt.openBotVoice}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleCopyBotLink('voice')}
                  className="h-8 px-2 hover:bg-indigo-100"
                  title={dt.copyVoiceTitle}
                >
                  {botCopied === 'voice' ? (
                    <><Check className="w-4 h-4 text-green-600 mr-1" /><span className="text-xs text-green-600">{dt.copied}</span></>
                  ) : (
                    <><Copy className="w-4 h-4 text-indigo-600 mr-1" /><span className="text-xs text-indigo-600">{dt.copyLink}</span></>
                  )}
                </Button>
                {isShareSupported && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleShareBotLink('voice')}
                    className="h-8 px-2 hover:bg-indigo-100"
                    title={dt.shareVoiceTitleAttr}
                  >
                    <Share2 className="w-4 h-4 text-indigo-600 mr-1" /><span className="text-xs text-indigo-600">{dt.share}</span>
                  </Button>
                )}
              </div>
            </div>
          )}

        </div>

        <div className="flex items-center gap-2">
          {isAdmin && (
            <Button onClick={() => setShowDriversDlg(true)} variant="outline" className="gap-2">
              <Bike className="w-4 h-4" />
              {lang === 'pt' ? 'Entregadores' : lang === 'en' ? 'Drivers' : 'Repartidores'}
            </Button>
          )}
          <Button onClick={fetchOrders} variant="outline" disabled={isFetchingOrders}>
            <RefreshCw className={`w-4 h-4 mr-2 ${isFetchingOrders ? 'animate-spin' : ''}`} />
            {isFetchingOrders ? t('loading') : t('refresh')}
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-4">
        <div className="bg-yellow-50 border border-yellow-100 p-4 rounded-xl">
          <p className="text-yellow-600 text-sm">{t('pending')}</p>
          <p className="text-2xl font-bold text-yellow-700">{orderCounts.pending}</p>
        </div>
        <div className="bg-orange-50 border border-orange-100 p-4 rounded-xl">
          <p className="text-orange-600 text-sm">{t('preparing')}</p>
          <p className="text-2xl font-bold text-orange-700">{orderCounts.preparing}</p>
        </div>
        <div className="bg-cyan-50 border border-cyan-100 p-4 rounded-xl">
          <p className="text-cyan-600 text-sm">{dt.packing}</p>
          <p className="text-2xl font-bold text-cyan-700">{orderCounts.ready_for_packing}</p>
        </div>
        <div className="bg-purple-50 border border-purple-100 p-4 rounded-xl">
          <p className="text-purple-600 text-sm">{t('on_the_way')}</p>
          <p className="text-2xl font-bold text-purple-700">{orderCounts.out_for_delivery}</p>
        </div>
        <div className="bg-slate-50 border border-slate-100 p-4 rounded-xl hidden lg:block">
          <p className="text-slate-600 text-sm">{dt.customers}</p>
          <p className="text-2xl font-bold text-slate-700">{customers.length}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-4 bg-white p-4 rounded-xl shadow-sm">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder={t('search_delivery_orders')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-lg text-slate-900"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-4 py-2 border border-slate-200 rounded-lg text-slate-900 bg-white"
        >
          <option value="all">{t('all_included')}</option>
          <option value="pending">{t('pending')}</option>
          <option value="confirmed">{t('confirmed')}</option>
          <option value="preparing">{dt.inKitchen}</option>
          <option value="ready_for_packing">{dt.packing}</option>
          <option value="ready_for_pickup">{t('ready_for_pickup')}</option>
          <option value="out_for_delivery">{t('on_the_way')}</option>
          <option value="delivered">{t('delivered_status')}</option>
          <option value="cancelled">{t('cancelled')}</option>
        </select>
      </div>

      {/* Orders List */}
      <div className="space-y-4">
        {isFetchingOrders ? (
          <div className="bg-white p-8 rounded-2xl shadow-sm text-center text-slate-400">
            <RefreshCw className="w-12 h-12 mx-auto mb-2 opacity-50 animate-spin" />
            <p>{t('loading')}</p>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="bg-white p-8 rounded-2xl shadow-sm text-center text-slate-400">
            <Truck className="w-12 h-12 mx-auto mb-2 opacity-50" />
            <p>{t('no_deliveries_today')}</p>
            <p className="text-sm mt-1">{t('delivery_desc')}</p>
          </div>
        ) : (
          filteredOrders.map(order => {
            const customer = getCustomerForOrder(order);
            return (
            <div key={order.id} className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 hover:border-purple-200 transition-all">
              <div className="flex flex-col sm:flex-row justify-between items-start gap-4 mb-4">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <span className="text-xs font-mono text-slate-400">#{order.id?.slice(0, 8)}</span>
                    <span className={`px-2 py-1 rounded-full text-xs font-bold ${getStatusColor(order.status)}`}>
                      {getStatusLabel(order.status)}
                    </span>
                    {/* Payment Method Indicator */}
                    <div className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold ${order.payment_method === 'transfer' ? 'bg-blue-50 text-blue-700 border border-blue-100' : 'bg-green-50 text-green-700 border border-green-100'}`}>
                      {order.payment_method === 'transfer' ? <CreditCard className="w-3.5 h-3.5" /> : <Banknote className="w-3.5 h-3.5" />}
                      {order.payment_method === 'transfer' ? dt.transfer : dt.cash}
                    </div>
                    {/* E-Commerce / Takeaway / Delivery Source Badge */}
                    {order.order_source === 'ecommerce' && (
                      <span className="px-2 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-100">
                        {dt.badgeStore}
                      </span>
                    )}
                    {order.order_mode?.includes('takeaway') && (
                      <span className="px-2 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-100">
                        {dt.badgePickup}
                      </span>
                    )}
                    {(!order.order_mode || order.order_mode?.includes('delivery')) && !order.order_mode?.includes('takeaway') && (
                      <span className="px-2 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-100">
                        {dt.badgeDelivery}
                      </span>
                    )}
                    {order.driver_name && (
                      <span className="px-2 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200">
                        🏍️ {order.driver_name}
                      </span>
                    )}
                  </div>
                  
                  {customer && (
                    <div className="space-y-1">
                      <p className="font-bold text-slate-900 flex items-center gap-2">
                        <User className="w-4 h-4 text-slate-400" />
                        {customer.name}
                      </p>
                      {customer.phone && (
                        <p className="text-sm text-slate-600 flex items-center gap-2">
                          <Phone className="w-4 h-4 text-slate-400" />
                          {customer.phone}
                        </p>
                      )}
                      {(order.customer_email || customer.email) && (
                        <p className="text-xs text-indigo-700 font-medium">
                          ✉️ {order.customer_email || customer.email}
                        </p>
                      )}
                      <p className="text-sm text-slate-600 flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-slate-400" />
                        {order.delivery_address || customer.address}
                      </p>
                    </div>
                  )}
                </div>

                <div className="text-right">
                  <p className="text-xs text-slate-500 flex items-center gap-1 justify-end">
                    <Clock className="w-3 h-3" />
                    {formatTime(order.created_at)}
                  </p>
                  <p className="text-2xl font-black text-slate-900 mt-1">
                    ${order.total_amount?.toFixed(2)}
                  </p>
                  {order.coupon_code && (
                    <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-50 text-orange-700 border border-orange-200">
                      🎟️ {order.coupon_code}{Number(order.discount_amount) > 0 ? ` (-$${Number(order.discount_amount).toFixed(2)})` : ''}
                    </span>
                  )}
                </div>
              </div>

              {(order.delivery_address || customer?.address) && (
                <Button
                  onClick={() => openGoogleMaps(order.delivery_address || customer?.address)}
                  variant="outline"
                  size="sm"
                  className="mb-4 text-blue-600 border-blue-100 hover:bg-blue-50"
                >
                  <Navigation className="w-4 h-4 mr-1" />
                  {t('view_in_maps')}
                </Button>
              )}

              {/* Order Items */}
              <div className="border-t border-slate-50 pt-4 mb-4">
                <div className="space-y-2">
                  {order.items?.map((item, idx) => (
                    <div key={idx} className="flex justify-between text-sm">
                      <span className="text-slate-600 font-medium">
                        {item.qty}x {item.name}
                        {item.source === 'inventory' && (
                          <span className="ml-1 text-xs text-blue-500">({t('inventory')})</span>
                        )}
                      </span>
                      <span className="text-slate-900 font-bold">${(item.qty * item.price).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              </div>

              {order.delivery_notes && (
                <div className="bg-yellow-50 border border-yellow-100 p-3 rounded-lg mb-4 text-sm text-yellow-800">
                  📝 {order.delivery_notes}
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-wrap gap-2">
                {order.status === 'pending' && (
                  <>
                    <Button
                      onClick={() => updateOrderStatus(order.id, 'confirmed')}
                      disabled={isLoading}
                      className="bg-blue-600 hover:bg-blue-700 text-white font-bold h-11 px-6 shadow-lg shadow-blue-200"
                    >
                      <Check className="w-4 h-4 mr-2" /> {dt.confirmAndCharge}
                    </Button>
                    <Button
                      onClick={() => cancelOrder(order.id)}
                      disabled={isLoading}
                      variant="outline"
                      className="text-red-600 border-red-100 hover:bg-red-50 h-11"
                    >
                      <X className="w-4 h-4 mr-2" /> {t('cancel')}
                    </Button>
                  </>
                )}
                {order.status === 'confirmed' && (
                  <Button
                    onClick={() => updateOrderStatus(order.id, 'preparing')}
                    disabled={isLoading}
                    className="bg-orange-500 hover:bg-orange-600 text-white font-bold h-11 px-6"
                  >
                    <Package className="w-4 h-4 mr-2" /> {dt.processOrder}
                  </Button>
                )}
                {order.status === 'preparing' && (
                  <div className="flex items-center gap-2 bg-slate-50 px-4 py-2 rounded-lg border border-slate-200">
                    <Clock className="w-4 h-4 text-orange-500 animate-spin" />
                    <span className="text-xs font-bold text-slate-600">{dt.waitingKitchen}</span>
                    {order.estimated_ready_at && (
                      <DeliveryCountdown estimatedReadyAt={order.estimated_ready_at} />
                    )}
                  </div>
                )}
                {order.status === 'ready_for_packing' && (
                  <Button
                    onClick={() => {
                      const isTakeaway = order.order_mode?.includes('takeaway') || order.delivery_address?.toLowerCase()?.includes('retira');
                      updateOrderStatus(order.id, isTakeaway ? 'ready_for_pickup' : 'out_for_delivery');
                    }}
                    disabled={isLoading}
                    className={`${order.order_mode?.includes('takeaway') ? 'bg-green-600 hover:bg-green-700' : 'bg-cyan-600 hover:bg-cyan-700'} text-white font-bold h-11 px-6`}
                  >
                    <Box className="w-4 h-4 mr-2" /> {order.order_mode?.includes('takeaway') ? dt.readyForPickup : dt.dispatchOrder}
                  </Button>
                )}
                {order.status === 'ready_for_pickup' && (
                  <>
                    <Button
                      onClick={() => updateOrderStatus(order.id, 'delivered')}
                      disabled={isLoading}
                      className="bg-green-600 hover:bg-green-700 text-white font-bold h-11 px-6"
                    >
                      <Check className="w-4 h-4 mr-2" /> {t('mark_delivered')}
                    </Button>
                  </>
                )}
                {order.status === 'out_for_delivery' && (
                  <Button
                    onClick={() => updateOrderStatus(order.id, 'delivered')}
                    disabled={isLoading}
                    className="bg-green-600 hover:bg-green-700 text-white font-bold h-11 px-6"
                  >
                    <Check className="w-4 h-4 mr-2" /> {t('mark_delivered')}
                  </Button>
                )}
                {drivers.length > 0 &&
                  !order.order_mode?.includes('takeaway') &&
                  ['confirmed', 'preparing', 'ready_for_packing', 'out_for_delivery'].includes(order.status) && (
                    <select
                      value={order.driver_name || ''}
                      onChange={(e) => assignDriver(order.id, e.target.value)}
                      aria-label={t('assign_driver')}
                      className="h-11 px-3 border border-slate-200 rounded-lg text-sm text-slate-800 bg-white"
                    >
                      <option value="">{t('no_driver')}</option>
                      {drivers.map((d) => (
                        <option key={d.id} value={d.name}>{d.name}</option>
                      ))}
                    </select>
                  )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const isTakeaway = order.order_mode?.includes('takeaway');
                    setPrintDoc({
                      kind: 'kitchen',
                      restaurantName: restaurant?.name,
                      channelLabel: `${isTakeaway ? pt('pickup_lbl') : pt('delivery_lbl')} #${order.id?.slice(0, 6).toUpperCase()}`,
                      date: order.created_at,
                      customerName: customer?.name || order._customer_name,
                      items: order.items || [],
                      notes: order.delivery_notes,
                    });
                  }}
                  className="h-11 border-slate-200 text-slate-700 hover:bg-slate-50 gap-1.5"
                >
                  <Printer className="w-4 h-4" />
                  {pt('print_kitchen')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const isTakeaway = order.order_mode?.includes('takeaway');
                    setPrintDoc({
                      kind: 'receipt',
                      restaurantName: restaurant?.name,
                      restaurantPhone: restaurant?.phone,
                      restaurantAddress: restaurant?.address,
                      channelLabel: `${isTakeaway ? pt('pickup_lbl') : pt('delivery_lbl')} #${order.id?.slice(0, 6).toUpperCase()}`,
                      date: order.created_at,
                      customerName: customer?.name || order._customer_name,
                      address: !isTakeaway ? (order.delivery_address || customer?.address) : '',
                      items: order.items || [],
                      subtotal: order.total_amount,
                      finalAmount: order.total_amount,
                      methodName: order.payment_method === 'transfer' ? dt.transfer : dt.cash,
                      notes: order.delivery_notes,
                    });
                  }}
                  className="h-11 border-slate-200 text-slate-700 hover:bg-slate-50 gap-1.5"
                >
                  <Printer className="w-4 h-4" />
                  {pt('print_receipt')}
                </Button>
              </div>
            </div>
            );
          })
        )}
      </div>
      <PrintTicketDialog doc={printDoc} open={Boolean(printDoc)} onClose={() => setPrintDoc(null)} />
      {isAdmin && (
        <DriversManagerDialog
          open={showDriversDlg}
          onClose={() => setShowDriversDlg(false)}
          rid={restaurant?.id}
          onChanged={fetchDrivers}
        />
      )}
    </div>
  );
};

// Mini countdown for delivery panel
const DeliveryCountdown = ({ estimatedReadyAt }) => {
  const [remaining, setRemaining] = React.useState(0);

  React.useEffect(() => {
    const update = () => {
      const diff = Math.max(0, Math.floor((new Date(estimatedReadyAt) - new Date()) / 1000));
      setRemaining(diff);
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [estimatedReadyAt]);

  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  const isUrgent = remaining < 120;

  return (
    <span className={`font-mono text-xs font-bold ${isUrgent ? 'text-red-600' : 'text-orange-600'}`}>
      {mins}:{secs.toString().padStart(2, '0')}
    </span>
  );
};

export default AdminDelivery;
