import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, CalendarClock, TrendingUp, TrendingDown, AlertTriangle, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { useFinT } from '@/lib/financeI18n';
import { useInvT } from '@/lib/inventoryI18n';
import { evaluateSchedules } from '@/lib/fixedExpenses';
import { FixedDueStatusBadge } from '@/components/FixedExpenseSchedules';
import { computeDishProfitability, computePeriodWaste, extractCostIncreases } from '@/lib/recipes';

const KEYS = 'title from to month prev last sales manual expenses materials profit margin vs ticket byCat bought sold daily date csv none loading hint error profitabilityTitle noWaste';
const pack = (s) => Object.fromEntries(KEYS.split(' ').map((k, i) => [k, s.split('|')[i]]));
const TXT = {
  es: pack('Contabilidad|Desde|Hasta|Este mes|Mes anterior|Últimos 7 días|Ventas cobradas|Ingresos manuales|Gastos|Materiales e inventario|Ganancia|Margen|vs. período anterior|Ticket promedio|Gastos por categoría|Compras de materiales|Productos más vendidos|Día por día|Fecha|Descargar Excel (CSV)|Sin datos en estas fechas.|Calculando…|Ganancia = ventas + ingresos manuales − gastos − compras de materiales. No cargues una compra del inventario también como gasto, porque se resta dos veces.|No se pudo calcular|Rentabilidad, costos y desperdicio|Sin desperdicio registrado en estas fechas.'),
  pt: pack('Contabilidade|De|Até|Este mês|Mês anterior|Últimos 7 dias|Vendas recebidas|Receitas manuais|Despesas|Materiais e estoque|Lucro|Margem|vs. período anterior|Ticket médio|Despesas por categoria|Compras de materiais|Produtos mais vendidos|Dia a dia|Data|Baixar Excel (CSV)|Sem dados nestas datas.|Calculando…|Lucro = vendas + receitas manuais − despesas − compras de materiais. Não lance uma compra do estoque também como despesa, senão ela é descontada duas vezes.|Não foi possível calcular|Rentabilidade, custos e desperdício|Sem desperdício registrado nestas datas.'),
  en: pack('Accounting|From|To|This month|Last month|Last 7 days|Collected sales|Manual income|Expenses|Materials and inventory|Profit|Margin|vs. previous period|Average ticket|Expenses by category|Material purchases|Best sellers|Day by day|Date|Download Excel (CSV)|No data for these dates.|Calculating…|Profit = sales + manual income − expenses − material purchases. Do not also record an inventory purchase as an expense, or it is subtracted twice.|Could not calculate|Profitability, costs & waste|No waste recorded in this period.'),
};

const money = (n) => `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(2)}`;
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const sum = (list, f) => list.reduce((a, x) => a + Number(f(x) || 0), 0);
const group = (list, key, val) => Object.entries(list.reduce((acc, x) => {
  const k = key(x); acc[k] = (acc[k] || 0) + Number(val(x) || 0); return acc;
}, {})).sort((a, b) => b[1] - a[1]);

// Supabase devuelve como máximo 1000 filas por consulta: se pide por páginas para no cortar los totales.
const fetchAll = async (build) => {
  const rows = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await build().order('id').range(i, i + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
};

const Box = ({ title, rows, format = money, empty }) => (
  <div className="bg-white rounded-2xl shadow-sm p-4">
    <h3 className="font-bold text-slate-700 text-sm mb-2">{title}</h3>
    {rows.length === 0 ? <p className="text-sm text-slate-400">{empty}</p> : rows.map(([k, v]) => (
      <div key={k} className="flex justify-between gap-3 text-sm py-0.5">
        <span className="text-slate-600 truncate">{k}</span><span className="font-medium text-slate-900">{format(v)}</span>
      </div>
    ))}
  </div>
);

const AdminAccounting = ({ restaurant, onOpenExpenses }) => {
  const { lang, getCurrentDateLocal, getDateRangeForDay } = useSettings();
  const T = TXT[lang] || TXT.es;
  const ft = useFinT();
  const it = useInvT();
  const { toast } = useToast();
  const today = getCurrentDateLocal();
  const monthStart = `${today.slice(0, 7)}-01`;
  const [range, setRange] = useState({ from: monthStart, to: today });
  const [data, setData] = useState(null);
  const [recipeMeta, setRecipeMeta] = useState({ menuItems: [], products: [], recipes: [], recentPurchases: [] });
  const [dueAlerts, setDueAlerts] = useState([]);
  const { from, to } = range;

  useEffect(() => {
    if (!restaurant?.id) return undefined;
    let alive = true;
    const sinceFixed = new Date(Date.now() - 430 * 86400000).toISOString().slice(0, 10);
    const loadDue = async () => {
      const [sch, fixPaid] = await Promise.all([
        supabase.from('fixed_expense_schedules').select('*').eq('restaurant_id', restaurant.id).eq('is_active', true),
        supabase.from('cash_expenses').select('id,schedule_id,period_key,expense_date,amount').eq('restaurant_id', restaurant.id)
          .not('schedule_id', 'is', null).gte('expense_date', sinceFixed),
      ]);
      if (!alive || sch.error || fixPaid.error) return;
      const list = evaluateSchedules(sch.data || [], fixPaid.data || [], getCurrentDateLocal())
        .filter((x) => x.status === 'overdue' || x.status === 'due_soon');
      setDueAlerts(list);
    };
    loadDue();
    window.addEventListener('alas:fixed-expenses-changed', loadDue);
    return () => { alive = false; window.removeEventListener('alas:fixed-expenses-changed', loadDue); };
  }, [restaurant?.id, getCurrentDateLocal]);

  useEffect(() => {
    if (!restaurant?.id) return undefined;
    let alive = true;
    const loadRecipeMeta = async () => {
      const sincePurchases = addDays(today, -60);
      const [menuRes, prodRes, recRes, ingRes, purRes] = await Promise.all([
        supabase.from('menu_items').select('id,name,price').eq('restaurant_id', restaurant.id),
        supabase.from('inventory_products').select('id,name,unit_label,cost_price').eq('restaurant_id', restaurant.id),
        supabase.from('recipes').select('id,menu_item_id').eq('restaurant_id', restaurant.id),
        supabase.from('recipe_ingredients').select('id,recipe_id,inventory_product_id,quantity,unit_label,waste_pct,channel_scope,item_kind').eq('restaurant_id', restaurant.id),
        supabase.from('stock_entries').select('id,entry_date,created_at,entry_type,items').eq('restaurant_id', restaurant.id)
          .eq('entry_type', 'purchase').gte('entry_date', sincePurchases).order('entry_date', { ascending: true }),
      ]);
      if (!alive) return;
      const rawRecipes = recRes.error ? [] : (recRes.data || []);
      const rawIngs = ingRes.error ? [] : (ingRes.data || []);
      const ingByRec = new Map();
      rawIngs.forEach((row) => {
        const arr = ingByRec.get(row.recipe_id) || [];
        arr.push(row);
        ingByRec.set(row.recipe_id, arr);
      });
      setRecipeMeta({
        menuItems: menuRes.data || [],
        products: prodRes.data || [],
        recipes: rawRecipes.map((r) => ({ ...r, ingredients: ingByRec.get(r.id) || [] })),
        recentPurchases: purRes.data || [],
      });
    };
    loadRecipeMeta();
    return () => { alive = false; };
  }, [restaurant?.id, today]);

  const load = useCallback(async (d1, d2) => {
    const start = getDateRangeForDay(d1).start;
    const end = getDateRangeForDay(d2).end;
    const q = (table, cols) => supabase.from(table).select(cols).eq('restaurant_id', restaurant.id);
    const [pay, inc, exp, stockEntries] = await Promise.all([
      fetchAll(() => q('payments', 'id,created_at,table_number,final_amount,status,items').gte('created_at', start).lte('created_at', end)),
      fetchAll(() => q('cash_incomes', 'id,occurred_at,amount').gte('occurred_at', start).lte('occurred_at', end)),
      fetchAll(() => q('cash_expenses', 'id,expense_date,amount,category').gte('expense_date', d1).lte('expense_date', d2)),
      fetchAll(() => q('stock_entries', 'id,entry_date,created_at,entry_type,total_cost,items').in('entry_type', ['purchase', 'withdrawal', 'adjustment_out', 'recipe_sale']).gte('entry_date', d1).lte('entry_date', d2)),
    ]);
    const buy = stockEntries.filter((e) => e.entry_type === 'purchase');
    const paid = pay.filter((p) => (p.status || 'paid') === 'paid');
    const t = {
      sales: sum(paid, (p) => p.final_amount), manual: sum(inc, (x) => x.amount),
      expenses: sum(exp, (x) => x.amount), materials: sum(buy, (x) => x.total_cost),
    };
    t.profit = t.sales + t.manual - t.expenses - t.materials;
    return { paid, inc, exp, buy, stockEntries, t };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant?.id]);

  useEffect(() => {
    if (!restaurant?.id || from > to) return undefined;
    let alive = true;
    setData(null);
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
    Promise.all([load(from, to), load(addDays(from, -days), addDays(from, -1))])
      .then(([cur, prev]) => alive && setData({ ...cur, prev: prev.t }))
      .catch((e) => alive && toast({ variant: 'destructive', title: T.error, description: e.message }));
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, load]);

  const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: restaurant?.timezone || undefined });
  const localDay = (iso) => dayFmt.format(new Date(iso));
  const days = {};
  const add = (d, k, v) => { days[d] = days[d] || { sales: 0, manual: 0, expenses: 0, materials: 0 }; days[d][k] += Number(v || 0); };
  data?.paid.forEach((p) => add(localDay(p.created_at), 'sales', p.final_amount));
  data?.inc.forEach((x) => add(localDay(x.occurred_at), 'manual', x.amount));
  data?.exp.forEach((x) => add(x.expense_date, 'expenses', x.amount));
  data?.buy.forEach((x) => add(x.entry_date, 'materials', x.total_cost));
  const daily = Object.keys(days).sort().map((d) => ({ d, ...days[d], profit: days[d].sales + days[d].manual - days[d].expenses - days[d].materials }));
  const COLS = ['sales', 'manual', 'expenses', 'materials', 'profit'];

  const downloadCsv = () => {
    // Punto y coma y coma decimal: así Excel en español o portugués lo abre en columnas.
    const n = (v) => v.toFixed(2).replace('.', ',');
    const rows = [[T.date, ...COLS.map((c) => T[c])], ...daily.map((r) => [r.d, ...COLS.map((c) => n(r[c]))]), ['Total', ...COLS.map((c) => n(data.t[c]))]];
    const url = URL.createObjectURL(new Blob([`\ufeff${rows.map((r) => r.join(';')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${T.title}_${from}_${to}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const prevMonthEnd = addDays(monthStart, -1);
  const presets = [[T.month, monthStart, today], [T.prev, `${prevMonthEnd.slice(0, 7)}-01`, prevMonthEnd], [T.last, addDays(today, -6), today]];
  const income = data ? data.t.sales + data.t.manual : 0;

  const wasteSummary = useMemo(
    () => computePeriodWaste(data?.stockEntries || []),
    [data?.stockEntries]
  );

  const costAlerts = useMemo(() => {
    const src = recipeMeta.recentPurchases.length ? recipeMeta.recentPurchases : (data?.buy || []);
    return extractCostIncreases(src, recipeMeta.recipes, recipeMeta.menuItems).slice(0, 5);
  }, [recipeMeta, data?.buy]);

  const profitRanking = useMemo(
    () => computeDishProfitability(data?.paid || [], recipeMeta.menuItems, recipeMeta.recipes, recipeMeta.products),
    [data?.paid, recipeMeta]
  );

  return (
    <div className="space-y-4">
      <div className="bg-white p-4 rounded-2xl shadow-sm space-y-3">
        <h2 className="text-xl font-bold text-slate-900">{T.title}</h2>
        <div className="flex flex-wrap items-end gap-2">
          {presets.map(([label, a, b]) => (
            <Button key={label} size="sm" onClick={() => setRange({ from: a, to: b })}
              className={from === a && to === b ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}>{label}</Button>
          ))}
          {['from', 'to'].map((k) => (
            <label key={k} className="text-xs text-slate-500">{T[k]}
              <input type="date" value={range[k]} min={k === 'to' ? from : undefined} max={k === 'from' ? to : undefined}
                onChange={(e) => e.target.value && setRange((r) => ({ ...r, [k]: e.target.value }))}
                className="block px-3 py-1.5 border rounded-lg bg-slate-50 text-slate-900 text-sm" />
            </label>
          ))}
        </div>
      </div>

      {dueAlerts.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-amber-950 text-sm flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-amber-700" />
              {ft('fx_alert_banner')} ({dueAlerts.length})
            </h3>
            {onOpenExpenses && (
              <Button size="sm" onClick={onOpenExpenses} className="bg-amber-700 hover:bg-amber-800 text-white">
                {ft('fx_go_expenses')}
              </Button>
            )}
          </div>
          <div className="divide-y divide-amber-200/70">
            {dueAlerts.map((item) => (
              <div key={item.schedule.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-semibold text-slate-900 truncate">{item.schedule.title}</span>
                  <FixedDueStatusBadge item={item} ft={ft} />
                </div>
                {Number(item.schedule.amount || 0) > 0 && (
                  <span className="font-bold text-slate-900 tabular-nums">{money(item.schedule.amount)}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {!data ? <p className="bg-white rounded-2xl p-6 text-slate-500">{T.loading}</p> : (<>
        <div className={`rounded-2xl p-5 text-white ${data.t.profit >= 0 ? 'bg-green-700' : 'bg-red-700'}`}>
          <p className="text-sm opacity-80">{T.profit}</p>
          <p className="text-3xl font-bold">{money(data.t.profit)}</p>
          <p className="text-sm opacity-90">
            {income > 0 && `${T.margin}: ${((data.t.profit / income) * 100).toFixed(1)}%. `}
            {T.vs}: {money(data.t.profit - data.prev.profit)}
          </p>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[...COLS.slice(0, 4).map((c) => [c, data.t[c]]), ['ticket', data.paid.length ? data.t.sales / data.paid.length : 0]].map(([c, v]) => (
            <div key={c} className="bg-white rounded-2xl shadow-sm p-4">
              <p className="text-xs text-slate-500">{T[c]}</p>
              <p className="text-lg font-bold text-slate-900">{money(v)}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-slate-500 bg-white rounded-xl p-3">{T.hint}</p>
        <div className="grid md:grid-cols-3 gap-3">
          <Box title={T.byCat} empty={T.none} rows={group(data.exp, (x) => ft(`cat_${x.category}`), (x) => x.amount)} />
          <Box title={T.bought} empty={T.none} rows={group(data.buy.flatMap((e) => e.items || []), (i) => i.name, (i) => i.qty * (i.unit_cost || 0))} />
          <Box title={T.sold} empty={T.none} format={(v) => v} rows={group(data.paid.flatMap((p) => p.items || []), (i) => i.name || '-', (i) => i.qty || i.quantity).slice(0, 10)} />
        </div>

        {/* Fase 8: Rentabilidad, subas de costo y desperdicio */}
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-slate-700 px-1">{T.profitabilityTitle}</h3>

          <div className="grid md:grid-cols-2 gap-3">
            {/* Desperdicio y mermas */}
            <div className="bg-white rounded-2xl shadow-sm p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-bold text-slate-700 text-sm flex items-center gap-1.5">
                  <Trash2 className="w-4 h-4 text-rose-600" />
                  {it('waste_card_title')}
                </h4>
                <span className={`text-sm font-bold tabular-nums ${wasteSummary.totalWaste > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                  {money(wasteSummary.totalWaste)}
                </span>
              </div>
              {wasteSummary.totalWaste <= 0 ? (
                <p className="text-sm text-slate-400">{T.noWaste}</p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="bg-slate-50 rounded-xl p-2.5">
                      <p className="text-slate-500">{it('waste_manual')}</p>
                      <p className="font-bold text-slate-900 text-sm tabular-nums">{money(wasteSummary.manualWaste)}</p>
                    </div>
                    <div className="bg-slate-50 rounded-xl p-2.5">
                      <p className="text-slate-500">{it('waste_prep')}</p>
                      <p className="font-bold text-slate-900 text-sm tabular-nums">{money(wasteSummary.recipePrepWaste)}</p>
                    </div>
                  </div>
                  {wasteSummary.topWasteProducts.length > 0 && (
                    <div className="pt-1 border-t border-slate-100 space-y-1">
                      {wasteSummary.topWasteProducts.map(([name, val]) => (
                        <div key={name} className="flex justify-between text-xs">
                          <span className="text-slate-600 truncate">{name}</span>
                          <span className="font-semibold text-slate-800 tabular-nums">{money(val)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Subas de costo recientes */}
            <div className="bg-white rounded-2xl shadow-sm p-4 space-y-2.5">
              <h4 className="font-bold text-slate-700 text-sm flex items-center gap-1.5">
                <AlertTriangle className={`w-4 h-4 ${costAlerts.length > 0 ? 'text-amber-600' : 'text-slate-400'}`} />
                {it('cost_alerts_title')}
              </h4>
              {costAlerts.length === 0 ? (
                <p className="text-sm text-slate-400">{it('cost_alerts_empty')}</p>
              ) : (
                <div className="space-y-2">
                  {costAlerts.map((a) => (
                    <div key={a.productId} className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 truncate">{a.name}</span>
                        <span className="font-bold text-amber-800 shrink-0 tabular-nums">+{a.pct.toFixed(1)}%</span>
                      </div>
                      <p className="text-slate-600 mt-0.5 tabular-nums">
                        {it('cost_rose_from')} {money(a.prevCost)} {it('cost_rose_to')} {money(a.newCost)}
                        {a.unit ? ` / ${a.unit}` : ''}
                      </p>
                      {a.dishes.length > 0 && (
                        <p className="text-amber-900 mt-0.5 truncate">
                          {it('affects_dishes')}: {a.dishes.map((d) => d.name).join(', ')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            {/* Top platos más rentables */}
            <div className="bg-white rounded-2xl shadow-sm p-4 space-y-2">
              <h4 className="font-bold text-slate-700 text-sm flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-emerald-600" />
                {it('top_profitable')}
              </h4>
              {profitRanking.mostProfitable.length === 0 ? (
                <p className="text-sm text-slate-400">{it('no_profit_data')}</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {profitRanking.mostProfitable.map((r) => (
                    <div key={r.id} className="py-1.5 flex items-center justify-between gap-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">{r.name}</p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {r.units} {it('sold_units')} · {it('dish_cost')}: {money(r.cost)}
                        </p>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <p className="font-bold text-emerald-700">{money(r.profit)}</p>
                        <p className="text-xs text-slate-500">{r.marginPct.toFixed(1)}%</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Platos menos rentables */}
            <div className="bg-white rounded-2xl shadow-sm p-4 space-y-2">
              <h4 className="font-bold text-slate-700 text-sm flex items-center gap-1.5">
                <TrendingDown className="w-4 h-4 text-rose-600" />
                {it('least_profitable')}
              </h4>
              {profitRanking.leastProfitable.length === 0 ? (
                <p className="text-sm text-slate-400">{it('no_profit_data')}</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {profitRanking.leastProfitable.map((r) => (
                    <div key={r.id} className="py-1.5 flex items-center justify-between gap-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">{r.name}</p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {r.units} {it('sold_units')} · {it('dish_cost')}: {money(r.cost)}
                        </p>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <p className={`font-bold ${r.marginPct < 30 ? 'text-rose-600' : 'text-slate-900'}`}>
                          {r.marginPct.toFixed(1)}%
                        </p>
                        <p className="text-xs text-slate-500">{money(r.profit)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="bg-white rounded-2xl shadow-sm p-4">
          <div className="flex justify-between items-center mb-2">
            <h3 className="font-bold text-slate-700 text-sm">{T.daily}</h3>
            <Button size="sm" onClick={downloadCsv} disabled={!daily.length} className="bg-slate-900 text-white"><Download className="w-4 h-4 mr-1" />{T.csv}</Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-slate-800 whitespace-nowrap">
              <thead><tr className="text-slate-500 text-right"><th className="text-left py-1">{T.date}</th>{COLS.map((c) => <th key={c} className="pl-3">{T[c]}</th>)}</tr></thead>
              <tbody>{daily.map((r) => (
                <tr key={r.d} className="border-t border-slate-100 text-right"><td className="text-left py-1">{r.d.split('-').reverse().join('/')}</td>
                  {COLS.map((c) => <td key={c} className={`pl-3 ${c === 'profit' && r[c] < 0 ? 'text-red-600' : ''}`}>{money(r[c])}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      </>)}
    </div>
  );
};

export default AdminAccounting;
