// Cálculo de períodos, días hábiles, vencimientos de gastos fijos y sueldos proporcionales.
// Todas las fechas usan formato YYYY-MM-DD en la zona horaria del local.

const pad2 = (n) => String(n).padStart(2, '0');
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const daysInMonth = (year, month1to12) =>
  new Date(Date.UTC(year, month1to12, 0)).getUTCDate();

export const clampDueDate = (year, month1to12, dueDay) => {
  const lastDay = daysInMonth(year, month1to12);
  const day = Math.min(Math.max(1, Number(dueDay) || 1), lastDay);
  return `${year}-${pad2(month1to12)}-${pad2(day)}`;
};

/**
 * Calcula el N° día hábil (lunes a viernes) del mes dado.
 * Si nth supera la cantidad de días hábiles del mes, devuelve el último día hábil.
 */
export const nthBusinessDayDate = (year, month1to12, nth = 5) => {
  const target = Math.max(1, Number(nth) || 1);
  const lastDay = daysInMonth(year, month1to12);
  let count = 0;
  let lastBusiness = 1;
  for (let d = 1; d <= lastDay; d += 1) {
    const dow = new Date(Date.UTC(year, month1to12 - 1, d)).getUTCDay();
    if (dow >= 1 && dow <= 5) {
      count += 1;
      lastBusiness = d;
      if (count === target) {
        return `${year}-${pad2(month1to12)}-${pad2(d)}`;
      }
    }
  }
  return `${year}-${pad2(month1to12)}-${pad2(lastBusiness)}`;
};

export const dueDateForRule = (year, month1to12, dueDay, payRuleType = 'fixed_day') => {
  if (payRuleType === 'business_day') {
    return nthBusinessDayDate(year, month1to12, dueDay);
  }
  return clampDueDate(year, month1to12, dueDay);
};

export const monthIndex = (ym) => {
  const [y, m] = String(ym || '').split('-').map(Number);
  return (y || 2026) * 12 + ((m || 1) - 1);
};

export const ymFromIndex = (idx) => {
  const y = Math.floor(idx / 12);
  const m = (idx % 12) + 1;
  return `${y}-${pad2(m)}`;
};

export const prevYm = (ym) => ymFromIndex(monthIndex(ym) - 1);
export const nextYm = (ym) => ymFromIndex(monthIndex(ym) + 1);

export const diffDays = (dateA, dateB) => {
  const a = Date.parse(`${dateA}T12:00:00Z`);
  const b = Date.parse(`${dateB}T12:00:00Z`);
  return Math.round((a - b) / 86400000);
};

const dateForYm = (ym, schedule) => {
  const [y, m] = ym.split('-').map(Number);
  return dueDateForRule(y, m, schedule?.due_day, schedule?.pay_rule_type);
};

const classifyUnpaid = (dueDate, today) => {
  const daysLeft = diffDays(dueDate, today);
  if (daysLeft < 0) return { status: 'overdue', daysLeft };
  if (daysLeft <= 3) return { status: 'due_soon', daysLeft };
  return { status: 'pending', daysLeft };
};

/**
 * Evalúa un gasto fijo recurrente respecto a la fecha actual del local y los pagos ya registrados.
 * Devuelve: { status: 'overdue' | 'due_soon' | 'pending' | 'paid', periodKey, dueDate, daysLeft, paidExpense }
 */
export const evaluateFixedSchedule = (schedule, paidRows, today) => {
  const curYm = today.slice(0, 7);
  const curIdx = monthIndex(curYm);
  const byPeriod = new Map(
    (paidRows || [])
      .filter((e) => e.schedule_id === schedule.id && e.period_key)
      .map((e) => [e.period_key, e])
  );

  if (schedule.frequency === 'monthly') {
    const paidCur = byPeriod.get(curYm) || null;
    if (!paidCur) {
      const dueDate = dateForYm(curYm, schedule);
      return { ...classifyUnpaid(dueDate, today), periodKey: curYm, dueDate, paidExpense: null };
    }
    const nYm = ymFromIndex(curIdx + 1);
    const nextDue = dateForYm(nYm, schedule);
    const nextDays = diffDays(nextDue, today);
    if (nextDays <= 3 && !byPeriod.get(nYm)) {
      return { status: 'due_soon', daysLeft: nextDays, periodKey: nYm, dueDate: nextDue, paidExpense: null };
    }
    return { status: 'paid', daysLeft: nextDays, periodKey: curYm, dueDate: nextDue, paidExpense: paidCur };
  }

  if (schedule.frequency === 'bimonthly') {
    const ancYm = /^\d{4}-\d{2}$/.test(schedule.anchor_ym || '') ? schedule.anchor_ym : curYm;
    const ancIdx = monthIndex(ancYm);

    if (curIdx < ancIdx) {
      const dueDate = dateForYm(ancYm, schedule);
      const paidAnc = byPeriod.get(ancYm) || null;
      if (paidAnc) return { status: 'paid', daysLeft: diffDays(dateForYm(ymFromIndex(ancIdx + 2), schedule), today), periodKey: ancYm, dueDate, paidExpense: paidAnc };
      return { ...classifyUnpaid(dueDate, today), periodKey: ancYm, dueDate, paidExpense: null };
    }

    const mod = (((curIdx - ancIdx) % 2) + 2) % 2;
    const latestIdx = mod === 0 ? curIdx : curIdx - 1;
    const latestYm = ymFromIndex(latestIdx);
    const latestDue = dateForYm(latestYm, schedule);
    const paidLatest = byPeriod.get(latestYm) || null;

    if (!paidLatest) {
      return { ...classifyUnpaid(latestDue, today), periodKey: latestYm, dueDate: latestDue, paidExpense: null };
    }

    const nYm = ymFromIndex(latestIdx + 2);
    const nextDue = dateForYm(nYm, schedule);
    const nextDays = diffDays(nextDue, today);
    if (nextDays <= 3 && !byPeriod.get(nYm)) {
      return { status: 'due_soon', daysLeft: nextDays, periodKey: nYm, dueDate: nextDue, paidExpense: null };
    }
    return { status: 'paid', daysLeft: nextDays, periodKey: latestYm, dueDate: nextDue, paidExpense: paidLatest };
  }

  // annual
  const curYear = Number(today.slice(0, 4));
  const dueMonth = Math.min(12, Math.max(1, Number(schedule.due_month) || Number(today.slice(5, 7)) || 1));
  const ancYm = /^\d{4}-\d{2}$/.test(schedule.anchor_ym || '') ? schedule.anchor_ym : curYm;
  const rule = schedule.pay_rule_type || 'fixed_day';

  const dueThis = dueDateForRule(curYear, dueMonth, schedule.due_day, rule);
  const keyThis = String(curYear);
  const paidThis = byPeriod.get(keyThis) || null;

  const dueNext = dueDateForRule(curYear + 1, dueMonth, schedule.due_day, rule);
  const keyNext = String(curYear + 1);
  const paidNext = byPeriod.get(keyNext) || null;

  if (dueThis.slice(0, 7) < ancYm) {
    if (paidNext) {
      return { status: 'paid', daysLeft: diffDays(dueDateForRule(curYear + 2, dueMonth, schedule.due_day, rule), today), periodKey: keyNext, dueDate: dueNext, paidExpense: paidNext };
    }
    return { ...classifyUnpaid(dueNext, today), periodKey: keyNext, dueDate: dueNext, paidExpense: null };
  }

  if (!paidThis) {
    return { ...classifyUnpaid(dueThis, today), periodKey: keyThis, dueDate: dueThis, paidExpense: null };
  }

  const nextDays = diffDays(dueNext, today);
  if (nextDays <= 3 && !paidNext) {
    return { status: 'due_soon', daysLeft: nextDays, periodKey: keyNext, dueDate: dueNext, paidExpense: null };
  }
  return { status: 'paid', daysLeft: nextDays, periodKey: keyThis, dueDate: dueNext, paidExpense: paidThis };
};

const ORDER = { overdue: 0, due_soon: 1, pending: 2, paid: 3 };

export const evaluateSchedules = (schedules, paidRows, today) =>
  (schedules || [])
    .filter((s) => s.is_active !== false)
    .map((s) => ({ schedule: s, ...evaluateFixedSchedule(s, paidRows, today) }))
    .sort((a, b) => (ORDER[a.status] - ORDER[b.status]) || (a.daysLeft - b.daysLeft));

/**
 * Calcula el sueldo a liquidar para un empleado en un período de pago (YYYY-MM).
 * Regla de mes devengado:
 *  - Si el pago ocurre en la primera quincena (día fijo <= 15 o N° día hábil <= 12, ej. 5° día hábil),
 *    el pago de `periodYm` liquida los días trabajados del mes ANTERIOR (`prevYm(periodYm)`).
 *  - Si el pago ocurre después del día 15, liquida el mismo mes (`periodYm`).
 * Si el empleado ingresó (`start_date`) después del día 1 del mes devengado, calcula el proporcional exacto.
 */
export const calculateEmployeeSalaryForPeriod = (employee, periodYm) => {
  const baseSalary = round2(employee?.monthly_salary || 0);
  const payRule = employee?.pay_rule_type === 'business_day' ? 'business_day' : 'fixed_day';
  const payDay = Math.max(1, Number(employee?.pay_day || 5));
  const paysPreviousMonth = payRule === 'business_day' ? payDay <= 12 : payDay <= 15;
  const accruedYm = paysPreviousMonth ? prevYm(periodYm) : periodYm;

  const [ay, am] = accruedYm.split('-').map(Number);
  const totalDays = daysInMonth(ay, am);

  const startDate = employee?.start_date || '';
  if (!startDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || baseSalary <= 0) {
    return {
      baseSalary,
      amount: baseSalary,
      isProportional: false,
      notStartedYet: false,
      workedDays: totalDays,
      totalDays,
      accruedYm,
      paysPreviousMonth,
      startMonthPreview: null,
    };
  }

  const startYm = startDate.slice(0, 7);
  const startDay = Number(startDate.slice(8, 10));

  if (startYm < accruedYm || (startYm === accruedYm && startDay <= 1)) {
    return {
      baseSalary,
      amount: baseSalary,
      isProportional: false,
      notStartedYet: false,
      workedDays: totalDays,
      totalDays,
      accruedYm,
      paysPreviousMonth,
      startMonthPreview: null,
    };
  }

  if (startYm === accruedYm && startDay > 1) {
    const workedDays = Math.max(1, totalDays - startDay + 1);
    const amount = round2(baseSalary * (workedDays / totalDays));
    return {
      baseSalary,
      amount,
      isProportional: true,
      notStartedYet: false,
      workedDays,
      totalDays,
      accruedYm,
      paysPreviousMonth,
      startMonthPreview: null,
    };
  }

  // Ingresó después del mes devengado (por ejemplo, ingresó este mes y se paga a mes vencido el mes que viene)
  const [sy, sm] = startYm.split('-').map(Number);
  const sTotalDays = daysInMonth(sy, sm);
  const sWorkedDays = Math.max(1, sTotalDays - startDay + 1);
  const sAmount = round2(baseSalary * (sWorkedDays / sTotalDays));

  return {
    baseSalary,
    amount: 0,
    isProportional: false,
    notStartedYet: true,
    workedDays: 0,
    totalDays,
    accruedYm,
    paysPreviousMonth,
    startMonthPreview: {
      ym: startYm,
      payYm: paysPreviousMonth ? nextYm(startYm) : startYm,
      workedDays: sWorkedDays,
      totalDays: sTotalDays,
      amount: sAmount,
    },
  };
};

export const formatYmLabel = (ym, lang = 'es') => {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || '';
  try {
    const [y, m] = ym.split('-').map(Number);
    const loc = lang === 'pt' ? 'pt-BR' : lang === 'en' ? 'en-US' : 'es-AR';
    const txt = new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(Date.UTC(y, m - 1, 1)));
    return txt.charAt(0).toUpperCase() + txt.slice(1);
  } catch {
    return ym;
  }
};
