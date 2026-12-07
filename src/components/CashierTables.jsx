import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import { RefreshCw, Receipt, BellRing, Check, X, Wallet, Printer, Ticket, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { useSettings } from '@/contexts/SettingsContext';
import { useCashierT } from '@/lib/cashierI18n';
import { usePrintT } from '@/lib/printI18n';
import PrintTicketDialog from '@/components/PrintTicketDialog';

import WaitTimer from '@/components/ui/WaitTimer';
// Una mesa puede tener varios pedidos de pago a la vez (uno por cliente). Compatible con el formato viejo (pay_request).
const requestsOf = (t) => (Array.isArray(t?.pay_requests) ? t.pay_requests : t?.pay_request ? [t.pay_request] : []);

const money = (n) => `$${Number(n || 0).toFixed(2)}`;

// Cobro de mesas del salón. Toda la lógica de dinero vive en la base:
// cashier_open_tables (lee) y cashier_collect_table (cobra, marca pagadas las comandas y libera la mesa).
const CashierTables = ({ restaurant }) => {
  const st = useCashierT();
  const pt = usePrintT();
  const { toast } = useToast();
  const { formatTime } = useSettings();
  const [tables, setTables] = useState([]);
  const [methods, setMethods] = useState([]);
  const [openTable, setOpenTable] = useState(null);
  const [picked, setPicked] = useState([]);
  const [methodId, setMethodId] = useState('');
  const [discount, setDiscount] = useState('0');
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [offline, setOffline] = useState(false);
  const [printDoc, setPrintDoc] = useState(null);
  const [lastReceipt, setLastReceipt] = useState(null);
  const [tablePromo, setTablePromo] = useState(null);
  const [couponCode, setCouponCode] = useState('');
  const [couponContact, setCouponContact] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponErr, setCouponErr] = useState('');
  const lastFetch = useRef(0);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('cashier_open_tables');
    lastFetch.current = Date.now();
    if (error) { setOffline(true); return; }
    setOffline(false);
    setTables(Array.isArray(data) ? data : []);
  }, []);

  // Si se corta internet o el equipo despierta, recarga las mesas
  useReconnectRefresh(load);

  useEffect(() => {
    if (!restaurant?.id) return undefined;
    load();
    supabase.from('payment_methods').select('*').eq('restaurant_id', restaurant.id).eq('is_active', true).order('name')
      .then(({ data }) => {
        const uniq = Array.from(new Map((data || []).map((m) => [m.name, m])).values()).filter((m) => m.name && !m.name.toLowerCase().includes('mercado'));
        setMethods(uniq);
        if (uniq[0]) setMethodId((cur) => cur || uniq[0].id);
      });
    const ch = supabase.channel(`cashier_tables_${restaurant.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `restaurant_id=eq.${restaurant.id}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `restaurant_id=eq.${restaurant.id}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'table_payment_requests', filter: `restaurant_id=eq.${restaurant.id}` }, load)
      .subscribe(reconnectHandler(load));
    const iv = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30000);
    const vis = () => { if (document.visibilityState === 'visible' && Date.now() - lastFetch.current > 5000) load(); };
    document.addEventListener('visibilitychange', vis);
    return () => { supabase.removeChannel(ch); clearInterval(iv); document.removeEventListener('visibilitychange', vis); };
  }, [restaurant?.id, load]);

  const current = useMemo(() => tables.find((t) => t.table_number === openTable) || null, [tables, openTable]);

  const loadTablePromo = useCallback(async (tableNum) => {
    if (!restaurant?.id || !tableNum) { setTablePromo(null); return; }
    const { data, error } = await supabase.rpc('get_table_promo_status', {
      p_restaurant_id: restaurant.id,
      p_table_number: tableNum,
      p_client_token: null,
    });
    if (!error && data?.ok) setTablePromo(data);
  }, [restaurant?.id]);

  // Si la mesa abierta ya no existe (la cobró otro cajero), se cierra el detalle.
  useEffect(() => {
    if (openTable && !current) { setOpenTable(null); setPicked([]); setTablePromo(null); }
    else if (openTable && current) loadTablePromo(current.table_number);
  }, [openTable, current, loadTablePromo]);

  const openDetail = (t) => {
    setOpenTable(t.table_number);
    setPicked((t.orders || []).map((o) => o.id));
    setDiscount('0');
    setCouponCode('');
    setCouponContact('');
    setCouponErr('');
    loadTablePromo(t.table_number);
  };

  const applyTableCoupon = async () => {
    if (!restaurant?.id || !current || couponBusy) return;
    const code = couponCode.trim().toUpperCase();
    if (!code) { setCouponErr(st('coupon_err_empty_code')); return; }
    if (!picked.length) {
      toast({ variant: 'destructive', title: st('error'), description: st('pick_orders') });
      return;
    }
    const contact = couponContact.trim();
    const isEmail = contact.includes('@');
    setCouponErr('');
    setCouponBusy(true);
    const { data, error } = await supabase.rpc('apply_table_promo_coupon', {
      p_restaurant_id: restaurant.id,
      p_table_number: current.table_number,
      p_client_token: null,
      p_order_ids: picked,
      p_code: code,
      p_email: isEmail ? contact : null,
      p_phone: !isEmail && contact ? contact : null,
    });
    setCouponBusy(false);

    if (error) {
      setCouponErr(error.message);
      toast({ variant: 'destructive', title: st('error'), description: error.message });
      return;
    }
    if (!data?.ok) {
      const k = `coupon_err_${data?.code || 'not_found'}`;
      const msg = st(k) === k ? st('coupon_err_not_found') : st(k);
      setCouponErr(msg);
      toast({ variant: 'destructive', title: st('error'), description: msg });
      return;
    }

    toast({ title: `${st('coupon_applied_ok')} (${data.code})`, description: `-${money(data.discount_amount)}` });
    setCouponCode('');
    await Promise.all([load(), loadTablePromo(current.table_number)]);
  };

  const method = methods.find((m) => m.id === methodId);
  const pickedOrders = (current?.orders || []).filter((o) => picked.includes(o.id));
  const subtotal = pickedOrders.reduce((a, o) => a + Number(o.total_amount || 0), 0);
  const pct = Math.min(100, Math.max(0, Number(discount) || 0));
  const modFactor = method?.modifier_type === 'discount' ? 1 - (method.modifier_value || 0) / 100
    : method?.modifier_type === 'tax' ? 1 + (method.modifier_value || 0) / 100 : 1;
  const finalAmount = Math.round(subtotal * (1 - pct / 100) * modFactor * 100) / 100;

  const pickedItems = useMemo(
    () => pickedOrders.flatMap((o) => (o.items || []).map((it) => ({
      name: it.name,
      qty: Number(it.qty || it.quantity || 1),
      price: Number(it.price || 0),
    }))),
    [pickedOrders]
  );

  const collect = async () => {
    if (!picked.length) return toast({ variant: 'destructive', title: st('error'), description: st('pick_orders') });
    if (!methodId) return toast({ variant: 'destructive', title: st('error'), description: st('pick_method') });
    const d = Number(discount || 0);
    if (Number.isNaN(d) || d < 0 || d > 100) return toast({ variant: 'destructive', title: st('error'), description: st('bad_discount') });
    setBusy(true);
    const { data, error } = await supabase.rpc('cashier_collect_table', {
      p_table: current.table_number, p_order_ids: picked, p_method_id: methodId, p_extra_discount_pct: d,
    });
    setBusy(false);
    if (error) {
      toast({ variant: 'destructive', title: st('error'), description: error.message });
      load();
      return;
    }
    toast({ title: st('collected'), description: `${money(data?.final)} · ${data?.table_freed ? st('table_freed') : st('table_open')}` });
    setLastReceipt({
      kind: 'receipt',
      restaurantName: restaurant?.name,
      restaurantPhone: restaurant?.phone,
      restaurantAddress: restaurant?.address,
      channelLabel: `${pt('table_lbl')} ${current.table_number}`,
      date: new Date().toISOString(),
      items: pickedItems,
      subtotal,
      finalAmount: Number(data?.final ?? finalAmount),
      methodName: method?.name,
    });
    setOpenTable(null);
    setPicked([]);
    load();
  };

  const resolveRequest = async (pr, accept) => {
    if (!pr) return;
    setBusy(true);
    const { error } = await supabase.rpc('cashier_resolve_payment_request', { p_request: pr.id, p_accept: accept, p_reason: accept ? null : reason.trim() || null });
    setBusy(false);
    if (error) { toast({ variant: 'destructive', title: st('error'), description: error.message }); load(); return; }
    toast({ title: accept ? st('pay_accepted_ok') : st('pay_rejected_ok') });
    setReason('');
    load(); // si la mesa quedó sin comandas desaparece sola; si quedan otros clientes, sigue abierta
  };

  // Marcar solo las comandas de un cliente (para cobrarle por el camino normal)
  const pickOnly = (ids) => setPicked((current?.orders || []).map((o) => o.id).filter((id) => ids.includes(id)));

  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const printDlg = (
    <PrintTicketDialog doc={printDoc} open={Boolean(printDoc)} onClose={() => setPrintDoc(null)} />
  );

  if (current) {
    const orders = current.orders || [];
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-4 rounded-2xl shadow-sm">
          <div>
            <h2 className="text-xl font-bold text-slate-900">{st('table')} {current.table_number}</h2>
            {current.waiter_name && <p className="text-sm text-slate-500">{st('waiter')}: {current.waiter_name}</p>}
            {tablePromo?.linked_customer && (
              <p className="text-xs font-medium text-emerald-700 mt-0.5">
                {st('linked_customer')}: {tablePromo.linked_customer.name}
                {tablePromo.linked_customer.email ? ` (${tablePromo.linked_customer.email})` : ''} · {tablePromo.linked_customer.purchase_count} compras
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!picked.length}
              onClick={() => setPrintDoc({
                kind: 'kitchen',
                restaurantName: restaurant?.name,
                channelLabel: `${pt('table_lbl')} ${current.table_number}`,
                waiterName: current.waiter_name,
                date: new Date().toISOString(),
                items: pickedItems,
              })}
              className="text-slate-700"
            >
              <Printer className="w-4 h-4 mr-1.5" />{pt('print_kitchen')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!picked.length}
              onClick={() => setPrintDoc({
                kind: 'receipt',
                isPreCheck: true,
                restaurantName: restaurant?.name,
                restaurantPhone: restaurant?.phone,
                restaurantAddress: restaurant?.address,
                channelLabel: `${pt('table_lbl')} ${current.table_number}`,
                date: new Date().toISOString(),
                items: pickedItems,
                subtotal,
                finalAmount,
                methodName: method?.name,
              })}
              className="text-slate-700"
            >
              <Printer className="w-4 h-4 mr-1.5" />{pt('print_precheck')}
            </Button>
            <Button variant="outline" onClick={() => { setOpenTable(null); setPicked([]); }}>{st('cancel')}</Button>
          </div>
        </div>

        {requestsOf(current).map((pr) => (
          <div key={pr.id} className="bg-sky-50 border-2 border-sky-300 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-sky-800 font-semibold"><Wallet className="w-5 h-5" />{pr.client_name ? `${pr.client_name} · ` : ''}{st('pay_req')} {pr.method_name}</div>
            <div className="text-3xl font-bold text-slate-900">{money(pr.amount)}</div>
            <p className="text-sm text-slate-600">{st('pay_check_hint')}</p>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={st('pay_reason')} maxLength={200}
              className="w-full px-3 py-2 border rounded-lg bg-white text-slate-900 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <Button disabled={busy} onClick={() => resolveRequest(pr, true)} className="bg-green-600 hover:bg-green-700 text-white h-11"><Check className="w-4 h-4 mr-1" />{st('pay_confirm')}</Button>
              <Button disabled={busy} variant="outline" onClick={() => resolveRequest(pr, false)} className="h-11 border-red-300 text-red-700"><X className="w-4 h-4 mr-1" />{st('pay_reject')}</Button>
            </div>
            {Array.isArray(pr.order_ids) && pr.order_ids.length > 0 && (
              <button type="button" onClick={() => pickOnly(pr.order_ids)} className="text-xs text-sky-700 underline">{st('pick_client_orders')}</button>
            )}
          </div>
        ))}

        <div className="bg-white rounded-2xl shadow-sm divide-y divide-slate-100">
          <label className="flex items-center gap-2 p-3 text-sm font-medium text-slate-600">
            <input type="checkbox" checked={picked.length === orders.length} onChange={(e) => setPicked(e.target.checked ? orders.map((o) => o.id) : [])} />
            {st('select_all')}
          </label>
          {orders.map((o) => {
            const promoRow = (tablePromo?.applied_orders || []).find((x) => x.order_id === o.id);
            return (
              <label key={o.id} className="flex items-start gap-3 p-3 cursor-pointer">
                <input type="checkbox" className="mt-1" checked={picked.includes(o.id)} onChange={() => toggle(o.id)} />
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="text-slate-500">
                      {formatTime(o.created_at)}{o.waiter_name ? ` · ${o.waiter_name}` : ''}{o.helped_by_name ? ` · ${o.helped_by_name} ${st('helped')}` : ''}{o.source === 'qr' ? ` · ${o.client_name || st('source_qr')}` : ''}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {promoRow?.coupon_code && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                          <Ticket className="w-3 h-3" />{promoRow.coupon_code} (-{money(promoRow.discount_amount)})
                        </span>
                      )}
                      <span className="font-bold text-slate-900">{money(o.total_amount)}</span>
                    </div>
                  </div>
                  <ul className="text-sm text-slate-700 mt-1">
                    {(o.items || []).map((i, k) => (
                      <li key={k}>{i.qty || i.quantity || 1} × {i.name}</li>
                    ))}
                  </ul>
                </div>
              </label>
            );
          })}
        </div>

        <div className="bg-white rounded-2xl shadow-sm p-4 space-y-4">
          <div>
            <p className="text-sm font-medium text-slate-600 mb-2">{st('method')}</p>
            <div className="flex flex-wrap gap-2">
              {methods.map((m) => (
                <button key={m.id} onClick={() => setMethodId(m.id)}
                  className={`px-3 py-2 rounded-lg border text-sm font-medium ${methodId === m.id ? 'bg-cyan-600 text-white border-cyan-600' : 'bg-white text-slate-700 border-slate-200'}`}>
                  {m.name}
                  {m.modifier_type !== 'none' && m.modifier_value ? ` (${m.modifier_type === 'discount' ? '-' : '+'}${m.modifier_value}%)` : ''}
                </button>
              ))}
            </div>
          </div>
          {/* Cupón de descuento (solo si hay cupones activos cargados en Promociones) */}
          {tablePromo?.has_active_coupons === true && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
            <p className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Ticket className="w-4 h-4 text-orange-600" />{st('coupon_title')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={couponCode}
                onChange={(e) => { setCouponCode(e.target.value.toUpperCase()); setCouponErr(''); }}
                placeholder={st('coupon_ph')}
                maxLength={40}
                className="px-3 py-2 border rounded-lg bg-white text-slate-900 text-sm font-mono uppercase"
              />
              <input
                type="text"
                value={couponContact}
                onChange={(e) => setCouponContact(e.target.value)}
                placeholder={st('coupon_email_ph')}
                maxLength={120}
                className="px-3 py-2 border rounded-lg bg-white text-slate-900 text-sm"
              />
              <Button
                type="button"
                variant="outline"
                disabled={couponBusy || !couponCode.trim() || !picked.length}
                onClick={applyTableCoupon}
                className="border-orange-500 text-orange-700 hover:bg-orange-50"
              >
                {couponBusy ? st('coupon_applying') : st('coupon_apply')}
              </Button>
            </div>
            {couponErr && (
              <p className="text-xs text-red-600 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />{couponErr}
              </p>
            )}
          </div>
          )}
          <div className="flex items-center gap-3">
            <label className="text-sm font-medium text-slate-600">{st('extra_discount')}</label>
            <input type="number" min="0" max="100" value={discount} onChange={(e) => setDiscount(e.target.value)}
              className="w-24 px-3 py-2 border rounded-lg bg-slate-50 text-slate-900" />
          </div>
          {Number(tablePromo?.total_discount || 0) > 0 && (
            <div className="flex justify-between text-sm text-emerald-700 font-medium">
              <span>{st('coupon_badge')}</span>
              <span>-{money(tablePromo.total_discount)}</span>
            </div>
          )}
          <div className="flex justify-between text-sm text-slate-600"><span>{st('subtotal')}</span><span>{money(subtotal)}</span></div>
          <div className="flex justify-between text-xl font-bold text-slate-900"><span>{st('total_to_pay')}</span><span>{money(finalAmount)}</span></div>
          <Button className="w-full bg-green-600 hover:bg-green-700 text-white h-12 text-base" disabled={busy || !picked.length} onClick={collect}>
            <Check className="w-5 h-5 mr-2" />{busy ? st('collecting') : st('collect')}
          </Button>
        </div>
        {printDlg}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between bg-white p-4 rounded-2xl shadow-sm">
        <h2 className="text-xl font-bold text-slate-900">{st('title')}</h2>
        <Button variant="outline" size="sm" onClick={load}><RefreshCw className="w-4 h-4 mr-2" />{st('refresh')}</Button>
      </div>
      {lastReceipt && (
        <div className="bg-emerald-50 border border-emerald-300 rounded-xl px-4 py-2.5 flex items-center justify-between gap-2 text-sm">
          <span className="font-medium text-emerald-900 truncate">
            {lastReceipt.channelLabel} · {money(lastReceipt.finalAmount)}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPrintDoc(lastReceipt)}
              className="h-8 bg-white border-emerald-400 text-emerald-900 hover:bg-emerald-100"
            >
              <Printer className="w-3.5 h-3.5 mr-1.5" />{pt('last_receipt')}
            </Button>
            <button
              type="button"
              onClick={() => setLastReceipt(null)}
              className="p-1 text-emerald-700 hover:text-emerald-900"
              aria-label={pt('close_btn')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
      {offline && <p className="text-sm text-amber-600 px-2">{st('offline')}</p>}
      {tables.length === 0 ? (
        <div className="bg-white rounded-2xl shadow-sm p-8 text-center text-slate-400">{st('none')}</div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {tables.map((t) => {
            const total = (t.orders || []).reduce((a, o) => a + Number(o.total_amount || 0), 0);
            return (
              <button key={t.table_number} onClick={() => openDetail(t)}
                className={`text-left bg-white rounded-2xl shadow-sm p-4 border-2 ${requestsOf(t).length ? 'border-sky-400' : t.bill_requested ? 'border-amber-400' : 'border-transparent'} hover:shadow-md transition`}>
                <div className="flex items-center justify-between">
                  <span className="text-lg font-bold text-slate-900">{st('table')} {t.table_number}</span>
                  {t.bill_requested && <BellRing className="w-5 h-5 text-amber-500" />}
                </div>
                {t.waiter_name && <p className="text-xs text-slate-500">{t.waiter_name}</p>}
                {(() => {
                  // Espera: el pedido de pago más viejo o, si no hay, el pedido de cuenta (la caja ya lo tiene que atender)
                  const reqs = requestsOf(t);
                  const since = reqs.length ? reqs.reduce((m, r) => (r.created_at < m ? r.created_at : m), reqs[0].created_at) : t.bill_requested_at;
                  return since ? <div className="mt-1"><WaitTimer since={since} tone="light" /></div> : null;
                })()}
                {requestsOf(t).length ? <p className="text-xs font-bold text-sky-700 mt-1">{st('pay_requested')} · {requestsOf(t).length > 1 ? `${requestsOf(t).length} ${st('clients')}` : requestsOf(t)[0].method_name}</p>
                  : t.bill_requested && <p className="text-xs font-medium text-amber-600 mt-1">{st('bill_asked')}</p>}
                <p className="text-xl font-bold text-green-600 mt-2"><Receipt className="w-4 h-4 inline mr-1 -mt-1" />{money(total)}</p>
              </button>
            );
          })}
        </div>
      )}
      {printDlg}
    </div>
  );
};

export default CashierTables;
