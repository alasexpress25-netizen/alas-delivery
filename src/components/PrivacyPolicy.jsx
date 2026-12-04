import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import { privacyPolicy } from '@/data/privacyPolicy';

// Convierte **negrita** y `codigo` del texto en elementos React (sin HTML crudo).
const renderInline = (text) =>
  text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith('**')) return <strong key={i} className="font-semibold text-slate-900">{part.slice(2, -2)}</strong>;
    if (part.startsWith('`')) return <code key={i} className="px-1 rounded bg-slate-100 text-[0.85em]">{part.slice(1, -1)}</code>;
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });

const LABELS = {
  es: { title: 'Política de privacidad', back: 'Volver' },
  pt: { title: 'Política de privacidade', back: 'Voltar' },
};

const PrivacyPolicy = () => {
  const { lang } = useSettings();
  const [pl, setPl] = useState(lang === 'pt' ? 'pt' : 'es');
  const doc = privacyPolicy[pl];
  const labels = LABELS[pl];

  return (
    <div className="min-h-screen bg-slate-900 py-6 px-3">
      <div className="max-w-3xl mx-auto bg-white rounded-2xl shadow-2xl p-5 sm:p-8">
        <div className="flex items-center justify-between mb-4">
          <Link to="/" className="inline-flex items-center gap-1 text-sm text-violet-600 hover:underline">
            <ArrowLeft className="w-4 h-4" /> {labels.back}
          </Link>
          <div className="flex gap-1 bg-slate-100 rounded-lg p-1">
            {['es', 'pt'].map((l) => (
              <button key={l} type="button" onClick={() => setPl(l)}
                className={`text-xs font-bold uppercase px-3 py-1.5 rounded-md ${pl === l ? 'bg-violet-600 text-white' : 'text-slate-500 hover:bg-slate-200'}`}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <h1 className="text-2xl font-bold text-slate-900">{labels.title}</h1>
        <p className="text-sm text-slate-500 mt-1 mb-6">{renderInline(doc.updated)}</p>
        {doc.sections.map((s, i) => {
          const items = s.b.filter((b) => b.t === 'li');
          return (
            <section key={i} className="mb-6">
              <h2 className="text-lg font-semibold text-slate-900 mb-2">{i + 1}. {s.h}</h2>
              {s.b.filter((b) => b.t === 'p').map((b, j) => (
                <p key={j} className="text-sm text-slate-700 leading-relaxed mb-2">{renderInline(b.x)}</p>
              ))}
              {items.length > 0 && (
                <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700 leading-relaxed">
                  {items.map((b, j) => <li key={j}>{renderInline(b.x)}</li>)}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};

export default PrivacyPolicy;
