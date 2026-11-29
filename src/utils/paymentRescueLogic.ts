import {
  DelayRiskLevel,
  EvidenceChecklistItem,
  InvoiceCase,
  InvoiceCaseStatus,
  InvestigationResult,
  LanguagePreset,
} from '../types/paymentRescue';

export const NOISE_ERROR_REPLY =
  'Awaaz clear nahi aayi. Kripya buyer ka naam aur payment issue dobara batayein.';

export const DISPATCH_CONFIRMED_SPEECH =
  'Follow-up ready hai. Status update kar diya gaya hai.';

export const MISSING_FIELD_LABEL = 'Not Uploaded / Missing';

/**
 * Formats nullable extracted fields so missing values are explicitly marked
 * as "Not Uploaded / Missing" rather than invented or left ambiguous.
 */
export function formatExtractedField(value: string | null | undefined): string {
  if (value === null || value === undefined) return MISSING_FIELD_LABEL;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'n/a') {
    return MISSING_FIELD_LABEL;
  }
  return trimmed;
}

export function formatGrnStatus(grnPresentAndSigned: boolean | null | undefined): string {
  if (grnPresentAndSigned === null || grnPresentAndSigned === undefined) {
    return MISSING_FIELD_LABEL;
  }
  return grnPresentAndSigned
    ? 'Signed GRN Uploaded & Verified'
    : 'GRN Uploaded — Buyer Signature Missing (Unsigned)';
}

/**
 * Evaluates speech transcription and audio confidence for factory/traffic noise,
 * clipped audio, or empty speech.
 */
export function evaluateSpeechClarity(params: {
  transcript: string;
  confidence?: number;
  durationMs?: number;
}): { isClear: boolean; cleanedTranscript: string; errorSpeech?: string } {
  const raw = (params.transcript || '').trim();
  const confidence = params.confidence ?? 0.9;
  const durationMs = params.durationMs ?? 1500;

  if (!raw) {
    return {
      isClear: false,
      cleanedTranscript: '',
      errorSpeech: NOISE_ERROR_REPLY,
    };
  }

  // Strip punctuation and check meaningful characters
  const alphaNumeric = raw.replace(/[^\p{L}\p{N}]/gu, '');
  if (alphaNumeric.length < 3) {
    return {
      isClear: false,
      cleanedTranscript: raw,
      errorSpeech: NOISE_ERROR_REPLY,
    };
  }

  // Check if audio duration was severely clipped (< 450ms) and only 1 short word
  const words = raw.split(/\s+/).filter(Boolean);
  if (durationMs < 450 && words.length <= 1 && alphaNumeric.length < 5) {
    return {
      isClear: false,
      cleanedTranscript: raw,
      errorSpeech: NOISE_ERROR_REPLY,
    };
  }

  // Check if confidence is too low due to background factory/traffic noise
  if (confidence > 0 && confidence < 0.42) {
    return {
      isClear: false,
      cleanedTranscript: raw,
      errorSpeech: NOISE_ERROR_REPLY,
    };
  }

  // Check common noise-only artifacts
  const noiseOnlyPattern = /^(uh+|um+|hmm+|hnn+|aa+|eh+|shh+|\.+|\?+)$/i;
  if (noiseOnlyPattern.test(raw)) {
    return {
      isClear: false,
      cleanedTranscript: raw,
      errorSpeech: NOISE_ERROR_REPLY,
    };
  }

  return {
    isClear: true,
    cleanedTranscript: raw,
  };
}

/**
 * Classifies spoken or typed confirmation response in Step 5
 */
export function classifyVoiceConfirmation(
  transcript: string
): 'confirm' | 'cancel' | 'unrecognized' {
  const normalized = (transcript || '')
    .toLowerCase()
    .replace(/[.,!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return 'unrecognized';

  const cancelPhrases = [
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

  for (const phrase of cancelPhrases) {
    const regex = new RegExp(`(^|\\s)${phrase}(\\s|$)`, 'i');
    if (regex.test(normalized)) {
      return 'cancel';
    }
  }

  const confirmPhrases = [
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

  for (const phrase of confirmPhrases) {
    const regex = new RegExp(`(^|\\s)${phrase}(\\s|$)`, 'i');
    if (regex.test(normalized)) {
      return 'confirm';
    }
  }

  return 'unrecognized';
}

/**
 * Builds deterministic evidence checklist strictly from an InvoiceCase's real uploaded data.
 */
export function buildEvidenceChecklistFromCase(
  invoiceCase: InvoiceCase
): EvidenceChecklistItem[] {
  const checklist: EvidenceChecklistItem[] = [];

  // 1. Invoice Document & Number
  const hasInvoiceNumber =
    invoiceCase.invoiceNumber &&
    invoiceCase.invoiceNumber !== MISSING_FIELD_LABEL;
  checklist.push({
    item: 'Tax Invoice & Amount',
    status: hasInvoiceNumber ? 'verified' : 'missing',
    detail: hasInvoiceNumber
      ? `Invoice ${invoiceCase.invoiceNumber} for ${invoiceCase.amount} (Due: ${invoiceCase.dueDate || MISSING_FIELD_LABEL})`
      : 'Tax Invoice document or invoice number is Not Uploaded / Missing.',
  });

  // 2. Purchase Order (PO) Cross-Match
  const poInv =
    invoiceCase.poNumberOnInvoice &&
    invoiceCase.poNumberOnInvoice !== MISSING_FIELD_LABEL
      ? invoiceCase.poNumberOnInvoice.trim()
      : null;
  const poOrd =
    invoiceCase.poNumberOnOrder &&
    invoiceCase.poNumberOnOrder !== MISSING_FIELD_LABEL
      ? invoiceCase.poNumberOnOrder.trim()
      : null;

  if (!poInv && !poOrd) {
    checklist.push({
      item: 'Purchase Order (PO) Verification',
      status: 'missing',
      detail: 'Purchase Order document Not Uploaded / Missing (no PO number on file).',
    });
  } else if (poInv && !poOrd) {
    checklist.push({
      item: 'Purchase Order (PO) Document',
      status: 'missing',
      detail: `Invoice cites PO ${poInv}, but buyer Purchase Order file is Not Uploaded / Missing.`,
    });
  } else if (!poInv && poOrd) {
    checklist.push({
      item: 'Invoice PO Reference',
      status: 'mismatch',
      detail: `Purchase Order ${poOrd} uploaded, but PO number is missing on the Tax Invoice.`,
    });
  } else if (poInv && poOrd) {
    const isMatch = poInv.toLowerCase() === poOrd.toLowerCase();
    checklist.push({
      item: 'Purchase Order (PO) Cross-Check',
      status: isMatch ? 'verified' : 'mismatch',
      detail: isMatch
        ? `PO number ${poInv} matches across Tax Invoice and Purchase Order.`
        : `PO Mismatch: Invoice states "${poInv}" while Buyer Purchase Order states "${poOrd}".`,
    });
  }

  // 3. Goods Receipt Note (GRN / Delivery Challan)
  if (invoiceCase.grnPresentAndSigned === null || invoiceCase.grnPresentAndSigned === undefined) {
    checklist.push({
      item: 'Goods Receipt Note (Signed GRN / Delivery Challan)',
      status: 'missing',
      detail: 'Signed GRN or Delivery Receipt is Not Uploaded / Missing.',
    });
  } else if (invoiceCase.grnPresentAndSigned === false) {
    checklist.push({
      item: 'Goods Receipt Note (GRN Signature)',
      status: 'mismatch',
      detail: 'GRN / Delivery Challan uploaded, but buyer receiving signature/stamp is missing (Unsigned GRN).',
    });
  } else {
    checklist.push({
      item: 'Goods Receipt Note (Signed GRN)',
      status: 'verified',
      detail: 'Signed GRN / Delivery Challan is present and verified.',
    });
  }

  // 4. Buyer Communications (WhatsApp / Email)
  if (invoiceCase.buyerCommunications && invoiceCase.buyerCommunications.length > 0) {
    checklist.push({
      item: 'Buyer Communication Log',
      status: 'verified',
      detail: `${invoiceCase.buyerCommunications.length} communication record(s) logged: "${invoiceCase.buyerCommunications[0].slice(0, 90)}${invoiceCase.buyerCommunications[0].length > 90 ? '...' : ''}"`,
    });
  } else {
    checklist.push({
      item: 'Buyer WhatsApp / Email Communication',
      status: 'missing',
      detail: 'No buyer WhatsApp or Email messages uploaded yet.',
    });
  }

  return checklist;
}

/**
 * Calculates overdue days and delay risk level + 1-line reason from an InvoiceCase.
 */
export function computeDelayRisk(
  invoiceCase: InvoiceCase,
  referenceDate: Date = new Date()
): { delayRisk: DelayRiskLevel; delayRiskReason: string; overdueDays: number } {
  const checklist = buildEvidenceChecklistFromCase(invoiceCase);
  const mismatchCount = checklist.filter((c) => c.status === 'mismatch').length;
  const missingDocCount = checklist.filter(
    (c) => c.status === 'missing' && !c.item.includes('Communication')
  ).length;

  let overdueDays = 0;
  if (
    invoiceCase.dueDate &&
    invoiceCase.dueDate !== MISSING_FIELD_LABEL &&
    !Number.isNaN(Date.parse(invoiceCase.dueDate))
  ) {
    const due = new Date(invoiceCase.dueDate);
    const diffMs = referenceDate.getTime() - due.getTime();
    overdueDays = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  }

  if (mismatchCount > 0 || overdueDays > 30 || (missingDocCount > 0 && overdueDays > 14)) {
    const reasons: string[] = [];
    if (overdueDays > 0) reasons.push(`${overdueDays} days overdue`);
    if (mismatchCount > 0) reasons.push(`${mismatchCount} document mismatch(es) (PO/GRN)`);
    if (missingDocCount > 0) reasons.push(`${missingDocCount} required document(s) missing`);
    return {
      delayRisk: 'High',
      delayRiskReason: `High delay risk: ${reasons.join(', ')}.`,
      overdueDays,
    };
  }

  if (missingDocCount > 0 || overdueDays > 0) {
    const reasons: string[] = [];
    if (overdueDays > 0) reasons.push(`${overdueDays} days past due date`);
    if (missingDocCount > 0) reasons.push(`${missingDocCount} supporting document(s) not uploaded`);
    return {
      delayRisk: 'Medium',
      delayRiskReason: `Medium delay risk: ${reasons.join(' and ')}.`,
      overdueDays,
    };
  }

  return {
    delayRisk: 'Low',
    delayRiskReason: 'All core invoice, PO, and signed GRN records are verified with no discrepancies.',
    overdueDays: 0,
  };
}

/**
 * Computes the overall status badge of an InvoiceCase based on its documents and dispatch history.
 */
export function deriveInvoiceCaseStatus(invoiceCase: Partial<InvoiceCase>): InvoiceCaseStatus {
  if (invoiceCase.status === 'Follow-up Sent') return 'Follow-up Sent';
  if (invoiceCase.status === 'Resolved') return 'Resolved';

  const poInv =
    invoiceCase.poNumberOnInvoice &&
    invoiceCase.poNumberOnInvoice !== MISSING_FIELD_LABEL
      ? invoiceCase.poNumberOnInvoice.trim()
      : null;
  const poOrd =
    invoiceCase.poNumberOnOrder &&
    invoiceCase.poNumberOnOrder !== MISSING_FIELD_LABEL
      ? invoiceCase.poNumberOnOrder.trim()
      : null;

  if (poInv && poOrd && poInv.toLowerCase() !== poOrd.toLowerCase()) {
    return 'Discrepancy Found';
  }
  if (invoiceCase.grnPresentAndSigned === false) {
    return 'Discrepancy Found';
  }
  if (!poOrd || invoiceCase.grnPresentAndSigned === null || invoiceCase.grnPresentAndSigned === undefined) {
    return 'Missing Documents';
  }
  return 'Pending Review';
}

/**
 * Generates an evidence-backed follow-up message citing strictly verified numbers and actual gaps.
 */
export function generateVerifiedFollowUpDraft(invoiceCase: InvoiceCase): string {
  const buyer = invoiceCase.buyerName || 'Accounts Payable Team';
  const invNo = formatExtractedField(invoiceCase.invoiceNumber);
  const amount = formatExtractedField(invoiceCase.amount);
  const due = formatExtractedField(invoiceCase.dueDate);
  const poInv =
    invoiceCase.poNumberOnInvoice &&
    invoiceCase.poNumberOnInvoice !== MISSING_FIELD_LABEL
      ? invoiceCase.poNumberOnInvoice
      : null;
  const poOrd =
    invoiceCase.poNumberOnOrder &&
    invoiceCase.poNumberOnOrder !== MISSING_FIELD_LABEL
      ? invoiceCase.poNumberOnOrder
      : null;

  const lines: string[] = [
    `Dear ${buyer} Accounts Team,`,
    '',
    `Greetings. We are following up regarding payment for Tax Invoice ${invNo} amounting to ${amount} (Due Date: ${due}).`,
  ];

  if (poInv && poOrd && poInv.toLowerCase() === poOrd.toLowerCase()) {
    lines.push(`• Verified Purchase Order Reference: ${poInv}`);
  } else if (poInv && poOrd && poInv.toLowerCase() !== poOrd.toLowerCase()) {
    lines.push(
      `• PO Reference Clarification: Our Invoice ${invNo} lists PO "${poInv}", which corresponds to your Purchase Order "${poOrd}". Kindly map this invoice to PO "${poOrd}" for clearance.`
    );
  } else if (poInv && !poOrd) {
    lines.push(`• Purchase Order Reference on Invoice: ${poInv}`);
  } else if (poOrd) {
    lines.push(`• Purchase Order Reference: ${poOrd}`);
  }

  if (invoiceCase.grnPresentAndSigned === true) {
    lines.push(
      `• Delivery / GRN Status: Signed Goods Receipt Note (GRN) is verified and attached on record.`
    );
  } else if (invoiceCase.grnPresentAndSigned === false) {
    lines.push(
      `• Delivery / GRN Status: Goods have been delivered as per Challan/GRN; we request your receiving desk to confirm the signed GRN entry in your ERP.`
    );
  }

  if (invoiceCase.buyerCommunications && invoiceCase.buyerCommunications.length > 0) {
    lines.push(
      `• Reference to Recent Communication: "${invoiceCase.buyerCommunications[0].slice(0, 120)}"`
    );
  }

  lines.push(
    '',
    'Kindly confirm the expected NEFT/RTGS release date or let us know if any further clarification is needed from our side.',
    '',
    'Thank you,',
    'Accounts & Billing Desk'
  );

  return lines.join('\n');
}

/**
 * Deterministic local matcher & fallback investigator used to validate or assist
 * cross-document queries against localStorage records.
 */
export function runLocalCrossDocumentInvestigation(params: {
  userQuery: string;
  selectedLanguage: LanguagePreset;
  savedInvoices: InvoiceCase[];
}): InvestigationResult {
  const { userQuery, savedInvoices } = params;

  if (!savedInvoices || savedInvoices.length === 0) {
    return {
      matchStatus: 'no_records',
      matchedInvoiceId: null,
      spokenReply:
        'Abhi koi invoice record save nahi hai. Kripya pehle Add Records button se invoice, PO, ya GRN upload karein.',
      evidenceChecklist: [],
      delayRisk: 'Low',
      delayRiskReason: 'No invoice records uploaded yet.',
      followUpDraft: '',
    };
  }

  const queryLower = userQuery.toLowerCase();
  const queryTokens = queryLower
    .replace(/[^a-z0-9\u0900-\u097F\u0B00-\u0B7F]+/gi, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  // Score each saved invoice by buyerName, invoiceNumber, or PO number match
  const scored = savedInvoices.map((inv) => {
    let score = 0;
    const buyerLower = (inv.buyerName || '').toLowerCase();
    const invLower = (inv.invoiceNumber || '').toLowerCase();
    const poInvLower = (inv.poNumberOnInvoice || '').toLowerCase();
    const poOrdLower = (inv.poNumberOnOrder || '').toLowerCase();

    if (invLower && queryLower.includes(invLower)) {
      score += 10; // Exact invoice number mentioned
    }
    if (buyerLower && queryLower.includes(buyerLower)) {
      score += 6;
    }

    const buyerWords = buyerLower
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !['pvt', 'ltd', 'limited', 'private', 'co', 'inc'].includes(w));

    for (const bw of buyerWords) {
      if (queryTokens.includes(bw) || queryLower.includes(bw)) {
        score += 4;
      }
    }

    if (poInvLower && poInvLower !== 'not uploaded / missing' && queryLower.includes(poInvLower)) {
      score += 5;
    }
    if (poOrdLower && poOrdLower !== 'not uploaded / missing' && queryLower.includes(poOrdLower)) {
      score += 5;
    }

    return { inv, score };
  });

  const matching = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score);

  // If no explicit name matched and there is only 1 invoice in storage and user asks about payment/GRN/PO/invoice
  if (matching.length === 0 && savedInvoices.length === 1) {
    matching.push({ inv: savedInvoices[0], score: 1 });
  }

  if (matching.length === 0) {
    const availableBuyers = Array.from(new Set(savedInvoices.map((i) => i.buyerName))).join(', ');
    return {
      matchStatus: 'not_found',
      matchedInvoiceId: null,
      spokenReply: `Is naam ka koi uploaded invoice nahi mila. Aapke saved records mein ${availableBuyers} मौजूद hain. Kripya sahi buyer ya invoice number batayein.`,
      evidenceChecklist: [],
      delayRisk: 'Low',
      delayRiskReason: 'No matching buyer or invoice found in saved records.',
      followUpDraft: '',
    };
  }

  // Check if multiple invoices have the same top buyer score (ambiguous)
  const topScore = matching[0].score;
  const tiedTop = matching.filter((m) => m.score === topScore);

  if (tiedTop.length > 1) {
    const listSummary = tiedTop
      .map((m) => `Invoice ${m.inv.invoiceNumber} (${m.inv.amount})`)
      .join(' aur ');
    return {
      matchStatus: 'ambiguous',
      matchedInvoiceId: null,
      ambiguousCandidateIds: tiedTop.map((m) => m.inv.id),
      spokenReply: `${tiedTop[0].inv.buyerName} ke ${tiedTop.length} invoices mile hain: ${listSummary}. Kripya batayein kis invoice नंबर ki jaanch karni hai?`,
      evidenceChecklist: [],
      delayRisk: 'Medium',
      delayRiskReason: `Multiple uploaded invoices (${tiedTop.length}) match this buyer name.`,
      followUpDraft: '',
    };
  }

  const target = matching[0].inv;
  const checklist = buildEvidenceChecklistFromCase(target);
  const { delayRisk, delayRiskReason } = computeDelayRisk(target);
  const followUpDraft = generateVerifiedFollowUpDraft(target);

  // Build concise < 3 sentence spokenReply explaining actual discrepancies/missing docs and decoding GRN/PO
  const issues: string[] = [];
  const poInv =
    target.poNumberOnInvoice && target.poNumberOnInvoice !== MISSING_FIELD_LABEL
      ? target.poNumberOnInvoice
      : null;
  const poOrd =
    target.poNumberOnOrder && target.poNumberOnOrder !== MISSING_FIELD_LABEL
      ? target.poNumberOnOrder
      : null;

  if (poInv && poOrd && poInv.toLowerCase() !== poOrd.toLowerCase()) {
    issues.push(
      `Invoice par PO number ${poInv} likha hai jabki buyer Purchase Order par ${poOrd} hai`
    );
  } else if (!poOrd) {
    issues.push(`Purchase Order document abhi upload nahi hua hai`);
  }

  if (target.grnPresentAndSigned === null || target.grnPresentAndSigned === undefined) {
    issues.push(
      `Signed GRN yaani Goods Receipt Note (delivery receipt) missing hai`
    );
  } else if (target.grnPresentAndSigned === false) {
    issues.push(
      `GRN yaani Goods Receipt Note par buyer ka receiving signature missing hai`
    );
  }

  const firstSentence =
    issues.length > 0
      ? `${target.buyerName} ke Invoice ${target.invoiceNumber} (${target.amount}) mein ${issues.join(' aur ')}.`
      : `${target.buyerName} ke Invoice ${target.invoiceNumber} (${target.amount}) ke sabhi uploaded documents—PO aur signed GRN (delivery receipt)—verified hain.`;

  const secondSentence = `Maine verified details ke saath follow-up message taiyaar kar diya hai; kya main ise bhej doon? Haan, bhej do ya Cancel bolein.`;

  return {
    matchStatus: 'matched',
    matchedInvoiceId: target.id,
    spokenReply: `${firstSentence} ${secondSentence}`,
    evidenceChecklist: checklist,
    delayRisk,
    delayRiskReason,
    followUpDraft,
  };
}

/**
 * Builds real WhatsApp wa.me dispatch URL with optional phone number and verified message.
 */
export function buildWhatsAppUrl(phone: string | undefined, message: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  const encodedText = encodeURIComponent(message);
  if (digits.length >= 10) {
    const normalizedPhone = digits.length === 10 ? `91${digits}` : digits;
    return `https://wa.me/${normalizedPhone}?text=${encodedText}`;
  }
  return `https://wa.me/?text=${encodedText}`;
}

/**
 * Builds real mailto: dispatch URL with optional buyer email, invoice subject, and verified message.
 */
export function buildMailtoUrl(params: {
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
