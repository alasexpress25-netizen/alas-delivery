import React, { useState, useEffect } from 'react';
import { Truck, Armchair, Package, Loader2 } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { hasModule, fetchEntitlements } from '@/lib/subscription';

// Interruptores del dueño: Delivery, Salón e Inventario.
// Un módulo está activo si el plan lo incluye Y el dueño lo encendió. Apagarlo no borra datos.
const TXT = {
  es: {
    title: 'Módulos del local', hint: 'Encendé solo lo que usa tu local. Apagar un módulo lo oculta; no borra nada.',
    delivery: 'Delivery y retiro', delivery_d: 'Tienda online, chat, cocina de pedidos, repartidores.',
    salon: 'Atención en el salón', salon_d: 'Mesas, mozos, QR de mesa, reservas y cobro de salón.',
    inventory: 'Inventario', inventory_d: 'Proveedores, productos y movimientos de stock.',
    on: 'Activo', off: 'Apagado', turn_on: 'Encender', turn_off: 'Apagar', not_in_plan: 'No incluido en tu plan',
    last_one: 'Tiene que quedar al menos Delivery o Salón encendido.', error: 'Error',
  },
  pt: {
    title: 'Módulos do local', hint: 'Ligue só o que seu local usa. Desligar um módulo o oculta; não apaga nada.',
    delivery: 'Delivery e retirada', delivery_d: 'Loja online, chat, cozinha de pedidos, entregadores.',
    salon: 'Atendimento no salão', salon_d: 'Mesas, garçons, QR da mesa, reservas e cobrança do salão.',
    inventory: 'Estoque', inventory_d: 'Fornecedores, produtos e movimentos de estoque.',
    on: 'Ativo', off: 'Desligado', turn_on: 'Ligar', turn_off: 'Desligar', not_in_plan: 'Não incluído no seu plano',
    last_one: 'Delivery ou Salão precisa ficar ligado.', error: 'Erro',
  },
  en: {
    title: 'Business modules', hint: 'Turn on only what your business uses. Turning a module off hides it; nothing is deleted.',
    delivery: 'Delivery & pickup', delivery_d: 'Online store, chat, order kitchen, drivers.',
    salon: 'Dine-in service', salon_d: 'Tables, waiters, table QR, reservations and dine-in payment.',
    inventory: 'Inventory', inventory_d: 'Suppliers, products and stock movements.',
    on: 'On', off: 'Off', turn_on: 'Turn on', turn_off: 'Turn off', not_in_plan: 'Not included in your plan',
    last_one: 'Delivery or Dine-in must stay on.', error: 'Error',
  },
};

const ITEMS = [
  { key: 'delivery', col: 'delivery_enabled', icon: Truck, color: 'text-green-600 bg-green-100' },
  { key: 'salon', col: 'salon_enabled', icon: Armchair, color: 'text-amber-600 bg-amber-100' },
  { key: 'inventory', col: 'inventory_enabled', icon: Package, color: 'text-violet-600 bg-violet-100' },
];

const AdminModules = ({ restaurant, entitlements: entProp, onChange }) => {
  const { lang } = useSettings();
  const { refreshRestaurant } = useAuth();
  const { toast } = useToast();
  const tx = (k) => (TXT[lang] || TXT.es)[k] || TXT.es[k];
  const [busy, setBusy] = useState(null);
  const [entLoaded, setEntLoaded] = useState(null);
  useEffect(() => {
    if (entProp || !restaurant?.id) return;
    fetchEntitlements(supabase, restaurant.id).then(setEntLoaded).catch(() => setEntLoaded(null));
  }, [entProp, restaurant?.id]);
  const entitlements = entProp || entLoaded;

  // salon_enabled nace en false; delivery e inventory nacen en true
  const isOn = (it) => (it.key === 'salon' ? restaurant?.salon_enabled === true : restaurant?.[it.col] !== false);
  const inPlan = (it) => hasModule(entitlements, it.key);
  const activeOf = (key) => { const it = ITEMS.find((x) => x.key === key); return inPlan(it) && isOn(it); };

  const toggle = async (it) => {
    const next = !isOn(it);
    // Siempre debe quedar atención activa: Delivery o Salón
    if (!next && (it.key === 'delivery' || it.key === 'salon')) {
      const other = it.key === 'delivery' ? 'salon' : 'delivery';
      if (!activeOf(other)) return toast({ variant: 'destructive', title: tx('error'), description: tx('last_one') });
    }
    setBusy(it.key);
    const { error } = await supabase.from('restaurants').update({ [it.col]: next }).eq('id', restaurant.id);
    if (error) { setBusy(null); return toast({ variant: 'destructive', title: tx('error'), description: error.message }); }
    await refreshRestaurant?.();
    onChange?.(it.key, next);
    setBusy(null);
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 sm:p-6 mb-6 space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900">{tx('title')}</h2>
        <p className="text-sm text-slate-500">{tx('hint')}</p>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {ITEMS.map((it) => {
          const Icon = it.icon; const allowed = inPlan(it); const on = allowed && isOn(it);
          return (
            <div key={it.key} className={`rounded-xl border p-4 flex flex-col gap-3 ${on ? 'border-green-300 bg-green-50/40' : 'border-slate-200'}`}>
              <div className="flex items-center gap-3">
                <span className={`w-10 h-10 rounded-full flex items-center justify-center ${it.color}`}><Icon className="w-5 h-5" /></span>
                <div className="flex-1">
                  <p className="font-semibold text-slate-900">{tx(it.key)}</p>
                  <p className="text-xs text-slate-500">{allowed ? (on ? tx('on') : tx('off')) : tx('not_in_plan')}</p>
                </div>
              </div>
              <p className="text-xs text-slate-500">{tx(`${it.key}_d`)}</p>
              <button
                disabled={!allowed || busy === it.key}
                onClick={() => toggle(it)}
                className={`h-9 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 ${on ? 'border border-slate-300 text-slate-700 hover:bg-slate-100' : 'bg-orange-600 text-white hover:bg-orange-700'}`}
              >
                {busy === it.key ? <Loader2 className="w-4 h-4 animate-spin inline" /> : (on ? tx('turn_off') : tx('turn_on'))}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default AdminModules;
