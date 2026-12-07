import React, { useState, useEffect } from 'react';
import { ShoppingCart, UtensilsCrossed, Plus, Minus, Trash2, CreditCard, DollarSign, Search, Check, Printer, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { usePrintT } from '@/lib/printI18n';
import PrintTicketDialog from '@/components/PrintTicketDialog';

const AdminQuickSale = ({ restaurant }) => {
  const { toast } = useToast();
  const { t } = useSettings();
  const pt = usePrintT();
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

  useEffect(() => {
    if (restaurant) {
      fetchMenuItems();
      fetchPaymentMethods();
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

  const calculateFinalTotal = () => {
    const subtotal = calculateTotal();
    if (!selectedPaymentMethod) return subtotal;
    
    const method = paymentMethods.find(m => m.id === selectedPaymentMethod);
    if (!method) return subtotal;

    if (method.modifier_type === 'discount') {
      return subtotal * (1 - (method.modifier_value / 100));
    } else if (method.modifier_type === 'tax') {
      return subtotal * (1 + (method.modifier_value / 100));
    }
    return subtotal;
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

    setIsProcessing(true);
    try {
      const subtotal = calculateTotal();
      const finalAmount = calculateFinalTotal();
      const method = paymentMethods.find(m => m.id === selectedPaymentMethod);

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
          customer_name: customerName || 'Mostrador',
          sale_type: 'counter'
        });

      if (saleError) throw saleError;

      // 2. Register in payments table to integrate with cashbox
      const { error: payError } = await supabase
        .from('payments')
        .insert({
          restaurant_id: restaurant.id,
          table_number: 'MOSTRADOR',
          group_name: customerName || 'Venta Rápida',
          amount: subtotal,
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

      const menuItemsTotal = cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);

      const { error: orderError } = await supabase
        .from('orders')
        .insert({
          restaurant_id: restaurant.id,
          table_number: 'MOSTRADOR',
          items: orderItems,
          total_amount: menuItemsTotal,
          status: requiresKitchen ? 'pending' : 'delivered',
          kitchen_status: initialStatus,
          group_name: customerName || 'Mostrador',
          source: 'quick_sale'
        });

      if (orderError) throw orderError;

      // 4. Create notification for kitchen panel
      const { error: notifError } = await supabase.from('notifications').insert({
        restaurant_id: restaurant.id,
        table_number: 'MOSTRADOR',
        type: initialStatus === 'ready' ? 'notif_order_ready' : 'new_order',
        message: initialStatus === 'ready' 
          ? `Pedido Listo (Bar) Mostrador - ${customerName || 'Mostrador'}` 
          : `Nueva orden Mostrador - ${customerName || 'Mostrador'}`,
        status: 'sent',
        group_name: customerName || 'Mostrador'
      });

      if (notifError) throw notifError;

      toast({ 
        title: t('sale_success'), 
        description: `${t('total')}: $${finalAmount.toFixed(2)}`,
        className: "bg-green-600 text-white"
      });

      setLastSalePrint({
        items: saleItems,
        subtotal,
        finalAmount,
        methodName: method?.name || '—',
        customerName: customerName.trim(),
        date: new Date().toISOString(),
      });

      // Reset
      setCart([]);
      setCustomerName('');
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
      const subcategory = item.subcategory || item.category || 'Sin categoría';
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
      <div className="mb-4">
        <input
          type="text"
          placeholder="Nombre del Cliente (Opcional)"
          value={customerName}
          onChange={(e) => setCustomerName(e.target.value)}
          className="w-full px-4 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder:text-slate-500"
        />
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
              aria-label={t('switch_to_products') || 'Ver productos'}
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
              aria-label={t('switch_to_cart') || 'Ver carrito'}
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
