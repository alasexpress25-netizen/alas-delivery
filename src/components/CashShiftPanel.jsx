import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { ArrowDownCircle, ArrowUpCircle, Lock, Unlock, Settings, Repeat, Users, X, Check, Minus, Plus, ThumbsUp, History, Power, ArrowLeft, Bike, ChevronDown, ChevronRight, Printer, Wallet, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useShiftT } from '@/lib/cashShiftI18n';
import { useFinT } from '@/lib/financeI18n';
import { usePrintT } from '@/lib/printI18n';
import { pinInputProps } from '@/lib/pinInput';
import { useReconnectRefresh } from '@/hooks/useReconnectRefresh';
import PrintTicketDialog from '@/components/PrintTicketDialog';
import DriversManagerDialog from '@/components/DriversManagerDialog';
import DriverCommissionModal from '@/components/DriverCommissionModal';

const money = (n) => {
  const v = Number(n || 0);
  return `${v < 0 ? '-' : ''}$${Math.abs(v).toFixed(2)}`;
};
const toNum = (v) => {
  let s = String(v ?? '').trim().replace(/[^0-9.,-]/g, '');
  if (!s) return NaN;
  const hasDot = s.includes('.');
  const hasComma = s.includes(',');
  if (hasDot && hasComma) {
    // El último separador es el decimal; el otro es separador de miles
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = s.split(',');
    s = parts.length > 2 ? parts.join('') : s.replace(',', '.');
  } else if (hasDot) {
    const parts = s.split('.');
    if (parts.length > 2) s = parts.join('');
  }
  return Number(s);
};
const cleanName = (n) => (n && !String(n).includes('@') ? n : '');
const pinField = 'w-full p-3 border border-slate-300 rounded-lg text-center text-xl tracking-widest text-slate-900 bg-white focus:ring-2 focus:ring-slate-500 outline-none';
const selectCls = 'w-full p-3 border border-slate-300 rounded-lg text-slate-900 bg-white';

const buildShiftPrintDoc = (detail, restaurantName) => {
  const { shift = {}, totals = {}, handover } = detail || {};
  const isHandover = Boolean(handover || shift.handover_incoming);
  const opened = cleanName(shift.opened_by_name);
  const closed = cleanName(shift.closed_by_name);
  const actorLabel = isHandover
    ? `${opened || '—'} → ${closed || shift.handover_incoming || '—'}`
    : (opened && closed && opened !== closed ? `${opened} → ${closed}` : (closed || opened || '—'));
  return {
    kind: 'shift',
    restaurantName,
    isHandover,
    actorLabel,
    openedAt: shift.opened_at,
    closedAt: shift.closed_at,
    totals,
    expectedCash: shift.expected_cash,
    countedCash: shift.counted_cash,
    difference: shift.difference,
    agreed: handover ? handover.agreed : shift.handover_agreed,
    notes: handover?.comment || shift.close_notes,
  };
};

const DiffIcon = ({ difference, st }) => {
  const d = Number(difference || 0);
  const badgeCls = d < 0
    ? 'bg-red-100 text-red-600 border-red-200'
    : d > 0
      ? 'bg-blue-100 text-blue-600 border-blue-200'
      : 'bg-emerald-100 text-emerald-600 border-emerald-200';
  return (
    <span
      className={`w-7 h-7 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${badgeCls}`}
      title={d < 0 ? st('ho_diff_neg') : d > 0 ? st('ho_diff_pos') : st('ho_diff_zero')}
    >
      {d < 0 ? <Minus className="w-4 h-4 stroke-[2.75]" /> : d > 0 ? <Plus className="w-4 h-4 stroke-[2.75]" /> : <ThumbsUp className="w-4 h-4" />}
    </span>
  );
};

const notifyCashDiffPush = (notificationId) => {
  if (!notificationId) return;
  supabase.functions.invoke('onesignal-push', {
    body: { action: 'event', kind: 'cash_difference', id: notificationId },
  }).catch(() => {});
};

const makeDefaultFilter = (today) => ({
  mode: 'day',
  date: today,
  month: today.slice(0, 7),
  from: today,
  to: today,
});

const computeHistoryRange = (filter, getDateRangeForDay, getCurrentDateLocal) => {
  const today = getCurrentDateLocal();
  if (!filter || filter.mode === 'day') return getDateRangeForDay(today);
  if (filter.mode === 'date') return getDateRangeForDay(filter.date || today);
  if (filter.mode === 'month') {
    const ym = /^\d{4}-\d{2}$/.test(filter.month || '') ? filter.month : today.slice(0, 7);
    const [y, m] = ym.split('-').map(Number);
    const lastDay = String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0');
    return {
      start: getDateRangeForDay(`${ym}-01`).start,
      end: getDateRangeForDay(`${ym}-${lastDay}`).end,
    };
  }
  const d1 = filter.from || today;
  const d2 = filter.to || d1;
  const [startDay, endDay] = d1 <= d2 ? [d1, d2] : [d2, d1];
  return {
    start: getDateRangeForDay(startDay).start,
    end: getDateRangeForDay(endDay).end,
  };
};

const fetchFilteredShiftHistory = async (rid, range) => {
  const res = await supabase.rpc('cash_shift_history', {
    p_restaurant_id: rid,
    p_limit: 300,
    p_from: range.start,
    p_to: range.end,
  });
  if (!res.error && res.data?.ok && Array.isArray(res.data.shifts)) {
    return res.data.shifts;
  }
  // Respaldo si todavía no se ejecutó la migración SQL con p_from / p_to
  const fallback = await supabase.rpc('cash_shift_history', { p_restaurant_id: rid, p_limit: 100 });
  const rows = fallback.data?.ok && Array.isArray(fallback.data.shifts) ? fallback.data.shifts : [];
  const t0 = Date.parse(range.start);
  const t1 = Date.parse(range.end);
  return rows.filter((s) => {
    const t = Date.parse(s.closed_at);
    return Number.isFinite(t) && t >= t0 && t <= t1;
  });
};

// Fase 3.3 / 3.5 / 3.6: panel de caja del turno.
// Total esperado en efectivo, listas por sección (incluyendo gastos pagados desde caja),
// cambio de turno con PIN, cierre definitivo del día e historial completo de turnos.
const CashShiftPanel = ({ restaurant, refreshTick = 0, onShiftStateChange }) => {
  const st = useShiftT();
  const ft = useFinT();
  const pt = usePrintT();
  const { toast } = useToast();
  const { formatDateTime, getCurrentDateLocal, getDateRangeForDay } = useSettings();
  const { user } = useAuth();
  const isOwner = !user?.app_metadata?.staff;
  const rid = restaurant?.id;

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null); // { shift, payments, movements, cash_expenses, driver_settlements, totals }
  const [cashiers, setCashiers] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [unsettled, setUnsettled] = useState([]);
  const [pendingComm, setPendingComm] = useState({
    total_amount: 0, total_orders: 0, has_overdue: false, has_carried_over: false,
    current_shift_deferred: false, drivers: [], orders: [],
  });
  const [commPrompt, setCommPrompt] = useState(null); // { mode: 'open_shift' | 'handover' | 'close_shift' | 'manual' }
  const promptedShiftRef = useRef(null);
  const skipNextOpenPromptRef = useRef(false);
  const [pinSet, setPinSet] = useState([]);
  const [recentClosings, setRecentClosings] = useState([]);
  const [loadingRecent, setLoadingRecent] = useState(false);
  const [recentFilter, setRecentFilter] = useState(() => makeDefaultFilter(getCurrentDateLocal()));
  const recentFilterRef = useRef(recentFilter);
  recentFilterRef.current = recentFilter;
  const [historyShiftId, setHistoryShiftId] = useState(null);
  const [historyInitFilter, setHistoryInitFilter] = useState(null);
  const [openingAmount, setOpeningAmount] = useState('');
  const [openCashier, setOpenCashier] = useState('');
  const [openPin, setOpenPin] = useState('');
  const [form, setForm] = useState(null); // { kind, amount, reason }
  const [saving, setSaving] = useState(false);
  const [menu, setMenu] = useState(false);
  const [dlg, setDlg] = useState(null); // 'handover' | 'close' | 'history' | 'cashiers' | 'driver_settlement' | 'drivers'
  const [printDoc, setPrintDoc] = useState(null);

  const loadRecent = useCallback(async (overrideFilter) => {
    if (!rid) return;
    setLoadingRecent(true);
    const range = computeHistoryRange(overrideFilter || recentFilterRef.current, getDateRangeForDay, getCurrentDateLocal);
    const rows = await fetchFilteredShiftHistory(rid, range);
    setRecentClosings(rows);
    setLoadingRecent(false);
  }, [rid, getDateRangeForDay, getCurrentDateLocal]);

  const load = useCallback(async () => {
    if (!rid) return;
    const range = computeHistoryRange(recentFilterRef.current, getDateRangeForDay, getCurrentDateLocal);
    const [sum, cs, ps, histRows, drvs, un, commRes] = await Promise.all([
      supabase.rpc('cash_shift_summary', { p_restaurant_id: rid }),
      supabase.from('cashiers').select('id,name,is_active').eq('restaurant_id', rid).order('created_at'),
      supabase.rpc('cashier_pin_status', { p_restaurant_id: rid }),
      fetchFilteredShiftHistory(rid, range),
      supabase.from('delivery_drivers').select('*').eq('restaurant_id', rid).order('created_at'),
      supabase.rpc('cash_unsettled_deliveries', { p_restaurant_id: rid }),
      supabase.rpc('driver_pending_commissions', { p_restaurant_id: rid }),
    ]);
    if (sum.data?.ok) {
      const hasShift = Boolean(sum.data.shift);
      setData(hasShift ? sum.data : { shift: null });
      onShiftStateChange?.(hasShift);
    }
    setCashiers(cs.data || []);
    setPinSet(Array.isArray(ps.data) ? ps.data : []);
    setRecentClosings(histRows);
    setDrivers(drvs.data || []);
    setUnsettled(un.data?.ok && Array.isArray(un.data.orders) ? un.data.orders : []);
    if (commRes?.data?.ok) {
      setPendingComm(commRes.data);
    }
    setLoading(false);
  }, [rid, onShiftStateChange, getDateRangeForDay, getCurrentDateLocal]);

  useEffect(() => {
    const shiftId = data?.shift?.id;
    if (!shiftId || dlg || commPrompt) return;
    if (skipNextOpenPromptRef.current) {
      promptedShiftRef.current = shiftId;
      skipNextOpenPromptRef.current = false;
      return;
    }
    if (
      Number(pendingComm?.total_amount || 0) > 0 &&
      !pendingComm?.current_shift_deferred &&
      (pendingComm?.has_carried_over || pendingComm?.has_overdue) &&
      promptedShiftRef.current !== shiftId
    ) {
      promptedShiftRef.current = shiftId;
      setCommPrompt({ mode: 'open_shift' });
    }
  }, [data?.shift?.id, pendingComm, dlg, commPrompt]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (refreshTick > 0) load(); }, [refreshTick, load]);
  useReconnectRefresh(load);
  // Respaldo: el total se actualiza solo cuando entra un cobro u otro cajero mueve la caja
  useEffect(() => {
    if (!rid) return undefined;
    const i = setInterval(load, 15000);
    return () => clearInterval(i);
  }, [rid, load]);

  const handleRecentFilterChange = (nextFilter) => {
    setRecentFilter(nextFilter);
    loadRecent(nextFilter);
  };

  const activeCashiers = useMemo(() => cashiers.filter((c) => c.is_active), [cashiers]);
  const fail = (code) => toast({ variant: 'destructive', title: st('err_generic'), description: st(`err_${code}`) });

  const openShift = async () => {
    const amount = toNum(openingAmount === '' ? 0 : openingAmount);
    if (!Number.isFinite(amount) || amount < 0) return fail('invalid_amount');
    let res;
    setSaving(true);
    if (activeCashiers.length > 0) {
      if (!openCashier) { setSaving(false); return fail('pick_cashier'); }
      res = await supabase.rpc('cash_open_shift_pin', {
        p_restaurant_id: rid, p_cashier_id: openCashier, p_pin: openPin, p_opening_amount: amount,
      });
    } else {
      res = await supabase.rpc('cash_open_shift', { p_restaurant_id: rid, p_opening_amount: amount });
    }
    setSaving(false);
    if (res.error) return toast({ variant: 'destructive', title: st('err_generic'), description: res.error.message });
    if (!res.data?.ok) { if (res.data?.code === 'already_open') load(); return fail(res.data?.code || 'generic'); }
    toast({ title: st('shift_opened') });
    setOpeningAmount(''); setOpenPin(''); setOpenCashier('');
    load();
  };

  const saveMovement = async () => {
    const amount = toNum(form.amount);
    if (!(amount > 0)) return toast({ variant: 'destructive', title: st('err_generic'), description: st('err_need_amount') });
    if (!form.reason.trim()) return fail('invalid_reason');
    setSaving(true);
    const { data: d, error } = await supabase.rpc('cash_add_movement', {
      p_restaurant_id: rid, p_kind: form.kind, p_amount: amount, p_reason: form.reason.trim(),
    });
    setSaving(false);
    if (error) return toast({ variant: 'destructive', title: st('err_generic'), description: error.message });
    if (!d?.ok) { if (d?.code === 'no_open_shift') load(); return fail(d?.code || 'generic'); }
    toast({ title: st('mov_saved') });
    setForm(null);
    load();
  };

  const openHistory = (shiftId = null, initialFilter = null) => {
    setHistoryShiftId(shiftId);
    setHistoryInitFilter(initialFilter);
    setDlg('history');
  };

  const printShiftById = useCallback(async (shiftId) => {
    if (!shiftId) return;
    const { data: det } = await supabase.rpc('cash_shift_detail', { p_shift_id: shiftId });
    if (det?.ok) setPrintDoc(buildShiftPrintDoc(det, restaurant?.name));
  }, [restaurant?.name]);

  const handleShiftClosed = useCallback((closedShiftId) => {
    load();
    if (closedShiftId) printShiftById(closedShiftId);
  }, [load, printShiftById]);

  const requestHandover = () => {
    setMenu(false);
    if (Number(pendingComm?.total_amount || 0) > 0) {
      setCommPrompt({ mode: 'handover' });
    } else {
      setDlg('handover');
    }
  };

  const requestClose = () => {
    setMenu(false);
    if (Number(pendingComm?.total_amount || 0) > 0) {
      setCommPrompt({ mode: 'close_shift' });
    } else {
      setDlg('close');
    }
  };

  const handleHandoverDone = useCallback((closedShiftId) => {
    skipNextOpenPromptRef.current = true;
    handleShiftClosed(closedShiftId);
  }, [handleShiftClosed]);

  if (loading) return null;

  const dlgs = (
    <>
      <HandoverDialog open={dlg === 'handover'} onClose={() => setDlg(null)} rid={rid} st={st} toast={toast}
        shift={data?.shift} totals={data?.totals} cashiers={activeCashiers} pinSet={pinSet} onDone={handleHandoverDone} />
      <CloseShiftDialog open={dlg === 'close'} onClose={() => setDlg(null)} rid={rid} st={st} toast={toast}
        shift={data?.shift} totals={data?.totals} onDone={handleShiftClosed} />
      <ShiftHistoryDialog open={dlg === 'history'} onClose={() => { setDlg(null); setHistoryShiftId(null); setHistoryInitFilter(null); }}
        rid={rid} st={st} ft={ft} pt={pt} formatDateTime={formatDateTime} getCurrentDateLocal={getCurrentDateLocal}
        getDateRangeForDay={getDateRangeForDay} initialShiftId={historyShiftId} initialFilter={historyInitFilter}
        onPrintDetail={(det) => setPrintDoc(buildShiftPrintDoc(det, restaurant?.name))} />
      <CashiersDialog open={dlg === 'cashiers'} onClose={() => setDlg(null)} rid={rid} st={st} toast={toast}
        cashiers={cashiers} pinSet={pinSet} isOwner={isOwner} onChanged={load} />
      <DriverSettlementDialog open={dlg === 'driver_settlement'} onClose={() => setDlg(null)} rid={rid} st={st} toast={toast}
        drivers={drivers.filter((d) => d.is_active)} unsettled={unsettled} pendingComm={pendingComm}
        formatDateTime={formatDateTime} onOpenDrivers={() => setDlg('drivers')} onDone={load} />
      <DriversManagerDialog open={dlg === 'drivers'} onClose={() => setDlg(null)} rid={rid}
        drivers={drivers} onChanged={load} />
      <DriverCommissionModal
        open={Boolean(commPrompt)}
        mode={commPrompt?.mode || 'manual'}
        onClose={() => setCommPrompt(null)}
        rid={rid}
        st={st}
        toast={toast}
        pendingComm={pendingComm}
        cashiers={activeCashiers}
        pinSet={pinSet}
        onPaid={async () => {
          const m = commPrompt?.mode;
          setCommPrompt(null);
          await load();
          if (m === 'handover') setDlg('handover');
          if (m === 'close_shift') setDlg('close');
        }}
        onDeferred={async () => {
          const m = commPrompt?.mode;
          setCommPrompt(null);
          await load();
          if (m === 'handover') setDlg('handover');
          if (m === 'close_shift') setDlg('close');
        }}
      />
      <PrintTicketDialog doc={printDoc} open={Boolean(printDoc)} onClose={() => setPrintDoc(null)} />
    </>
  );

  // ---------- Sin turno abierto ----------
  if (!data?.shift) {
    return (
      <div className="space-y-4">
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-5 space-y-4">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-amber-700 mt-0.5 shrink-0" />
            <div className="flex-1">
              <h3 className="font-bold text-amber-900">{st('shift_none_title')}</h3>
              <p className="text-sm text-amber-800">{st('shift_none_hint')}</p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Button size="sm" variant="ghost" onClick={() => openHistory()} title={st('history_btn')} className="text-amber-900 hover:bg-amber-100">
                <History className="w-4 h-4 mr-1" /><span className="hidden sm:inline">{st('history_btn')}</span>
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDlg('drivers')} title={st('drv_manage_btn')} className="text-amber-900 hover:bg-amber-100">
                <Bike className="w-4 h-4" />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDlg('cashiers')} title={st('cashiers_btn')} className="text-amber-900 hover:bg-amber-100">
                <Users className="w-4 h-4" />
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {activeCashiers.length > 0 && (
              <div>
                <label className="text-xs font-semibold text-amber-900">{st('open_cashier')}</label>
                <select value={openCashier} onChange={(e) => setOpenCashier(e.target.value)} className={selectCls}>
                  <option value="">{st('open_pick')}</option>
                  {activeCashiers.map((c) => <option key={c.id} value={c.id}>{c.name}{pinSet.includes(c.id) ? '' : ` (${st('csh_no_pin')})`}</option>)}
                </select>
              </div>
            )}
            {activeCashiers.length > 0 && (
              <div>
                <label className="text-xs font-semibold text-amber-900">{st('open_pin')}</label>
                <input {...pinInputProps('cashier-open-pin')} maxLength={8} placeholder="••••" value={openPin}
                  onChange={(e) => setOpenPin(e.target.value.replace(/\D/g, ''))} className={pinField} />
              </div>
            )}
            <div>
              <label className="text-xs font-semibold text-amber-900">{st('shift_opening')}</label>
              <Input type="text" inputMode="decimal" value={openingAmount} placeholder="0.00"
                onChange={(e) => setOpeningAmount(e.target.value)} className="bg-white text-slate-900 h-12 text-lg" />
            </div>
          </div>
          <Button onClick={openShift} disabled={saving} className="bg-amber-600 hover:bg-amber-700 text-white">
            <Unlock className="w-4 h-4 mr-2" />{st('shift_open_btn')}
          </Button>
        </div>
        <RecentClosingsCard
          rows={recentClosings}
          loading={loadingRecent}
          filter={recentFilter}
          onFilterChange={handleRecentFilterChange}
          st={st}
          pt={pt}
          formatDateTime={formatDateTime}
          onSelect={(id) => openHistory(id, recentFilter)}
          onPrint={printShiftById}
          onViewAll={() => openHistory(null, recentFilter)}
        />
        {dlgs}
      </div>
    );
  }

  // ---------- Turno abierto ----------
  const { shift, payments = [], movements = [], cash_expenses: cashExpenses = [], driver_settlements: driverSettlements = [], totals = {} } = data;
  const expected = Number(totals.expected || 0);
  const positive = expected > 0;
  const bySection = (ch) => payments.filter((p) => p.channel === ch);
  const deposits = movements.filter((m) => m.kind === 'deposit');
  const withdrawals = movements.filter((m) => m.kind === 'withdrawal');
  const cashSub = (rows) => rows.filter((p) => p.is_cash).reduce((a, p) => a + Number(p.amount || 0), 0);
  const sumMov = (rows) => rows.reduce((a, m) => a + Number(m.amount || 0), 0);
  const sumHanded = (rows) => rows.reduce((a, d) => a + Number(d.handed_amount || 0), 0);
  const by = cleanName(shift.opened_by_name);
  const drvNet = Number(totals.driver_settlement_net || 0);

  return (
    <div className="space-y-4">
      {/* Total grande */}
      <div className={`rounded-2xl p-5 text-white ${positive ? 'bg-emerald-600' : 'bg-red-600'}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold opacity-90">{st('total_title')}</p>
            <p className="text-4xl sm:text-5xl font-extrabold tabular-nums break-all">{money(expected)}</p>
            <p className="text-sm font-medium mt-1">
              {expected === 0 ? st('total_zero') : expected < 0 ? st('total_neg') : st('total_ok')}
            </p>
            <p className="text-xs opacity-80 mt-1">{st('total_formula')}</p>
          </div>
          <div className="relative shrink-0">
            <Button size="icon" variant="ghost" className="text-white hover:bg-white/20 hover:text-white" onClick={() => setMenu((m) => !m)} title={st('menu')}>
              <Settings className="w-5 h-5" />
            </Button>
            {menu && (
              <div className="absolute right-0 mt-1 w-56 bg-white rounded-xl shadow-xl border border-slate-200 z-20 overflow-hidden text-slate-800">
                <button type="button" className="w-full flex items-center gap-2 px-4 py-3 text-sm hover:bg-slate-50 text-left"
                  onClick={requestHandover}><Repeat className="w-4 h-4" />{st('handover_btn')}</button>
                <button type="button" className="w-full flex items-center gap-2 px-4 py-3 text-sm hover:bg-slate-50 text-left border-t border-slate-100 text-red-700 font-medium"
                  onClick={requestClose}><Power className="w-4 h-4" />{st('close_btn')}</button>
                <button type="button" className="w-full flex items-center gap-2 px-4 py-3 text-sm hover:bg-slate-50 text-left border-t border-slate-100"
                  onClick={() => { setMenu(false); openHistory(); }}><History className="w-4 h-4" />{st('history_btn')}</button>
                <button type="button" className="w-full flex items-center gap-2 px-4 py-3 text-sm hover:bg-slate-50 text-left border-t border-slate-100"
                  onClick={() => { setMenu(false); setDlg('drivers'); }}><Bike className="w-4 h-4" />{st('drv_manage_btn')}</button>
                <button type="button" className="w-full flex items-center gap-2 px-4 py-3 text-sm hover:bg-slate-50 text-left border-t border-slate-100"
                  onClick={() => { setMenu(false); setDlg('cashiers'); }}><Users className="w-4 h-4" />{st('cashiers_btn')}</button>
              </div>
            )}
          </div>
        </div>
        <p className="text-xs opacity-80 mt-3">
          {st('shift_open_since')} {formatDateTime(shift.opened_at)}{by ? ` ${st('shift_by')} ${by}` : ''}
        </p>
      </div>

      {/* Botones grandes */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Button className="h-14 text-base bg-slate-800 hover:bg-slate-900 text-white" onClick={() => setForm({ kind: 'withdrawal', amount: '', reason: '' })}>
          <ArrowUpCircle className="w-5 h-5 mr-2 shrink-0" /><span className="truncate">{st('mov_new_withdrawal')}</span>
        </Button>
        <Button className="h-14 text-base bg-slate-800 hover:bg-slate-900 text-white" onClick={() => setForm({ kind: 'deposit', amount: '', reason: '' })}>
          <ArrowDownCircle className="w-5 h-5 mr-2 shrink-0" /><span className="truncate">{st('mov_new_deposit')}</span>
        </Button>
        <Button className="col-span-2 sm:col-span-1 h-14 text-base bg-indigo-700 hover:bg-indigo-800 text-white relative" onClick={() => setDlg('driver_settlement')}>
          <Bike className="w-5 h-5 mr-2 shrink-0" />
          <span className="truncate">{st('drv_settle_btn')}</span>
          {unsettled.length > 0 && (
            <span className="ml-2 px-2 py-0.5 text-xs font-extrabold rounded-full bg-amber-300 text-slate-900 shrink-0">
              {unsettled.length}
            </span>
          )}
        </Button>
      </div>

      {unsettled.length > 0 && (
        <button
          type="button"
          onClick={() => setDlg('driver_settlement')}
          className="w-full text-left bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-xl px-4 py-2.5 flex items-center justify-between gap-2 text-sm text-amber-900 transition-colors"
        >
          <span className="flex items-center gap-2 font-semibold">
            <Bike className="w-4 h-4 text-amber-700 shrink-0" />
            {unsettled.length} {st('drv_pending_hint')}
          </span>
          <span className="font-bold tabular-nums">
            {money(unsettled.reduce((a, o) => a + Number(o.total_amount || 0), 0))}
          </span>
        </button>
      )}

      {Number(pendingComm?.total_amount || 0) > 0 && (
        <button
          type="button"
          onClick={() => setCommPrompt({ mode: 'manual' })}
          className={`w-full text-left border rounded-xl px-4 py-2.5 flex items-center justify-between gap-2 text-sm transition-colors ${
            pendingComm.has_overdue
              ? 'bg-red-50 hover:bg-red-100 border-red-300 text-red-900'
              : 'bg-indigo-50 hover:bg-indigo-100 border-indigo-200 text-indigo-950'
          }`}
        >
          <span className="flex items-center gap-2 font-semibold">
            {pendingComm.has_overdue
              ? <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              : <Wallet className="w-4 h-4 text-indigo-600 shrink-0" />}
            {st(pendingComm.has_overdue ? 'drv_comm_overdue_banner' : 'drv_comm_banner')} ({pendingComm.total_orders} {st('drv_orders_word')})
          </span>
          <span className="font-extrabold tabular-nums">{money(pendingComm.total_amount)}</span>
        </button>
      )}

      {form && (
        <div className="border border-slate-300 rounded-xl p-4 space-y-3 bg-white">
          <h4 className="font-bold text-slate-800">{st(form.kind === 'withdrawal' ? 'mov_new_withdrawal' : 'mov_new_deposit')}</h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-600">{st('mov_amount')}</label>
              <Input type="text" inputMode="decimal" value={form.amount} placeholder="0.00" autoFocus
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} className="bg-white text-slate-900 h-12 text-lg" />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold text-slate-600">{st('mov_reason')}</label>
              <Input type="text" value={form.reason} maxLength={200} placeholder={st('mov_reason_ph')}
                onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} className="bg-white text-slate-900 h-12" />
            </div>
          </div>
          <div className="flex gap-2">
            <Button onClick={saveMovement} disabled={saving} className="bg-slate-800 hover:bg-slate-900 text-white">{st('mov_save')}</Button>
            <Button variant="ghost" onClick={() => setForm(null)} disabled={saving}>{st('mov_cancel')}</Button>
          </div>
        </div>
      )}

      {/* Listas por sección (colapsables tocando el título) */}
      <PaySection title={st('sec_delivery')} rows={bySection('delivery')} sub={cashSub(bySection('delivery'))} st={st} formatDateTime={formatDateTime} />
      <PaySection title={st('sec_salon')} rows={bySection('salon')} sub={cashSub(bySection('salon'))} st={st} formatDateTime={formatDateTime} />
      <PaySection title={st('sec_counter')} rows={bySection('counter')} sub={cashSub(bySection('counter'))} st={st} formatDateTime={formatDateTime} />
      <MovSection title={st('sec_deposits')} rows={deposits} sub={sumMov(deposits)} sign="+" st={st} formatDateTime={formatDateTime} />
      <MovSection title={st('sec_withdrawals')} rows={withdrawals} sub={sumMov(withdrawals)} sign="-" st={st} formatDateTime={formatDateTime} />
      <ExpSection title={st('sec_cash_expenses')} rows={cashExpenses} sub={sumMov(cashExpenses)} st={st} ft={ft} formatDateTime={formatDateTime} />
      <DriverSettlementSection title={st('sec_driver_settlements')} rows={driverSettlements} sub={sumHanded(driverSettlements)} st={st} formatDateTime={formatDateTime} />

      {/* Total general (colapsable tocando el título) */}
      <TotalSummaryCard totals={totals} expected={expected} positive={positive} drvNet={drvNet} st={st} />

      {/* Últimos cierres y cambios de turno */}
      <RecentClosingsCard
        rows={recentClosings}
        loading={loadingRecent}
        filter={recentFilter}
        onFilterChange={handleRecentFilterChange}
        st={st}
        pt={pt}
        formatDateTime={formatDateTime}
        onSelect={(id) => openHistory(id, recentFilter)}
        onPrint={printShiftById}
        onViewAll={() => openHistory(null, recentFilter)}
      />
      {dlgs}
    </div>
  );
};

const HistoryDateFilterBar = ({ filter, onChange, st }) => {
  const modes = [
    ['day', st('filter_today')],
    ['date', st('filter_date')],
    ['month', st('filter_month')],
    ['range', st('filter_range')],
  ];
  return (
    <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-slate-100">
      <div className="flex flex-wrap rounded-lg border border-slate-200 overflow-hidden text-xs font-semibold">
        {modes.map(([m, label]) => (
          <button
            key={m}
            type="button"
            onClick={() => onChange({ ...filter, mode: m })}
            className={`px-2.5 py-1.5 transition-colors ${filter.mode === m ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {filter.mode === 'date' && (
        <input
          type="date"
          value={filter.date}
          onChange={(e) => e.target.value && onChange({ ...filter, date: e.target.value })}
          className="px-2.5 py-1 border border-slate-200 rounded-lg bg-slate-50 text-slate-900 text-xs"
        />
      )}
      {filter.mode === 'month' && (
        <input
          type="month"
          value={filter.month}
          onChange={(e) => /^\d{4}-\d{2}$/.test(e.target.value) && onChange({ ...filter, month: e.target.value })}
          className="px-2.5 py-1 border border-slate-200 rounded-lg bg-slate-50 text-slate-900 text-xs"
        />
      )}
      {filter.mode === 'range' && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
          <span>{st('filter_from')}</span>
          <input
            type="date"
            value={filter.from}
            onChange={(e) => e.target.value && onChange({ ...filter, from: e.target.value })}
            className="px-2 py-1 border border-slate-200 rounded-lg bg-slate-50 text-slate-900 text-xs"
          />
          <span>{st('filter_to')}</span>
          <input
            type="date"
            value={filter.to}
            onChange={(e) => e.target.value && onChange({ ...filter, to: e.target.value })}
            className="px-2 py-1 border border-slate-200 rounded-lg bg-slate-50 text-slate-900 text-xs"
          />
        </div>
      )}
    </div>
  );
};

const TotalSummaryCard = ({ totals, expected, positive, drvNet, st, defaultOpen = false }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="bg-white border border-slate-300 rounded-2xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors"
      >
        <h4 className="font-bold text-slate-900">{st('sum_title')}</h4>
        <span className="flex items-center gap-2 shrink-0">
          {!open && (
            <span className={`text-sm font-extrabold tabular-nums ${positive ? 'text-emerald-600' : 'text-red-600'}`}>
              {money(expected)}
            </span>
          )}
          {open ? <ChevronDown className="w-4 h-4 text-slate-500" /> : <ChevronRight className="w-4 h-4 text-slate-500" />}
        </span>
      </button>
      {open && (
        <div className="px-4 pb-4 pt-1 border-t border-slate-100">
          <div className="space-y-1 text-sm text-slate-700">
            <Line label={st('sum_opening')} value={money(totals.opening)} />
            <Line label={st('sec_delivery')} value={`+${money(totals.cash_delivery)}`} />
            <Line label={st('sec_salon')} value={`+${money(totals.cash_salon)}`} />
            <Line label={st('sec_counter')} value={`+${money(totals.cash_counter)}`} />
            <Line label={st('sum_deposits')} value={`+${money(totals.deposits)}`} />
            <Line label={st('sum_withdrawals')} value={`-${money(totals.withdrawals)}`} />
            <Line label={st('sum_cash_expenses')} value={`-${money(totals.cash_expenses)}`} />
            {drvNet !== 0 && (
              <Line label={st('sum_driver_adj')} value={`${drvNet > 0 ? '+' : '-'}${money(Math.abs(drvNet))}`} />
            )}
          </div>
          <div className={`mt-3 rounded-xl px-4 py-3 flex justify-between items-center text-white ${positive ? 'bg-emerald-600' : 'bg-red-600'}`}>
            <span className="font-semibold">{st('total_title')}</span>
            <span className="text-2xl font-extrabold tabular-nums">{money(expected)}</span>
          </div>
          {Number(totals.other_methods || 0) > 0 && (
            <p className="text-xs text-slate-500 mt-2">{st('sec_other_methods')}: {money(totals.other_methods)}</p>
          )}
        </div>
      )}
    </div>
  );
};

const RecentClosingsCard = ({ rows, loading = false, filter, onFilterChange, st, pt, formatDateTime, onSelect, onPrint, onViewAll, defaultOpen = true }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((o) => !o); } }}
        className="w-full px-4 py-3 flex items-center justify-between gap-2 bg-slate-50/70 hover:bg-slate-100/80 transition-colors cursor-pointer select-none"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {open ? <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />}
          <h4 className="font-bold text-sm text-slate-700 truncate">
            {st('recent_handovers')} <span className="font-normal text-slate-500">({rows.length})</span>
          </h4>
        </div>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onViewAll(); }}
          className="text-xs font-semibold text-orange-600 hover:text-orange-700 flex items-center gap-1 shrink-0"
        >
          <History className="w-3.5 h-3.5" />{st('history_btn')}
        </button>
      </div>
      {open && (
        <div className="p-4 pt-3 space-y-2 border-t border-slate-100">
          <HistoryDateFilterBar filter={filter} onChange={onFilterChange} st={st} />
          {loading ? (
            <p className="py-4 text-center text-xs text-slate-500">{st('history_loading')}</p>
          ) : rows.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-400">{st('history_empty_filter')}</p>
          ) : (
            <div className="divide-y divide-slate-100 text-sm">
              {rows.map((s) => {
                const d = Number(s.difference || 0);
                const isHandover = Boolean(s.handover_incoming);
                const opened = cleanName(s.opened_by_name);
                const closed = cleanName(s.closed_by_name);
                const actorLabel = isHandover
                  ? `${opened || '—'} → ${closed || s.handover_incoming || '—'}`
                  : (opened && closed && opened !== closed ? `${opened} → ${closed}` : (closed || opened || '—'));
                const note = s.handover_comment || s.close_notes;
                return (
                  <div
                    key={s.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelect(s.id)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(s.id); } }}
                    className="w-full text-left py-2.5 px-1.5 hover:bg-slate-50 rounded-lg transition-colors flex items-start gap-3 cursor-pointer"
                  >
                    <DiffIcon difference={d} st={st} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${isHandover ? 'bg-slate-100 text-slate-700' : 'bg-orange-100 text-orange-800'}`}>
                            {isHandover ? <Repeat className="w-3 h-3" /> : <Power className="w-3 h-3" />}
                            {isHandover ? st('history_type_handover') : st('history_type_close')}
                          </span>
                          <span className="font-medium text-slate-800 truncate">{actorLabel}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-xs text-slate-500 whitespace-nowrap">{formatDateTime(s.closed_at)}</span>
                          {onPrint && (
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); onPrint(s.id); }}
                              title={pt('print_shift')}
                              aria-label={pt('print_shift')}
                              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {money(s.expected_cash)} / {money(s.counted_cash)} · {st('ho_diff')}:{' '}
                        <span className={d < 0 ? 'font-semibold text-red-600' : d > 0 ? 'font-semibold text-blue-600' : 'font-semibold text-emerald-600'}>
                          {d > 0 ? '+' : ''}{money(d)}
                        </span>
                        {isHandover && (
                          <> · <span className={s.handover_agreed ? '' : 'font-bold text-amber-700'}>{s.handover_agreed ? st('ho_agreed') : st('ho_disagreed')}</span></>
                        )}
                      </p>
                      {note && <p className="text-xs text-slate-500 italic mt-0.5">“{note}”</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const Line = ({ label, value }) => (
  <div className="flex justify-between"><span>{label}</span><span className="font-medium tabular-nums">{value}</span></div>
);

const SectionShell = ({ title, count, subtotal, children, defaultOpen = false }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-4 py-3 bg-slate-100 hover:bg-slate-200/70 transition-colors flex justify-between items-center gap-3 text-left"
      >
        <h4 className="font-bold text-slate-800 text-sm">
          {title} <span className="font-normal text-slate-500">({count})</span>
        </h4>
        <span className="flex items-center gap-2 shrink-0">
          {!open && <span className="text-sm font-bold text-slate-900 tabular-nums">{subtotal.value}</span>}
          {open ? <ChevronDown className="w-4 h-4 text-slate-500" /> : <ChevronRight className="w-4 h-4 text-slate-500" />}
        </span>
      </button>
      {open && (
        <>
          {children}
          <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex justify-between items-center">
            <span className="text-sm font-semibold text-slate-700">{subtotal.label}</span>
            <span className="text-lg font-bold text-slate-900 tabular-nums">{subtotal.value}</span>
          </div>
        </>
      )}
    </div>
  );
};

const PaySection = ({ title, rows, sub, st, formatDateTime, defaultOpen = false }) => (
  <SectionShell title={title} count={rows.length} subtotal={{ label: st('sec_subtotal'), value: money(sub) }} defaultOpen={defaultOpen}>
    {rows.length === 0 ? (
      <p className="px-4 py-3 text-sm text-slate-400">{st('sec_empty')}</p>
    ) : (
      <div className="divide-y divide-slate-100 text-sm">
        {rows.map((p) => (
          <div key={p.id} className={`px-4 py-2 flex justify-between gap-3 ${p.is_cash ? '' : 'text-slate-400'}`}>
            <div className="min-w-0">
              <p className={`truncate ${p.is_cash ? 'text-slate-800' : 'text-slate-400'}`}>
                {p.channel === 'salon' ? `${st('table_word')} ${p.table_number}` : (p.group_name || p.table_number)}
              </p>
              <p className="text-xs text-slate-500">
                {formatDateTime(p.created_at)} · {p.method || '—'}{p.collected_by_name ? ` · ${cleanName(p.collected_by_name)}` : ''}
                {!p.is_cash ? ` · ${st('sec_not_cash')}` : ''}
              </p>
            </div>
            <span className="font-semibold tabular-nums whitespace-nowrap">{money(p.amount)}</span>
          </div>
        ))}
      </div>
    )}
  </SectionShell>
);

const MovSection = ({ title, rows, sub, sign, st, formatDateTime, defaultOpen = false }) => (
  <SectionShell title={title} count={rows.length} subtotal={{ label: st('sec_subtotal'), value: `${sign}${money(sub)}` }} defaultOpen={defaultOpen}>
    {rows.length === 0 ? (
      <p className="px-4 py-3 text-sm text-slate-400">{st('sec_empty')}</p>
    ) : (
      <div className="divide-y divide-slate-100 text-sm">
        {rows.map((m) => (
          <div key={m.id} className="px-4 py-2 flex justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-slate-800">{m.reason}</p>
              <p className="text-xs text-slate-500">{formatDateTime(m.created_at)}{cleanName(m.created_by_name) ? ` · ${st('mov_by')}: ${cleanName(m.created_by_name)}` : ''}</p>
            </div>
            <span className="font-semibold tabular-nums whitespace-nowrap">{sign}{money(m.amount)}</span>
          </div>
        ))}
      </div>
    )}
  </SectionShell>
);

const ExpSection = ({ title, rows, sub, st, ft, formatDateTime, defaultOpen = false }) => (
  <SectionShell title={title} count={rows.length} subtotal={{ label: st('sec_subtotal'), value: `-${money(sub)}` }} defaultOpen={defaultOpen}>
    {rows.length === 0 ? (
      <p className="px-4 py-3 text-sm text-slate-400">{st('sec_empty')}</p>
    ) : (
      <div className="divide-y divide-slate-100 text-sm">
        {rows.map((e) => (
          <div key={e.id} className="px-4 py-2 flex justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-slate-800">
                {ft(`cat_${e.category}`)}{e.description ? ` · ${e.description}` : ''}
              </p>
              <p className="text-xs text-slate-500">
                {formatDateTime(e.created_at)}{cleanName(e.created_by_name) ? ` · ${st('mov_by')}: ${cleanName(e.created_by_name)}` : ''}
              </p>
            </div>
            <span className="font-semibold tabular-nums whitespace-nowrap text-red-600">-{money(e.amount)}</span>
          </div>
        ))}
      </div>
    )}
  </SectionShell>
);

const DriverSettlementSection = ({ title, rows, sub, st, formatDateTime, defaultOpen = false }) => (
  <SectionShell title={title} count={rows.length} subtotal={{ label: st('drv_handed_short'), value: money(sub) }} defaultOpen={defaultOpen}>
    {rows.length === 0 ? (
      <p className="px-4 py-3 text-sm text-slate-400">{st('sec_empty')}</p>
    ) : (
      <div className="divide-y divide-slate-100 text-sm">
        {rows.map((d) => {
          const diff = Number(d.difference || 0);
          return (
            <div key={d.id} className="px-4 py-2.5 flex items-start gap-3">
              <DiffIcon difference={diff} st={st} />
              <div className="min-w-0 flex-1">
                <div className="flex justify-between gap-3">
                  <span className="font-semibold text-slate-800 truncate">
                    {d.driver_name}{d.orders_count > 0 ? ` (${d.orders_count} ${st('drv_orders_word')})` : ''}
                  </span>
                  <span className="font-semibold tabular-nums whitespace-nowrap text-slate-900">{money(d.handed_amount)}</span>
                </div>
                <p className="text-xs text-slate-500">
                  {st('drv_expected_short')}: {money(d.expected_amount)} · {st('drv_handed_short')}: {money(d.handed_amount)} · {st('ho_diff')}:{' '}
                  <span className={diff < 0 ? 'font-bold text-red-600' : diff > 0 ? 'font-bold text-blue-600' : 'font-bold text-emerald-600'}>
                    {diff > 0 ? '+' : ''}{money(diff)}
                  </span>
                </p>
                <p className="text-[11px] text-slate-400">
                  {formatDateTime(d.created_at)}{cleanName(d.created_by_name) ? ` · ${st('mov_by')}: ${cleanName(d.created_by_name)}` : ''}
                </p>
                {d.notes && <p className="text-xs text-slate-500 italic">“{d.notes}”</p>}
              </div>
            </div>
          );
        })}
      </div>
    )}
  </SectionShell>
);

// ---------- Cambio de turno ----------
const HandoverDialog = ({ open, onClose, rid, st, toast, shift, totals, cashiers, pinSet, onDone }) => {
  const [counted, setCounted] = useState('');
  const [cashier, setCashier] = useState('');
  const [pin, setPin] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const expected = Number(totals?.expected || 0);
  const hasCount = counted !== '' && Number.isFinite(toNum(counted));
  const diff = hasCount ? Math.round((toNum(counted) - expected) * 100) / 100 : null;

  useEffect(() => { if (open) { setCounted(''); setCashier(''); setPin(''); setComment(''); } }, [open]);

  const submit = async (agreed) => {
    if (!hasCount) return toast({ variant: 'destructive', title: st('err_generic'), description: st('err_invalid_amount') });
    if (!cashier) return toast({ variant: 'destructive', title: st('err_generic'), description: st('err_pick_cashier') });
    if (!agreed && comment.trim().length < 3) return toast({ variant: 'destructive', title: st('err_generic'), description: st('err_comment_required') });
    setBusy(true);
    const { data, error } = await supabase.rpc('cash_handover', {
      p_restaurant_id: rid, p_incoming_cashier_id: cashier, p_pin: pin,
      p_counted: toNum(counted), p_agreed: agreed, p_comment: comment.trim() || null,
    });
    setBusy(false);
    if (error) return toast({ variant: 'destructive', title: st('err_generic'), description: error.message });
    if (!data?.ok) { if (data?.code === 'no_open_shift') onDone(); return toast({ variant: 'destructive', title: st('err_generic'), description: st(`err_${data?.code || 'generic'}`) }); }
    notifyCashDiffPush(data.notification_id);
    toast({ title: Number(data.difference || 0) === 0 ? st('ho_done') : `${st('ho_done_diff')}: ${money(data.difference)}` });
    onClose(); onDone(shift.id);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md bg-white max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="text-slate-900">{st('ho_title')}</DialogTitle></DialogHeader>
        {!shift ? null : (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">{st('ho_hint')}</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-slate-100 rounded-xl p-3">
                <p className="text-xs text-slate-600">{st('ho_expected')}</p>
                <p className="text-2xl font-extrabold text-slate-900 tabular-nums">{money(expected)}</p>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">{st('ho_counted')}</label>
                <Input type="text" inputMode="decimal" value={counted} placeholder="0.00" autoFocus
                  onChange={(e) => setCounted(e.target.value)} className="bg-white text-slate-900 h-14 text-xl font-bold" />
              </div>
            </div>
            {diff !== null && (
              <div className={`rounded-xl px-4 py-3 flex justify-between items-center ${diff === 0 ? 'bg-slate-100 text-slate-800' : 'bg-amber-100 text-amber-900'}`}>
                <span className="text-sm font-semibold">
                  {st('ho_diff')}: {diff === 0 ? st('ho_diff_zero') : diff > 0 ? st('ho_diff_pos') : st('ho_diff_neg')}
                </span>
                <span className="text-xl font-extrabold tabular-nums">{diff > 0 ? '+' : ''}{money(diff)}</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-700">{st('ho_incoming')}</label>
                <select value={cashier} onChange={(e) => setCashier(e.target.value)} className={selectCls}>
                  <option value="">{st('open_pick')}</option>
                  {cashiers.map((c) => <option key={c.id} value={c.id}>{c.name}{pinSet.includes(c.id) ? '' : ` (${st('csh_no_pin')})`}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">{st('open_pin')}</label>
                <input {...pinInputProps('cashier-handover-pin')} maxLength={8} placeholder="••••" value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} className={pinField} />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700">{st('ho_comment')}</label>
              <textarea value={comment} maxLength={500} rows={2} onChange={(e) => setComment(e.target.value)}
                placeholder={st('ho_no_agree_hint')} className="w-full p-3 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Button disabled={busy} onClick={() => submit(true)} className="h-12 bg-slate-800 hover:bg-slate-900 text-white">
                <Check className="w-4 h-4 mr-1" />{st('ho_agree')}
              </Button>
              <Button disabled={busy} variant="outline" onClick={() => submit(false)} className="h-12 border-slate-400 text-slate-900">
                <X className="w-4 h-4 mr-1" />{st('ho_disagree')}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

// ---------- Cierre definitivo del turno (fin del día) ----------
const CloseShiftDialog = ({ open, onClose, rid, st, toast, shift, totals, onDone }) => {
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const expected = Number(totals?.expected || 0);
  const hasCount = counted !== '' && Number.isFinite(toNum(counted));
  const diff = hasCount ? Math.round((toNum(counted) - expected) * 100) / 100 : null;

  useEffect(() => { if (open) { setCounted(''); setNotes(''); } }, [open]);

  const submit = async () => {
    if (!hasCount) return toast({ variant: 'destructive', title: st('err_generic'), description: st('err_invalid_amount') });
    setBusy(true);
    const { data, error } = await supabase.rpc('cash_close_shift', {
      p_restaurant_id: rid, p_counted: toNum(counted), p_notes: notes.trim() || null,
    });
    setBusy(false);
    if (error) return toast({ variant: 'destructive', title: st('err_generic'), description: error.message });
    if (!data?.ok) { if (data?.code === 'no_open_shift') onDone(); return toast({ variant: 'destructive', title: st('err_generic'), description: st(`err_${data?.code || 'generic'}`) }); }
    notifyCashDiffPush(data.notification_id);
    toast({ title: Number(data.difference || 0) === 0 ? st('close_done') : `${st('ho_done_diff')}: ${money(data.difference)}` });
    onClose(); onDone(shift.id);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md bg-white max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="text-slate-900">{st('close_title')}</DialogTitle></DialogHeader>
        {!shift ? null : (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">{st('close_hint')}</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-slate-100 rounded-xl p-3">
                <p className="text-xs text-slate-600">{st('ho_expected')}</p>
                <p className="text-2xl font-extrabold text-slate-900 tabular-nums">{money(expected)}</p>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">{st('close_counted')}</label>
                <Input type="text" inputMode="decimal" value={counted} placeholder="0.00" autoFocus
                  onChange={(e) => setCounted(e.target.value)} className="bg-white text-slate-900 h-14 text-xl font-bold" />
              </div>
            </div>
            {diff !== null && (
              <div className={`rounded-xl px-4 py-3 flex justify-between items-center ${diff === 0 ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>
                <span className="text-sm font-semibold">
                  {st('ho_diff')}: {diff === 0 ? st('ho_diff_zero') : diff > 0 ? st('ho_diff_pos') : st('ho_diff_neg')}
                </span>
                <span className="text-xl font-extrabold tabular-nums">{diff > 0 ? '+' : ''}{money(diff)}</span>
              </div>
            )}
            <div>
              <label className="text-xs font-semibold text-slate-700">{st('close_notes')}</label>
              <textarea value={notes} maxLength={500} rows={2} onChange={(e) => setNotes(e.target.value)}
                placeholder={st('close_notes_ph')} className="w-full p-3 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white" />
            </div>
            <div className="flex gap-2 justify-end">
              <Button variant="outline" disabled={busy} onClick={onClose} className="text-slate-900">{st('mov_cancel')}</Button>
              <Button disabled={busy} onClick={submit} className="bg-red-600 hover:bg-red-700 text-white">
                <Power className="w-4 h-4 mr-1.5" />{st('close_confirm')}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

// ---------- Historial y detalle de turnos cerrados ----------
const ShiftHistoryDialog = ({
  open,
  onClose,
  rid,
  st,
  ft,
  pt,
  formatDateTime,
  getCurrentDateLocal,
  getDateRangeForDay,
  initialShiftId = null,
  initialFilter = null,
  onPrintDetail,
}) => {
  const [shifts, setShifts] = useState([]);
  const [loadingList, setLoadingList] = useState(false);
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [filter, setFilter] = useState(() => initialFilter || makeDefaultFilter(getCurrentDateLocal()));

  const openDetail = useCallback(async (shiftId) => {
    setLoadingDetail(true);
    const { data } = await supabase.rpc('cash_shift_detail', { p_shift_id: shiftId });
    setLoadingDetail(false);
    if (data?.ok) setDetail(data);
  }, []);

  useEffect(() => {
    if (!open || !rid) return;
    setDetail(null);
    const nextFilter = initialFilter || makeDefaultFilter(getCurrentDateLocal());
    setFilter(nextFilter);
    if (initialShiftId) openDetail(initialShiftId);
  }, [open, rid, initialShiftId, initialFilter, getCurrentDateLocal, openDetail]);

  useEffect(() => {
    if (!open || !rid) return;
    let cancelled = false;
    setLoadingList(true);
    const range = computeHistoryRange(filter, getDateRangeForDay, getCurrentDateLocal);
    fetchFilteredShiftHistory(rid, range).then((rows) => {
      if (cancelled) return;
      setShifts(rows);
      setLoadingList(false);
    });
    return () => { cancelled = true; };
  }, [open, rid, filter, getDateRangeForDay, getCurrentDateLocal]);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-2xl bg-white max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-slate-900 flex items-center gap-2">
            {detail && (
              <Button variant="ghost" size="icon" className="h-8 w-8 mr-1" onClick={() => setDetail(null)}>
                <ArrowLeft className="w-4 h-4" />
              </Button>
            )}
            {detail ? st('history_detail_title') : st('history_title')}
          </DialogTitle>
        </DialogHeader>

        {!detail && (
          <HistoryDateFilterBar filter={filter} onChange={setFilter} st={st} />
        )}

        {loadingDetail ? (
          <p className="py-8 text-center text-sm text-slate-500">{st('history_loading')}</p>
        ) : detail ? (
          <ShiftDetailView detail={detail} st={st} ft={ft} pt={pt} formatDateTime={formatDateTime} onPrint={onPrintDetail} />
        ) : loadingList ? (
          <p className="py-8 text-center text-sm text-slate-500">{st('history_loading')}</p>
        ) : shifts.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">{st('history_empty_filter')}</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {shifts.map((s) => {
              const d = Number(s.difference || 0);
              const isHandover = Boolean(s.handover_incoming);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => openDetail(s.id)}
                  className="w-full text-left py-3 px-2 hover:bg-slate-50 rounded-lg transition-colors flex items-start gap-3"
                >
                  <DiffIcon difference={d} st={st} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-semibold text-sm text-slate-900">
                        {cleanName(s.opened_by_name) || '—'} → {cleanName(s.closed_by_name) || '—'}
                      </span>
                      <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${isHandover ? 'bg-slate-100 text-slate-700' : 'bg-orange-100 text-orange-800'}`}>
                        {isHandover ? <Repeat className="w-3 h-3" /> : <Power className="w-3 h-3" />}
                        {isHandover ? st('history_type_handover') : st('history_type_close')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {st('history_opened')}: {formatDateTime(s.opened_at)} · {st('history_closed')}: {formatDateTime(s.closed_at)}
                    </p>
                    <p className="text-xs text-slate-700 mt-1">
                      {money(s.expected_cash)} / {money(s.counted_cash)} · {st('ho_diff')}:{' '}
                      <span className={d < 0 ? 'font-bold text-red-600' : d > 0 ? 'font-bold text-blue-600' : 'font-bold text-emerald-600'}>
                        {d > 0 ? '+' : ''}{money(d)}
                      </span>
                      {isHandover && (
                        <> · <span className={s.handover_agreed ? '' : 'font-bold text-amber-700'}>{s.handover_agreed ? st('ho_agreed') : st('ho_disagreed')}</span></>
                      )}
                    </p>
                    {(s.close_notes || s.handover_comment) && (
                      <p className="text-xs text-slate-500 italic mt-0.5">“{s.handover_comment || s.close_notes}”</p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

const ShiftDetailView = ({ detail, st, ft, pt, formatDateTime, onPrint }) => {
  const { shift, totals = {}, movements = [], cash_expenses: cashExpenses = [], driver_settlements: driverSettlements = [], handover } = detail;
  const d = Number(shift.difference || 0);
  const drvNet = Number(totals.driver_settlement_net || 0);
  const deposits = movements.filter((m) => m.kind === 'deposit');
  const withdrawals = movements.filter((m) => m.kind === 'withdrawal');
  const sumAmt = (rows) => rows.reduce((a, r) => a + Number(r.amount || 0), 0);
  const sumHanded = (rows) => rows.reduce((a, r) => a + Number(r.handed_amount || 0), 0);

  return (
    <div className="space-y-4 text-sm">
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
        <div className="flex items-start gap-3">
          <DiffIcon difference={d} st={st} />
          <div className="flex-1 min-w-0">
            <p className="font-bold text-slate-900">
              {cleanName(shift.opened_by_name) || '—'} → {cleanName(shift.closed_by_name) || '—'}
            </p>
            <p className="text-xs text-slate-500">
              {st('history_opened')}: {formatDateTime(shift.opened_at)} · {st('history_closed')}: {formatDateTime(shift.closed_at)}
            </p>
          </div>
          {onPrint && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onPrint(detail)}
              className="shrink-0 bg-white text-slate-700"
            >
              <Printer className="w-4 h-4 mr-1.5" />{pt('print_shift')}
            </Button>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2 pt-2 text-center">
          <div className="bg-white rounded-lg p-2 border border-slate-200">
            <p className="text-[11px] text-slate-500">{st('ho_expected')}</p>
            <p className="font-bold text-slate-900 tabular-nums">{money(shift.expected_cash)}</p>
          </div>
          <div className="bg-white rounded-lg p-2 border border-slate-200">
            <p className="text-[11px] text-slate-500">{st('close_counted')}</p>
            <p className="font-bold text-slate-900 tabular-nums">{money(shift.counted_cash)}</p>
          </div>
          <div className="bg-white rounded-lg p-2 border border-slate-200">
            <p className="text-[11px] text-slate-500">{st('ho_diff')}</p>
            <p className={`font-bold tabular-nums ${d < 0 ? 'text-red-600' : d > 0 ? 'text-blue-600' : 'text-emerald-600'}`}>
              {d > 0 ? '+' : ''}{money(d)}
            </p>
          </div>
        </div>
        {(handover?.comment || shift.close_notes) && (
          <p className="text-xs text-slate-600 italic pt-1">“{handover?.comment || shift.close_notes}”</p>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
        <h4 className="font-bold text-slate-900 mb-2">{st('sum_title')}</h4>
        <Line label={st('sum_opening')} value={money(totals.opening)} />
        <Line label={st('sec_delivery')} value={`+${money(totals.cash_delivery)}`} />
        <Line label={st('sec_salon')} value={`+${money(totals.cash_salon)}`} />
        <Line label={st('sec_counter')} value={`+${money(totals.cash_counter)}`} />
        <Line label={st('sum_deposits')} value={`+${money(totals.deposits)}`} />
        <Line label={st('sum_withdrawals')} value={`-${money(totals.withdrawals)}`} />
        <Line label={st('sum_cash_expenses')} value={`-${money(totals.cash_expenses)}`} />
        {drvNet !== 0 && (
          <Line label={st('sum_driver_adj')} value={`${drvNet > 0 ? '+' : '-'}${money(Math.abs(drvNet))}`} />
        )}
      </div>

      {deposits.length > 0 && (
        <MovSection title={st('sec_deposits')} rows={deposits} sub={sumAmt(deposits)} sign="+" st={st} formatDateTime={formatDateTime} defaultOpen />
      )}
      {withdrawals.length > 0 && (
        <MovSection title={st('sec_withdrawals')} rows={withdrawals} sub={sumAmt(withdrawals)} sign="-" st={st} formatDateTime={formatDateTime} defaultOpen />
      )}
      {cashExpenses.length > 0 && (
        <ExpSection title={st('sec_cash_expenses')} rows={cashExpenses} sub={sumAmt(cashExpenses)} st={st} ft={ft} formatDateTime={formatDateTime} defaultOpen />
      )}
      {driverSettlements.length > 0 && (
        <DriverSettlementSection title={st('sec_driver_settlements')} rows={driverSettlements} sub={sumHanded(driverSettlements)} st={st} formatDateTime={formatDateTime} defaultOpen />
      )}
    </div>
  );
};

// ---------- Cajeros y PIN ----------
const CashiersDialog = ({ open, onClose, rid, st, toast, cashiers, pinSet, isOwner, onChanged }) => {
  const [name, setName] = useState('');
  const [pinFor, setPinFor] = useState(null);
  const [pinValue, setPinValue] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) { setName(''); setPinFor(null); setPinValue(''); } }, [open]);

  const errToast = (err) => toast({ variant: 'destructive', title: st('err_generic'), description: err?.message || String(err) });

  const add = async () => {
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    const { error } = await supabase.from('cashiers').insert({ restaurant_id: rid, name: n });
    setBusy(false);
    if (error) return errToast(error);
    setName(''); toast({ title: st('csh_added') }); onChanged();
  };
  const savePin = async (id) => {
    if (!/^[0-9]{4,8}$/.test(pinValue)) return toast({ variant: 'destructive', title: st('err_generic'), description: st('pin_bad') });
    setBusy(true);
    const { error } = await supabase.rpc('set_cashier_pin', { p_cashier_id: id, p_pin: pinValue });
    setBusy(false);
    if (error) return errToast(error);
    setPinFor(null); setPinValue(''); toast({ title: st('csh_pin_saved') }); onChanged();
  };
  const toggle = async (c) => {
    const { error } = await supabase.from('cashiers').update({ is_active: !c.is_active }).eq('id', c.id);
    if (error) return errToast(error);
    onChanged();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md bg-white max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="text-slate-900">{st('csh_title')}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {!isOwner && <p className="text-xs text-slate-500">{st('csh_owner_only')}</p>}
          {cashiers.length === 0 && <p className="text-sm text-slate-400">{st('csh_none')}</p>}
          {cashiers.map((c) => (
            <div key={c.id} className="border border-slate-200 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className={`font-semibold truncate ${c.is_active ? 'text-slate-900' : 'text-slate-400'}`}>{c.name}{!c.is_active ? ` (${st('csh_inactive')})` : ''}</p>
                  <p className="text-xs text-slate-500">{pinSet.includes(c.id) ? st('csh_has_pin') : st('csh_no_pin')}</p>
                </div>
                {isOwner && (
                  <div className="flex gap-1 shrink-0">
                    <Button size="sm" variant="outline" className="text-slate-900" onClick={() => { setPinFor(pinFor === c.id ? null : c.id); setPinValue(''); }}>
                      {pinSet.includes(c.id) ? st('csh_change_pin') : st('csh_set_pin')}
                    </Button>
                    <Button size="sm" variant="ghost" className="text-slate-700" onClick={() => toggle(c)}>
                      {c.is_active ? st('csh_deactivate') : st('csh_activate')}
                    </Button>
                  </div>
                )}
              </div>
              {pinFor === c.id && (
                <div className="flex gap-2">
                  <input {...pinInputProps(`cashier-new-pin-${c.id}`)} maxLength={8} placeholder={st('csh_pin_ph')} value={pinValue}
                    onChange={(e) => setPinValue(e.target.value.replace(/\D/g, ''))} className={pinField} />
                  <Button disabled={busy} onClick={() => savePin(c.id)} className="bg-slate-800 hover:bg-slate-900 text-white">{st('mov_save')}</Button>
                </div>
              )}
            </div>
          ))}
          {isOwner && (
            <div className="flex gap-2 pt-1">
              <Input value={name} maxLength={60} placeholder={st('csh_name_ph')} onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') add(); }} className="bg-white text-slate-900 h-11" />
              <Button disabled={busy || !name.trim()} onClick={add} className="bg-slate-800 hover:bg-slate-900 text-white h-11">{st('csh_add')}</Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ---------- Rendición de repartidores ----------
const DriverSettlementDialog = ({ open, onClose, rid, st, toast, drivers, unsettled, pendingComm, formatDateTime, onOpenDrivers, onDone }) => {
  const [picked, setPicked] = useState('');
  const [customName, setCustomName] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [manualExpected, setManualExpected] = useState('');
  const [handed, setHanded] = useState('');
  const [handedTouched, setHandedTouched] = useState(false);
  const [payCommission, setPayCommission] = useState(false);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const driverNames = useMemo(() => {
    const names = new Set(drivers.map((d) => d.name));
    unsettled.forEach((o) => { if (o.driver_name) names.add(o.driver_name); });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [drivers, unsettled]);

  useEffect(() => {
    if (!open) return;
    const first = driverNames[0] || '__custom__';
    setPicked(first);
    setCustomName('');
    setManualExpected('');
    setHanded('');
    setHandedTouched(false);
    setNotes('');
  }, [open, driverNames]);

  useEffect(() => {
    if (!open) return;
    if (picked && picked !== '__custom__') {
      const match = unsettled
        .filter((o) => (o.driver_name || '').toLowerCase() === picked.toLowerCase())
        .map((o) => o.id);
      setSelectedIds(match);
    } else {
      setSelectedIds([]);
    }
    setHandedTouched(false);
  }, [open, picked, unsettled]);

  const effectiveDriver = picked === '__custom__' ? customName.trim() : picked;

  const driverCommInfo = useMemo(() => {
    if (!effectiveDriver || !Array.isArray(pendingComm?.drivers)) return null;
    return pendingComm.drivers.find((d) => d.driver_name.toLowerCase() === effectiveDriver.toLowerCase()) || null;
  }, [effectiveDriver, pendingComm]);

  useEffect(() => {
    if (!open) return;
    if (driverCommInfo && Number(driverCommInfo.commission_amount) > 0) {
      setPayCommission(Number(driverCommInfo.payout_frequency_days || 1) === 1 || Boolean(driverCommInfo.is_overdue));
    } else {
      setPayCommission(false);
    }
    setHandedTouched(false);
  }, [open, driverCommInfo]);

  const visibleOrders = useMemo(() => {
    if (!picked || picked === '__custom__') return unsettled;
    return [...unsettled].sort((a, b) => {
      const aMatch = (a.driver_name || '').toLowerCase() === picked.toLowerCase() ? 0 : 1;
      const bMatch = (b.driver_name || '').toLowerCase() === picked.toLowerCase() ? 0 : 1;
      return aMatch - bMatch;
    });
  }, [unsettled, picked]);

  const selectedSum = useMemo(() => {
    const set = new Set(selectedIds);
    return Math.round(unsettled.filter((o) => set.has(o.id)).reduce((a, o) => a + Number(o.total_amount || 0), 0) * 100) / 100;
  }, [unsettled, selectedIds]);

  const expectedVal = selectedIds.length > 0 ? selectedSum : toNum(manualExpected === '' ? 0 : manualExpected);
  const commToPay = payCommission && driverCommInfo ? Number(driverCommInfo.commission_amount || 0) : 0;
  const commDeductedFromCash = Number.isFinite(expectedVal) && expectedVal > 0 ? Math.min(commToPay, expectedVal) : 0;
  const netExpected = Number.isFinite(expectedVal) ? Math.max(0, Math.round((expectedVal - commToPay) * 100) / 100) : 0;

  useEffect(() => {
    if (!open || handedTouched) return;
    if (selectedIds.length > 0 && selectedSum > 0) {
      setHanded(netExpected.toFixed(2));
    } else {
      setHanded('');
    }
  }, [open, handedTouched, selectedIds.length, selectedSum, netExpected]);

  const parsedHanded = toNum(handed);
  const hasHanded = String(handed).trim() !== '' && Number.isFinite(parsedHanded) && parsedHanded >= 0;
  const diff = hasHanded && Number.isFinite(expectedVal)
    ? Math.round(((parsedHanded + commDeductedFromCash) - expectedVal) * 100) / 100
    : null;

  const toggleOrder = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const submit = async () => {
    if (!effectiveDriver) return toast({ variant: 'destructive', title: st('err_generic'), description: st('err_invalid_driver') });
    if (selectedIds.length === 0 && !(expectedVal > 0)) {
      return toast({ variant: 'destructive', title: st('err_generic'), description: st('drv_need_orders_or_amount') });
    }
    if (!hasHanded) return toast({ variant: 'destructive', title: st('err_generic'), description: st('err_invalid_amount') });

    const grossHanded = Math.round((parsedHanded + commDeductedFromCash) * 100) / 100;
    const rpcArgs = {
      p_restaurant_id: rid,
      p_driver_name: effectiveDriver,
      p_order_ids: selectedIds,
      p_expected: selectedIds.length > 0 ? null : expectedVal,
      p_handed: grossHanded,
      p_notes: notes.trim() || null,
    };
    if (payCommission && commToPay > 0) {
      rpcArgs.p_pay_commission = true;
      rpcArgs.p_commission_order_ids = driverCommInfo?.order_ids || null;
    }
    setBusy(true);
    const { data, error } = await supabase.rpc('cash_driver_settlement', rpcArgs);
    setBusy(false);

    if (error) return toast({ variant: 'destructive', title: st('err_generic'), description: error.message });
    if (!data?.ok) {
      if (data?.code === 'orders_already_settled' || data?.code === 'no_open_shift') onDone();
      return toast({ variant: 'destructive', title: st('err_generic'), description: st(`err_${data?.code || 'generic'}`) });
    }
    notifyCashDiffPush(data.notification_id);
    toast({ title: st('drv_saved') });
    onClose();
    onDone();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg bg-white max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-slate-900 flex items-center justify-between gap-2 pr-6">
            <span>{st('drv_title')}</span>
            <Button type="button" size="sm" variant="ghost" onClick={onOpenDrivers} className="text-xs text-slate-600">
              <Bike className="w-3.5 h-3.5 mr-1" />{st('drv_manage_btn')}
            </Button>
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-slate-600">{st('drv_hint')}</p>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-700">{st('drv_pick')}</label>
            <select value={picked} onChange={(e) => setPicked(e.target.value)} className={selectCls}>
              {driverNames.map((n) => <option key={n} value={n}>{n}</option>)}
              <option value="__custom__">{st('drv_custom_ph')}…</option>
            </select>
            {picked === '__custom__' && (
              <Input value={customName} maxLength={60} placeholder={st('drv_custom_ph')}
                onChange={(e) => setCustomName(e.target.value)} className="bg-white text-slate-900 h-11" />
            )}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700">{st('drv_orders_title')} ({visibleOrders.length})</p>
            {visibleOrders.length === 0 ? (
              <p className="text-xs text-slate-400 border border-slate-200 rounded-xl p-3">{st('drv_no_orders')}</p>
            ) : (
              <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                {visibleOrders.map((o) => {
                  const checked = selectedIds.includes(o.id);
                  return (
                    <label key={o.id} className={`flex items-center justify-between gap-3 px-3 py-2.5 cursor-pointer text-sm ${checked ? 'bg-indigo-50/70' : 'hover:bg-slate-50'}`}>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input type="checkbox" checked={checked} onChange={() => toggleOrder(o.id)} className="w-4 h-4 accent-indigo-600 shrink-0" />
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">
                            {o.customer_name} {o.driver_name ? <span className="text-xs text-indigo-700">· {o.driver_name}</span> : ''}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {formatDateTime(o.delivered_at)}{o.address ? ` · ${o.address}` : ''}
                          </p>
                        </div>
                      </div>
                      <span className="font-bold text-slate-900 tabular-nums shrink-0">{money(o.total_amount)}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {driverCommInfo && Number(driverCommInfo.commission_amount) > 0 && (
            <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-indigo-200 bg-indigo-50/70 cursor-pointer">
              <div className="flex items-center gap-2.5 min-w-0">
                <input
                  type="checkbox"
                  checked={payCommission}
                  onChange={(e) => { setPayCommission(e.target.checked); setHandedTouched(false); }}
                  className="w-4 h-4 accent-indigo-600 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-indigo-950">{st('drv_pay_comm_chk')}</p>
                  <p className="text-xs text-indigo-700">
                    {st('drv_comm_earned')} ({driverCommInfo.orders_count} {st('drv_orders_word')})
                  </p>
                </div>
              </div>
              <span className="font-extrabold text-indigo-800 tabular-nums shrink-0">
                -{money(driverCommInfo.commission_amount)}
              </span>
            </label>
          )}

          <div className="grid grid-cols-2 gap-3">
            {selectedIds.length > 0 ? (
              <div className="bg-slate-100 rounded-xl p-3">
                <p className="text-xs text-slate-600">
                  {payCommission && commToPay > 0 ? st('drv_net_hand') : `${st('drv_expected')} (${selectedIds.length})`}
                </p>
                <p className="text-2xl font-extrabold text-slate-900 tabular-nums">
                  {money(payCommission && commToPay > 0 ? netExpected : selectedSum)}
                </p>
                {payCommission && commToPay > 0 && (
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {money(selectedSum)} − {money(commToPay)}
                  </p>
                )}
              </div>
            ) : (
              <div>
                <label className="text-xs font-semibold text-slate-700">{st('drv_manual_expected')}</label>
                <Input type="text" inputMode="decimal" value={manualExpected} placeholder="0.00"
                  onChange={(e) => setManualExpected(e.target.value)} className="bg-white text-slate-900 h-14 text-xl font-bold" />
              </div>
            )}
            <div>
              <div className="flex items-center justify-between gap-2 mb-0.5">
                <label className="text-xs font-semibold text-slate-700">{st('drv_handed')}</label>
                {Number.isFinite(expectedVal) && expectedVal > 0 && (
                  <button
                    type="button"
                    onClick={() => { setHandedTouched(true); setHanded((payCommission && commToPay > 0 ? netExpected : expectedVal).toFixed(2)); }}
                    className="text-[11px] font-semibold text-indigo-600 hover:underline"
                  >
                    Exacto
                  </button>
                )}
              </div>
              <Input type="text" inputMode="decimal" value={handed} placeholder="0.00" autoFocus
                onChange={(e) => { setHandedTouched(true); setHanded(e.target.value); }} className="bg-white text-slate-900 h-14 text-xl font-bold" />
            </div>
          </div>

          {diff !== null && (
            <div className={`rounded-xl px-4 py-3 flex justify-between items-center ${diff === 0 ? 'bg-emerald-100 text-emerald-900' : diff < 0 ? 'bg-red-100 text-red-900' : 'bg-blue-100 text-blue-900'}`}>
              <span className="text-sm font-semibold">
                {st('ho_diff')}: {diff === 0 ? st('ho_diff_zero') : diff > 0 ? st('ho_diff_pos') : st('ho_diff_neg')}
              </span>
              <span className="text-xl font-extrabold tabular-nums">{diff > 0 ? '+' : ''}{money(diff)}</span>
            </div>
          )}

          <div>
            <label className="text-xs font-semibold text-slate-700">{st('drv_notes')}</label>
            <textarea value={notes} maxLength={300} rows={2} onChange={(e) => setNotes(e.target.value)}
              placeholder={st('drv_notes_ph')} className="w-full p-3 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white" />
          </div>

          <div className="flex gap-2 justify-end">
            <Button variant="outline" disabled={busy} onClick={onClose} className="text-slate-900">{st('mov_cancel')}</Button>
            <Button disabled={busy} onClick={submit} className="bg-indigo-700 hover:bg-indigo-800 text-white">
              <Check className="w-4 h-4 mr-1.5" />{st('drv_confirm')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default CashShiftPanel;
