import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NOISE_ERROR_REPLY,
  MISSING_FIELD_LABEL,
  formatExtractedField,
  formatGrnStatus,
  evaluateSpeechClarity,
  classifyVoiceConfirmation,
  buildEvidenceChecklistFromCase,
  computeDelayRisk,
  runLocalCrossDocumentInvestigation,
  buildWhatsAppUrl,
  buildMailtoUrl,
} from './paymentRescueLogic';
import { InvoiceCase } from '../types/paymentRescue';

const sampleCaseDiscrepancy: InvoiceCase = {
  id: 'case-1',
  buyerName: 'Bharat Auto Components Ltd',
  invoiceNumber: 'INV-2026-884',
  amount: '₹3,45,000',
  dueDate: '2026-10-01',
  poNumberOnInvoice: 'PO-9921-A',
  poNumberOnOrder: 'PO-9921-B',
  grnPresentAndSigned: null,
  buyerCommunications: ['Accounts team held payment due to PO mismatch and missing GRN copy'],
  buyerPhone: '9876543210',
  buyerEmail: 'ap@bharatauto.example.com',
  status: 'Discrepancy Found',
  extractedEvidenceNotes: 'Invoice cites PO-9921-A while Purchase Order shows PO-9921-B. Signed GRN not uploaded.',
  uploadedDocuments: [],
  createdAt: '2026-11-10T10:00:00.000Z',
  updatedAt: '2026-11-10T10:00:00.000Z',
};

test('formatExtractedField explicitly marks null or empty values as Not Uploaded / Missing', () => {
  assert.equal(formatExtractedField(null), MISSING_FIELD_LABEL);
  assert.equal(formatExtractedField(undefined), MISSING_FIELD_LABEL);
  assert.equal(formatExtractedField('   '), MISSING_FIELD_LABEL);
  assert.equal(formatExtractedField('PO-105'), 'PO-105');
  assert.equal(formatGrnStatus(null), MISSING_FIELD_LABEL);
});

test('evaluateSpeechClarity flags empty, clipped, or low-confidence factory noise with exact Hindi/Hinglish message', () => {
  const emptyCheck = evaluateSpeechClarity({ transcript: '   ' });
  assert.equal(emptyCheck.isClear, false);
  assert.equal(emptyCheck.errorSpeech, NOISE_ERROR_REPLY);

  const lowConfCheck = evaluateSpeechClarity({
    transcript: 'Bharat payment',
    confidence: 0.25,
  });
  assert.equal(lowConfCheck.isClear, false);
  assert.equal(lowConfCheck.errorSpeech, NOISE_ERROR_REPLY);

  const clearCheck = evaluateSpeechClarity({
    transcript: 'Bharat Auto ka payment kyun atka hai?',
    confidence: 0.91,
    durationMs: 2200,
  });
  assert.equal(clearCheck.isClear, true);
});

test('classifyVoiceConfirmation accurately detects affirmative and negative voice commands', () => {
  assert.equal(classifyVoiceConfirmation('Haan, bhej do'), 'confirm');
  assert.equal(classifyVoiceConfirmation('Haan'), 'confirm');
  assert.equal(classifyVoiceConfirmation('Send it now'), 'confirm');
  assert.equal(classifyVoiceConfirmation('Nahi, cancel karo'), 'cancel');
  assert.equal(classifyVoiceConfirmation('Cancel'), 'cancel');
});

test('buildEvidenceChecklistFromCase detects PO mismatch and missing GRN strictly from case fields', () => {
  const checklist = buildEvidenceChecklistFromCase(sampleCaseDiscrepancy);
  const poItem = checklist.find((item) => item.item.includes('Purchase Order'));
  const grnItem = checklist.find((item) => item.item.includes('Goods Receipt Note'));

  assert.ok(poItem);
  assert.equal(poItem.status, 'mismatch');
  assert.ok(poItem.detail.includes('PO-9921-A'));
  assert.ok(poItem.detail.includes('PO-9921-B'));

  assert.ok(grnItem);
  assert.equal(grnItem.status, 'missing');
});

test('computeDelayRisk flags High risk when overdue and document mismatch exists', () => {
  const risk = computeDelayRisk(
    sampleCaseDiscrepancy,
    new Date('2026-11-29T00:00:00.000Z')
  );
  assert.equal(risk.delayRisk, 'High');
  assert.ok(risk.overdueDays > 30);
});

test('runLocalCrossDocumentInvestigation handles matched, ambiguous, and no_records states', () => {
  const noRecordsRes = runLocalCrossDocumentInvestigation({
    userQuery: 'Bharat Auto ka payment check karo',
    selectedLanguage: 'Hinglish',
    savedInvoices: [],
  });
  assert.equal(noRecordsRes.matchStatus, 'no_records');

  const matchedRes = runLocalCrossDocumentInvestigation({
    userQuery: 'Bharat Auto ka payment kyun pending hai?',
    selectedLanguage: 'Hinglish',
    savedInvoices: [sampleCaseDiscrepancy],
  });
  assert.equal(matchedRes.matchStatus, 'matched');
  assert.equal(matchedRes.matchedInvoiceId, 'case-1');
  assert.ok(matchedRes.followUpDraft.includes('INV-2026-884'));

  const secondSameBuyer: InvoiceCase = {
    ...sampleCaseDiscrepancy,
    id: 'case-2',
    invoiceNumber: 'INV-2026-912',
    amount: '₹1,20,000',
  };
  const ambiguousRes = runLocalCrossDocumentInvestigation({
    userQuery: 'Bharat Auto ka payment status batao',
    selectedLanguage: 'Hinglish',
    savedInvoices: [sampleCaseDiscrepancy, secondSameBuyer],
  });
  assert.equal(ambiguousRes.matchStatus, 'ambiguous');
  assert.equal(ambiguousRes.followUpDraft, '');
  assert.deepEqual(ambiguousRes.ambiguousCandidateIds, ['case-1', 'case-2']);
});

test('buildWhatsAppUrl and buildMailtoUrl encode verified follow-up details properly', () => {
  const waUrl = buildWhatsAppUrl('9876543210', 'Invoice INV-2026-884 follow-up');
  assert.ok(waUrl.startsWith('https://wa.me/919876543210?text='));

  const mailUrl = buildMailtoUrl({
    email: 'ap@bharatauto.example.com',
    buyerName: 'Bharat Auto Components Ltd',
    invoiceNumber: 'INV-2026-884',
    message: 'Please release payment',
  });
  assert.ok(mailUrl.startsWith('mailto:ap@bharatauto.example.com?subject='));
});
