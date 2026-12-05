import React, { useState } from 'react';
import { BatteryCharging, X } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';

// Recordatorio al administrador: los equipos de prioridad alta deben quedar siempre encendidos y sin ahorro de batería
// mientras el local atiende. Reaparece cada REMIND_EVERY_MS después de cerrarlo.
const STORAGE_KEY = 'alas_device_reminder_at';
const REMIND_EVERY_MS = 12 * 60 * 60 * 1000;

const TXT = {
  es: {
    title: 'Antes de abrir el local, revisá los equipos',
    body: 'La cocina, los mozos, el delivery y los repartidores reciben los pedidos en su equipo. Mientras el local atiende, mantenelos encendidos, cargando y con la pantalla siempre activa.',
    steps: [
      'Ajustes del equipo → Batería → buscá Chrome o la app instalada y elegí "Sin restricciones" (modo de energía alto).',
      'Activá "Mantener pantalla activa" mientras carga (Opciones de desarrollador) o usá un navegador en modo kiosco.',
      'En cada equipo tocá "Probar" en la franja de avisos y confirmá que llega la notificación.',
    ],
    ok: 'Entendido',
  },
  pt: {
    title: 'Antes de abrir o local, confira os aparelhos',
    body: 'A cozinha, os garçons, o delivery e os entregadores recebem os pedidos no aparelho deles. Enquanto o local atende, mantenha-os ligados, carregando e com a tela sempre ativa.',
    steps: [
      'Ajustes do aparelho → Bateria → procure o Chrome ou o app instalado e escolha "Sem restrições" (modo de energia alto).',
      'Ative "Manter tela ativa" durante o carregamento (Opções do desenvolvedor) ou use um navegador em modo quiosque.',
      'Em cada aparelho toque em "Testar" na faixa de avisos e confirme que a notificação chega.',
    ],
    ok: 'Entendi',
  },
  en: {
    title: 'Before opening, check your devices',
    body: 'Kitchen, waiters, delivery and drivers get orders on their own device. While you are open, keep them on, charging and with the screen always awake.',
    steps: [
      'Device Settings → Battery → find Chrome or the installed app and choose "Unrestricted" (high power mode).',
      'Turn on "Stay awake" while charging (Developer options) or use a kiosk-mode browser.',
      'On each device tap "Test" in the alerts bar and confirm the notification arrives.',
    ],
    ok: 'Got it',
  },
};

const readLast = () => { try { return Number(localStorage.getItem(STORAGE_KEY)) || 0; } catch { return 0; } };

const DeviceReminder = () => {
  const { lang } = useSettings();
  const [visible, setVisible] = useState(() => Date.now() - readLast() > REMIND_EVERY_MS);
  const t = TXT[lang] || TXT.es;

  if (!visible) return null;

  const dismiss = () => {
    try { localStorage.setItem(STORAGE_KEY, String(Date.now())); } catch { /* sin almacenamiento: reaparece en la próxima carga */ }
    setVisible(false);
  };

  return (
    <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl p-4 sm:p-5 shadow-sm">
      <div className="flex items-start gap-3">
        <BatteryCharging className="w-6 h-6 shrink-0 mt-0.5" />
        <div className="flex-1 space-y-2">
          <p className="font-semibold">{t.title}</p>
          <p className="text-sm">{t.body}</p>
          <ul className="text-sm list-disc pl-5 space-y-1">
            {t.steps.map((s) => <li key={s}>{s}</li>)}
          </ul>
          <button onClick={dismiss} className="mt-1 rounded-md bg-amber-600 text-white text-sm font-semibold px-3 py-1.5">{t.ok}</button>
        </div>
        <button onClick={dismiss} aria-label={t.ok} className="text-amber-700"><X className="w-4 h-4" /></button>
      </div>
    </div>
  );
};

export default DeviceReminder;
