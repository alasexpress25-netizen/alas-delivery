import React, { useEffect, useState, useCallback } from 'react';
import { Lock, Check } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';

const ROLES = [
  { key: 'owner', label: 'Administrador' },
  { key: 'cashier', label: 'Caja' },
  { key: 'kitchen', label: 'Cocina' },
  { key: 'delivery', label: 'Delivery' },
  { key: 'driver', label: 'Conductor' },
];

// Los PIN se guardan hasheados en el servidor: aqui solo se pueden definir o cambiar, nunca leer.
const PinSettings = () => {
  const { toast } = useToast();
  const [status, setStatus] = useState({});
  const [values, setValues] = useState({});
  const [saving, setSaving] = useState(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('staff_pin_status');
    if (error) return;
    setStatus(Object.fromEntries((data || []).map((r) => [r.role, r.is_set])));
  }, []);

  useEffect(() => { load(); }, [load]);

  const save = async (role) => {
    const pin = (values[role] || '').trim();
    if (!/^[0-9]{4,8}$/.test(pin)) {
      toast({ variant: 'destructive', title: 'PIN inválido', description: 'Usa entre 4 y 8 números.' });
      return;
    }
    setSaving(role);
    const { error } = await supabase.rpc('set_staff_pin', { p_role: role, p_pin: pin });
    setSaving(null);
    if (error) {
      toast({ variant: 'destructive', title: 'No se pudo guardar el PIN', description: error.message });
      return;
    }
    setValues((v) => ({ ...v, [role]: '' }));
    toast({ title: 'PIN guardado' });
    load();
  };

  return (
    <div className="space-y-3">
      <label className="text-xs font-semibold text-slate-500 uppercase">PIN de acceso por perfil</label>
      {ROLES.map(({ key, label }) => (
        <div key={key} className="flex items-center gap-2">
          <div className="w-28 text-sm text-slate-700 flex items-center gap-1">
            {status[key] ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Lock className="w-3.5 h-3.5 text-slate-400" />}
            {label}
          </div>
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            maxLength={8}
            value={values[key] || ''}
            onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value.replace(/[^0-9]/g, '') }))}
            placeholder={status[key] ? 'Nuevo PIN (••••)' : 'Sin configurar'}
            className="flex-1 px-3 py-2 rounded-xl text-sm font-mono tracking-widest border border-slate-200 focus:ring-2 focus:ring-blue-100 outline-none"
          />
          <button
            type="button"
            onClick={() => save(key)}
            disabled={saving === key || !values[key]}
            className="px-3 py-2 rounded-xl text-sm bg-blue-600 text-white disabled:opacity-40"
          >
            Guardar
          </button>
        </div>
      ))}
      <p className="text-xs text-slate-400">Cocina, delivery y conductor necesitan PIN para entrar con el QR. Los PIN no se pueden consultar, solo cambiar.</p>
    </div>
  );
};

export default PinSettings;
