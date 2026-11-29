import React, { useState, useRef } from 'react';
import {
  X,
  Upload,
  FileText,
  Trash2,
  AlertCircle,
  Loader2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  DocumentCategory,
  InvoiceCase,
  UploadedDocMeta,
} from '../types/paymentRescue';
import {
  deriveInvoiceCaseStatus,
  MISSING_FIELD_LABEL,
} from '../utils/paymentRescueLogic';

interface PendingUploadFile {
  id: string;
  file: File;
  category: DocumentCategory;
  base64Data: string;
}

interface AddRecordsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveCase: (newOrUpdatedCase: InvoiceCase) => void;
  targetExistingCase?: InvoiceCase | null;
}

const CATEGORY_LABELS: Record<DocumentCategory, string> = {
  invoice: 'Tax Invoice (PDF / Image)',
  purchase_order: 'Buyer Purchase Order (PO)',
  grn: 'Delivery Receipt / GRN (Signed or Unsigned)',
  communication: 'Buyer WhatsApp / Email Screenshot',
};

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIndex = result.indexOf(',');
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Failed to read file ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export const AddRecordsModal: React.FC<AddRecordsModalProps> = ({
  isOpen,
  onClose,
  onSaveCase,
  targetExistingCase = null,
}) => {
  const [selectedCategory, setSelectedCategory] =
    useState<DocumentCategory>('invoice');
  const [pendingFiles, setPendingFiles] = useState<PendingUploadFile[]>([]);
  const [buyerCommunicationText, setBuyerCommunicationText] = useState('');
  const [buyerPhone, setBuyerPhone] = useState(
    targetExistingCase?.buyerPhone || ''
  );
  const [buyerEmail, setBuyerEmail] = useState(
    targetExistingCase?.buyerEmail || ''
  );

  // Optional manual/structured override fields for transparent verification or when uploading without OCR
  const [showStructuredFields, setShowStructuredFields] = useState(false);
  const [manualBuyerName, setManualBuyerName] = useState(
    targetExistingCase?.buyerName || ''
  );
  const [manualInvoiceNumber, setManualInvoiceNumber] = useState(
    targetExistingCase?.invoiceNumber || ''
  );
  const [manualAmount, setManualAmount] = useState(
    targetExistingCase?.amount || ''
  );
  const [manualDueDate, setManualDueDate] = useState(
    targetExistingCase?.dueDate &&
      targetExistingCase.dueDate !== MISSING_FIELD_LABEL
      ? targetExistingCase.dueDate
      : ''
  );
  const [manualPoOnInvoice, setManualPoOnInvoice] = useState(
    targetExistingCase?.poNumberOnInvoice || ''
  );
  const [manualPoOnOrder, setManualPoOnOrder] = useState(
    targetExistingCase?.poNumberOnOrder || ''
  );
  const [manualGrnState, setManualGrnState] = useState<
    'missing' | 'signed' | 'unsigned'
  >(
    targetExistingCase?.grnPresentAndSigned === true
      ? 'signed'
      : targetExistingCase?.grnPresentAndSigned === false
      ? 'unsigned'
      : 'missing'
  );

  const [isExtracting, setIsExtracting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setErrorMsg(null);

    try {
      const additions: PendingUploadFile[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const base64Data = await fileToBase64(f);
        additions.push({
          id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          file: f,
          category: selectedCategory,
          base64Data,
        });
      }
      setPendingFiles((prev) => [...prev, ...additions]);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not read selected file.'
      );
    }
  };

  const handleRemoveFile = (id: string) => {
    setPendingFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const handleExtractAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const hasFiles = pendingFiles.length > 0;
    const hasCommText = buyerCommunicationText.trim().length > 0;
    const hasManualInput =
      manualBuyerName.trim().length > 0 &&
      manualInvoiceNumber.trim().length > 0;

    if (!hasFiles && !hasCommText && !hasManualInput && !targetExistingCase) {
      setErrorMsg(
        'Please upload at least one real document (Invoice, PO, or GRN PDF/image), paste a buyer message, or fill in the structured document details.'
      );
      return;
    }

    setIsExtracting(true);

    try {
      let extractedData: {
        buyerName?: string;
        invoiceNumber?: string;
        amount?: string;
        dueDate?: string;
        poNumberOnInvoice?: string;
        poNumberOnOrder?: string;
        grnStatus?: 'signed' | 'unsigned' | 'missing';
        extractedCommunications?: string[];
        extractedEvidenceNotes?: string;
      } | null = null;

      if (hasFiles || (hasCommText && !hasManualInput)) {
        const response = await fetch('/api/gemini/extract-record', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            files: pendingFiles.map((pf) => ({
              fileName: pf.file.name,
              category: pf.category,
              mimeType: pf.file.type || 'application/pdf',
              base64Data: pf.base64Data,
            })),
            buyerCommunicationText: buyerCommunicationText.trim(),
            existingCase: targetExistingCase,
          }),
        });

        const data = await response.json();
        if (!response.ok) {
          if (hasManualInput) {
            // If user explicitly provided structured fields and API errored, allow saving their explicit fields while surfacing notice
            console.warn('Gemini extraction error, using user-provided fields:', data.error);
          } else {
            throw new Error(
              data.error ||
                'Gemini multimodal extraction failed. Check your API key or inspect the Manual Field Audit section below.'
            );
          }
        } else {
          extractedData = data;
        }
      }

      const normalizeNullable = (
        val: string | undefined | null
      ): string | null => {
        if (!val) return null;
        const t = val.trim();
        if (
          !t ||
          t.toLowerCase() === 'not uploaded / missing' ||
          t.toLowerCase() === 'null' ||
          t.toLowerCase() === 'missing'
        ) {
          return null;
        }
        return t;
      };

      // Strictly preserve unprovided documents as null ("Not Uploaded / Missing")
      const finalBuyerName =
        manualBuyerName.trim() ||
        normalizeNullable(extractedData?.buyerName) ||
        targetExistingCase?.buyerName ||
        MISSING_FIELD_LABEL;

      const finalInvoiceNumber =
        manualInvoiceNumber.trim() ||
        normalizeNullable(extractedData?.invoiceNumber) ||
        targetExistingCase?.invoiceNumber ||
        MISSING_FIELD_LABEL;

      const finalAmount =
        manualAmount.trim() ||
        normalizeNullable(extractedData?.amount) ||
        targetExistingCase?.amount ||
        MISSING_FIELD_LABEL;

      const finalDueDate =
        manualDueDate.trim() ||
        normalizeNullable(extractedData?.dueDate) ||
        targetExistingCase?.dueDate ||
        MISSING_FIELD_LABEL;

      const finalPoOnInvoice =
        manualPoOnInvoice.trim()
          ? manualPoOnInvoice.trim()
          : normalizeNullable(extractedData?.poNumberOnInvoice) ??
            targetExistingCase?.poNumberOnInvoice ??
            null;

      const finalPoOnOrder =
        manualPoOnOrder.trim()
          ? manualPoOnOrder.trim()
          : normalizeNullable(extractedData?.poNumberOnOrder) ??
            targetExistingCase?.poNumberOnOrder ??
            null;

      let finalGrn: boolean | null =
        targetExistingCase?.grnPresentAndSigned ?? null;

      if (showStructuredFields || !extractedData) {
        if (manualGrnState === 'signed') finalGrn = true;
        else if (manualGrnState === 'unsigned') finalGrn = false;
        else if (!targetExistingCase) finalGrn = null;
      }

      if (extractedData?.grnStatus) {
        if (extractedData.grnStatus === 'signed') finalGrn = true;
        else if (extractedData.grnStatus === 'unsigned') finalGrn = false;
        else if (
          extractedData.grnStatus === 'missing' &&
          targetExistingCase?.grnPresentAndSigned === undefined
        ) {
          finalGrn = null;
        }
      }

      const existingComms = targetExistingCase?.buyerCommunications || [];
      const newComms: string[] = [...existingComms];
      if (buyerCommunicationText.trim()) {
        newComms.push(buyerCommunicationText.trim());
      }
      if (
        extractedData?.extractedCommunications &&
        Array.isArray(extractedData.extractedCommunications)
      ) {
        for (const c of extractedData.extractedCommunications) {
          if (c && c.trim() && !newComms.includes(c.trim())) {
            newComms.push(c.trim());
          }
        }
      }

      const nowIso = new Date().toISOString();
      const uploadedDocsMeta: UploadedDocMeta[] = [
        ...(targetExistingCase?.uploadedDocuments || []),
        ...pendingFiles.map((pf) => ({
          id: pf.id,
          fileName: pf.file.name,
          category: pf.category,
          mimeType: pf.file.type || 'application/pdf',
          uploadedAt: nowIso,
        })),
      ];

      const autoNotesParts: string[] = [];
      if (extractedData?.extractedEvidenceNotes) {
        autoNotesParts.push(extractedData.extractedEvidenceNotes);
      } else {
        if (finalPoOnInvoice && finalPoOnOrder) {
          if (finalPoOnInvoice.toLowerCase() !== finalPoOnOrder.toLowerCase()) {
            autoNotesParts.push(
              `PO Mismatch detected: Invoice states ${finalPoOnInvoice} vs Purchase Order ${finalPoOnOrder}.`
            );
          } else {
            autoNotesParts.push(`PO ${finalPoOnInvoice} verified across Invoice and Order.`);
          }
        } else if (!finalPoOnOrder) {
          autoNotesParts.push('Buyer Purchase Order: Not Uploaded / Missing.');
        }

        if (finalGrn === null) {
          autoNotesParts.push('Signed GRN / Delivery Receipt: Not Uploaded / Missing.');
        } else if (finalGrn === false) {
          autoNotesParts.push('GRN uploaded but missing buyer signature (Unsigned).');
        } else {
          autoNotesParts.push('Signed GRN verified.');
        }
      }

      const draftCase: InvoiceCase = {
        id: targetExistingCase?.id || `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        buyerName: finalBuyerName,
        invoiceNumber: finalInvoiceNumber,
        amount: finalAmount,
        dueDate: finalDueDate,
        poNumberOnInvoice: finalPoOnInvoice,
        poNumberOnOrder: finalPoOnOrder,
        grnPresentAndSigned: finalGrn,
        buyerCommunications: newComms,
        buyerPhone: buyerPhone.trim() || targetExistingCase?.buyerPhone || undefined,
        buyerEmail: buyerEmail.trim() || targetExistingCase?.buyerEmail || undefined,
        status: 'Pending Review',
        followUpSentAt: targetExistingCase?.followUpSentAt,
        extractedEvidenceNotes:
          autoNotesParts.join(' ') ||
          targetExistingCase?.extractedEvidenceNotes ||
          'Record ingested into localStorage.',
        uploadedDocuments: uploadedDocsMeta,
        createdAt: targetExistingCase?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      draftCase.status = deriveInvoiceCaseStatus(draftCase);
      onSaveCase(draftCase);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to process documents. You can also expand the Structured Document Fields section below.'
      );
      setShowStructuredFields(true);
    } finally {
      setIsExtracting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-records-modal-title"
    >
      <div className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <h2
              id="add-records-modal-title"
              className="text-lg font-bold text-slate-900"
            >
              {targetExistingCase
                ? `Upload Missing Document — ${targetExistingCase.buyerName} (${targetExistingCase.invoiceNumber})`
                : 'Add Records & Buyer Communications'}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Upload real PDFs/images (Invoices, POs, Signed/Unsigned GRNs) or paste WhatsApp/Email logs. Unprovided fields are strictly marked &ldquo;Not Uploaded / Missing&rdquo;.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Add Records modal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form
          onSubmit={handleExtractAndSave}
          className="overflow-y-auto p-6 space-y-6 flex-1"
        >
          {errorMsg && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-3"
            >
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div className="flex-1">{errorMsg}</div>
            </div>
          )}

          {/* Document Category & File Upload Zone */}
          <div className="space-y-3">
            <label
              htmlFor="doc-category-select"
              className="block text-sm font-semibold text-slate-900"
            >
              1. Select Document Type & Upload Real Files (PDF, PNG, JPG)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(Object.keys(CATEGORY_LABELS) as DocumentCategory[]).map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`min-h-[44px] px-3.5 py-2.5 rounded-xl text-left text-xs font-medium border transition-colors flex items-center justify-between ${
                      selectedCategory === cat
                        ? 'bg-emerald-50 border-emerald-600 text-emerald-950 font-semibold'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{CATEGORY_LABELS[cat]}</span>
                    {selectedCategory === cat && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                  </button>
                )
              )}
            </div>

            <div className="mt-2">
              <label
                htmlFor="real-file-upload"
                className="flex flex-col items-center justify-center w-full p-5 border-2 border-dashed border-slate-300 rounded-2xl bg-slate-50 hover:bg-emerald-50/40 hover:border-emerald-500 transition-colors cursor-pointer"
              >
                <Upload className="w-6 h-6 text-emerald-600 mb-2" />
                <span className="text-sm font-semibold text-slate-900">
                  Tap to Choose {CATEGORY_LABELS[selectedCategory]}
                </span>
                <span className="text-xs text-slate-500 mt-1">
                  Supports real PDFs, photos, and scanned receipts — Gemini Multimodal Extraction
                </span>
                <input
                  ref={fileInputRef}
                  id="real-file-upload"
                  type="file"
                  accept=".pdf,image/png,image/jpeg,image/jpg,image/webp"
                  multiple
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>
            </div>

            {/* Queued Files List */}
            {pendingFiles.length > 0 && (
              <div className="space-y-2 pt-2">
                <p className="text-xs font-semibold text-slate-700">
                  Files Staged for Gemini Extraction ({pendingFiles.length}):
                </p>
                <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                  {pendingFiles.map((pf) => (
                    <li
                      key={pf.id}
                      className="flex items-center justify-between px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="w-4 h-4 text-emerald-600 shrink-0" />
                        <div className="truncate">
                          <span className="font-semibold text-slate-900">
                            {pf.file.name}
                          </span>
                          <span className="text-slate-500 ml-2">
                            · {CATEGORY_LABELS[pf.category]}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveFile(pf.id)}
                        aria-label={`Remove ${pf.file.name}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-red-600 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Buyer WhatsApp / Email Communication Paste Area */}
          <div className="space-y-2">
            <label
              htmlFor="buyer-comm-textarea"
              className="block text-sm font-semibold text-slate-900"
            >
              2. Paste Buyer WhatsApp / Email Messages (Optional)
            </label>
            <textarea
              id="buyer-comm-textarea"
              rows={3}
              value={buyerCommunicationText}
              onChange={(e) => setBuyerCommunicationText(e.target.value)}
              placeholder="Paste actual buyer WhatsApp message or accounts payable email explaining why payment is held..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {/* Buyer Phone & Email Contacts for Real Dispatch */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="buyer-phone-input"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Buyer WhatsApp Phone (Optional)
              </label>
              <input
                id="buyer-phone-input"
                type="tel"
                value={buyerPhone}
                onChange={(e) => setBuyerPhone(e.target.value)}
                placeholder="e.g. +91 9876543210"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label
                htmlFor="buyer-email-input"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Buyer Accounts Email (Optional)
              </label>
              <input
                id="buyer-email-input"
                type="email"
                value={buyerEmail}
                onChange={(e) => setBuyerEmail(e.target.value)}
                placeholder="e.g. accounts@buyercompany.in"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          {/* Expandable Direct / Structured Case Details (for transparent entry or editing) */}
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/70">
            <button
              type="button"
              onClick={() => setShowStructuredFields((prev) => !prev)}
              className="w-full min-h-[44px] px-4 py-3 flex items-center justify-between text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors"
            >
              <span>
                Structured Document Fields (Optional Direct Entry / Verification Override)
              </span>
              {showStructuredFields ? (
                <ChevronUp className="w-4 h-4 text-slate-600" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-600" />
              )}
            </button>

            {showStructuredFields && (
              <div className="p-4 border-t border-slate-200 bg-white space-y-4">
                <p className="text-xs text-slate-600">
                  Leave any unprovided document fields blank — they will be strictly stored as{' '}
                  <span className="font-mono font-semibold text-slate-800">
                    Not Uploaded / Missing
                  </span>
                  .
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="manual-buyer-name"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Buyer Company Name
                    </label>
                    <input
                      id="manual-buyer-name"
                      type="text"
                      value={manualBuyerName}
                      onChange={(e) => setManualBuyerName(e.target.value)}
                      placeholder="e.g. Kalinga Steel & Engineering Ltd"
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="manual-invoice-number"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Invoice Number
                    </label>
                    <input
                      id="manual-invoice-number"
                      type="text"
                      value={manualInvoiceNumber}
                      onChange={(e) => setManualInvoiceNumber(e.target.value)}
                      placeholder="e.g. INV-2026-409"
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="manual-amount"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Invoice Amount
                    </label>
                    <input
                      id="manual-amount"
                      type="text"
                      value={manualAmount}
                      onChange={(e) => setManualAmount(e.target.value)}
                      placeholder="e.g. ₹4,75,000"
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="manual-due-date"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Invoice Due Date
                    </label>
                    <input
                      id="manual-due-date"
                      type="date"
                      value={manualDueDate}
                      onChange={(e) => setManualDueDate(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="manual-po-invoice"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      PO Number Printed on Invoice
                    </label>
                    <input
                      id="manual-po-invoice"
                      type="text"
                      value={manualPoOnInvoice}
                      onChange={(e) => setManualPoOnInvoice(e.target.value)}
                      placeholder="Leave blank if missing"
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="manual-po-order"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      PO Number on Buyer Purchase Order
                    </label>
                    <input
                      id="manual-po-order"
                      type="text"
                      value={manualPoOnOrder}
                      onChange={(e) => setManualPoOnOrder(e.target.value)}
                      placeholder="Leave blank if PO not uploaded"
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="manual-grn-state"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Signed Delivery Receipt / GRN Status
                  </label>
                  <select
                    id="manual-grn-state"
                    value={manualGrnState}
                    onChange={(e) =>
                      setManualGrnState(
                        e.target.value as 'missing' | 'signed' | 'unsigned'
                      )
                    }
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
                  >
                    <option value="missing">
                      Not Uploaded / Missing (signedGRN: null)
                    </option>
                    <option value="signed">
                      Signed GRN Uploaded & Verified (true)
                    </option>
                    <option value="unsigned">
                      GRN Uploaded — Buyer Signature Missing (false)
                    </option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isExtracting}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white text-sm font-semibold transition-colors flex items-center gap-2 shadow-sm"
            >
              {isExtracting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Extracting with Gemini...</span>
                </>
              ) : (
                <span>Extract & Save to LocalStorage</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
