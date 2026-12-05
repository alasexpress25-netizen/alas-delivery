import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Bell, Receipt, Plus, Minus, Search, Loader2, UtensilsCrossed, ShoppingCart, WifiOff, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { useSettings } from '@/contexts/SettingsContext';
import { useClientT } from '@/lib/clientI18n';
import ClientPay from './ClientPay';

const FN = `${import.meta.env.VITE_SUPABASE_URL || 'https://fpiocfqsroszjgesleat.supabase.co'}/functions/v1/mesa`;

// El cliente no toca la base: todo pasa por la función "mesa" (precios, limites y suscripcion los valida el servidor).
const api = async (path, body) => {
  try {
    const res = await fetch(`${FN}/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { code: 'network' } };
  }
};

// Cada celular que escanea la mesa es un cliente distinto: un identificador anonimo (no es un dato personal)
// y un nombre opcional. Con eso cada uno ve y paga solo lo suyo, aunque haya varios en la misma mesa.
const clientKey = (r, t) => `alas_client_${r}_${t}`;
const loadClient = (r, t) => {
  try {
    const raw = JSON.parse(localStorage.getItem(clientKey(r, t)) || 'null');
    if (raw?.token) return raw;
  } catch { /* sin almacenamiento */ }
  const fresh = { token: (crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`), name: '' };
  try { localStorage.setItem(clientKey(r, t), JSON.stringify(fresh)); } catch { /* sin almacenamiento */ }
  return fresh;
};

const ClientView = ({ restaurantRef, table }) => {
  const { toast } = useToast();
  const { lang } = useSettings();
  const ct = useClientT();

  const [info, setInfo] = useState(null);       // { restaurant, table, waiter, items }
  const [errCode, setErrCode] = useState(null);
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState([]);
  const [offline, setOffline] = useState(false);
  const [tab, setTab] = useState('menu');
  const [cart, setCart] = useState([]);
  const [query, setQuery] = useState('');
  const [sending, setSending] = useState(false);
  const [busyCall, setBusyCall] = useState(null);
  const [readyBanner, setReadyBanner] = useState(false);
  const seenReady = useRef(null);
  const [client, setClient] = useState(() => loadClient(restaurantRef, table));
  const qs = `r=${encodeURIComponent(restaurantRef)}&mesa=${encodeURIComponent(table)}&client=${encodeURIComponent(client.token)}`;
  const setName = (name) => {
    const next = { ...client, name: name.slice(0, 30) };
    setClient(next);
    try { localStorage.setItem(clientKey(restaurantRef, table), JSON.stringify(next)); } catch { /* sin almacenamiento */ }
  };

  const money = useCallback((n) => {
    const cur = info?.restaurant?.currency;
    const loc = lang === 'pt' ? 'pt-BR' : lang === 'en' ? 'en-US' : 'es-AR';
    try { if (cur) return new Intl.NumberFormat(loc, { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(n); } catch { /* moneda invalida */ }
    return `$${Number(n).toLocaleString()}`;
  }, [info, lang]);

  const loadMenu = useCallback(async () => {
    setLoading(true);
    const r = await api(`menu?${qs}`);
    if (r.ok) { setInfo(r.data); setErrCode(null); } else setErrCode(r.data?.code || 'generic');
    setLoading(false);
  }, [qs]);

  const loadOrders = useCallback(async () => {
    const r = await api(`orders?${qs}`);
    if (!r.ok) { setOffline(r.status === 0); return; }
    setOffline(false);
    const list = r.data.orders || [];
    setOrders(list);
    const ready = new Set(list.filter((o) => o.kitchen_status === 'ready' && o.status !== 'delivered').map((o) => o.id));
    if (seenReady.current && [...ready].some((id) => !seenReady.current.has(id))) {
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
      setReadyBanner(true);
      try { if ('Notification' in window && Notification.permission === 'granted') new Notification(ct('ready_alert')); } catch { /* no disponible */ }
    }
    seenReady.current = ready;
  }, [qs, ct]);

  useEffect(() => { loadMenu(); }, [loadMenu]);

  // Seguimiento de la mesa: cada 8 s mientras la pantalla esta visible
  useEffect(() => {
    if (!info) return undefined;
    loadOrders();
    const poll = setInterval(() => { if (document.visibilityState === 'visible') loadOrders(); }, 8000);
    const onVis = () => { if (document.visibilityState === 'visible') loadOrders(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(poll); document.removeEventListener('visibilitychange', onVis); };
  }, [info, loadOrders]);

  const addItem = (m) => setCart((c) => {
    const i = c.findIndex((x) => x.id === m.id);
    if (i >= 0) return c.map((x, k) => (k === i ? { ...x, qty: Math.min(20, x.qty + 1) } : x));
    return [...c, { id: m.id, name: m.name, price: Number(m.price) || 0, qty: 1 }];
  });
  const changeQty = (id, d) => setCart((c) => c.map((x) => (x.id === id ? { ...x, qty: x.qty + d } : x)).filter((x) => x.qty > 0));

  const errText = (code) => ct(`e_${code}`) === `e_${code}` ? ct('e_generic') : ct(`e_${code}`);

  const sendOrder = async () => {
    if (!cart.length || sending) return;
    setSending(true);
    const r = await api('order', { r: restaurantRef, mesa: table, client: client.token, name: client.name.trim() || undefined, items: cart.map((x) => ({ id: x.id, qty: x.qty })) });
    setSending(false);
    if (!r.ok) { toast({ variant: 'destructive', title: ct('error'), description: errText(r.data?.code) }); return; }
    toast({ title: ct('sent_ok') });
    setCart([]); setTab('table'); loadOrders();
  };

  const callStaff = async (type) => {
    if (busyCall) return;
    setBusyCall(type);
    const r = await api('call', { r: restaurantRef, mesa: table, client: client.token, type });
    setTimeout(() => setBusyCall(null), 4000);
    if (!r.ok) { toast({ variant: 'destructive', title: ct('error'), description: errText(r.data?.code) }); return; }
    toast({ title: r.data?.already ? ct('already') : ct(type === 'call_waiter' ? 'called' : 'billed') });
  };

  const askNotify = async () => { try { if ('Notification' in window) await Notification.requestPermission(); } catch { /* no disponible */ } };

  const goStaff = () => { window.location.href = `${window.location.origin}${import.meta.env.BASE_URL}?role=waiter&r=${encodeURIComponent(restaurantRef)}`; };

  const orderState = (o) => {
    if (o.status === 'delivered') return [ct('s_delivered'), 'text-slate-400'];
    if (o.kitchen_status === 'ready') return [ct('s_ready'), 'text-green-400'];
    if (o.kitchen_status === 'cooking') return [ct('s_cooking'), 'text-amber-400'];
    return [ct('s_pending'), 'text-sky-400'];
  };

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (info?.items || []).filter((m) => !q || m.name.toLowerCase().includes(q))
      .reduce((acc, m) => { const k = m.subcategory || m.category || '—'; (acc[k] = acc[k] || []).push(m); return acc; }, {});
  }, [info, query]);

  if (loading) return <div className="min-h-screen bg-slate-900 flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-orange-500" /></div>;

  if (errCode || !info) {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg">{errCode === 'network' ? ct('offline') : errText(errCode)}</p>
        <Button onClick={loadMenu} className="bg-orange-600 hover:bg-orange-700 text-white">{ct('retry')}</Button>
        <button onClick={goStaff} className="text-xs text-slate-500 underline">{ct('staff')}</button>
      </div>
    );
  }

  const cartTotal = cart.reduce((s, x) => s + x.price * x.qty, 0);
  const cartCount = cart.reduce((s, x) => s + x.qty, 0);
  const bill = orders.reduce((s, o) => s + Number(o.total_amount || 0), 0);

  return (
    <div className="min-h-screen bg-slate-900 text-white pb-40">
      <div className="sticky top-0 z-20 bg-slate-900/95 backdrop-blur border-b border-slate-700 px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {info.restaurant.logo_url && <img src={info.restaurant.logo_url} alt="" className="w-9 h-9 rounded-full object-cover" />}
          <div className="min-w-0">
            <p className="font-bold truncate">{info.restaurant.name}</p>
            <p className="text-xs text-slate-400">{ct('table')} {info.table}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={!!busyCall} onClick={() => callStaff('call_waiter')} className="border-slate-600 text-slate-100"><Bell className="w-4 h-4 mr-1" />{ct('call_waiter')}</Button>
          <Button size="sm" variant="outline" disabled={!!busyCall} onClick={() => callStaff('request_bill')} className="border-slate-600 text-slate-100"><Receipt className="w-4 h-4 mr-1" />{ct('ask_bill')}</Button>
        </div>
      </div>

      {offline && <div className="bg-red-900/60 text-red-200 text-xs px-4 py-2 flex items-center gap-2"><WifiOff className="w-4 h-4" />{ct('offline')}</div>}
      {readyBanner && (
        <button onClick={() => { setReadyBanner(false); setTab('table'); }} className="w-full bg-green-600 text-white font-semibold px-4 py-3 flex items-center justify-center gap-2">
          <CheckCircle2 className="w-5 h-5" />{ct('ready_alert')}
        </button>
      )}

      <div className="p-4 space-y-4 max-w-2xl mx-auto">
        {tab === 'menu' ? (
          <>
            <p className="text-sm text-slate-300">{ct('scan_and_order')}</p>
            <Input value={client.name} onChange={(e) => setName(e.target.value)} placeholder={ct('your_name')} maxLength={30} className="bg-slate-800 border-slate-700 text-white" />
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-500" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={ct('search')} className="pl-9 bg-slate-800 border-slate-700 text-white" />
            </div>
            {info.items.length === 0 ? <p className="text-slate-500 text-sm">{ct('no_menu')}</p> : Object.entries(groups).map(([g, list]) => (
              <div key={g} className="space-y-2">
                <h4 className="text-xs uppercase tracking-wider text-slate-500">{g}</h4>
                {list.map((m) => {
                  const inCart = cart.find((x) => x.id === m.id);
                  return (
                    <div key={m.id} className="bg-slate-800 rounded-xl p-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {m.image_url && <img src={m.image_url} alt="" loading="lazy" className="w-14 h-14 rounded-lg object-cover shrink-0" />}
                        <div className="min-w-0">
                          <p className="font-medium">{m.name}</p>
                          {m.description && <p className="text-xs text-slate-400 line-clamp-2">{m.description}</p>}
                          <p className="text-sm text-orange-400">{money(m.price)}</p>
                        </div>
                      </div>
                      {inCart ? (
                        <div className="flex items-center gap-2 shrink-0">
                          <button onClick={() => changeQty(m.id, -1)} className="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center"><Minus className="w-4 h-4" /></button>
                          <span className="w-5 text-center font-semibold">{inCart.qty}</span>
                          <button onClick={() => changeQty(m.id, 1)} className="w-8 h-8 rounded-full bg-orange-600 flex items-center justify-center"><Plus className="w-4 h-4" /></button>
                        </div>
                      ) : (
                        <Button size="sm" onClick={() => addItem(m)} className="bg-orange-600 hover:bg-orange-700 text-white shrink-0"><Plus className="w-4 h-4 mr-1" />{ct('add')}</Button>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </>
        ) : (
          <>
            <h3 className="font-semibold text-slate-300">{ct('my_orders')}</h3>
            {orders.length === 0 ? <p className="text-slate-500 text-sm">{ct('no_orders')}</p> : (
              <div className="space-y-3">
                {orders.map((o) => {
                  const [label, color] = orderState(o);
                  return (
                    <div key={o.id} className="bg-slate-800 rounded-xl p-3 space-y-2">
                      <p className={`text-xs font-semibold ${color}`}>{label}</p>
                      <ul className="text-sm space-y-0.5">
                        {o.items.map((i, k) => <li key={k} className="flex justify-between"><span>{i.qty}× {i.name}</span><span className="text-slate-400">{money(Number(i.price) * Number(i.qty))}</span></li>)}
                      </ul>
                    </div>
                  );
                })}
                <div className="flex justify-between font-bold text-lg px-1"><span>{ct('my_total')}</span><span>{money(bill)}</span></div>
              </div>
            )}
            <ClientPay restaurantRef={restaurantRef} table={table} clientToken={client.token} ct={ct} money={money} errText={errText} active={tab === 'table'} />
            {'Notification' in window && Notification.permission === 'default' && (
              <Button variant="outline" onClick={askNotify} className="w-full border-slate-600 text-slate-200">{ct('notify_me')}</Button>
            )}
          </>
        )}
        <div className="text-center pt-6"><button onClick={goStaff} className="text-xs text-slate-600 underline">{ct('staff')}</button></div>
      </div>

      {tab === 'menu' && cart.length > 0 && (
        <div className="fixed bottom-14 inset-x-0 bg-slate-800 border-t border-slate-700 p-3 space-y-2 max-h-[45vh] overflow-y-auto">
          <ul className="text-sm space-y-1">
            {cart.map((x) => <li key={x.id} className="flex justify-between"><span>{x.qty}× {x.name}</span><span className="text-slate-400">{money(x.price * x.qty)}</span></li>)}
          </ul>
          <Button onClick={sendOrder} disabled={sending} className="w-full h-12 text-base bg-orange-600 hover:bg-orange-700 text-white">
            {sending ? ct('sending') : `${ct('send')} · ${money(cartTotal)}`}
          </Button>
        </div>
      )}

      <nav className="fixed bottom-0 inset-x-0 bg-slate-800 border-t border-slate-700 grid grid-cols-2">
        <button onClick={() => setTab('menu')} className={`py-3 flex flex-col items-center gap-0.5 text-xs relative ${tab === 'menu' ? 'text-orange-400' : 'text-slate-400'}`}>
          <UtensilsCrossed className="w-5 h-5" />{ct('menu')}
          {cartCount > 0 && <span className="absolute top-1.5 left-1/2 ml-2 bg-orange-600 text-white text-[10px] px-1.5 rounded-full font-bold">{cartCount}</span>}
        </button>
        <button onClick={() => { setTab('table'); setReadyBanner(false); }} className={`py-3 flex flex-col items-center gap-0.5 text-xs ${tab === 'table' ? 'text-orange-400' : 'text-slate-400'}`}>
          <ShoppingCart className="w-5 h-5" />{ct('my_table')}
        </button>
      </nav>
    </div>
  );
};

export default ClientView;
