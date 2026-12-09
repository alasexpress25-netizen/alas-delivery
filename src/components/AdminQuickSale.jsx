import React, { useState, useEffect } from 'react';
import { ShoppingCart, UtensilsCrossed, Plus, Minus, Trash2, CreditCard, DollarSign, Search, Check, Printer, X, Gift, Ticket, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { usePrintT } from '@/lib/printI18n';
import { usePromotionsT } from '@/lib/promotionsI18n';
import PrintTicketDialog from '@/components/PrintTicketDialog';

const QS_TXT = {
  es: {
    customerPlaceholder: 'Nombre del Cliente (Opcional)',
    uncategorized: 'Sin categoría',
    counterFallback: 'Mostrador',
    quickSaleFallback: 'Venta Rápida',
    notifReadyBar: 'Pedido Listo (Bar) Mostrador',
    notifNewOrder: 'Nueva orden Mostrador',
    viewProducts: 'Ver productos',
    viewCart: 'Ver carrito',
  },
  pt: {
    customerPlaceholder: 'Nome do Cliente (Opcional)',
    uncategorized: 'Sem categoria',
    counterFallback: 'Balcão',
    quickSaleFallback: 'Venda Rápida',
    notifReadyBar: 'Pedido Pronto (Bar) Balcão',
    notifNewOrder: 'Novo pedido Balcão',
    viewProducts: 'Ver produtos',
    viewCart: 'Ver carrinho',
  },
  en: {
    customerPlaceholder: 'Customer Name (Optional)',
    uncategorized: 'Uncategorized',
    counterFallback: 'Counter',
    quickSaleFallback: 'Quick Sale',
    notifReadyBar: 'Order Ready (Bar) Counter',
    notifNewOrder: 'New Counter Order',
    viewProducts: 'View products',
    viewCart: 'View cart',
  },
};

const AdminQuickSale = ({ restaurant }) => {
  const { toast } = useToast();
  const { t, lang } = useSettings();
  const qs = QS_TXT[lang] || QS_TXT.es;
  const pt = usePrintT();
  const prt = usePromotionsT();
  const [menuItems, setMenuItems] = useState([]);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [cart, setCart] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [mobileView, setMobileView] = useState('products'); // 'products' or 'cart' - for mobile toggle
  const [lastSalePrint, setLastSalePrint] = useState(null);
  const [printDoc, setPrintDoc] = useState(null);
  const [promoOpen, setPromoOpen] = useState(false);
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [clubCustomer, setClubCustomer] = useState(null); // { id, name, email, phone, is_registered, promo_consent, purchase_count }
  const [clubCoupons, setClubCoupons] = useState([]);
  const [clubEmail, setClubEmail] = useState('');
  const [clubPhone, setClubPhone] = useState('');
  // Casilla SIEMPRE destildada por defecto
  const [registerConsent, setRegisterConsent] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [couponChecking, setCouponChecking] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [promoErr, setPromoErr] = useState('');
  const [promoCaps, setPromoCaps] = useState({ promotions_active: false, has_active_coupons: false });

  useEffect(() => {
    if (restaurant) {
      fetchMenuItems();
      fetchPaymentMethods();
      supabase.rpc('get_promo_capabilities', { p_restaurant_id: restaurant.id })
        .then(({ data }) => {
          if (data?.ok) {
            setPromoCaps({
              promotions_active: Boolean(data.promotions_active),
              has_active_coupons: Boolean(data.has_active_coupons),
            });
          }
        })
        .catch(() => {});
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant]);

  const fetchMenuItems = async () => {
    const { data } = await supabase
      .from('menu_items')
      .select('*')
      .eq('restaurant_id', restaurant.id)
      .eq('show_in_counter', true)
      .order('name');
    
    if (data) setMenuItems(data);
  };

  const fetchPaymentMethods = async () => {
    const { data } = await supabase
      .from('payment_methods')
      .select('*')
      .eq('restaurant_id', restaurant.id)
      .eq('is_active', true)
      .order('name');
    
    if (data) {
      const uniqueMethods = Array.from(new Map(data.map(item => [item.name, item])).values());
      const filteredMethods = uniqueMethods.filter(m => m.name && !m.name.toLowerCase().includes('mercado'));
      setPaymentMethods(filteredMethods);
      if (filteredMethods.length > 0) setSelectedPaymentMethod(filteredMethods[0].id);
    }
  };

  const addToCart = (item) => {
    const cartId = `menu-${item.id}`;
    
    const existingItem = cart.find(c => c.cartId === cartId);
    if (existingItem) {
      setCart(cart.map(c => 
        c.cartId === cartId 
          ? { ...c, quantity: c.quantity + 1 }
          : c
      ));
    } else {
      setCart([...cart, {
        cartId,
        id: item.id,
        name: item.name,
        price: item.price,
        quantity: 1,
        source: 'menu',
        sell_type: 'unit',
        unit_label: 'unidad',
        category: item.category || 'cocina'
      }]);
    }
    
    toast({ title: t('product_added_to_cart'), duration: 1000 });
  };

  const updateCartQuantity = (cartId, delta) => {
    setCart(cart.map(item => {
      if (item.cartId === cartId) {
        const newQty = Math.max(0, item.quantity + delta);
        return { ...item, quantity: newQty };
      }
      return item;
    }).filter(item => item.quantity > 0));
  };

  const removeFromCart = (cartId) => {
    setCart(cart.filter(item => item.cartId !== cartId));
  };

  const calculateTotal = () => {
    return cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
  };

  const getMethodFactor = () => {
    if (!selectedPaymentMethod) return 1;
    const method = paymentMethods.find(m => m.id === selectedPaymentMethod);
    if (!method) return 1;
    if (method.modifier_type === 'discount') return 1 - ((method.modifier_value || 0) / 100);
    if (method.modifier_type === 'tax') return 1 + ((method.modifier_value || 0) / 100);
    return 1;
  };

  const computeCouponDiscount = (subtotal) => {
    if (!appliedCoupon || subtotal <= 0) return 0;
    const raw = appliedCoupon.discount_type === 'percent'
      ? Math.round(subtotal * (Math.min(Number(appliedCoupon.discount_value || 0), 100) / 100) * 100) / 100
      : Math.round(Number(appliedCoupon.discount_value || 0) * 100) / 100;
    return Math.min(subtotal, Math.max(0, raw));
  };

  const calculateFinalTotal = () => {
    const subtotal = calculateTotal();
    const afterCoupon = Math.max(0, subtotal - computeCouponDiscount(subtotal));
    return Math.round(afterCoupon * getMethodFactor() * 100) / 100;
  };

  const promoCodeToMsg = (code) => {
    if (code === 'not_found') return prt('verify_coupon_invalid');
    if (code === 'inactive') return prt('verify_coupon_inactive');
    if (code === 'expired') return prt('verify_coupon_expired');
    if (code === 'max_uses_reached' || code === 'already_used') return prt('qs_err_already_used');
    if (code === 'min_order_not_met') return prt('qs_err_min_order');
    if (code === 'min_purchases_not_met') return prt('qs_err_min_purchases');
    if (code === 'customer_mismatch') return prt('qs_err_customer_mismatch');
    if (code === 'invalid_email' || code === 'email_required_for_promos') return prt('qs_need_email_for_consent');
    return t('error');
  };

  const lookupCustomer = async () => {
    if (!restaurant?.id || lookingUp) return;
    const q = lookupQuery.trim();
    if (!q) return;
    const isEmail = q.includes('@');
    setLookingUp(true);
    setPromoErr('');
    const { data, error } = await supabase.rpc('lookup_counter_customer', {
      p_restaurant_id: restaurant.id,
      p_email: isEmail ? q : null,
      p_phone: !isEmail ? q : null,
    });
    setLookingUp(false);
    if (error || !data?.ok) {
      setPromoErr(error?.message || t('error'));
      return;
    }
    if (!data.found) {
      setClubCustomer(null);
      setClubCoupons([]);
      if (isEmail) setClubEmail(q.toLowerCase());
      else setClubPhone(q);
      setPromoErr(prt('qs_customer_not_found'));
      return;
    }
    const c = data.customer;
    setClubCustomer(c);
    setClubCoupons(Array.isArray(data.coupons) ? data.coupons : []);
    if (c.name && !customerName.trim()) setCustomerName(c.name);
    if (c.email) setClubEmail(c.email);
    if (c.phone) setClubPhone(c.phone);
    setRegisterConsent(false);
  };

  const verifyAndApplyCoupon = async (overrideCode) => {
    if (!restaurant?.id || couponChecking) return;
    const code = String(overrideCode ?? couponInput).trim().toUpperCase();
    if (!code) return;
    const subtotal = calculateTotal();
    setPromoErr('');
    setCouponChecking(true);
    const { data, error } = await supabase.rpc('validate_promo_coupon', {
      p_restaurant_id: restaurant.id,
      p_code: code,
      p_subtotal: subtotal,
      p_email: clubEmail.trim() || clubCustomer?.email || null,
      p_phone: clubPhone.trim() || clubCustomer?.phone || null,
    });
    setCouponChecking(false);
    if (error) {
      setPromoErr(error.message);
      toast({ variant: 'destructive', title: t('error'), description: error.message });
      return;
    }
    if (!data?.ok) {
      const msg = promoCodeToMsg(data?.code);
      setPromoErr(msg);
      toast({ variant: 'destructive', title: t('error'), description: msg });
      return;
    }
    setAppliedCoupon(data);
    setCouponInput('');
    toast({
      title: prt('qs_coupon_applied', {
        code: data.code,
        amount: Number(data.discount_amount || 0).toFixed(2),
      }),
    });
  };

  const processQuickSale = async () => {
    if (cart.length === 0) {
      toast({ variant: "destructive", title: t('error'), description: t('cart_empty') });
      return;
    }

    if (!selectedPaymentMethod) {
      toast({ variant: "destructive", title: t('error'), description: t('select_payment') });
      return;
    }

    if (registerConsent && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clubEmail.trim())) {
      setPromoOpen(true);
      setPromoErr(prt('qs_need_email_for_consent'));
      toast({ variant: 'destructive', title: t('error'), description: prt('qs_need_email_for_consent') });
      return;
    }

    setIsProcessing(true);
    setPromoErr('');
    try {
      const subtotal = calculateTotal();
      const methodFactor = getMethodFactor();
      let couponDiscount = computeCouponDiscount(subtotal);
      let finalAmount = calculateFinalTotal();
      let promoResult = null;
      const method = paymentMethods.find(m => m.id === selectedPaymentMethod);

      const hasPromoPayload = Boolean(
        appliedCoupon?.code || registerConsent || clubCustomer?.id || clubEmail.trim() || clubPhone.trim()
      );

      if (hasPromoPayload) {
        const saleRef = crypto?.randomUUID?.() || `qs-${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const { data: pData, error: pErr } = await supabase.rpc('redeem_quick_sale_promo', {
          p_restaurant_id: restaurant.id,
          p_sale_ref: saleRef,
          p_name: customerName.trim() || clubCustomer?.name || null,
          p_email: clubEmail.trim() || clubCustomer?.email || null,
          p_phone: clubPhone.trim() || clubCustomer?.phone || null,
          p_register_consent: Boolean(registerConsent),
          p_coupon_code: appliedCoupon?.code || null,
          p_subtotal: subtotal,
          p_method_factor: methodFactor,
        });
        if (pErr) throw pErr;
        if (!pData?.ok) {
          const msg = promoCodeToMsg(pData?.code);
          setPromoErr(msg);
          throw new Error(msg);
        }
        promoResult = pData;
        couponDiscount = Number(pData.discount_amount || 0);
        finalAmount = Number(pData.final_amount ?? finalAmount);
      }

      // Create sale items
      const saleItems = cart.map(item => ({
        id: item.id,
        name: item.name,
        qty: item.quantity,
        price: item.price,
        source: 'menu',
        unit_label: item.unit_label,
        subtotal: item.price * item.quantity
      }));

      // 1. Create a quick sale record
      const { error: saleError } = await supabase
        .from('quick_sales')
        .insert({
          restaurant_id: restaurant.id,
          items: saleItems,
          subtotal: subtotal,
          final_amount: finalAmount,
          payment_method_id: selectedPaymentMethod,
          payment_method_name: method?.name || 'Unknown',
          customer_name: customerName || clubCustomer?.name || qs.counterFallback,
          sale_type: 'counter',
          ...(promoResult?.customer_id ? { customer_id: promoResult.customer_id } : {}),
          ...(promoResult?.customer_email ? { customer_email: promoResult.customer_email } : {}),
          ...(promoResult?.coupon_code ? { coupon_code: promoResult.coupon_code, discount_amount: couponDiscount } : {}),
        });

      if (saleError) throw saleError;

      // 2. Register in payments table to integrate with cashbox
      const { error: payError } = await supabase
        .from('payments')
        .insert({
          restaurant_id: restaurant.id,
          table_number: 'MOSTRADOR',
          group_name: customerName || clubCustomer?.name || qs.quickSaleFallback,
          amount: Math.max(0, subtotal - couponDiscount),
          final_amount: finalAmount,
          method_id: selectedPaymentMethod,
          items: saleItems
        });

      if (payError) throw payError;

      // 3. Send order to kitchen
      const requiresKitchen = cart.some(item => {
        const cat = (item.category || 'cocina').toLowerCase();
        return cat !== 'bar' && cat !== 'drink' && cat !== 'bebidas' && cat !== 'postres';
      });

      const initialStatus = requiresKitchen ? 'pending' : 'ready';

      const orderItems = cart.map(item => ({
        id: item.id,
        name: item.name,
        qty: item.quantity,
        price: item.price,
        category: item.category || 'cocina'
      }));

      const menuItemsTotal = Math.max(0, subtotal - couponDiscount);

      const { error: orderError } = await supabase
        .from('orders')
        .insert({
          restaurant_id: restaurant.id,
          table_number: 'MOSTRADOR',
          items: orderItems,
          total_amount: menuItemsTotal,
          status: requiresKitchen ? 'pending' : 'delivered',
          kitchen_status: initialStatus,
          group_name: customerName || clubCustomer?.name || qs.counterFallback,
          source: 'quick_sale',
          ...(promoResult?.customer_id ? { customer_id: promoResult.customer_id } : {}),
          ...(promoResult?.customer_email ? { customer_email: promoResult.customer_email } : {}),
          ...(promoResult?.coupon_code ? { coupon_code: promoResult.coupon_code, discount_amount: couponDiscount } : {}),
        });

      if (orderError) throw orderError;

      // 4. Create notification for kitchen panel
      const { error: notifError } = await supabase.from('notifications').insert({
        restaurant_id: restaurant.id,
        table_number: 'MOSTRADOR',
        type: initialStatus === 'ready' ? 'notif_order_ready' : 'new_order',
        message: initialStatus === 'ready' 
          ? `${qs.notifReadyBar} - ${customerName || clubCustomer?.name || qs.counterFallback}` 
          : `${qs.notifNewOrder} - ${customerName || clubCustomer?.name || qs.counterFallback}`,
        status: 'sent',
        group_name: customerName || clubCustomer?.name || qs.counterFallback
      });

      if (notifError) throw notifError;

      toast({ 
        title: t('sale_success'), 
        description: `${t('total')}: $${finalAmount.toFixed(2)}`,
        className: "bg-green-600 text-white"
      });

      if (promoResult?.awarded_coupon?.code) {
        toast({
          title: prt('qs_awarded_banner', { code: promoResult.awarded_coupon.code }),
          duration: 7000,
        });
      }

      setLastSalePrint({
        items: saleItems,
        subtotal: Math.max(0, subtotal - couponDiscount),
        finalAmount,
        methodName: method?.name || '—',
        customerName: (customerName || clubCustomer?.name || '').trim(),
        date: new Date().toISOString(),
      });

      // Reset
      setCart([]);
      setCustomerName('');
      setLookupQuery('');
      setClubCustomer(null);
      setClubCoupons([]);
      setClubEmail('');
      setClubPhone('');
      setRegisterConsent(false);
      setAppliedCoupon(null);
      setCouponInput('');
      setPromoErr('');
    } catch (error) {
      toast({ variant: "destructive", title: t('error'), description: error.message });
    } finally {
      setIsProcessing(false);
    }
  };

  const filteredMenu = menuItems.filter(p => 
    p.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Group menu items by subcategory and sort alphabetically
  const getGroupedMenuItems = (items) => {
    const grouped = {};
    items.forEach(item => {
      const subcategory = item.subcategory || item.category || qs.uncategorized;
      if (!grouped[subcategory]) {
        grouped[subcategory] = [];
      }
      grouped[subcategory].push(item);
    });
    
    Object.keys(grouped).forEach(key => {
      grouped[key].sort((a, b) => a.name.localeCompare(b.name));
    });
    
    return grouped;
  };

  // Render product grid (shared between desktop and mobile)
  const renderProductGrid = () => (
    <>
      <div className="p-4 bg-slate-50 border-b border-slate-100">
        <h2 className="font-bold text-slate-900 flex items-center gap-2 mb-3">
          <ShoppingCart className="w-5 h-5 text-orange-600" />
          {t('quick_sale_counter')}
        </h2>
        
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder={t('search_product')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-lg text-slate-900 text-sm"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
        {filteredMenu.length === 0 ? (
          <div className="text-center py-10 text-slate-400">
            <UtensilsCrossed className="w-12 h-12 mx-auto mb-2 opacity-50" />
            <p>{t('no_menu_items')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {Object.entries(getGroupedMenuItems(filteredMenu)).map(([subcategory, items]) => (
              <div key={subcategory} className="space-y-3">
                <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wide border-b border-slate-200 pb-1">
                  {subcategory}
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {items.map(item => (
                    <button
                      key={item.id}
                      onClick={() => addToCart(item)}
                      className="p-4 bg-slate-50 rounded-xl border border-slate-100 hover:border-orange-300 hover:bg-orange-50 transition-all text-left"
                    >
                      <p className="font-semibold text-slate-900 text-sm truncate">{item.name}</p>
                      <p className="font-bold text-orange-600 mt-1">${item.price?.toFixed(2)}</p>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );

  // Render cart (shared between desktop and mobile)
  const renderCart = () => (
    <>
      <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
        <ShoppingCart className="w-5 h-5" />
        {t('cart_title')} ({cart.length})
      </h3>

      {/* Customer Name */}
      <div className="mb-3 space-y-2">
        <input
          type="text"
          placeholder={qs.customerPlaceholder}
          value={customerName}
          onChange={(e) => setCustomerName(e.target.value)}
          className="w-full px-4 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder:text-slate-500"
        />

        {/* Club de Clientes / Cupón de descuento: solo si promociones o cupones están activos */}
        {(promoCaps.promotions_active || promoCaps.has_active_coupons || appliedCoupon) && (
        <div className="bg-slate-800/80 border border-slate-700 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setPromoOpen((v) => !v)}
            className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold text-orange-300 hover:bg-slate-800"
          >
            <span className="flex items-center gap-1.5">
              <Gift className="w-3.5 h-3.5" />
              {prt('qs_club_toggle')}
              {appliedCoupon && (
                <span className="ml-1 px-1.5 py-0.5 rounded bg-emerald-600 text-white font-mono text-[10px]">
                  {appliedCoupon.code}
                </span>
              )}
            </span>
            {promoOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {promoOpen && (
            <div className="p-3 pt-2 border-t border-slate-700/80 space-y-2.5 text-xs">
              {promoCaps.promotions_active && (
              <>
              {/* Buscar cliente */}
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={lookupQuery}
                  onChange={(e) => setLookupQuery(e.target.value)}
                  placeholder={prt('qs_lookup_ph')}
                  className="flex-1 px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white placeholder:text-slate-500"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={lookingUp || !lookupQuery.trim()}
                  onClick={lookupCustomer}
                  className="h-8 bg-slate-700 border-slate-600 text-white hover:bg-slate-600"
                >
                  {prt('qs_lookup_btn')}
                </Button>
              </div>

              {clubCustomer?.is_registered && (
                <div className="p-2 rounded-lg bg-emerald-950/60 border border-emerald-700/50 text-emerald-200 space-y-1.5">
                  <p className="font-semibold">
                    {prt('qs_customer_found', { name: clubCustomer.name, count: clubCustomer.purchase_count })}
                  </p>
                  {clubCoupons.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {clubCoupons.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => verifyAndApplyCoupon(c.code)}
                          className="px-2 py-0.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-mono text-[11px]"
                        >
                          {c.code} ({c.discount_type === 'percent' ? `${c.discount_value}%` : `$${c.discount_value}`})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {(!clubCustomer || !clubCustomer.is_registered) && (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="email"
                      value={clubEmail}
                      onChange={(e) => setClubEmail(e.target.value)}
                      placeholder={prt('qs_email_ph')}
                      className="px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white placeholder:text-slate-500"
                    />
                    <input
                      type="tel"
                      value={clubPhone}
                      onChange={(e) => setClubPhone(e.target.value)}
                      placeholder={prt('qs_phone_ph')}
                      className="px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white placeholder:text-slate-500"
                    />
                  </div>
                  <label className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={registerConsent}
                      onChange={(e) => setRegisterConsent(e.target.checked)}
                      className="mt-0.5 accent-orange-500 rounded"
                    />
                    <span>{prt('qs_consent_label')}</span>
                  </label>
                </div>
              )}

              </>
              )}

              {/* Aplicar Cupón */}
              {(promoCaps.has_active_coupons || appliedCoupon) && (
              <div className="flex gap-1.5 pt-1 border-t border-slate-700/70">
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => { setCouponInput(e.target.value.toUpperCase()); setPromoErr(''); }}
                  placeholder={prt('qs_coupon_ph')}
                  maxLength={40}
                  className="flex-1 px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white placeholder:text-slate-500 font-mono uppercase"
                />
                {appliedCoupon ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setAppliedCoupon(null)}
                    className="h-8 border-rose-500/60 text-rose-300 hover:bg-rose-950/50"
                  >
                    {prt('qs_coupon_remove')}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={couponChecking || !couponInput.trim() || cart.length === 0}
                    onClick={() => verifyAndApplyCoupon()}
                    className="h-8 bg-orange-600 hover:bg-orange-700 text-white"
                  >
                    <Ticket className="w-3.5 h-3.5 mr-1" />
                    {prt('qs_coupon_apply')}
                  </Button>
                )}
              </div>
              )}

              {promoErr && (
                <p className="text-[11px] text-rose-400 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />{promoErr}
                </p>
              )}
            </div>
          )}
        </div>
        )}
      </div>

      {lastSalePrint && (
        <div className="mb-4 bg-emerald-950/70 border border-emerald-700/60 rounded-xl p-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-emerald-300 truncate">
              {t('sale_success')} · ${Number(lastSalePrint.finalAmount || 0).toFixed(2)}
            </p>
            {lastSalePrint.customerName && (
              <p className="text-[11px] text-slate-300 truncate">{lastSalePrint.customerName}</p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPrintDoc({
                kind: 'kitchen',
                restaurantName: restaurant?.name,
                channelLabel: pt('counter_lbl'),
                customerName: lastSalePrint.customerName,
                date: lastSalePrint.date,
                items: lastSalePrint.items,
              })}
              className="h-7 px-2 text-xs bg-slate-800 border-slate-600 text-white hover:bg-slate-700"
            >
              <Printer className="w-3.5 h-3.5 mr-1" />{pt('print_kitchen')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPrintDoc({
                kind: 'receipt',
                restaurantName: restaurant?.name,
                restaurantPhone: restaurant?.phone,
                restaurantAddress: restaurant?.address,
                channelLabel: pt('counter_lbl'),
                customerName: lastSalePrint.customerName,
                date: lastSalePrint.date,
                items: lastSalePrint.items,
                subtotal: lastSalePrint.subtotal,
                finalAmount: lastSalePrint.finalAmount,
                methodName: lastSalePrint.methodName,
              })}
              className="h-7 px-2 text-xs bg-emerald-700 border-emerald-600 text-white hover:bg-emerald-600"
            >
              <Printer className="w-3.5 h-3.5 mr-1" />{pt('print_receipt')}
            </Button>
            <button
              type="button"
              onClick={() => setLastSalePrint(null)}
              className="p-1 text-slate-400 hover:text-white"
              aria-label={pt('close_btn')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Cart Items */}
      <div className="flex-1 min-h-[96px] overflow-y-auto space-y-2 mb-4 pr-2 custom-scrollbar-dark">
        {cart.length === 0 ? (
          <div className="text-center py-10 text-slate-500">
            <ShoppingCart className="w-12 h-12 mx-auto mb-2 opacity-50" />
            <p>{t('cart_empty')}</p>
          </div>
        ) : (
          cart.map(item => (
            <div key={item.cartId} className="bg-slate-800 p-3 rounded-lg flex items-center justify-between">
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-orange-500"></span>
                  <p className="font-medium text-sm truncate">{item.name}</p>
                </div>
                <p className="text-xs text-slate-400">
                  ${item.price?.toFixed(2)} x {item.quantity}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <p className="font-bold text-green-400 mr-2">
                  ${(item.price * item.quantity).toFixed(2)}
                </p>
                <Button 
                  size="icon" 
                  variant="ghost" 
                  className="h-7 w-7 text-slate-400 hover:text-white"
                  onClick={() => updateCartQuantity(item.cartId, -1)}
                >
                  <Minus className="w-4 h-4" />
                </Button>
                <span className="w-6 text-center text-sm">{item.quantity}</span>
                <Button 
                  size="icon" 
                  variant="ghost" 
                  className="h-7 w-7 text-slate-400 hover:text-white"
                  onClick={() => updateCartQuantity(item.cartId, 1)}
                >
                  <Plus className="w-4 h-4" />
                </Button>
                <Button 
                  size="icon" 
                  variant="ghost" 
                  className="h-7 w-7 text-red-400 hover:text-red-300"
                  onClick={() => removeFromCart(item.cartId)}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Payment Section */}
      <div className="bg-slate-800 p-4 rounded-xl space-y-4">
        <div className="flex justify-between items-center">
          <span className="text-slate-400">{t('subtotal')}</span>
          <span>${calculateTotal().toFixed(2)}</span>
        </div>
        {appliedCoupon && computeCouponDiscount(calculateTotal()) > 0 && (
          <div className="flex justify-between items-center text-sm text-emerald-400">
            <span>{prt('qs_coupon_discount')} ({appliedCoupon.code})</span>
            <span>-${computeCouponDiscount(calculateTotal()).toFixed(2)}</span>
          </div>
        )}

        {/* Payment Methods */}
        <div>
          <label className="text-xs text-slate-400 mb-2 block">{t('payment_method')}</label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {paymentMethods.map(method => (
              <button
                key={method.id}
                onClick={() => setSelectedPaymentMethod(method.id)}
                className={`p-2 rounded-lg text-xs border transition-all flex flex-col items-center gap-1 ${
                  selectedPaymentMethod === method.id 
                    ? 'bg-orange-600 border-orange-500 text-white' 
                    : 'bg-slate-700 border-slate-600 text-slate-300 hover:bg-slate-600'
                }`}
              >
                {method.kind === 'cash' ? <DollarSign className="w-4 h-4" /> : <CreditCard className="w-4 h-4" />}
                <span>{method.name}</span>
                {method.modifier_type !== 'none' && (
                  <span className={`text-[10px] px-1 rounded ${method.modifier_type === 'discount' ? 'bg-green-500' : 'bg-red-500'}`}>
                    {method.modifier_type === 'discount' ? '-' : '+'}{method.modifier_value}%
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="sticky bottom-0 -mx-4 -mb-4 px-4 pb-4 pt-3 bg-slate-800 rounded-b-xl border-t border-slate-700 space-y-3 shadow-[0_-8px_12px_-6px_rgba(0,0,0,0.5)]">
        <div className="flex justify-between items-center text-2xl font-bold">
          <span>{t('total')}</span>
          <span className="text-green-400">${calculateFinalTotal().toFixed(2)}</span>
        </div>

        <Button 
          onClick={processQuickSale} 
          disabled={cart.length === 0 || isProcessing}
          className="w-full bg-green-600 hover:bg-green-700 h-14 text-lg"
        >
          <Check className="w-5 h-5 mr-2" />
          {isProcessing ? t('processing_sale') : t('process_sale')}
        </Button>
        </div>
      </div>
    </>
  );

  return (
    <div className="relative">
      {/* Desktop Layout - Side by Side */}
      <div className="hidden lg:grid lg:grid-cols-12 gap-6 h-[calc(100vh-250px)]">
        {/* Left: Products */}
        <div className="lg:col-span-7 bg-white rounded-2xl shadow-sm overflow-hidden flex flex-col">
          {renderProductGrid()}
        </div>

        {/* Right: Cart & Payment */}
        <div className="lg:col-span-5 bg-slate-900 rounded-2xl p-6 text-white flex flex-col overflow-y-auto">
          {renderCart()}
        </div>
      </div>

      {/* Mobile Layout - Toggled Views */}
      <div className="lg:hidden">
        {/* Products View */}
        {mobileView === 'products' && (
          <div className="bg-white rounded-2xl shadow-sm overflow-hidden flex flex-col h-[calc(100vh-280px)] pb-20">
            {renderProductGrid()}
          </div>
        )}

        {/* Cart View */}
        {mobileView === 'cart' && (
          <div className="bg-slate-900 rounded-2xl p-6 text-white flex flex-col h-[calc(100vh-280px)] pb-20 overflow-y-auto">
            {renderCart()}
          </div>
        )}

        {/* Mobile Bottom Navigation */}
        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 shadow-lg z-50">
          <div className="grid grid-cols-2 max-w-lg mx-auto">
            <button
              onClick={() => setMobileView('products')}
              aria-label={t('switch_to_products') || qs.viewProducts}
              className={`flex flex-col items-center gap-1 py-3 transition-colors ${
                mobileView === 'products' 
                  ? 'text-orange-600 bg-orange-50' 
                  : 'text-slate-500 hover:bg-slate-50'
              }`}
            >
              <UtensilsCrossed className="w-6 h-6" />
              <span className="text-xs font-medium">{t('menu_items_tab')}</span>
            </button>
            <button
              onClick={() => setMobileView('cart')}
              aria-label={t('switch_to_cart') || qs.viewCart}
              className={`flex flex-col items-center gap-1 py-3 transition-colors relative ${
                mobileView === 'cart' 
                  ? 'text-orange-600 bg-orange-50' 
                  : 'text-slate-500 hover:bg-slate-50'
              }`}
            >
              <div className="relative">
                <ShoppingCart className="w-6 h-6" />
                {cart.length > 0 && (
                  <span className="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center">
                    {cart.length}
                  </span>
                )}
              </div>
              <span className="text-xs font-medium">{t('cart_title')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* eslint-disable-next-line react/no-unknown-property */}
      <style jsx>{`
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #e2e8f0; border-radius: 10px; }

        .custom-scrollbar-dark::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar-dark::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar-dark::-webkit-scrollbar-thumb { background: #334155; border-radius: 10px; }
      `}</style>
      <PrintTicketDialog doc={printDoc} open={Boolean(printDoc)} onClose={() => setPrintDoc(null)} />
    </div>
  );
};

export default AdminQuickSale;
