import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  InvestigationResponse,
  InvoiceRecord,
  VoiceRescueState,
} from '../types/invoice';
import {
  displayGrnStatus,
  displayNullableField,
  MISSING_DOC_LABEL,
} from '../ml/docMatcher';
import { computeWeightedPaymentRisk } from '../ml/riskScoring';
import { FollowUpActions } from './FollowUpActions';

interface RescueSummaryCardProps {
  result: InvestigationResponse;
  matchedRecord: InvoiceRecord | null;
  ambiguousCandidates: InvoiceRecord[];
  voiceState: VoiceRescueState;
  isListeningConfirmation: boolean;
  onStartVoiceConfirmation: () => void;
  onDispatchWhatsApp: (editedDraft: string) => void;
  onDispatchEmail: (editedDraft: string) => void;
  onCancelInvestigation: () => void;
  onUploadMissingDocument: (targetRecord: InvoiceRecord | null) => void;
  onSelectAmbiguousCandidate: (candidate: InvoiceRecord) => void;
  onReplaySpeech: (text: string) => void;
}

export const RescueSummaryCard: React.FC<RescueSummaryCardProps> = ({
  result,
  matchedRecord,
  ambiguousCandidates,
  voiceState,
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

  useEffect(() => {
    setEditedDraft(result.followUpDraft || '');
  }, [result.followUpDraft]);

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
                  Invoice: {cand.invoiceNumber} · Amount: {cand.amountDisplay} ·
                  Due: {displayNullableField(cand.dueDate)}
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
    !matchedRecord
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

  const mlRisk = computeWeightedPaymentRisk(matchedRecord);
  const displayRiskScore =
    typeof result.riskScore === 'number' && result.riskScore > 0
      ? result.riskScore
      : mlRisk.riskScore;
  const displayRiskLevel = result.delayRisk || mlRisk.delayRisk;

  const missingEvidenceItems = result.evidenceChecklist.filter(
    (item) => item.status === 'missing'
  );
  const hasMissingCoreDoc =
    missingEvidenceItems.length > 0 ||
    !matchedRecord.poOnOrder ||
    matchedRecord.poOnOrder === MISSING_DOC_LABEL ||
    matchedRecord.grnSigned === null ||
    matchedRecord.grnSigned === undefined;

  const riskBadgeStyles =
    displayRiskLevel === 'High'
      ? 'bg-red-50 text-red-800 border-red-200'
      : displayRiskLevel === 'Medium'
      ? 'bg-amber-50 text-amber-800 border-amber-200'
      : 'bg-emerald-50 text-emerald-800 border-emerald-200';

  return (
    <section
      aria-label="Investigation Summary Card"
      className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
    >
      {/* Item 1: Buyer Details & ML Risk Score Badge (0-100) */}
      <div className="p-6 border-b border-slate-200 bg-slate-50/60 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500">
              <span>Verified Rescue Summary</span>
              <span aria-hidden="true"> · </span>
              <span>Status: {matchedRecord.status}</span>
              {matchedRecord.followUpSentAt && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>
                    Sent:{' '}
                    {new Date(matchedRecord.followUpSentAt).toLocaleTimeString(
                      [],
                      { hour: '2-digit', minute: '2-digit' }
                    )}
                  </span>
                </>
              )}
            </div>
            <h3 className="text-xl font-bold text-slate-900 mt-1">
              {matchedRecord.buyerName}
            </h3>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-700 mt-1 font-mono tabular-nums">
              <span>
                Invoice:{' '}
                <strong className="text-slate-900">
                  {displayNullableField(matchedRecord.invoiceNumber)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Amount:{' '}
                <strong className="text-slate-900">
                  {matchedRecord.amountDisplay}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Due: {displayNullableField(matchedRecord.dueDate)}
                {matchedRecord.daysOverdue > 0
                  ? ` (${matchedRecord.daysOverdue}d overdue)`
                  : ''}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 font-mono tabular-nums ${riskBadgeStyles}`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                Delay Risk: {displayRiskLevel} ({displayRiskScore}/100)
              </span>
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

        <p className="text-xs text-slate-600">{result.delayRiskReason}</p>

        {/* Weighted ML Feature Breakdown Strip */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-slate-500 pt-1">
          <span>
            Overdue: +{mlRisk.featureBreakdown.overdueDaysPoints}pt
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Exposure: +{mlRisk.featureBreakdown.amountExposurePoints}pt
          </span>
          <span aria-hidden="true">·</span>
          <span>
            PO Gap: +{mlRisk.featureBreakdown.poMismatchPoints}pt
          </span>
          <span aria-hidden="true">·</span>
          <span>
            GRN Gap: +{mlRisk.featureBreakdown.grnMissingPoints}pt
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Excuse Friction: +{mlRisk.featureBreakdown.excuseSentimentPoints}pt
          </span>
        </div>
      </div>

      {/* Body Content */}
      <div className="p-6 space-y-6">
        {/* Document Cross-Comparison Matrix */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs">
          <div>
            <span className="text-slate-500 block">PO on Tax Invoice</span>
            <span className="font-mono font-semibold text-slate-900 mt-0.5 block">
              {displayNullableField(matchedRecord.poOnInvoice)}
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">PO on Purchase Order</span>
            <span className="font-mono font-semibold text-slate-900 mt-0.5 block">
              {displayNullableField(matchedRecord.poOnOrder)}
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">Signed GRN / Delivery</span>
            <span className="font-mono font-semibold text-slate-900 mt-0.5 block">
              {displayGrnStatus(matchedRecord.grnSigned)}
            </span>
          </div>
        </div>

        {/* Item 2: Real Evidence Checklist + Immediate Upload Missing Document Button */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-slate-900">
              Real Evidence Checklist (Strictly from Uploaded Files)
            </h4>
            {hasMissingCoreDoc && (
              <button
                type="button"
                onClick={() => onUploadMissingDocument(matchedRecord)}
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

        {/* Item 3: Editable Follow-Up Message Preview */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="followup-draft-editor"
              className="text-sm font-bold text-slate-900"
            >
              Editable Evidence-Backed Follow-Up Message
            </label>
            <span className="text-xs text-slate-500">
              Cites only verified invoice &amp; PO facts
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

        {/* Item 4: Voice Confirmation Bar & Real Dispatch Actions */}
        <FollowUpActions
          voiceState={voiceState}
          isListeningConfirmation={isListeningConfirmation}
          editedDraft={editedDraft}
          onStartVoiceConfirmation={onStartVoiceConfirmation}
          onDispatchWhatsApp={onDispatchWhatsApp}
          onDispatchEmail={onDispatchEmail}
          onCancel={onCancelInvestigation}
        />
      </div>
    </section>
  );
};
