import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { MODULES, MODULE_LABELS, VALID_STATES, isSubscriptionCurrent, subscriptionModules, fetchEntitlements, trialDaysLeft } from '@/lib/subscription';

const TXT = {
  es: {
    title: 'Tus suscripciones', paid: 'Suscripto', cancelled: 'Cancelada', trial: 'Prueba gratis', ended: 'Vencido', none: 'No contratado',
    renews: 'Vence el', activeUntil: 'Activa hasta el', expiredOn: 'La suscripción venció el', trialEnded: 'La prueba gratis terminó el',
    left: (n) => `${n === 1 ? 'Queda 1 día' : `Quedan ${n} días`}, hasta el`, available: (n) => `${n} días de prueba al encenderlo`, plan: 'Plan',
    loadError: 'No se pudieron cargar tus suscripciones. Recargá la página.',
  },
  en: {
    title: 'Your subscriptions', paid: 'Subscribed', cancelled: 'Cancelled', trial: 'Free trial', ended: 'Expired', none: 'Not subscribed',
    renews: 'Ends on', activeUntil: 'Active until', expiredOn: 'Subscription expired on', trialEnded: 'Free trial ended on',
    left: (n) => `${n === 1 ? '1 day left' : `${n} days left`}, until`, available: (n) => `${n}-day trial when you turn it on`, plan: 'Plan',
    loadError: 'Your subscriptions could not be loaded. Reload the page.',
  },
  pt: {
    title: 'Suas assinaturas', paid: 'Assinado', cancelled: 'Cancelada', trial: 'Teste grátis', ended: 'Vencido', none: 'Não contratado',
    renews: 'Vence em', activeUntil: 'Ativa até', expiredOn: 'A assinatura venceu em', trialEnded: 'O teste grátis terminou em',
    left: (n) => `${n === 1 ? 'Resta 1 dia' : `Restam ${n} dias`}, até`, available: (n) => `${n} dias de teste ao ativar`, plan: 'Plano',
    loadError: 'Não foi possível carregar suas assinaturas. Recarregue a página.',
  },
};

const BADGE = {
  paid: 'bg-green-100 text-green-800', cancelled: 'bg-amber-100 text-amber-800', trial: 'bg-blue-100 text-blue-800',
  ended: 'bg-red-100 text-red-700', none: 'bg-slate-100 text-slate-600',
};

// Estado de cada módulo: suscripción paga vigente > prueba vigente > vencido > no contratado.
// `subs` son todas las filas de empresa_subscriptions del local, la de fin más lejano primero.
export function moduleStatus(module, subs, ent, access) {
  const own = subs.filter((s) => subscriptionModules(s).includes(module));
  const live = own.find((s) => isSubscriptionCurrent(s));
  if (live) return { kind: live.estado === 'cancelled' ? 'cancelled' : 'paid', date: live.end_date, plan: live.subscription_plans?.name };
  const state = access?.state ?? ent.state;
  const mt = ent.trials[module];
  if (module === 'delivery') {
    if (state === 'trial') return { kind: 'trial', date: access?.trialEndsAt };
  } else if (mt?.active && state !== 'expired') {
    return { kind: 'trial', date: mt.ends_at };
  }
  // Solo cuentan como vencidas las que llegaron a estar activas (no los intentos de pago sin completar)
  const old = own.find((s) => VALID_STATES.includes(s.estado) && s.end_date);
  if (old) return { kind: 'ended', date: old.end_date, plan: old.subscription_plans?.name };
  if (mt && !mt.active) return { kind: 'ended', date: mt.ends_at, wasTrial: true };
  if (module === 'delivery') {
    return access?.trialEndsAt ? { kind: 'ended', date: access.trialEndsAt, wasTrial: true } : { kind: 'none' };
  }
  return { kind: 'none', trialDays: !mt && state !== 'expired' ? ent.promoDays[module] : null };
}

const ModuleSummary = ({ restaurant, access }) => {
  const { lang, formatDateShort } = useSettings();
  const t = TXT[lang] || TXT.es;
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  // `access` cambia cuando el padre vuelve a leer (por ejemplo, tras sincronizar con Mercado Pago)
  useEffect(() => {
    if (!restaurant?.id) return;
    let alive = true;
    (async () => {
      try {
        const [subsRes, ent] = await Promise.all([
          supabase.from('empresa_subscriptions').select('*, subscription_plans(name, modules, is_addon)')
            .eq('restaurant_id', restaurant.id).order('end_date', { ascending: false, nullsFirst: false }),
          fetchEntitlements(supabase, restaurant.id),
        ]);
        if (subsRes.error) throw subsRes.error;
        if (alive) { setData({ subs: subsRes.data || [], ent }); setFailed(false); }
      } catch (e) {
        console.error('module summary:', e);
        if (alive) setFailed(true);
      }
    })();
    return () => { alive = false; };
  }, [restaurant?.id, access]);

  if (failed && !data) return <p className="text-sm text-red-600 text-center">{t.loadError}</p>;
  if (!data) return null;

  return (
    <div className="bg-white border rounded-xl p-4 shadow-sm">
      <h2 className="font-bold text-slate-900 mb-3">{t.title}</h2>
      <div className="divide-y">
        {MODULES.map((m) => {
          const s = moduleStatus(m, data.subs, data.ent, access);
          const date = s.date ? formatDateShort(s.date) : null;
          let detail = null;
          if (s.kind === 'paid') detail = date && `${t.renews} ${date}`;
          else if (s.kind === 'cancelled') detail = date && `${t.activeUntil} ${date}`;
          else if (s.kind === 'trial') detail = date && `${t.left(trialDaysLeft(s.date))} ${date}`;
          else if (s.kind === 'ended') detail = date && `${s.wasTrial ? t.trialEnded : t.expiredOn} ${date}`;
          else if (s.trialDays) detail = t.available(s.trialDays);
          return (
            <div key={m} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">{MODULE_LABELS[m]?.[lang] || MODULE_LABELS[m]?.es || m}</p>
                {s.plan && <p className="text-xs text-slate-600">{t.plan}: {s.plan}</p>}
                {detail && <p className="text-xs text-slate-500">{detail}</p>}
              </div>
              <span className={`shrink-0 text-xs font-medium px-2 py-1 rounded-full ${BADGE[s.kind]}`}>{t[s.kind]}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default ModuleSummary;
