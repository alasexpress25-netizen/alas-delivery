import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { Calendar as CalendarIcon, DollarSign, Search, ChevronDown, ChevronRight } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import { useSalonT } from '@/lib/salonI18n';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';

// El canal sale del propio pago (una sola tabla, sin duplicados): MOSTRADOR = venta rapida, DELIVERY/RETIRO = pedidos a domicilio o para retirar, el resto = mesas del salon.
const channelOf = (p) => {
  const n = String(p.table_number || '').toUpperCase();
  if (n === 'MOSTRADOR') return 'counter';
  if (n === 'DELIVERY' || n === 'RETIRO') return 'delivery';
  return 'salon';
};
const CHANNELS = ['salon', 'delivery', 'counter'];
const CH_COLOR = { salon: 'bg-amber-500', delivery: 'bg-sky-600', counter: 'bg-violet-600' };

const AdminCashbox = ({ restaurant }) => {
  const st = useSalonT();
  const [channel, setChannel] = useState('all');
  const { t, formatTime, getCurrentDateLocal, getDateRangeForDay } = useSettings();
  const [payments, setPayments] = useState([]);
  const [selectedDate, setSelectedDate] = useState(() => getCurrentDateLocal());
  const [totals, setTotals] = useState({ total: 0, count: 0 });
  const [expandedPayment, setExpandedPayment] = useState(null);

  useEffect(() => {
    if(restaurant) fetchHistory();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, restaurant]);

  // Fase 7.2: los cobros nuevos aparecen solos y se recarga al volver la red o reconectar el canal.
  useReconnectRefresh(() => { if (restaurant) fetchHistory(); });
  useEffect(() => {
    if (!restaurant?.id) return undefined;
    const ch = supabase.channel(`cashbox_payments_${restaurant.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments', filter: `restaurant_id=eq.${restaurant.id}` }, () => fetchHistory())
      .subscribe(reconnectHandler(() => fetchHistory()));
    return () => { supabase.removeChannel(ch); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant?.id, selectedDate]);

  const fetchHistory = async () => {
    if (!restaurant) return;
    
    // Get date range for selected date in the configured timezone
    const { start, end } = getDateRangeForDay(selectedDate);

    const { data } = await supabase
      .from('payments')
      .select('*, payment_methods(name)')
      .eq('restaurant_id', restaurant.id) 
      .gte('created_at', start)
      .lte('created_at', end)
      .order('created_at', { ascending: false });

    if (data) {
      setPayments(data);
      const sum = data.reduce((acc, curr) => acc + Number(curr.final_amount || 0), 0);
      setTotals({ total: sum, count: data.length });
    }
  };

  const byChannel = CHANNELS.map((c) => {
    const list = payments.filter((p) => channelOf(p) === c);
    return { key: c, count: list.length, total: list.reduce((a, p) => a + Number(p.final_amount || 0), 0) };
  });
  const visible = channel === 'all' ? payments : payments.filter((p) => channelOf(p) === channel);
  const byMethod = Object.values(visible.reduce((acc, p) => {
    const name = p.payment_methods?.name || 'Unknown';
    acc[name] = acc[name] || { name, count: 0, total: 0 };
    acc[name].count += 1; acc[name].total += Number(p.final_amount || 0);
    return acc;
  }, {})).sort((a, b) => b.total - a.total);
  const shownTotal = visible.reduce((a, p) => a + Number(p.final_amount || 0), 0);

  return (
    <div className="space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-end gap-4 bg-white p-6 rounded-2xl shadow-sm">
            <div>
                <h2 className="text-xl font-bold text-slate-900">{t('cashbox_history')}</h2>
                <p className="text-slate-500">{t('check_daily_income')}</p>
            </div>
            <div className="flex items-center gap-2">
                <CalendarIcon className="w-5 h-5 text-slate-400" />
                <input 
                    type="date" 
                    value={selectedDate} 
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="px-4 py-2 border rounded-lg bg-slate-50 text-slate-900"
                />
            </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
             <div className="bg-green-600 text-white p-6 rounded-2xl shadow-lg overflow-hidden">
                 <p className="opacity-80 text-sm">{t('total_collected')}</p>
                 <p className="text-xl sm:text-2xl md:text-3xl font-bold truncate">${totals.total.toFixed(2)}</p>
             </div>
             <div className="bg-blue-600 text-white p-6 rounded-2xl shadow-lg overflow-hidden">
                 <p className="opacity-80 text-sm">{t('transactions')}</p>
                 <p className="text-xl sm:text-2xl md:text-3xl font-bold truncate">{totals.count}</p>
             </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {byChannel.map((c) => (
            <button key={c.key} onClick={() => setChannel(channel === c.key ? 'all' : c.key)}
              className={`text-left rounded-2xl p-4 text-white shadow ${CH_COLOR[c.key]} ${channel !== 'all' && channel !== c.key ? 'opacity-40' : ''}`}>
              <p className="text-sm opacity-90">{st(`ch_${c.key}`)}</p>
              <p className="text-2xl font-bold truncate">${c.total.toFixed(2)}</p>
              <p className="text-xs opacity-80">{c.count} {t('transactions')}</p>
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
                            onClick={() => setExpandedPayment(expandedPayment === pay.id ? null : pay.id)}
                          >
                            <div className="col-span-2 text-slate-500 flex items-center gap-1">
                                {pay.items && pay.items.length > 0 && (
                                  expandedPayment === pay.id 
                                    ? <ChevronDown className="w-4 h-4 text-blue-500" />
                                    : <ChevronRight className="w-4 h-4 text-slate-400" />
                                )}
                                {formatTime(pay.created_at)}
                            </div>
                            <div className="col-span-2 font-bold text-slate-900">{channelOf(pay) === 'salon' ? `${t('table_number')} ${pay.table_number}` : st(`ch_${channelOf(pay)}`)}</div>
                            <div className="col-span-3 text-slate-600 truncate">{pay.group_name}</div>
                            <div className="col-span-3">
                                <span className="bg-slate-100 px-2 py-1 rounded text-xs font-medium text-slate-600">
                                    {pay.payment_methods?.name || 'Unknown'}
                                </span>
                            </div>
                            <div className="col-span-2 text-right font-bold text-green-600">
                                ${Number(pay.final_amount || 0).toFixed(2)}
                            </div>
                          </div>
                          
                          {/* Expandable Items Detail */}
                          {expandedPayment === pay.id && pay.items && pay.items.length > 0 && (
                            <div className="bg-slate-50 px-4 py-3 border-t border-slate-200">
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
                            </div>
                          )}
                        </div>
                    ))
                )}
            </div>
        </div>
    </div>
  );
};

export default AdminCashbox;