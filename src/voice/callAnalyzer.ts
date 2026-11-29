import { CallAnalysisResult, LanguagePreset } from '../types/invoice';
import { analyzeBuyerCallViaGemini } from '../services/geminiService';

export interface CallAnalysisRequest {
  consentConfirmed: boolean;
  audioBase64?: string;
  mimeType?: string;
  callNotesText?: string;
  buyerName?: string;
  language: LanguagePreset;
}

/**
 * Consent-guarded Buyer Call-Recording / Voice-Note Analyzer.
 * Extracts verbal buyer excuses and promised payment dates via Gemini.
 */
export async function analyzeBuyerCallWithConsent(
  req: CallAnalysisRequest
): Promise<CallAnalysisResult> {
  if (!req.consentConfirmed) {
    throw new Error(
      'Explicit recording consent is required before analyzing buyer call audio or voice notes.'
    );
  }

  if (!req.audioBase64 && (!req.callNotesText || !req.callNotesText.trim())) {
    throw new Error(
      'Please upload/record a buyer call audio clip or provide call transcript notes to analyze.'
    );
  }

  return analyzeBuyerCallViaGemini({
    audioBase64: req.audioBase64,
    mimeType: req.mimeType || 'audio/webm',
    callNotesText: req.callNotesText,
    buyerName: req.buyerName,
    language: req.language,
  });
}
