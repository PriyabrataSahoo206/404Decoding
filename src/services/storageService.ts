import { InvoiceRecord } from '../types/invoice';
import {
  calculateDaysOverdue,
  computeWeightedPaymentRisk,
  parseAmountToNumber,
} from '../ml/riskScoring';
import { deriveCaseStatus, MISSING_DOC_LABEL } from '../ml/docMatcher';

export const INVOICES_STORAGE_KEY = 'msme_payment_rescue_invoices_v1';
export const FOLLOWUP_LOGS_STORAGE_KEY = 'msme_payment_rescue_followup_logs_v1';

export interface FollowUpDispatchLog {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  buyerName: string;
  channel: 'WhatsApp' | 'Email';
  message: string;
  sentAt: string;
}

/**
 * Normalizes any partial or migrated invoice object into a complete InvoiceRecord
 * with deterministic ML risk scoring and explicit null handling.
 */
export function normalizeInvoiceRecord(raw: Record<string, any>): InvoiceRecord {
  const normalizeNull = (v: unknown): string | null => {
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    if (
      !s ||
      s.toLowerCase() === 'null' ||
      s.toLowerCase() === 'not uploaded / missing' ||
      s.toLowerCase() === 'missing'
    ) {
      return null;
    }
    return s;
  };

  const amountDisplay =
    typeof raw.amountDisplay === 'string' && raw.amountDisplay.trim()
      ? raw.amountDisplay.trim()
      : typeof raw.amount === 'string' && raw.amount.trim()
      ? raw.amount.trim()
      : typeof raw.amount === 'number'
      ? `₹${raw.amount.toLocaleString('en-IN')}`
      : MISSING_DOC_LABEL;

  const numericAmount =
    typeof raw.amount === 'number'
      ? raw.amount
      : parseAmountToNumber(amountDisplay);

  const dueDate = normalizeNull(raw.dueDate);
  const daysOverdue =
    typeof raw.daysOverdue === 'number' && raw.daysOverdue >= 0
      ? raw.daysOverdue
      : calculateDaysOverdue(dueDate);

  const poOnInvoice = normalizeNull(raw.poOnInvoice ?? raw.poNumberOnInvoice);
  const poOnOrder = normalizeNull(raw.poOnOrder ?? raw.poNumberOnOrder);

  const grnSigned: boolean | null =
    typeof raw.grnSigned === 'boolean'
      ? raw.grnSigned
      : typeof raw.grnPresentAndSigned === 'boolean'
      ? raw.grnPresentAndSigned
      : null;

  const buyerCommunications: string[] = Array.isArray(raw.buyerCommunications)
    ? raw.buyerCommunications.filter(Boolean)
    : [];

  const buyerExcuse =
    normalizeNull(raw.buyerExcuse) ??
    (buyerCommunications.length > 0 ? buyerCommunications[0] : null);

  const promisedPaymentDate = normalizeNull(raw.promisedPaymentDate);

  const partialForRisk: Partial<InvoiceRecord> = {
    amount: numericAmount,
    amountDisplay,
    dueDate,
    daysOverdue,
    poOnInvoice,
    poOnOrder,
    grnSigned,
    buyerExcuse,
    buyerCommunications,
  };

  const risk = computeWeightedPaymentRisk(partialForRisk);
  const nowIso = new Date().toISOString();

  const record: InvoiceRecord = {
    id: String(raw.id || `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
    buyerName: String(raw.buyerName || MISSING_DOC_LABEL).trim(),
    invoiceNumber: String(raw.invoiceNumber || MISSING_DOC_LABEL).trim(),
    amount: numericAmount,
    amountDisplay,
    dueDate,
    daysOverdue,
    poOnInvoice,
    poOnOrder,
    grnSigned,
    buyerExcuse,
    promisedPaymentDate,
    buyerCommunications,
    buyerPhone: raw.buyerPhone ? String(raw.buyerPhone).trim() : undefined,
    buyerEmail: raw.buyerEmail ? String(raw.buyerEmail).trim() : undefined,
    status: raw.status || 'Pending Review',
    followUpSentAt: raw.followUpSentAt || undefined,
    extractedEvidenceNotes: String(
      raw.extractedEvidenceNotes || risk.riskReason
    ),
    riskScore: risk.riskScore,
    delayRisk: risk.delayRisk,
    riskReason: risk.riskReason,
    evidenceGaps: risk.exactEvidenceGaps,
    uploadedFiles: Array.isArray(raw.uploadedFiles ?? raw.uploadedDocuments)
      ? raw.uploadedFiles ?? raw.uploadedDocuments
      : [],
    createdAt: raw.createdAt || nowIso,
    updatedAt: raw.updatedAt || nowIso,
  };

  record.status = deriveCaseStatus(record);
  return record;
}

export function loadInvoicesFromStorage(): InvoiceRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(INVOICES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => normalizeInvoiceRecord(item));
  } catch {
    return [];
  }
}

export function saveInvoicesToStorage(records: InvoiceRecord[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(INVOICES_STORAGE_KEY, JSON.stringify(records));
  } catch (err) {
    console.error('Failed to persist invoices to localStorage:', err);
  }
}

export function upsertInvoiceInStorage(
  record: InvoiceRecord,
  existingList: InvoiceRecord[]
): InvoiceRecord[] {
  const normalized = normalizeInvoiceRecord(record);
  const exists = existingList.some((r) => r.id === normalized.id);
  const next = exists
    ? existingList.map((r) => (r.id === normalized.id ? normalized : r))
    : [normalized, ...existingList];
  saveInvoicesToStorage(next);
  return next;
}

export function markFollowUpSentInStorage(params: {
  invoiceId: string;
  channel: 'WhatsApp' | 'Email';
  message: string;
  existingList: InvoiceRecord[];
}): { updatedList: InvoiceRecord[]; sentTimestamp: string } {
  const sentTimestamp = new Date().toISOString();
  const updatedList = params.existingList.map((rec) =>
    rec.id === params.invoiceId
      ? {
          ...rec,
          status: 'Follow-up Sent' as const,
          followUpSentAt: sentTimestamp,
          updatedAt: sentTimestamp,
        }
      : rec
  );
  saveInvoicesToStorage(updatedList);

  const target = updatedList.find((r) => r.id === params.invoiceId);
  if (target && typeof window !== 'undefined' && window.localStorage) {
    try {
      const rawLogs = window.localStorage.getItem(FOLLOWUP_LOGS_STORAGE_KEY);
      const logs: FollowUpDispatchLog[] = rawLogs ? JSON.parse(rawLogs) : [];
      logs.unshift({
        id: `log-${Date.now()}`,
        invoiceId: target.id,
        invoiceNumber: target.invoiceNumber,
        buyerName: target.buyerName,
        channel: params.channel,
        message: params.message,
        sentAt: sentTimestamp,
      });
      window.localStorage.setItem(
        FOLLOWUP_LOGS_STORAGE_KEY,
        JSON.stringify(logs.slice(0, 50))
      );
    } catch {
      // ignore storage quota errors
    }
  }

  return { updatedList, sentTimestamp };
}
