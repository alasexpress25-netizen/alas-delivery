// Utilidades para calcular y formatear la modalidad y frecuencia de pago de cada repartidor:
// - 'salary': cobra sueldo (sin comisión por pedido)
// - 'fixed': monto fijo por pedido entregado
// - 'percent': porcentaje sobre el total del pedido entregado

export const PAYOUT_FREQUENCIES = [1, 7, 15, 30];

export const parseDecimalInput = (v) => {
  let s = String(v ?? '').trim().replace(/[^0-9.,-]/g, '');
  if (!s) return NaN;
  const hasDot = s.includes('.');
  const hasComma = s.includes(',');
  if (hasDot && hasComma) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = s.split(',');
    s = parts.length > 2 ? parts.join('') : s.replace(',', '.');
  } else if (hasDot) {
    const parts = s.split('.');
    if (parts.length > 2) s = parts.join('');
  }
  return Number(s);
};

export const normalizePayoutFrequency = (driver) => {
  const n = Number(driver?.payout_frequency_days);
  return PAYOUT_FREQUENCIES.includes(n) ? n : 1;
};

export const formatPayoutFrequency = (days, lang = 'es') => {
  const d = PAYOUT_FREQUENCIES.includes(Number(days)) ? Number(days) : 1;
  if (lang === 'pt') {
    if (d === 1) return 'Diário';
    return `A cada ${d} dias`;
  }
  if (lang === 'en') {
    if (d === 1) return 'Daily';
    return `Every ${d} days`;
  }
  if (d === 1) return 'Diario';
  return `Cada ${d} días`;
};

export const normalizeDriverPay = (driver) => {
  const type = driver?.pay_type;
  const val = Number(driver?.commission_value || 0);
  const freqDays = normalizePayoutFrequency(driver);
  if (type === 'fixed' && Number.isFinite(val) && val > 0) {
    return { mode: 'fixed', value: Math.round(val * 100) / 100, freqDays };
  }
  if (type === 'percent' && Number.isFinite(val) && val > 0) {
    return { mode: 'percent', value: Math.round(val * 100) / 100, freqDays };
  }
  return { mode: 'salary', value: 0, freqDays };
};

export const calcOrderDriverEarning = (driver, orderTotal) => {
  const { mode, value } = normalizeDriverPay(driver);
  if (mode === 'fixed') return value;
  if (mode === 'percent') {
    const base = Number(orderTotal || 0);
    return Number.isFinite(base) && base > 0 ? Math.round((base * value / 100) * 100) / 100 : 0;
  }
  return 0;
};

export const formatDriverPayBadge = (driver, lang = 'es') => {
  const { mode, value, freqDays } = normalizeDriverPay(driver);
  if (mode === 'fixed') {
    const unit = lang === 'en' ? 'order' : 'pedido';
    return `$${value.toFixed(2)} / ${unit} · ${formatPayoutFrequency(freqDays, lang)}`;
  }
  if (mode === 'percent') {
    const unit = lang === 'en' ? 'order' : 'pedido';
    return `${value}% / ${unit} · ${formatPayoutFrequency(freqDays, lang)}`;
  }
  if (lang === 'pt') return 'Salário fixo';
  if (lang === 'en') return 'Salaried';
  return 'A sueldo';
};
