import React, { useState, useEffect } from 'react';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useSettings } from '@/contexts/SettingsContext';
import { usePrintT } from '@/lib/printI18n';
import { getSavedPrintWidth, savePrintWidth, printThermalDocument, fmtMoney } from '@/lib/printThermal';

export const PrintWidthToggle = ({ value, onChange, className = '' }) => {
  const pt = usePrintT();
  return (
    <div className={`inline-flex rounded-lg border border-slate-200 overflow-hidden text-xs font-semibold ${className}`}>
      {['58', '80'].map((mm) => (
        <button
          key={mm}
          type="button"
          onClick={() => {
            const saved = savePrintWidth(mm);
            onChange?.(saved);
          }}
          className={`px-2.5 py-1.5 transition-colors ${value === mm ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
        >
          {pt(`width_${mm}`)}
        </button>
      ))}
    </div>
  );
};

const Row = ({ label, value, bold = false, muted = false }) => (
  <div className={`flex justify-between gap-2 py-0.5 ${bold ? 'font-bold text-slate-950' : muted ? 'text-slate-500 text-[11px]' : 'text-slate-800'}`}>
    <span className="break-words">{label}</span>
    <span className="whitespace-nowrap tabular-nums">{value}</span>
  </div>
);

const PrintTicketDialog = ({ doc, open, onClose }) => {
  const pt = usePrintT();
  const { formatDateTime } = useSettings();
  const [widthMm, setWidthMm] = useState(getSavedPrintWidth);

  useEffect(() => {
    if (open) setWidthMm(getSavedPrintWidth());
  }, [open]);

  const handlePrint = () => {
    if (!doc) return;
    printThermalDocument(doc, widthMm, pt, formatDateTime);
  };

  if (!doc) return null;

  const is58 = widthMm === '58';
  const dateText = doc.date ? formatDateTime(doc.date) : '';

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose?.(); }}>
      <DialogContent className="sm:max-w-md bg-slate-100 max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-slate-900 flex items-center justify-between gap-2 pr-6">
            <span className="flex items-center gap-2">
              <Printer className="w-5 h-5 text-orange-600" />
              {pt('preview_title')}
            </span>
            <PrintWidthToggle value={widthMm} onChange={setWidthMm} />
          </DialogTitle>
        </DialogHeader>

        {/* Vista previa en papel térmico */}
        <div className="flex justify-center py-2">
          <div
            className={`bg-white text-slate-950 font-mono shadow-md border border-slate-200 rounded-sm p-3.5 transition-all ${
              is58 ? 'w-[220px] text-[11px]' : 'w-[300px] text-xs'
            }`}
          >
            {doc.kind === 'kitchen' && (
              <div className="space-y-1.5">
                <p className="text-center font-bold text-sm">{pt('kitchen_ticket')}</p>
                {doc.restaurantName && <p className="text-center text-[11px] text-slate-600">{doc.restaurantName}</p>}
                <hr className="border-dashed border-slate-400 my-1.5" />
                {doc.channelLabel && <p className="text-center font-bold text-base">{doc.channelLabel}</p>}
                {dateText && <p className="text-center text-[11px] text-slate-500">{dateText}</p>}
                {doc.customerName && <Row label={`${pt('customer_lbl')}:`} value={doc.customerName} bold />}
                {doc.waiterName && <Row label={`${pt('waiter_lbl')}:`} value={doc.waiterName} />}
                <hr className="border-dashed border-slate-400 my-1.5" />
                {(doc.items || []).length === 0 ? (
                  <p className="text-center text-slate-500">{pt('no_items')}</p>
                ) : (
                  <div className="divide-y divide-dotted divide-slate-300">
                    {doc.items.map((it, i) => (
                      <div key={i} className={`flex gap-2 py-1 font-bold ${is58 ? 'text-xs' : 'text-sm'}`}>
                        <span>{Number(it.qty || it.quantity || 1)}x</span>
                        <span>{it.name}{it.unit_label ? ` (${it.unit_label})` : ''}</span>
                      </div>
                    ))}
                  </div>
                )}
                {doc.notes && (
                  <div className="mt-2 p-1.5 border border-dashed border-slate-600 text-[11px]">
                    <strong>{pt('notes_lbl')}:</strong> {doc.notes}
                  </div>
                )}
              </div>
            )}

            {doc.kind === 'shift' && (() => {
              const t = doc.totals || {};
              const diff = Number(doc.difference || 0);
              const diffSign = diff > 0 ? '+' : diff < 0 ? '-' : '';
              const drvNet = Number(t.driver_settlement_net || 0);
              const drvSign = drvNet > 0 ? '+' : '-';
              return (
                <div className="space-y-1">
                  {doc.restaurantName && <p className="text-center font-bold text-sm">{doc.restaurantName}</p>}
                  <p className="text-center font-bold">{doc.isHandover ? pt('shift_handover_title') : pt('shift_close_title')}</p>
                  <hr className="border-dashed border-slate-400 my-1.5" />
                  <Row label={`${pt('by_lbl')}:`} value={doc.actorLabel || '—'} bold />
                  {doc.openedAt && <Row label={`${pt('opened_lbl')}:`} value={formatDateTime(doc.openedAt)} />}
                  {doc.closedAt && <Row label={`${pt('closed_lbl')}:`} value={formatDateTime(doc.closedAt)} />}
                  <hr className="border-dashed border-slate-400 my-1.5" />
                  <Row label={pt('opening_lbl')} value={fmtMoney(t.opening)} />
                  <Row label={pt('cash_delivery_lbl')} value={`+${fmtMoney(t.cash_delivery)}`} />
                  <Row label={pt('cash_salon_lbl')} value={`+${fmtMoney(t.cash_salon)}`} />
                  <Row label={pt('cash_counter_lbl')} value={`+${fmtMoney(t.cash_counter)}`} />
                  <Row label={pt('deposits_lbl')} value={`+${fmtMoney(t.deposits)}`} />
                  <Row label={pt('withdrawals_lbl')} value={`-${fmtMoney(t.withdrawals)}`} />
                  <Row label={pt('expenses_lbl')} value={`-${fmtMoney(t.cash_expenses)}`} />
                  {drvNet !== 0 && <Row label={pt('drivers_lbl')} value={`${drvSign}${fmtMoney(Math.abs(drvNet))}`} />}
                  <hr className="border-dashed border-slate-400 my-1.5" />
                  <Row label={pt('expected_lbl')} value={fmtMoney(doc.expectedCash)} bold />
                  <Row label={pt('counted_lbl')} value={fmtMoney(doc.countedCash)} bold />
                  <div className="border-t border-slate-900 pt-1 mt-1 flex justify-between font-bold text-sm">
                    <span>{pt('diff_lbl')}</span>
                    <span className="tabular-nums">{diffSign}{fmtMoney(Math.abs(diff))}</span>
                  </div>
                  {Number(t.other_methods || 0) > 0 && (
                    <Row label={pt('other_methods_lbl')} value={fmtMoney(t.other_methods)} muted />
                  )}
                  {doc.isHandover && (
                    <p className="text-center text-[11px] text-slate-600 pt-1">
                      {doc.agreed ? pt('agreed_lbl') : pt('disagreed_lbl')}
                    </p>
                  )}
                  {doc.notes && (
                    <div className="mt-2 p-1.5 border border-dashed border-slate-600 text-[11px]">
                      <strong>{pt('notes_lbl')}:</strong> {doc.notes}
                    </div>
                  )}
                </div>
              );
            })()}

            {doc.kind === 'receipt' && (() => {
              const subtotal = Number(doc.subtotal ?? doc.finalAmount ?? 0);
              const finalAmt = Number(doc.finalAmount ?? subtotal);
              const delta = Math.round((finalAmt - subtotal) * 100) / 100;
              return (
                <div className="space-y-1">
                  <p className="text-center font-bold text-sm">{doc.restaurantName || 'Alas Delivery'}</p>
                  {doc.restaurantPhone && <p className="text-center text-[11px] text-slate-600">{pt('phone_lbl')}: {doc.restaurantPhone}</p>}
                  {doc.restaurantAddress && <p className="text-center text-[11px] text-slate-600">{doc.restaurantAddress}</p>}
                  <p className="text-center font-bold pt-0.5">{doc.isPreCheck ? pt('precheck_badge') : pt('customer_receipt')}</p>
                  <hr className="border-dashed border-slate-400 my-1.5" />
                  {dateText && <p className="text-[11px] text-slate-600">{dateText}</p>}
                  {doc.channelLabel && <p className="font-semibold">{doc.channelLabel}</p>}
                  {doc.customerName && <Row label={`${pt('customer_lbl')}:`} value={doc.customerName} bold />}
                  {doc.address && <p className="text-[11px] text-slate-600">{pt('address_lbl')}: {doc.address}</p>}
                  <hr className="border-dashed border-slate-400 my-1.5" />
                  {(doc.items || []).length === 0 ? (
                    <p className="text-center text-slate-500">{pt('no_items')}</p>
                  ) : (
                    doc.items.map((it, i) => {
                      const qty = Number(it.qty || it.quantity || 1);
                      const price = Number(it.price || 0);
                      return (
                        <div key={i} className="py-0.5">
                          <Row label={`${qty}x ${it.name}`} value={fmtMoney(qty * price)} />
                          {qty > 1 && price > 0 && <p className="text-[10px] text-slate-500 pl-2">{qty} × {fmtMoney(price)}</p>}
                        </div>
                      );
                    })
                  )}
                  <hr className="border-dashed border-slate-400 my-1.5" />
                  <Row label={pt('subtotal_lbl')} value={fmtMoney(subtotal)} />
                  {delta < -0.01 && <Row label={pt('discount_lbl')} value={`-${fmtMoney(Math.abs(delta))}`} />}
                  {delta > 0.01 && <Row label={pt('surcharge_lbl')} value={`+${fmtMoney(delta)}`} />}
                  <div className="border-t border-slate-900 pt-1 mt-1 flex justify-between font-bold text-sm">
                    <span>{pt('total_lbl')}</span>
                    <span className="tabular-nums">{fmtMoney(finalAmt)}</span>
                  </div>
                  {doc.methodName && <Row label={`${pt('method_lbl')}:`} value={doc.methodName} />}
                  {doc.statusLabel && <Row label={`${pt('status_lbl')}:`} value={doc.statusLabel} bold />}
                  {doc.notes && (
                    <div className="mt-2 p-1.5 border border-dashed border-slate-600 text-[11px]">
                      <strong>{pt('notes_lbl')}:</strong> {doc.notes}
                    </div>
                  )}
                  <hr className="border-dashed border-slate-400 my-1.5" />
                  <p className="text-center text-[10px] text-slate-500">{pt('not_fiscal')}</p>
                  <p className="text-center font-bold pt-0.5">{pt('thanks')}</p>
                </div>
              );
            })()}
          </div>
        </div>

        <div className="flex gap-2 justify-end pt-2">
          <Button variant="outline" onClick={onClose} className="text-slate-900">
            {pt('close_btn')}
          </Button>
          <Button onClick={handlePrint} className="bg-slate-900 hover:bg-slate-800 text-white gap-1.5">
            <Printer className="w-4 h-4" />
            {pt('print_btn')} ({widthMm} mm)
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default PrintTicketDialog;
