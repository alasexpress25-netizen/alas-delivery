import React, { useState, useEffect, useCallback } from 'react';
import { Bike, Pencil, Check, X, Plus, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { PAYOUT_FREQUENCIES, formatDriverPayBadge, formatPayoutFrequency, normalizeDriverPay, parseDecimalInput } from '@/lib/driverPay';

const LABELS = {
  es: {
    title: 'Repartidores',
    none: 'Todavía no hay repartidores cargados.',
    inactive: 'inactivo',
    deactivate: 'Desactivar',
    activate: 'Activar',
    edit: 'Editar',
    save: 'Guardar',
    cancel: 'Cancelar',
    addTitle: 'Agregar repartidor',
    namePh: 'Nombre del repartidor',
    payType: 'Modalidad de pago',
    freqLabel: 'Cada cuántos días cobra',
    salary: 'A sueldo (sin comisión por pedido)',
    fixed: 'Monto fijo por pedido ($)',
    percent: 'Porcentaje por pedido (%)',
    amountPh: 'Monto por envío',
    percentPh: '% del pedido (ej: 10)',
    addBtn: 'Agregar',
    added: 'Repartidor agregado',
    updated: 'Repartidor actualizado',
    errGeneric: 'No se pudo completar la acción',
    errAmount: 'Ingresá un valor mayor a cero.',
    errPercent: 'Ingresá un porcentaje válido entre 0.01 y 100.',
    errMigration: 'Falta ejecutar la migración SQL "driver_commissions_settlements.sql" en Supabase para guardar comisión o frecuencia.',
  },
  pt: {
    title: 'Entregadores',
    none: 'Ainda não há entregadores cadastrados.',
    inactive: 'inativo',
    deactivate: 'Desativar',
    activate: 'Ativar',
    edit: 'Editar',
    save: 'Salvar',
    cancel: 'Cancelar',
    addTitle: 'Adicionar entregador',
    namePh: 'Nome do entregador',
    payType: 'Modalidade de pagamento',
    freqLabel: 'A cada quantos dias recebe',
    salary: 'Salário fixo (sem comissão por pedido)',
    fixed: 'Valor fixo por pedido ($)',
    percent: 'Porcentagem por pedido (%)',
    amountPh: 'Valor por entrega',
    percentPh: '% do pedido (ex: 10)',
    addBtn: 'Adicionar',
    added: 'Entregador adicionado',
    updated: 'Entregador atualizado',
    errGeneric: 'Não foi possível concluir a ação',
    errAmount: 'Informe um valor maior que zero.',
    errPercent: 'Informe uma porcentagem válida entre 0.01 e 100.',
    errMigration: 'Execute a migração SQL "driver_commissions_settlements.sql" no Supabase para salvar comissão ou frequência.',
  },
  en: {
    title: 'Drivers',
    none: 'No drivers added yet.',
    inactive: 'inactive',
    deactivate: 'Deactivate',
    activate: 'Activate',
    edit: 'Edit',
    save: 'Save',
    cancel: 'Cancel',
    addTitle: 'Add driver',
    namePh: 'Driver name',
    payType: 'Pay mode',
    freqLabel: 'Payout cycle',
    salary: 'Salaried (no per-order commission)',
    fixed: 'Fixed amount per order ($)',
    percent: 'Percentage per order (%)',
    amountPh: 'Amount per delivery',
    percentPh: '% of order (e.g. 10)',
    addBtn: 'Add',
    added: 'Driver added',
    updated: 'Driver updated',
    errGeneric: 'The action could not be completed',
    errAmount: 'Enter a value greater than zero.',
    errPercent: 'Enter a valid percentage between 0.01 and 100.',
    errMigration: 'Run the SQL migration "driver_commissions_settlements.sql" in Supabase to save commission or payout cycle.',
  },
};

const isMissingColError = (err) => {
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('pay_type') || msg.includes('commission_value') || msg.includes('payout_frequency_days');
};

const DriversManagerDialog = ({ open, onClose, rid, drivers: initialDrivers, onChanged }) => {
  const { toast } = useToast();
  const { lang } = useSettings();
  const L = LABELS[lang] || LABELS.es;

  const [drivers, setDrivers] = useState(initialDrivers || []);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  // Nuevo repartidor
  const [name, setName] = useState('');
  const [payType, setPayType] = useState('salary');
  const [commVal, setCommVal] = useState('');
  const [freqDays, setFreqDays] = useState(1);

  // Edición inline
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editPayType, setEditPayType] = useState('salary');
  const [editCommVal, setEditCommVal] = useState('');
  const [editFreqDays, setEditFreqDays] = useState(1);

  useEffect(() => {
    if (Array.isArray(initialDrivers)) setDrivers(initialDrivers);
  }, [initialDrivers]);

  const loadDrivers = useCallback(async () => {
    if (!rid) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('delivery_drivers')
      .select('*')
      .eq('restaurant_id', rid)
      .order('created_at');
    setLoading(false);
    if (!error && Array.isArray(data)) setDrivers(data);
  }, [rid]);

  useEffect(() => {
    if (!open) return;
    setName('');
    setPayType('salary');
    setCommVal('');
    setFreqDays(1);
    setEditingId(null);
    loadDrivers();
  }, [open, loadDrivers]);

  const errToast = (err) => {
    const desc = isMissingColError(err) ? L.errMigration : (err?.message || String(err));
    toast({ variant: 'destructive', title: L.errGeneric, description: desc });
  };

  const validateComp = (type, rawVal) => {
    if (type === 'salary') return { ok: true, value: 0 };
    const n = parseDecimalInput(rawVal);
    if (!Number.isFinite(n) || n <= 0) {
      toast({ variant: 'destructive', title: L.errGeneric, description: L.errAmount });
      return { ok: false };
    }
    if (type === 'percent' && n > 100) {
      toast({ variant: 'destructive', title: L.errGeneric, description: L.errPercent });
      return { ok: false };
    }
    return { ok: true, value: Math.round(n * 100) / 100 };
  };

  const addDriver = async () => {
    const n = name.trim();
    if (!n) return;
    const comp = validateComp(payType, commVal);
    if (!comp.ok) return;

    setBusy(true);
    let { error } = await supabase
      .from('delivery_drivers')
      .insert({
        restaurant_id: rid,
        name: n,
        pay_type: payType,
        commission_value: comp.value,
        payout_frequency_days: Number(freqDays) || 1,
      });

    if (error && isMissingColError(error) && payType === 'salary') {
      const retry = await supabase.from('delivery_drivers').insert({ restaurant_id: rid, name: n });
      error = retry.error;
    }
    setBusy(false);
    if (error) return errToast(error);

    setName('');
    setPayType('salary');
    setCommVal('');
    setFreqDays(1);
    toast({ title: L.added });
    await loadDrivers();
    onChanged?.();
  };

  const startEdit = (d) => {
    const cfg = normalizeDriverPay(d);
    setEditingId(d.id);
    setEditName(d.name || '');
    setEditPayType(cfg.mode);
    setEditCommVal(cfg.value > 0 ? String(cfg.value) : '');
    setEditFreqDays(cfg.freqDays || 1);
  };

  const saveEdit = async (d) => {
    const n = editName.trim();
    if (!n) return;
    const comp = validateComp(editPayType, editCommVal);
    if (!comp.ok) return;

    setBusy(true);
    let { error } = await supabase
      .from('delivery_drivers')
      .update({
        name: n,
        pay_type: editPayType,
        commission_value: comp.value,
        payout_frequency_days: Number(editFreqDays) || 1,
      })
      .eq('id', d.id);

    if (error && isMissingColError(error) && editPayType === 'salary' && n !== d.name) {
      const retry = await supabase.from('delivery_drivers').update({ name: n }).eq('id', d.id);
      error = retry.error;
    }
    setBusy(false);
    if (error) return errToast(error);

    setEditingId(null);
    toast({ title: L.updated });
    await loadDrivers();
    onChanged?.();
  };

  const toggleActive = async (d) => {
    setBusy(true);
    const { error } = await supabase
      .from('delivery_drivers')
      .update({ is_active: !d.is_active })
      .eq('id', d.id);
    setBusy(false);
    if (error) return errToast(error);
    await loadDrivers();
    onChanged?.();
  };

  const badgeCls = (d) => {
    const { mode } = normalizeDriverPay(d);
    if (mode === 'salary') return 'bg-slate-100 text-slate-700 border-slate-200';
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose?.(); }}>
      <DialogContent className="sm:max-w-lg bg-white max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-slate-900 flex items-center gap-2">
            <Bike className="w-5 h-5 text-emerald-600" />
            <span>{L.title}</span>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {loading && drivers.length === 0 ? (
            <div className="flex justify-center py-6">
              <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
            </div>
          ) : drivers.length === 0 ? (
            <p className="text-sm text-slate-400">{L.none}</p>
          ) : (
            <div className="space-y-2.5">
              {drivers.map((d) => {
                const isEditing = editingId === d.id;
                return (
                  <div key={d.id} className="border border-slate-200 rounded-xl p-3 space-y-2.5">
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <Input
                          value={editName}
                          maxLength={60}
                          placeholder={L.namePh}
                          onChange={(e) => setEditName(e.target.value)}
                          className="bg-white text-slate-900 h-10"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <select
                            value={editPayType}
                            onChange={(e) => setEditPayType(e.target.value)}
                            className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white"
                          >
                            <option value="salary">{L.salary}</option>
                            <option value="fixed">{L.fixed}</option>
                            <option value="percent">{L.percent}</option>
                          </select>
                          {editPayType !== 'salary' && (
                            <Input
                              type="text"
                              inputMode="decimal"
                              value={editCommVal}
                              placeholder={editPayType === 'percent' ? L.percentPh : L.amountPh}
                              onChange={(e) => setEditCommVal(e.target.value)}
                              className="bg-white text-slate-900 h-10"
                            />
                          )}
                        </div>
                        {editPayType !== 'salary' && (
                          <div>
                            <label className="text-xs font-semibold text-slate-600 block mb-1">{L.freqLabel}</label>
                            <select
                              value={editFreqDays}
                              onChange={(e) => setEditFreqDays(Number(e.target.value))}
                              className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white"
                            >
                              {PAYOUT_FREQUENCIES.map((days) => (
                                <option key={days} value={days}>{formatPayoutFrequency(days, lang)}</option>
                              ))}
                            </select>
                          </div>
                        )}
                        <div className="flex justify-end gap-2">
                          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setEditingId(null)}>
                            <X className="w-4 h-4 mr-1" />{L.cancel}
                          </Button>
                          <Button type="button" size="sm" disabled={busy || !editName.trim()} onClick={() => saveEdit(d)} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                            <Check className="w-4 h-4 mr-1" />{L.save}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-2 flex-wrap">
                          <p className={`font-semibold truncate ${d.is_active ? 'text-slate-900' : 'text-slate-400'}`}>
                            {d.name}{!d.is_active ? ` (${L.inactive})` : ''}
                          </p>
                          <span className={`px-2 py-0.5 text-xs font-semibold rounded-full border ${badgeCls(d)}`}>
                            {formatDriverPayBadge(d, lang)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button size="sm" variant="ghost" className="text-slate-600 hover:text-slate-900 px-2" onClick={() => startEdit(d)} title={L.edit}>
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                          <Button size="sm" variant="ghost" className="text-slate-700" disabled={busy} onClick={() => toggleActive(d)}>
                            {d.is_active ? L.deactivate : L.activate}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Formulario para agregar repartidor */}
          <div className="border-t border-slate-200 pt-4 space-y-2.5">
            <p className="text-xs font-semibold text-slate-700">{L.addTitle}</p>
            <Input
              value={name}
              maxLength={60}
              placeholder={L.namePh}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && payType === 'salary') addDriver(); }}
              className="bg-white text-slate-900 h-11"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={payType}
                onChange={(e) => setPayType(e.target.value)}
                aria-label={L.payType}
                className="w-full h-11 px-3 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white"
              >
                <option value="salary">{L.salary}</option>
                <option value="fixed">{L.fixed}</option>
                <option value="percent">{L.percent}</option>
              </select>
              {payType !== 'salary' && (
                <Input
                  type="text"
                  inputMode="decimal"
                  value={commVal}
                  placeholder={payType === 'percent' ? L.percentPh : L.amountPh}
                  onChange={(e) => setCommVal(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') addDriver(); }}
                  className="bg-white text-slate-900 h-11"
                />
              )}
            </div>
            {payType !== 'salary' && (
              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">{L.freqLabel}</label>
                <select
                  value={freqDays}
                  onChange={(e) => setFreqDays(Number(e.target.value))}
                  aria-label={L.freqLabel}
                  className="w-full h-11 px-3 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white"
                >
                  {PAYOUT_FREQUENCIES.map((days) => (
                    <option key={days} value={days}>{formatPayoutFrequency(days, lang)}</option>
                  ))}
                </select>
              </div>
            )}
            <Button
              type="button"
              disabled={busy || !name.trim()}
              onClick={addDriver}
              className="w-full bg-slate-800 hover:bg-slate-900 text-white h-11"
            >
              <Plus className="w-4 h-4 mr-1.5" />{L.addBtn}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default DriversManagerDialog;
