import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDaysOverdue,
  computeWeightedPaymentRisk,
  parseAmountToNumber,
  scoreBuyerExcuseSentiment,
} from './riskScoring';
import {
  displayGrnStatus,
  displayNullableField,
  investigateSavedRecords,
  matchInvoiceDocuments,
  MISSING_DOC_LABEL,
} from './docMatcher';
import {
  CONFIDENCE_THRESHOLD,
  evaluateVadAndConfidence,
  NOISE_RETRY_SPEECH,
} from '../voice/vadNoiseGuard';
import {
  createMailtoDispatchUrl,
  createWhatsAppDispatchUrl,
  parseVoiceConfirmationIntent,
} from '../voice/voiceAgent';
import { InvoiceRecord } from '../types/invoice';

const highRiskRecord: InvoiceRecord = {
  id: 'rec-101',
  buyerName: 'Kalinga Steel & Engineering Ltd',
  invoiceNumber: 'INV-2026-409',
  amount: 475000,
  amountDisplay: '₹4,75,000',
  dueDate: '2026-10-05',
  daysOverdue: 55,
  poOnInvoice: 'PO-8810-OLD',
  poOnOrder: 'PO-8810-REV2',
  grnSigned: null,
  buyerExcuse: 'Payment on hold due to PO mismatch and missing GRN copy',
  promisedPaymentDate: '2026-12-05',
  buyerCommunications: ['Payment on hold due to PO mismatch and missing GRN copy'],
  buyerPhone: '9876543210',
  buyerEmail: 'ap@kalingasteel.in',
  status: 'Discrepancy Found',
  extractedEvidenceNotes: 'PO mismatch and missing signed GRN.',
  riskScore: 92,
  delayRisk: 'High',
  riskReason: 'High risk',
  evidenceGaps: [],
  uploadedFiles: [],
  createdAt: '2026-11-15T00:00:00.000Z',
  updatedAt: '2026-11-15T00:00:00.000Z',
};

test('parseAmountToNumber parses INR formatting, lakhs, and null safely', () => {
  assert.equal(parseAmountToNumber('₹4,75,000'), 475000);
  assert.equal(parseAmountToNumber('2.5 lakh'), 250000);
  assert.equal(parseAmountToNumber(null), null);
  assert.equal(parseAmountToNumber('Not Uploaded / Missing'), null);
});

test('computeWeightedPaymentRisk calculates 0-100 ML risk score and feature breakdown', () => {
  const assessment = computeWeightedPaymentRisk(
    highRiskRecord,
    new Date('2026-11-29T00:00:00.000Z')
  );
  assert.equal(assessment.delayRisk, 'High');
  assert.ok(assessment.riskScore >= 75 && assessment.riskScore <= 100);
  assert.equal(assessment.featureBreakdown.poMismatchPoints, 25);
  assert.equal(assessment.featureBreakdown.grnMissingPoints, 16);
  assert.equal(assessment.featureBreakdown.excuseSentimentPoints, 10);
  assert.ok(assessment.exactEvidenceGaps.length >= 2);
});

test('scoreBuyerExcuseSentiment distinguishes high friction vs moderate delay excuses', () => {
  const high = scoreBuyerExcuseSentiment('Payment on hold due to PO mismatch');
  assert.equal(high.points, 10);
  assert.equal(high.label, 'high_friction');

  const mod = scoreBuyerExcuseSentiment('Director approval pending till next week');
  assert.equal(mod.points, 6);
  assert.equal(mod.label, 'moderate_delay');
});

test('matchInvoiceDocuments marks missing fields as Not Uploaded / Missing and detects PO mismatch', () => {
  assert.equal(displayNullableField(null), MISSING_DOC_LABEL);
  assert.equal(displayGrnStatus(null), MISSING_DOC_LABEL);

  const checklist = matchInvoiceDocuments(highRiskRecord);
  const poItem = checklist.find((c) => c.item.includes('Purchase Order'));
  const grnItem = checklist.find((c) => c.item.includes('Goods Receipt Note'));

  assert.ok(poItem);
  assert.equal(poItem.status, 'mismatch');
  assert.ok(grnItem);
  assert.equal(grnItem.status, 'missing');
});

test('evaluateVadAndConfidence enforces confidence < 0.75 threshold and clipped audio checks', () => {
  assert.equal(CONFIDENCE_THRESHOLD, 0.75);

  const lowConf = evaluateVadAndConfidence({
    transcript: 'Kalinga Steel payment',
    confidence: 0.62,
    durationMs: 1800,
  });
  assert.equal(lowConf.isClear, false);
  assert.equal(lowConf.reason, 'low_confidence');
  assert.equal(lowConf.retrySpeech, NOISE_RETRY_SPEECH);

  const highConf = evaluateVadAndConfidence({
    transcript: 'Kalinga Steel ka payment kyun pending hai?',
    confidence: 0.89,
    durationMs: 2200,
  });
  assert.equal(highConf.isClear, true);
});

test('investigateSavedRecords returns matched, ambiguous, and no_records accurately', () => {
  const emptyRes = investigateSavedRecords({
    userQuery: 'Kalinga Steel',
    selectedLanguage: 'Hinglish',
    savedRecords: [],
  });
  assert.equal(emptyRes.matchStatus, 'no_records');

  const singleRes = investigateSavedRecords({
    userQuery: 'Kalinga Steel ka payment check karo',
    selectedLanguage: 'Hinglish',
    savedRecords: [highRiskRecord],
  });
  assert.equal(singleRes.matchStatus, 'matched');
  assert.equal(singleRes.matchedInvoiceId, 'rec-101');
  assert.ok(singleRes.riskScore >= 75);

  const duplicateBuyer: InvoiceRecord = {
    ...highRiskRecord,
    id: 'rec-102',
    invoiceNumber: 'INV-2026-515',
    amountDisplay: '₹1,80,000',
  };
  const ambigRes = investigateSavedRecords({
    userQuery: 'Kalinga Steel payment issue',
    selectedLanguage: 'Hinglish',
    savedRecords: [highRiskRecord, duplicateBuyer],
  });
  assert.equal(ambigRes.matchStatus, 'ambiguous');
  assert.equal(ambigRes.followUpDraft, '');
});

test('parseVoiceConfirmationIntent and dispatch URL builders work reliably', () => {
  assert.equal(parseVoiceConfirmationIntent('Haan, bhej do'), 'confirm');
  assert.equal(parseVoiceConfirmationIntent('Send it'), 'confirm');
  assert.equal(parseVoiceConfirmationIntent('Nahi, cancel'), 'cancel');
  assert.ok(
    createWhatsAppDispatchUrl('9876543210', 'Test').startsWith(
      'https://wa.me/919876543210?text='
    )
  );
  assert.ok(
    createMailtoDispatchUrl({
      email: 'ap@kalingasteel.in',
      buyerName: 'Kalinga Steel',
      invoiceNumber: 'INV-2026-409',
      message: 'Hello',
    }).startsWith('mailto:ap@kalingasteel.in?subject=')
  );
  assert.ok(
    calculateDaysOverdue('2026-10-05', new Date('2026-11-29T00:00:00.000Z')) >=
      50
  );
});
