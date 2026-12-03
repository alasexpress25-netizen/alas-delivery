import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { Calendar as CalendarIcon, DollarSign, Search, ChevronDown, ChevronRight } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';

const AdminCashbox = ({ restaurant }) => {
  const { t, formatTime, getCurrentDateLocal, getDateRangeForDay } = useSettings();
  const [payments, setPayments] = useState([]);
  const [selectedDate, setSelectedDate] = useState(() => getCurrentDateLocal());
  const [totals, setTotals] = useState({ total: 0, count: 0 });
  const [expandedPayment, setExpandedPayment] = useState(null);

  useEffect(() => {
    if(restaurant) fetchHistory();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, restaurant]);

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
      const sum = data.reduce((acc, curr) => acc + curr.final_amount, 0);
      setTotals({ total: sum, count: data.length });
    }
  };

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

        <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-100 font-bold text-slate-700 grid grid-cols-12 gap-2 text-sm">
                <div className="col-span-2">{t('time')}</div>
                <div className="col-span-2">{t('table_number')}</div>
                <div className="col-span-3">{t('group')}</div>
                <div className="col-span-3">{t('method')}</div>
                <div className="col-span-2 text-right">{t('amount')}</div>
            </div>
            <div className="divide-y divide-slate-100">
                {payments.length === 0 ? (
                    <div className="p-8 text-center text-slate-400">{t('no_movements')}</div>
                ) : (
                    payments.map(pay => (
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
                            <div className="col-span-2 font-bold text-slate-900">{t('table_number')} {pay.table_number}</div>
                            <div className="col-span-3 text-slate-600 truncate">{pay.group_name}</div>
                            <div className="col-span-3">
                                <span className="bg-slate-100 px-2 py-1 rounded text-xs font-medium text-slate-600">
                                    {pay.payment_methods?.name || 'Unknown'}
                                </span>
                            </div>
                            <div className="col-span-2 text-right font-bold text-green-600">
                                ${pay.final_amount.toFixed(2)}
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
                                <span className="text-slate-900">${pay.amount.toFixed(2)}</span>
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