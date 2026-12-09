import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ShieldCheck, Lock, RefreshCw, Download, AlertTriangle, AlertCircle, Info,
  Calendar, ArrowRight, User, Filter, Loader2
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useToast } from '@/components/ui/use-toast';
import { useActivityT } from '@/lib/activityI18n';
import { useReconnectRefresh, reconnectHandler } from '@/hooks/useReconnectRefresh';

const CATEGORIES = ['orders', 'payments', 'finance', 'cashbox', 'staff'];
const ACTIONS = [
  'order_cancelled',
  'payment_courtesy',
  'payment_status_changed',
  'discount_applied',
  'discount_config_changed',
  'expense_deleted',
  'income_deleted',
  'fixed_expense_deleted',
  'shift_opened',
  'shift_handover',
  'shift_closed',
  'cash_withdrawal',
  'cash_deposit',
  'driver_settlement',
  'driver_commission_paid',
  'driver_commission_deferred',
  'employee_deleted',
  'employee_updated',
];
const SEVERITIES = ['info', 'warning', 'critical'];

const money = (n) => `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Protección contra CSV Formula Injection (=, +, -, @, tab, CR)
function sanitizeCsvCell(value) {
  const raw = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function monthRange(ym, getDateRangeForDay) {
  if (!/^\d{4}-\d{2}$/.test(ym || '')) return null;
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const d1 = `${y}-${String(m).padStart(2, '0')}-01`;
  const d2 = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { from: getDateRangeForDay(d1).start, to: getDateRangeForDay(d2).end };
}

function formatStateSummary(data, at) {
  if (!data || typeof data !== 'object') return '';
  const parts = [];
  const statusLabel = (s) => at(`st_${s}`, s);

  if (data.status) parts.push(statusLabel(data.status));
  if (data.kitchen_status && data.kitchen_status !== data.status) parts.push(statusLabel(data.kitchen_status));
  if (data.opening_amount != null) parts.push(`${at('lbl_opening')}: ${money(data.opening_amount)}`);
  if (data.expected_cash != null) parts.push(`${at('lbl_expected')}: ${money(data.expected_cash)}`);
  if (data.counted_cash != null) parts.push(`${at('lbl_counted')}: ${money(data.counted_cash)}`);
  if (data.expected_amount != null) parts.push(`${at('lbl_expected')}: ${money(data.expected_amount)}`);
  if (data.handed_amount != null) parts.push(`${at('lbl_counted')}: ${money(data.handed_amount)}`);
  if (data.difference != null && Number(data.difference) !== 0) {
    const d = Number(data.difference);
    parts.push(`${at('lbl_diff')}: ${d > 0 ? '+' : ''}${money(d)}`);
  }
  if (typeof data.agreed === 'boolean') parts.push(data.agreed ? at('lbl_agreed') : at('lbl_disagreed'));
  if (data.original_amount != null) parts.push(`${at('lbl_original')}: ${money(data.original_amount)}`);
  if (data.final_amount != null && data.original_amount == null && data.status == null) parts.push(`${at('lbl_final')}: ${money(data.final_amount)}`);
  if (data.final_amount != null && data.discount_pct != null) parts.push(`${at('lbl_final')}: ${money(data.final_amount)} (-${data.discount_pct}%)`);
  if (data.extra_discount_pct > 0 && data.discount_pct == null) parts.push(`${at('lbl_discount')}: ${data.extra_discount_pct}%`);
  if (data.expense_date) parts.push(data.expense_date);
  if (data.category && !data.status) parts.push(data.category);
  if (data.amount != null && !data.expected_amount && !data.original_amount) parts.push(money(data.amount));
  if (data.monthly_salary != null) parts.push(`${at('lbl_salary')}: ${money(data.monthly_salary)}`);
  if (typeof data.is_active === 'boolean') parts.push(data.is_active ? at('lbl_active') : at('lbl_inactive'));
  if (data.modifier_type && data.modifier_type !== 'none') parts.push(`${data.modifier_type} ${data.modifier_value || 0}%`);
  if (data.outgoing) parts.push(data.outgoing);
  if (data.incoming) parts.push(data.incoming);

  return parts.join(' · ');
}

const SEV_STYLE = {
  critical: {
    card: 'border-red-300 bg-red-50/70',
    badge: 'bg-red-600 text-white',
    icon: AlertTriangle,
    iconColor: 'text-red-600',
  },
  warning: {
    card: 'border-amber-200 bg-amber-50/40',
    badge: 'bg-amber-500 text-white',
    icon: AlertCircle,
    iconColor: 'text-amber-600',
  },
  info: {
    card: 'border-slate-200 bg-white',
    badge: 'bg-slate-200 text-slate-700',
    icon: Info,
    iconColor: 'text-slate-500',
  },
};

const AdminActivityLog = ({ restaurant }) => {
  const at = useActivityT();
  const atRef = useRef(at);
  atRef.current = at;
  const { toast } = useToast();
  const { user } = useAuth();
  const { getCurrentDateLocal, getDateRangeForDay, formatDateTime } = useSettings();
  const isOwner = !user?.app_metadata?.staff;
  const rid = restaurant?.id;

  const today = getCurrentDateLocal();
  const [dateMode, setDateMode] = useState('today'); // today | date | month | range
  const [dateVal, setDateVal] = useState(today);
  const [monthVal, setMonthVal] = useState(today.slice(0, 7));
  const [fromVal, setFromVal] = useState(today);
  const [toVal, setToVal] = useState(today);

  const [actorFilter, setActorFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');

  const [rows, setRows] = useState([]);
  const [actors, setActors] = useState([]);
  const [criticalCount, setCriticalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [missingSql, setMissingSql] = useState(false);

  const resolveDateRange = useCallback(() => {
    const nowDay = getCurrentDateLocal();
    if (dateMode === 'today') {
      const r = getDateRangeForDay(nowDay);
      return { from: r.start, to: r.end };
    }
    if (dateMode === 'date') {
      const target = /^\d{4}-\d{2}-\d{2}$/.test(dateVal) ? dateVal : nowDay;
      const r = getDateRangeForDay(target);
      return { from: r.start, to: r.end };
    }
    if (dateMode === 'month') {
      return monthRange(monthVal, getDateRangeForDay) || monthRange(nowDay.slice(0, 7), getDateRangeForDay);
    }
    const d1 = /^\d{4}-\d{2}-\d{2}$/.test(fromVal) ? fromVal : nowDay;
    const d2 = /^\d{4}-\d{2}-\d{2}$/.test(toVal) ? toVal : nowDay;
    const [a, b] = d1 <= d2 ? [d1, d2] : [d2, d1];
    return { from: getDateRangeForDay(a).start, to: getDateRangeForDay(b).end };
  }, [dateMode, dateVal, monthVal, fromVal, toVal, getCurrentDateLocal, getDateRangeForDay]);

  const load = useCallback(async () => {
    if (!rid || !isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const range = resolveDateRange();
    try {
      const { data, error } = await supabase.rpc('activity_log_list', {
        p_restaurant_id: rid,
        p_from: range?.from || null,
        p_to: range?.to || null,
        p_category: categoryFilter || null,
        p_action: actionFilter || null,
        p_actor: actorFilter || null,
        p_severity: severityFilter || null,
        p_limit: 250,
      });
      if (error) {
        if (
          error.code === '42883' ||
          error.code === '42P01' ||
          error.code === 'PGRST202' ||
          error.status === 404 ||
          /activity_log_list|could not find the function/i.test(error.message || '')
        ) {
          setMissingSql(true);
          setRows([]);
          return;
        }
        throw error;
      }
      if (!data?.ok) {
        if (data?.code === 'forbidden') {
          toast({ variant: 'destructive', title: atRef.current('forbidden') });
          return;
        }
        throw new Error(data?.code || 'error');
      }
      setMissingSql(false);
      setRows(Array.isArray(data.rows) ? data.rows : []);
      setActors(Array.isArray(data.actors) ? data.actors : []);
      setCriticalCount(Number(data.critical_count || 0));
    } catch (err) {
      toast({ variant: 'destructive', title: 'Error', description: err?.message });
    } finally {
      setLoading(false);
    }
  }, [rid, isOwner, resolveDateRange, categoryFilter, actionFilter, actorFilter, severityFilter, toast]);

  useEffect(() => {
    load();
  }, [load]);

  useReconnectRefresh(load);

  useEffect(() => {
    if (!rid || !isOwner || missingSql) return undefined;
    const ch = supabase
      .channel(`activity_logs_${rid}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'activity_logs', filter: `restaurant_id=eq.${rid}` }, () => load())
      .subscribe(reconnectHandler(load));
    return () => { supabase.removeChannel(ch); };
  }, [rid, isOwner, missingSql, load]);

  const exportCsv = () => {
    if (!rows.length) return;
    const headers = [
      at('csv_date'),
      at('csv_severity'),
      at('csv_category'),
      at('csv_action'),
      at('csv_actor'),
      at('csv_role'),
      at('csv_target'),
      at('csv_amount'),
      at('csv_before'),
      at('csv_after'),
      at('csv_reason'),
    ];
    const lines = [headers.map(sanitizeCsvCell).join(',')];
    for (const r of rows) {
      const line = [
        formatDateTime(r.created_at),
        at(`sev_${r.severity}`, r.severity),
        at(`cat_${r.category}`, r.category),
        at(`act_${r.action}`, r.action),
        r.actor_name,
        at(`role_${r.actor_role}`, r.actor_role),
        r.target_label || '',
        r.amount != null ? Number(r.amount).toFixed(2) : '',
        formatStateSummary(r.before_data, at),
        formatStateSummary(r.after_data, at),
        r.reason || '',
      ];
      lines.push(line.map(sanitizeCsvCell).join(','));
    }
    const csvContent = `\uFEFF${lines.join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `actividad_${getCurrentDateLocal()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!isOwner) {
    return (
      <div className="bg-white rounded-2xl p-8 text-center text-slate-600 shadow-sm">
        <Lock className="w-8 h-8 mx-auto mb-2 text-slate-400" />
        <p className="font-semibold">{at('forbidden')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white rounded-2xl shadow-sm p-4 sm:p-6 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-orange-600" />
            <h2 className="text-xl font-bold text-slate-900">{at('title')}</h2>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
              <Lock className="w-3 h-3" /> {at('immutable_badge')}
            </span>
          </div>
          <p className="text-sm text-slate-500">{at('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading} className="gap-1.5 text-slate-700">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            {at('refresh')}
          </Button>
          <Button
            size="sm"
            onClick={exportCsv}
            disabled={rows.length === 0}
            className="gap-1.5 bg-slate-900 hover:bg-slate-800 text-white"
          >
            <Download className="w-4 h-4" />
            {at('export_csv')}
          </Button>
        </div>
      </div>

      {/* Critical alerts summary bar */}
      {criticalCount > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-red-900">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
            <span className="text-sm font-bold">
              {at('critical_banner')}: <span className="tabular-nums">{criticalCount}</span>
            </span>
          </div>
          <Button
            size="sm"
            variant={severityFilter === 'critical' ? 'default' : 'outline'}
            className={severityFilter === 'critical' ? 'bg-red-600 hover:bg-red-700 text-white' : 'border-red-300 text-red-700 hover:bg-red-100'}
            onClick={() => setSeverityFilter((s) => (s === 'critical' ? '' : 'critical'))}
          >
            {at('only_critical')}
          </Button>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white rounded-2xl shadow-sm p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Calendar className="w-4 h-4 text-slate-400" />
          <div className="flex flex-wrap rounded-lg border border-slate-200 overflow-hidden text-xs font-semibold">
            {['today', 'date', 'month', 'range'].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDateMode(m)}
                className={`px-3 py-1.5 ${dateMode === m ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
              >
                {at(`filter_${m}`)}
              </button>
            ))}
          </div>

          {dateMode === 'date' && (
            <input
              type="date"
              value={dateVal}
              onChange={(e) => e.target.value && setDateVal(e.target.value)}
              className="px-2.5 py-1.5 text-xs border rounded-lg bg-slate-50 text-slate-900"
            />
          )}
          {dateMode === 'month' && (
            <input
              type="month"
              value={monthVal}
              onChange={(e) => e.target.value && setMonthVal(e.target.value)}
              className="px-2.5 py-1.5 text-xs border rounded-lg bg-slate-50 text-slate-900"
            />
          )}
          {dateMode === 'range' && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-slate-500">{at('filter_from')}</span>
              <input
                type="date"
                value={fromVal}
                onChange={(e) => e.target.value && setFromVal(e.target.value)}
                className="px-2 py-1 border rounded-lg bg-slate-50 text-slate-900"
              />
              <span className="text-slate-500">{at('filter_to')}</span>
              <input
                type="date"
                value={toVal}
                onChange={(e) => e.target.value && setToVal(e.target.value)}
                className="px-2 py-1 border rounded-lg bg-slate-50 text-slate-900"
              />
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
          <label className="text-xs text-slate-500 space-y-1 block">
            <span className="flex items-center gap-1 font-medium"><User className="w-3.5 h-3.5" /> {at('filter_actor')}</span>
            <select
              value={actorFilter}
              onChange={(e) => setActorFilter(e.target.value)}
              className="w-full h-9 px-2.5 border rounded-lg bg-slate-50 text-slate-900 text-sm"
            >
              <option value="">{at('all_actors')}</option>
              {actors.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>

          <label className="text-xs text-slate-500 space-y-1 block">
            <span className="flex items-center gap-1 font-medium"><Filter className="w-3.5 h-3.5" /> {at('filter_category')}</span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full h-9 px-2.5 border rounded-lg bg-slate-50 text-slate-900 text-sm"
            >
              <option value="">{at('all_categories')}</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{at(`cat_${c}`)}</option>
              ))}
            </select>
          </label>

          <label className="text-xs text-slate-500 space-y-1 block">
            <span className="font-medium">{at('filter_action')}</span>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="w-full h-9 px-2.5 border rounded-lg bg-slate-50 text-slate-900 text-sm"
            >
              <option value="">{at('all_actions')}</option>
              {ACTIONS.map((a) => (
                <option key={a} value={a}>{at(`act_${a}`)}</option>
              ))}
            </select>
          </label>

          <label className="text-xs text-slate-500 space-y-1 block">
            <span className="font-medium">{at('filter_severity')}</span>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="w-full h-9 px-2.5 border rounded-lg bg-slate-50 text-slate-900 text-sm"
            >
              <option value="">{at('all_severities')}</option>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>{at(`sev_${s}`)}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="text-xs text-slate-500 pt-1">
          {at('total_events')}: <span className="font-bold text-slate-800 tabular-nums">{rows.length}</span>
        </div>
      </div>

      {/* Results */}
      {missingSql ? (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-center text-amber-900 text-sm font-medium">
          {at('need_sql')}
        </div>
      ) : loading ? (
        <div className="bg-white rounded-2xl p-12 flex justify-center shadow-sm">
          <Loader2 className="w-7 h-7 animate-spin text-orange-500" />
        </div>
      ) : rows.length === 0 ? (
        <div className="bg-white rounded-2xl p-10 text-center text-slate-500 text-sm shadow-sm">
          {at('empty')}
        </div>
      ) : (
        <div className="space-y-2.5">
          {rows.map((r) => {
            const st = SEV_STYLE[r.severity] || SEV_STYLE.info;
            const SevIcon = st.icon;
            const beforeText = formatStateSummary(r.before_data, at);
            const afterText = formatStateSummary(r.after_data, at);

            return (
              <div key={r.id} className={`rounded-2xl border p-4 shadow-sm transition-colors ${st.card}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-3 min-w-0">
                    <SevIcon className={`w-5 h-5 mt-0.5 shrink-0 ${st.iconColor}`} />
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${st.badge}`}>
                          {at(`sev_${r.severity}`, r.severity)}
                        </span>
                        <span className="font-bold text-slate-900 text-sm">
                          {at(`act_${r.action}`, r.action)}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                          {at(`cat_${r.category}`, r.category)}
                        </span>
                        {r.target_label && (
                          <span className="text-xs font-semibold text-slate-800 break-words">
                            · {r.target_label}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                        <span>
                          {at('by')}: <strong className="text-slate-900">{r.actor_name}</strong>{' '}
                          <span className="text-slate-500">({at(`role_${r.actor_role}`, r.actor_role)})</span>
                        </span>
                        {r.amount != null && (
                          <span>
                            {at('amount')}: <strong className="text-slate-900 tabular-nums">{money(r.amount)}</strong>
                          </span>
                        )}
                      </div>

                      {(beforeText || afterText) && (
                        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                          {beforeText && (
                            <span className="px-2 py-1 rounded-lg bg-white/90 border border-slate-200 text-slate-700">
                              <strong className="text-slate-500">{at('before')}:</strong> {beforeText}
                            </span>
                          )}
                          {beforeText && afterText && <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                          {afterText && (
                            <span className="px-2 py-1 rounded-lg bg-white/90 border border-slate-200 text-slate-900 font-medium">
                              <strong className="text-slate-500">{at('after')}:</strong> {afterText}
                            </span>
                          )}
                        </div>
                      )}

                      {r.reason && (
                        <p className="text-xs text-slate-700 italic pt-0.5 break-words">
                          <strong className="not-italic text-slate-500">{at('reason')}:</strong> “{r.reason}”
                        </p>
                      )}
                    </div>
                  </div>

                  <span className="text-xs text-slate-500 font-mono shrink-0">
                    {formatDateTime(r.created_at)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AdminActivityLog;
