import React, { useState, useEffect, useCallback, useRef } from 'react';
import { CreditCard, Loader2, CheckCircle2, XCircle, Copy } from 'lucide-react';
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

// Pago desde la mesa: el cliente elige el medio y avisa; el CAJERO controla y acepta. Nada se marca pagado desde acá.
const ClientPay = ({ restaurantRef, table, clientToken, ct, money, errText, active }) => {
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
  }, [load, active]);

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
      <div className="bg-green-900/40 border border-green-700 rounded-xl p-4 flex items-center gap-3">
        <CheckCircle2 className="w-7 h-7 text-green-400 shrink-0" />
        <div><p className="font-semibold text-green-300">{ct('pay_accepted')}</p><p className="text-sm text-green-200/80">{req.method_name} · {money(req.amount)}</p></div>
      </div>
    );
  }
  if (!hasBill) return null;

  if (req?.status === 'pending') {
    return (
      <div className="bg-slate-800 border border-sky-700 rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-sky-300"><Loader2 className="w-5 h-5 animate-spin" /><p className="font-semibold">{ct('pay_waiting')}</p></div>
        <div className="flex justify-between text-lg font-bold"><span>{req.method_name}</span><span>{money(req.amount)}</span></div>
        {req.kind === 'pix' && (
          <div className="text-sm space-y-2">
            <p className="text-slate-300">{ct('pay_pix_hint')}</p>
            {st.pix ? (
              <div className="bg-slate-900 rounded-lg p-3 space-y-1">
                <p className="text-xs text-slate-400">{ct('pay_pix_key')}</p>
                <div className="flex items-center justify-between gap-2"><span className="font-mono break-all">{st.pix.key}</span>
                  <Button size="sm" variant="outline" onClick={() => copy(st.pix.key)} className="border-slate-600 text-slate-100 shrink-0"><Copy className="w-4 h-4 mr-1" />{ct('pay_copy')}</Button></div>
                {st.pix.holder && <p className="text-xs text-slate-400">{ct('pay_holder')}: {st.pix.holder}</p>}
              </div>
            ) : <p className="text-slate-400">{ct('pay_cash_hint')}</p>}
          </div>
        )}
        {req.kind === 'transfer' && (
          <div className="text-sm space-y-2">
            <p className="text-slate-300">{ct('pay_transfer_hint')}</p>
            {st.alias ? (
              <div className="bg-slate-900 rounded-lg p-3 flex items-center justify-between gap-2"><span className="font-mono break-all">{st.alias}</span>
                <Button size="sm" variant="outline" onClick={() => copy(st.alias)} className="border-slate-600 text-slate-100 shrink-0"><Copy className="w-4 h-4 mr-1" />{ct('pay_copy')}</Button></div>
            ) : <p className="text-slate-400">{ct('pay_cash_hint')}</p>}
          </div>
        )}
        {(req.kind === 'cash' || req.kind === 'card' || req.kind === 'other') && <p className="text-sm text-slate-300">{ct('pay_cash_hint')}</p>}
        <Button variant="outline" disabled={busy} onClick={cancel} className="w-full border-slate-600 text-slate-200">{ct('pay_cancel')}</Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {req?.status === 'rejected' && (
        <div className="bg-red-900/30 border border-red-800 rounded-xl p-3 flex items-start gap-2">
          <XCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div className="text-sm"><p className="font-semibold text-red-300">{ct('pay_rejected')}</p>
            {req.reject_reason && <p className="text-red-200/80">{req.reject_reason}</p>}<p className="text-slate-400">{ct('pay_try_again')}</p></div>
        </div>
      )}
      {!picking ? (
        <Button onClick={() => setPicking(true)} className="w-full h-12 text-base bg-green-600 hover:bg-green-700 text-white">
          <CreditCard className="w-5 h-5 mr-2" />{ct('pay_btn')} · {money(st.bill.subtotal)}
        </Button>
      ) : (
        <div className="bg-slate-800 rounded-xl p-3 space-y-2">
          <p className="text-sm text-slate-300">{ct('pay_pick')}</p>
          {st.methods.map((m) => (
            <button key={m.id} disabled={busy} onClick={() => pay(m)} className="w-full flex items-center justify-between bg-slate-700 hover:bg-slate-600 rounded-lg px-3 py-3 text-left">
              <span className="font-medium">{m.name}</span>
              <span className="text-sm text-slate-300">
                {m.modifier_type === 'discount' && m.modifier_value ? `-${m.modifier_value}% · ` : m.modifier_type === 'tax' && m.modifier_value ? `+${m.modifier_value}% · ` : ''}
                {money(Math.round(st.bill.subtotal * (m.modifier_type === 'discount' ? 1 - m.modifier_value / 100 : m.modifier_type === 'tax' ? 1 + m.modifier_value / 100 : 1) * 100) / 100)}
              </span>
            </button>
          ))}
          <Button variant="ghost" onClick={() => setPicking(false)} className="w-full text-slate-400">{ct('pay_cancel')}</Button>
        </div>
      )}
    </div>
  );
};

export default ClientPay;
