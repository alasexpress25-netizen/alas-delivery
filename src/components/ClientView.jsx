import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Bell, Receipt, Plus, Minus, Search, Loader2, UtensilsCrossed, ShoppingCart, WifiOff, CheckCircle2, ChevronUp, ChevronDown, X, User, Gift, Ticket, Mail, Phone, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { useSettings } from '@/contexts/SettingsContext';
import { useClientT } from '@/lib/clientI18n';
import ClientPay from './ClientPay';
import { loginPush, enablePush } from '@/lib/onesignal';

const FN = `${import.meta.env.VITE_SUPABASE_URL || 'https://fpiocfqsroszjgesleat.supabase.co'}/functions/v1/mesa`;
const PROMO_FN = `${import.meta.env.VITE_SUPABASE_URL || 'https://fpiocfqsroszjgesleat.supabase.co'}/functions/v1/promotions-api`;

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

const promoApi = async (body) => {
  try {
    const res = await fetch(PROMO_FN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, data };
  } catch {
    return { ok: false, data: { ok: false, code: 'network' } };
  }
};

const clubKey = (r) => `alas_club_${r}`;
const loadClubProfile = (r) => {
  try {
    const raw = JSON.parse(localStorage.getItem(clubKey(r)) || 'null');
    if (raw && typeof raw === 'object') {
      return {
        registered: Boolean(raw.registered),
        name: String(raw.name || ''),
        email: String(raw.email || ''),
        phone: String(raw.phone || ''),
        promoConsent: Boolean(raw.promoConsent),
      };
    }
  } catch { /* sin almacenamiento */ }
  return { registered: false, name: '', email: '', phone: '', promoConsent: false };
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
  const [cartOpen, setCartOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState('ALL');
  const [query, setQuery] = useState('');
  const [sending, setSending] = useState(false);
  const [busyCall, setBusyCall] = useState(null);
  const [cancelingId, setCancelingId] = useState(null);
  const [readyBanner, setReadyBanner] = useState(false);
  const [notifyPerm, setNotifyPerm] = useState(() => ('Notification' in window ? Notification.permission : 'unsupported'));
  const seenReady = useRef(null);
  const [client, setClient] = useState(() => loadClient(restaurantRef, table));
  const [club, setClub] = useState(() => loadClubProfile(restaurantRef));
  const [clubOpen, setClubOpen] = useState(false);
  const [clubName, setClubName] = useState(() => loadClubProfile(restaurantRef).name || loadClient(restaurantRef, table).name || '');
  const [clubEmail, setClubEmail] = useState(() => loadClubProfile(restaurantRef).email || '');
  const [clubPhone, setClubPhone] = useState(() => loadClubProfile(restaurantRef).phone || '');
  // Casilla de consentimiento SIEMPRE destildada por defecto para nuevos registros
  const [clubConsent, setClubConsent] = useState(() => Boolean(loadClubProfile(restaurantRef).registered && loadClubProfile(restaurantRef).promoConsent));
  const [clubSaving, setClubSaving] = useState(false);
  const [clubErr, setClubErr] = useState('');
  const [clubStatus, setClubStatus] = useState(null);
  const [tablePromo, setTablePromo] = useState(null);
  const [couponCode, setCouponCode] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponErr, setCouponErr] = useState('');
  const [couponOkMsg, setCouponOkMsg] = useState('');
  const [couponVersion, setCouponVersion] = useState(0);

  const qs = `r=${encodeURIComponent(restaurantRef)}&mesa=${encodeURIComponent(table)}&client=${encodeURIComponent(client.token)}`;
  const setName = (name) => {
    const clean = name.slice(0, 30);
    const next = { ...client, name: clean };
    setClient(next);
    if (!clubName) setClubName(clean);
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
      // El aviso con la pantalla apagada lo manda el servidor (push). new Notification() no funciona en Chrome para Android.
    }
    seenReady.current = ready;
  }, [qs]);

  const loadClubStatus = useCallback(async (emailArg, phoneArg) => {
    const rid = info?.restaurant?.id;
    if (!rid) return;
    const em = emailArg ?? club.email;
    const ph = phoneArg ?? club.phone;
    const { ok, data } = await promoApi({
      action: 'customer_status',
      restaurantId: rid,
      email: em || undefined,
      phone: ph || undefined,
    });
    if (ok && data?.ok) setClubStatus(data);
  }, [info?.restaurant?.id, club.email, club.phone]);

  const loadTablePromo = useCallback(async () => {
    const rid = info?.restaurant?.id;
    if (!rid) return;
    const { ok, data } = await promoApi({
      action: 'table_promo_status',
      restaurantId: rid,
      table: String(table),
      clientToken: client.token,
    });
    if (ok && data?.ok) setTablePromo(data);
  }, [info?.restaurant?.id, table, client.token]);

  useEffect(() => { loadMenu(); }, [loadMenu]);

  useEffect(() => {
    if (!info?.restaurant?.id) return;
    loadClubStatus();
    loadTablePromo();
  }, [info?.restaurant?.id, loadClubStatus, loadTablePromo]);

  // Seguimiento de la mesa: cada 8 s mientras la pantalla esta visible
  useEffect(() => {
    if (!info) return undefined;
    loadOrders();
    loadTablePromo();
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadOrders();
        loadTablePromo();
      }
    }, 8000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        loadOrders();
        loadTablePromo();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(poll); document.removeEventListener('visibilitychange', onVis); };
  }, [info, loadOrders, loadTablePromo]);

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
    if (!r.ok && r.data?.code === 'items_sold_out') {
      // Un plato se agotó: se saca del carrito, se refresca el menú y se pide confirmar de nuevo
      const gone = (r.data.unavailable || []);
      const ids = new Set(gone.map((u) => u.id));
      setCart((c) => c.filter((x) => !ids.has(x.id)));
      api(`menu?${qs}`).then((m) => { if (m.ok) setInfo(m.data); });
      const names = gone.map((u) => u.name).join(', ');
      toast({ variant: 'destructive', title: ct('sold_out_title'), description: names ? `${names}. ${ct('sold_out_review')}` : ct('sold_out_review') });
      return;
    }
    if (!r.ok) { toast({ variant: 'destructive', title: ct('error'), description: errText(r.data?.code) }); return; }
    if (club.registered && club.email && info?.restaurant?.id) {
      promoApi({
        action: 'link_table_customer',
        restaurantId: info.restaurant.id,
        table: String(table),
        clientToken: client.token,
        name: club.name || client.name.trim() || 'Cliente',
        phone: club.phone || undefined,
        email: club.email,
        promoConsent: club.promoConsent,
        notifyConsent: club.promoConsent,
      }).catch(() => {});
    }
    toast({ title: r.data?.toKitchen === false ? ct('sent_bar') : ct('sent_ok') });
    setCart([]); setCartOpen(false); setTab('table'); loadOrders(); loadTablePromo();
  };

  const saveClub = async (e) => {
    e?.preventDefault?.();
    if (!info?.restaurant?.id || clubSaving) return;
    setClubErr('');
    const nm = (clubName || client.name || '').trim();
    const em = clubEmail.trim().toLowerCase();
    const ph = clubPhone.trim();
    if (!nm) { setClubErr(ct('club_need_name')); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { setClubErr(ct('club_need_email')); return; }
    if (!clubConsent) { setClubErr(ct('club_need_consent')); return; }

    setClubSaving(true);
    const { ok, data } = await promoApi({
      action: 'link_table_customer',
      restaurantId: info.restaurant.id,
      table: String(table),
      clientToken: client.token,
      name: nm,
      phone: ph || undefined,
      email: em,
      promoConsent: true,
      notifyConsent: true,
    });
    setClubSaving(false);

    if (!ok || !data?.ok) {
      const msg = data?.code === 'invalid_email' ? ct('club_need_email') : ct('e_generic');
      setClubErr(msg);
      return;
    }

    const nextClub = { registered: true, name: data.name || nm, email: data.email || em, phone: data.phone || ph, promoConsent: true };
    setClub(nextClub);
    try { localStorage.setItem(clubKey(restaurantRef), JSON.stringify(nextClub)); } catch { /* sin almacenamiento */ }
    if (!client.name.trim()) setName(nextClub.name);
    setClubStatus({
      ok: true,
      registered: true,
      promo_consent: true,
      notify_consent: true,
      purchase_count: data.purchase_count || 0,
      settings: data.settings,
      coupons: data.coupons || [],
    });
    setClubOpen(false);
    toast({ title: ct('club_saved_ok') });
  };

  const couponErrorText = (code) => {
    const key = `coupon_err_${code}`;
    const msg = ct(key);
    return msg === key ? ct('e_generic') : msg;
  };

  const applyCoupon = async (overrideCode) => {
    if (!info?.restaurant?.id || couponBusy) return;
    const code = String(overrideCode ?? couponCode).trim().toUpperCase();
    if (!code) return;
    setCouponErr('');
    setCouponOkMsg('');
    setCouponBusy(true);
    const { ok, data } = await promoApi({
      action: 'apply_table_coupon',
      restaurantId: info.restaurant.id,
      table: String(table),
      clientToken: client.token,
      code,
      email: club.email || undefined,
      phone: club.phone || undefined,
    });
    setCouponBusy(false);

    if (!ok || !data?.ok) {
      const msg = couponErrorText(data?.code || 'generic');
      setCouponErr(msg);
      toast({ variant: 'destructive', title: ct('error'), description: msg });
      return;
    }

    const msg = `${ct('coupon_applied_ok')} (${data.code}): -${money(data.discount_amount || 0)}`;
    setCouponOkMsg(msg);
    setCouponCode('');
    toast({ title: msg });
    await Promise.all([loadOrders(), loadTablePromo(), loadClubStatus()]);
    setCouponVersion((v) => v + 1);
  };

  const callStaff = async (type) => {
    if (busyCall) return;
    setBusyCall(type);
    const r = await api('call', { r: restaurantRef, mesa: table, client: client.token, type });
    setTimeout(() => setBusyCall(null), 4000);
    if (!r.ok) { toast({ variant: 'destructive', title: ct('error'), description: errText(r.data?.code) }); return; }
    toast({ title: r.data?.already ? ct('already') : ct(type === 'call_waiter' ? 'called' : 'billed') });
  };

  // El cliente puede cancelar su pedido:
  // - Si lleva cocina: solo mientras la cocina NO empezó (kitchen_status === 'pending').
  // - Si es solo bebidas/bar: hasta que el mozo lo entregue (status === 'pending' y no 'delivered').
  const itemStation = (m) => String(m?.assigned_to || m?.category || 'cocina').toLowerCase();
  const isDrinksOnly = (o) => Array.isArray(o?.items) && o.items.length > 0 && !o.items.some((i) => ['cocina', 'kitchen'].includes(itemStation(i)));
  const canCancelOrder = (o) => o.status === 'pending' && (isDrinksOnly(o) ? o.kitchen_status !== 'delivered' : o.kitchen_status === 'pending');
  const cancelOrder = async (o) => {
    if (cancelingId) return;
    if (!window.confirm(ct('cancel_confirm'))) return;
    setCancelingId(o.id);
    const r = await api('cancel', { r: restaurantRef, mesa: table, client: client.token, orderId: o.id });
    setCancelingId(null);
    if (r.ok) toast({ title: ct('cancel_ok') });
    else {
      const desc = r.data?.code === 'in_kitchen'
        ? ct('cancel_in_kitchen')
        : r.data?.code === 'already_delivered'
          ? ct('cancel_already_delivered')
          : errText(r.data?.code);
      toast({ variant: 'destructive', title: ct('error'), description: desc });
    }
    loadOrders(); // muestra el estado real (cancelado, o "preparando"/"entregado")
  };

  // Aviso real al celular cuando el pedido está listo (push): el dispositivo se asocia a este cliente de la mesa.
  // Funciona con la pantalla apagada y con la pestaña cerrada; en iPhone solo si la app está agregada a la pantalla de inicio.
  const pushId = `client_${client.token}`;
  const pushTags = useMemo(() => ({ role: 'client', restaurant_id: info?.restaurant?.id || '', table: String(table) }), [info, table]);
  const askNotify = async () => {
    try {
      await loginPush(pushId, pushTags);
      await enablePush();
    } catch { /* bloqueador o sin conexión: queda el aviso en pantalla */ }
    if ('Notification' in window) setNotifyPerm(Notification.permission);
    if ('Notification' in window && Notification.permission === 'granted') toast({ title: ct('notify_on') });
  };

  // Si ya había dado permiso antes (otra visita), se vuelve a asociar este dispositivo sin preguntar nada
  useEffect(() => {
    if (!info || notifyPerm !== 'granted') return;
    loginPush(pushId, pushTags).then(() => enablePush()).catch(() => {});
  }, [info, notifyPerm, pushId, pushTags]);

  const goStaff = () => { window.location.href = `${window.location.origin}${import.meta.env.BASE_URL}?role=waiter&r=${encodeURIComponent(restaurantRef)}`; };

  const orderState = (o) => {
    if (o.status === 'delivered') return [ct('s_delivered'), 'text-slate-400', 4];
    if (o.kitchen_status === 'ready') return [ct('s_ready'), 'text-emerald-400', 3];
    if (o.kitchen_status === 'cooking') return [ct('s_cooking'), 'text-amber-400', 2];
    return [ct('s_pending'), 'text-sky-400', 1];
  };

  const categories = useMemo(() => {
    const set = new Set();
    (info?.items || []).forEach((m) => set.add(m.subcategory || m.category || '—'));
    return [...set];
  }, [info]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (info?.items || [])
      .filter((m) => {
        const cat = m.subcategory || m.category || '—';
        if (activeCategory !== 'ALL' && cat !== activeCategory) return false;
        return !q || m.name.toLowerCase().includes(q) || (m.description || '').toLowerCase().includes(q);
      })
      .reduce((acc, m) => { const k = m.subcategory || m.category || '—'; (acc[k] = acc[k] || []).push(m); return acc; }, {});
  }, [info, query, activeCategory]);

  if (loading) return <div className="min-h-screen bg-app-canvas flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-orange-500" /></div>;

  if (errCode || !info) {
    return (
      <div className="min-h-screen bg-app-canvas text-white flex flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg">{errCode === 'network' ? ct('offline') : errText(errCode)}</p>
        <Button onClick={loadMenu} className="btn-3d-primary border-0 text-white">{ct('retry')}</Button>
        <button onClick={goStaff} className="text-xs text-slate-500 underline">{ct('staff')}</button>
      </div>
    );
  }

  const cartTotal = cart.reduce((s, x) => s + x.price * x.qty, 0);
  const cartCount = cart.reduce((s, x) => s + x.qty, 0);
  const bill = orders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
  const totalDiscount = Number(tablePromo?.total_discount || 0);
  const appliedCoupons = Array.from(new Set((tablePromo?.applied_orders || []).map((x) => x.coupon_code).filter(Boolean)));
  const reqPurchases = Math.max(1, Number(clubStatus?.settings?.purchases_required || 5));
  const curPurchases = Number(clubStatus?.purchase_count || 0);
  const remPurchases = Math.max(1, reqPurchases - (curPurchases % reqPurchases));
  const earnedCoupons = Array.isArray(clubStatus?.coupons) ? clubStatus.coupons : [];

  return (
    <div className="min-h-screen bg-app-canvas text-white pb-44">
      {/* Sticky Glass Header */}
      <div className="sticky top-0 z-20 bg-slate-950/85 backdrop-blur-md border-b border-slate-800/90 px-4 py-3 shadow-[0_12px_28px_-10px_rgba(0,0,0,0.65)]">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {info.restaurant.logo_url ? (
              <img src={info.restaurant.logo_url} alt={info.restaurant.name} referrerPolicy="no-referrer" className="w-10 h-10 rounded-full object-cover border-2 border-white/20 shadow-md shrink-0" />
            ) : (
              <span className="w-10 h-10 rounded-full bg-gradient-to-b from-orange-400 to-orange-600 text-white font-extrabold flex items-center justify-center shrink-0 shadow-[0_3px_0_#9a3412]">
                {(info.restaurant.name || 'A').charAt(0).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <p className="font-extrabold text-sm sm:text-base truncate">{info.restaurant.name}</p>
              <p className="text-xs text-orange-400 font-semibold">{ct('table')} {info.table}</p>
            </div>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button
              size="sm"
              variant="outline"
              disabled={!!busyCall}
              onClick={() => callStaff('call_waiter')}
              className="bg-slate-900 border-slate-700 text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_3px_0_#020617] hover:bg-slate-800 hover:text-white active:translate-y-[1.5px]"
            >
              <Bell className="w-3.5 h-3.5 mr-1 text-orange-400" />{ct('call_waiter')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!!busyCall}
              onClick={() => callStaff('request_bill')}
              className="bg-slate-900 border-slate-700 text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_3px_0_#020617] hover:bg-slate-800 hover:text-white active:translate-y-[1.5px]"
            >
              <Receipt className="w-3.5 h-3.5 mr-1 text-emerald-400" />{ct('ask_bill')}
            </Button>
          </div>
        </div>
      </div>

      {offline && <div className="bg-rose-950/80 border-b border-rose-800 text-rose-200 text-xs px-4 py-2 flex items-center gap-2"><WifiOff className="w-4 h-4" />{ct('offline')}</div>}
      {readyBanner && (
        <button onClick={() => { setReadyBanner(false); setTab('table'); }} className="w-full bg-gradient-to-b from-emerald-500 to-emerald-600 text-white font-bold px-4 py-3 flex items-center justify-center gap-2 shadow-lg">
          <CheckCircle2 className="w-5 h-5" />{ct('ready_alert')}
        </button>
      )}

      <div className="p-4 space-y-4 max-w-2xl mx-auto">
        {tab === 'menu' ? (
          <>
            {/* Welcome + Name + Search */}
            <div className="bg-slate-900/80 border border-slate-800/90 rounded-2xl p-3.5 space-y-2.5 surface-satin-dark">
              <p className="text-xs text-slate-400">{ct('scan_and_order')}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <Input
                    value={client.name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={ct('your_name')}
                    maxLength={30}
                    className="pl-9 bg-slate-950/80 border-slate-800 text-white placeholder:text-slate-500 focus-visible:bg-slate-950 focus-visible:border-orange-500"
                  />
                </div>
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={ct('search')}
                    className="pl-9 pr-8 bg-slate-950/80 border-slate-800 text-white placeholder:text-slate-500 focus-visible:bg-slate-950 focus-visible:border-orange-500"
                  />
                  {query && (
                    <button type="button" onClick={() => setQuery('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300">
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Club de Descuentos: solo se ofrece si está encendido y configurado con reglas/premios */}
            {clubStatus?.promotions_active === true && (
            <div className="bg-gradient-to-br from-slate-900/95 via-slate-900/90 to-orange-950/30 border border-orange-500/30 rounded-2xl p-3.5 space-y-3 surface-satin-dark">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-orange-500/20 border border-orange-500/30 flex items-center justify-center text-orange-400 shrink-0">
                    <Gift className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-white truncate">{ct('club_banner_title')}</p>
                      {club.registered && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          {ct('club_registered_badge')}
                        </span>
                      )}
                    </div>
                    {club.registered ? (
                      <p className="text-xs text-slate-300 truncate">
                        {curPurchases} {ct('club_progress_lbl')} · {ct('club_next_reward').replace('{n}', String(remPurchases))}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-400">{ct('club_banner_sub')}</p>
                    )}
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setClubOpen((v) => !v)}
                  className="bg-slate-950/80 border-orange-500/40 text-orange-300 hover:bg-orange-500/15 hover:text-orange-200 shrink-0"
                >
                  {club.registered ? ct('club_open_btn') : ct('club_join_btn')}
                </Button>
              </div>

              {club.registered && clubStatus?.settings?.loyalty_enabled !== false && (
                <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-orange-500 to-emerald-400 transition-all"
                    style={{ width: `${Math.min(100, ((curPurchases % reqPurchases) / reqPurchases) * 100 || (curPurchases > 0 ? 100 : 8))}%` }}
                  />
                </div>
              )}

              {clubOpen && (
                <form onSubmit={saveClub} className="pt-2 border-t border-slate-800/80 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="relative">
                      <User className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <Input
                        value={clubName}
                        onChange={(e) => setClubName(e.target.value)}
                        placeholder={ct('club_name_ph')}
                        maxLength={80}
                        className="pl-9 bg-slate-950/90 border-slate-800 text-white placeholder:text-slate-500"
                      />
                    </div>
                    <div className="relative">
                      <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <Input
                        type="email"
                        value={clubEmail}
                        onChange={(e) => setClubEmail(e.target.value)}
                        placeholder={ct('club_email_ph')}
                        maxLength={120}
                        className="pl-9 bg-slate-950/90 border-slate-800 text-white placeholder:text-slate-500"
                      />
                    </div>
                  </div>
                  <div className="relative">
                    <Phone className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                    <Input
                      type="tel"
                      value={clubPhone}
                      onChange={(e) => setClubPhone(e.target.value)}
                      placeholder={ct('club_phone_ph')}
                      maxLength={30}
                      className="pl-9 bg-slate-950/90 border-slate-800 text-white placeholder:text-slate-500"
                    />
                  </div>
                  <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={clubConsent}
                      onChange={(e) => setClubConsent(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-orange-500 rounded shrink-0"
                    />
                    <span className="text-xs text-slate-200 leading-snug">
                      {ct('club_consent_label')}
                      <span className="block text-[11px] text-slate-400 mt-0.5">{ct('club_consent_hint')}</span>
                    </span>
                  </label>
                  {clubErr && (
                    <p className="text-xs text-rose-400 flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />{clubErr}
                    </p>
                  )}
                  <Button type="submit" disabled={clubSaving} className="w-full btn-3d-primary border-0 text-white rounded-xl">
                    {clubSaving ? ct('club_saving') : ct('club_save_btn')}
                  </Button>
                  {earnedCoupons.length > 0 && (
                    <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                      <p className="text-xs font-semibold text-emerald-300">{ct('club_earned_coupons')}:</p>
                      <div className="flex flex-wrap gap-1.5">
                        {earnedCoupons.map((c) => (
                          <span key={c.id} className="inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-1 rounded-lg bg-emerald-950/70 border border-emerald-500/40 text-emerald-200">
                            <Ticket className="w-3.5 h-3.5 text-emerald-400" />
                            {c.code} ({c.discount_type === 'percent' ? `${c.discount_value}%` : money(c.discount_value)})
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </form>
              )}
            </div>
            )}

            {/* Category Selector Tabs */}
            {categories.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide py-1">
                <button
                  type="button"
                  onClick={() => setActiveCategory('ALL')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${activeCategory === 'ALL' ? 'bg-gradient-to-b from-orange-500 to-orange-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_3px_0_#9a3412]' : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'}`}
                >
                  Todos
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${activeCategory === cat ? 'bg-gradient-to-b from-orange-500 to-orange-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_3px_0_#9a3412]' : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'}`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}

            {/* Menu Items */}
            {info.items.length === 0 ? <p className="text-slate-500 text-sm text-center py-8">{ct('no_menu')}</p> : Object.entries(groups).map(([g, list]) => (
              <div key={g} className="space-y-2.5 pt-1">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">{g}</h4>
                <div className="space-y-2.5">
                  {list.map((m) => {
                    const inCart = cart.find((x) => x.id === m.id);
                    return (
                      <div
                        key={m.id}
                        className={`bg-slate-900/90 border rounded-2xl p-3.5 flex items-center justify-between gap-3 transition-all surface-satin-dark ${inCart ? 'border-orange-500/60' : 'border-slate-800/90'}`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          {m.image_url ? (
                            <img src={m.image_url} alt={m.name} referrerPolicy="no-referrer" loading="lazy" className="w-20 h-20 rounded-xl object-cover shrink-0 border border-slate-700/70" />
                          ) : (
                            <div className="w-20 h-20 rounded-xl bg-slate-800/90 border border-slate-700/60 flex items-center justify-center shrink-0 text-slate-500">
                              <UtensilsCrossed className="w-6 h-6" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-bold text-white leading-snug">{m.name}</p>
                            {m.description && <p className="text-xs text-slate-400 line-clamp-2 mt-0.5">{m.description}</p>}
                            <p className="text-sm font-mono tabular-nums font-extrabold text-orange-400 mt-1.5">{money(m.price)}</p>
                          </div>
                        </div>
                        {inCart ? (
                          <div className="flex items-center gap-2 shrink-0 bg-slate-950/80 p-1 rounded-xl border border-slate-800">
                            <button
                              onClick={() => changeQty(m.id, -1)}
                              className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center shadow-[0_2px_0_#020617] active:translate-y-[1.5px] transition-all"
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <span className="w-5 text-center font-mono tabular-nums font-bold text-sm">{inCart.qty}</span>
                            <button
                              onClick={() => changeQty(m.id, 1)}
                              className="w-8 h-8 rounded-lg bg-gradient-to-b from-orange-500 to-orange-600 flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_2px_0_#9a3412] active:translate-y-[1.5px] transition-all"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <Button size="sm" onClick={() => addItem(m)} className="btn-3d-primary border-0 text-white rounded-xl shrink-0">
                            <Plus className="w-4 h-4 mr-1" />{ct('add')}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </>
        ) : (
          <>
            <h3 className="font-extrabold text-lg text-white">{ct('my_orders')}</h3>
            {orders.length === 0 ? (
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-8 text-center text-slate-500 text-sm">
                {ct('no_orders')}
              </div>
            ) : (
              <div className="space-y-3">
                {orders.map((o) => {
                  const [label, color, step] = orderState(o);
                  return (
                    <div key={o.id} className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3 surface-satin-dark">
                      <div className="flex items-center justify-between gap-2">
                        <p className={`text-xs font-bold ${color}`}>{label}</p>
                        <div className="flex items-center gap-1.5">
                          {[1, 2, 3].map((s) => (
                            <span
                              key={s}
                              className={`h-1.5 w-6 rounded-full transition-colors ${step >= s ? (step >= 3 ? 'bg-emerald-500' : 'bg-orange-500') : 'bg-slate-800'}`}
                            />
                          ))}
                        </div>
                      </div>
                      <ul className="text-sm space-y-1">
                        {o.items.map((i, k) => (
                          <li key={k} className="flex justify-between">
                            <span className="text-slate-200"><span className="font-mono tabular-nums text-orange-400 mr-1.5">{i.qty}×</span>{i.name}</span>
                            <span className="font-mono tabular-nums text-slate-400">{money(Number(i.price) * Number(i.qty))}</span>
                          </li>
                        ))}
                      </ul>
                      {canCancelOrder(o) ? (
                        <div className="pt-1 space-y-1">
                          <Button variant="outline" disabled={cancelingId === o.id} onClick={() => cancelOrder(o)}
                            className="w-full bg-transparent border-red-500/50 text-red-400 hover:bg-red-950/40 hover:text-red-300">
                            {cancelingId === o.id ? ct('cancelling') : ct('cancel_order')}
                          </Button>
                          <p className="text-[11px] text-slate-500 text-center">{isDrinksOnly(o) ? ct('cancel_hint_bar') : ct('cancel_hint')}</p>
                        </div>
                      ) : o.status !== 'delivered' && o.kitchen_status === 'cooking' ? (
                        <p className="text-[11px] text-amber-400/90 text-center pt-1">{ct('cancel_in_kitchen')}</p>
                      ) : null}
                    </div>
                  );
                })}
                <div className="bg-slate-900/90 border border-slate-800 rounded-2xl px-4 py-3.5 space-y-1.5">
                  {totalDiscount > 0 && (
                    <div className="flex justify-between items-center text-xs text-emerald-400">
                      <span className="flex items-center gap-1.5">
                        <Ticket className="w-3.5 h-3.5" />
                        {ct('coupon_discount_lbl')} {appliedCoupons.length ? `(${appliedCoupons.join(', ')})` : ''}
                      </span>
                      <span className="font-mono tabular-nums font-bold">-{money(totalDiscount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between items-center font-extrabold text-lg">
                    <span>{ct('my_total')}</span>
                    <span className="font-mono tabular-nums text-orange-400">{money(bill)}</span>
                  </div>
                </div>

                {/* Aplicar Cupón de Descuento en la Mesa: solo si hay cupones activos */}
                {(tablePromo?.has_active_coupons === true || clubStatus?.has_active_coupons === true || earnedCoupons.length > 0) && (
                <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 space-y-2.5 surface-satin-dark">
                  <p className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                    <Ticket className="w-4 h-4 text-orange-400" />{ct('coupon_box_title')}
                  </p>
                  {earnedCoupons.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {earnedCoupons.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          disabled={couponBusy}
                          onClick={() => applyCoupon(c.code)}
                          className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-emerald-950/70 hover:bg-emerald-900/70 border border-emerald-500/40 text-emerald-200 transition"
                        >
                          <span className="font-mono font-bold">{c.code}</span>
                          <span className="text-emerald-400">
                            {c.discount_type === 'percent' ? `${c.discount_value}%` : money(c.discount_value)}
                          </span>
                          <span className="underline ml-0.5">{ct('coupon_use_btn')}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <Input
                      value={couponCode}
                      onChange={(e) => { setCouponCode(e.target.value.toUpperCase()); setCouponErr(''); }}
                      placeholder={ct('coupon_ph')}
                      maxLength={40}
                      className="uppercase font-mono bg-slate-950/80 border-slate-800 text-white placeholder:text-slate-500"
                    />
                    <Button
                      type="button"
                      disabled={couponBusy || !couponCode.trim()}
                      onClick={() => applyCoupon()}
                      className="btn-3d-primary border-0 text-white shrink-0"
                    >
                      {couponBusy ? ct('coupon_applying') : ct('coupon_apply_btn')}
                    </Button>
                  </div>
                  {couponErr && (
                    <p className="text-xs text-rose-400 flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />{couponErr}
                    </p>
                  )}
                  {couponOkMsg && (
                    <p className="text-xs text-emerald-400 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />{couponOkMsg}
                    </p>
                  )}
                </div>
                )}
              </div>
            )}
            <ClientPay
              restaurantRef={restaurantRef}
              table={table}
              clientToken={client.token}
              ct={ct}
              money={money}
              errText={errText}
              active={tab === 'table'}
              refreshTrigger={couponVersion}
            />
            {notifyPerm === 'default' && (
              <Button variant="outline" onClick={askNotify} className="w-full bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800">{ct('notify_me')}</Button>
            )}
          </>
        )}
        <div className="text-center pt-6"><button onClick={goStaff} className="text-xs text-slate-500 underline hover:text-slate-300">{ct('staff')}</button></div>
      </div>

      {/* Expandable 3D Floating Cart Drawer */}
      {tab === 'menu' && cart.length > 0 && (
        <div className="fixed bottom-[64px] inset-x-0 z-20 px-3 pb-2 pointer-events-none">
          <div className="max-w-2xl mx-auto bg-slate-900/95 backdrop-blur-md border border-slate-700/90 rounded-2xl p-3 space-y-2.5 shadow-[0_-8px_32px_rgba(0,0,0,0.6)] pointer-events-auto">
            {cartOpen && (
              <ul className="text-sm space-y-2 max-h-[30vh] overflow-y-auto border-b border-slate-800 pb-2.5">
                {cart.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-2">
                    <span className="truncate text-slate-200">{x.name}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button onClick={() => changeQty(x.id, -1)} className="w-6 h-6 rounded-md bg-slate-800 flex items-center justify-center"><Minus className="w-3 h-3" /></button>
                      <span className="font-mono tabular-nums text-xs w-4 text-center">{x.qty}</span>
                      <button onClick={() => changeQty(x.id, 1)} className="w-6 h-6 rounded-md bg-orange-600 flex items-center justify-center"><Plus className="w-3 h-3" /></button>
                      <span className="font-mono tabular-nums text-slate-300 text-xs w-16 text-right">{money(x.price * x.qty)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCartOpen((o) => !o)}
                className="h-12 px-3 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 flex items-center gap-1.5 text-xs font-bold shrink-0"
              >
                <span className="bg-orange-600 text-white px-2 py-0.5 rounded-full tabular-nums">{cartCount}</span>
                {cartOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
              </button>
              <Button onClick={sendOrder} disabled={sending} className="flex-1 h-12 text-base font-bold rounded-xl btn-3d-primary border-0 text-white tabular-nums">
                {sending ? ct('sending') : `${ct('send')} · ${money(cartTotal)}`}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Navigation Dock */}
      <nav className="fixed bottom-0 inset-x-0 z-20 bg-slate-950/95 backdrop-blur-md border-t border-slate-800 grid grid-cols-2">
        <button onClick={() => setTab('menu')} className={`py-3 flex flex-col items-center gap-0.5 text-xs font-semibold relative transition-colors ${tab === 'menu' ? 'text-orange-400' : 'text-slate-400 hover:text-slate-200'}`}>
          <UtensilsCrossed className="w-5 h-5" />{ct('menu')}
          {cartCount > 0 && <span className="absolute top-1.5 left-1/2 ml-2 bg-orange-600 text-white text-[10px] px-1.5 rounded-full font-bold tabular-nums">{cartCount}</span>}
        </button>
        <button onClick={() => { setTab('table'); setReadyBanner(false); }} className={`py-3 flex flex-col items-center gap-0.5 text-xs font-semibold transition-colors ${tab === 'table' ? 'text-orange-400' : 'text-slate-400 hover:text-slate-200'}`}>
          <ShoppingCart className="w-5 h-5" />{ct('my_table')}
        </button>
      </nav>
    </div>
  );
};

export default ClientView;
