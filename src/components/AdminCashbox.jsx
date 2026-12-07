import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { Calendar as CalendarIcon, CalendarClock, ChevronDown, ChevronRight, Printer } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { useSettings } from '@/contexts/SettingsContext';
import { useSalonT } from '@/lib/salonI18n';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import { useFinT } from '@/lib/financeI18n';
import { usePrintT } from '@/lib/printI18n';
import { evaluateSchedules } from '@/lib/fixedExpenses';
import CashExpenses from '@/components/CashExpenses';
import CashIncomes from '@/components/CashIncomes';
import CashShiftPanel from '@/components/CashShiftPanel';
import PrintTicketDialog from '@/components/PrintTicketDialog';

// El canal sale del propio pago (una sola tabla, sin duplicados): MOSTRADOR = venta rapida, DELIVERY/RETIRO = pedidos a domicilio o para retirar, el resto = mesas del salon.
const channelOf = (p) => {
  const n = String(p.table_number || '').toUpperCase();
  if (n === 'MOSTRADOR') return 'counter';
  if (n === 'DELIVERY' || n === 'RETIRO') return 'delivery';
  return 'salon';
};
const CHANNELS = ['salon', 'delivery', 'counter'];
const CH_COLOR = { salon: 'bg-white', delivery: 'bg-white', counter: 'bg-white' };

// Estado del cobro: 'paid' cuenta en la caja; los otros tres quedan registrados pero NO suman al total.
const STATUSES = ['paid', 'cancelled', 'not_delivered', 'rejected', 'not_paid', 'courtesy'];
// Estos tres cancelan también el pedido; 'not_paid' y 'courtesy' no (el pedido sí se consumió).
const CANCELS_ORDER = ['cancelled', 'not_delivered', 'rejected'];
const STATUS_BADGE = {
  cancelled: 'bg-red-100 text-red-700',
  not_delivered: 'bg-orange-100 text-orange-700',
  rejected: 'bg-rose-100 text-rose-700',
  not_paid: 'bg-amber-100 text-amber-800',
  courtesy: 'bg-violet-100 text-violet-700',
};
const statusOf = (p) => p.status || 'paid';
const isPaid = (p) => statusOf(p) === 'paid';
const sumPaid = (list) => list.filter(isPaid).reduce((a, p) => a + Number(p.final_amount || 0), 0);

const AdminCashbox = ({ restaurant, hasInventory, openExpensesTick = 0 }) => {
  const st = useSalonT();
  const { toast } = useToast();
  const [channel, setChannel] = useState('all');
  const { t, formatTime, getCurrentDateLocal, getDateRangeForDay } = useSettings();
  const [payments, setPayments] = useState([]);
  const [selectedDate, setSelectedDate] = useState(() => getCurrentDateLocal());
  const [totals, setTotals] = useState({ total: 0, count: 0 });
  const [expandedPayment, setExpandedPayment] = useState(null);
  const [draft, setDraft] = useState({ status: 'paid', reason: '' });
  const [saving, setSaving] = useState(false);
  const ft = useFinT();
  const pt = usePrintT();
  const [section, setSection] = useState('payments');   // payments | expenses | incomes
  const [period, setPeriod] = useState('day');          // day | month
  const [expenses, setExpenses] = useState([]);
  const [incomes, setIncomes] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [methods, setMethods] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [fixedPaidRows, setFixedPaidRows] = useState([]);
  const [hasOpenShift, setHasOpenShift] = useState(false);
  const [shiftTick, setShiftTick] = useState(0);
  const [printDoc, setPrintDoc] = useState(null);

  useEffect(() => {
    if (openExpensesTick > 0) setSection('expenses');
  }, [openExpensesTick]);

  useEffect(() => {
    if(restaurant) fetchHistory();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, period, restaurant]);

  // Fase 7.2: los cobros nuevos aparecen solos y se recarga al volver la red o reconectar el canal.
  useReconnectRefresh(() => { if (restaurant) fetchHistory(); });
  useEffect(() => {
    if (!restaurant?.id) return undefined;
    const ch = supabase.channel(`cashbox_payments_${restaurant.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments', filter: `restaurant_id=eq.${restaurant.id}` }, () => fetchHistory())
      .subscribe(reconnectHandler(() => fetchHistory()));
    return () => { supabase.removeChannel(ch); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant?.id, selectedDate, period]);

  // Rango del período elegido: un día, o el mes completo del día elegido (en la zona horaria del local)
  const currentRange = () => {
    if (period === 'month') {
      const [y, m] = selectedDate.split('-');
      const d1 = `${y}-${m}-01`;
      const d2 = `${y}-${m}-${String(new Date(Date.UTC(Number(y), Number(m), 0)).getUTCDate()).padStart(2, '0')}`;
      return { start: getDateRangeForDay(d1).start, end: getDateRangeForDay(d2).end, d1, d2 };
    }
    const r = getDateRangeForDay(selectedDate);
    return { ...r, d1: selectedDate, d2: selectedDate };
  };

  const fetchHistory = async () => {
    if (!restaurant) return;
    const { start, end, d1, d2 } = currentRange();
    const sinceFixed = new Date(Date.now() - 430 * 86400000).toISOString().slice(0, 10);

    const [pay, exp, inc, emp, met, sch, fixPaid] = await Promise.all([
      supabase.from('payments').select('*, payment_methods(name)').eq('restaurant_id', restaurant.id)
        .gte('created_at', start).lte('created_at', end).order('created_at', { ascending: false }),
      supabase.from('cash_expenses').select('*').eq('restaurant_id', restaurant.id)
        .gte('expense_date', d1).lte('expense_date', d2).order('expense_date', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('cash_incomes').select('*').eq('restaurant_id', restaurant.id)
        .gte('occurred_at', start).lte('occurred_at', end).order('occurred_at', { ascending: false }),
      supabase.from('employees').select('id,name,monthly_salary,is_active').eq('restaurant_id', restaurant.id).eq('is_active', true).order('name'),
      supabase.from('payment_methods').select('id,name').eq('restaurant_id', restaurant.id).eq('is_active', true).order('name'),
      supabase.from('fixed_expense_schedules').select('*').eq('restaurant_id', restaurant.id).order('due_day').order('created_at'),
      supabase.from('cash_expenses').select('id,schedule_id,period_key,expense_date,amount').eq('restaurant_id', restaurant.id)
        .not('schedule_id', 'is', null).gte('expense_date', sinceFixed),
    ]);

    if (pay.data) {
      setPayments(pay.data);
      setTotals({ total: sumPaid(pay.data), count: pay.data.filter(isPaid).length });
    }
    if (exp.data) setExpenses(exp.data);
    if (inc.data) setIncomes(inc.data);
    if (emp.data) setEmployees(emp.data);
    if (met.data) setMethods(met.data);
    if (!sch.error && sch.data) setSchedules(sch.data);
    if (!fixPaid.error && fixPaid.data) setFixedPaidRows(fixPaid.data);
  };

  const byChannel = CHANNELS.map((c) => {
    const list = payments.filter((p) => channelOf(p) === c && isPaid(p));
    return { key: c, count: list.length, total: sumPaid(list) };
  });
  const visible = channel === 'all' ? payments : payments.filter((p) => channelOf(p) === channel);
  const notCollected = payments.filter((p) => !isPaid(p));
  const notCollectedTotal = notCollected.reduce((a, p) => a + Number(p.final_amount || 0), 0);
  const byMethod = Object.values(visible.filter(isPaid).reduce((acc, p) => {
    const name = p.payment_methods?.name || 'Unknown';
    acc[name] = acc[name] || { name, count: 0, total: 0 };
    acc[name].count += 1; acc[name].total += Number(p.final_amount || 0);
    return acc;
  }, {})).sort((a, b) => b.total - a.total);
  const shownTotal = sumPaid(visible);

  const expensesTotal = expenses.reduce((a, x) => a + Number(x.amount || 0), 0);
  const incomesTotal = incomes.reduce((a, x) => a + Number(x.amount || 0), 0);
  const result = totals.total + incomesTotal - expensesTotal;
  const dueAlerts = evaluateSchedules(schedules, fixedPaidRows, getCurrentDateLocal())
    .filter((x) => x.status === 'overdue' || x.status === 'due_soon');

  // Fecha sugerida para cargar un gasto/ingreso: el día elegido (en modo mes, hoy si cae en ese mes)
  const formDefaultDate = (() => {
    if (period === 'day') return selectedDate;
    const today = getCurrentDateLocal();
    return today.slice(0, 7) === selectedDate.slice(0, 7) ? today : `${selectedDate.slice(0, 7)}-01`;
  })();

  const toggleRow = (pay) => {
    if (expandedPayment === pay.id) { setExpandedPayment(null); return; }
    setExpandedPayment(pay.id);
    setDraft({ status: statusOf(pay), reason: pay.status_reason || '' });
  };

  const saveStatus = async (pay) => {
    if (draft.status === statusOf(pay) && (draft.reason || '') === (pay.status_reason || '')) return;
    if (CANCELS_ORDER.includes(draft.status) && channelOf(pay) === 'delivery' && !window.confirm(st('pay_status_confirm_order'))) return;
    setSaving(true);
    try {
      const { error } = await supabase.rpc('cashier_set_payment_status', {
        p_payment_id: pay.id, p_status: draft.status, p_reason: draft.reason || null,
      });
      if (error) throw error;
      toast({ title: st('pay_status_saved') });
      await fetchHistory();
    } catch (e) {
      toast({ variant: 'destructive', title: st('pay_status_error'), description: e?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-end gap-4 bg-white p-6 rounded-2xl shadow-sm">
            <div>
                <h2 className="text-xl font-bold text-slate-900">{t('cashbox_history')}</h2>
                <p className="text-slate-500">{t('check_daily_income')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-lg border border-slate-200 overflow-hidden text-sm font-semibold">
                  {['day', 'month'].map((p) => (
                    <button key={p} type="button" onClick={() => setPeriod(p)}
                      className={`px-3 py-2 ${period === p ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
                      {ft(`period_${p}`)}
                    </button>
                  ))}
                </div>
                <CalendarIcon className="w-5 h-5 text-slate-400" />
                {period === 'day' ? (
                  <input
                      type="date"
                      value={selectedDate}
                      onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                      className="px-4 py-2 border rounded-lg bg-slate-50 text-slate-900"
                  />
                ) : (
                  <input
                      type="month"
                      value={selectedDate.slice(0, 7)}
                      onChange={(e) => /^\d{4}-\d{2}$/.test(e.target.value) && setSelectedDate(`${e.target.value}-01`)}
                      className="px-4 py-2 border rounded-lg bg-slate-50 text-slate-900"
                  />
                )}
            </div>
        </div>

        <CashShiftPanel restaurant={restaurant} refreshTick={shiftTick} onShiftStateChange={setHasOpenShift} />

        <div className="grid grid-cols-2 gap-2">
          <div className="bg-white border border-slate-200 p-3 rounded-xl">
            <p className="text-xs text-slate-500">{t('total_collected')}</p>
            <p className="text-lg font-bold text-slate-900 truncate">${totals.total.toFixed(2)}</p>
          </div>
          <div className="bg-white border border-slate-200 p-3 rounded-xl">
            <p className="text-xs text-slate-500">{t('transactions')}</p>
            <p className="text-lg font-bold text-slate-900 truncate">{totals.count}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 text-slate-900 p-3 rounded-xl">
            <p className="text-xs text-slate-500">{ft('sum_manual')}</p>
            <p className="text-lg font-bold truncate">${incomesTotal.toFixed(2)}</p>
          </div>
          <div className="bg-white border border-slate-200 text-slate-900 p-3 rounded-xl">
            <p className="text-xs text-slate-500">{ft('sum_expenses')}</p>
            <p className="text-lg font-bold truncate">-${expensesTotal.toFixed(2)}</p>
          </div>
          <div className="bg-white border border-slate-200 text-slate-900 p-3 rounded-xl">
            <p className="text-xs text-slate-500">{ft('sum_result')}</p>
            <p className={`text-lg font-bold truncate ${result < 0 ? 'text-red-600' : ''}`}>{result < 0 ? '-' : ''}${Math.abs(result).toFixed(2)}</p>
            <p className="text-[11px] text-slate-400">{ft('sum_result_hint')}</p>
          </div>
        </div>

        {dueAlerts.length > 0 && section !== 'expenses' && (
          <button
            type="button"
            onClick={() => setSection('expenses')}
            className="w-full text-left bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-sm transition-colors"
          >
            <span className="flex items-center gap-2 font-semibold">
              <CalendarClock className="w-4 h-4 text-amber-700 shrink-0" />
              {ft('fx_alert_banner')} ({dueAlerts.length})
            </span>
            <span className="text-xs font-bold underline shrink-0">{ft('fx_go_expenses')}</span>
          </button>
        )}

        <div className="flex gap-2 overflow-x-auto">
          {[['payments', 'sec_payments'], ['expenses', 'sec_expenses'], ['incomes', 'sec_incomes']].map(([k, label]) => (
            <button key={k} type="button" onClick={() => setSection(k)}
              className={`px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap border flex items-center gap-1.5 ${section === k ? 'bg-orange-600 text-white border-orange-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
              <span>{ft(label)}</span>
              {k === 'expenses' && dueAlerts.length > 0 && (
                <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${section === k ? 'bg-white text-orange-600' : 'bg-red-500 text-white'}`}>
                  {dueAlerts.length}
                </span>
              )}
            </button>
          ))}
        </div>

        {section === 'expenses' && (
          <CashExpenses hasInventory={hasInventory} hasOpenShift={hasOpenShift} restaurant={restaurant} expenses={expenses} employees={employees} methods={methods} schedules={schedules} fixedPaidRows={fixedPaidRows} defaultDate={formDefaultDate} onChanged={() => { fetchHistory(); setShiftTick((n) => n + 1); }} />
        )}
        {section === 'incomes' && (
          <CashIncomes restaurant={restaurant} incomes={incomes} methods={methods} defaultDate={formDefaultDate} onChanged={fetchHistory} />
        )}

        {section === 'payments' && (<>
        {notCollected.length > 0 && (
          <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded-xl px-4 py-3 flex justify-between items-center text-sm">
            <span className="font-semibold">{st('not_collected')} ({notCollected.length})</span>
            <span className="font-bold">${notCollectedTotal.toFixed(2)} · {st('no_collected_total')}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {byChannel.map((c) => (
            <button key={c.key} onClick={() => setChannel(channel === c.key ? 'all' : c.key)}
              className={`text-left rounded-xl p-3 border text-slate-900 ${CH_COLOR[c.key]} ${channel === c.key ? 'border-slate-800 ring-1 ring-slate-800' : 'border-slate-200'}`}>
              <p className="text-xs text-slate-500">{st(`ch_${c.key}`)}</p>
              <p className="text-lg font-bold truncate">${c.total.toFixed(2)}</p>
              <p className="text-xs text-slate-400">{c.count} {t('transactions')}</p>
            </button>
          ))}
        </div>

        {byMethod.length > 0 && (
          <div className="bg-white rounded-2xl shadow-sm p-4">
            <div className="flex justify-between items-baseline mb-2">
              <h3 className="font-bold text-slate-700 text-sm">{st('by_method')}{channel !== 'all' ? ` · ${st(`ch_${channel}`)}` : ''}</h3>
              <span className="text-sm font-bold text-slate-900">${shownTotal.toFixed(2)}</span>
            </div>
            <div className="space-y-1">
              {byMethod.map((m) => (
                <div key={m.name} className="flex justify-between text-sm">
                  <span className="text-slate-600">{m.name} <span className="text-slate-400">({m.count})</span></span>
                  <span className="font-medium text-slate-900">${m.total.toFixed(2)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-100 font-bold text-slate-700 grid grid-cols-12 gap-2 text-sm">
                <div className="col-span-2">{t('time')}</div>
                <div className="col-span-2">{t('table_number')}</div>
                <div className="col-span-3">{t('group')}</div>
                <div className="col-span-3">{t('method')}</div>
                <div className="col-span-2 text-right">{t('amount')}</div>
            </div>
            <div className="divide-y divide-slate-100">
                {visible.length === 0 ? (
                    <div className="p-8 text-center text-slate-400">{t('no_movements')}</div>
                ) : (
                    visible.map(pay => (
                        <div key={pay.id}>
                          <div 
                            className="p-4 grid grid-cols-12 gap-2 text-sm hover:bg-slate-50 items-center cursor-pointer transition-colors"
                            onClick={() => toggleRow(pay)}
                          >
                            <div className="col-span-2 text-slate-500 flex items-center gap-1">
                                {expandedPayment === pay.id
                                  ? <ChevronDown className="w-4 h-4 text-blue-500" />
                                  : <ChevronRight className="w-4 h-4 text-slate-400" />}
                                {formatTime(pay.created_at)}
                            </div>
                            <div className="col-span-2 font-bold text-slate-900">{channelOf(pay) === 'salon' ? `${t('table_number')} ${pay.table_number}` : st(`ch_${channelOf(pay)}`)}</div>
                            <div className="col-span-3 text-slate-600 truncate">{pay.group_name}</div>
                            <div className="col-span-3">
                                <span className="bg-slate-100 px-2 py-1 rounded text-xs font-medium text-slate-600">
                                    {pay.payment_methods?.name || 'Unknown'}
                                </span>
                                {!isPaid(pay) && (
                                  <span className={`ml-1 px-2 py-1 rounded text-xs font-bold ${STATUS_BADGE[statusOf(pay)]}`}>
                                    {st(`pay_status_${statusOf(pay)}`)}
                                  </span>
                                )}
                            </div>
                            <div className={`col-span-2 text-right font-bold ${isPaid(pay) ? 'text-green-600' : 'text-slate-400 line-through'}`}>
                                ${Number(pay.final_amount || 0).toFixed(2)}
                            </div>
                          </div>
                          
                          {/* Expandable Items Detail */}
                          {expandedPayment === pay.id && (
                            <div className="bg-slate-50 px-4 py-3 border-t border-slate-200">
                              <div className="flex justify-end mb-2">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setPrintDoc({
                                    kind: 'receipt',
                                    restaurantName: restaurant?.name,
                                    restaurantPhone: restaurant?.phone,
                                    restaurantAddress: restaurant?.address,
                                    date: pay.created_at,
                                    channelLabel: channelOf(pay) === 'salon'
                                      ? `${pt('table_lbl')} ${pay.table_number}`
                                      : st(`ch_${channelOf(pay)}`),
                                    customerName: pay.group_name,
                                    items: Array.isArray(pay.items) ? pay.items : [],
                                    subtotal: Number(pay.amount ?? pay.final_amount ?? 0),
                                    finalAmount: Number(pay.final_amount ?? pay.amount ?? 0),
                                    methodName: pay.payment_methods?.name,
                                    statusLabel: !isPaid(pay) ? st(`pay_status_${statusOf(pay)}`) : undefined,
                                    notes: pay.status_reason || undefined,
                                  })}
                                  className="text-slate-700 bg-white"
                                >
                                  <Printer className="w-3.5 h-3.5 mr-1.5" />{pt('print_receipt')}
                                </Button>
                              </div>
                              {pay.items && pay.items.length > 0 && (<>
                              <h4 className="font-bold text-slate-700 mb-2 text-sm">{t('sold_items')}</h4>
                              <div className="space-y-1">
                                {pay.items.map((item, idx) => {
                                  const qty = item.qty || item.quantity || 0;
                                  const price = item.price || 0;
                                  const subtotal = qty * price;
                                  const unitLabel = item.unit_label || t('unit');
                                  
                                  return (
                                    <div key={idx} className="flex justify-between text-sm py-1">
                                      <span className="text-slate-600">
                                        {qty} {unitLabel} × {item.name || t('no_name')}
                                      </span>
                                      <span className="font-medium text-slate-700">${price.toFixed(2)} c/u</span>
                                      <span className="font-bold text-slate-900">${subtotal.toFixed(2)}</span>
                                    </div>
                                  );
                                })}
                              </div>
                              <div className="mt-2 pt-2 border-t border-slate-300 flex justify-between text-sm font-bold">
                                <span className="text-slate-700">{t('subtotal')}</span>
                                <span className="text-slate-900">${Number(pay.amount || 0).toFixed(2)}</span>
                              </div>
                              </>)}

                              {/* Estado del cobro: el cajero decide si este pago cuenta o no */}
                              <div className={`${pay.items && pay.items.length > 0 ? 'mt-4 pt-4 border-t border-slate-200' : ''}`}>
                                <h4 className="font-bold text-slate-700 mb-2 text-sm">{st('pay_status_title')}</h4>
                                <div className="flex flex-wrap gap-2 mb-3">
                                  {STATUSES.map((s) => (
                                    <button
                                      key={s}
                                      type="button"
                                      onClick={() => setDraft((d) => ({ ...d, status: s }))}
                                      className={`px-3 py-1.5 rounded-lg text-sm font-semibold border transition-colors ${
                                        draft.status === s
                                          ? (s === 'paid' ? 'bg-green-600 text-white border-green-600' : 'bg-red-600 text-white border-red-600')
                                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                                      }`}
                                    >
                                      {st(`pay_status_${s}`)}
                                    </button>
                                  ))}
                                </div>
                                {draft.status !== 'paid' && (
                                  <input
                                    type="text"
                                    value={draft.reason}
                                    maxLength={200}
                                    onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))}
                                    placeholder={st('pay_status_reason')}
                                    className="w-full px-3 py-2 border rounded-lg bg-white text-slate-900 text-sm mb-3"
                                  />
                                )}
                                <div className="flex flex-wrap items-center gap-3">
                                  <Button
                                    size="sm"
                                    disabled={saving || (draft.status === statusOf(pay) && (draft.reason || '') === (pay.status_reason || ''))}
                                    onClick={() => saveStatus(pay)}
                                    className="bg-blue-600 hover:bg-blue-700 text-white"
                                  >
                                    {st('pay_status_save')}
                                  </Button>
                                  <span className="text-xs text-slate-500">{st('pay_status_hint')}</span>
                                </div>
                                {!isPaid(pay) && (pay.status_reason || pay.status_changed_by_name) && (
                                  <p className="mt-2 text-xs text-slate-500">
                                    {pay.status_reason ? `${pay.status_reason}` : ''}{pay.status_reason && pay.status_changed_by_name ? ' · ' : ''}
                                    {pay.status_changed_by_name ? `${st('changed_by')}: ${pay.status_changed_by_name}` : ''}
                                  </p>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                    ))
                )}
            </div>
        </div>
        </>)}
        <PrintTicketDialog doc={printDoc} open={Boolean(printDoc)} onClose={() => setPrintDoc(null)} />
    </div>
  );
};

export default AdminCashbox;