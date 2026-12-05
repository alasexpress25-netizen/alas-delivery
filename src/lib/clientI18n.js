// Textos de la pantalla del cliente en la mesa (es / pt). Si falta un idioma o una clave, cae a español.
import { useSettings } from '@/contexts/SettingsContext';

const TXT = {
  es: {
    table: 'Mesa', menu: 'Menú', my_table: 'Mi mesa', search: 'Buscar…', loading: 'Cargando…', retry: 'Reintentar',
    add: 'Agregar', cart: 'Tu pedido', send: 'Enviar pedido', sending: 'Enviando…', empty_cart: 'Todavía no agregaste nada.', items: 'productos',
    sent_ok: '¡Pedido enviado! Ya está en cocina.', sent_bar: '¡Pedido enviado! El mozo te lo lleva enseguida.',
    open_orders: 'Pedidos de la mesa', no_orders: 'Todavía no hay pedidos en esta mesa.', total: 'Total de la mesa',
    s_pending: 'Enviado a cocina', s_cooking: 'Preparando', s_ready: 'Listo, ya te lo llevan', s_delivered: 'Entregado',
    call_waiter: 'Llamar al mozo', ask_bill: 'Pedir la cuenta', called: 'Avisamos al mozo', billed: 'Pedimos la cuenta al mozo', already: 'Ya avisamos, el mozo va en camino',
    ready_alert: '¡Tu pedido está listo!', notify_me: 'Avisarme cuando esté listo', staff: 'Soy del personal',
    no_menu: 'No hay productos disponibles.', error: 'Error', offline: 'Sin conexión: reintentando…',
    e_salon_unavailable: 'Este local no está tomando pedidos desde la mesa por el momento. Pedile al mozo.',
    e_table_not_found: 'Esta mesa no existe o está deshabilitada. Pedile al mozo.',
    e_table_reserved: 'Esta mesa está reservada. Pedile al mozo que te la habilite.',
    e_restaurant_not_found: 'No encontramos este local. Revisá el código QR.',
    e_rate_limited: 'Demasiados pedidos seguidos. Esperá unos minutos o llamá al mozo.',
    e_generic: 'No pudimos completar la acción. Probá de nuevo o llamá al mozo.',
  },
  pt: {
    table: 'Mesa', menu: 'Cardápio', my_table: 'Minha mesa', search: 'Buscar…', loading: 'Carregando…', retry: 'Tentar de novo',
    add: 'Adicionar', cart: 'Seu pedido', send: 'Enviar pedido', sending: 'Enviando…', empty_cart: 'Você ainda não adicionou nada.', items: 'produtos',
    sent_ok: 'Pedido enviado! Já está na cozinha.', sent_bar: 'Pedido enviado! O garçom já leva até você.',
    open_orders: 'Pedidos da mesa', no_orders: 'Ainda não há pedidos nesta mesa.', total: 'Total da mesa',
    s_pending: 'Enviado para a cozinha', s_cooking: 'Preparando', s_ready: 'Pronto, já estão levando', s_delivered: 'Entregue',
    call_waiter: 'Chamar o garçom', ask_bill: 'Pedir a conta', called: 'Avisamos o garçom', billed: 'Pedimos a conta ao garçom', already: 'Já avisamos, o garçom está a caminho',
    ready_alert: 'Seu pedido está pronto!', notify_me: 'Avisar quando estiver pronto', staff: 'Sou da equipe',
    no_menu: 'Não há produtos disponíveis.', error: 'Erro', offline: 'Sem conexão: tentando de novo…',
    e_salon_unavailable: 'Este local não está recebendo pedidos pela mesa no momento. Fale com o garçom.',
    e_table_not_found: 'Esta mesa não existe ou está desativada. Fale com o garçom.',
    e_table_reserved: 'Esta mesa está reservada. Peça ao garçom para liberá-la.',
    e_restaurant_not_found: 'Não encontramos este local. Verifique o QR code.',
    e_rate_limited: 'Muitos pedidos seguidos. Aguarde alguns minutos ou chame o garçom.',
    e_generic: 'Não foi possível concluir a ação. Tente de novo ou chame o garçom.',
  },
};

export const useClientT = () => {
  const { lang } = useSettings();
  const dict = TXT[lang] || TXT.es;
  return (key) => dict[key] || TXT.es[key] || key;
};

export default TXT;
