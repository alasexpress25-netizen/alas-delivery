const STORAGE_KEY = 'alas_print_width_mm';

export function getSavedPrintWidth() {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === '58' ? '58' : '80';
  } catch {
    return '80';
  }
}

export function savePrintWidth(widthMm) {
  const clean = widthMm === '58' ? '58' : '80';
  try {
    localStorage.setItem(STORAGE_KEY, clean);
  } catch {
    /* noop */
  }
  return clean;
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtMoney(n) {
  return `$${Number(n || 0).toFixed(2)}`;
}

export function fmtDmy(ymd) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(String(ymd))) return String(ymd || '');
  return String(ymd).slice(0, 10).split('-').reverse().join('/');
}

export function formatYmReadable(ym, lang = 'es') {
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
}

export function buildSalaryReceiptDoc({ restaurant, employee, expense, methodName, lang = 'es' }) {
  const meta = expense?.receipt_meta || null;
  const periodKey = meta?.periodKey || expense?.period_key || (expense?.expense_date ? String(expense.expense_date).slice(0, 7) : '');
  const accruedYm = meta?.accruedYm || periodKey;
  const baseSalary = Number(meta?.baseSalary ?? employee?.monthly_salary ?? expense?.amount ?? 0);
  const workedDays = meta?.workedDays ?? null;
  const totalDays = meta?.totalDays ?? null;
  const isProportional = Boolean(meta?.isProportional && workedDays && totalDays && workedDays < totalDays);

  return {
    kind: 'salary_receipt',
    restaurantId: restaurant?.id || '',
    restaurantName: restaurant?.name || '',
    restaurantPhone: restaurant?.phone || '',
    restaurantAddress: restaurant?.address || '',
    employeeId: employee?.id || expense?.employee_id || null,
    employeeName: expense?.employee_name || employee?.name || meta?.employeeName || '',
    employeeEmail: employee?.email || meta?.employeeEmail || '',
    employeePosition: meta?.employeePosition ?? employee?.position ?? '',
    employeeDocument: meta?.employeeDocument ?? employee?.document_id ?? '',
    employeeStartDate: meta?.employeeStartDate ?? employee?.start_date ?? '',
    paymentDate: expense?.expense_date || '',
    periodLabel: formatYmReadable(accruedYm, lang) || periodKey,
    baseSalary,
    isProportional,
    workedDays,
    totalDays,
    paidAmount: Number(expense?.amount ?? baseSalary ?? 0),
    methodName: methodName || '',
    notes: expense?.notes || '',
    paidByName: expense?.created_by_name || '',
  };
}

export function buildSalaryReceiptMailtoUrl(doc, toEmail, pt) {
  const lines = [
    `${pt('salary_receipt_title')} — ${doc.restaurantName || 'Alas Delivery'}`,
    doc.restaurantAddress ? `${doc.restaurantAddress}` : '',
    '----------------------------------------',
    `${pt('employee_lbl')}: ${doc.employeeName || '—'}`,
    doc.employeePosition ? `${pt('position_lbl')}: ${doc.employeePosition}` : '',
    doc.employeeDocument ? `${pt('doc_id_lbl')}: ${doc.employeeDocument}` : '',
    doc.employeeStartDate ? `${pt('start_date_lbl')}: ${fmtDmy(doc.employeeStartDate)}` : '',
    `${pt('pay_period_lbl')}: ${doc.periodLabel || '—'}`,
    doc.paymentDate ? `${pt('pay_date_lbl')}: ${fmtDmy(doc.paymentDate)}` : '',
    doc.methodName ? `${pt('method_lbl')}: ${doc.methodName}` : '',
    doc.baseSalary > 0 ? `${pt('base_salary_lbl')}: ${fmtMoney(doc.baseSalary)}` : '',
    doc.isProportional && doc.workedDays && doc.totalDays
      ? `${pt('proportional_lbl')}: ${doc.workedDays}/${doc.totalDays} d`
      : '',
    `${pt('net_paid_lbl')}: ${fmtMoney(doc.paidAmount)}`,
    doc.notes ? `${pt('notes_lbl')}: ${doc.notes}` : '',
    '----------------------------------------',
    pt('receipt_legal_note'),
  ].filter(Boolean);

  const subject = `${pt('salary_receipt_title')}${doc.periodLabel ? ` · ${doc.periodLabel}` : ''} — ${doc.restaurantName || 'Alas Delivery'}`;
  return `mailto:${encodeURIComponent(toEmail || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildThermalHtml(doc, widthMm, pt, formatDateTime) {
  if (doc.kind === 'salary_receipt' && widthMm === 'a4') {
    const paidDateText = doc.paymentDate ? fmtDmy(doc.paymentDate) : '';
    const startDateText = doc.employeeStartDate ? fmtDmy(doc.employeeStartDate) : '';
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(pt('salary_receipt_title'))}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0 auto;
      max-width: 720px;
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #0f172a;
      background: #fff;
      font-size: 13px;
      line-height: 1.45;
    }
    .sheet { border: 1.5px solid #0f172a; border-radius: 6px; padding: 20px 24px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; gap: 16px; }
    .brand-title { font-size: 20px; font-weight: 800; margin: 0; }
    .muted { color: #475569; font-size: 12px; }
    .badge { font-size: 15px; font-weight: 800; border: 1.5px solid #0f172a; padding: 6px 12px; border-radius: 4px; text-align: right; white-space: nowrap; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 20px; margin-bottom: 16px; padding: 12px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 4px; }
    .field-lbl { font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 700; letter-spacing: 0.4px; }
    .field-val { font-size: 13px; font-weight: 600; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
    th, td { padding: 9px 10px; border-bottom: 1px solid #e2e8f0; text-align: left; }
    th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; color: #475569; letter-spacing: 0.4px; }
    td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
    .total-box { display: flex; justify-content: space-between; align-items: center; background: #0f172a; color: #fff; padding: 12px 16px; border-radius: 4px; font-size: 16px; font-weight: 800; margin-bottom: 14px; }
    .notes { border: 1px dashed #94a3b8; padding: 10px 12px; border-radius: 4px; font-size: 12px; margin-bottom: 14px; background: #fff; }
    .legal { font-size: 12px; color: #334155; margin-bottom: 38px; }
    .signs { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 28px; }
    .sign-line { border-top: 1px solid #0f172a; padding-top: 6px; text-align: center; font-size: 12px; font-weight: 600; color: #334155; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="brand-title">${esc(doc.restaurantName || 'Alas Delivery')}</div>
        ${doc.restaurantAddress ? `<div class="muted">${esc(doc.restaurantAddress)}</div>` : ''}
        ${doc.restaurantPhone ? `<div class="muted">${esc(pt('phone_lbl'))}: ${esc(doc.restaurantPhone)}</div>` : ''}
      </div>
      <div>
        <div class="badge">${esc(pt('salary_receipt_title'))}</div>
        ${paidDateText ? `<div class="muted" style="text-align:right;margin-top:4px;">${esc(pt('pay_date_lbl'))}: <strong>${esc(paidDateText)}</strong></div>` : ''}
      </div>
    </div>

    <div class="grid">
      <div>
        <div class="field-lbl">${esc(pt('employee_lbl'))}</div>
        <div class="field-val">${esc(doc.employeeName || '—')}</div>
      </div>
      <div>
        <div class="field-lbl">${esc(pt('pay_period_lbl'))}</div>
        <div class="field-val">${esc(doc.periodLabel || '—')}</div>
      </div>
      ${doc.employeePosition ? `<div><div class="field-lbl">${esc(pt('position_lbl'))}</div><div class="field-val">${esc(doc.employeePosition)}</div></div>` : ''}
      ${doc.employeeDocument ? `<div><div class="field-lbl">${esc(pt('doc_id_lbl'))}</div><div class="field-val">${esc(doc.employeeDocument)}</div></div>` : ''}
      ${startDateText ? `<div><div class="field-lbl">${esc(pt('start_date_lbl'))}</div><div class="field-val">${esc(startDateText)}</div></div>` : ''}
      ${doc.methodName ? `<div><div class="field-lbl">${esc(pt('method_lbl'))}</div><div class="field-val">${esc(doc.methodName)}</div></div>` : ''}
    </div>

    <table>
      <thead>
        <tr>
          <th>Concepto</th>
          <th class="num">Detalle</th>
          <th class="num">${esc(pt('total_lbl'))}</th>
        </tr>
      </thead>
      <tbody>
        ${doc.baseSalary > 0 ? `
        <tr>
          <td>${esc(pt('base_salary_lbl'))}</td>
          <td class="num">${esc(doc.periodLabel || '')}</td>
          <td class="num">${esc(fmtMoney(doc.baseSalary))}</td>
        </tr>` : ''}
        ${doc.isProportional ? `
        <tr>
          <td>${esc(pt('proportional_lbl'))}</td>
          <td class="num">${esc(doc.workedDays)} / ${esc(doc.totalDays)} d</td>
          <td class="num">${esc(fmtMoney(doc.paidAmount))}</td>
        </tr>` : ''}
      </tbody>
    </table>

    <div class="total-box">
      <span>${esc(pt('net_paid_lbl'))}</span>
      <span>${esc(fmtMoney(doc.paidAmount))}</span>
    </div>

    ${doc.notes ? `<div class="notes"><strong>${esc(pt('notes_lbl'))}:</strong> ${esc(doc.notes)}</div>` : ''}

    <div class="legal">${esc(pt('receipt_legal_note'))}</div>

    <div class="signs">
      <div class="sign-line">${esc(pt('employer_sign_lbl'))}</div>
      <div class="sign-line">${esc(pt('employee_sign_lbl'))}</div>
    </div>
  </div>
</body>
</html>`;
  }

  const is58 = widthMm === '58';
  const pageSize = is58 ? '58mm auto' : '80mm auto';
  const bodyWidth = is58 ? '52mm' : '72mm';
  const baseFont = is58 ? '11px' : '12px';
  const bigItemFont = is58 ? '13px' : '15px';
  const totalFont = is58 ? '15px' : '17px';

  const dateText = doc.date ? (formatDateTime ? formatDateTime(doc.date) : new Date(doc.date).toLocaleString()) : '';

  let bodyHtml = '';

  if (doc.kind === 'salary_receipt') {
    const paidDateText = doc.paymentDate ? fmtDmy(doc.paymentDate) : '';
    const startDateText = doc.employeeStartDate ? fmtDmy(doc.employeeStartDate) : '';
    bodyHtml = `
      ${doc.restaurantName ? `<div class="center bold title">${esc(doc.restaurantName)}</div>` : ''}
      ${doc.restaurantAddress ? `<div class="center muted">${esc(doc.restaurantAddress)}</div>` : ''}
      <div class="center bold" style="margin-top:4px">${esc(pt('salary_receipt_title'))}</div>
      <div class="hr"></div>
      <div class="row"><span>${esc(pt('employee_lbl'))}:</span><span class="bold">${esc(doc.employeeName || '—')}</span></div>
      ${doc.employeePosition ? `<div class="row"><span>${esc(pt('position_lbl'))}:</span><span>${esc(doc.employeePosition)}</span></div>` : ''}
      ${doc.employeeDocument ? `<div class="row"><span>${esc(pt('doc_id_lbl'))}:</span><span>${esc(doc.employeeDocument)}</span></div>` : ''}
      ${startDateText ? `<div class="row"><span>${esc(pt('start_date_lbl'))}:</span><span>${esc(startDateText)}</span></div>` : ''}
      <div class="hr"></div>
      <div class="row"><span>${esc(pt('pay_period_lbl'))}:</span><span class="bold">${esc(doc.periodLabel || '—')}</span></div>
      ${paidDateText ? `<div class="row"><span>${esc(pt('pay_date_lbl'))}:</span><span>${esc(paidDateText)}</span></div>` : ''}
      ${doc.methodName ? `<div class="row"><span>${esc(pt('method_lbl'))}:</span><span>${esc(doc.methodName)}</span></div>` : ''}
      <div class="hr"></div>
      ${doc.baseSalary > 0 ? `<div class="row"><span>${esc(pt('base_salary_lbl'))}</span><span>${esc(fmtMoney(doc.baseSalary))}</span></div>` : ''}
      ${doc.isProportional ? `<div class="row"><span>${esc(pt('worked_days_lbl'))}</span><span>${esc(doc.workedDays)}/${esc(doc.totalDays)} d</span></div>` : ''}
      <div class="row bold total-row"><span>${esc(pt('net_paid_lbl'))}</span><span>${esc(fmtMoney(doc.paidAmount))}</span></div>
      ${doc.notes ? `<div class="notes-box"><span class="bold">${esc(pt('notes_lbl'))}:</span> ${esc(doc.notes)}</div>` : ''}
      <div class="hr"></div>
      <div class="muted">${esc(pt('receipt_legal_note'))}</div>
      <div style="margin-top:24px;border-top:1px solid #000;padding-top:3px;text-align:center;" class="muted">${esc(pt('employee_sign_lbl'))}</div>
      <div style="margin-top:20px;border-top:1px solid #000;padding-top:3px;text-align:center;" class="muted">${esc(pt('employer_sign_lbl'))}</div>
    `;
  } else if (doc.kind === 'kitchen') {
    const itemsHtml = (doc.items || []).map((it) => {
      const qty = Number(it.qty || it.quantity || 1);
      const unit = it.unit_label ? ` (${esc(it.unit_label)})` : '';
      return `
        <div class="kitchen-item">
          <span class="kitchen-qty">${esc(qty)}x</span>
          <span class="kitchen-name">${esc(it.name)}${unit}</span>
        </div>`;
    }).join('');

    bodyHtml = `
      <div class="center bold title">${esc(pt('kitchen_ticket'))}</div>
      ${doc.restaurantName ? `<div class="center muted">${esc(doc.restaurantName)}</div>` : ''}
      <div class="hr"></div>
      <div class="center bold big">${esc(doc.channelLabel || '')}</div>
      ${dateText ? `<div class="center muted">${esc(dateText)}</div>` : ''}
      ${doc.customerName ? `<div class="row"><span>${esc(pt('customer_lbl'))}:</span><span class="bold">${esc(doc.customerName)}</span></div>` : ''}
      ${doc.waiterName ? `<div class="row"><span>${esc(pt('waiter_lbl'))}:</span><span>${esc(doc.waiterName)}</span></div>` : ''}
      <div class="hr"></div>
      ${itemsHtml || `<div class="muted center">${esc(pt('no_items'))}</div>`}
      ${doc.notes ? `<div class="notes-box"><span class="bold">${esc(pt('notes_lbl'))}:</span> ${esc(doc.notes)}</div>` : ''}
    `;
  } else if (doc.kind === 'shift') {
    const t = doc.totals || {};
    const diff = Number(doc.difference || 0);
    const diffSign = diff > 0 ? '+' : diff < 0 ? '-' : '';
    const drvNet = Number(t.driver_settlement_net || 0);
    const drvSign = drvNet > 0 ? '+' : '-';

    bodyHtml = `
      ${doc.restaurantName ? `<div class="center bold title">${esc(doc.restaurantName)}</div>` : ''}
      <div class="center bold">${esc(doc.isHandover ? pt('shift_handover_title') : pt('shift_close_title'))}</div>
      <div class="hr"></div>
      <div class="row"><span>${esc(pt('by_lbl'))}:</span><span class="bold">${esc(doc.actorLabel || '—')}</span></div>
      ${doc.openedAt ? `<div class="row"><span>${esc(pt('opened_lbl'))}:</span><span>${esc(formatDateTime ? formatDateTime(doc.openedAt) : doc.openedAt)}</span></div>` : ''}
      ${doc.closedAt ? `<div class="row"><span>${esc(pt('closed_lbl'))}:</span><span>${esc(formatDateTime ? formatDateTime(doc.closedAt) : doc.closedAt)}</span></div>` : ''}
      <div class="hr"></div>
      <div class="row"><span>${esc(pt('opening_lbl'))}</span><span>${esc(fmtMoney(t.opening))}</span></div>
      <div class="row"><span>${esc(pt('cash_delivery_lbl'))}</span><span>+${esc(fmtMoney(t.cash_delivery))}</span></div>
      <div class="row"><span>${esc(pt('cash_salon_lbl'))}</span><span>+${esc(fmtMoney(t.cash_salon))}</span></div>
      <div class="row"><span>${esc(pt('cash_counter_lbl'))}</span><span>+${esc(fmtMoney(t.cash_counter))}</span></div>
      <div class="row"><span>${esc(pt('deposits_lbl'))}</span><span>+${esc(fmtMoney(t.deposits))}</span></div>
      <div class="row"><span>${esc(pt('withdrawals_lbl'))}</span><span>-${esc(fmtMoney(t.withdrawals))}</span></div>
      <div class="row"><span>${esc(pt('expenses_lbl'))}</span><span>-${esc(fmtMoney(t.cash_expenses))}</span></div>
      ${drvNet !== 0 ? `<div class="row"><span>${esc(pt('drivers_lbl'))}</span><span>${esc(drvSign)}${esc(fmtMoney(Math.abs(drvNet)))}</span></div>` : ''}
      <div class="hr"></div>
      <div class="row bold"><span>${esc(pt('expected_lbl'))}</span><span>${esc(fmtMoney(doc.expectedCash))}</span></div>
      <div class="row bold"><span>${esc(pt('counted_lbl'))}</span><span>${esc(fmtMoney(doc.countedCash))}</span></div>
      <div class="row bold total-row"><span>${esc(pt('diff_lbl'))}</span><span>${esc(diffSign)}${esc(fmtMoney(Math.abs(diff)))}</span></div>
      ${Number(t.other_methods || 0) > 0 ? `<div class="row muted"><span>${esc(pt('other_methods_lbl'))}</span><span>${esc(fmtMoney(t.other_methods))}</span></div>` : ''}
      ${doc.isHandover ? `<div class="center muted" style="margin-top:4px">${esc(doc.agreed ? pt('agreed_lbl') : pt('disagreed_lbl'))}</div>` : ''}
      ${doc.notes ? `<div class="notes-box"><span class="bold">${esc(pt('notes_lbl'))}:</span> ${esc(doc.notes)}</div>` : ''}
    `;
  } else {
    // Customer receipt / pre-check
    const items = doc.items || [];
    const itemsHtml = items.map((it) => {
      const qty = Number(it.qty || it.quantity || 1);
      const price = Number(it.price || 0);
      const lineTotal = qty * price;
      return `
        <div class="item-line">
          <div class="row">
            <span>${esc(qty)}x ${esc(it.name)}</span>
            <span class="bold">${esc(fmtMoney(lineTotal))}</span>
          </div>
          ${qty > 1 && price > 0 ? `<div class="muted small-sub">${esc(qty)} × ${esc(fmtMoney(price))}</div>` : ''}
        </div>`;
    }).join('');

    const subtotal = Number(doc.subtotal ?? doc.finalAmount ?? 0);
    const finalAmt = Number(doc.finalAmount ?? subtotal);
    const delta = Math.round((finalAmt - subtotal) * 100) / 100;

    bodyHtml = `
      <div class="center bold title">${esc(doc.restaurantName || 'Alas Delivery')}</div>
      ${doc.restaurantPhone ? `<div class="center muted">${esc(pt('phone_lbl'))}: ${esc(doc.restaurantPhone)}</div>` : ''}
      ${doc.restaurantAddress ? `<div class="center muted">${esc(doc.restaurantAddress)}</div>` : ''}
      <div class="center bold" style="margin-top:4px">${esc(doc.isPreCheck ? pt('precheck_badge') : pt('customer_receipt'))}</div>
      <div class="hr"></div>
      ${dateText ? `<div class="row"><span>${esc(dateText)}</span></div>` : ''}
      ${doc.channelLabel ? `<div class="row"><span>${esc(doc.channelLabel)}</span></div>` : ''}
      ${doc.customerName ? `<div class="row"><span>${esc(pt('customer_lbl'))}:</span><span class="bold">${esc(doc.customerName)}</span></div>` : ''}
      ${doc.address ? `<div class="muted">${esc(pt('address_lbl'))}: ${esc(doc.address)}</div>` : ''}
      <div class="hr"></div>
      ${itemsHtml || `<div class="muted center">${esc(pt('no_items'))}</div>`}
      <div class="hr"></div>
      <div class="row"><span>${esc(pt('subtotal_lbl'))}</span><span>${esc(fmtMoney(subtotal))}</span></div>
      ${delta < -0.01 ? `<div class="row"><span>${esc(pt('discount_lbl'))}</span><span>-${esc(fmtMoney(Math.abs(delta)))}</span></div>` : ''}
      ${delta > 0.01 ? `<div class="row"><span>${esc(pt('surcharge_lbl'))}</span><span>+${esc(fmtMoney(delta))}</span></div>` : ''}
      <div class="row bold total-row"><span>${esc(pt('total_lbl'))}</span><span>${esc(fmtMoney(finalAmt))}</span></div>
      ${doc.methodName ? `<div class="row"><span>${esc(pt('method_lbl'))}:</span><span>${esc(doc.methodName)}</span></div>` : ''}
      ${doc.statusLabel ? `<div class="row bold"><span>${esc(pt('status_lbl'))}:</span><span>${esc(doc.statusLabel)}</span></div>` : ''}
      ${doc.notes ? `<div class="notes-box"><span class="bold">${esc(pt('notes_lbl'))}:</span> ${esc(doc.notes)}</div>` : ''}
      <div class="hr"></div>
      <div class="center muted">${esc(pt('not_fiscal'))}</div>
      <div class="center bold" style="margin-top:4px">${esc(pt('thanks'))}</div>
    `;
  }

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Print</title>
  <style>
    @page {
      size: ${pageSize};
      margin: 2mm;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0 auto;
      padding: 2mm 1mm 6mm;
      width: ${bodyWidth};
      color: #000;
      background: #fff;
      font-family: 'Courier New', Courier, monospace;
      font-size: ${baseFont};
      line-height: 1.3;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .title { font-size: ${is58 ? '13px' : '15px'}; letter-spacing: 0.3px; }
    .big { font-size: ${is58 ? '14px' : '16px'}; }
    .muted { color: #333; font-size: ${is58 ? '10px' : '11px'}; }
    .small-sub { padding-left: 8px; }
    .hr { border-top: 1px dashed #000; margin: 5px 0; }
    .row { display: flex; justify-content: space-between; gap: 6px; margin: 2px 0; }
    .row > span:first-child { overflow-wrap: anywhere; }
    .row > span:last-child { white-space: nowrap; }
    .total-row { font-size: ${totalFont}; border-top: 1px solid #000; padding-top: 3px; margin-top: 3px; }
    .kitchen-item { display: flex; gap: 6px; font-size: ${bigItemFont}; font-weight: 700; padding: 3px 0; border-bottom: 1px dotted #888; }
    .kitchen-qty { min-width: 24px; }
    .item-line { margin: 2px 0; }
    .notes-box { margin-top: 6px; padding: 4px; border: 1px dashed #000; font-size: ${is58 ? '10px' : '11px'}; }
  </style>
</head>
<body>
  ${bodyHtml}
</body>
</html>`;
}

export function printThermalDocument(doc, widthMm, pt, formatDateTime) {
  const html = buildThermalHtml(doc, widthMm, pt, formatDateTime);
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';

  const cleanup = () => {
    try {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    } catch {
      /* noop */
    }
  };

  iframe.onload = () => {
    try {
      const win = iframe.contentWindow;
      if (!win) { cleanup(); return; }
      win.onafterprint = cleanup;
      setTimeout(() => {
        win.focus();
        win.print();
      }, 60);
    } catch {
      cleanup();
    }
  };

  document.body.appendChild(iframe);
  iframe.srcdoc = html;
  setTimeout(cleanup, 60000);
}
