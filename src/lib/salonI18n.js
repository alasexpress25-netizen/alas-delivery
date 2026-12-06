// Textos del salón (es / pt / en). Se fusionan con translations.js en la Fase 7.
import { useMemo } from 'react';
import { useSettings } from '@/contexts/SettingsContext';

const TXT = {
  es: {
    manage_modules: 'Administrar en Módulos', salon_on: 'Salón activo', salon_off: 'Salón desactivado', salon_hint: 'Activalo para usar mesas, mozos y pedidos desde la mesa.',
    activate: 'Activar', deactivate: 'Desactivar',
    tables: 'Mesas', add_tables: 'Agregar mesas', add_tables_ph: 'Ej: 5  o  1-10', add: 'Agregar',
    no_tables: 'Todavía no hay mesas.', free: 'Libre', busy: 'Ocupada', reserved: 'Reservada', inactive: 'Inactiva',
    set_free: 'Liberar', set_busy: 'Ocupar', disable: 'Deshabilitar', enable: 'Habilitar', remove: 'Eliminar',
    confirm_remove_table: '¿Eliminar la mesa? También se borra su QR y su asignación.', table: 'Mesa',
    reservations: 'Reservas', new_reservation: 'Nueva reserva', name: 'Nombre', phone: 'Teléfono', people: 'Personas',
    when: 'Día y hora', notes: 'Notas', save: 'Guardar', pick_table: 'Elegí una mesa', no_reservations: 'No hay reservas próximas.',
    pending: 'Pendiente', confirmed: 'Confirmada', seated: 'Sentada', cancelled: 'Cancelada', no_show: 'No llegó',
    confirm: 'Confirmar', seat: 'Sentar', cancel: 'Cancelar', need_fields: 'Completá mesa, nombre y fecha.',
    bad_number: 'Número de mesa no válido (1 a 999, hasta 100 a la vez).', created: 'Listo', error: 'Error',
    staff: 'Mozos', add_waiter: 'Agregar mozo', waiter_name: 'Nombre del mozo', no_waiters: 'Todavía no hay mozos.',
    has_pin: 'PIN configurado', no_pin: 'Sin PIN', set_pin: 'Fijar PIN', new_pin: 'PIN de 4 a 8 dígitos', pin_saved: 'PIN guardado',
    pin_rule: 'El PIN debe tener entre 4 y 8 dígitos.', inactive_w: 'De baja', assign: 'Asignación de mesas', unassigned: 'Sin asignar',
    assign_hint: 'Cada mesa tiene un mozo. Sus pedidos y avisos le llegan a él.',
    deactivate_w: 'Dar de baja', reactivate_w: 'Reactivar',
    qr_print_title: 'Escaneá y hacé tu pedido', qr_print_table: 'Mesa', qr_print_sub: 'Cada persona pide y paga lo suyo',
    qr_tables_hint: 'Varias personas de la misma mesa pueden escanear: cada una pide y paga lo suyo.',
    ch_salon: 'Salón', ch_delivery: 'Delivery y retiro', ch_counter: 'Mostrador', by_method: 'Por medio de pago',
    pay_status_title: 'Estado del cobro', pay_status_paid: 'Cobrado', pay_status_cancelled: 'Cancelado', pay_status_not_delivered: 'No entregado', pay_status_rejected: 'Rechazado', pay_status_not_paid: 'No pagó', pay_status_courtesy: 'Cortesía / familiar',
    pay_status_reason: 'Motivo (opcional)', pay_status_save: 'Guardar estado', pay_status_saved: 'Estado actualizado', pay_status_error: 'No se pudo cambiar el estado',
    pay_status_hint: 'Solo los cobros en estado «Cobrado» suman al total recaudado.',
    pay_status_confirm_order: 'El pedido también quedará cancelado (cocina y delivery). ¿Continuar?', not_collected: 'No cobrado', changed_by: 'Cambiado por', no_collected_total: 'No suma al total',
    qr_tables: 'QR de mesas', qr_waiter: 'Acceso de mozos', qr_waiter_desc: 'Los mozos entran con su nombre y PIN',
    qr_table_desc: 'El cliente pide desde su celular',
  },
  pt: {
    manage_modules: 'Gerenciar em Módulos', salon_on: 'Salão ativo', salon_off: 'Salão desativado', salon_hint: 'Ative para usar mesas, garçons e pedidos pela mesa.',
    activate: 'Ativar', deactivate: 'Desativar',
    tables: 'Mesas', add_tables: 'Adicionar mesas', add_tables_ph: 'Ex: 5  ou  1-10', add: 'Adicionar',
    no_tables: 'Ainda não há mesas.', free: 'Livre', busy: 'Ocupada', reserved: 'Reservada', inactive: 'Inativa',
    set_free: 'Liberar', set_busy: 'Ocupar', disable: 'Desabilitar', enable: 'Habilitar', remove: 'Excluir',
    confirm_remove_table: 'Excluir a mesa? O QR e a atribuição também serão apagados.', table: 'Mesa',
    reservations: 'Reservas', new_reservation: 'Nova reserva', name: 'Nome', phone: 'Telefone', people: 'Pessoas',
    when: 'Dia e hora', notes: 'Observações', save: 'Salvar', pick_table: 'Escolha uma mesa', no_reservations: 'Não há reservas próximas.',
    pending: 'Pendente', confirmed: 'Confirmada', seated: 'Sentada', cancelled: 'Cancelada', no_show: 'Não veio',
    confirm: 'Confirmar', seat: 'Sentar', cancel: 'Cancelar', need_fields: 'Preencha mesa, nome e data.',
    bad_number: 'Número de mesa inválido (1 a 999, até 100 por vez).', created: 'Pronto', error: 'Erro',
    staff: 'Garçons', add_waiter: 'Adicionar garçom', waiter_name: 'Nome do garçom', no_waiters: 'Ainda não há garçons.',
    has_pin: 'PIN configurado', no_pin: 'Sem PIN', set_pin: 'Definir PIN', new_pin: 'PIN de 4 a 8 dígitos', pin_saved: 'PIN salvo',
    pin_rule: 'O PIN deve ter entre 4 e 8 dígitos.', inactive_w: 'Desligado', assign: 'Atribuição de mesas', unassigned: 'Sem atribuir',
    assign_hint: 'Cada mesa tem um garçom. Os pedidos e avisos chegam para ele.',
    deactivate_w: 'Desligar', reactivate_w: 'Reativar',
    qr_print_title: 'Escaneie e faça o seu pedido', qr_print_table: 'Mesa', qr_print_sub: 'Cada pessoa pede e paga o que é seu',
    qr_tables_hint: 'Várias pessoas da mesma mesa podem escanear: cada uma pede e paga o que é seu.',
    ch_salon: 'Salão', ch_delivery: 'Delivery e retirada', ch_counter: 'Balcão', by_method: 'Por forma de pagamento',
    pay_status_title: 'Status da cobrança', pay_status_paid: 'Cobrado', pay_status_cancelled: 'Cancelado', pay_status_not_delivered: 'Não entregue', pay_status_rejected: 'Recusado', pay_status_not_paid: 'Não pagou', pay_status_courtesy: 'Cortesia / família',
    pay_status_reason: 'Motivo (opcional)', pay_status_save: 'Salvar status', pay_status_saved: 'Status atualizado', pay_status_error: 'Não foi possível mudar o status',
    pay_status_hint: 'Só as cobranças «Cobrado» entram no total arrecadado.',
    pay_status_confirm_order: 'O pedido também ficará cancelado (cozinha e delivery). Continuar?', not_collected: 'Não cobrado', changed_by: 'Alterado por', no_collected_total: 'Não soma no total',
    qr_tables: 'QR das mesas', qr_waiter: 'Acesso dos garçons', qr_waiter_desc: 'Os garçons entram com nome e PIN',
    qr_table_desc: 'O cliente pede pelo celular',
  },
  en: {
    manage_modules: 'Manage in Modules', salon_on: 'Dine-in on', salon_off: 'Dine-in off', salon_hint: 'Turn it on to use tables, waiters and table ordering.',
    activate: 'Turn on', deactivate: 'Turn off',
    tables: 'Tables', add_tables: 'Add tables', add_tables_ph: 'E.g. 5  or  1-10', add: 'Add',
    no_tables: 'No tables yet.', free: 'Free', busy: 'Occupied', reserved: 'Reserved', inactive: 'Inactive',
    set_free: 'Free up', set_busy: 'Occupy', disable: 'Disable', enable: 'Enable', remove: 'Delete',
    confirm_remove_table: 'Delete this table? Its QR and assignment are removed too.', table: 'Table',
    reservations: 'Reservations', new_reservation: 'New reservation', name: 'Name', phone: 'Phone', people: 'Guests',
    when: 'Date and time', notes: 'Notes', save: 'Save', pick_table: 'Pick a table', no_reservations: 'No upcoming reservations.',
    pending: 'Pending', confirmed: 'Confirmed', seated: 'Seated', cancelled: 'Cancelled', no_show: 'No-show',
    confirm: 'Confirm', seat: 'Seat', cancel: 'Cancel', need_fields: 'Fill in table, name and date.',
    bad_number: 'Invalid table number (1 to 999, up to 100 at once).', created: 'Done', error: 'Error',
    staff: 'Waiters', add_waiter: 'Add waiter', waiter_name: 'Waiter name', no_waiters: 'No waiters yet.',
    has_pin: 'PIN set', no_pin: 'No PIN', set_pin: 'Set PIN', new_pin: '4 to 8 digit PIN', pin_saved: 'PIN saved',
    pin_rule: 'The PIN must be 4 to 8 digits.', inactive_w: 'Deactivated', assign: 'Table assignment', unassigned: 'Unassigned',
    assign_hint: 'Each table has one waiter. Their orders and alerts go to that waiter.',
    deactivate_w: 'Deactivate', reactivate_w: 'Reactivate',
    qr_print_title: 'Scan and place your order', qr_print_table: 'Table', qr_print_sub: 'Everyone orders and pays for their own',
    qr_tables_hint: 'Several people at the same table can scan: each one orders and pays for their own.',
    ch_salon: 'Dining room', ch_delivery: 'Delivery and pickup', ch_counter: 'Counter', by_method: 'By payment method',
    pay_status_title: 'Payment status', pay_status_paid: 'Collected', pay_status_cancelled: 'Cancelled', pay_status_not_delivered: 'Not delivered', pay_status_rejected: 'Rejected', pay_status_not_paid: 'Did not pay', pay_status_courtesy: 'Complimentary / family',
    pay_status_reason: 'Reason (optional)', pay_status_save: 'Save status', pay_status_saved: 'Status updated', pay_status_error: 'Could not change the status',
    pay_status_hint: 'Only payments marked “Collected” count toward the total collected.',
    pay_status_confirm_order: 'The order will also be cancelled (kitchen and delivery). Continue?', not_collected: 'Not collected', changed_by: 'Changed by', no_collected_total: 'Not in total',
    qr_tables: 'Table QRs', qr_waiter: 'Waiter access', qr_waiter_desc: 'Waiters sign in with name and PIN',
    qr_table_desc: 'Customers order from their phone',
  },
};

export const useSalonT = () => {
  const { lang } = useSettings();
  // La función debe ser estable (cambia solo con el idioma): si se recrea en cada render,
  // los useCallback/useEffect que la usan como dependencia se disparan en bucle (recargas y parpadeo).
  return useMemo(() => {
    const dict = TXT[lang] || TXT.es;
    return (key) => dict[key] || TXT.es[key] || key;
  }, [lang]);
};

export default TXT;
