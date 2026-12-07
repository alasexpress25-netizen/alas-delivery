import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { useToast } from '@/components/ui/use-toast';

const TXT = {
  es: ['Pausar pedidos', 'Pedidos en pausa: reanudar', 'Mensaje para el cliente (opcional)', 'No se pudo cambiar'],
  pt: ['Pausar pedidos', 'Pedidos pausados: retomar', 'Mensagem para o cliente (opcional)', 'Não foi possível alterar'],
  en: ['Pause orders', 'Orders paused: resume', 'Message for customers (optional)', 'Could not update'],
};

// Pausa los pedidos online (tienda y bots). El personal puede seguir cargando pedidos.
const PauseOrders = ({ restaurantId }) => {
  const { lang } = useSettings();
  const { toast } = useToast();
  const [pause, resume, ask, fail] = TXT[lang] || TXT.es;
  const [paused, setPaused] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('store_status', { p_key: restaurantId });
    if (data) setPaused(data.paused);
  }, [restaurantId]);
  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  const toggle = async () => {
    const message = paused ? null : window.prompt(ask, '');
    if (!paused && message === null) return;
    const { error } = await supabase.rpc('set_orders_paused', { p_paused: !paused, p_message: message });
    if (error) toast({ variant: 'destructive', title: fail, description: error.message });
    load();
  };

  return (
    <button type="button" onClick={toggle}
      className={`fixed bottom-20 left-4 z-40 rounded-full text-sm font-bold px-4 py-3 shadow-lg ${paused ? 'bg-amber-400 text-slate-900' : 'bg-slate-800 text-white'}`}>
      {paused ? resume : pause}
    </button>
  );
};

export default PauseOrders;
