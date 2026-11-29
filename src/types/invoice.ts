export type LanguagePreset =
  | 'Hinglish'
  | 'Hindi'
  | 'English'
  | 'Odia'
  | 'Marathi';

export type VoiceRescueState =
  | 'Idle'
  | 'Listening'
  | 'Investigating'
  | 'Speaking'
  | 'Awaiting Confirmation'
  | 'Follow-up Sent';

export const VOICE_RESCUE_STATES: VoiceRescueState[] = [
  'Idle',
  'Listening',
  'Investigating',
  'Speaking',
  'Awaiting Confirmation',
  'Follow-up Sent',
];

export type DocumentCategory =
  | 'invoice'
  | 'purchase_order'
  | 'grn'
  | 'communication'
  | 'call_audio';

export interface UploadedFileMeta {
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

export type DelayRiskLevel = 'High' | 'Medium' | 'Low';

export type EvidenceStatus = 'verified' | 'mismatch' | 'missing';

export interface EvidenceChecklistItem {
  item: string;
  status: EvidenceStatus;
  detail: string;
}

export interface RiskFeatureBreakdown {
  overdueDaysPoints: number;
  amountExposurePoints: number;
  poMismatchPoints: number;
  grnMissingPoints: number;
  excuseSentimentPoints: number;
}

export interface RiskScoreAssessment {
  delayRisk: DelayRiskLevel;
  riskScore: number; // 0 - 100
  riskReason: string;
  exactEvidenceGaps: string[];
  featureBreakdown: RiskFeatureBreakdown;
}

export interface InvoiceRecord {
  id: string;
  buyerName: string;
  invoiceNumber: string;
  amount: number | null;
  amountDisplay: string;
  dueDate: string | null;
  daysOverdue: number;
  poOnInvoice: string | null;
  poOnOrder: string | null;
  grnSigned: boolean | null; // true = signed, false = unsigned, null = missing
  buyerExcuse: string | null;
  promisedPaymentDate: string | null;
  buyerCommunications: string[];
  buyerPhone?: string;
  buyerEmail?: string;
  status: InvoiceCaseStatus;
  followUpSentAt?: string;
  extractedEvidenceNotes: string;
  riskScore: number; // 0 - 100
  delayRisk: DelayRiskLevel;
  riskReason: string;
  evidenceGaps: string[];
  uploadedFiles: UploadedFileMeta[];
  createdAt: string;
  updatedAt: string;
}

export type MatchStatus = 'matched' | 'ambiguous' | 'not_found' | 'no_records';

export interface InvestigationResponse {
  matchStatus: MatchStatus;
  matchedInvoiceId: string | null;
  ambiguousCandidateIds?: string[];
  spokenReply: string;
  evidenceChecklist: EvidenceChecklistItem[];
  delayRisk: DelayRiskLevel;
  riskScore: number;
  delayRiskReason: string;
  exactEvidenceGaps: string[];
  followUpDraft: string;
}

export interface TranscriptMessage {
  id: string;
  speaker: 'user' | 'assistant';
  text: string;
  timestamp: string;
  language: LanguagePreset;
  confidence?: number;
  isNoiseAlert?: boolean;
}

export interface CallAnalysisResult {
  transcript: string;
  buyerExcuse: string | null;
  promisedPaymentDate: string | null;
  excuseSentiment: 'high_friction' | 'moderate_delay' | 'cooperative' | 'unclear';
  summaryNotes: string;
}
