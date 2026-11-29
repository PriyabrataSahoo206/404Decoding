import React from 'react';
import {
  FileText,
  Upload,
  Trash2,
  Search,
  AlertTriangle,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { InvoiceRecord } from '../types/invoice';
import {
  displayGrnStatus,
  displayNullableField,
  MISSING_DOC_LABEL,
} from '../ml/docMatcher';

interface SavedRecordsLedgerProps {
  invoices: InvoiceRecord[];
  activeInvoiceId: string | null;
  onInvestigateCase: (invoice: InvoiceRecord) => void;
  onAttachMissingDoc: (invoice: InvoiceRecord) => void;
  onDeleteCase: (id: string) => void;
  onOpenAddNew: () => void;
}

export const SavedRecordsLedger: React.FC<SavedRecordsLedgerProps> = ({
  invoices,
  activeInvoiceId,
  onInvestigateCase,
  onAttachMissingDoc,
  onDeleteCase,
  onOpenAddNew,
}) => {
  return (
    <section
      aria-label="Saved Invoice Cases in LocalStorage"
      className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
    >
      <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50/50">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Synced Invoice Cases ({invoices.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Persisted in browser localStorage · ML Risk &amp; Real Docs Audit
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAddNew}
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Add Records</span>
        </button>
      </div>

      {invoices.length === 0 ? (
        <div className="p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <FileText className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto">
            <h3 className="text-sm font-bold text-slate-900">
              No Invoice Records Uploaded Yet
            </h3>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Upload your real Tax Invoices, Buyer Purchase Orders (PO), Signed/Unsigned Delivery Receipts (GRN), call recordings, or WhatsApp messages to investigate payment delays.
            </p>
          </div>
          <div className="pt-1">
            <button
              type="button"
              onClick={onOpenAddNew}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors inline-flex items-center gap-2"
            >
              <Upload className="w-4 h-4" />
              <span>Upload New Documents</span>
            </button>
          </div>
        </div>
      ) : (
        <ul className="divide-y divide-slate-200">
          {invoices.map((inv) => {
            const isSelected = inv.id === activeInvoiceId;
            const hasMissingDoc =
              !inv.poOnOrder ||
              inv.poOnOrder === MISSING_DOC_LABEL ||
              inv.grnSigned === null ||
              inv.grnSigned === undefined;

            const riskColor =
              inv.delayRisk === 'High'
                ? 'text-red-700'
                : inv.delayRisk === 'Medium'
                ? 'text-amber-700'
                : 'text-emerald-700';

            return (
              <li
                key={inv.id}
                className={`p-5 transition-colors ${
                  isSelected ? 'bg-emerald-50/40' : 'hover:bg-slate-50/80'
                }`}
              >
                <div className="space-y-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-800">
                        {displayNullableField(inv.invoiceNumber)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                        {inv.status === 'Follow-up Sent' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        ) : inv.status === 'Discrepancy Found' ||
                          inv.status === 'Missing Documents' ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                        ) : (
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                        )}
                        {inv.status}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-mono font-bold ${riskColor}`}>
                        ML Risk: {inv.riskScore}/100 ({inv.delayRisk})
                      </span>
                      {inv.followUpSentAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            Sent{' '}
                            {new Date(inv.followUpSentAt).toLocaleDateString()}
                          </span>
                        </>
                      )}
                    </div>

                    <h3 className="text-base font-bold text-slate-900">
                      {inv.buyerName}
                    </h3>

                    <div className="text-xs text-slate-600 font-mono tabular-nums">
                      <span>Amount: {inv.amountDisplay}</span>
                      <span aria-hidden="true"> · </span>
                      <span>
                        Due: {displayNullableField(inv.dueDate)}
                        {inv.daysOverdue > 0
                          ? ` (${inv.daysOverdue}d overdue)`
                          : ''}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onInvestigateCase(inv)}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>Investigate</span>
                    </button>
                    {hasMissingDoc && (
                      <button
                        type="button"
                        onClick={() => onAttachMissingDoc(inv)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Missing Doc</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteCase(inv.id)}
                      aria-label={`Delete invoice ${inv.invoiceNumber}`}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-200 transition-colors ml-auto"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Extracted Document Fields Summary */}
                <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="text-slate-500">PO on Invoice: </span>
                    <span className="font-mono font-medium text-slate-800">
                      {displayNullableField(inv.poOnInvoice)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">PO on Order: </span>
                    <span className="font-mono font-medium text-slate-800">
                      {displayNullableField(inv.poOnOrder)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Signed GRN: </span>
                    <span className="font-mono font-medium text-slate-800">
                      {displayGrnStatus(inv.grnSigned)}
                    </span>
                  </div>
                </div>

                {inv.buyerExcuse && (
                  <p className="mt-2 text-xs text-slate-600">
                    <strong>Buyer Excuse:</strong> {inv.buyerExcuse}
                    {inv.promisedPaymentDate
                      ? ` · Promised Date: ${inv.promisedPaymentDate}`
                      : ''}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
