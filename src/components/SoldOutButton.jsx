import React, { useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { useToast } from '@/components/ui/use-toast';
import PauseOrders from '@/components/PauseOrders';

const TXT = {
  es: ['Agotados', 'Cerrar', 'Disponible', 'Agotado', 'Buscar plato', 'No se pudo cambiar'],
  pt: ['Esgotados', 'Fechar', 'Disponível', 'Esgotado', 'Buscar prato', 'Não foi possível alterar'],
  en: ['Sold out', 'Close', 'Available', 'Sold out', 'Search dish', 'Could not update'],
};

// Botón flotante para marcar platos agotados (admin, caja y cocina)
const SoldOutButton = ({ restaurantId }) => {
  const { lang } = useSettings();
  const { toast } = useToast();
  const [title, close, yes, no, search, fail] = TXT[lang] || TXT.es;
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [q, setQ] = useState('');

  const load = async () => {
    const { data, error } = await supabase.from('menu_items').select('id,name,sold_out').eq('restaurant_id', restaurantId).order('name');
    if (error) toast({ variant: 'destructive', title: fail, description: error.message });
    else setItems(data);
  };
  const toggle = async (m) => {
    const { error } = await supabase.rpc('set_menu_item_sold_out', { p_id: m.id, p_sold_out: !m.sold_out });
    if (error) toast({ variant: 'destructive', title: fail, description: error.message });
    load();
  };
  if (!restaurantId) return null;
  return (<>
    <PauseOrders restaurantId={restaurantId} />
    <button type="button" onClick={() => { setOpen(true); load(); }}
      className="fixed bottom-4 left-4 z-40 rounded-full bg-red-600 text-white text-sm font-bold px-4 py-3 shadow-lg">{title}</button>
    {open && (
      <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
        <div className="bg-white text-slate-900 rounded-2xl w-full max-w-md max-h-[80vh] flex flex-col p-4 gap-3">
          <div className="flex justify-between items-center"><h2 className="font-bold">{title}</h2>
            <button type="button" onClick={() => setOpen(false)} className="text-sm underline">{close}</button></div>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={search} className="border rounded-lg px-3 py-2 bg-white" />
          <div className="overflow-y-auto divide-y">
            {items.filter((m) => m.name.toLowerCase().includes(q.toLowerCase())).map((m) => (
              <div key={m.id} className="flex justify-between items-center gap-3 py-2">
                <span className="text-sm">{m.name}</span>
                <button type="button" onClick={() => toggle(m)} aria-pressed={m.sold_out}
                  className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${m.sold_out ? 'bg-red-600 text-white' : 'bg-green-100 text-green-800'}`}>{m.sold_out ? no : yes}</button>
              </div>
            ))}
          </div>
        </div>
      </div>
    )}
  </>);
};

export default SoldOutButton;
