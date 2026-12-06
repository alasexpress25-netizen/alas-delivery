import React, { useEffect, useState, useCallback } from 'react';
import { Check, KeyRound, Trash2, ExternalLink } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';

// El Bot Voz usa IA: prueba primero Groq y, si falla (límite de uso, caída), sigue con Gemini.
// Alcanza con una sola clave; con las dos el bot es más estable.
// La base también acepta 'groq_chat', pero ninguna función la usa todavía.
const PROVIDERS = [
  {
    key: 'groq_voice', label: 'Clave de Groq (principal)', hint: 'La primera que usa el Bot Voz.',
    url: 'https://console.groq.com/keys', site: 'console.groq.com',
    steps: ['Entrá a console.groq.com y creá una cuenta o iniciá sesión.', 'En el menú elegí "API Keys".', 'Tocá "Create API Key", poné un nombre (por ejemplo, el de tu local) y creala.', 'Copiá la clave que aparece (empieza con "gsk_"): solo se muestra una vez.', 'Pegala acá y tocá Guardar.'],
  },
  {
    key: 'gemini', label: 'Clave de Gemini (respaldo)', hint: 'Entra en acción solo si Groq falla. También funciona sola, sin la de Groq.',
    url: 'https://aistudio.google.com/apikey', site: 'aistudio.google.com',
    steps: ['Entrá a aistudio.google.com con tu cuenta de Google.', 'Elegí "Get API key" (obtener clave de API).', 'Tocá "Create API key" y elegí un proyecto o creá uno nuevo.', 'Copiá la clave que aparece y pegala acá.'],
  },
];

// Las claves se guardan cifradas en Vault: aqui solo se pueden definir o quitar, nunca leer.
// El servidor devuelve solo los ultimos 4 caracteres para mostrar que ya hay una cargada.
const AiKeySettings = ({ restaurantId }) => {
  const { toast } = useToast();
  const [status, setStatus] = useState({});
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    if (!restaurantId) return;
    const { data, error } = await supabase.rpc('get_restaurant_ai_keys_status', { p_restaurant_id: restaurantId });
    if (error) return;
    setStatus(Object.fromEntries((data || []).map((r) => [r.provider, r.last4])));
  }, [restaurantId]);

  useEffect(() => { load(); }, [load]);

  const call = async (provider, apiKey, okTitle) => {
    setBusy(provider);
    const { error } = await supabase.rpc('set_restaurant_ai_key', {
      p_restaurant_id: restaurantId,
      p_provider: provider,
      p_api_key: apiKey,
    });
    setBusy(null);
    if (error) {
      toast({ variant: 'destructive', title: 'No se pudo guardar la clave', description: error.message });
      return;
    }
    setValues((v) => ({ ...v, [provider]: '' }));
    toast({ title: okTitle });
    load();
  };

  const save = (provider) => {
    const key = (values[provider] || '').trim();
    if (key.length < 8) {
      toast({ variant: 'destructive', title: 'Clave inválida', description: 'Pegá la clave completa del proveedor.' });
      return;
    }
    call(provider, key, 'Clave guardada');
  };

  if (!restaurantId) return null;

  return (
    <div className="space-y-3">
      <h3 className="text-lg font-bold text-slate-800">Bots de pedidos</h3>
      <p className="text-sm text-slate-600">
        Tu negocio incluye dos bots que atienden a tus clientes y los guían hasta armar su pedido, a cualquier hora:
      </p>
      <ul className="text-sm text-slate-600 space-y-1 list-disc pl-5">
        <li><span className="font-semibold">Bot Chat:</span> el cliente chatea con botones y opciones, y el bot lo guía hasta armar el pedido en la tienda. <span className="font-semibold">No necesita clave.</span></li>
        <li><span className="font-semibold">Bot Voz:</span> el cliente habla con un asistente con inteligencia artificial que toma su pedido. <span className="font-semibold">Necesita una clave de IA.</span></li>
      </ul>
      <p className="text-sm text-slate-600">
        Los links para compartir los dos bots (por WhatsApp, redes, etc.) están en la pestaña <span className="font-semibold">Delivery</span>.
      </p>
      <div className="text-sm text-slate-700 bg-blue-50 border border-blue-100 rounded-lg p-3 space-y-1">
        <p className="font-semibold">¿Para qué sirve la clave?</p>
        <p>
          La inteligencia artificial del Bot Voz es de un proveedor externo (Groq o Google Gemini). La clave (API key) es como una contraseña que conecta tu negocio con ese servicio: la creás en el sitio del proveedor, la pegás acá y listo.
        </p>
        <p>
          <span className="font-semibold">Alcanza con una sola.</span> Si cargás las dos, el bot usa Groq y, si Groq falla o se queda sin cupo, sigue automáticamente con Gemini, así tus clientes no se quedan sin atención.
        </p>
        <p>
          El consumo se factura en tu cuenta del proveedor, según el plan que tengas con ellos. Sin ninguna clave, el Bot Chat, el menú y los saludos funcionan igual; lo que no funciona es la conversación por voz.
        </p>
      </div>
      <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
        Guardamos tu clave cifrada y no se vuelve a mostrar completa. No la compartas con nadie: si creés que se filtró, borrala en el sitio del proveedor y creá otra.
      </p>
      {PROVIDERS.map(({ key, label, hint, url, site, steps }) => (
        <div key={key} className="space-y-1.5">
          <div className="flex items-center gap-1 text-sm text-slate-700">
            {status[key] ? <Check className="w-3.5 h-3.5 text-green-600" /> : <KeyRound className="w-3.5 h-3.5 text-slate-400" />}
            <span className="font-medium">{label}</span>
            {status[key] && <span className="text-xs text-slate-400 ml-1">cargada ••••{status[key]}</span>}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="password"
              name={`ai-key-${key}`}
              autoComplete="new-password"
              spellCheck={false}
              value={values[key] || ''}
              onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
              placeholder={status[key] ? 'Pegá una clave nueva para reemplazarla' : 'Pegá la clave (API key)'}
              className="flex-1 px-4 py-2.5 rounded-xl text-sm border bg-white border-blue-200 focus:ring-2 focus:ring-blue-100 outline-none"
            />
            <button
              type="button"
              disabled={busy === key || !(values[key] || '').trim()}
              onClick={() => save(key)}
              className="px-3 py-2.5 rounded-xl text-sm font-medium bg-blue-600 text-white disabled:opacity-40"
            >
              Guardar
            </button>
            {status[key] && (
              <button
                type="button"
                disabled={busy === key}
                onClick={() => call(key, '', 'Clave quitada')}
                title="Quitar clave"
                className="p-2.5 rounded-xl text-red-600 border border-red-100 hover:bg-red-50 disabled:opacity-40"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-400">{hint}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
            >
              <ExternalLink className="w-3 h-3" /> Conseguir clave en {site}
            </a>
          </div>
          <details className="text-xs text-slate-600">
            <summary className="cursor-pointer text-slate-500 hover:text-slate-700">¿Cómo la consigo?</summary>
            <ol className="list-decimal pl-5 mt-1 space-y-0.5">
              {steps.map((st, i) => <li key={i}>{st}</li>)}
            </ol>
          </details>
        </div>
      ))}
    </div>
  );
};

export default AiKeySettings;
