import React, { useEffect, useState, useCallback } from 'react';
import { pinInputProps } from '@/lib/pinInput';
import { Lock, Check } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { useSettings } from '@/contexts/SettingsContext';

const TXT = {
  es: {
    title: 'PIN de acceso por perfil',
    save: 'Guardar',
    newPin: 'Nuevo PIN (••••)',
    notSet: 'Sin configurar',
    hint: 'Cocina, delivery y conductor necesitan PIN para entrar con el QR. Los PIN no se pueden consultar, solo cambiar.',
    invalidTitle: 'PIN inválido',
    invalidDesc: 'Usa entre 4 y 8 números.',
    saveError: 'No se pudo guardar el PIN',
    saved: 'PIN guardado',
    roles: {
      owner: 'Administrador',
      cashier: 'Caja',
      kitchen: 'Cocina',
      delivery: 'Delivery',
      driver: 'Conductor',
    },
  },
  pt: {
    title: 'PIN de acesso por perfil',
    save: 'Salvar',
    newPin: 'Novo PIN (••••)',
    notSet: 'Não configurado',
    hint: 'Cozinha, delivery e motorista precisam de PIN para entrar com o QR. Os PINs não podem ser consultados, apenas alterados.',
    invalidTitle: 'PIN inválido',
    invalidDesc: 'Use entre 4 e 8 números.',
    saveError: 'Não foi possível salvar o PIN',
    saved: 'PIN salvo',
    roles: {
      owner: 'Administrador',
      cashier: 'Caixa',
      kitchen: 'Cozinha',
      delivery: 'Delivery',
      driver: 'Motorista',
    },
  },
  en: {
    title: 'Access PIN by profile',
    save: 'Save',
    newPin: 'New PIN (••••)',
    notSet: 'Not configured',
    hint: 'Kitchen, delivery and driver need a PIN to sign in via QR. PINs cannot be viewed, only changed.',
    invalidTitle: 'Invalid PIN',
    invalidDesc: 'Use between 4 and 8 digits.',
    saveError: 'Could not save PIN',
    saved: 'PIN saved',
    roles: {
      owner: 'Administrator',
      cashier: 'Cashier',
      kitchen: 'Kitchen',
      delivery: 'Delivery',
      driver: 'Driver',
    },
  },
};

const ROLE_KEYS = ['owner', 'cashier', 'kitchen', 'delivery', 'driver'];

// Los PIN se guardan hasheados en el servidor: aqui solo se pueden definir o cambiar, nunca leer.
const PinSettings = () => {
  const { toast } = useToast();
  const { lang } = useSettings();
  const tx = TXT[lang] || TXT.es;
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
      toast({ variant: 'destructive', title: tx.invalidTitle, description: tx.invalidDesc });
      return;
    }
    setSaving(role);
    const { error } = await supabase.rpc('set_staff_pin', { p_role: role, p_pin: pin });
    setSaving(null);
    if (error) {
      toast({ variant: 'destructive', title: tx.saveError, description: error.message });
      return;
    }
    setValues((v) => ({ ...v, [role]: '' }));
    toast({ title: tx.saved });
    load();
  };

  return (
    <div className="space-y-3">
      <label className="text-xs font-semibold text-slate-500 uppercase">{tx.title}</label>
      {ROLE_KEYS.map((key) => (
        <div key={key} className="flex items-center gap-2">
          <div className="w-28 text-sm text-slate-700 flex items-center gap-1">
            {status[key] ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Lock className="w-3.5 h-3.5 text-slate-400" />}
            {tx.roles[key]}
          </div>
          <input
            {...pinInputProps(`staff-pin-${key}`)}
            maxLength={8}
            value={values[key] || ''}
            onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value.replace(/[^0-9]/g, '') }))}
            placeholder={status[key] ? tx.newPin : tx.notSet}
            className="flex-1 px-3 py-2 rounded-xl text-sm font-mono tracking-widest border border-slate-200 focus:ring-2 focus:ring-blue-100 outline-none"
          />
          <button
            type="button"
            onClick={() => save(key)}
            disabled={saving === key || !values[key]}
            className="px-3 py-2 rounded-xl text-sm bg-blue-600 text-white disabled:opacity-40"
          >
            {tx.save}
          </button>
        </div>
      ))}
      <p className="text-xs text-slate-400">{tx.hint}</p>
    </div>
  );
};

export default PinSettings;
