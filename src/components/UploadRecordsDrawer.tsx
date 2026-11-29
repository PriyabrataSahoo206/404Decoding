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
  PhoneCall,
  Mic,
  MicOff,
} from 'lucide-react';
import {
  DocumentCategory,
  InvoiceRecord,
  LanguagePreset,
  UploadedFileMeta,
} from '../types/invoice';
import { MISSING_DOC_LABEL } from '../ml/docMatcher';
import { normalizeInvoiceRecord } from '../services/storageService';
import { extractDocumentViaGemini } from '../services/geminiService';
import { analyzeBuyerCallWithConsent } from '../voice/callAnalyzer';

interface PendingUploadFile {
  id: string;
  file: File;
  category: DocumentCategory;
  base64Data: string;
}

interface UploadRecordsDrawerProps {
  isOpen: boolean;
  selectedLanguage: LanguagePreset;
  onClose: () => void;
  onSaveRecord: (record: InvoiceRecord) => void;
  targetExistingRecord?: InvoiceRecord | null;
}

const CATEGORY_LABELS: Record<DocumentCategory, string> = {
  invoice: 'Tax Invoice (PDF / Image)',
  purchase_order: 'Buyer Purchase Order (PO)',
  grn: 'Delivery Receipt / GRN (Signed or Unsigned)',
  communication: 'Buyer WhatsApp / Email Screenshot',
  call_audio: 'Buyer Follow-up Call Audio / Voice Note',
};

function readFileAsBase64(file: File): Promise<string> {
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

export const UploadRecordsDrawer: React.FC<UploadRecordsDrawerProps> = ({
  isOpen,
  selectedLanguage,
  onClose,
  onSaveRecord,
  targetExistingRecord = null,
}) => {
  const [selectedCategory, setSelectedCategory] =
    useState<DocumentCategory>('invoice');
  const [pendingFiles, setPendingFiles] = useState<PendingUploadFile[]>([]);
  const [buyerCommunicationText, setBuyerCommunicationText] = useState('');
  const [buyerPhone, setBuyerPhone] = useState(
    targetExistingRecord?.buyerPhone || ''
  );
  const [buyerEmail, setBuyerEmail] = useState(
    targetExistingRecord?.buyerEmail || ''
  );

  // Consent-based Call-Recording / Voice-Note Analyzer state
  const [callConsentGiven, setCallConsentGiven] = useState(false);
  const [callAudioBase64, setCallAudioBase64] = useState<string | null>(null);
  const [callAudioMimeType, setCallAudioMimeType] = useState('audio/webm');
  const [callAudioFileName, setCallAudioFileName] = useState<string | null>(
    null
  );
  const [callNotesInput, setCallNotesInput] = useState('');
  const [isRecordingCall, setIsRecordingCall] = useState(false);
  const [isAnalyzingCall, setIsAnalyzingCall] = useState(false);
  const [extractedCallExcuse, setExtractedCallExcuse] = useState<string | null>(
    targetExistingRecord?.buyerExcuse || null
  );
  const [extractedPromisedDate, setExtractedPromisedDate] = useState<
    string | null
  >(targetExistingRecord?.promisedPaymentDate || null);

  // Structured Document Fields (Optional Direct Entry / Verification Override)
  const [showStructuredFields, setShowStructuredFields] = useState(false);
  const [manualBuyerName, setManualBuyerName] = useState(
    targetExistingRecord?.buyerName &&
      targetExistingRecord.buyerName !== MISSING_DOC_LABEL
      ? targetExistingRecord.buyerName
      : ''
  );
  const [manualInvoiceNumber, setManualInvoiceNumber] = useState(
    targetExistingRecord?.invoiceNumber &&
      targetExistingRecord.invoiceNumber !== MISSING_DOC_LABEL
      ? targetExistingRecord.invoiceNumber
      : ''
  );
  const [manualAmount, setManualAmount] = useState(
    targetExistingRecord?.amountDisplay &&
      targetExistingRecord.amountDisplay !== MISSING_DOC_LABEL
      ? targetExistingRecord.amountDisplay
      : ''
  );
  const [manualDueDate, setManualDueDate] = useState(
    targetExistingRecord?.dueDate || ''
  );
  const [manualPoOnInvoice, setManualPoOnInvoice] = useState(
    targetExistingRecord?.poOnInvoice || ''
  );
  const [manualPoOnOrder, setManualPoOnOrder] = useState(
    targetExistingRecord?.poOnOrder || ''
  );
  const [manualGrnState, setManualGrnState] = useState<
    'missing' | 'signed' | 'unsigned'
  >(
    targetExistingRecord?.grnSigned === true
      ? 'signed'
      : targetExistingRecord?.grnSigned === false
      ? 'unsigned'
      : 'missing'
  );

  const [isExtracting, setIsExtracting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const callAudioInputRef = useRef<HTMLInputElement | null>(null);
  const callRecorderRef = useRef<MediaRecorder | null>(null);
  const callChunksRef = useRef<Blob[]>([]);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setErrorMsg(null);

    try {
      const additions: PendingUploadFile[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const base64Data = await readFileAsBase64(f);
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

  const handleCallAudioFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const b64 = await readFileAsBase64(file);
      setCallAudioBase64(b64);
      setCallAudioMimeType(file.type || 'audio/mp3');
      setCallAudioFileName(file.name);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not read audio file.'
      );
    }
  };

  const handleToggleCallRecording = async () => {
    setErrorMsg(null);
    if (!callConsentGiven) {
      setErrorMsg(
        'Please check the Buyer Call Recording Consent checkbox before recording or analyzing a follow-up call.'
      );
      return;
    }

    if (isRecordingCall) {
      setIsRecordingCall(false);
      if (
        callRecorderRef.current &&
        callRecorderRef.current.state !== 'inactive'
      ) {
        callRecorderRef.current.stop();
      }
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setErrorMsg(
        'Microphone recording is unavailable in this environment. You can upload a call audio file or enter call transcript notes below.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      callChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) callChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(callChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        const reader = new FileReader();
        reader.onloadend = () => {
          const str = String(reader.result || '');
          const b64 = str.includes(',') ? str.split(',')[1] : str;
          setCallAudioBase64(b64);
          setCallAudioMimeType(blob.type || 'audio/webm');
          setCallAudioFileName(`buyer-call-${Date.now()}.webm`);
        };
        reader.readAsDataURL(blob);
      };
      callRecorderRef.current = recorder;
      setIsRecordingCall(true);
      recorder.start();
    } catch {
      setIsRecordingCall(false);
      setErrorMsg(
        'Microphone permission denied. Upload an existing call audio file or paste call notes below.'
      );
    }
  };

  const handleRunCallAnalysis = async () => {
    setErrorMsg(null);
    setIsAnalyzingCall(true);
    try {
      const res = await analyzeBuyerCallWithConsent({
        consentConfirmed: callConsentGiven,
        audioBase64: callAudioBase64 || undefined,
        mimeType: callAudioMimeType,
        callNotesText: callNotesInput,
        buyerName:
          manualBuyerName || targetExistingRecord?.buyerName || undefined,
        language: selectedLanguage,
      });

      if (res.buyerExcuse) {
        setExtractedCallExcuse(res.buyerExcuse);
      }
      if (res.promisedPaymentDate) {
        setExtractedPromisedDate(res.promisedPaymentDate);
      }
      if (res.summaryNotes) {
        setBuyerCommunicationText((prev) =>
          prev
            ? `${prev}\n[Call Analysis]: ${res.summaryNotes}`
            : `[Call Analysis]: ${res.summaryNotes}`
        );
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Call audio analysis failed.'
      );
    } finally {
      setIsAnalyzingCall(false);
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
    const hasCallExcuse = Boolean(extractedCallExcuse || callNotesInput.trim());
    const hasManualInput =
      manualBuyerName.trim().length > 0 &&
      manualInvoiceNumber.trim().length > 0;

    if (
      !hasFiles &&
      !hasCommText &&
      !hasCallExcuse &&
      !hasManualInput &&
      !targetExistingRecord
    ) {
      setErrorMsg(
        'Please upload at least one real document (Invoice, PO, or GRN PDF/image), analyze a buyer call recording, paste a buyer message, or fill in the structured document fields.'
      );
      return;
    }

    setIsExtracting(true);

    try {
      let extractedData: Awaited<
        ReturnType<typeof extractDocumentViaGemini>
      > | null = null;

      if (hasFiles || (hasCommText && !hasManualInput)) {
        try {
          extractedData = await extractDocumentViaGemini({
            files: pendingFiles.map((pf) => ({
              fileName: pf.file.name,
              category: pf.category,
              mimeType: pf.file.type || 'application/pdf',
              base64Data: pf.base64Data,
            })),
            buyerCommunicationText: buyerCommunicationText.trim(),
            existingCase: targetExistingRecord,
          });
        } catch (apiErr: unknown) {
          if (!hasManualInput) {
            throw apiErr;
          }
          console.warn(
            'Gemini extraction failed, falling back to user-provided structured fields:',
            apiErr
          );
        }
      }

      const cleanNull = (v: string | null | undefined): string | null => {
        if (!v) return null;
        const t = v.trim();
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

      const finalBuyerName =
        manualBuyerName.trim() ||
        cleanNull(extractedData?.buyerName) ||
        targetExistingRecord?.buyerName ||
        MISSING_DOC_LABEL;

      const finalInvoiceNumber =
        manualInvoiceNumber.trim() ||
        cleanNull(extractedData?.invoiceNumber) ||
        targetExistingRecord?.invoiceNumber ||
        MISSING_DOC_LABEL;

      const finalAmountDisplay =
        manualAmount.trim() ||
        cleanNull(extractedData?.amount) ||
        targetExistingRecord?.amountDisplay ||
        MISSING_DOC_LABEL;

      const finalDueDate =
        manualDueDate.trim() ||
        cleanNull(extractedData?.dueDate) ||
        targetExistingRecord?.dueDate ||
        null;

      const finalPoOnInvoice = manualPoOnInvoice.trim()
        ? manualPoOnInvoice.trim()
        : cleanNull(extractedData?.poNumberOnInvoice) ??
          targetExistingRecord?.poOnInvoice ??
          null;

      const finalPoOnOrder = manualPoOnOrder.trim()
        ? manualPoOnOrder.trim()
        : cleanNull(extractedData?.poNumberOnOrder) ??
          targetExistingRecord?.poOnOrder ??
          null;

      let finalGrnSigned: boolean | null =
        targetExistingRecord?.grnSigned ?? null;

      if (showStructuredFields || !extractedData) {
        if (manualGrnState === 'signed') finalGrnSigned = true;
        else if (manualGrnState === 'unsigned') finalGrnSigned = false;
        else if (!targetExistingRecord) finalGrnSigned = null;
      }

      if (extractedData?.grnStatus) {
        if (extractedData.grnStatus === 'signed') finalGrnSigned = true;
        else if (extractedData.grnStatus === 'unsigned') finalGrnSigned = false;
        else if (
          extractedData.grnStatus === 'missing' &&
          targetExistingRecord?.grnSigned === undefined
        ) {
          finalGrnSigned = null;
        }
      }

      const comms: string[] = [
        ...(targetExistingRecord?.buyerCommunications || []),
      ];
      if (buyerCommunicationText.trim()) {
        comms.push(buyerCommunicationText.trim());
      }
      if (callNotesInput.trim() && callConsentGiven) {
        comms.push(`[Call Note]: ${callNotesInput.trim()}`);
      }
      if (extractedData?.extractedCommunications) {
        for (const c of extractedData.extractedCommunications) {
          if (c && c.trim() && !comms.includes(c.trim())) {
            comms.push(c.trim());
          }
        }
      }

      const finalExcuse =
        extractedCallExcuse ||
        cleanNull(extractedData?.buyerExcuse) ||
        (callConsentGiven && callNotesInput.trim()
          ? callNotesInput.trim()
          : null) ||
        targetExistingRecord?.buyerExcuse ||
        (comms.length > 0 ? comms[0] : null);

      const finalPromisedDate =
        extractedPromisedDate ||
        cleanNull(extractedData?.promisedPaymentDate) ||
        targetExistingRecord?.promisedPaymentDate ||
        null;

      const nowIso = new Date().toISOString();
      const uploadedFilesMeta: UploadedFileMeta[] = [
        ...(targetExistingRecord?.uploadedFiles || []),
        ...pendingFiles.map((pf) => ({
          id: pf.id,
          fileName: pf.file.name,
          category: pf.category,
          mimeType: pf.file.type || 'application/pdf',
          uploadedAt: nowIso,
        })),
      ];

      if (callAudioFileName && callConsentGiven) {
        uploadedFilesMeta.push({
          id: `call-${Date.now()}`,
          fileName: callAudioFileName,
          category: 'call_audio',
          mimeType: callAudioMimeType,
          uploadedAt: nowIso,
        });
      }

      const normalizedRecord = normalizeInvoiceRecord({
        id:
          targetExistingRecord?.id ||
          `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        buyerName: finalBuyerName,
        invoiceNumber: finalInvoiceNumber,
        amountDisplay: finalAmountDisplay,
        dueDate: finalDueDate,
        poOnInvoice: finalPoOnInvoice,
        poOnOrder: finalPoOnOrder,
        grnSigned: finalGrnSigned,
        buyerExcuse: finalExcuse,
        promisedPaymentDate: finalPromisedDate,
        buyerCommunications: comms,
        buyerPhone:
          buyerPhone.trim() || targetExistingRecord?.buyerPhone || undefined,
        buyerEmail:
          buyerEmail.trim() || targetExistingRecord?.buyerEmail || undefined,
        status: targetExistingRecord?.status || 'Pending Review',
        followUpSentAt: targetExistingRecord?.followUpSentAt,
        extractedEvidenceNotes:
          extractedData?.extractedEvidenceNotes ||
          targetExistingRecord?.extractedEvidenceNotes,
        uploadedFiles: uploadedFilesMeta,
        createdAt: targetExistingRecord?.createdAt || nowIso,
        updatedAt: nowIso,
      });

      onSaveRecord(normalizedRecord);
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
      aria-labelledby="upload-records-drawer-title"
    >
      <div className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <h2
              id="upload-records-drawer-title"
              className="text-lg font-bold text-slate-900"
            >
              {targetExistingRecord
                ? `Upload Missing Document — ${targetExistingRecord.buyerName} (${targetExistingRecord.invoiceNumber})`
                : 'Sync Real Docs & Buyer Call Audio'}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Upload real PDFs/images (Invoices, POs, Signed/Unsigned GRNs), analyze consent-verified buyer follow-up calls, or paste WhatsApp/Email logs. Missing fields are strictly stored as null (&ldquo;Not Uploaded / Missing&rdquo;).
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

          {/* Section 1: Document Category & File Upload Zone */}
          <div className="space-y-3">
            <label className="block text-sm font-semibold text-slate-900">
              1. Select Document Type &amp; Upload Real Files (PDF, PNG, JPG)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(
                [
                  'invoice',
                  'purchase_order',
                  'grn',
                  'communication',
                ] as DocumentCategory[]
              ).map((cat) => (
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
              ))}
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

          {/* Section 2: Consent-Based Call-Recording / Voice-Note Analyzer */}
          <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3">
            <div className="flex items-center gap-2">
              <PhoneCall className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">
                2. Buyer Call-Recording / Voice-Note Excuse Analyzer
              </h3>
            </div>

            {/* Visible Recording Consent Notice */}
            <label
              htmlFor="call-recording-consent"
              className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 cursor-pointer"
            >
              <input
                id="call-recording-consent"
                type="checkbox"
                checked={callConsentGiven}
                onChange={(e) => setCallConsentGiven(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <span>
                <strong>Recording Consent Notice:</strong> I confirm that all parties on the buyer follow-up call or voice note consented to audio recording for B2B payment reconciliation.
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleToggleCallRecording}
                className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  isRecordingCall
                    ? 'bg-red-600 text-white'
                    : 'bg-slate-900 hover:bg-slate-800 text-white'
                }`}
              >
                {isRecordingCall ? (
                  <>
                    <MicOff className="w-4 h-4" />
                    <span>Stop Call Recording</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />
                    <span>Record Voice Note</span>
                  </>
                )}
              </button>

              <label
                htmlFor="call-audio-upload"
                className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Upload className="w-4 h-4 text-emerald-600" />
                <span>
                  {callAudioFileName
                    ? `Audio: ${callAudioFileName}`
                    : 'Upload Call Audio (.mp3/.wav/.webm)'}
                </span>
                <input
                  ref={callAudioInputRef}
                  id="call-audio-upload"
                  type="file"
                  accept="audio/*"
                  onChange={handleCallAudioFileChange}
                  className="sr-only"
                />
              </label>

              {(callAudioBase64 || callNotesInput.trim()) && (
                <button
                  type="button"
                  disabled={isAnalyzingCall}
                  onClick={handleRunCallAnalysis}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  {isAnalyzingCall ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Analyzing Call...</span>
                    </>
                  ) : (
                    <span>Extract Verbal Excuse via Gemini</span>
                  )}
                </button>
              )}
            </div>

            <div>
              <label
                htmlFor="call-notes-input"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Or Paste Buyer Call Transcript / Verbal Excuse Notes
              </label>
              <input
                id="call-notes-input"
                type="text"
                value={callNotesInput}
                onChange={(e) => setCallNotesInput(e.target.value)}
                placeholder="e.g. Buyer AP head said payment will be released next Friday after GRN stamp..."
                className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
              />
            </div>

            {(extractedCallExcuse || extractedPromisedDate) && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1">
                {extractedCallExcuse && (
                  <p>
                    <strong>Extracted Verbal Excuse:</strong>{' '}
                    {extractedCallExcuse}
                  </p>
                )}
                {extractedPromisedDate && (
                  <p>
                    <strong>Promised Payment Date:</strong>{' '}
                    {extractedPromisedDate}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Section 3: Buyer WhatsApp / Email Communication Paste Area */}
          <div className="space-y-2">
            <label
              htmlFor="buyer-comm-textarea"
              className="block text-sm font-semibold text-slate-900"
            >
              3. Paste Buyer WhatsApp / Email Messages (Optional)
            </label>
            <textarea
              id="buyer-comm-textarea"
              rows={2}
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

          {/* Expandable Structured Document Fields */}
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
                    null (Not Uploaded / Missing)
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
                      Not Uploaded / Missing (grnSigned: null)
                    </option>
                    <option value="signed">
                      Signed GRN Uploaded &amp; Verified (true)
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
                <span>Extract &amp; Save to LocalStorage</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
