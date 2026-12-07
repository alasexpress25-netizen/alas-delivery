// Cálculo de períodos y estados de vencimientos para gastos fijos (mensual, bimestral y anual).
// Todas las fechas usan formato YYYY-MM-DD en la zona horaria del local.

const pad2 = (n) => String(n).padStart(2, '0');

export const clampDueDate = (year, month1to12, dueDay) => {
  const lastDay = new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
  const day = Math.min(Math.max(1, Number(dueDay) || 1), lastDay);
  return `${year}-${pad2(month1to12)}-${pad2(day)}`;
};

const monthIndex = (ym) => {
  const [y, m] = String(ym || '').split('-').map(Number);
  return (y || 2026) * 12 + ((m || 1) - 1);
};

const ymFromIndex = (idx) => {
  const y = Math.floor(idx / 12);
  const m = (idx % 12) + 1;
  return `${y}-${pad2(m)}`;
};

export const diffDays = (dateA, dateB) => {
  const a = Date.parse(`${dateA}T12:00:00Z`);
  const b = Date.parse(`${dateB}T12:00:00Z`);
  return Math.round((a - b) / 86400000);
};

const dateForYm = (ym, dueDay) => {
  const [y, m] = ym.split('-').map(Number);
  return clampDueDate(y, m, dueDay);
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
      const dueDate = dateForYm(curYm, schedule.due_day);
      return { ...classifyUnpaid(dueDate, today), periodKey: curYm, dueDate, paidExpense: null };
    }
    const nextYm = ymFromIndex(curIdx + 1);
    const nextDue = dateForYm(nextYm, schedule.due_day);
    const nextDays = diffDays(nextDue, today);
    if (nextDays <= 3 && !byPeriod.get(nextYm)) {
      return { status: 'due_soon', daysLeft: nextDays, periodKey: nextYm, dueDate: nextDue, paidExpense: null };
    }
    return { status: 'paid', daysLeft: nextDays, periodKey: curYm, dueDate: nextDue, paidExpense: paidCur };
  }

  if (schedule.frequency === 'bimonthly') {
    const ancYm = /^\d{4}-\d{2}$/.test(schedule.anchor_ym || '') ? schedule.anchor_ym : curYm;
    const ancIdx = monthIndex(ancYm);

    if (curIdx < ancIdx) {
      const dueDate = dateForYm(ancYm, schedule.due_day);
      const paidAnc = byPeriod.get(ancYm) || null;
      if (paidAnc) return { status: 'paid', daysLeft: diffDays(dateForYm(ymFromIndex(ancIdx + 2), schedule.due_day), today), periodKey: ancYm, dueDate, paidExpense: paidAnc };
      return { ...classifyUnpaid(dueDate, today), periodKey: ancYm, dueDate, paidExpense: null };
    }

    const mod = (((curIdx - ancIdx) % 2) + 2) % 2;
    const latestIdx = mod === 0 ? curIdx : curIdx - 1;
    const latestYm = ymFromIndex(latestIdx);
    const latestDue = dateForYm(latestYm, schedule.due_day);
    const paidLatest = byPeriod.get(latestYm) || null;

    if (!paidLatest) {
      return { ...classifyUnpaid(latestDue, today), periodKey: latestYm, dueDate: latestDue, paidExpense: null };
    }

    const nextYm = ymFromIndex(latestIdx + 2);
    const nextDue = dateForYm(nextYm, schedule.due_day);
    const nextDays = diffDays(nextDue, today);
    if (nextDays <= 3 && !byPeriod.get(nextYm)) {
      return { status: 'due_soon', daysLeft: nextDays, periodKey: nextYm, dueDate: nextDue, paidExpense: null };
    }
    return { status: 'paid', daysLeft: nextDays, periodKey: latestYm, dueDate: nextDue, paidExpense: paidLatest };
  }

  // annual
  const curYear = Number(today.slice(0, 4));
  const dueMonth = Math.min(12, Math.max(1, Number(schedule.due_month) || Number(today.slice(5, 7)) || 1));
  const ancYm = /^\d{4}-\d{2}$/.test(schedule.anchor_ym || '') ? schedule.anchor_ym : curYm;

  const dueThis = clampDueDate(curYear, dueMonth, schedule.due_day);
  const keyThis = String(curYear);
  const paidThis = byPeriod.get(keyThis) || null;

  const dueNext = clampDueDate(curYear + 1, dueMonth, schedule.due_day);
  const keyNext = String(curYear + 1);
  const paidNext = byPeriod.get(keyNext) || null;

  // Si el vencimiento de este año cae antes del mes de inicio (ej. creado en dic para vencer en mayo),
  // el primer ciclo corresponde al año siguiente.
  if (dueThis.slice(0, 7) < ancYm) {
    if (paidNext) {
      return { status: 'paid', daysLeft: diffDays(clampDueDate(curYear + 2, dueMonth, schedule.due_day), today), periodKey: keyNext, dueDate: dueNext, paidExpense: paidNext };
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
