import React, { useState, useEffect } from 'react';
import { Wallet, AlertTriangle, Check, Clock, ShieldAlert } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { pinInputProps } from '@/lib/pinInput';
import { formatPayoutFrequency } from '@/lib/driverPay';

const money = (n) => `$${Number(n || 0).toFixed(2)}`;
const pinField = 'w-full p-3 border border-slate-300 rounded-lg text-center text-xl tracking-widest text-slate-900 bg-white focus:ring-2 focus:ring-slate-500 outline-none';
const selectCls = 'w-full p-3 border border-slate-300 rounded-lg text-slate-900 bg-white';

const COPY = {
  es: {
    titleNormal: 'Comisiones pendientes de pago',
    titleOverdue: 'Plazo vencido: pagar al repartidor',
    msgHandover: 'Hay comisiones para pagar al repartidor. ¿Desea pagar ahora o al cierre de caja?',
    msgClose: 'Hay comisiones para pagar al repartidor antes de cerrar. ¿Desea pagar ahora o dejarlo para el próximo turno?',
    msgOpen: 'Quedó comisión pendiente al repartidor. ¿Desea pagar ahora o al cambio de turno?',
    msgManual: 'Seleccioná los repartidores a los que querés pagar su comisión acumulada desde la caja.',
    msgOverdueLead: 'Los repartidores deben cobrar antes del plazo configurado y ya pasaron esos días. ¿Pagar al repartidor ahora?',
    overdueBadge: 'Vencido',
    daysLbl: 'días pendientes',
    cycleLbl: 'Cobro',
    ordersWord: 'pedidos',
    payNow: 'Pagar ahora',
    deferHandover: 'Al cierre de caja',
    deferClose: 'Dejar para próximo turno',
    deferOpen: 'Al cambio de turno',
    noPayBtn: 'No pagar todavía',
    reasonPrompt: 'Como ya pasó el plazo de pago, ingresá tu código de cajero y el motivo por el cual no se le paga para que quede asentado:',
    cashierLbl: 'Cajero',
    pickCashier: 'Elegí tu nombre',
    pinLbl: 'Código / PIN de cajero',
    reasonLbl: '¿Por qué no se le paga? (obligatorio)',
    reasonPh: 'Ej: No alcanza el cambio en caja, el repartidor pasa mañana...',
    confirmNoPay: 'Registrar motivo y continuar',
    back: 'Volver',
    paidOk: 'Comisiones pagadas y registradas en caja',
    deferredOk: 'Registro guardado en el historial',
    pickOne: 'Marcá al menos un repartidor para pagar.',
    errNeedReason: 'Escribí el motivo (mínimo 3 caracteres).',
    errNeedCashier: 'Elegí tu nombre de cajero.',
    errNeedPin: 'Ingresá tu PIN de cajero.',
  },
  pt: {
    titleNormal: 'Comissões pendentes de pagamento',
    titleOverdue: 'Prazo vencido: pagar ao entregador',
    msgHandover: 'Há comissões para pagar ao entregador. Deseja pagar agora ou no fechamento do caixa?',
    msgClose: 'Há comissões para pagar ao entregador antes de fechar. Deseja pagar agora ou deixar para o próximo turno?',
    msgOpen: 'Ficou comissão pendente ao entregador. Deseja pagar agora ou na troca de turno?',
    msgManual: 'Selecione os entregadores para pagar a comissão acumulada pelo caixa.',
    msgOverdueLead: 'Os entregadores devem receber antes do prazo configurado e esses dias já passaram. Pagar ao entregador agora?',
    overdueBadge: 'Vencido',
    daysLbl: 'dias pendentes',
    cycleLbl: 'Prazo',
    ordersWord: 'pedidos',
    payNow: 'Pagar agora',
    deferHandover: 'No fechamento do caixa',
    deferClose: 'Deixar para o próximo turno',
    deferOpen: 'Na troca de turno',
    noPayBtn: 'Não pagar ainda',
    reasonPrompt: 'Como o prazo já venceu, informe seu código de caixa e o motivo pelo qual não será pago:',
    cashierLbl: 'Caixa',
    pickCashier: 'Escolha seu nome',
    pinLbl: 'Código / PIN do caixa',
    reasonLbl: 'Por que não está sendo pago? (obrigatório)',
    reasonPh: 'Ex: Sem troco suficiente, entregador passa amanhã...',
    confirmNoPay: 'Registrar motivo e continuar',
    back: 'Voltar',
    paidOk: 'Comissões pagas e registradas no caixa',
    deferredOk: 'Registro salvo no histórico',
    pickOne: 'Selecione ao menos um entregador para pagar.',
    errNeedReason: 'Escreva o motivo (mínimo 3 caracteres).',
    errNeedCashier: 'Escolha seu nome de caixa.',
    errNeedPin: 'Informe seu PIN de caixa.',
  },
  en: {
    titleNormal: 'Pending driver commissions',
    titleOverdue: 'Payout overdue: pay driver',
    msgHandover: 'There are driver commissions to pay. Pay now or at closing?',
    msgClose: 'There are driver commissions pending before closing. Pay now or leave for the next shift?',
    msgOpen: 'A driver commission carried over. Pay now or at shift handover?',
    msgManual: 'Select the drivers whose accumulated commission you want to pay from the drawer.',
    msgOverdueLead: 'Drivers must be paid within their configured payout cycle and those days have passed. Pay the driver now?',
    overdueBadge: 'Overdue',
    daysLbl: 'days pending',
    cycleLbl: 'Cycle',
    ordersWord: 'orders',
    payNow: 'Pay now',
    deferHandover: 'At cash closing',
    deferClose: 'Leave for next shift',
    deferOpen: 'At shift handover',
    noPayBtn: 'Do not pay yet',
    reasonPrompt: 'Since the payout deadline passed, enter your cashier PIN and the reason why payment is deferred:',
    cashierLbl: 'Cashier',
    pickCashier: 'Pick your name',
    pinLbl: 'Cashier PIN code',
    reasonLbl: 'Why is it not paid? (required)',
    reasonPh: 'E.g. Not enough cash in drawer, driver picks up tomorrow...',
    confirmNoPay: 'Record reason and continue',
    back: 'Back',
    paidOk: 'Commissions paid and recorded in drawer',
    deferredOk: 'Recorded in activity log',
    pickOne: 'Select at least one driver to pay.',
    errNeedReason: 'Write a reason (at least 3 characters).',
    errNeedCashier: 'Pick your cashier name.',
    errNeedPin: 'Enter your cashier PIN.',
  },
};

const DriverCommissionModal = ({
  open,
  mode = 'manual', // 'open_shift' | 'handover' | 'close_shift' | 'manual'
  onClose,
  rid,
  st,
  toast,
  pendingComm,
  cashiers = [],
  pinSet = [],
  onPaid,
  onDeferred,
}) => {
  const { lang } = useSettings();
  const C = COPY[lang] || COPY.es;
  const drivers = Array.isArray(pendingComm?.drivers) ? pendingComm.drivers : [];
  const isOverdue = Boolean(pendingComm?.has_overdue);

  const [selectedDrivers, setSelectedDrivers] = useState([]);
  const [askRefusalForm, setAskRefusalForm] = useState(false);
  const [cashierId, setCashierId] = useState('');
  const [pin, setPin] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedDrivers(drivers.map((d) => d.driver_name));
    setAskRefusalForm(false);
    setCashierId('');
    setPin('');
    setReason('');
  }, [open, pendingComm]);

  const toggleDriver = (name) => {
    setSelectedDrivers((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  };

  const selectedTotal = drivers
    .filter((d) => selectedDrivers.includes(d.driver_name))
    .reduce((acc, d) => acc + Number(d.commission_amount || 0), 0);

  const payNow = async () => {
    if (selectedDrivers.length === 0) {
      return toast({ variant: 'destructive', title: st('err_generic'), description: C.pickOne });
    }
    setBusy(true);
    const { data, error } = await supabase.rpc('driver_pay_commissions', {
      p_restaurant_id: rid,
      p_driver_names: selectedDrivers,
      p_order_ids: null,
      p_paid_from_cash: true,
      p_notes: null,
    });
    setBusy(false);
    if (error) return toast({ variant: 'destructive', title: st('err_generic'), description: error.message });
    if (!data?.ok) {
      return toast({ variant: 'destructive', title: st('err_generic'), description: st(`err_${data?.code || 'generic'}`) });
    }
    toast({ title: `${C.paidOk} (${money(data.total_paid)})` });
    onPaid?.();
  };

  const handleDeferClick = async () => {
    if (isOverdue && !askRefusalForm) {
      setAskRefusalForm(true);
      return;
    }
    if (isOverdue) {
      if (cashiers.length > 0 && !cashierId) {
        return toast({ variant: 'destructive', title: st('err_generic'), description: C.errNeedCashier });
      }
      if (cashiers.length > 0 && !pin.trim()) {
        return toast({ variant: 'destructive', title: st('err_generic'), description: C.errNeedPin });
      }
      if (reason.trim().length < 3) {
        return toast({ variant: 'destructive', title: st('err_generic'), description: C.errNeedReason });
      }
    }

    setBusy(true);
    const { data, error } = await supabase.rpc('cash_defer_driver_commissions', {
      p_restaurant_id: rid,
      p_moment: mode,
      p_cashier_id: cashierId || null,
      p_pin: pin || null,
      p_reason: reason.trim() || null,
    });
    setBusy(false);

    if (error) return toast({ variant: 'destructive', title: st('err_generic'), description: error.message });
    if (!data?.ok) {
      return toast({ variant: 'destructive', title: st('err_generic'), description: st(`err_${data?.code || 'generic'}`) });
    }
    if (data.notification_id) {
      supabase.functions.invoke('onesignal-push', {
        body: { record: { id: data.notification_id, restaurant_id: rid, type: 'cash_difference' } },
      }).catch(() => {});
    }
    if (isOverdue) toast({ title: C.deferredOk });
    onDeferred?.();
  };

  const leadMsg = isOverdue
    ? C.msgOverdueLead
    : mode === 'handover'
      ? C.msgHandover
      : mode === 'close_shift'
        ? C.msgClose
        : mode === 'open_shift'
          ? C.msgOpen
          : C.msgManual;

  const deferLabel = isOverdue
    ? C.noPayBtn
    : mode === 'handover'
      ? C.deferHandover
      : mode === 'close_shift'
        ? C.deferClose
        : C.deferOpen;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && mode === 'manual') onClose?.(); }}>
      <DialogContent className="sm:max-w-lg bg-white max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className={`flex items-center gap-2 ${isOverdue ? 'text-red-700' : 'text-slate-900'}`}>
            {isOverdue ? <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" /> : <Wallet className="w-5 h-5 text-indigo-600 shrink-0" />}
            <span>{isOverdue ? C.titleOverdue : C.titleNormal}</span>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className={`rounded-xl p-3.5 text-sm font-medium border ${
            isOverdue
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-indigo-50 border-indigo-200 text-indigo-950'
          }`}>
            {leadMsg}
          </div>

          <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-56 overflow-y-auto">
            {drivers.map((d) => {
              const checked = selectedDrivers.includes(d.driver_name);
              const freqTxt = formatPayoutFrequency(d.payout_frequency_days, lang);
              return (
                <label
                  key={d.driver_name}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer ${
                    checked ? 'bg-indigo-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleDriver(d.driver_name)}
                      className="w-4 h-4 accent-indigo-600 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-slate-900 truncate">{d.driver_name}</span>
                        {d.is_overdue && (
                          <span className="px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-red-100 text-red-700">
                            {C.overdueBadge} ({d.days_pending} {C.daysLbl})
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        {d.orders_count} {C.ordersWord} · {C.cycleLbl}: {freqTxt}
                      </p>
                    </div>
                  </div>
                  <span className="font-extrabold text-slate-900 tabular-nums shrink-0">
                    {money(d.commission_amount)}
                  </span>
                </label>
              );
            })}
          </div>

          {askRefusalForm && isOverdue ? (
            <div className="border border-red-200 bg-red-50/70 rounded-xl p-4 space-y-3">
              <div className="flex items-start gap-2 text-xs font-semibold text-red-900">
                <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{C.reasonPrompt}</span>
              </div>
              {cashiers.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700">{C.cashierLbl}</label>
                    <select value={cashierId} onChange={(e) => setCashierId(e.target.value)} className={selectCls}>
                      <option value="">{C.pickCashier}</option>
                      {cashiers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}{pinSet.includes(c.id) ? '' : ` (${st('csh_no_pin')})`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700">{C.pinLbl}</label>
                    <input
                      {...pinInputProps('driver-comm-defer-pin')}
                      maxLength={8}
                      placeholder="••••"
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                      className={pinField}
                    />
                  </div>
                </div>
              )}
              <div>
                <label className="text-xs font-semibold text-slate-700">{C.reasonLbl}</label>
                <textarea
                  value={reason}
                  maxLength={500}
                  rows={2}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={C.reasonPh}
                  className="w-full p-3 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white mt-1"
                />
              </div>
              <div className="flex flex-wrap gap-2 justify-end">
                <Button type="button" variant="outline" disabled={busy} onClick={() => setAskRefusalForm(false)}>
                  {C.back}
                </Button>
                <Button type="button" disabled={busy} onClick={handleDeferClick} className="bg-red-600 hover:bg-red-700 text-white">
                  {C.confirmNoPay}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2 justify-end pt-1">
              {mode === 'manual' ? (
                <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
                  {st('mov_cancel')}
                </Button>
              ) : (
                <Button type="button" variant="outline" disabled={busy} onClick={handleDeferClick} className="border-slate-300 text-slate-800">
                  <Clock className="w-4 h-4 mr-1.5" />
                  {deferLabel}
                </Button>
              )}
              <Button
                type="button"
                disabled={busy || selectedTotal <= 0}
                onClick={payNow}
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Check className="w-4 h-4 mr-1.5" />
                {C.payNow} ({money(selectedTotal)})
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default DriverCommissionModal;
