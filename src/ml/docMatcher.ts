import {
  EvidenceChecklistItem,
  InvestigationResponse,
  InvoiceCaseStatus,
  InvoiceRecord,
  LanguagePreset,
} from '../types/invoice';
import { computeWeightedPaymentRisk } from './riskScoring';

export const MISSING_DOC_LABEL = 'Not Uploaded / Missing';

/**
 * Explicitly formats nullable fields so missing documents are never hallucinated.
 */
export function displayNullableField(val: string | null | undefined): string {
  if (val === null || val === undefined) return MISSING_DOC_LABEL;
  const trimmed = String(val).trim();
  if (
    !trimmed ||
    trimmed.toLowerCase() === 'null' ||
    trimmed.toLowerCase() === 'n/a' ||
    trimmed.toLowerCase() === 'not uploaded / missing'
  ) {
    return MISSING_DOC_LABEL;
  }
  return trimmed;
}

export function displayGrnStatus(grnSigned: boolean | null | undefined): string {
  if (grnSigned === null || grnSigned === undefined) {
    return MISSING_DOC_LABEL;
  }
  return grnSigned
    ? 'Signed GRN Verified'
    : 'GRN Uploaded — Unsigned (Buyer Signature Missing)';
}

/**
 * Cross-checks Invoice vs Purchase Order vs Signed GRN vs Buyer Excuses
 * strictly from the saved InvoiceRecord in localStorage.
 */
export function matchInvoiceDocuments(
  record: InvoiceRecord
): EvidenceChecklistItem[] {
  const checklist: EvidenceChecklistItem[] = [];

  // 1. Tax Invoice Verification
  const hasInvoice =
    Boolean(record.invoiceNumber) &&
    record.invoiceNumber !== MISSING_DOC_LABEL;
  checklist.push({
    item: 'Tax Invoice & Amount Exposure',
    status: hasInvoice ? 'verified' : 'missing',
    detail: hasInvoice
      ? `Invoice ${record.invoiceNumber} for ${record.amountDisplay} (Due: ${displayNullableField(record.dueDate)}${record.daysOverdue > 0 ? ` · ${record.daysOverdue} days overdue` : ''})`
      : 'Tax Invoice PDF/Image is Not Uploaded / Missing.',
  });

  // 2. Purchase Order (PO) Cross-Document Match
  const poInv =
    record.poOnInvoice && record.poOnInvoice !== MISSING_DOC_LABEL
      ? record.poOnInvoice.trim()
      : null;
  const poOrd =
    record.poOnOrder && record.poOnOrder !== MISSING_DOC_LABEL
      ? record.poOnOrder.trim()
      : null;

  if (!poInv && !poOrd) {
    checklist.push({
      item: 'Purchase Order (PO) Cross-Check',
      status: 'missing',
      detail: 'Buyer Purchase Order is Not Uploaded / Missing (poOnOrder: null).',
    });
  } else if (poInv && !poOrd) {
    checklist.push({
      item: 'Buyer Purchase Order (PO) Document',
      status: 'missing',
      detail: `Invoice cites PO "${poInv}", but Buyer Purchase Order file is Not Uploaded / Missing (poOnOrder: null).`,
    });
  } else if (!poInv && poOrd) {
    checklist.push({
      item: 'Invoice PO Number Reference',
      status: 'mismatch',
      detail: `Purchase Order "${poOrd}" uploaded, but PO number is omitted on the Tax Invoice.`,
    });
  } else if (poInv && poOrd) {
    const matched = poInv.toLowerCase() === poOrd.toLowerCase();
    checklist.push({
      item: 'Purchase Order (PO) Cross-Check',
      status: matched ? 'verified' : 'mismatch',
      detail: matched
        ? `PO number "${poInv}" matches across Tax Invoice and Buyer Purchase Order.`
        : `PO Mismatch: Tax Invoice states "${poInv}" while Buyer Purchase Order states "${poOrd}".`,
    });
  }

  // 3. Goods Receipt Note (Signed GRN / Delivery Challan)
  if (record.grnSigned === null || record.grnSigned === undefined) {
    checklist.push({
      item: 'Goods Receipt Note (Signed GRN / Delivery Challan)',
      status: 'missing',
      detail: 'Signed GRN or Delivery Receipt is Not Uploaded / Missing (grnSigned: null).',
    });
  } else if (record.grnSigned === false) {
    checklist.push({
      item: 'Goods Receipt Note (GRN Receiving Signature)',
      status: 'mismatch',
      detail: 'GRN / Challan uploaded, but buyer receiving signature/stamp is missing (grnSigned: false).',
    });
  } else {
    checklist.push({
      item: 'Goods Receipt Note (Signed GRN)',
      status: 'verified',
      detail: 'Signed GRN / Delivery Challan is uploaded and verified (grnSigned: true).',
    });
  }

  // 4. Buyer Communications & Call Audio Excuse Log
  if (
    record.buyerExcuse ||
    (record.buyerCommunications && record.buyerCommunications.length > 0)
  ) {
    const excuseText =
      record.buyerExcuse || record.buyerCommunications[0] || '';
    const promisedNote = record.promisedPaymentDate
      ? ` · Promised Date: ${record.promisedPaymentDate}`
      : '';
    checklist.push({
      item: 'Buyer Communication & Call Excuse Audit',
      status: 'verified',
      detail: `Recorded Buyer Excuse: "${excuseText.slice(0, 110)}"${promisedNote}`,
    });
  } else {
    checklist.push({
      item: 'Buyer WhatsApp / Email / Call Excuse Log',
      status: 'missing',
      detail: 'No buyer message or call recording uploaded yet (buyerExcuse: null).',
    });
  }

  return checklist;
}

/**
 * Derives the case status from its document match state.
 */
export function deriveCaseStatus(record: Partial<InvoiceRecord>): InvoiceCaseStatus {
  if (record.status === 'Follow-up Sent') return 'Follow-up Sent';
  if (record.status === 'Resolved') return 'Resolved';

  const poInv =
    record.poOnInvoice && record.poOnInvoice !== MISSING_DOC_LABEL
      ? record.poOnInvoice.trim()
      : null;
  const poOrd =
    record.poOnOrder && record.poOnOrder !== MISSING_DOC_LABEL
      ? record.poOnOrder.trim()
      : null;

  if ((poInv && poOrd && poInv.toLowerCase() !== poOrd.toLowerCase()) || record.grnSigned === false) {
    return 'Discrepancy Found';
  }
  if (!poOrd || record.grnSigned === null || record.grnSigned === undefined) {
    return 'Missing Documents';
  }
  return 'Pending Review';
}

/**
 * Drafts an evidence-backed WhatsApp/Email follow-up message citing strictly verified facts.
 */
export function buildVerifiedFollowUpMessage(record: InvoiceRecord): string {
  const buyer = record.buyerName || 'Accounts Payable Team';
  const invNo = displayNullableField(record.invoiceNumber);
  const amount = record.amountDisplay || MISSING_DOC_LABEL;
  const due = displayNullableField(record.dueDate);

  const poInv =
    record.poOnInvoice && record.poOnInvoice !== MISSING_DOC_LABEL
      ? record.poOnInvoice.trim()
      : null;
  const poOrd =
    record.poOnOrder && record.poOnOrder !== MISSING_DOC_LABEL
      ? record.poOnOrder.trim()
      : null;

  const lines: string[] = [
    `Dear ${buyer} Accounts Team,`,
    '',
    `Greetings. We are following up regarding payment release for Tax Invoice ${invNo} amounting to ${amount} (Due Date: ${due}${record.daysOverdue > 0 ? `, ${record.daysOverdue} days overdue` : ''}).`,
  ];

  if (poInv && poOrd && poInv.toLowerCase() === poOrd.toLowerCase()) {
    lines.push(`• Verified Purchase Order Reference: ${poInv}`);
  } else if (poInv && poOrd && poInv.toLowerCase() !== poOrd.toLowerCase()) {
    lines.push(
      `• PO Number Clarification: Our Tax Invoice ${invNo} references PO "${poInv}", which corresponds to your Purchase Order "${poOrd}". Kindly map this invoice against PO "${poOrd}" for payment approval.`
    );
  } else if (poInv) {
    lines.push(`• Purchase Order Reference on Invoice: ${poInv}`);
  } else if (poOrd) {
    lines.push(`• Purchase Order Reference: ${poOrd}`);
  }

  if (record.grnSigned === true) {
    lines.push(
      `• Delivery / GRN Verification: Signed Goods Receipt Note (GRN) is verified and on file.`
    );
  } else if (record.grnSigned === false) {
    lines.push(
      `• Delivery / GRN Status: Material has been delivered per Delivery Challan/GRN; kindly confirm receiving desk signature entry in your system.`
    );
  }

  if (record.buyerExcuse) {
    lines.push(
      `• Reference to Buyer Update: "${record.buyerExcuse}"${record.promisedPaymentDate ? ` (Promised Payment Date: ${record.promisedPaymentDate})` : ''}`
    );
  } else if (record.buyerCommunications && record.buyerCommunications.length > 0) {
    lines.push(
      `• Reference to Communication: "${record.buyerCommunications[0].slice(0, 120)}"`
    );
  }

  lines.push(
    '',
    'Kindly share the expected NEFT/RTGS UTR release date or let us know if any additional document is required.',
    '',
    'Thank you,',
    'MSME Accounts & Billing Desk'
  );

  return lines.join('\n');
}

/**
 * Matches a spoken or typed user query against saved localStorage records and
 * executes the ML risk engine + document matcher.
 */
export function investigateSavedRecords(params: {
  userQuery: string;
  selectedLanguage: LanguagePreset;
  savedRecords: InvoiceRecord[];
}): InvestigationResponse {
  const { userQuery, savedRecords } = params;

  if (!savedRecords || savedRecords.length === 0) {
    return {
      matchStatus: 'no_records',
      matchedInvoiceId: null,
      spokenReply:
        'Abhi localStorage mein koi invoice record sync nahi hai. Kripya pehle Sync Real Docs button se apna invoice, PO, ya GRN upload karein.',
      evidenceChecklist: [],
      delayRisk: 'Low',
      riskScore: 0,
      delayRiskReason: 'No invoice records uploaded yet.',
      exactEvidenceGaps: [],
      followUpDraft: '',
    };
  }

  const queryLower = userQuery.toLowerCase();
  const queryTokens = queryLower
    .replace(/[^a-z0-9\u0900-\u097F\u0B00-\u0B7F]+/gi, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  const scored = savedRecords.map((rec) => {
    let score = 0;
    const buyerLower = (rec.buyerName || '').toLowerCase();
    const invLower = (rec.invoiceNumber || '').toLowerCase();
    const poInvLower = (rec.poOnInvoice || '').toLowerCase();
    const poOrdLower = (rec.poOnOrder || '').toLowerCase();

    if (invLower && queryLower.includes(invLower)) score += 12;
    if (buyerLower && queryLower.includes(buyerLower)) score += 7;

    const buyerWords = buyerLower
      .split(/\s+/)
      .filter(
        (w) =>
          w.length >= 2 &&
          !['pvt', 'ltd', 'limited', 'private', 'co', 'inc', 'india'].includes(w)
      );

    for (const bw of buyerWords) {
      if (queryTokens.includes(bw) || queryLower.includes(bw)) {
        score += 4;
      }
    }

    if (poInvLower && queryLower.includes(poInvLower)) score += 5;
    if (poOrdLower && queryLower.includes(poOrdLower)) score += 5;

    return { rec, score };
  });

  const matching = scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);

  if (matching.length === 0 && savedRecords.length === 1) {
    matching.push({ rec: savedRecords[0], score: 1 });
  }

  if (matching.length === 0) {
    const knownBuyers = Array.from(
      new Set(savedRecords.map((r) => r.buyerName))
    ).join(', ');
    return {
      matchStatus: 'not_found',
      matchedInvoiceId: null,
      spokenReply: `Is buyer naam ka koi uploaded invoice nahi mila. Aapke synced records mein ${knownBuyers} मौजूद hain. Kripya sahi buyer ya invoice number bolein.`,
      evidenceChecklist: [],
      delayRisk: 'Low',
      riskScore: 0,
      delayRiskReason: 'No matching buyer record found in localStorage.',
      exactEvidenceGaps: [],
      followUpDraft: '',
    };
  }

  const topScore = matching[0].score;
  const tiedTop = matching.filter((m) => m.score === topScore);

  if (tiedTop.length > 1) {
    const listText = tiedTop
      .map((m) => `Invoice ${m.rec.invoiceNumber} (${m.rec.amountDisplay})`)
      .join(' aur ');
    return {
      matchStatus: 'ambiguous',
      matchedInvoiceId: null,
      ambiguousCandidateIds: tiedTop.map((m) => m.rec.id),
      spokenReply: `${tiedTop[0].rec.buyerName} ke ${tiedTop.length} invoices synced hain: ${listText}. Kripya batayein kis invoice number ki jaanch karni hai?`,
      evidenceChecklist: [],
      delayRisk: 'Medium',
      riskScore: 50,
      delayRiskReason: `Multiple uploaded invoices (${tiedTop.length}) match the spoken buyer name.`,
      exactEvidenceGaps: [],
      followUpDraft: '',
    };
  }

  const target = matching[0].rec;
  const checklist = matchInvoiceDocuments(target);
  const riskAssessment = computeWeightedPaymentRisk(target);
  const followUpDraft = buildVerifiedFollowUpMessage(target);

  const poInv =
    target.poOnInvoice && target.poOnInvoice !== MISSING_DOC_LABEL
      ? target.poOnInvoice
      : null;
  const poOrd =
    target.poOnOrder && target.poOnOrder !== MISSING_DOC_LABEL
      ? target.poOnOrder
      : null;

  const gapsSpoken: string[] = [];
  if (poInv && poOrd && poInv.toLowerCase() !== poOrd.toLowerCase()) {
    gapsSpoken.push(
      `Invoice par PO number ${poInv} hai jabki Buyer Purchase Order par ${poOrd} likha hai`
    );
  } else if (!poOrd) {
    gapsSpoken.push(`Buyer Purchase Order abhi upload nahi hua hai`);
  }

  if (target.grnSigned === null || target.grnSigned === undefined) {
    gapsSpoken.push(
      `Signed GRN yaani Goods Receipt Note (delivery receipt) missing hai`
    );
  } else if (target.grnSigned === false) {
    gapsSpoken.push(
      `GRN yaani Goods Receipt Note par buyer ka receiving signature missing hai`
    );
  }

  const sentence1 =
    gapsSpoken.length > 0
      ? `${target.buyerName} ke Invoice ${target.invoiceNumber} (${target.amountDisplay}) ka ML Delay Risk ${riskAssessment.delayRisk} (${riskAssessment.riskScore}/100) hai kyunki ${gapsSpoken.join(' aur ')}.`
      : `${target.buyerName} ke Invoice ${target.invoiceNumber} (${target.amountDisplay}) ke sabhi documents—PO aur signed GRN (delivery receipt)—verified hain (Risk Score: ${riskAssessment.riskScore}/100).`;

  const sentence2 = `Maine verified facts ke saath follow-up message taiyaar kar diya hai; kya main ise bhej doon? Haan, bhej do ya Cancel bolein.`;

  return {
    matchStatus: 'matched',
    matchedInvoiceId: target.id,
    spokenReply: `${sentence1} ${sentence2}`,
    evidenceChecklist: checklist,
    delayRisk: riskAssessment.delayRisk,
    riskScore: riskAssessment.riskScore,
    delayRiskReason: riskAssessment.riskReason,
    exactEvidenceGaps: riskAssessment.exactEvidenceGaps,
    followUpDraft,
  };
}
