import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Send,
  Mail,
  Copy,
  Check,
  Mic,
  Upload,
  Volume2,
  RotateCcw,
} from 'lucide-react';
import {
  InvoiceCase,
  InvestigationResult,
  InvestigationStage,
} from '../types/paymentRescue';
import {
  formatExtractedField,
  formatGrnStatus,
  MISSING_FIELD_LABEL,
} from '../utils/paymentRescueLogic';

interface InvestigationSummaryCardProps {
  result: InvestigationResult;
  matchedCase: InvoiceCase | null;
  ambiguousCandidates: InvoiceCase[];
  stage: InvestigationStage;
  isListeningConfirmation: boolean;
  onStartVoiceConfirmation: () => void;
  onDispatchWhatsApp: (editedDraft: string) => void;
  onDispatchEmail: (editedDraft: string) => void;
  onCancelInvestigation: () => void;
  onUploadMissingDocument: (targetCase: InvoiceCase | null) => void;
  onSelectAmbiguousCandidate: (candidate: InvoiceCase) => void;
  onReplaySpeech: (text: string) => void;
}

export const InvestigationSummaryCard: React.FC<
  InvestigationSummaryCardProps
> = ({
  result,
  matchedCase,
  ambiguousCandidates,
  stage,
  isListeningConfirmation,
  onStartVoiceConfirmation,
  onDispatchWhatsApp,
  onDispatchEmail,
  onCancelInvestigation,
  onUploadMissingDocument,
  onSelectAmbiguousCandidate,
  onReplaySpeech,
}) => {
  const [editedDraft, setEditedDraft] = useState(result.followUpDraft || '');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setEditedDraft(result.followUpDraft || '');
  }, [result.followUpDraft]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(editedDraft);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback copy
    }
  };

  // Check if any required document (Invoice, PO, or Signed GRN) is missing
  const missingEvidenceItems = result.evidenceChecklist.filter(
    (item) => item.status === 'missing'
  );
  const hasMissingCoreDoc =
    missingEvidenceItems.length > 0 ||
    (matchedCase &&
      (!matchedCase.poNumberOnOrder ||
        matchedCase.poNumberOnOrder === MISSING_FIELD_LABEL ||
        matchedCase.grnPresentAndSigned === null ||
        matchedCase.grnPresentAndSigned === undefined));

  // Step 6A: Ambiguous Multiple Matches
  if (result.matchStatus === 'ambiguous') {
    return (
      <section
        aria-label="Multiple Matching Invoices Found"
        className="bg-white rounded-2xl border border-amber-300 shadow-sm p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-amber-800">
              Ambiguous Match · Multiple Uploaded Invoices Found
            </p>
            <h3 className="text-lg font-bold text-slate-900 mt-1">
              Select or Speak the Specific Invoice Number
            </h3>
            <p className="text-sm text-slate-700 mt-1">{result.spokenReply}</p>
          </div>
          <button
            type="button"
            onClick={() => onReplaySpeech(result.spokenReply)}
            aria-label="Replay spoken explanation"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
          >
            <Volume2 className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2.5 pt-2">
          {ambiguousCandidates.map((cand) => (
            <div
              key={cand.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 bg-slate-50"
            >
              <div>
                <div className="font-semibold text-slate-900">
                  {cand.buyerName}
                </div>
                <div className="text-xs text-slate-600 font-mono tabular-nums mt-0.5">
                  Invoice: {cand.invoiceNumber} · Amount: {cand.amount} · Due:{' '}
                  {cand.dueDate}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onSelectAmbiguousCandidate(cand)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Inspect {cand.invoiceNumber}
              </button>
            </div>
          ))}
        </div>
      </section>
    );
  }

  // Not found or No records
  if (
    result.matchStatus === 'not_found' ||
    result.matchStatus === 'no_records' ||
    !matchedCase
  ) {
    return (
      <section
        aria-label="No Matching Record Found"
        className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-amber-700">
              {result.matchStatus === 'no_records'
                ? 'No Saved Invoice Records in LocalStorage'
                : 'No Matching Buyer or Invoice Found'}
            </p>
            <h3 className="text-lg font-bold text-slate-900 mt-1">
              Upload Buyer Documents to Run Investigation
            </h3>
            <p className="text-sm text-slate-700 mt-1">{result.spokenReply}</p>
          </div>
          <button
            type="button"
            onClick={() => onReplaySpeech(result.spokenReply)}
            aria-label="Replay spoken reply"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
          >
            <Volume2 className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onUploadMissingDocument(null)}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors flex items-center gap-2"
          >
            <Upload className="w-4 h-4" />
            <span>Upload Missing Document</span>
          </button>
          <button
            type="button"
            onClick={onCancelInvestigation}
            className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-sm font-medium transition-colors"
          >
            Return to Idle
          </button>
        </div>
      </section>
    );
  }

  // Risk badge colors (paired with clear text and icon)
  const riskStyles =
    result.delayRisk === 'High'
      ? 'bg-red-50 text-red-800 border-red-200'
      : result.delayRisk === 'Medium'
      ? 'bg-amber-50 text-amber-800 border-amber-200'
      : 'bg-emerald-50 text-emerald-800 border-emerald-200';

  return (
    <section
      aria-label="Investigation Summary Card"
      className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
    >
      {/* Top Header: Buyer Name, Invoice Number, Amount, and Delay Risk Badge */}
      <div className="p-6 border-b border-slate-200 bg-slate-50/60">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500">
              <span>Verified Case Summary</span>
              <span aria-hidden="true"> · </span>
              <span>Status: {matchedCase.status}</span>
              {matchedCase.followUpSentAt && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>
                    Sent:{' '}
                    {new Date(matchedCase.followUpSentAt).toLocaleTimeString(
                      [],
                      { hour: '2-digit', minute: '2-digit' }
                    )}
                  </span>
                </>
              )}
            </div>
            <h3 className="text-xl font-bold text-slate-900 mt-1">
              {matchedCase.buyerName}
            </h3>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-700 mt-1 font-mono tabular-nums">
              <span>
                Invoice:{' '}
                <strong className="text-slate-900">
                  {formatExtractedField(matchedCase.invoiceNumber)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Amount:{' '}
                <strong className="text-slate-900">
                  {formatExtractedField(matchedCase.amount)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Due: {formatExtractedField(matchedCase.dueDate)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${riskStyles}`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Delay Risk: {result.delayRisk}</span>
            </div>
            <button
              type="button"
              onClick={() => onReplaySpeech(result.spokenReply)}
              aria-label="Replay spoken summary"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <Volume2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-600 mt-3">{result.delayRiskReason}</p>
      </div>

      {/* Body Content */}
      <div className="p-6 space-y-6">
        {/* Document Cross-Comparison Matrix */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs">
          <div>
            <span className="text-slate-500 block">PO on Tax Invoice</span>
            <span className="font-mono font-semibold text-slate-900 mt-0.5 block">
              {formatExtractedField(matchedCase.poNumberOnInvoice)}
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">PO on Purchase Order</span>
            <span className="font-mono font-semibold text-slate-900 mt-0.5 block">
              {formatExtractedField(matchedCase.poNumberOnOrder)}
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">Signed GRN / Delivery</span>
            <span className="font-mono font-semibold text-slate-900 mt-0.5 block">
              {formatGrnStatus(matchedCase.grnPresentAndSigned)}
            </span>
          </div>
        </div>

        {/* Real Evidence Checklist */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-slate-900">
              Real Evidence Checklist (Strictly from Uploaded Files)
            </h4>
            {hasMissingCoreDoc && (
              <button
                type="button"
                onClick={() => onUploadMissingDocument(matchedCase)}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Missing Document</span>
              </button>
            )}
          </div>

          <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {result.evidenceChecklist.map((ev, idx) => {
              const isVerified = ev.status === 'verified';
              const isMismatch = ev.status === 'mismatch';
              return (
                <li
                  key={`${ev.item}-${idx}`}
                  className="p-3.5 bg-white flex items-start gap-3 text-sm"
                >
                  {isVerified ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  ) : isMismatch ? (
                    <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {ev.item}
                      </span>
                      <span
                        className={`text-xs font-mono font-semibold ${
                          isVerified
                            ? 'text-emerald-700'
                            : isMismatch
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {ev.status.toUpperCase()}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{ev.detail}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Editable Follow-Up Message Preview */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="followup-draft-editor"
              className="text-sm font-bold text-slate-900"
            >
              Editable Evidence-Backed Follow-Up Message
            </label>
            <span className="text-xs text-slate-500">
              Cites only verified invoice & PO numbers
            </span>
          </div>
          <textarea
            id="followup-draft-editor"
            rows={7}
            value={editedDraft}
            onChange={(e) => setEditedDraft(e.target.value)}
            className="w-full rounded-xl border border-slate-300 p-3.5 text-sm text-slate-900 font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        {/* Confirmation Bar (Voice + Tap Dispatch Buttons) */}
        <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onStartVoiceConfirmation}
                aria-label="Listen for voice confirmation Haan bhej do or Cancel"
                className={`min-h-[44px] min-w-[44px] px-3.5 rounded-xl font-semibold text-xs flex items-center gap-2 transition-colors ${
                  isListeningConfirmation
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                <Mic className="w-4 h-4" />
                <span>
                  {isListeningConfirmation
                    ? 'Listening Now...'
                    : 'Voice Confirm'}
                </span>
              </button>
              <div className="text-xs">
                <p className="font-semibold text-emerald-400">
                  {stage === 'Follow-up Ready / Sent'
                    ? 'Follow-up Ready / Sent — Status Updated in LocalStorage'
                    : 'Listening: say "Haan, bhej do" or "Cancel"'}
                </p>
                <p className="text-slate-400 mt-0.5">
                  Or tap a dispatch action below to send immediately
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => onDispatchWhatsApp(editedDraft)}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors flex items-center justify-center gap-2"
            >
              <Send className="w-4 h-4" />
              <span>Send via WhatsApp</span>
            </button>

            <button
              type="button"
              onClick={() => onDispatchEmail(editedDraft)}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold transition-colors flex items-center justify-center gap-2"
            >
              <Mail className="w-4 h-4" />
              <span>Send via Email</span>
            </button>

            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors flex items-center justify-center gap-2"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>Copy</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onCancelInvestigation}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-red-900/60 text-slate-300 hover:text-white text-xs font-medium transition-colors flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Cancel</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
