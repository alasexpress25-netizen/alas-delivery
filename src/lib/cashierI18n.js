// Textos del cobro de salón en caja (es / pt). El inglés cae a español por ahora.
import { useSettings } from '@/contexts/SettingsContext';

const TXT = {
  es: {
    tab: 'Mesas', title: 'Cobro de mesas', none: 'No hay mesas con cuenta abierta.', table: 'Mesa', waiter: 'Mozo',
    bill_asked: 'Pidió la cuenta', helped: 'ayudó', kitchen_pending: 'Sin entregar', all: 'Todas las comandas', select_all: 'Seleccionar todo',
    subtotal: 'Subtotal', extra_discount: 'Descuento extra (%)', method: 'Medio de pago', total_to_pay: 'Total a cobrar',
    collect: 'Cobrar', collecting: 'Cobrando…', collected: 'Cobro registrado', table_freed: 'La mesa quedó libre.', table_open: 'La mesa sigue con comandas abiertas.',
    pick_orders: 'Elegí al menos una comanda.', pick_method: 'Elegí un medio de pago.', bad_discount: 'El descuento va de 0 a 100.',
    refresh: 'Actualizar', error: 'Error', modifier_discount: 'descuento', modifier_tax: 'recargo', unit: 'u.', offline: 'Sin conexión: reintentando…',
    confirm_title: 'Confirmar cobro', cancel: 'Cancelar', source_qr: 'Cliente', order_time: 'Hora',
  },
  pt: {
    tab: 'Mesas', title: 'Cobrança das mesas', none: 'Não há mesas com conta aberta.', table: 'Mesa', waiter: 'Garçom',
    bill_asked: 'Pediu a conta', helped: 'ajudou', kitchen_pending: 'Não entregue', all: 'Todas as comandas', select_all: 'Selecionar tudo',
    subtotal: 'Subtotal', extra_discount: 'Desconto extra (%)', method: 'Forma de pagamento', total_to_pay: 'Total a cobrar',
    collect: 'Cobrar', collecting: 'Cobrando…', collected: 'Cobrança registrada', table_freed: 'A mesa ficou livre.', table_open: 'A mesa ainda tem comandas abertas.',
    pick_orders: 'Escolha pelo menos uma comanda.', pick_method: 'Escolha uma forma de pagamento.', bad_discount: 'O desconto vai de 0 a 100.',
    refresh: 'Atualizar', error: 'Erro', modifier_discount: 'desconto', modifier_tax: 'acréscimo', unit: 'un.', offline: 'Sem conexão: tentando de novo…',
    confirm_title: 'Confirmar cobrança', cancel: 'Cancelar', source_qr: 'Cliente', order_time: 'Hora',
  },
};

export const useCashierT = () => {
  const { lang } = useSettings();
  const dict = TXT[lang] || TXT.es;
  return (key) => dict[key] || TXT.es[key] || key;
};

export default TXT;
