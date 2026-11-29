export const CONFIDENCE_THRESHOLD = 0.75;

export const NOISE_RETRY_SPEECH =
  'Awaaz clear nahi aayi. Kripya buyer ka naam aur payment issue dobara batayein.';

export const DISPATCH_READY_SPEECH =
  'Follow-up ready hai. Status update kar diya gaya hai.';

export interface VadNoiseCheckInput {
  transcript: string;
  confidence?: number;
  durationMs?: number;
  ambientRmsDb?: number;
}

export interface VadNoiseCheckResult {
  isClear: boolean;
  cleanedTranscript: string;
  effectiveConfidence: number;
  retrySpeech?: string;
  reason?: 'empty' | 'clipped' | 'low_confidence' | 'noise_floor';
}

/**
 * Evaluates spoken input clarity and enforces the 0.75 confidence threshold
 * and factory/traffic noisy-floor retry guard.
 */
export function evaluateVadAndConfidence(
  input: VadNoiseCheckInput
): VadNoiseCheckResult {
  const raw = (input.transcript || '').trim();
  const durationMs = input.durationMs ?? 1600;
  // When browser Web Speech API returns 0 for confidence (unreported on desktop Chromium),
  // default to 0.88 if transcript has meaningful words; otherwise use reported confidence.
  const rawConfidence =
    typeof input.confidence === 'number' && input.confidence > 0
      ? input.confidence
      : raw.length >= 4
      ? 0.88
      : 0;

  if (!raw) {
    return {
      isClear: false,
      cleanedTranscript: '',
      effectiveConfidence: 0,
      retrySpeech: NOISE_RETRY_SPEECH,
      reason: 'empty',
    };
  }

  const alphaNumeric = raw.replace(/[^\p{L}\p{N}]/gu, '');
  if (alphaNumeric.length < 3) {
    return {
      isClear: false,
      cleanedTranscript: raw,
      effectiveConfidence: rawConfidence,
      retrySpeech: NOISE_RETRY_SPEECH,
      reason: 'clipped',
    };
  }

  const noiseFillerRegex = /^(uh+|um+|hmm+|hnn+|aa+|eh+|shh+|\.+|\?+)$/i;
  if (noiseFillerRegex.test(raw)) {
    return {
      isClear: false,
      cleanedTranscript: raw,
      effectiveConfidence: 0.25,
      retrySpeech: NOISE_RETRY_SPEECH,
      reason: 'noise_floor',
    };
  }

  const words = raw.split(/\s+/).filter(Boolean);
  if (durationMs < 450 && words.length <= 1 && alphaNumeric.length < 5) {
    return {
      isClear: false,
      cleanedTranscript: raw,
      effectiveConfidence: rawConfidence,
      retrySpeech: NOISE_RETRY_SPEECH,
      reason: 'clipped',
    };
  }

  if (rawConfidence < CONFIDENCE_THRESHOLD) {
    return {
      isClear: false,
      cleanedTranscript: raw,
      effectiveConfidence: rawConfidence,
      retrySpeech: NOISE_RETRY_SPEECH,
      reason: 'low_confidence',
    };
  }

  return {
    isClear: true,
    cleanedTranscript: raw,
    effectiveConfidence: rawConfidence,
  };
}
