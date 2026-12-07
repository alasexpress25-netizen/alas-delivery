// Tipos de método de pago predeterminados.
// El tipo (kind) es lo que decide el comportamiento (ej. 'cash' cuenta en la caja física).
// El nombre que se muestra sale de esta lista, nunca se escribe a mano.
// Debe coincidir con el check de payment_methods.kind en la base.
export const PAYMENT_KINDS = [
  { kind: 'cash',         names: { es: 'Efectivo',       pt: 'Dinheiro',        en: 'Cash' } },
  { kind: 'card_debit',   names: { es: 'Tarjeta Débito', pt: 'Cartão Débito',   en: 'Debit Card' } },
  { kind: 'card_credit',  names: { es: 'Tarjeta Crédito', pt: 'Cartão Crédito', en: 'Credit Card' } },
  { kind: 'transfer',     names: { es: 'Transferencia',  pt: 'Transferência',   en: 'Transfer' } },
  { kind: 'pix',          names: { es: 'Pix',            pt: 'Pix',             en: 'Pix' } },
  { kind: 'mercado_pago', names: { es: 'Mercado Pago',   pt: 'Mercado Pago',    en: 'Mercado Pago' } },
];

export const paymentKindName = (kind, lang = 'es') => {
  const k = PAYMENT_KINDS.find((p) => p.kind === kind);
  return k ? (k.names[lang] || k.names.es) : null;
};

// Para filas viejas sin tipo cargado todavía en el cliente
export const isCashMethod = (m) => !!m && (m.is_cash === true || m.kind === 'cash');
