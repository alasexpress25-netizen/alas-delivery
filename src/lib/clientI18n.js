// Textos de la pantalla del cliente en la mesa (es / pt). Si falta un idioma o una clave, cae a español.
import { useMemo } from 'react';
import { useSettings } from '@/contexts/SettingsContext';

const TXT = {
  es: {
    table: 'Mesa', menu: 'Menú', my_table: 'Mi mesa', search: 'Buscar…', loading: 'Cargando…', retry: 'Reintentar',
    add: 'Agregar', cart: 'Tu pedido', send: 'Enviar pedido', sending: 'Enviando…', empty_cart: 'Todavía no agregaste nada.', items: 'productos',
    sent_ok: '¡Pedido enviado! Ya está en cocina.', sent_bar: '¡Pedido enviado! El mozo te lo lleva enseguida.',
    open_orders: 'Pedidos de la mesa', no_orders: 'Todavía no hay pedidos en esta mesa.', total: 'Total de la mesa',
    s_pending: 'Enviado a cocina', s_cooking: 'Preparando', s_ready: 'Listo, ya te lo llevan', s_delivered: 'Entregado',
    call_waiter: 'Llamar al mozo', ask_bill: 'Pedir la cuenta', called: 'Avisamos al mozo', billed: 'Pedimos la cuenta al mozo', already: 'Ya avisamos, el mozo va en camino',
    ready_alert: '¡Tu pedido está listo!', notify_me: 'Avisarme cuando esté listo', notify_on: 'Listo: te avisamos al celular cuando tu pedido esté listo.', staff: 'Soy del personal',
    pay_title: 'Pagar la cuenta', pay_btn: 'Pagar', pay_pick: 'Elegí cómo querés pagar', pay_total: 'Total a pagar',
    pay_waiting: 'Esperando que el cajero confirme tu pago', pay_cancel: 'Cancelar', pay_accepted: '¡Pago aceptado! Gracias por tu visita.',
    pay_rejected: 'El cajero no pudo confirmar tu pago', pay_try_again: 'Elegí un medio de pago para intentar de nuevo.',
    pay_pix_hint: 'Pagá con Pix desde la app de tu banco y esperá la confirmación.', pay_pix_key: 'Clave Pix', pay_holder: 'Titular',
    pay_transfer_hint: 'Hacé la transferencia a este alias y esperá la confirmación.', pay_alias: 'Alias',
    pay_cash_hint: 'El cajero o el mozo va a pasar por tu mesa.', pay_copy: 'Copiar', pay_copied: 'Copiado',
    e_nothing_to_pay: 'No hay nada para pagar en esta mesa.', e_bad_method: 'Ese medio de pago no está disponible.',
    no_menu: 'No hay productos disponibles.', error: 'Error', offline: 'Sin conexión: reintentando…',
    e_salon_unavailable: 'Este local no está tomando pedidos desde la mesa por el momento. Pedile al mozo.',
    e_table_not_found: 'Esta mesa no existe o está deshabilitada. Pedile al mozo.',
    e_table_reserved: 'Esta mesa está reservada. Pedile al mozo que te la habilite.',
    e_restaurant_not_found: 'No encontramos este local. Revisá el código QR.',
    e_rate_limited: 'Demasiados pedidos seguidos. Esperá unos minutos o llamá al mozo.',
    e_table_full: 'Esta mesa llegó al máximo de pedidos abiertos. Pedile al mozo.',
    scan_and_order: 'Escaneá y hacé tu pedido. Cada persona de la mesa pide y paga lo suyo.', your_name: 'Tu nombre (opcional)',
    my_orders: 'Tus pedidos', my_total: 'Tu total',
    e_generic: 'No pudimos completar la acción. Probá de nuevo o llamá al mozo.',
    sold_out_title: 'Se agotó un producto', sold_out_review: 'Lo sacamos de tu pedido. Revisalo y volvé a enviarlo.',
    e_items_sold_out: 'Se agotó un producto de tu pedido. Revisalo y volvé a enviarlo.',
    cancel_order: 'Cancelar pedido', cancel_hint: 'Podés cancelarlo hasta que la cocina empiece a prepararlo.',
    cancel_confirm: '¿Seguro que querés cancelar este pedido?', cancelling: 'Cancelando…', cancel_ok: 'Pedido cancelado.',
    cancel_in_kitchen: 'Tu pedido ya entró a cocina y no puede cancelarse.', e_in_kitchen: 'Tu pedido ya entró a cocina y no puede cancelarse.',
  },
  pt: {
    table: 'Mesa', menu: 'Cardápio', my_table: 'Minha mesa', search: 'Buscar…', loading: 'Carregando…', retry: 'Tentar de novo',
    add: 'Adicionar', cart: 'Seu pedido', send: 'Enviar pedido', sending: 'Enviando…', empty_cart: 'Você ainda não adicionou nada.', items: 'produtos',
    sent_ok: 'Pedido enviado! Já está na cozinha.', sent_bar: 'Pedido enviado! O garçom já leva até você.',
    open_orders: 'Pedidos da mesa', no_orders: 'Ainda não há pedidos nesta mesa.', total: 'Total da mesa',
    s_pending: 'Enviado para a cozinha', s_cooking: 'Preparando', s_ready: 'Pronto, já estão levando', s_delivered: 'Entregue',
    call_waiter: 'Chamar o garçom', ask_bill: 'Pedir a conta', called: 'Avisamos o garçom', billed: 'Pedimos a conta ao garçom', already: 'Já avisamos, o garçom está a caminho',
    ready_alert: 'Seu pedido está pronto!', notify_me: 'Avisar quando estiver pronto', notify_on: 'Pronto: avisamos no seu celular quando o pedido estiver pronto.', staff: 'Sou da equipe',
    pay_title: 'Pagar a conta', pay_btn: 'Pagar', pay_pick: 'Escolha como quer pagar', pay_total: 'Total a pagar',
    pay_waiting: 'Aguardando o caixa confirmar o seu pagamento', pay_cancel: 'Cancelar', pay_accepted: 'Pagamento aceito! Obrigado pela visita.',
    pay_rejected: 'O caixa não conseguiu confirmar o seu pagamento', pay_try_again: 'Escolha uma forma de pagamento para tentar de novo.',
    pay_pix_hint: 'Pague com Pix no app do seu banco e aguarde a confirmação.', pay_pix_key: 'Chave Pix', pay_holder: 'Titular',
    pay_transfer_hint: 'Faça a transferência para este alias e aguarde a confirmação.', pay_alias: 'Alias',
    pay_cash_hint: 'O caixa ou o garçom vai passar pela sua mesa.', pay_copy: 'Copiar', pay_copied: 'Copiado',
    e_nothing_to_pay: 'Não há nada para pagar nesta mesa.', e_bad_method: 'Essa forma de pagamento não está disponível.',
    no_menu: 'Não há produtos disponíveis.', error: 'Erro', offline: 'Sem conexão: tentando de novo…',
    e_salon_unavailable: 'Este local não está recebendo pedidos pela mesa no momento. Fale com o garçom.',
    e_table_not_found: 'Esta mesa não existe ou está desativada. Fale com o garçom.',
    e_table_reserved: 'Esta mesa está reservada. Peça ao garçom para liberá-la.',
    e_restaurant_not_found: 'Não encontramos este local. Verifique o QR code.',
    e_rate_limited: 'Muitos pedidos seguidos. Aguarde alguns minutos ou chame o garçom.',
    e_table_full: 'Esta mesa atingiu o máximo de pedidos abertos. Fale com o garçom.',
    scan_and_order: 'Escaneie e faça o seu pedido. Cada pessoa da mesa pede e paga o que é seu.', your_name: 'Seu nome (opcional)',
    my_orders: 'Seus pedidos', my_total: 'Seu total',
    e_generic: 'Não foi possível concluir a ação. Tente de novo ou chame o garçom.',
    sold_out_title: 'Um produto esgotou', sold_out_review: 'Retiramos do seu pedido. Revise e envie de novo.',
    e_items_sold_out: 'Um produto do seu pedido esgotou. Revise e envie de novo.',
    cancel_order: 'Cancelar pedido', cancel_hint: 'Você pode cancelar até a cozinha começar a preparar.',
    cancel_confirm: 'Tem certeza que quer cancelar este pedido?', cancelling: 'Cancelando…', cancel_ok: 'Pedido cancelado.',
    cancel_in_kitchen: 'Seu pedido já entrou na cozinha e não pode ser cancelado.', e_in_kitchen: 'Seu pedido já entrou na cozinha e não pode ser cancelado.',
  },
};

export const useClientT = () => {
  const { lang } = useSettings();
  // La función debe ser estable (cambia solo con el idioma): si se recrea en cada render,
  // los useCallback/useEffect que la usan como dependencia se disparan en bucle (recargas y parpadeo).
  return useMemo(() => {
    const dict = TXT[lang] || TXT.es;
    return (key) => dict[key] || TXT.es[key] || key;
  }, [lang]);
};

export default TXT;
