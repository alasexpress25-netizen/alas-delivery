import React, { useState, useEffect, useCallback } from 'react';
import { Truck, Armchair, Package, Loader2 } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { supabase } from '@/lib/customSupabaseClient';
import { hasModule, fetchEntitlements } from '@/lib/subscription';

// Interruptores del dueño: Delivery, Salón e Inventario.
// Un módulo está activo si el plan o una prueba lo incluye Y el dueño lo encendió. Apagar no borra datos.
// Delivery: base del producto (usa la prueba general del local). Salón e Inventario: prueba gratis propia
// (los días los define el admin maestro), una sola vez; vencida, se pasa a la suscripción.
const TXT = {
  es: {
    title: 'Módulos del local', hint: 'Encendé solo lo que usa tu local. Apagar un módulo lo oculta; no borra nada.',
    delivery: 'Delivery y retiro', delivery_d: 'Tienda online, chat, cocina de pedidos, repartidores.',
    salon: 'Atención en el salón', salon_d: 'Mesas, mozos, QR de mesa, reservas y cobro de salón.',
    inventory: 'Inventario', inventory_d: 'Proveedores, productos y movimientos de stock.',
    on: 'Activo', off: 'Apagado', turn_on: 'Encender', turn_off: 'Apagar', subscribed: 'Contratado',
    trial_left: 'Prueba gratis: quedan {n} días', trial_left_1: 'Prueba gratis: queda 1 día',
    try_free: 'Probar {n} días gratis', free_days: '{n} días gratis para probarlo', trial_over: 'Prueba terminada',
    subscribe: 'Suscribirme', trial_over_toast: 'La prueba gratis terminó. Suscribite para activarlo.',
    expired: 'Suscripción vencida', last_one: 'Tiene que quedar al menos Delivery o Salón encendido.', error: 'Error',
    cancel_title: '¿Querés cancelar tu suscripción de {m}?',
    cancel_body: 'Si decís que sí, avisamos a nuestro equipo técnico y se comunicarán con vos para gestionar la baja.',
    yes: 'Sí, cancelar', no: 'No, mantener', sent_title: 'Solicitud enviada',
    sent_body: 'Nuestro equipo técnico se comunicará con vos.', started: 'Prueba gratis iniciada',
  },
  pt: {
    title: 'Módulos do local', hint: 'Ligue só o que seu local usa. Desligar um módulo o oculta; não apaga nada.',
    delivery: 'Delivery e retirada', delivery_d: 'Loja online, chat, cozinha de pedidos, entregadores.',
    salon: 'Atendimento no salão', salon_d: 'Mesas, garçons, QR da mesa, reservas e cobrança do salão.',
    inventory: 'Estoque', inventory_d: 'Fornecedores, produtos e movimentos de estoque.',
    on: 'Ativo', off: 'Desligado', turn_on: 'Ligar', turn_off: 'Desligar', subscribed: 'Contratado',
    trial_left: 'Teste grátis: restam {n} dias', trial_left_1: 'Teste grátis: resta 1 dia',
    try_free: 'Testar {n} dias grátis', free_days: '{n} dias grátis para testar', trial_over: 'Teste encerrado',
    subscribe: 'Assinar', trial_over_toast: 'O teste grátis terminou. Assine para ativar.',
    expired: 'Assinatura vencida', last_one: 'Delivery ou Salão precisa ficar ligado.', error: 'Erro',
    cancel_title: 'Quer cancelar sua assinatura de {m}?',
    cancel_body: 'Se disser que sim, avisamos nossa equipe técnica e eles entrarão em contato para tratar o cancelamento.',
    yes: 'Sim, cancelar', no: 'Não, manter', sent_title: 'Solicitação enviada',
    sent_body: 'Nossa equipe técnica entrará em contato.', started: 'Teste grátis iniciado',
  },
  en: {
    title: 'Business modules', hint: 'Turn on only what your business uses. Turning a module off hides it; nothing is deleted.',
    delivery: 'Delivery & pickup', delivery_d: 'Online store, chat, order kitchen, drivers.',
    salon: 'Dine-in service', salon_d: 'Tables, waiters, table QR, reservations and dine-in payment.',
    inventory: 'Inventory', inventory_d: 'Suppliers, products and stock movements.',
    on: 'On', off: 'Off', turn_on: 'Turn on', turn_off: 'Turn off', subscribed: 'Subscribed',
    trial_left: 'Free trial: {n} days left', trial_left_1: 'Free trial: 1 day left',
    try_free: 'Try {n} days free', free_days: '{n} free days to try it', trial_over: 'Trial ended',
    subscribe: 'Subscribe', trial_over_toast: 'The free trial has ended. Subscribe to turn it on.',
    expired: 'Subscription expired', last_one: 'Delivery or Dine-in must stay on.', error: 'Error',
    cancel_title: 'Cancel your {m} subscription?',
    cancel_body: 'If you say yes, we notify our technical team and they will contact you to handle the cancellation.',
    yes: 'Yes, cancel', no: 'No, keep it', sent_title: 'Request sent',
    sent_body: 'Our technical team will contact you.', started: 'Free trial started',
  },
};

const ITEMS = [
  { key: 'delivery', col: 'delivery_enabled', icon: Truck, color: 'text-green-600 bg-green-100', trialable: false },
  { key: 'salon', col: 'salon_enabled', icon: Armchair, color: 'text-amber-600 bg-amber-100', trialable: true },
  { key: 'inventory', col: 'inventory_enabled', icon: Package, color: 'text-violet-600 bg-violet-100', trialable: true },
];

const daysLeft = (iso) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000));

// entitlements / onReload: los entrega AdminPanel para que las pestañas se actualicen al instante.
// onGoSubscribe: abre la pestaña de suscripción (Mercado Pago).
const AdminModules = ({ restaurant, entitlements: entProp, onReload, onGoSubscribe }) => {
  const { lang } = useSettings();
  const { refreshRestaurant } = useAuth();
  const { toast } = useToast();
  const tx = (k, vars = {}) => Object.entries(vars).reduce((s, [a, b]) => s.replace(`{${a}}`, b), (TXT[lang] || TXT.es)[k] || TXT.es[k]);
  const [busy, setBusy] = useState(null);
  const [entLoaded, setEntLoaded] = useState(null);
  const [cancelFor, setCancelFor] = useState(null);

  const reloadOwn = useCallback(() => {
    if (!restaurant?.id) return Promise.resolve();
    return fetchEntitlements(supabase, restaurant.id).then(setEntLoaded).catch(() => setEntLoaded(null));
  }, [restaurant?.id]);
  useEffect(() => { if (!entProp) reloadOwn(); }, [entProp, reloadOwn]);
  const ent = entProp || entLoaded;

  const reload = async () => { await Promise.all([refreshRestaurant?.(), onReload ? onReload() : reloadOwn()]); };

  const isOn = (it) => (it.key === 'salon' ? restaurant?.salon_enabled === true : restaurant?.[it.col] !== false);
  const inPlan = (it) => hasModule(ent, it.key);
  const paid = (it) => (ent?.paidModules || []).includes(it.key);
  const trial = (it) => ent?.trials?.[it.key] || null;
  const promoDays = (it) => ent?.promoDays?.[it.key] ?? 10;
  const expiredState = ent?.state === 'expired';
  const activeOf = (key) => { const it = ITEMS.find((x) => x.key === key); return inPlan(it) && isOn(it); };
  const setFlag = async (it, next) => {
    const { error } = await supabase.from('restaurants').update({ [it.col]: next }).eq('id', restaurant.id);
    if (error) { toast({ variant: 'destructive', title: tx('error'), description: error.message }); return false; }
    return true;
  };

  const turnOn = async (it) => {
    if (inPlan(it)) { if (await setFlag(it, true)) await reload(); return; }
    if (it.trialable && !trial(it) && !expiredState) {
      // Primera vez: arranca la prueba gratis del módulo
      const { error } = await supabase.rpc('start_module_trial', { p_module: it.key });
      if (error) return toast({ variant: 'destructive', title: tx('error'), description: error.message });
      if (await setFlag(it, true)) { toast({ title: tx('started') }); await reload(); }
      return;
    }
    // Prueba vencida (o sin acceso): a la suscripción
    toast({ title: tx('trial_over_toast') });
    onGoSubscribe?.();
  };

  const turnOff = async (it) => {
    // Siempre debe quedar atención activa: Delivery o Salón
    if ((it.key === 'delivery' && !activeOf('salon')) || (it.key === 'salon' && !activeOf('delivery'))) {
      return toast({ variant: 'destructive', title: tx('error'), description: tx('last_one') });
    }
    // Módulo contratado: se pregunta si quiere cancelar la suscripción
    if (it.trialable && paid(it)) { setCancelFor(it); return; }
    if (await setFlag(it, false)) await reload();
  };

  const toggle = async (it) => {
    setBusy(it.key);
    try { await (isOn(it) && inPlan(it) ? turnOff(it) : turnOn(it)); } finally { setBusy(null); }
  };

  const confirmCancel = async () => {
    const it = cancelFor; setCancelFor(null); if (!it) return;
    setBusy(it.key);
    try {
      const { error } = await supabase.functions.invoke('module-request', { body: { module: it.key } });
      if (error) return toast({ variant: 'destructive', title: tx('error'), description: error.message });
      await setFlag(it, false);
      toast({ title: tx('sent_title'), description: tx('sent_body') });
      await reload();
    } finally { setBusy(null); }
  };

  const status = (it) => {
    if (expiredState) return tx('expired');
    if (inPlan(it)) {
      if (!it.trialable || paid(it)) return isOn(it) ? tx('on') : tx('off');
      const t = trial(it);
      const n = t ? daysLeft(t.ends_at) : 0;
      return `${isOn(it) ? tx('on') : tx('off')} · ${n === 1 ? tx('trial_left_1') : tx('trial_left', { n })}`;
    }
    return trial(it) ? tx('trial_over') : tx('free_days', { n: promoDays(it) });
  };
  const buttonLabel = (it) => {
    if (inPlan(it)) return isOn(it) ? tx('turn_off') : tx('turn_on');
    if (!it.trialable) return tx('turn_on');
    return trial(it) ? tx('subscribe') : tx('try_free', { n: promoDays(it) });
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 sm:p-6 mb-6 space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900">{tx('title')}</h2>
        <p className="text-sm text-slate-500">{tx('hint')}</p>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {ITEMS.map((it) => {
          const Icon = it.icon; const on = inPlan(it) && isOn(it);
          return (
            <div key={it.key} className={`rounded-xl border p-4 flex flex-col gap-3 ${on ? 'border-green-300 bg-green-50/40' : 'border-slate-200'}`}>
              <div className="flex items-center gap-3">
                <span className={`w-10 h-10 rounded-full flex items-center justify-center ${it.color}`}><Icon className="w-5 h-5" /></span>
                <div className="flex-1">
                  <p className="font-semibold text-slate-900">{tx(it.key)}</p>
                  <p className="text-xs text-slate-500">{status(it)}</p>
                </div>
              </div>
              <p className="text-xs text-slate-500">{tx(`${it.key}_d`)}</p>
              <button
                disabled={!ent || busy === it.key || (expiredState && !on)}
                onClick={() => toggle(it)}
                className={`h-9 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 ${on ? 'border border-slate-300 text-slate-700 hover:bg-slate-100' : 'bg-orange-600 text-white hover:bg-orange-700'}`}
              >
                {busy === it.key ? <Loader2 className="w-4 h-4 animate-spin inline" /> : buttonLabel(it)}
              </button>
            </div>
          );
        })}
      </div>

      <Dialog open={!!cancelFor} onOpenChange={(o) => { if (!o) setCancelFor(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle className="text-slate-900">{cancelFor ? tx('cancel_title', { m: tx(cancelFor.key) }) : ''}</DialogTitle></DialogHeader>
          <p className="text-sm text-slate-600">{tx('cancel_body')}</p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCancelFor(null)}>{tx('no')}</Button>
            <Button onClick={confirmCancel} className="bg-red-600 hover:bg-red-700 text-white">{tx('yes')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminModules;
