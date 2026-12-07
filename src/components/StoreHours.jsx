import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';

const DAYS = ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'];
const TXT = {
  es: { title: 'Horarios de atención', days: 'Lunes,Martes,Miércoles,Jueves,Viernes,Sábado,Domingo', hint: 'Dejá un día vacío para marcarlo cerrado. Si todos están vacíos, la tienda recibe pedidos siempre. El segundo turno es opcional.', save: 'Guardar horarios', ok: 'Horarios guardados', bad: 'Completá apertura y cierre de cada turno', fail: 'No se pudo guardar' },
  pt: { title: 'Horário de atendimento', days: 'Segunda,Terça,Quarta,Quinta,Sexta,Sábado,Domingo', hint: 'Deixe um dia vazio para marcá-lo fechado. Se todos estiverem vazios, a loja recebe pedidos sempre. O segundo turno é opcional.', save: 'Salvar horários', ok: 'Horários salvos', bad: 'Preencha abertura e fechamento de cada turno', fail: 'Não foi possível salvar' },
  en: { title: 'Opening hours', days: 'Monday,Tuesday,Wednesday,Thursday,Friday,Saturday,Sunday', hint: 'Leave a day empty to mark it closed. If all are empty, the store always takes orders. The second shift is optional.', save: 'Save hours', ok: 'Hours saved', bad: 'Fill in opening and closing for each shift', fail: 'Could not save' },
};

// "11:00-15:00,19:00-00:30" <-> ['11:00','15:00','19:00','00:30']
const parse = (v) => {
  const t = String(v || '').match(/\d{2}:\d{2}/g) || [];
  return [0, 1, 2, 3].map((i) => t[i] || '');
};

const StoreHours = ({ restaurantId }) => {
  const { lang } = useSettings();
  const { toast } = useToast();
  const T = TXT[lang] || TXT.es;
  const [week, setWeek] = useState(null);

  useEffect(() => {
    if (!restaurantId) return;
    supabase.from('restaurants').select('business_hours').eq('id', restaurantId).single()
      .then(({ data, error }) => !error && setWeek(DAYS.map((d) => parse(data.business_hours?.[d]))));
  }, [restaurantId]);

  const save = async () => {
    if (week.some((t) => !t[0] !== !t[1] || !t[2] !== !t[3])) return toast({ variant: 'destructive', title: T.bad });
    const empty = week.every((t) => t.every((x) => !x));
    const hours = empty ? null : Object.fromEntries(DAYS.map((d, i) => {
      const t = week[i];
      const shifts = [[t[0], t[1]], [t[2], t[3]]].filter((s) => s[0]).map((s) => s.join('-'));
      return [d, shifts.join(',') || 'cerrado'];
    }));
    const { data, error } = await supabase.from('restaurants').update({ business_hours: hours }).eq('id', restaurantId).select('id');
    if (error || !data?.length) return toast({ variant: 'destructive', title: T.fail, description: error?.message });
    return toast({ title: T.ok });
  };

  if (!week) return null;
  return (
    <details className="bg-white text-slate-900 rounded-2xl p-4 mb-4 shadow-sm">
      <summary className="font-bold cursor-pointer">{T.title}</summary>
      <p className="text-xs text-slate-500 my-2">{T.hint}</p>
      {T.days.split(',').map((name, i) => (
        <div key={name} className="flex flex-wrap items-center gap-2 py-1">
          <span className="w-24 text-sm">{name}</span>
          {week[i].map((value, j) => (
            <input key={j} type="time" value={value} aria-label={`${name} ${j + 1}`}
              onChange={(e) => setWeek((w) => w.map((t, d) => (d === i ? t.map((x, k) => (k === j ? e.target.value : x)) : t)))}
              className={`border rounded-lg px-2 py-1 text-sm bg-white ${j === 2 ? 'sm:ml-4' : ''}`} />
          ))}
        </div>
      ))}
      <Button onClick={save} className="mt-2 bg-slate-900 text-white">{T.save}</Button>
    </details>
  );
};

export default StoreHours;
