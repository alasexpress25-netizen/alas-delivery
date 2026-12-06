// Textos del módulo Inventario (es / pt / en).
import { useMemo } from 'react';
import { useSettings } from '@/contexts/SettingsContext';

const TXT = {
  es: {
    inventory: 'Inventario', stock: 'Stock', suppliers: 'Proveedores', movements: 'Movimientos', new_movement: 'Registrar movimiento',
    search: 'Buscar…', error: 'Error', saved: 'Guardado', loading: 'Cargando…',
    products: 'Productos', add_product: 'Agregar producto', edit: 'Editar', save: 'Guardar', cancel: 'Cancelar',
    name: 'Nombre', sku: 'Código (SKU)', category: 'Categoría', unit: 'Unidad', price: 'Precio de venta', cost: 'Costo', min_stock: 'Stock mínimo',
    supplier: 'Proveedor', no_supplier: 'Sin proveedor', stock_now: 'Stock', no_products: 'Todavía no hay productos.',
    low_stock: 'Stock bajo', out_of_stock: 'Sin stock', low_alert: 'productos con stock bajo o agotado', only_low: 'Solo stock bajo',
    deactivate: 'Dar de baja', reactivate: 'Reactivar', inactive: 'De baja', show_inactive: 'Mostrar de baja',
    initial_hint: 'El stock inicial se carga con un movimiento (ajuste de entrada).',
    add_supplier: 'Agregar proveedor', contact: 'Contacto', phone: 'Teléfono', email: 'Correo', address: 'Dirección', notes: 'Notas',
    no_suppliers: 'Todavía no hay proveedores.', delete: 'Eliminar', confirm_delete_supplier: '¿Eliminar el proveedor?',
    purchase: 'Compra', withdrawal: 'Salida', adjustment_in: 'Ajuste (+)', adjustment_out: 'Ajuste (−)',
    type: 'Tipo', date: 'Fecha', reason: 'Motivo', reason_ph: 'Ej: merma, consumo interno, conteo', add_line: 'Agregar línea',
    pick_product: 'Elegí un producto', qty: 'Cantidad', unit_cost: 'Costo unitario', total: 'Total', register: 'Registrar',
    need_lines: 'Agregá al menos un producto con cantidad.', need_reason: 'Indicá el motivo.', registered: 'Movimiento registrado',
    no_movements: 'Todavía no hay movimientos.', by: 'Por', before: 'Antes', after: 'Después', remove_line: 'Quitar',
    only_mine: 'Ves solo los movimientos que registraste vos.', locked: 'Este módulo no está incluido en tu plan.',
    insufficient: 'No alcanza el stock', role_owner: 'Dueño', role_cashier: 'Cajero', role_waiter: 'Mozo',
  },
  pt: {
    inventory: 'Estoque', stock: 'Estoque', suppliers: 'Fornecedores', movements: 'Movimentos', new_movement: 'Registrar movimento',
    search: 'Buscar…', error: 'Erro', saved: 'Salvo', loading: 'Carregando…',
    products: 'Produtos', add_product: 'Adicionar produto', edit: 'Editar', save: 'Salvar', cancel: 'Cancelar',
    name: 'Nome', sku: 'Código (SKU)', category: 'Categoria', unit: 'Unidade', price: 'Preço de venda', cost: 'Custo', min_stock: 'Estoque mínimo',
    supplier: 'Fornecedor', no_supplier: 'Sem fornecedor', stock_now: 'Estoque', no_products: 'Ainda não há produtos.',
    low_stock: 'Estoque baixo', out_of_stock: 'Sem estoque', low_alert: 'produtos com estoque baixo ou esgotado', only_low: 'Só estoque baixo',
    deactivate: 'Desativar', reactivate: 'Reativar', inactive: 'Desativado', show_inactive: 'Mostrar desativados',
    initial_hint: 'O estoque inicial é lançado com um movimento (ajuste de entrada).',
    add_supplier: 'Adicionar fornecedor', contact: 'Contato', phone: 'Telefone', email: 'E-mail', address: 'Endereço', notes: 'Observações',
    no_suppliers: 'Ainda não há fornecedores.', delete: 'Excluir', confirm_delete_supplier: 'Excluir o fornecedor?',
    purchase: 'Compra', withdrawal: 'Saída', adjustment_in: 'Ajuste (+)', adjustment_out: 'Ajuste (−)',
    type: 'Tipo', date: 'Data', reason: 'Motivo', reason_ph: 'Ex: perda, consumo interno, contagem', add_line: 'Adicionar linha',
    pick_product: 'Escolha um produto', qty: 'Quantidade', unit_cost: 'Custo unitário', total: 'Total', register: 'Registrar',
    need_lines: 'Adicione ao menos um produto com quantidade.', need_reason: 'Informe o motivo.', registered: 'Movimento registrado',
    no_movements: 'Ainda não há movimentos.', by: 'Por', before: 'Antes', after: 'Depois', remove_line: 'Remover',
    only_mine: 'Você vê apenas os movimentos que registrou.', locked: 'Este módulo não está incluído no seu plano.',
    insufficient: 'Estoque insuficiente', role_owner: 'Dono', role_cashier: 'Caixa', role_waiter: 'Garçom',
  },
  en: {
    inventory: 'Inventory', stock: 'Stock', suppliers: 'Suppliers', movements: 'Movements', new_movement: 'Record movement',
    search: 'Search…', error: 'Error', saved: 'Saved', loading: 'Loading…',
    products: 'Products', add_product: 'Add product', edit: 'Edit', save: 'Save', cancel: 'Cancel',
    name: 'Name', sku: 'SKU', category: 'Category', unit: 'Unit', price: 'Sale price', cost: 'Cost', min_stock: 'Minimum stock',
    supplier: 'Supplier', no_supplier: 'No supplier', stock_now: 'Stock', no_products: 'No products yet.',
    low_stock: 'Low stock', out_of_stock: 'Out of stock', low_alert: 'products low or out of stock', only_low: 'Low stock only',
    deactivate: 'Deactivate', reactivate: 'Reactivate', inactive: 'Inactive', show_inactive: 'Show inactive',
    initial_hint: 'Opening stock is loaded with a movement (adjustment in).',
    add_supplier: 'Add supplier', contact: 'Contact', phone: 'Phone', email: 'Email', address: 'Address', notes: 'Notes',
    no_suppliers: 'No suppliers yet.', delete: 'Delete', confirm_delete_supplier: 'Delete this supplier?',
    purchase: 'Purchase', withdrawal: 'Withdrawal', adjustment_in: 'Adjustment (+)', adjustment_out: 'Adjustment (−)',
    type: 'Type', date: 'Date', reason: 'Reason', reason_ph: 'E.g. waste, internal use, count', add_line: 'Add line',
    pick_product: 'Pick a product', qty: 'Quantity', unit_cost: 'Unit cost', total: 'Total', register: 'Record',
    need_lines: 'Add at least one product with a quantity.', need_reason: 'Enter a reason.', registered: 'Movement recorded',
    no_movements: 'No movements yet.', by: 'By', before: 'Before', after: 'After', remove_line: 'Remove',
    only_mine: 'You only see the movements you recorded.', locked: 'This module is not included in your plan.',
    insufficient: 'Not enough stock', role_owner: 'Owner', role_cashier: 'Cashier', role_waiter: 'Waiter',
  },
};

export const useInvT = () => {
  const { lang } = useSettings();
  // La función debe ser estable (cambia solo con el idioma): si se recrea en cada render,
  // los useCallback/useEffect que la usan como dependencia se disparan en bucle (recargas y parpadeo).
  return useMemo(() => {
    const dict = TXT[lang] || TXT.es;
    return (key) => dict[key] || TXT.es[key] || key;
  }, [lang]);
};

export default TXT;
