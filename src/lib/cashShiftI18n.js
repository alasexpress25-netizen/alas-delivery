// Textos de turnos de caja: apertura, retiros e ingresos (es / pt / en). Si falta una clave, cae a español.
import { useMemo } from 'react';
import { useSettings } from '@/contexts/SettingsContext';

const TXT = {
  es: {
    shift_title: 'Turno de caja', shift_open_since: 'Abierto desde', shift_by: 'por',
    shift_none_title: 'No hay un turno de caja abierto',
    shift_none_hint: 'Abrí el turno con el efectivo con el que arrancás. Sin turno abierto no se pueden registrar retiros ni ingresos de efectivo.',
    shift_opening: 'Monto inicial en caja', shift_open_btn: 'Abrir turno', shift_opened: 'Turno abierto',
    shift_initial: 'Monto inicial', shift_withdrawals: 'Retiros', shift_deposits: 'Ingresos de efectivo',
    mov_withdrawal: 'Retiro', mov_deposit: 'Ingreso', mov_new_withdrawal: 'Registrar retiro', mov_new_deposit: 'Registrar ingreso',
    mov_amount: 'Monto', mov_reason: 'Motivo', mov_reason_ph: 'Ej: pago a proveedor, cambio, retiro del dueño',
    mov_save: 'Guardar', mov_cancel: 'Cancelar', mov_saved: 'Movimiento registrado', mov_none: 'Todavía no hay movimientos en este turno.',
    mov_list: 'Movimientos del turno', mov_by: 'Cargó',
    err_generic: 'No se pudo completar la acción', err_forbidden: 'No tenés permiso para esto.',
    err_invalid_amount: 'Ingresá un monto válido.', err_invalid_reason: 'Escribí el motivo (hasta 200 caracteres).',
    err_already_open: 'Ya hay un turno abierto en este local.', err_no_open_shift: 'No hay un turno abierto. Abrilo primero.',
    err_invalid_kind: 'Tipo de movimiento inválido.', err_need_amount: 'Completá un monto mayor a cero.',
  },
  pt: {
    shift_title: 'Turno de caixa', shift_open_since: 'Aberto desde', shift_by: 'por',
    shift_none_title: 'Não há turno de caixa aberto',
    shift_none_hint: 'Abra o turno com o dinheiro com que você começa. Sem turno aberto não é possível registrar retiradas nem entradas de dinheiro.',
    shift_opening: 'Valor inicial no caixa', shift_open_btn: 'Abrir turno', shift_opened: 'Turno aberto',
    shift_initial: 'Valor inicial', shift_withdrawals: 'Retiradas', shift_deposits: 'Entradas de dinheiro',
    mov_withdrawal: 'Retirada', mov_deposit: 'Entrada', mov_new_withdrawal: 'Registrar retirada', mov_new_deposit: 'Registrar entrada',
    mov_amount: 'Valor', mov_reason: 'Motivo', mov_reason_ph: 'Ex: pagamento a fornecedor, troco, retirada do dono',
    mov_save: 'Salvar', mov_cancel: 'Cancelar', mov_saved: 'Movimentação registrada', mov_none: 'Ainda não há movimentações neste turno.',
    mov_list: 'Movimentações do turno', mov_by: 'Lançou',
    err_generic: 'Não foi possível concluir a ação', err_forbidden: 'Você não tem permissão para isso.',
    err_invalid_amount: 'Informe um valor válido.', err_invalid_reason: 'Escreva o motivo (até 200 caracteres).',
    err_already_open: 'Já há um turno aberto neste local.', err_no_open_shift: 'Não há turno aberto. Abra-o primeiro.',
    err_invalid_kind: 'Tipo de movimentação inválido.', err_need_amount: 'Informe um valor maior que zero.',
  },
  en: {
    shift_title: 'Cash shift', shift_open_since: 'Open since', shift_by: 'by',
    shift_none_title: 'There is no open cash shift',
    shift_none_hint: 'Open the shift with the cash you start with. Without an open shift you cannot record cash withdrawals or deposits.',
    shift_opening: 'Opening cash amount', shift_open_btn: 'Open shift', shift_opened: 'Shift opened',
    shift_initial: 'Opening amount', shift_withdrawals: 'Withdrawals', shift_deposits: 'Cash deposits',
    mov_withdrawal: 'Withdrawal', mov_deposit: 'Deposit', mov_new_withdrawal: 'Record withdrawal', mov_new_deposit: 'Record deposit',
    mov_amount: 'Amount', mov_reason: 'Reason', mov_reason_ph: 'E.g. supplier payment, change, owner withdrawal',
    mov_save: 'Save', mov_cancel: 'Cancel', mov_saved: 'Movement recorded', mov_none: 'No movements in this shift yet.',
    mov_list: 'Shift movements', mov_by: 'Entered by',
    err_generic: 'The action could not be completed', err_forbidden: "You don't have permission for this.",
    err_invalid_amount: 'Enter a valid amount.', err_invalid_reason: 'Write the reason (up to 200 characters).',
    err_already_open: 'There is already an open shift at this location.', err_no_open_shift: 'There is no open shift. Open one first.',
    err_invalid_kind: 'Invalid movement type.', err_need_amount: 'Enter an amount greater than zero.',
  },
};

export const useShiftT = () => {
  const { lang } = useSettings();
  return useMemo(() => {
    const dict = TXT[lang] || TXT.es;
    return (key) => dict[key] || TXT.es[key] || key;
  }, [lang]);
};

export default TXT;
