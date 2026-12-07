import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import { LogOut, Bell, Armchair, ArrowLeft, Plus, Minus, Loader2, Receipt, CheckCircle2, Search, UtensilsCrossed, Package } from 'lucide-react';
import { Button } from '@/components/ui/button';
import RestaurantLogo from '@/components/RestaurantLogo';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import { supabase } from '@/lib/customSupabaseClient';
import { useWaiterT } from '@/lib/waiterI18n';
import PushAlertsBanner from '@/components/PushAlertsBanner';
import WaitTimer from '@/components/ui/WaitTimer';
import { logoutPush } from '@/lib/onesignal';
import InventoryManager from '@/components/InventoryManager';
import { useInvT } from '@/lib/inventoryI18n';
import { fetchEntitlements, hasModule } from '@/lib/subscription';
import TabBadge from '@/components/ui/TabBadge';
import { useAppBadge } from '@/lib/appBadge';

const ALERT_TYPES = ['notif_order_ready', 'call_waiter', 'request_bill', 'helper_took', 'order'];
const ALERT_KEY = { notif_order_ready: 'n_ready', call_waiter: 'n_call', request_bill: 'n_bill', helper_took: 'n_bill', order: 'n_order' };
const CLOSED = ['paid', 'cancelled'];
// Qué avisos son más urgentes: se muestran primero en la tarjeta de la mesa
const URGENCY = ['call_waiter', 'request_bill', 'notif_order_ready', 'order', 'helper_took'];
const num = (v) => parseInt(v, 10);
const byNumber = (a, b) => num(a.table_number) - num(b.table_number);

// Un ítem va a la cocina si está asignado a "cocina" (misma regla que usa KitchenPanel para mostrarlo).
const itemStation = (m) => String(m.assigned_to || m.category || 'cocina').toLowerCase();
const needsKitchen = (items) => items.some((i) => ['cocina', 'kitchen'].includes(itemStation(i)));

const WaiterPanel = ({ onLogout, restaurant }) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const { formatTime } = useSettings();
  const wt = useWaiterT();
  const iv = useInvT();
  const [entitlements, setEntitlements] = useState(null);
  const meta = user?.app_metadata || {};
  const waiterId = meta.waiter_id;
  const rid = restaurant?.id;
  useEffect(() => {
    if (!rid) return;
    fetchEntitlements(supabase, rid).then(setEntitlements).catch(() => setEntitlements(null));
  }, [rid]);
  const inventoryOn = hasModule(entitlements, 'inventory') && restaurant?.inventory_enabled !== false;

  const [tab, setTab] = useState('tables');          // tables | alerts | inventory
  const [showAll, setShowAll] = useState(false);
  const [waiters, setWaiters] = useState([]);
  const [tables, setTables] = useState([]);
  const [assign, setAssign] = useState({});           // table_number -> waiter_id
  const [orders, setOrders] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [menu, setMenu] = useState([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [selected, setSelected] = useState(null);      // table_number abierto
  const [ordering, setOrdering] = useState(false);
  const [cart, setCart] = useState([]);
  const [query, setQuery] = useState('');
  const [sending, setSending] = useState(false);
  const seenAlerts = useRef(null);                    // null hasta la primera carga: no avisar lo ya existente

  const me = waiters.find((w) => w.id === waiterId);

  const load = useCallback(async () => {
    if (!rid) return;
    try {
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const [w, tb, a, o, n] = await Promise.all([
        supabase.from('waiters').select('id,name').eq('restaurant_id', rid),
        supabase.from('tables').select('*').eq('restaurant_id', rid),
        supabase.from('table_assignments').select('table_number,waiter_id').eq('restaurant_id', rid),
        supabase.from('orders').select('*').eq('restaurant_id', rid).gte('created_at', since).not('status', 'in', `(${CLOSED.join(',')})`).order('created_at'),
        supabase.from('notifications').select('*').eq('restaurant_id', rid).eq('status', 'sent').in('type', ALERT_TYPES).gte('created_at', since).order('created_at', { ascending: false }),
      ]);
      if ([w, tb, a, o, n].some((r) => r.error)) { setOffline(true); return; }
      setOffline(false);
      setWaiters(w.data || []);
      setTables((tb.data || []).filter((x) => x.is_active !== false).sort(byNumber));
      const map = Object.fromEntries((a.data || []).filter((x) => x.waiter_id).map((x) => [x.table_number, x.waiter_id]));
      setAssign(map);
      setOrders((o.data || []).filter((x) => Array.isArray(x.items)));
      // Avisos míos: dirigidos a mí o de una mesa que tengo asignada (los de mesas sin mozo los ve cualquiera)
      const mine = (n.data || []).filter((x) => (x.waiter_id ? x.waiter_id === waiterId : !map[x.table_number] || map[x.table_number] === waiterId));
      if (seenAlerts.current) {
        const fresh = mine.filter((x) => !seenAlerts.current.has(x.id));
        if (fresh.length) {
          if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
          fresh.slice(0, 3).forEach((x) => toast({ title: `🔔 ${wt(ALERT_KEY[x.type])} · ${wt('table')} ${x.table_number}` }));
        }
      }
      seenAlerts.current = new Set(mine.map((x) => x.id));
      setAlerts(mine);
    } catch {
      setOffline(true);
    } finally {
      setLoading(false);
    }
  }, [rid, waiterId, toast, wt]);

  const loadMenu = useCallback(async () => {
    if (!rid) return;
    const { data } = await supabase.from('menu_items').select('*').eq('restaurant_id', rid).eq('show_in_salon', true).order('name');
    setMenu(data || []);
  }, [rid]);

  useEffect(() => { load(); loadMenu(); }, [load, loadMenu]);

  // QR de mesa escaneado con sesión de mozo: abre esa mesa (si es de otro, queda en modo ayuda; si es mía, avisa).
  const qrHandled = useRef(false);
  useEffect(() => {
    if (loading || qrHandled.current) return;
    const qr = sessionStorage.getItem('qr_mesa');
    const qrRid = sessionStorage.getItem('qr_restaurant_id');
    if (!qr || (qrRid && qrRid !== rid)) return;
    qrHandled.current = true;
    sessionStorage.removeItem('qr_mesa'); sessionStorage.removeItem('qr_restaurant_id');
    if (!tables.some((x) => String(x.table_number) === String(qr))) { toast({ variant: 'destructive', title: wt('qr_other_closed') }); return; }
    if (assign[qr] === waiterId) { toast({ title: wt('own_table_qr') }); return; }
    setShowAll(true); openTable(qr);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, tables, assign]);

  // Si se corta internet o el equipo despierta, recarga las mesas y pedidos
  useReconnectRefresh(load);

  // Tiempo real + respaldo (30 s) + al volver a primer plano. Los cambios se agrupan en un solo refetch.
  useEffect(() => {
    if (!rid) return undefined;
    let timer = null;
    const soon = () => { clearTimeout(timer); timer = setTimeout(load, 250); };
    const f = `restaurant_id=eq.${rid}`;
    const ch = supabase.channel(`waiter_${rid}_${waiterId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: f }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tables', filter: f }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'table_assignments', filter: f }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: f }, soon)
      .subscribe(reconnectHandler(load));
    const poll = setInterval(load, 30000);
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearTimeout(timer); clearInterval(poll); supabase.removeChannel(ch); document.removeEventListener('visibilitychange', onVis); };
  }, [rid, waiterId, load]);

  // Pantalla encendida mientras se trabaja
  useEffect(() => {
    let lock = null;
    const ask = async () => { try { if ('wakeLock' in navigator) lock = await navigator.wakeLock.request('screen'); } catch { /* no disponible */ } };
    ask();
    const onVis = () => { if (document.visibilityState === 'visible') ask(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); if (lock) lock.release().catch(() => {}); };
  }, []);

  const fail = (err) => toast({ variant: 'destructive', title: wt('error'), description: err?.message || String(err) });
  const waiterName = (id) => waiters.find((w) => w.id === id)?.name || '';
  // Mesa de otro mozo: puedo ayudar; el pedido queda a nombre del dueño y yo quedo registrado como quien ayudó.
  // Comandas listas que tomé como ayudante y todavía no acepté ni rechacé
  const handoffs = useMemo(() => orders.filter((o) => o.helped_by_waiter_id === waiterId && o.kitchen_status === 'ready' && o.status !== 'delivered' && !o.claim_status), [orders, waiterId]);
  const seenHandoffs = useRef(null);
  useEffect(() => {
    const ids = new Set(handoffs.map((o) => o.id));
    if (seenHandoffs.current && handoffs.some((o) => !seenHandoffs.current.has(o.id))) {
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
      handoffs.filter((o) => !seenHandoffs.current.has(o.id)).slice(0, 3).forEach((o) => toast({ title: `🔔 ${wt('n_ready')} · ${wt('table')} ${o.table_number}` }));
    }
    seenHandoffs.current = ids;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handoffs]);
  const claim = async (o, accept) => {
    const { error } = await supabase.rpc('waiter_claim_order', { p_order: o.id, p_accept: accept });
    if (error) fail(error);
    load();
  };
  const ownerOf = (tn) => assign[tn] || null;
  const isHelping = (tn) => { const o = ownerOf(tn); return !!o && o !== waiterId; };

  // Avisos sin atender por mesa (solo los míos): sirven para marcar cada mesa y para los contadores de las solapas
  const alertsByTable = useMemo(() => {
    const map = {};
    alerts.forEach((a) => {
      const k = String(a.table_number);
      (map[k] = map[k] || []).push(a);
    });
    Object.values(map).forEach((list) => list.sort((x, y) => URGENCY.indexOf(x.type) - URGENCY.indexOf(y.type)));
    return map;
  }, [alerts]);
  const tablesWithAlerts = Object.keys(alertsByTable).length;
  // El mismo total sobre el icono de la app instalada
  useAppBadge(alerts.length + handoffs.length);

  const ordersOf = useCallback((tn) => orders.filter((o) => String(o.table_number) === String(tn)), [orders]);
  const visibleTables = useMemo(() => (showAll ? tables : tables.filter((x) => assign[x.table_number] === waiterId)), [showAll, tables, assign, waiterId]);

  // ---- Acciones ----
  const openTable = (tn) => { setSelected(tn); setOrdering(false); setCart([]); setQuery(''); };

  const addItem = (item) => setCart((c) => {
    const i = c.findIndex((x) => x.id === item.id);
    if (i >= 0) return c.map((x, k) => (k === i ? { ...x, qty: x.qty + 1 } : x));
    return [...c, { id: item.id, name: item.name, price: Number(item.price) || 0, qty: 1, category: item.category || 'cocina', assigned_to: item.assigned_to || null }];
  });
  const changeQty = (id, d) => setCart((c) => c.map((x) => (x.id === id ? { ...x, qty: x.qty + d } : x)).filter((x) => x.qty > 0));

  const sendOrder = async () => {
    if (!cart.length || sending) return;
    setSending(true);
    try {
      const items = cart.map((x) => ({ id: x.id, name: x.name, qty: x.qty, price: x.price, category: x.category, ...(x.assigned_to ? { assigned_to: x.assigned_to } : {}) }));
      const toKitchen = needsKitchen(items);
      if (isHelping(String(selected))) {
        const { error: hErr } = await supabase.rpc('waiter_help_order', { p_table: String(selected), p_items: items, p_to_kitchen: toKitchen });
        if (hErr) throw hErr;
        toast({ title: wt('sent_ok') });
        setCart([]); setOrdering(false);
        load();
        return;
      }
      const { error } = await supabase.from('orders').insert({
        restaurant_id: rid, table_number: String(selected), items,
        total_amount: items.reduce((s, i) => s + i.price * i.qty, 0),
        status: 'pending', kitchen_status: toKitchen ? 'pending' : 'ready',
        group_name: 'General', source: 'waiter', waiter_id: waiterId, waiter_name: me?.name || meta.name || null,
      });
      if (error) throw error;
      if (toKitchen) {
        const { error: nErr } = await supabase.from('notifications').insert({
          restaurant_id: rid, table_number: String(selected), type: 'new_order', status: 'sent',
          message: `Nueva orden Mesa ${selected}`, group_name: 'General', waiter_id: waiterId,
        });
        if (nErr) console.error('notification:', nErr);
      }
      const tb = tables.find((x) => String(x.table_number) === String(selected));
      if (tb && tb.status !== 'ocupada') await supabase.from('tables').update({ status: 'ocupada', reserved_by: null, reservation_date: null }).eq('id', tb.id);
      toast({ title: wt('sent_ok') });
      setCart([]); setOrdering(false);
      load();
    } catch (err) { fail(err); } finally { setSending(false); }
  };

  const deliver = async (order) => {
    if (order.claim_status === 'accepted' && order.claimed_by_waiter_id === waiterId) {
      const { error: rErr } = await supabase.rpc('waiter_deliver_order', { p_order: order.id });
      if (rErr) return fail(rErr);
      return load();
    }
    const { error } = await supabase.from('orders').update({ status: 'delivered' }).eq('id', order.id).eq('restaurant_id', rid);
    if (error) return fail(error);
    load();
  };

  const resolveAlert = async (a) => {
    setAlerts((prev) => prev.filter((x) => x.id !== a.id));
    const { error } = await supabase.from('notifications').update({ status: 'read' }).eq('id', a.id).eq('restaurant_id', rid);
    if (error) { fail(error); load(); }
  };

  // ---- Vistas ----
  const statusChip = (tb) => {
    const open = ordersOf(tb.table_number).length > 0;
    if (tb.status === 'reservada') return ['bg-amber-500/20 text-amber-300', wt('reserved')];
    if (tb.status === 'ocupada' || open) return ['bg-red-500/20 text-red-300', wt('busy')];
    return ['bg-green-500/20 text-green-300', wt('free')];
  };

  const orderState = (o) => {
    if (o.status === 'delivered') return [wt('delivered'), 'text-slate-400'];
    if (o.kitchen_status === 'ready') return [wt('ready'), 'text-green-400'];
    if (o.kitchen_status === 'cooking') return [wt('cooking'), 'text-amber-400'];
    return [wt('pending'), 'text-sky-400'];
  };

  // Al salir, este dispositivo deja de recibir los avisos de este mozo (importante si el celular se comparte).
  const handleLogout = async () => { await logoutPush(); onLogout?.(); };
  const pushTags = useMemo(() => ({ role: 'waiter', restaurant_id: rid || '' }), [rid]);

  const header = (
    <div className="sticky top-0 z-20 bg-slate-900/95 backdrop-blur border-b border-slate-700">
      <div className="px-4 py-3 flex items-center justify-between">
        <div className="min-w-0 flex items-center gap-3">
          <RestaurantLogo logoUrl={restaurant?.logo_url} name={restaurant?.name} className="w-12 h-12" textClass="text-xl" ringClass="border-2 border-slate-600" />
          <div className="min-w-0">
            <p className="font-bold text-white truncate">{restaurant?.name}</p>
            <p className="text-xs text-slate-400">{wt('waiter')}{me?.name ? ` · ${me.name}` : ''}</p>
          </div>
          <div className="flex flex-col items-center pl-3 border-l border-slate-700 shrink-0">
            <img src={`${import.meta.env.BASE_URL}icons/icon-192x192.png`} alt="Alas Delivery" className="w-6 h-6 rounded-full object-cover border border-slate-600" />
            <span className="text-[7px] font-bold text-orange-400 uppercase tracking-widest mt-0.5">Alas Delivery</span>
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={handleLogout} className="text-slate-300"><LogOut className="w-4 h-4 mr-1" />{wt('logout')}</Button>
      </div>
      <PushAlertsBanner externalId={waiterId ? `waiter_${waiterId}` : null} tags={pushTags} />
    </div>
  );

  if (loading) return <div className="min-h-screen bg-slate-900 flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-orange-500" /></div>;

  // ---- Mesa abierta ----
  if (selected != null) {
    const tb = tables.find((x) => String(x.table_number) === String(selected));
    const tOrders = ordersOf(selected);
    const bill = tOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const q = query.trim().toLowerCase();
    const filtered = menu.filter((m) => !q || m.name.toLowerCase().includes(q));
    const groups = filtered.reduce((acc, m) => { const k = m.subcategory || m.category || '—'; (acc[k] = acc[k] || []).push(m); return acc; }, {});
    const cartTotal = cart.reduce((s, x) => s + x.price * x.qty, 0);

    return (
      <div className="min-h-screen bg-slate-900 text-white pb-32">
        {header}
        <div className="p-4 space-y-4 max-w-2xl mx-auto">
          <button onClick={() => (ordering ? setOrdering(false) : setSelected(null))} className="flex items-center gap-1 text-slate-300 text-sm"><ArrowLeft className="w-4 h-4" />{wt('back')}</button>
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-bold">{wt('table')} {selected}</h2>
            {tb && <span className={`text-xs font-semibold px-2 py-1 rounded-full ${statusChip(tb)[0]}`}>{statusChip(tb)[1]}</span>}
          </div>
          {isHelping(String(selected)) && <p className="text-sm text-sky-300">{wt('helping')} {waiterName(ownerOf(String(selected)))}</p>}
          {tb?.status === 'reservada' && tb.reserved_by && <p className="text-sm text-amber-300">{wt('reserved_by')} {tb.reserved_by}</p>}

          {!ordering ? (
            <>
              <Button onClick={() => setOrdering(true)} className="w-full h-12 text-base bg-orange-600 hover:bg-orange-700 text-white"><UtensilsCrossed className="w-5 h-5 mr-2" />{wt('take_order')}</Button>
              <h3 className="font-semibold text-slate-300 pt-2">{wt('open_orders')}</h3>
              {tOrders.length === 0 ? <p className="text-slate-500 text-sm">{wt('no_orders')}</p> : (
                <div className="space-y-3">
                  {tOrders.map((o) => {
                    const [label, color] = orderState(o);
                    const mineOrder = o.claim_status === 'accepted' ? o.claimed_by_waiter_id === waiterId : (!o.waiter_id || o.waiter_id === waiterId);
                    return (
                      <div key={o.id} className="bg-slate-800 rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className={`font-semibold ${color}`}>{label}</span>
                          <span className="text-slate-500">{formatTime(o.created_at)}{o.waiter_id && o.waiter_id !== waiterId ? ` · ${wt('other_waiter')} ${waiterName(o.waiter_id)}` : ''}{o.helped_by_name ? ` · ${o.helped_by_name} ${o.claim_status === 'accepted' ? wt('taken_by') : wt('helped_by')}` : ''}</span>
                        </div>
                        <ul className="text-sm space-y-0.5">
                          {o.items.map((i, k) => <li key={k} className="flex justify-between"><span>{i.qty}× {i.name}</span><span className="text-slate-400">${(Number(i.price) * Number(i.qty)).toLocaleString()}</span></li>)}
                        </ul>
                        {o.status !== 'delivered' && o.kitchen_status === 'ready' && mineOrder && (
                          <Button size="sm" onClick={() => deliver(o)} className="w-full bg-green-600 hover:bg-green-700 text-white"><CheckCircle2 className="w-4 h-4 mr-1" />{wt('deliver')}</Button>
                        )}
                      </div>
                    );
                  })}
                  <div className="flex justify-between font-bold text-lg px-1"><span>{wt('total')}</span><span>${bill.toLocaleString()}</span></div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-3 text-slate-500" />
                <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={wt('search')} className="pl-9 bg-slate-800 border-slate-700 text-white" />
              </div>
              {menu.length === 0 ? <p className="text-slate-500 text-sm">{wt('no_menu')}</p> : Object.entries(groups).map(([g, list]) => (
                <div key={g} className="space-y-2">
                  <h4 className="text-xs uppercase tracking-wider text-slate-500">{g}</h4>
                  {list.map((m) => {
                    const inCart = cart.find((x) => x.id === m.id);
                    return (
                      <div key={m.id} className="bg-slate-800 rounded-xl p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0"><p className="font-medium truncate">{m.name}</p><p className="text-sm text-slate-400">${Number(m.price).toLocaleString()}</p></div>
                        {inCart ? (
                          <div className="flex items-center gap-2">
                            <button onClick={() => changeQty(m.id, -1)} className="w-9 h-9 rounded-full bg-slate-700 flex items-center justify-center"><Minus className="w-4 h-4" /></button>
                            <span className="w-6 text-center font-bold">{inCart.qty}</span>
                            <button onClick={() => changeQty(m.id, 1)} className="w-9 h-9 rounded-full bg-orange-600 flex items-center justify-center"><Plus className="w-4 h-4" /></button>
                          </div>
                        ) : (
                          <button onClick={() => addItem(m)} className="w-9 h-9 rounded-full bg-orange-600 flex items-center justify-center"><Plus className="w-4 h-4" /></button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </>
          )}
        </div>

        {ordering && (
          <div className="fixed bottom-0 inset-x-0 bg-slate-800 border-t border-slate-700 p-4">
            <div className="max-w-2xl mx-auto space-y-2">
              {cart.length === 0 ? <p className="text-center text-slate-500 text-sm">{wt('empty_cart')}</p> : (
                <>
                  <p className="text-sm text-slate-300 truncate">{cart.map((x) => `${x.qty}× ${x.name}`).join(' · ')}</p>
                  <Button onClick={sendOrder} disabled={sending} className="w-full h-12 text-base bg-green-600 hover:bg-green-700 text-white">
                    {sending ? <><Loader2 className="w-5 h-5 mr-2 animate-spin" />{wt('sending')}</> : `${wt('send')} · $${cartTotal.toLocaleString()}`}
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---- Lista de mesas / avisos ----
  return (
    <div className="min-h-screen bg-slate-900 text-white pb-24">
      {header}
      {offline && <div className="bg-amber-600 text-white text-xs text-center py-1">{wt('offline')}</div>}
      <div className="p-4 max-w-2xl mx-auto space-y-4">
        {tab === 'inventory' ? (
          <div className="bg-slate-100 text-slate-900 rounded-xl p-3"><InventoryManager restaurant={restaurant} role="waiter" /></div>
        ) : tab === 'tables' ? (
          <>
            <div className="flex gap-2">
              <button onClick={() => setShowAll(false)} className={`px-4 py-1.5 rounded-full text-sm ${!showAll ? 'bg-orange-600' : 'bg-slate-800 text-slate-400'}`}>{wt('mine')}</button>
              <button onClick={() => setShowAll(true)} className={`px-4 py-1.5 rounded-full text-sm ${showAll ? 'bg-orange-600' : 'bg-slate-800 text-slate-400'}`}>{wt('all')}</button>
            </div>
            {visibleTables.length === 0 ? <p className="text-slate-500 text-sm">{showAll ? wt('no_tables') : wt('no_mine')}</p> : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {visibleTables.map((tb) => {
                  const [chip, label] = statusChip(tb);
                  const open = ordersOf(tb.table_number);
                  const hasReady = open.some((o) => o.kitchen_status === 'ready' && o.status !== 'delivered');
                  const owner = assign[tb.table_number];
                  const tAlerts = alertsByTable[String(tb.table_number)] || [];
                  const urgent = tAlerts.some((a) => a.type === 'call_waiter' || a.type === 'request_bill');
                  return (
                    <button key={tb.id} onClick={() => openTable(tb.table_number)} className={`relative text-left bg-slate-800 rounded-xl p-4 space-y-2 active:scale-[0.98] transition ${urgent ? 'ring-2 ring-red-500' : hasReady ? 'ring-2 ring-green-500' : ''}`}>
                      {tAlerts.length > 0 && (
                        <span className={`absolute -top-2 -right-2 z-10 flex items-center gap-0.5 rounded-full px-2 h-6 text-xs font-bold text-white shadow-lg ${urgent ? 'bg-red-500 animate-pulse' : 'bg-green-600'}`}>
                          <Bell className="w-3 h-3" />{tAlerts.length}
                        </span>
                      )}
                      <div className="flex items-center justify-between"><span className="text-xl font-bold">{tb.table_number}</span><span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${chip}`}>{label}</span></div>
                      {tAlerts.length > 0 && (
                        <div className="flex items-center justify-between gap-2">
                          <p className={`text-xs font-semibold ${urgent ? 'text-red-300' : 'text-green-300'}`}>{wt(ALERT_KEY[tAlerts[0].type])}</p>
                          <WaitTimer since={tAlerts.reduce((m, a) => (a.created_at < m ? a.created_at : m), tAlerts[0].created_at)} />
                        </div>
                      )}
                      {open.length > 0 && <p className="text-xs text-slate-400 flex items-center gap-1"><Receipt className="w-3 h-3" />{open.length} · ${open.reduce((s, o) => s + Number(o.total_amount || 0), 0).toLocaleString()}</p>}
                      {showAll && owner && owner !== waiterId && <p className="text-[11px] text-slate-500 truncate">{waiterName(owner)}</p>}
                    </button>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          alerts.length === 0 && handoffs.length === 0 ? <p className="text-slate-500 text-sm">{wt('no_alerts')}</p> : (
            <div className="space-y-2">
              {handoffs.map((o) => (
                <div key={o.id} className="bg-sky-950 border border-sky-700 rounded-xl p-3 space-y-2">
                  <p className="font-semibold">{wt('n_ready')} · {wt('table')} {o.table_number} <span className="text-sky-300 text-xs font-normal">({wt('other_waiter')} {waiterName(o.waiter_id)})</span></p>
                  <p className="text-sm text-slate-300">{wt('handoff_q')}</p>
                  <div className="flex gap-2">
                    <Button size="sm" className="flex-1 bg-green-600 hover:bg-green-700 text-white" onClick={() => claim(o, true)}>{wt('accept')}</Button>
                    <Button size="sm" variant="outline" className="flex-1 border-slate-600 text-slate-200" onClick={() => claim(o, false)}>{wt('reject')}</Button>
                  </div>
                </div>
              ))}
              {alerts.map((a) => (
                <div key={a.id} className="bg-slate-800 rounded-xl p-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">{a.type === 'helper_took' ? `${a.message || ''} ${wt('helper_took_txt')} ${wt('table')} ${a.table_number}` : `${wt(ALERT_KEY[a.type])} · ${wt('table')} ${a.table_number}`}</p>
                    <p className="text-xs text-slate-500">{formatTime(a.created_at)}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" className="border-slate-600 text-slate-200" onClick={() => { setTab('tables'); openTable(a.table_number); }}>{wt('table')}</Button>
                    <Button size="sm" className="bg-slate-100 text-slate-900" onClick={() => resolveAlert(a)}>{wt('done')}</Button>
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </div>

      <nav className={`fixed bottom-0 inset-x-0 bg-slate-800 border-t border-slate-700 grid ${inventoryOn ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <button onClick={() => setTab('tables')} className={`py-3 flex flex-col items-center gap-0.5 text-xs relative ${tab === 'tables' ? 'text-orange-400' : 'text-slate-400'}`}>
          <Armchair className="w-5 h-5" />{wt('tables')}
          <TabBadge count={tablesWithAlerts} className="absolute top-1.5 left-1/2 ml-2" />
        </button>
        <button onClick={() => setTab('alerts')} className={`py-3 flex flex-col items-center gap-0.5 text-xs relative ${tab === 'alerts' ? 'text-orange-400' : 'text-slate-400'}`}>
          <Bell className="w-5 h-5" />{wt('alerts')}
          <TabBadge count={alerts.length + handoffs.length} className="absolute top-1.5 left-1/2 ml-2" />
        </button>
        {inventoryOn && <button onClick={() => setTab('inventory')} className={`py-3 flex flex-col items-center gap-0.5 text-xs ${tab === 'inventory' ? 'text-orange-400' : 'text-slate-400'}`}><Package className="w-5 h-5" />{iv('inventory')}</button>}
      </nav>
    </div>
  );
};

export default WaiterPanel;
