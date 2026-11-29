import { LanguagePreset } from '../types/invoice';

export const LANGUAGE_BCP47_MAP: Record<LanguagePreset, string> = {
  Hinglish: 'en-IN',
  Hindi: 'hi-IN',
  English: 'en-IN',
  Odia: 'or-IN',
  Marathi: 'mr-IN',
};

/**
 * Classifies spoken or typed voice confirmation in Step 5 ("Haan, bhej do" vs "Cancel").
 */
export function parseVoiceConfirmationIntent(
  transcript: string
): 'confirm' | 'cancel' | 'unknown' {
  const norm = (transcript || '')
    .toLowerCase()
    .replace(/[.,!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!norm) return 'unknown';

  const cancelTerms = [
    'nahi',
    'nahin',
    'cancel',
    'mat bhejo',
    'mat bhej',
    'no',
    'ruk jao',
    'ruko',
    'abort',
    'stop',
    'nakko',
    'na',
  ];

  for (const term of cancelTerms) {
    const regex = new RegExp(`(^|\\s)${term}(\\s|$)`, 'i');
    if (regex.test(norm)) {
      return 'cancel';
    }
  }

  const confirmTerms = [
    'haan bhej do',
    'han bhej do',
    'haan bhejo',
    'bhej do',
    'bhej dijiye',
    'haan',
    'han',
    'send it',
    'yes send',
    'send',
    'yes',
    'ok bhej do',
    'okay send',
    'ho bhej',
    'pathao',
  ];

  for (const term of confirmTerms) {
    const regex = new RegExp(`(^|\\s)${term}(\\s|$)`, 'i');
    if (regex.test(norm)) {
      return 'confirm';
    }
  }

  return 'unknown';
}

/**
 * Speaks a reply aloud via window.speechSynthesis preferring en-IN or hi-IN voices.
 */
export function speakReplyWithSynthesis(params: {
  text: string;
  language: LanguagePreset;
  muted?: boolean;
  onFinish?: () => void;
}): void {
  const { text, language, muted = false, onFinish } = params;

  if (
    muted ||
    typeof window === 'undefined' ||
    !('speechSynthesis' in window)
  ) {
    if (onFinish) onFinish();
    return;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const targetBcp = LANGUAGE_BCP47_MAP[language] || 'en-IN';
    utterance.lang = targetBcp;

    const voices = window.speechSynthesis.getVoices();
    const matchedVoice =
      voices.find(
        (v) =>
          v.lang.toLowerCase() === targetBcp.toLowerCase() ||
          v.lang.toLowerCase().includes('hi-in') ||
          v.lang.toLowerCase().includes('en-in')
      ) || voices.find((v) => v.lang.toLowerCase().startsWith('en'));

    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    utterance.onend = () => {
      if (onFinish) onFinish();
    };
    utterance.onerror = () => {
      if (onFinish) onFinish();
    };

    window.speechSynthesis.speak(utterance);
  } catch {
    if (onFinish) onFinish();
  }
}

/**
 * Builds real WhatsApp (https://wa.me/...) dispatch URL.
 */
export function createWhatsAppDispatchUrl(
  phone: string | undefined,
  message: string
): string {
  const digits = (phone || '').replace(/\D/g, '');
  const encoded = encodeURIComponent(message);
  if (digits.length >= 10) {
    const normalized = digits.length === 10 ? `91${digits}` : digits;
    return `https://wa.me/${normalized}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

/**
 * Builds real Email (mailto:...) dispatch URL.
 */
export function createMailtoDispatchUrl(params: {
  email?: string;
  buyerName: string;
  invoiceNumber: string;
  message: string;
}): string {
  const recipient = (params.email || '').trim();
  const subject = encodeURIComponent(
    `Payment Follow-up & Document Verification: Invoice ${params.invoiceNumber} - ${params.buyerName}`
  );
  const body = encodeURIComponent(params.message);
  return `mailto:${recipient}?subject=${subject}&body=${body}`;
}
