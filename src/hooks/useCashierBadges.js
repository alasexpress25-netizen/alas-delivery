import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { reconnectHandler, useReconnectRefresh } from '@/hooks/useReconnectRefresh';

const STOCK_TYPES = ['stock_movement', 'stock_low']; // movimiento de stock + producto que llegó al mínimo

// Contadores de la caja (estilo WhatsApp) para las solapas:
//  - tables: mesas que necesitan al cajero ahora (piden pagar o pidieron la cuenta).
//  - stock:  movimientos de stock y productos en mínimo que todavía no vio (se borran al abrir la solapa Inventario).
// Los calcula el panel (no cada solapa) porque una solapa cerrada no está montada y no podría avisar.
export function useCashierBadges({ restaurantId, salonOn, inventoryOn, activeTab }) {
  const [tables, setTables] = useState(0);
  const [stock, setStock] = useState(0);
  const tabRef = useRef(activeTab);
  const lastRun = useRef(0);

  useEffect(() => { tabRef.current = activeTab; }, [activeTab]);

  const loadTables = useCallback(async () => {
    if (!restaurantId || !salonOn) { setTables(0); return; }
    const { data, error } = await supabase.rpc('cashier_open_tables');
    if (error || !Array.isArray(data)) return; // sin conexión: se deja el número anterior
    const pending = data.filter((t) => {
      const reqs = Array.isArray(t.pay_requests) ? t.pay_requests.length : 0;
      return reqs > 0 || t.bill_requested === true;
    });
    setTables(pending.length);
  }, [restaurantId, salonOn]);

  const loadStock = useCallback(async () => {
    if (!restaurantId || !inventoryOn) { setStock(0); return; }
    // Con la solapa Inventario abierta se consideran vistos al instante
    if (tabRef.current === 'inventory') {
      await supabase.from('notifications').update({ status: 'read' })
        .eq('restaurant_id', restaurantId).in('type', STOCK_TYPES).eq('status', 'sent');
      setStock(0);
      return;
    }
    const { count, error } = await supabase.from('notifications').select('id', { count: 'exact', head: true })
      .eq('restaurant_id', restaurantId).in('type', STOCK_TYPES).eq('status', 'sent');
    if (!error) setStock(count || 0);
  }, [restaurantId, inventoryOn]);

  const loadAll = useCallback(() => {
    lastRun.current = Date.now();
    loadTables();
    loadStock();
  }, [loadTables, loadStock]);

  // Al entrar a Inventario se marcan como vistos; al salir, el contador arranca de cero
  useEffect(() => { if (activeTab === 'inventory') loadStock(); }, [activeTab, loadStock]);

  useReconnectRefresh(loadAll);

  useEffect(() => {
    if (!restaurantId) return undefined;
    loadAll();
    let timer = null;
    const soon = () => { clearTimeout(timer); timer = setTimeout(loadAll, 400); };
    const f = `restaurant_id=eq.${restaurantId}`;
    const ch = supabase.channel(`cashier_badges_${restaurantId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'table_payment_requests', filter: f }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: f }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: f }, soon)
      .subscribe(reconnectHandler(loadAll));
    const poll = setInterval(() => { if (document.visibilityState === 'visible') loadAll(); }, 30000);
    const onVis = () => { if (document.visibilityState === 'visible' && Date.now() - lastRun.current > 5000) loadAll(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearTimeout(timer); clearInterval(poll); supabase.removeChannel(ch); document.removeEventListener('visibilitychange', onVis); };
  }, [restaurantId, loadAll]);

  return { tables, stock, total: tables + stock };
}

export default useCashierBadges;
