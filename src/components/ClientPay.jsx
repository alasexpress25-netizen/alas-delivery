import React, { useState, useEffect, useCallback, useRef } from 'react';
import { CreditCard, Loader2, CheckCircle2, XCircle, Copy, DollarSign, Smartphone, ArrowLeftRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';

const FN = `${import.meta.env.VITE_SUPABASE_URL || 'https://fpiocfqsroszjgesleat.supabase.co'}/functions/v1/mesa-pago`;

const api = async (path, body) => {
  try {
    const res = await fetch(`${FN}/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, data };
  } catch {
    return { ok: false, data: { code: 'network' } };
  }
};

const methodIcon = (name) => {
  const n = (name || '').toLowerCase();
  if (n.includes('efectivo') || n.includes('dinheiro') || n.includes('cash')) return <DollarSign className="w-4 h-4 text-emerald-400" />;
  if (n.includes('transfer')) return <ArrowLeftRight className="w-4 h-4 text-sky-400" />;
  if (n.includes('pix') || n.includes('mercado') || n.includes('qr')) return <Smartphone className="w-4 h-4 text-orange-400" />;
  return <CreditCard className="w-4 h-4 text-amber-400" />;
};

// Pago desde la mesa: el cliente elige el medio y avisa; el CAJERO controla y acepta. Nada se marca pagado desde acá.
const ClientPay = ({ restaurantRef, table, clientToken, ct, money, errText, active, refreshTrigger }) => {
  const { toast } = useToast();
  const [st, setSt] = useState(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const lastStatus = useRef(null);
  const qs = `r=${encodeURIComponent(restaurantRef)}&mesa=${encodeURIComponent(table)}&client=${encodeURIComponent(clientToken)}`;

  const load = useCallback(async () => {
    const r = await api(`status?${qs}`);
    if (!r.ok || !r.data?.success) return;
    const status = r.data.request?.status || null;
    if (lastStatus.current === 'pending' && (status === 'accepted' || status === 'rejected')) {
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    }
    lastStatus.current = status;
    setSt(r.data);
  }, [qs]);

  useEffect(() => {
    load();
    const iv = setInterval(() => { if (document.visibilityState === 'visible') load(); }, active ? 5000 : 8000);
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVis); };
  }, [load, active, refreshTrigger]);

  if (!st) return null;
  const req = st.request;
  const hasBill = st.bill?.count > 0;

  const pay = async (m) => {
    if (busy) return;
    setBusy(true);
    const r = await api('request', { r: restaurantRef, mesa: table, client: clientToken, method_id: m.id });
    setBusy(false);
    if (!r.ok) { toast({ variant: 'destructive', title: ct('error'), description: errText(r.data?.code) }); return; }
    setPicking(false);
    load();
  };
  const cancel = async () => { setBusy(true); await api('cancel', { r: restaurantRef, mesa: table, client: clientToken }); setBusy(false); load(); };
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast({ title: ct('pay_copied') }); } catch { /* sin permiso */ } };

  if (req?.status === 'accepted' && !hasBill) {
    return (
      <div className="bg-emerald-950/60 border border-emerald-500/40 rounded-2xl p-4 flex items-center gap-3 surface-satin-dark">
        <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0" />
        <div>
          <p className="font-bold text-emerald-300">{ct('pay_accepted')}</p>
          <p className="text-sm text-emerald-200/80 tabular-nums">{req.method_name} · {money(req.amount)}</p>
        </div>
      </div>
    );
  }
  if (!hasBill) return null;

  if (req?.status === 'pending') {
    return (
      <div className="bg-slate-900/90 border border-sky-500/40 rounded-2xl p-4 space-y-3 surface-satin-dark">
        <div className="flex items-center gap-2 text-sky-300"><Loader2 className="w-5 h-5 animate-spin" /><p className="font-bold">{ct('pay_waiting')}</p></div>
        <div className="flex justify-between text-lg font-extrabold tabular-nums"><span>{req.method_name}</span><span className="text-orange-400">{money(req.amount)}</span></div>
        {req.kind === 'pix' && (
          <div className="text-sm space-y-2">
            <p className="text-slate-300">{ct('pay_pix_hint')}</p>
            {st.pix ? (
              <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-1.5">
                <p className="text-xs text-slate-400">{ct('pay_pix_key')}</p>
                <div className="flex items-center justify-between gap-2"><span className="font-mono text-xs sm:text-sm break-all">{st.pix.key}</span>
                  <Button size="sm" variant="outline" onClick={() => copy(st.pix.key)} className="bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700 shrink-0"><Copy className="w-4 h-4 mr-1" />{ct('pay_copy')}</Button></div>
                {st.pix.holder && <p className="text-xs text-slate-400">{ct('pay_holder')}: {st.pix.holder}</p>}
              </div>
            ) : <p className="text-slate-400">{ct('pay_cash_hint')}</p>}
          </div>
        )}
        {req.kind === 'transfer' && (
          <div className="text-sm space-y-2">
            <p className="text-slate-300">{ct('pay_transfer_hint')}</p>
            {st.alias ? (
              <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2"><span className="font-mono text-xs sm:text-sm break-all">{st.alias}</span>
                <Button size="sm" variant="outline" onClick={() => copy(st.alias)} className="bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700 shrink-0"><Copy className="w-4 h-4 mr-1" />{ct('pay_copy')}</Button></div>
            ) : <p className="text-slate-400">{ct('pay_cash_hint')}</p>}
          </div>
        )}
        {(req.kind === 'cash' || req.kind === 'card' || req.kind === 'other') && <p className="text-sm text-slate-300">{ct('pay_cash_hint')}</p>}
        <Button variant="outline" disabled={busy} onClick={cancel} className="w-full bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700">{ct('pay_cancel')}</Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {req?.status === 'rejected' && (
        <div className="bg-rose-950/60 border border-rose-500/40 rounded-2xl p-3.5 flex items-start gap-2.5">
          <XCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="text-sm"><p className="font-bold text-rose-300">{ct('pay_rejected')}</p>
            {req.reject_reason && <p className="text-rose-200/80">{req.reject_reason}</p>}<p className="text-slate-400">{ct('pay_try_again')}</p></div>
        </div>
      )}
      {!picking ? (
        <Button
          onClick={() => setPicking(true)}
          className="w-full h-12 text-base font-bold rounded-2xl bg-gradient-to-b from-emerald-500 to-emerald-600 text-white border-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_0_#065f46,0_12px_24px_-6px_rgba(16,185,129,0.45)] hover:brightness-105 active:translate-y-[2px] active:shadow-[0_1px_0_#065f46] tabular-nums"
        >
          <CreditCard className="w-5 h-5 mr-2" />{ct('pay_btn')} · {money(st.bill.subtotal)}
        </Button>
      ) : (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-2.5 surface-satin-dark">
          <p className="text-sm font-semibold text-slate-300 mb-1">{ct('pay_pick')}</p>
          {st.methods.map((m) => (
            <button
              key={m.id}
              disabled={busy}
              onClick={() => pay(m)}
              className="w-full flex items-center justify-between bg-slate-800/90 hover:bg-slate-800 border border-slate-700/80 rounded-xl px-4 py-3 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_3px_0_#020617] active:translate-y-[2px] active:shadow-[0_1px_0_#020617] transition-all"
            >
              <span className="font-semibold flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-slate-900 flex items-center justify-center border border-slate-700">
                  {methodIcon(m.name)}
                </span>
                {m.name}
              </span>
              <span className="text-sm font-mono tabular-nums font-bold text-slate-200">
                {m.modifier_type === 'discount' && m.modifier_value ? <span className="text-emerald-400 mr-1.5">-{m.modifier_value}% ·</span> : m.modifier_type === 'tax' && m.modifier_value ? <span className="text-amber-400 mr-1.5">+{m.modifier_value}% ·</span> : ''}
                {money(Math.round(st.bill.subtotal * (m.modifier_type === 'discount' ? 1 - m.modifier_value / 100 : m.modifier_type === 'tax' ? 1 + m.modifier_value / 100 : 1) * 100) / 100)}
              </span>
            </button>
          ))}
          <Button variant="ghost" onClick={() => setPicking(false)} className="w-full text-slate-400 hover:text-white hover:bg-slate-800">{ct('pay_cancel')}</Button>
        </div>
      )}
    </div>
  );
};

export default ClientPay;
