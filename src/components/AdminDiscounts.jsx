import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { Save, Percent, CreditCard, DollarSign, Smartphone, ArrowLeftRight, RotateCcw } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';

const AdminDiscounts = ({ restaurant }) => {
  const { toast } = useToast();
  const { t } = useSettings();
  const [methods, setMethods] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if(restaurant) fetchMethods();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant]);

  const fetchMethods = async () => {
    if (!restaurant) return;

    let { data } = await supabase
      .from('payment_methods')
      .select('*')
      .eq('restaurant_id', restaurant.id) // Filter by Restaurant
      .eq('is_active', true)
      .order('name');
    
    // Auto-seed if empty - check for existing records to prevent duplicates
    if (!data || data.length === 0) {
        const defaultNames = ['Efectivo', 'Tarjeta Débito', 'Tarjeta Crédito', 'Transferencia', 'Mercado Pago'];
        
        // Check if any default payment methods already exist for this restaurant
        const { data: existing } = await supabase
            .from('payment_methods')
            .select('name')
            .eq('restaurant_id', restaurant.id)
            .in('name', defaultNames);
        
        // Only insert methods that don't exist yet
        const existingNames = new Set((existing || []).map(m => m.name));
        const defaults = [
            { name: 'Efectivo', modifier_type: 'none', modifier_value: 0, is_active: true, restaurant_id: restaurant.id },
            { name: 'Tarjeta Débito', modifier_type: 'none', modifier_value: 0, is_active: true, restaurant_id: restaurant.id },
            { name: 'Tarjeta Crédito', modifier_type: 'none', modifier_value: 0, is_active: true, restaurant_id: restaurant.id },
            { name: 'Transferencia', modifier_type: 'none', modifier_value: 0, is_active: true, restaurant_id: restaurant.id },
            { name: 'Mercado Pago', modifier_type: 'none', modifier_value: 0, is_active: true, restaurant_id: restaurant.id },
        ].filter(method => !existingNames.has(method.name));
        
        if (defaults.length > 0) {
            const { error } = await supabase.from('payment_methods').insert(defaults);
            if (error) {
                console.error("Auto-seed error", error);
            }
        }
        
        fetchMethods(); // Retry fetch after seed check
        return;
    }

    if (data) {
        // Deduplicate by name just in case DB has duplicates
        const unique = [];
        const map = new Map();
        for (const item of data) {
            if(!map.has(item.name)){
                map.set(item.name, true);
                unique.push(item);
            }
        }
        setMethods(unique);
    }
  };

  const saveChanges = async (id, currentVal) => {
    setLoading(true);
    
    // Logic: If value < 0 -> 'discount'. If value > 0 -> 'tax'. If 0 -> 'none'.
    let type = 'none';
    if (currentVal < 0) type = 'discount';
    if (currentVal > 0) type = 'tax';

    const cleanValue = Math.abs(currentVal);

    try {
        await supabase.from('payment_methods').update({
            modifier_value: cleanValue,
            modifier_type: type
        }).eq('id', id);
        
        toast({ title: t('save') });
        await fetchMethods(); 
    } catch (e) {
        toast({ variant: "destructive", title: t('error'), description: e.message });
    } finally {
        setLoading(false);
    }
  };

  const updateLocalValue = (id, val) => {
      setMethods(prev => prev.map(m => {
          if (m.id === id) {
             return { ...m, _tempValue: val };
          }
          return m;
      }));
  };

  return (
    <div className="bg-white p-6 rounded-2xl shadow-sm max-w-4xl mx-auto">
      <div className="mb-6 border-b pb-4">
        <h2 className="text-xl font-bold flex items-center gap-2 text-slate-900">
            <Percent className="w-6 h-6 text-blue-600" /> {t('payment_config')}
        </h2>
        <p className="text-slate-500 text-sm mt-1">
            {t('config_desc')}
        </p>
      </div>

      <div className="space-y-4">
        {methods.map(method => {
            let displayVal = 0;
            if (method._tempValue !== undefined) {
                displayVal = method._tempValue;
            } else {
                displayVal = method.modifier_type === 'discount' ? -method.modifier_value : method.modifier_value;
            }
            
            return (
                <div key={method.id} className="flex flex-col sm:flex-row items-center gap-4 p-4 border border-slate-100 rounded-xl bg-slate-50 hover:bg-white transition-colors shadow-sm">
                    <div className="w-12 h-12 rounded-full bg-white flex items-center justify-center shadow-sm border border-slate-100 shrink-0">
                        {method.name.includes('Efectivo') && <DollarSign className="w-6 h-6 text-green-600"/>}
                        {method.name.includes('Tarjeta') && <CreditCard className="w-6 h-6 text-blue-600"/>}
                        {method.name.includes('Transferencia') && <ArrowLeftRight className="w-6 h-6 text-purple-600"/>}
                        {method.name.includes('Mercado') && <Smartphone className="w-6 h-6 text-sky-500"/>}
                    </div>
                    
                    <div className="flex-1 text-center sm:text-left">
                        <h3 className="font-bold text-slate-900">{method.name}</h3>
                        <p className="text-xs text-slate-400">
                            {method.modifier_type === 'discount' ? t('discount') : method.modifier_type === 'tax' ? t('surcharge') : t('no_adjustment')}
                        </p>
                    </div>

                    <div className="flex items-center gap-2 bg-white p-1 rounded-lg border border-slate-200">
                        <span className="text-xs font-bold text-slate-400 pl-2">%</span>
                        <input 
                            type="number"
                            value={displayVal}
                            onChange={(e) => updateLocalValue(method.id, parseFloat(e.target.value) || 0)}
                            className={`w-24 px-2 py-1.5 rounded-md text-center font-bold outline-none ${displayVal < 0 ? 'text-green-600' : displayVal > 0 ? 'text-red-600' : 'text-slate-900'}`}
                            placeholder="0"
                        />
                    </div>

                    <Button 
                        onClick={() => saveChanges(method.id, displayVal)} 
                        disabled={loading}
                        size="sm"
                        className={`min-w-[100px] ${displayVal !== (method.modifier_type === 'discount' ? -method.modifier_value : method.modifier_value) ? 'bg-blue-600 animate-pulse text-white' : 'bg-slate-800 text-white'}`}
                    >
                        <Save className="w-4 h-4 mr-2" /> {t('save')}
                    </Button>
                </div>
            )
        })}
        {methods.length === 0 && (
            <div className="text-center py-10 text-slate-400">
                <RotateCcw className="w-8 h-8 mx-auto mb-2 animate-spin" />
                <p>{t('initializing_methods')}</p>
            </div>
        )}
      </div>
    </div>
  );
};

export default AdminDiscounts;