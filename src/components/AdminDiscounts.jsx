import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { Save, Percent, CreditCard, DollarSign, Smartphone, ArrowLeftRight, RotateCcw, Plus, Trash2, Tag } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';

const AdminDiscounts = ({ restaurant }) => {
  const { toast } = useToast();
  const { t } = useSettings();
  const [methods, setMethods] = useState([]);
  const [loading, setLoading] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPercent, setNewPercent] = useState('0');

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
        const { error } = await supabase.from('payment_methods').update({
            modifier_value: cleanValue,
            modifier_type: type
        }).eq('id', id);
        if (error) throw error;
        
        toast({ title: t('save') });
        await fetchMethods(); 
    } catch (e) {
        toast({ variant: "destructive", title: t('error'), description: e.message });
    } finally {
        setLoading(false);
    }
  };

  const handleAddItem = async (e) => {
    e.preventDefault();
    const cleanName = newName.trim();
    if (!cleanName || !restaurant?.id) return;

    const val = parseFloat(newPercent) || 0;
    const type = val < 0 ? 'discount' : val > 0 ? 'tax' : 'none';
    const cleanValue = Math.abs(val);

    setLoading(true);
    try {
      const { data: existing } = await supabase
        .from('payment_methods')
        .select('id')
        .eq('restaurant_id', restaurant.id)
        .ilike('name', cleanName)
        .maybeSingle();

      if (existing) {
        const { error } = await supabase
          .from('payment_methods')
          .update({ name: cleanName, modifier_type: type, modifier_value: cleanValue, is_active: true })
          .eq('id', existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('payment_methods')
          .insert({
            restaurant_id: restaurant.id,
            name: cleanName,
            modifier_type: type,
            modifier_value: cleanValue,
            is_active: true,
          });
        if (error) throw error;
      }

      toast({ title: t('item_added') || 'Ítem agregado', description: cleanName });
      setNewName('');
      setNewPercent('0');
      await fetchMethods();
    } catch (err) {
      toast({ variant: "destructive", title: t('error'), description: err.message });
    } finally {
      setLoading(false);
    }
  };

  const handleDeactivate = async (method) => {
    if (!window.confirm(`¿Quitar "${method.name}" de la lista de cobro?`)) return;
    setLoading(true);
    try {
      const { error } = await supabase
        .from('payment_methods')
        .update({ is_active: false })
        .eq('id', method.id);
      if (error) throw error;
      toast({ title: t('item_deleted') || 'Ítem quitado', description: method.name });
      await fetchMethods();
    } catch (err) {
      toast({ variant: "destructive", title: t('error'), description: err.message });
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

  const getMethodIcon = (name) => {
    const n = (name || '').toLowerCase();
    if (n.includes('efectivo') || n.includes('dinheiro') || n.includes('cash')) return <DollarSign className="w-5 h-5 text-emerald-600" />;
    if (n.includes('tarjeta') || n.includes('cart') || n.includes('card')) return <CreditCard className="w-5 h-5 text-sky-600" />;
    if (n.includes('transfer')) return <ArrowLeftRight className="w-5 h-5 text-indigo-600" />;
    if (n.includes('mercado') || n.includes('pix') || n.includes('qr')) return <Smartphone className="w-5 h-5 text-orange-600" />;
    return <Tag className="w-5 h-5 text-amber-600" />;
  };

  return (
    <div className="bg-white border border-white/80 p-6 sm:p-8 rounded-3xl surface-satin max-w-4xl mx-auto space-y-6">
      <div className="border-b border-slate-100 pb-5">
        <h2 className="text-xl sm:text-2xl font-extrabold flex items-center gap-2.5 text-slate-900">
            <span className="w-10 h-10 rounded-xl bg-gradient-to-b from-orange-400 to-orange-600 text-white inline-flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_3px_0_#9a3412]">
              <Percent className="w-5 h-5" />
            </span>
            {t('payment_config')}
        </h2>
        <p className="text-slate-500 text-sm mt-2">
            {t('config_desc')}
        </p>
      </div>

      {/* Add new payment method / surcharge / discount item */}
      <form onSubmit={handleAddItem} className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-4 sm:p-5">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">Agregar medio de pago o recargo / descuento</p>
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <div className="flex-1 space-y-1">
            <label className="text-xs font-semibold text-slate-600 block">Nombre del ítem</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ej: Pix, QR, Recargo delivery, Efectivo USD"
              className="w-full h-10 px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 shadow-[inset_0_1px_2px_rgba(15,23,42,0.05)] focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15 outline-none"
              required
            />
          </div>
          <div className="sm:w-36 space-y-1">
            <label className="text-xs font-semibold text-slate-600 block">Ajuste (%)</label>
            <div className="flex items-center h-10 px-3 rounded-xl border border-slate-200 bg-white shadow-[inset_0_1px_2px_rgba(15,23,42,0.05)] focus-within:border-orange-500 focus-within:ring-4 focus-within:ring-orange-500/15">
              <span className="text-xs font-bold text-slate-400 mr-1.5">%</span>
              <input
                type="number"
                step="0.5"
                value={newPercent}
                onChange={(e) => setNewPercent(e.target.value)}
                className="w-full text-center font-mono tabular-nums font-bold text-sm text-slate-900 outline-none bg-transparent"
                placeholder="0"
              />
            </div>
          </div>
          <Button type="submit" disabled={loading || !newName.trim()} className="btn-3d-primary border-0 text-white h-10 px-5 rounded-xl">
            <Plus className="w-4 h-4 mr-1.5" /> {t('add') || 'Agregar'}
          </Button>
        </div>
        <p className="text-[11px] text-slate-400 mt-2">Usá valores positivos (ej. +10) para recargo/sobretaxa, negativos (ej. -10) para descuento, o 0 sin ajuste.</p>
      </form>

      <div className="space-y-3">
        {methods.map(method => {
            let displayVal = 0;
            if (method._tempValue !== undefined) {
                displayVal = method._tempValue;
            } else {
                displayVal = method.modifier_type === 'discount' ? -method.modifier_value : method.modifier_value;
            }
            const originalVal = method.modifier_type === 'discount' ? -method.modifier_value : method.modifier_value;
            const isDirty = displayVal !== originalVal;
            
            return (
                <div key={method.id} className="flex flex-col sm:flex-row items-center gap-4 p-4 border border-slate-200/80 rounded-2xl bg-slate-50/70 hover:bg-white transition-colors shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_8px_-4px_rgba(15,23,42,0.08)]">
                    <div className="w-12 h-12 rounded-2xl bg-white flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_3px_0_#e2e8f0] border border-slate-200/80 shrink-0">
                        {getMethodIcon(method.name)}
                    </div>
                    
                    <div className="flex-1 text-center sm:text-left min-w-0">
                        <h3 className="font-bold text-slate-900 truncate">{method.name}</h3>
                        <p className={`text-xs font-medium mt-0.5 ${method.modifier_type === 'discount' ? 'text-emerald-600' : method.modifier_type === 'tax' ? 'text-rose-600' : 'text-slate-400'}`}>
                            {method.modifier_type === 'discount' ? `${t('discount')} (-${method.modifier_value}%)` : method.modifier_type === 'tax' ? `${t('surcharge')} (+${method.modifier_value}%)` : t('no_adjustment')}
                        </p>
                    </div>

                    <div className="flex items-center gap-2 bg-white px-2.5 py-1.5 rounded-xl border border-slate-200 shadow-[inset_0_1px_2px_rgba(15,23,42,0.05)]">
                        <span className="text-xs font-bold text-slate-400">%</span>
                        <input 
                            type="number"
                            step="0.5"
                            value={displayVal}
                            onChange={(e) => updateLocalValue(method.id, parseFloat(e.target.value) || 0)}
                            className={`w-20 px-1 py-1 rounded-md text-center font-mono tabular-nums font-bold outline-none ${displayVal < 0 ? 'text-emerald-600' : displayVal > 0 ? 'text-rose-600' : 'text-slate-900'}`}
                            placeholder="0"
                        />
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button 
                          onClick={() => saveChanges(method.id, displayVal)} 
                          disabled={loading}
                          size="sm"
                          className={`min-w-[104px] ${isDirty ? 'btn-3d-primary border-0 text-white' : 'btn-3d-dark border-0 text-white'}`}
                      >
                          <Save className="w-4 h-4 mr-1.5" /> {t('save')}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={loading || methods.length <= 1}
                        onClick={() => handleDeactivate(method)}
                        className="text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        title="Quitar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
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