import React, { useState, useEffect } from 'react';
import { Printer, Mail, Loader2, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { supabase, supabaseUrl, supabaseAnonKey } from '@/lib/customSupabaseClient';
import { useSettings } from '@/contexts/SettingsContext';
import { usePrintT } from '@/lib/printI18n';
import { getSavedPrintWidth, savePrintWidth, printThermalDocument, buildSalaryReceiptMailtoUrl, fmtMoney, fmtDmy } from '@/lib/printThermal';

export const PrintWidthToggle = ({ value, onChange, includeA4 = false, className = '' }) => {
  const pt = usePrintT();
  const options = includeA4 ? ['a4', '80', '58'] : ['58', '80'];
  return (
    <div className={`inline-flex rounded-lg border border-slate-200 overflow-hidden text-xs font-semibold ${className}`}>
      {options.map((mm) => (
        <button
          key={mm}
          type="button"
          onClick={() => {
            if (mm === '58' || mm === '80') savePrintWidth(mm);
            onChange?.(mm);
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
  const { toast } = useToast();
  const { formatDateTime } = useSettings();
  const [widthMm, setWidthMm] = useState(getSavedPrintWidth);
  const [emailTo, setEmailTo] = useState('');
  const [sendingEmail, setSendingEmail] = useState(false);
  const [showMailtoFallback, setShowMailtoFallback] = useState(false);

  useEffect(() => {
    if (open) {
      setWidthMm(doc?.kind === 'salary_receipt' ? 'a4' : getSavedPrintWidth());
      setEmailTo(doc?.employeeEmail || '');
      setShowMailtoFallback(false);
    }
  }, [open, doc?.kind, doc?.employeeEmail]);

  const handlePrint = () => {
    if (!doc) return;
    printThermalDocument(doc, widthMm, pt, formatDateTime);
  };

  const handleSendEmail = async () => {
    if (!doc || doc.kind !== 'salary_receipt') return;
    const targetEmail = String(emailTo || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      toast({ variant: 'destructive', title: pt('email_need_valid') });
      return;
    }
    setSendingEmail(true);
    setShowMailtoFallback(false);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;

      const resp = await fetch(`${supabaseUrl}/functions/v1/promotions-api`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey,
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          action: 'send_salary_receipt',
          restaurantId: doc.restaurantId,
          employeeId: doc.employeeId || null,
          to: targetEmail,
          receipt: {
            employeeName: doc.employeeName,
            employeeEmail: targetEmail,
            employeePosition: doc.employeePosition,
            employeeDocument: doc.employeeDocument,
            periodLabel: doc.periodLabel,
            paymentDate: doc.paymentDate,
            baseSalary: doc.baseSalary,
            paidAmount: doc.paidAmount,
            isProportional: doc.isProportional,
            workedDays: doc.workedDays,
            totalDays: doc.totalDays,
            methodName: doc.methodName,
            notes: doc.notes,
          },
        }),
      });
      const result = await resp.json().catch(() => ({}));
      if (resp.ok && result.ok && result.emailSent) {
        toast({ title: pt('email_sent_ok').replace('{email}', targetEmail) });
        return;
      }
      setShowMailtoFallback(true);
      if (resp.ok && result.ok && result.emailConfigured === false) {
        toast({ description: pt('email_not_configured_hint') });
      } else {
        toast({
          variant: 'destructive',
          title: pt('email_not_configured_hint'),
          description: result.error || result.message || `HTTP ${resp.status}`,
        });
      }
    } catch (err) {
      setShowMailtoFallback(true);
      toast({ variant: 'destructive', title: pt('email_not_configured_hint'), description: err?.message || undefined });
    } finally {
      setSendingEmail(false);
    }
  };

  if (!doc) return null;

  const is58 = widthMm === '58';
  const isA4 = widthMm === 'a4' && doc.kind === 'salary_receipt';
  const dateText = doc.date ? formatDateTime(doc.date) : '';

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose?.(); }}>
      <DialogContent className={`${isA4 ? 'sm:max-w-2xl' : 'sm:max-w-md'} bg-slate-100 max-h-[92vh] overflow-y-auto`}>
        <DialogHeader>
          <DialogTitle className="text-slate-900 flex items-center justify-between gap-2 pr-6">
            <span className="flex items-center gap-2">
              <Printer className="w-5 h-5 text-orange-600" />
              {pt('preview_title')}
            </span>
            <PrintWidthToggle value={widthMm} onChange={setWidthMm} includeA4={doc.kind === 'salary_receipt'} />
          </DialogTitle>
        </DialogHeader>

        {/* Vista previa */}
        <div className="flex justify-center py-2">
          {isA4 ? (
            <div className="w-full bg-white text-slate-950 shadow-md border border-slate-300 rounded-md p-6 space-y-4 font-sans text-sm">
              <div className="flex justify-between items-start border-b-2 border-slate-900 pb-3 gap-4">
                <div>
                  <p className="text-lg font-extrabold">{doc.restaurantName || 'Alas Delivery'}</p>
                  {doc.restaurantAddress && <p className="text-xs text-slate-600">{doc.restaurantAddress}</p>}
                  {doc.restaurantPhone && <p className="text-xs text-slate-600">{pt('phone_lbl')}: {doc.restaurantPhone}</p>}
                </div>
                <div className="text-right">
                  <span className="inline-block border-2 border-slate-900 px-3 py-1 rounded font-extrabold text-xs tracking-wide">
                    {pt('salary_receipt_title')}
                  </span>
                  {doc.paymentDate && (
                    <p className="text-xs text-slate-600 mt-1.5">
                      {pt('pay_date_lbl')}: <strong>{fmtDmy(doc.paymentDate)}</strong>
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-md p-3">
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500">{pt('employee_lbl')}</p>
                  <p className="font-bold text-slate-900">{doc.employeeName || '—'}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500">{pt('pay_period_lbl')}</p>
                  <p className="font-bold text-slate-900">{doc.periodLabel || '—'}</p>
                </div>
                {doc.employeePosition && (
                  <div>
                    <p className="text-[10px] font-bold uppercase text-slate-500">{pt('position_lbl')}</p>
                    <p className="font-semibold text-slate-800">{doc.employeePosition}</p>
                  </div>
                )}
                {doc.employeeDocument && (
                  <div>
                    <p className="text-[10px] font-bold uppercase text-slate-500">{pt('doc_id_lbl')}</p>
                    <p className="font-semibold text-slate-800">{doc.employeeDocument}</p>
                  </div>
                )}
                {doc.employeeStartDate && (
                  <div>
                    <p className="text-[10px] font-bold uppercase text-slate-500">{pt('start_date_lbl')}</p>
                    <p className="font-semibold text-slate-800">{fmtDmy(doc.employeeStartDate)}</p>
                  </div>
                )}
                {doc.methodName && (
                  <div>
                    <p className="text-[10px] font-bold uppercase text-slate-500">{pt('method_lbl')}</p>
                    <p className="font-semibold text-slate-800">{doc.methodName}</p>
                  </div>
                )}
              </div>

              <div className="border border-slate-200 rounded-md overflow-hidden">
                <div className="grid grid-cols-12 bg-slate-100 px-3 py-2 text-[11px] font-bold uppercase text-slate-600">
                  <span className="col-span-6">{pt('salary_receipt_title')}</span>
                  <span className="col-span-3 text-right">{pt('worked_days_lbl')}</span>
                  <span className="col-span-3 text-right">{pt('total_lbl')}</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {doc.baseSalary > 0 && (
                    <div className="grid grid-cols-12 px-3 py-2 text-xs">
                      <span className="col-span-6 text-slate-800">{pt('base_salary_lbl')}</span>
                      <span className="col-span-3 text-right text-slate-500">{doc.periodLabel || ''}</span>
                      <span className="col-span-3 text-right font-semibold tabular-nums">{fmtMoney(doc.baseSalary)}</span>
                    </div>
                  )}
                  {doc.isProportional && (
                    <div className="grid grid-cols-12 px-3 py-2 text-xs bg-amber-50/50">
                      <span className="col-span-6 text-slate-800">{pt('proportional_lbl')}</span>
                      <span className="col-span-3 text-right text-slate-700 font-semibold">{doc.workedDays} / {doc.totalDays} d</span>
                      <span className="col-span-3 text-right font-bold tabular-nums">{fmtMoney(doc.paidAmount)}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-between items-center bg-slate-900 text-white px-4 py-2.5 rounded font-bold text-base">
                <span>{pt('net_paid_lbl')}</span>
                <span className="tabular-nums">{fmtMoney(doc.paidAmount)}</span>
              </div>

              {doc.notes && (
                <div className="border border-dashed border-slate-400 rounded p-2.5 text-xs text-slate-700">
                  <strong>{pt('notes_lbl')}:</strong> {doc.notes}
                </div>
              )}

              <p className="text-xs text-slate-600">{pt('receipt_legal_note')}</p>

              <div className="grid grid-cols-2 gap-8 pt-6">
                <div className="border-t border-slate-800 pt-1.5 text-center text-xs font-semibold text-slate-600">
                  {pt('employer_sign_lbl')}
                </div>
                <div className="border-t border-slate-800 pt-1.5 text-center text-xs font-semibold text-slate-600">
                  {pt('employee_sign_lbl')}
                </div>
              </div>
            </div>
          ) : (
            <div
              className={`bg-white text-slate-950 font-mono shadow-md border border-slate-200 rounded-sm p-3.5 transition-all ${
                is58 ? 'w-[220px] text-[11px]' : 'w-[300px] text-xs'
              }`}
            >
              {doc.kind === 'salary_receipt' && (
                <div className="space-y-1">
                  {doc.restaurantName && <p className="text-center font-bold text-sm">{doc.restaurantName}</p>}
                  {doc.restaurantAddress && <p className="text-center text-[11px] text-slate-600">{doc.restaurantAddress}</p>}
                  <p className="text-center font-bold pt-0.5">{pt('salary_receipt_title')}</p>
                  <hr className="border-dashed border-slate-400 my-1.5" />
                  <Row label={`${pt('employee_lbl')}:`} value={doc.employeeName || '—'} bold />
                  {doc.employeePosition && <Row label={`${pt('position_lbl')}:`} value={doc.employeePosition} />}
                  {doc.employeeDocument && <Row label={`${pt('doc_id_lbl')}:`} value={doc.employeeDocument} />}
                  {doc.employeeStartDate && <Row label={`${pt('start_date_lbl')}:`} value={fmtDmy(doc.employeeStartDate)} />}
                  <hr className="border-dashed border-slate-400 my-1.5" />
                  <Row label={`${pt('pay_period_lbl')}:`} value={doc.periodLabel || '—'} bold />
                  {doc.paymentDate && <Row label={`${pt('pay_date_lbl')}:`} value={fmtDmy(doc.paymentDate)} />}
                  {doc.methodName && <Row label={`${pt('method_lbl')}:`} value={doc.methodName} />}
                  <hr className="border-dashed border-slate-400 my-1.5" />
                  {doc.baseSalary > 0 && <Row label={pt('base_salary_lbl')} value={fmtMoney(doc.baseSalary)} />}
                  {doc.isProportional && <Row label={pt('worked_days_lbl')} value={`${doc.workedDays}/${doc.totalDays} d`} />}
                  <div className="border-t border-slate-900 pt-1 mt-1 flex justify-between font-bold text-sm">
                    <span>{pt('net_paid_lbl')}</span>
                    <span className="tabular-nums">{fmtMoney(doc.paidAmount)}</span>
                  </div>
                  {doc.notes && (
                    <div className="mt-2 p-1.5 border border-dashed border-slate-600 text-[11px]">
                      <strong>{pt('notes_lbl')}:</strong> {doc.notes}
                    </div>
                  )}
                  <hr className="border-dashed border-slate-400 my-1.5" />
                  <p className="text-[10px] text-slate-600">{pt('receipt_legal_note')}</p>
                  <div className="mt-6 border-t border-slate-800 pt-1 text-center text-[10px] text-slate-600">{pt('employee_sign_lbl')}</div>
                  <div className="mt-5 border-t border-slate-800 pt-1 text-center text-[10px] text-slate-600">{pt('employer_sign_lbl')}</div>
                </div>
              )}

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
          )}
        </div>

        {doc.kind === 'salary_receipt' && (
          <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex-1 min-w-[200px] text-xs font-semibold text-slate-700 space-y-1">
                <span>{pt('email_to_lbl')}</span>
                <Input
                  type="email"
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                  placeholder={pt('email_to_ph')}
                  className="bg-white text-slate-900 h-9 text-sm"
                />
              </label>
              <Button
                type="button"
                onClick={handleSendEmail}
                disabled={sendingEmail}
                className="bg-orange-600 hover:bg-orange-700 text-white h-9 gap-1.5"
              >
                {sendingEmail ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                {sendingEmail ? pt('sending_email') : pt('send_email_btn')}
              </Button>
            </div>
            {showMailtoFallback && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2 text-xs text-amber-900">
                <span>{pt('email_not_configured_hint')}</span>
                <a
                  href={buildSalaryReceiptMailtoUrl(doc, emailTo, pt)}
                  className="inline-flex items-center gap-1 font-bold underline text-orange-700 hover:text-orange-800"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {pt('email_open_client')}
                </a>
              </div>
            )}
          </div>
        )}

        <div className="flex gap-2 justify-end pt-2">
          <Button variant="outline" onClick={onClose} className="text-slate-900">
            {pt('close_btn')}
          </Button>
          <Button onClick={handlePrint} className="bg-slate-900 hover:bg-slate-800 text-white gap-1.5">
            <Printer className="w-4 h-4" />
            {pt('print_btn')} ({pt(`width_${widthMm}`)})
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default PrintTicketDialog;
