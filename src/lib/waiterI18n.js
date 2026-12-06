// Textos del panel del mozo (es / pt / en). Se fusionan con translations.js en la Fase 7.
import { useMemo } from 'react';
import { useSettings } from '@/contexts/SettingsContext';

const TXT = {
  es: {
    n_order: 'Pedido del cliente',
    helper_took_txt: 'se encarga de tu comanda de la',
    handoff_q: '¿Te encargás de esta comanda?', accept: 'Aceptar', reject: 'Rechazar', taken_by: 'se encarga',
    helping: 'Ayudando en la mesa de', helped_by: 'ayudó', own_table_qr: 'Esa es tu mesa: abrila desde Mis mesas.', qr_other_closed: 'La mesa del QR no existe o está deshabilitada.',
    waiter: 'Mozo', tables: 'Mesas', alerts: 'Avisos', mine: 'Mis mesas', all: 'Todas', no_mine: 'No tenés mesas asignadas. Mirá todas las mesas.', no_tables: 'No hay mesas.',
    free: 'Libre', busy: 'Ocupada', reserved: 'Reservada', table: 'Mesa', back: 'Volver', take_order: 'Tomar pedido', open_orders: 'Pedidos de la mesa', no_orders: 'Sin pedidos abiertos.',
    total: 'Total', cooking: 'En cocina', pending: 'Enviado', ready: 'Listo', delivered: 'Entregado', deliver: 'Entregar', mark_ready_note: 'Listo para retirar',
    menu: 'Menú', cart: 'Pedido', empty_cart: 'Agregá productos al pedido.', send: 'Enviar a cocina', sending: 'Enviando…', no_menu: 'No hay productos para el salón.', search: 'Buscar…',
    sent_ok: 'Pedido enviado', error: 'Error', logout: 'Salir', done: 'Atendido', no_alerts: 'No hay avisos.',
    n_ready: 'Pedido listo', n_call: 'Te llaman', n_bill: 'Piden la cuenta', other_waiter: 'de', reserved_by: 'Reservada a nombre de', offline: 'Sin conexión: reintentando…',
  },
  pt: {
    n_order: 'Pedido do cliente',
    helper_took_txt: 'assume o seu pedido da',
    handoff_q: 'Você assume este pedido?', accept: 'Aceitar', reject: 'Recusar', taken_by: 'assume',
    helping: 'Ajudando na mesa de', helped_by: 'ajudou', own_table_qr: 'Essa é a sua mesa: abra por Minhas mesas.', qr_other_closed: 'A mesa do QR não existe ou está desativada.',
    waiter: 'Garçom', tables: 'Mesas', alerts: 'Avisos', mine: 'Minhas mesas', all: 'Todas', no_mine: 'Você não tem mesas atribuídas. Veja todas as mesas.', no_tables: 'Não há mesas.',
    free: 'Livre', busy: 'Ocupada', reserved: 'Reservada', table: 'Mesa', back: 'Voltar', take_order: 'Fazer pedido', open_orders: 'Pedidos da mesa', no_orders: 'Sem pedidos abertos.',
    total: 'Total', cooking: 'Na cozinha', pending: 'Enviado', ready: 'Pronto', delivered: 'Entregue', deliver: 'Entregar', mark_ready_note: 'Pronto para retirar',
    menu: 'Cardápio', cart: 'Pedido', empty_cart: 'Adicione produtos ao pedido.', send: 'Enviar para a cozinha', sending: 'Enviando…', no_menu: 'Não há produtos para o salão.', search: 'Buscar…',
    sent_ok: 'Pedido enviado', error: 'Erro', logout: 'Sair', done: 'Atendido', no_alerts: 'Não há avisos.',
    n_ready: 'Pedido pronto', n_call: 'Estão chamando', n_bill: 'Pedem a conta', other_waiter: 'de', reserved_by: 'Reservada em nome de', offline: 'Sem conexão: tentando de novo…',
  },
  en: {
    handoff_q: 'Can you take this order?', accept: 'Accept', reject: 'Decline', taken_by: 'is handling it',
    helping: 'Helping at the table of', helped_by: 'helped', own_table_qr: 'That is your table: open it from My tables.', qr_other_closed: 'The QR table does not exist or is disabled.',
    waiter: 'Waiter', tables: 'Tables', alerts: 'Alerts', mine: 'My tables', all: 'All', no_mine: 'No tables assigned to you. See all tables.', no_tables: 'No tables.',
    free: 'Free', busy: 'Occupied', reserved: 'Reserved', table: 'Table', back: 'Back', take_order: 'Take order', open_orders: 'Table orders', no_orders: 'No open orders.',
    total: 'Total', cooking: 'In kitchen', pending: 'Sent', ready: 'Ready', delivered: 'Served', deliver: 'Serve', mark_ready_note: 'Ready to pick up',
    menu: 'Menu', cart: 'Order', empty_cart: 'Add items to the order.', send: 'Send to kitchen', sending: 'Sending…', no_menu: 'No items for dine-in.', search: 'Search…',
    sent_ok: 'Order sent', error: 'Error', logout: 'Log out', done: 'Handled', no_alerts: 'No alerts.',
    n_ready: 'Order ready', n_call: 'Calling you', n_bill: 'Asking for the bill', other_waiter: 'of', reserved_by: 'Reserved for', offline: 'Offline: retrying…',
  },
};

export const useWaiterT = () => {
  const { lang } = useSettings();
  // La función debe ser estable (cambia solo con el idioma): si se recrea en cada render,
  // los useCallback/useEffect que la usan como dependencia se disparan en bucle (recargas y parpadeo).
  return useMemo(() => {
    const dict = TXT[lang] || TXT.es;
    return (key) => dict[key] || TXT.es[key] || key;
  }, [lang]);
};

export default TXT;
