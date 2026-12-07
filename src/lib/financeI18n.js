// Textos de gastos, ingresos manuales y empleados (es / pt / en). Si falta una clave, cae a español.
import { useMemo } from 'react';
import { useSettings } from '@/contexts/SettingsContext';

const TXT = {
  es: {
    employees: 'Empleados', error: 'Error', saved: 'Guardado', save: 'Guardar', cancel: 'Cancelar', edit: 'Editar', remove: 'Eliminar', saving: 'Guardando…',
    // Caja
    sec_payments: 'Cobros', sec_expenses: 'Gastos', sec_incomes: 'Ingresos manuales',
    period_day: 'Día', period_month: 'Mes',
    sum_collected: 'Cobrado en el sistema', sum_manual: 'Ingresos cargados a mano', sum_expenses: 'Gastos', sum_result: 'Resultado',
    sum_result_hint: 'Cobrado + ingresos manuales − gastos',
    // Gastos
    exp_inventory_warning: 'No cargues aquí las compras de inventario: van en Inventario. Si no encuentras el artículo, créalo o habla con tu administrador.', exp_new: 'Nuevo gasto', exp_date: 'Fecha', exp_category: 'Categoría', exp_employee: 'Empleado', exp_pick_employee: 'Elegí un empleado',
    exp_amount: 'Monto', exp_description: 'Detalle (opcional)', exp_method: 'Medio de pago (opcional)', exp_notes: 'Observaciones (opcional)',
    exp_none: 'No hay gastos en este período.', exp_total: 'Total de gastos', exp_by_category: 'Gastos por categoría',
    exp_need: 'Completá fecha, categoría y un monto mayor a cero.', exp_need_employee: 'Elegí el empleado al que le pagás el sueldo.',
    exp_confirm_delete: '¿Eliminar este gasto?', exp_no_method: 'Sin especificar',
    exp_from_cash_shift: 'Pagado en efectivo desde la caja', exp_from_cash_hint: 'Descuenta del efectivo del turno abierto.',
    exp_from_cash_badge: 'Desde caja', exp_no_open_shift: 'Abrí un turno de caja primero para descontar el gasto de la caja.',
    grp_fixed: 'Gastos fijos', grp_services: 'Servicios', grp_taxes: 'Impuestos', grp_other: 'Otros',
    cat_rent: 'Alquiler', cat_internet: 'Internet', cat_salary: 'Sueldo de empleado', cat_electricity: 'Luz', cat_gas: 'Gas', cat_water: 'Agua',
    cat_insurance: 'Seguro', cat_alarm: 'Alarma', cat_tax_municipal: 'Impuesto municipal', cat_tax_provincial: 'Impuesto provincial', cat_other: 'Otros gastos',
    // Ingresos manuales
    inc_new: 'Cargar ingreso', inc_hint: 'Para ventas anotadas en papel (por ejemplo, si se cortó la luz o internet) y otros ingresos. Suman al resultado de la caja.',
    inc_kind: 'Tipo', inc_paper: 'Venta anotada en papel', inc_other: 'Otro ingreso', inc_channel: 'Canal', inc_when: 'Fecha y hora',
    inc_amount: 'Monto', inc_description: 'Detalle (ej: mesa 4, comanda 112)', inc_method: 'Medio de pago',
    inc_none: 'No hay ingresos cargados a mano en este período.', inc_total: 'Total ingresos manuales',
    inc_need: 'Completá fecha, medio de pago y un monto mayor a cero.', inc_confirm_delete: '¿Eliminar este ingreso?',
    inc_by: 'Cargó',
    ch_salon: 'Salón', ch_delivery: 'Delivery y retiro', ch_counter: 'Mostrador',
    // Empleados
    emp_title: 'Empleados', emp_add: 'Agregar empleado', emp_edit: 'Editar empleado', emp_name: 'Nombre y apellido', emp_position: 'Cargo o puesto',
    emp_phone: 'Teléfono', emp_document: 'Documento (DNI / CPF)', emp_start: 'Fecha de ingreso', emp_salary: 'Sueldo mensual',
    emp_notes: 'Observaciones', emp_none: 'Todavía no cargaste empleados.', emp_payroll: 'Sueldos mensuales (activos)',
    emp_inactive: 'De baja', emp_deactivate: 'Dar de baja', emp_reactivate: 'Reactivar',
    emp_paid: 'Sueldo de este mes cargado', emp_unpaid: 'Sueldo de este mes pendiente',
    emp_need_name: 'Escribí el nombre del empleado.', emp_confirm_delete: '¿Eliminar este empleado? Los gastos ya cargados se conservan con su nombre.',
    emp_hint: 'Estos datos son solo para tu gestión. Los mozos con PIN se administran en la pestaña Mozos.',
    emp_since: 'Desde',
  },
  pt: {
    employees: 'Funcionários', error: 'Erro', saved: 'Salvo', save: 'Salvar', cancel: 'Cancelar', edit: 'Editar', remove: 'Excluir', saving: 'Salvando…',
    sec_payments: 'Recebimentos', sec_expenses: 'Despesas', sec_incomes: 'Receitas manuais',
    period_day: 'Dia', period_month: 'Mês',
    sum_collected: 'Recebido no sistema', sum_manual: 'Receitas lançadas à mão', sum_expenses: 'Despesas', sum_result: 'Resultado',
    sum_result_hint: 'Recebido + receitas manuais − despesas',
    exp_inventory_warning: 'Não lance aqui compras de estoque: elas vão em Estoque. Se não encontrar o item, crie-o ou fale com o administrador.', exp_new: 'Nova despesa', exp_date: 'Data', exp_category: 'Categoria', exp_employee: 'Funcionário', exp_pick_employee: 'Escolha um funcionário',
    exp_amount: 'Valor', exp_description: 'Detalhe (opcional)', exp_method: 'Forma de pagamento (opcional)', exp_notes: 'Observações (opcional)',
    exp_none: 'Não há despesas neste período.', exp_total: 'Total de despesas', exp_by_category: 'Despesas por categoria',
    exp_need: 'Preencha data, categoria e um valor maior que zero.', exp_need_employee: 'Escolha o funcionário que vai receber o salário.',
    exp_confirm_delete: 'Excluir esta despesa?', exp_no_method: 'Não informado',
    exp_from_cash_shift: 'Pago em dinheiro direto do caixa', exp_from_cash_hint: 'Desconta do dinheiro do turno aberto.',
    exp_from_cash_badge: 'Do caixa', exp_no_open_shift: 'Abra um turno de caixa primeiro para descontar esta despesa do caixa.',
    grp_fixed: 'Despesas fixas', grp_services: 'Serviços', grp_taxes: 'Impostos', grp_other: 'Outros',
    cat_rent: 'Aluguel', cat_internet: 'Internet', cat_salary: 'Salário de funcionário', cat_electricity: 'Luz', cat_gas: 'Gás', cat_water: 'Água',
    cat_insurance: 'Seguro', cat_alarm: 'Alarme', cat_tax_municipal: 'Imposto municipal', cat_tax_provincial: 'Imposto estadual', cat_other: 'Outras despesas',
    inc_new: 'Lançar receita', inc_hint: 'Para vendas anotadas no papel (por exemplo, se faltou luz ou internet) e outras receitas. Somam ao resultado do caixa.',
    inc_kind: 'Tipo', inc_paper: 'Venda anotada no papel', inc_other: 'Outra receita', inc_channel: 'Canal', inc_when: 'Data e hora',
    inc_amount: 'Valor', inc_description: 'Detalhe (ex: mesa 4, comanda 112)', inc_method: 'Forma de pagamento',
    inc_none: 'Não há receitas lançadas à mão neste período.', inc_total: 'Total de receitas manuais',
    inc_need: 'Preencha data, forma de pagamento e um valor maior que zero.', inc_confirm_delete: 'Excluir esta receita?',
    inc_by: 'Lançou',
    ch_salon: 'Salão', ch_delivery: 'Delivery e retirada', ch_counter: 'Balcão',
    emp_title: 'Funcionários', emp_add: 'Adicionar funcionário', emp_edit: 'Editar funcionário', emp_name: 'Nome completo', emp_position: 'Cargo ou função',
    emp_phone: 'Telefone', emp_document: 'Documento (CPF / DNI)', emp_start: 'Data de admissão', emp_salary: 'Salário mensal',
    emp_notes: 'Observações', emp_none: 'Você ainda não cadastrou funcionários.', emp_payroll: 'Salários mensais (ativos)',
    emp_inactive: 'Desligado', emp_deactivate: 'Desligar', emp_reactivate: 'Reativar',
    emp_paid: 'Salário deste mês lançado', emp_unpaid: 'Salário deste mês pendente',
    emp_need_name: 'Escreva o nome do funcionário.', emp_confirm_delete: 'Excluir este funcionário? As despesas já lançadas ficam com o nome dele.',
    emp_hint: 'Estes dados são só para a sua gestão. Os garçons com PIN são administrados na aba Garçons.',
    emp_since: 'Desde',
  },
  en: {
    employees: 'Employees', error: 'Error', saved: 'Saved', save: 'Save', cancel: 'Cancel', edit: 'Edit', remove: 'Delete', saving: 'Saving…',
    sec_payments: 'Payments', sec_expenses: 'Expenses', sec_incomes: 'Manual income',
    period_day: 'Day', period_month: 'Month',
    sum_collected: 'Collected in the system', sum_manual: 'Manually entered income', sum_expenses: 'Expenses', sum_result: 'Result',
    sum_result_hint: 'Collected + manual income − expenses',
    exp_inventory_warning: 'Do not record inventory purchases here: they go in Inventory. If you can’t find the item, create it or ask your administrator.', exp_new: 'New expense', exp_date: 'Date', exp_category: 'Category', exp_employee: 'Employee', exp_pick_employee: 'Pick an employee',
    exp_amount: 'Amount', exp_description: 'Details (optional)', exp_method: 'Payment method (optional)', exp_notes: 'Notes (optional)',
    exp_none: 'No expenses in this period.', exp_total: 'Total expenses', exp_by_category: 'Expenses by category',
    exp_need: 'Fill in date, category and an amount above zero.', exp_need_employee: 'Pick the employee you are paying.',
    exp_confirm_delete: 'Delete this expense?', exp_no_method: 'Not specified',
    exp_from_cash_shift: 'Paid in cash from the drawer', exp_from_cash_hint: 'Deducts from the current open cash shift.',
    exp_from_cash_badge: 'From drawer', exp_no_open_shift: 'Open a cash shift first to deduct this expense from the drawer.',
    grp_fixed: 'Fixed costs', grp_services: 'Utilities', grp_taxes: 'Taxes', grp_other: 'Other',
    cat_rent: 'Rent', cat_internet: 'Internet', cat_salary: 'Employee salary', cat_electricity: 'Electricity', cat_gas: 'Gas', cat_water: 'Water',
    cat_insurance: 'Insurance', cat_alarm: 'Alarm', cat_tax_municipal: 'Municipal tax', cat_tax_provincial: 'Provincial tax', cat_other: 'Other expenses',
    inc_new: 'Add income', inc_hint: 'For sales written down on paper (for example during a power or internet outage) and other income. It counts toward the cash result.',
    inc_kind: 'Type', inc_paper: 'Sale written on paper', inc_other: 'Other income', inc_channel: 'Channel', inc_when: 'Date and time',
    inc_amount: 'Amount', inc_description: 'Details (e.g. table 4, ticket 112)', inc_method: 'Payment method',
    inc_none: 'No manually entered income in this period.', inc_total: 'Total manual income',
    inc_need: 'Fill in date, payment method and an amount above zero.', inc_confirm_delete: 'Delete this income?',
    inc_by: 'Entered by',
    ch_salon: 'Dining room', ch_delivery: 'Delivery & pickup', ch_counter: 'Counter',
    emp_title: 'Employees', emp_add: 'Add employee', emp_edit: 'Edit employee', emp_name: 'Full name', emp_position: 'Position',
    emp_phone: 'Phone', emp_document: 'ID number', emp_start: 'Start date', emp_salary: 'Monthly salary',
    emp_notes: 'Notes', emp_none: "You haven't added any employees yet.", emp_payroll: 'Monthly payroll (active)',
    emp_inactive: 'Inactive', emp_deactivate: 'Deactivate', emp_reactivate: 'Reactivate',
    emp_paid: "This month's salary recorded", emp_unpaid: "This month's salary pending",
    emp_need_name: "Enter the employee's name.", emp_confirm_delete: 'Delete this employee? Expenses already recorded keep their name.',
    emp_hint: 'This data is only for your own management. Waiters with a PIN are managed in the Waiters tab.',
    emp_since: 'Since',
  },
};

export const useFinT = () => {
  const { lang } = useSettings();
  // Estable (cambia solo con el idioma) para no disparar bucles en useCallback/useEffect.
  return useMemo(() => {
    const dict = TXT[lang] || TXT.es;
    return (key) => dict[key] || TXT.es[key] || key;
  }, [lang]);
};

// Categorías de gasto agrupadas (el orden es el del selector)
export const EXPENSE_GROUPS = [
  { key: 'grp_fixed', cats: ['rent', 'internet', 'salary'] },
  { key: 'grp_services', cats: ['electricity', 'gas', 'water', 'insurance', 'alarm'] },
  { key: 'grp_taxes', cats: ['tax_municipal', 'tax_provincial'] },
  { key: 'grp_other', cats: ['other'] },
];
export const EXPENSE_CATEGORIES = EXPENSE_GROUPS.flatMap((g) => g.cats);

export default TXT;
