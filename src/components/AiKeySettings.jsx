import React, { useEffect, useState, useCallback } from 'react';
import { Check, KeyRound, Trash2, ExternalLink } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { useSettings } from '@/contexts/SettingsContext';

const TXT = {
  es: {
    title: 'Bots de pedidos',
    intro: 'Tu negocio incluye dos bots que atienden a tus clientes y los guían hasta armar su pedido, a cualquier hora:',
    chatBotName: 'Bot Chat:',
    chatBotDesc: 'el cliente chatea con botones y opciones, y el bot lo guía hasta armar el pedido en la tienda.',
    chatBotNoKey: 'No necesita clave.',
    voiceBotName: 'Bot Voz:',
    voiceBotDesc: 'el cliente habla con un asistente con inteligencia artificial que toma su pedido.',
    voiceBotKey: 'Necesita una clave de IA.',
    linksBefore: 'Los links para compartir los dos bots (por WhatsApp, redes, etc.) están en la pestaña',
    linksTab: 'Delivery',
    whyTitle: '¿Para qué sirve la clave?',
    whyP1: 'La inteligencia artificial del Bot Voz es de un proveedor externo (Groq o Google Gemini). La clave (API key) es como una contraseña que conecta tu negocio con ese servicio: la creás en el sitio del proveedor, la pegás acá y listo.',
    whyP2Bold: 'Alcanza con una sola.',
    whyP2Rest: 'Si cargás las dos, el bot usa Groq y, si Groq falla o se queda sin cupo, sigue automáticamente con Gemini, así tus clientes no se quedan sin atención.',
    whyP3: 'El consumo se factura en tu cuenta del proveedor, según el plan que tengas con ellos. Sin ninguna clave, el Bot Chat, el menú y los saludos funcionan igual; lo que no funciona es la conversación por voz.',
    securityWarn: 'Guardamos tu clave cifrada y no se vuelve a mostrar completa. No la compartas con nadie: si creés que se filtró, borrala en el sitio del proveedor y creá otra.',
    loaded: 'cargada',
    phReplace: 'Pegá una clave nueva para reemplazarla',
    phPaste: 'Pegá la clave (API key)',
    save: 'Guardar',
    removeTitle: 'Quitar clave',
    getKeyAt: 'Conseguir clave en',
    howTo: '¿Cómo la consigo?',
    saveError: 'No se pudo guardar la clave',
    invalidTitle: 'Clave inválida',
    invalidDesc: 'Pegá la clave completa del proveedor.',
    saved: 'Clave guardada',
    removed: 'Clave quitada',
    providers: {
      groq_voice: {
        label: 'Clave de Groq (principal)',
        hint: 'La primera que usa el Bot Voz.',
        steps: ['Entrá a console.groq.com y creá una cuenta o iniciá sesión.', 'En el menú elegí "API Keys".', 'Tocá "Create API Key", poné un nombre (por ejemplo, el de tu local) y creala.', 'Copiá la clave que aparece (empieza con "gsk_"): solo se muestra una vez.', 'Pegala acá y tocá Guardar.'],
      },
      gemini: {
        label: 'Clave de Gemini (respaldo)',
        hint: 'Entra en acción solo si Groq falla. También funciona sola, sin la de Groq.',
        steps: ['Entrá a aistudio.google.com con tu cuenta de Google.', 'Elegí "Get API key" (obtener clave de API).', 'Tocá "Create API key" y elegí un proyecto o creá uno nuevo.', 'Copiá la clave que aparece y pegala acá.'],
      },
    },
  },
  pt: {
    title: 'Bots de pedidos',
    intro: 'Seu negócio inclui dois bots que atendem seus clientes e os guiam até montar o pedido, a qualquer hora:',
    chatBotName: 'Bot Chat:',
    chatBotDesc: 'o cliente conversa com botões e opções, e o bot o guia até montar o pedido na loja.',
    chatBotNoKey: 'Não precisa de chave.',
    voiceBotName: 'Bot Voz:',
    voiceBotDesc: 'o cliente fala com um assistente com inteligência artificial que anota o pedido.',
    voiceBotKey: 'Precisa de uma chave de IA.',
    linksBefore: 'Os links para compartilhar os dois bots (por WhatsApp, redes, etc.) estão na aba',
    linksTab: 'Delivery',
    whyTitle: 'Para que serve a chave?',
    whyP1: 'A inteligência artificial do Bot Voz é de um provedor externo (Groq ou Google Gemini). A chave (API key) é como uma senha que conecta seu negócio a esse serviço: você cria no site do provedor, cola aqui e pronto.',
    whyP2Bold: 'Basta uma só.',
    whyP2Rest: 'Se você colocar as duas, o bot usa a Groq e, se a Groq falhar ou atingir o limite, continua automaticamente com o Gemini, para seus clientes não ficarem sem atendimento.',
    whyP3: 'O consumo é cobrado na sua conta do provedor, conforme o plano que você tiver com eles. Sem nenhuma chave, o Bot Chat, o cardápio e as saudações funcionam igual; o que não funciona é a conversa por voz.',
    securityWarn: 'Guardamos sua chave criptografada e ela não volta a ser exibida por completo. Não compartilhe com ninguém: se achar que vazou, exclua no site do provedor e crie outra.',
    loaded: 'carregada',
    phReplace: 'Cole uma nova chave para substituir',
    phPaste: 'Cole a chave (API key)',
    save: 'Salvar',
    removeTitle: 'Remover chave',
    getKeyAt: 'Obter chave em',
    howTo: 'Como consigo a chave?',
    saveError: 'Não foi possível salvar a chave',
    invalidTitle: 'Chave inválida',
    invalidDesc: 'Cole a chave completa do provedor.',
    saved: 'Chave salva',
    removed: 'Chave removida',
    providers: {
      groq_voice: {
        label: 'Chave da Groq (principal)',
        hint: 'A primeira que o Bot Voz utiliza.',
        steps: ['Acesse console.groq.com e crie uma conta ou faça login.', 'No menu, escolha "API Keys".', 'Toque em "Create API Key", coloque um nome (por exemplo, o do seu local) e crie.', 'Copie a chave exibida (começa com "gsk_"): ela aparece apenas uma vez.', 'Cole aqui e toque em Salvar.'],
      },
      gemini: {
        label: 'Chave do Gemini (reserva)',
        hint: 'Entra em ação somente se a Groq falhar. Também funciona sozinha, sem a da Groq.',
        steps: ['Acesse aistudio.google.com com sua conta do Google.', 'Escolha "Get API key".', 'Toque em "Create API key" e escolha um projeto ou crie um novo.', 'Copie a chave exibida e cole aqui.'],
      },
    },
  },
  en: {
    title: 'Order bots',
    intro: 'Your business includes two bots that assist your customers and guide them through placing their order at any time:',
    chatBotName: 'Chat Bot:',
    chatBotDesc: 'the customer taps buttons and options, and the bot guides them to build the order in the store.',
    chatBotNoKey: 'No key needed.',
    voiceBotName: 'Voice Bot:',
    voiceBotDesc: 'the customer speaks with an AI assistant that takes their order.',
    voiceBotKey: 'Requires an AI key.',
    linksBefore: 'Links to share both bots (on WhatsApp, social media, etc.) are in the',
    linksTab: 'Delivery',
    whyTitle: 'What is the key for?',
    whyP1: 'The Voice Bot AI runs on an external provider (Groq or Google Gemini). The API key works like a password connecting your business to that service: create it on the provider site, paste it here, and you are ready.',
    whyP2Bold: 'One key is enough.',
    whyP2Rest: 'If you add both, the bot uses Groq and, if Groq fails or hits its limit, it automatically falls back to Gemini so customers are never left unattended.',
    whyP3: 'Usage is billed on your provider account according to your plan with them. Without a key, the Chat Bot, menu, and greetings still work; only voice conversation is disabled.',
    securityWarn: 'We store your key encrypted and never show it in full again. Do not share it: if you think it leaked, delete it on the provider site and create a new one.',
    loaded: 'saved',
    phReplace: 'Paste a new key to replace it',
    phPaste: 'Paste the API key',
    save: 'Save',
    removeTitle: 'Remove key',
    getKeyAt: 'Get key at',
    howTo: 'How do I get one?',
    saveError: 'Could not save the key',
    invalidTitle: 'Invalid key',
    invalidDesc: 'Paste the full key from the provider.',
    saved: 'Key saved',
    removed: 'Key removed',
    providers: {
      groq_voice: {
        label: 'Groq Key (primary)',
        hint: 'Used first by the Voice Bot.',
        steps: ['Go to console.groq.com and sign up or sign in.', 'Open "API Keys" in the menu.', 'Click "Create API Key", enter a name (e.g. your store name), and create it.', 'Copy the key shown (starts with "gsk_"): it is only shown once.', 'Paste it here and click Save.'],
      },
      gemini: {
        label: 'Gemini Key (backup)',
        hint: 'Used automatically if Groq fails. Also works on its own without Groq.',
        steps: ['Go to aistudio.google.com with your Google account.', 'Select "Get API key".', 'Click "Create API key" and pick a project or create a new one.', 'Copy the key shown and paste it here.'],
      },
    },
  },
};

const PROVIDERS = [
  { key: 'groq_voice', url: 'https://console.groq.com/keys', site: 'console.groq.com' },
  { key: 'gemini', url: 'https://aistudio.google.com/apikey', site: 'aistudio.google.com' },
];

// Las claves se guardan cifradas en Vault: aqui solo se pueden definir o quitar, nunca leer.
// El servidor devuelve solo los ultimos 4 caracteres para mostrar que ya hay una cargada.
const AiKeySettings = ({ restaurantId }) => {
  const { toast } = useToast();
  const { lang } = useSettings();
  const tx = TXT[lang] || TXT.es;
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
      toast({ variant: 'destructive', title: tx.saveError, description: error.message });
      return;
    }
    setValues((v) => ({ ...v, [provider]: '' }));
    toast({ title: okTitle });
    load();
  };

  const save = (provider) => {
    const key = (values[provider] || '').trim();
    if (key.length < 8) {
      toast({ variant: 'destructive', title: tx.invalidTitle, description: tx.invalidDesc });
      return;
    }
    call(provider, key, tx.saved);
  };

  if (!restaurantId) return null;

  return (
    <div className="space-y-3">
      <h3 className="text-lg font-bold text-slate-800">{tx.title}</h3>
      <p className="text-sm text-slate-600">{tx.intro}</p>
      <ul className="text-sm text-slate-600 space-y-1 list-disc pl-5">
        <li><span className="font-semibold">{tx.chatBotName}</span> {tx.chatBotDesc} <span className="font-semibold">{tx.chatBotNoKey}</span></li>
        <li><span className="font-semibold">{tx.voiceBotName}</span> {tx.voiceBotDesc} <span className="font-semibold">{tx.voiceBotKey}</span></li>
      </ul>
      <p className="text-sm text-slate-600">
        {tx.linksBefore} <span className="font-semibold">{tx.linksTab}</span>.
      </p>
      <div className="text-sm text-slate-700 bg-blue-50 border border-blue-100 rounded-lg p-3 space-y-1">
        <p className="font-semibold">{tx.whyTitle}</p>
        <p>{tx.whyP1}</p>
        <p><span className="font-semibold">{tx.whyP2Bold}</span> {tx.whyP2Rest}</p>
        <p>{tx.whyP3}</p>
      </div>
      <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
        {tx.securityWarn}
      </p>
      {PROVIDERS.map(({ key, url, site }) => {
        const pInfo = tx.providers[key];
        return (
        <div key={key} className="space-y-1.5">
          <div className="flex items-center gap-1 text-sm text-slate-700">
            {status[key] ? <Check className="w-3.5 h-3.5 text-green-600" /> : <KeyRound className="w-3.5 h-3.5 text-slate-400" />}
            <span className="font-medium">{pInfo.label}</span>
            {status[key] && <span className="text-xs text-slate-400 ml-1">{tx.loaded} ••••{status[key]}</span>}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="password"
              name={`ai-key-${key}`}
              autoComplete="new-password"
              spellCheck={false}
              value={values[key] || ''}
              onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
              placeholder={status[key] ? tx.phReplace : tx.phPaste}
              className="flex-1 px-4 py-2.5 rounded-xl text-sm border bg-white border-blue-200 focus:ring-2 focus:ring-blue-100 outline-none"
            />
            <button
              type="button"
              disabled={busy === key || !(values[key] || '').trim()}
              onClick={() => save(key)}
              className="px-3 py-2.5 rounded-xl text-sm font-medium bg-blue-600 text-white disabled:opacity-40"
            >
              {tx.save}
            </button>
            {status[key] && (
              <button
                type="button"
                disabled={busy === key}
                onClick={() => call(key, '', tx.removed)}
                title={tx.removeTitle}
                className="p-2.5 rounded-xl text-red-600 border border-red-100 hover:bg-red-50 disabled:opacity-40"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-400">{pInfo.hint}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
            >
              <ExternalLink className="w-3 h-3" /> {tx.getKeyAt} {site}
            </a>
          </div>
          <details className="text-xs text-slate-600">
            <summary className="cursor-pointer text-slate-500 hover:text-slate-700">{tx.howTo}</summary>
            <ol className="list-decimal pl-5 mt-1 space-y-0.5">
              {pInfo.steps.map((st, i) => <li key={i}>{st}</li>)}
            </ol>
          </details>
        </div>
        );
      })}
    </div>
  );
};

export default AiKeySettings;
