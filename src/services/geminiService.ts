import {
  CallAnalysisResult,
  InvestigationResponse,
  InvoiceRecord,
  LanguagePreset,
} from '../types/invoice';
import { postApiJson } from './apiService';

export interface MultimodalExtractPayload {
  files: Array<{
    fileName: string;
    category: string;
    mimeType: string;
    base64Data: string;
  }>;
  buyerCommunicationText?: string;
  existingCase?: InvoiceRecord | null;
}

export interface MultimodalExtractResponse {
  buyerName: string;
  invoiceNumber: string;
  amount: string;
  dueDate: string;
  poNumberOnInvoice: string;
  poNumberOnOrder: string;
  grnStatus: 'signed' | 'unsigned' | 'missing';
  buyerExcuse?: string;
  promisedPaymentDate?: string;
  extractedCommunications: string[];
  extractedEvidenceNotes: string;
}

/**
 * 1. Calls server-side Gemini multimodal extraction endpoint for real PDFs/images/messages.
 */
export async function extractDocumentViaGemini(
  payload: MultimodalExtractPayload
): Promise<MultimodalExtractResponse> {
  return postApiJson<MultimodalExtractResponse>('extract-record', {
    files: payload.files,
    buyerCommunicationText: payload.buyerCommunicationText || '',
    existingCase: payload.existingCase || null,
  });
}

/**
 * 2. Calls server-side Gemini audio transcription endpoint for real spoken queries.
 */
export async function transcribeAudioViaGemini(params: {
  base64Audio: string;
  mimeType: string;
  selectedLanguage: LanguagePreset;
}): Promise<{ transcript: string; confidence: number; isNoise: boolean }> {
  return postApiJson<{
    transcript: string;
    confidence: number;
    isNoise: boolean;
  }>('transcribe-audio', params);
}

/**
 * 3. Calls server-side Gemini buyer call-recording / voice-note analyzer.
 */
export async function analyzeBuyerCallViaGemini(params: {
  audioBase64?: string;
  mimeType?: string;
  callNotesText?: string;
  buyerName?: string;
  language: LanguagePreset;
}): Promise<CallAnalysisResult> {
  return postApiJson<CallAnalysisResult>('analyze-call', params);
}

/**
 * 4. Calls server-side Gemini + ML cross-document investigation endpoint.
 */
export async function investigateViaGemini(params: {
  userQuery: string;
  selectedLanguage: LanguagePreset;
  savedInvoicesFromLocalStorage: InvoiceRecord[];
}): Promise<InvestigationResponse> {
  return postApiJson<InvestigationResponse>('investigate', params);
}
