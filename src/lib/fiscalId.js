// Validación de CNPJ (Brasil, numérico o alfanumérico desde jul/2026) y CUIT (Argentina).
// Solo formato + dígito verificador. NO se usa para dar ni bloquear acceso (D6).

const clean = (v) => String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '');

// ---------- CNPJ ----------
const W1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const W2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const cnpjVal = (c) => c.charCodeAt(0) - 48; // regla oficial RFB: ASCII - 48

const cnpjDv = (chars, weights) => {
  let sum = 0;
  for (let i = 0; i < weights.length; i++) sum += cnpjVal(chars[i]) * weights[i];
  const r = sum % 11;
  return r < 2 ? 0 : 11 - r;
};

export const normalizeCnpj = (v) => clean(v);

export const isValidCnpj = (v) => {
  const s = clean(v);
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(s)) return false;
  if (/^(.)\1{13}$/.test(s)) return false; // 00000000000000, 11111111111111...
  const d1 = cnpjDv(s, W1);
  if (d1 !== Number(s[12])) return false;
  const d2 = cnpjDv(s.slice(0, 13), W2);
  return d2 === Number(s[13]);
};

export const formatCnpj = (v) => {
  const s = clean(v);
  if (s.length !== 14) return s;
  return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8, 12)}-${s.slice(12)}`;
};

// ---------- CUIT ----------
const CW = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
const CUIT_PREFIXES = ['20', '23', '24', '27', '30', '33', '34'];

export const normalizeCuit = (v) => String(v || '').replace(/\D/g, '');

export const isValidCuit = (v) => {
  const s = normalizeCuit(v);
  if (!/^\d{11}$/.test(s)) return false;
  if (!CUIT_PREFIXES.includes(s.slice(0, 2))) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(s[i]) * CW[i];
  const r = sum % 11;
  const dv = r === 0 ? 0 : 11 - r;
  if (dv === 10) return false;
  return dv === Number(s[10]);
};

export const formatCuit = (v) => {
  const s = normalizeCuit(v);
  if (s.length !== 11) return s;
  return `${s.slice(0, 2)}-${s.slice(2, 10)}-${s.slice(10)}`;
};
