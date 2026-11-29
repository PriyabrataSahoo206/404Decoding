import {
  DelayRiskLevel,
  InvoiceRecord,
  RiskFeatureBreakdown,
  RiskScoreAssessment,
} from '../types/invoice';

/**
 * Parses a currency string (e.g. "₹4,75,000" or "2.5 lakh") into a numeric INR amount.
 */
export function parseAmountToNumber(
  rawAmount: string | number | null | undefined
): number | null {
  if (typeof rawAmount === 'number') {
    return Number.isFinite(rawAmount) ? rawAmount : null;
  }
  if (!rawAmount) return null;
  const trimmed = String(rawAmount).trim().toLowerCase();
  if (
    !trimmed ||
    trimmed === 'null' ||
    trimmed === 'not uploaded / missing' ||
    trimmed === 'missing'
  ) {
    return null;
  }

  // Handle "lakh" / "crore" notation
  const numMatch = trimmed.replace(/,/g, '').match(/(\d+(\.\d+)?)/);
  if (!numMatch) return null;
  const baseVal = parseFloat(numMatch[1]);
  if (!Number.isFinite(baseVal)) return null;

  if (trimmed.includes('crore') || trimmed.includes('cr')) {
    return Math.round(baseVal * 10000000);
  }
  if (trimmed.includes('lakh') || trimmed.includes('lac')) {
    return Math.round(baseVal * 100000);
  }
  return Math.round(baseVal);
}

/**
 * Calculates days overdue from a YYYY-MM-DD due date string relative to referenceDate.
 */
export function calculateDaysOverdue(
  dueDate: string | null | undefined,
  referenceDate: Date = new Date()
): number {
  if (!dueDate) return 0;
  const trimmed = dueDate.trim();
  if (
    !trimmed ||
    trimmed.toLowerCase() === 'not uploaded / missing' ||
    trimmed.toLowerCase() === 'null'
  ) {
    return 0;
  }
  const parsedMs = Date.parse(trimmed);
  if (Number.isNaN(parsedMs)) return 0;

  const diffMs = referenceDate.getTime() - parsedMs;
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

/**
 * Evaluates buyer excuse text sentiment and friction level (0 to 10 points).
 */
export function scoreBuyerExcuseSentiment(
  excuse: string | null | undefined,
  communications: string[] = []
): { points: number; label: 'high_friction' | 'moderate_delay' | 'none' } {
  const combined = [excuse || '', ...communications]
    .join(' ')
    .toLowerCase()
    .trim();

  if (!combined) {
    return { points: 0, label: 'none' };
  }

  const highFrictionTerms = [
    'mismatch',
    'dispute',
    'hold',
    'held',
    'rejected',
    'missing',
    'unsigned',
    'quality',
    'shortage',
    'damaged',
    'audit',
    'not received',
    'nahi mila',
    'galat',
    'atke',
    'atka',
  ];

  for (const term of highFrictionTerms) {
    if (combined.includes(term)) {
      return { points: 10, label: 'high_friction' };
    }
  }

  const moderateTerms = [
    'approval',
    'pending',
    'next week',
    'director',
    'cashflow',
    'cash flow',
    'agale hafte',
    'tally',
    'erp',
    'processing',
  ];

  for (const term of moderateTerms) {
    if (combined.includes(term)) {
      return { points: 6, label: 'moderate_delay' };
    }
  }

  return { points: 3, label: 'moderate_delay' };
}

/**
 * Weighted ML-Style Payment Delay Risk Engine (0 - 100 score).
 * Combines:
 * 1. Overdue days (0 - 30 pts)
 * 2. Invoice amount exposure (0 - 15 pts)
 * 3. PO mismatch severity (0 - 25 pts)
 * 4. Missing or unsigned GRN (0 - 20 pts)
 * 5. Buyer excuse sentiment (0 - 10 pts)
 */
export function computeWeightedPaymentRisk(
  record: Partial<InvoiceRecord>,
  referenceDate: Date = new Date()
): RiskScoreAssessment {
  const daysOverdue =
    typeof record.daysOverdue === 'number' && record.daysOverdue > 0
      ? record.daysOverdue
      : calculateDaysOverdue(record.dueDate, referenceDate);

  // 1. Overdue days score (max 30)
  const overdueDaysPoints = Math.min(30, Math.round(daysOverdue * 0.75));

  // 2. Amount exposure score (max 15)
  const numericAmount =
    record.amount ?? parseAmountToNumber(record.amountDisplay);
  let amountExposurePoints = 0;
  if (numericAmount !== null) {
    if (numericAmount >= 500000) amountExposurePoints = 15;
    else if (numericAmount >= 200000) amountExposurePoints = 11;
    else if (numericAmount >= 50000) amountExposurePoints = 7;
    else if (numericAmount > 0) amountExposurePoints = 4;
  }

  // 3. PO mismatch severity (max 25)
  const poInv =
    record.poOnInvoice &&
    record.poOnInvoice.toLowerCase() !== 'not uploaded / missing'
      ? record.poOnInvoice.trim()
      : null;
  const poOrd =
    record.poOnOrder &&
    record.poOnOrder.toLowerCase() !== 'not uploaded / missing'
      ? record.poOnOrder.trim()
      : null;

  let poMismatchPoints = 0;
  const exactEvidenceGaps: string[] = [];

  if (poInv && poOrd) {
    if (poInv.toLowerCase() !== poOrd.toLowerCase()) {
      poMismatchPoints = 25;
      exactEvidenceGaps.push(
        `PO Number Mismatch: Tax Invoice cites "${poInv}" vs Buyer Purchase Order "${poOrd}"`
      );
    }
  } else if (poInv && !poOrd) {
    poMismatchPoints = 14;
    exactEvidenceGaps.push(
      `Buyer Purchase Order (PO) document not uploaded to verify PO "${poInv}"`
    );
  } else if (!poInv && poOrd) {
    poMismatchPoints = 18;
    exactEvidenceGaps.push(
      `Purchase Order "${poOrd}" uploaded, but PO reference is missing on Tax Invoice`
    );
  } else {
    poMismatchPoints = 14;
    exactEvidenceGaps.push('Purchase Order (PO) document is Not Uploaded / Missing');
  }

  // 4. Missing or Unsigned Signed GRN (max 20)
  let grnMissingPoints = 0;
  if (record.grnSigned === false) {
    grnMissingPoints = 20;
    exactEvidenceGaps.push(
      'Delivery Challan / GRN is unsigned (buyer receiving signature or stamp missing)'
    );
  } else if (record.grnSigned === null || record.grnSigned === undefined) {
    grnMissingPoints = 16;
    exactEvidenceGaps.push(
      'Signed Goods Receipt Note (GRN / Delivery Receipt) is Not Uploaded / Missing'
    );
  }

  // 5. Buyer excuse sentiment (max 10)
  const excuseEval = scoreBuyerExcuseSentiment(
    record.buyerExcuse,
    record.buyerCommunications
  );
  const excuseSentimentPoints = excuseEval.points;
  if (record.buyerExcuse) {
    exactEvidenceGaps.push(`Buyer Excuse Logged: "${record.buyerExcuse}"`);
  }

  const rawScore =
    overdueDaysPoints +
    amountExposurePoints +
    poMismatchPoints +
    grnMissingPoints +
    excuseSentimentPoints;

  const riskScore = Math.max(0, Math.min(100, rawScore));

  let delayRisk: DelayRiskLevel = 'Low';
  if (riskScore >= 60 || poMismatchPoints === 25 || record.grnSigned === false) {
    delayRisk = 'High';
  } else if (riskScore >= 30 || exactEvidenceGaps.length > 0 || daysOverdue > 0) {
    delayRisk = 'Medium';
  }

  const reasonParts: string[] = [];
  if (daysOverdue > 0) reasonParts.push(`${daysOverdue}d overdue`);
  if (poMismatchPoints === 25) reasonParts.push('PO number mismatch');
  else if (poMismatchPoints > 0) reasonParts.push('PO doc gap');
  if (record.grnSigned === false) reasonParts.push('unsigned GRN');
  else if (record.grnSigned === null || record.grnSigned === undefined)
    reasonParts.push('missing signed GRN');
  if (excuseSentimentPoints >= 6) reasonParts.push('buyer payment hold excuse');

  const riskReason =
    reasonParts.length > 0
      ? `ML Risk Score ${riskScore}/100 (${delayRisk}): Driven by ${reasonParts.join(', ')}.`
      : `ML Risk Score ${riskScore}/100 (${delayRisk}): Invoice, PO, and signed GRN verified with zero discrepancies.`;

  const featureBreakdown: RiskFeatureBreakdown = {
    overdueDaysPoints,
    amountExposurePoints,
    poMismatchPoints,
    grnMissingPoints,
    excuseSentimentPoints,
  };

  return {
    delayRisk,
    riskScore,
    riskReason,
    exactEvidenceGaps,
    featureBreakdown,
  };
}
