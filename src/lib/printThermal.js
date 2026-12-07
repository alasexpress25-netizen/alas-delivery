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

export function buildThermalHtml(doc, widthMm, pt, formatDateTime) {
  const is58 = widthMm === '58';
  const pageSize = is58 ? '58mm auto' : '80mm auto';
  const bodyWidth = is58 ? '52mm' : '72mm';
  const baseFont = is58 ? '11px' : '12px';
  const bigItemFont = is58 ? '13px' : '15px';
  const totalFont = is58 ? '15px' : '17px';

  const dateText = doc.date ? (formatDateTime ? formatDateTime(doc.date) : new Date(doc.date).toLocaleString()) : '';

  let bodyHtml = '';

  if (doc.kind === 'kitchen') {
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
