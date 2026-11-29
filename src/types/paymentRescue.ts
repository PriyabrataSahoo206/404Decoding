export type LanguagePreset = 'Hinglish' | 'Hindi' | 'English' | 'Odia' | 'Marathi';

export type InvestigationStage =
  | 'Idle'
  | 'Listening'
  | 'Investigating'
  | 'Speaking'
  | 'Awaiting Confirmation'
  | 'Follow-up Ready / Sent';

export const INVESTIGATION_STAGES: InvestigationStage[] = [
  'Idle',
  'Listening',
  'Investigating',
  'Speaking',
  'Awaiting Confirmation',
  'Follow-up Ready / Sent',
];

export type DocumentCategory =
  | 'invoice'
  | 'purchase_order'
  | 'grn'
  | 'communication';

export interface UploadedDocMeta {
  id: string;
  fileName: string;
  category: DocumentCategory;
  mimeType: string;
  uploadedAt: string;
}

export type InvoiceCaseStatus =
  | 'Pending Review'
  | 'Discrepancy Found'
  | 'Missing Documents'
  | 'Follow-up Sent'
  | 'Resolved';

export interface InvoiceCase {
  id: string;
  buyerName: string;
  invoiceNumber: string;
  amount: string;
  dueDate: string;
  poNumberOnInvoice: string | null;
  poNumberOnOrder: string | null;
  grnPresentAndSigned: boolean | null;
  buyerCommunications: string[];
  buyerPhone?: string;
  buyerEmail?: string;
  status: InvoiceCaseStatus;
  followUpSentAt?: string;
  extractedEvidenceNotes: string;
  uploadedDocuments: UploadedDocMeta[];
  createdAt: string;
  updatedAt: string;
}

export type EvidenceStatus = 'verified' | 'mismatch' | 'missing';

export interface EvidenceChecklistItem {
  item: string;
  status: EvidenceStatus;
  detail: string;
}

export type DelayRiskLevel = 'High' | 'Medium' | 'Low';

export type MatchStatus = 'matched' | 'ambiguous' | 'not_found' | 'no_records';

export interface InvestigationResult {
  matchStatus: MatchStatus;
  matchedInvoiceId: string | null;
  ambiguousCandidateIds?: string[];
  spokenReply: string;
  evidenceChecklist: EvidenceChecklistItem[];
  delayRisk: DelayRiskLevel;
  delayRiskReason: string;
  followUpDraft: string;
}

export interface TranscriptEntry {
  id: string;
  speaker: 'user' | 'assistant';
  text: string;
  timestamp: string;
  language: LanguagePreset;
  isNoiseWarning?: boolean;
}
