import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is missing or not configured. Please check the Settings > Secrets panel in Google AI Studio.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(error: unknown, fallbackMsg: string): string {
  const raw =
    error instanceof Error ? error.message : String(error || fallbackMsg);
  try {
    if (raw.trim().startsWith('{')) {
      const parsed = JSON.parse(raw);
      if (parsed?.error?.message) {
        return String(parsed.error.message);
      }
    }
  } catch {
    // ignore JSON parse failure
  }
  return raw || fallbackMsg;
}

async function generateWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const modelsToTry =
    params.model === 'gemini-4-hydrogen'
      ? ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']
      : [params.model];

  let lastError: unknown;
  for (let i = 0; i < modelsToTry.length; i++) {
    const modelName = modelsToTry[i];
    try {
      const configWithFastThinking =
        modelName === 'gemini-4-hydrogen' && params.config
          ? {
              ...params.config,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            }
          : params.config;
      return await ai.models.generateContent({
        ...params,
        model: modelName,
        config: configWithFastThinking,
      });
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand') ||
        msg.includes('overloaded');
      if (!isTransient || i === modelsToTry.length - 1) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '35mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const hasKey = Boolean(
      process.env.GEMINI_API_KEY &&
        process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    res.json({ status: 'ok', geminiConfigured: hasKey });
  });

  /**
   * 1. Multimodal Document & Communication Extraction Endpoint
   */
  app.post('/api/gemini/extract-record', async (req: Request, res: Response) => {
    try {
      const {
        files = [],
        buyerCommunicationText = '',
        existingCase = null,
      } = req.body as {
        files?: Array<{
          fileName: string;
          category: string;
          mimeType: string;
          base64Data: string;
        }>;
        buyerCommunicationText?: string;
        existingCase?: Record<string, unknown> | null;
      };

      const ai = getGenAIClient();

      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [];

      for (const file of files) {
        parts.push({
          text: `Uploaded Document File: "${file.fileName}" (User-tagged category: ${file.category})`,
        });
        parts.push({
          inlineData: {
            mimeType: file.mimeType || 'application/pdf',
            data: file.base64Data,
          },
        });
      }

      if (buyerCommunicationText && buyerCommunicationText.trim()) {
        parts.push({
          text: `Pasted Buyer WhatsApp / Email Communication:\n"""\n${buyerCommunicationText.trim()}\n"""`,
        });
      }

      if (existingCase) {
        parts.push({
          text: `Existing Invoice Case in localStorage to merge/update with newly uploaded documents:\n${JSON.stringify(
            existingCase,
            null,
            2
          )}`,
        });
      }

      parts.push({
        text: `Extract structured B2B payment recovery case fields from the provided real documents and communications.
CRITICAL RULES:
1. NEVER invent, guess, or hallucinate missing fields.
2. If a field or document was not provided in the uploaded files (or existingCase), return "Not Uploaded / Missing".
3. Specifically:
   - If no Purchase Order document was uploaded (and existingCase has no poOnOrder/poNumberOnOrder), set poNumberOnOrder to "Not Uploaded / Missing".
   - If no Goods Receipt Note (GRN) or Delivery Challan/Receipt was uploaded (and existingCase has no grnSigned/grnPresentAndSigned), set grnStatus to "missing".
   - If a GRN/Delivery Receipt is uploaded, inspect carefully whether a buyer receiving signature/stamp is present ("signed") or absent ("unsigned").
4. Capture any PO number printed on the Tax Invoice in poNumberOnInvoice, and any PO number printed on the Purchase Order in poNumberOnOrder so discrepancies between them can be audited.
5. Extract any stated buyer excuse in buyerExcuse and any promised payment date in promisedPaymentDate (or "Not Uploaded / Missing" if none).`,
      });

      const response = await generateWithRetry(ai, {
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction:
            'You are a strict forensic B2B document extractor for Indian MSMEs. Extract only factual data present in the uploaded invoices, purchase orders, GRNs/delivery challans, and buyer messages. Never fabricate missing document numbers.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              buyerName: { type: Type.STRING },
              invoiceNumber: { type: Type.STRING },
              amount: { type: Type.STRING },
              dueDate: { type: Type.STRING },
              poNumberOnInvoice: { type: Type.STRING },
              poNumberOnOrder: { type: Type.STRING },
              grnStatus: {
                type: Type.STRING,
                description: 'Must be one of: "signed", "unsigned", or "missing".',
              },
              buyerExcuse: {
                type: Type.STRING,
                description:
                  'Buyer payment delay reason/excuse if stated in messages or call notes, else "Not Uploaded / Missing".',
              },
              promisedPaymentDate: {
                type: Type.STRING,
                description:
                  'Promised payment release date if stated, else "Not Uploaded / Missing".',
              },
              extractedCommunications: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              extractedEvidenceNotes: { type: Type.STRING },
            },
            required: [
              'buyerName',
              'invoiceNumber',
              'amount',
              'dueDate',
              'poNumberOnInvoice',
              'poNumberOnOrder',
              'grnStatus',
              'buyerExcuse',
              'promisedPaymentDate',
              'extractedCommunications',
              'extractedEvidenceNotes',
            ],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (error: unknown) {
      const message = formatGeminiError(
        error,
        'Failed to extract document record via Gemini.'
      );
      console.error('Error in /api/gemini/extract-record:', message);
      res.status(500).json({ error: message });
    }
  });

  /**
   * 2. Buyer Call-Recording / Voice-Note Excuse & Promised Date Analyzer
   */
  app.post('/api/gemini/analyze-call', async (req: Request, res: Response) => {
    try {
      const {
        audioBase64,
        mimeType = 'audio/webm',
        callNotesText = '',
        buyerName = '',
        language = 'Hinglish',
      } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        callNotesText?: string;
        buyerName?: string;
        language?: string;
      };

      const ai = getGenAIClient();

      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [];

      if (audioBase64) {
        parts.push({
          inlineData: {
            mimeType,
            data: audioBase64,
          },
        });
      }

      if (callNotesText && callNotesText.trim()) {
        parts.push({
          text: `Buyer Call / Voice Note Transcript or Notes:\n"""\n${callNotesText.trim()}\n"""`,
        });
      }

      parts.push({
        text: `Analyze this buyer payment follow-up call recording or voice note (Buyer: ${buyerName || 'Unknown'}, Language: ${language}).
Extract strictly:
1. transcript: Verbatim or accurate transcription of what was said.
2. buyerExcuse: Exact reason or excuse given by the buyer for holding or delaying payment (e.g., PO mismatch, missing GRN signature, quality check, cashflow/approval pending), or "Not Stated" if none.
3. promisedPaymentDate: Any specific promised payment date or timeframe mentioned (e.g., "2026-12-05" or "Next Friday"), or "Not Stated" if none.
4. excuseSentiment: One of "high_friction", "moderate_delay", "cooperative", or "unclear".
5. summaryNotes: 1-sentence factual summary for the MSME recovery audit log.`,
      });

      const response = await generateWithRetry(ai, {
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction:
            'You are a forensic B2B call analyzer for Indian MSMEs. Extract only factual verbal excuses and promised dates from buyer follow-up calls without inventing details.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              transcript: { type: Type.STRING },
              buyerExcuse: { type: Type.STRING },
              promisedPaymentDate: { type: Type.STRING },
              excuseSentiment: {
                type: Type.STRING,
                description:
                  'One of: "high_friction", "moderate_delay", "cooperative", "unclear".',
              },
              summaryNotes: { type: Type.STRING },
            },
            required: [
              'transcript',
              'buyerExcuse',
              'promisedPaymentDate',
              'excuseSentiment',
              'summaryNotes',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({
        transcript: parsed.transcript || '',
        buyerExcuse:
          parsed.buyerExcuse && parsed.buyerExcuse !== 'Not Stated'
            ? parsed.buyerExcuse
            : null,
        promisedPaymentDate:
          parsed.promisedPaymentDate &&
          parsed.promisedPaymentDate !== 'Not Stated'
            ? parsed.promisedPaymentDate
            : null,
        excuseSentiment: parsed.excuseSentiment || 'moderate_delay',
        summaryNotes: parsed.summaryNotes || '',
      });
    } catch (error: unknown) {
      const message = formatGeminiError(
        error,
        'Failed to analyze buyer call audio via Gemini.'
      );
      console.error('Error in /api/gemini/analyze-call:', message);
      res.status(500).json({ error: message });
    }
  });

  /**
   * 3. Real Audio Transcription & Noise Check Endpoint
   */
  app.post(
    '/api/gemini/transcribe-audio',
    async (req: Request, res: Response) => {
      try {
        const {
          base64Audio,
          mimeType = 'audio/webm',
          selectedLanguage = 'Hinglish',
        } = req.body as {
          base64Audio: string;
          mimeType?: string;
          selectedLanguage?: string;
        };

        if (!base64Audio) {
          res.status(400).json({ error: 'No audio payload received.' });
          return;
        }

        const ai = getGenAIClient();

        const response = await ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: base64Audio,
                },
              },
              {
                text: `Transcribe this spoken audio accurately. The speaker is an Indian MSME business owner speaking in ${selectedLanguage} (often code-mixed Hindi-English, Odia, Marathi, or Indian English) about B2B buyers, invoices, payments, or voice confirmation ("Haan, bhej do", "Cancel", "Nahi"). Preserve trade terms accurately: GRN, PO, challan, GST, lakh, crore, pending, approval, invoice numbers, and buyer company names.
If the audio contains only background noise, silence, traffic/factory hum, or unintelligible clipped sound, return exactly "[UNCLEAR_NOISE]". Return ONLY the raw transcript text with no markdown or commentary.`,
              },
            ],
          },
        });

        const transcript = (response.text ?? '').trim();
        const isNoise =
          !transcript ||
          transcript.includes('[UNCLEAR_NOISE]') ||
          transcript.replace(/[^\p{L}\p{N}]/gu, '').length < 2;

        res.json({
          transcript: isNoise ? '' : transcript,
          confidence: isNoise ? 0.2 : 0.92,
          isNoise,
        });
      } catch (error: unknown) {
        const message = formatGeminiError(
          error,
          'Audio transcription failed.'
        );
        console.error('Error in /api/gemini/transcribe-audio:', message);
        res.status(500).json({ error: message });
      }
    }
  );

  /**
   * 4. Real Cross-Document Investigation via ML + Gemini
   */
  app.post('/api/gemini/investigate', async (req: Request, res: Response) => {
    try {
      const {
        userQuery,
        selectedLanguage = 'Hinglish',
        savedInvoicesFromLocalStorage = [],
      } = req.body as {
        userQuery: string;
        selectedLanguage: string;
        savedInvoicesFromLocalStorage: Array<Record<string, unknown>>;
      };

      const ai = getGenAIClient();

      const prompt = `User Spoken/Typed Query: "${userQuery}"
Selected Language Preset: ${selectedLanguage}
Saved Invoices From localStorage (${savedInvoicesFromLocalStorage.length} records):
${JSON.stringify(savedInvoicesFromLocalStorage, null, 2)}

Perform a strict cross-document B2B payment delay investigation:
1. If savedInvoicesFromLocalStorage is empty, return matchStatus: "no_records", matchedInvoiceId: "", empty evidenceChecklist, and a short spokenReply in ${selectedLanguage} asking the user to upload their invoice/PO/GRN documents first.
2. Match the buyer name or invoice number in userQuery against savedInvoicesFromLocalStorage (accounting for phonetic variations, Hindi/regional transliteration, and partial company names).
3. If multiple uploaded invoices in savedInvoicesFromLocalStorage match the spoken buyer name and the user did not specify which invoice number, return matchStatus: "ambiguous", list the matching IDs in ambiguousCandidateIds, and in spokenReply (in ${selectedLanguage}) list the real matching invoice numbers and amounts asking the user which one to inspect—WITHOUT drafting a followUpDraft (set followUpDraft to "").
4. If no record matches, return matchStatus: "not_found", matchedInvoiceId: "", and state in spokenReply which buyers exist in savedInvoicesFromLocalStorage.
5. If a single invoice matches, return matchStatus: "matched" and matchedInvoiceId set to that record's id:
   - Inspect strictly the actual fields on that record: poOnInvoice, poOnOrder, grnSigned, dueDate, daysOverdue, buyerExcuse, promisedPaymentDate, buyerCommunications, riskScore, delayRisk.
   - NEVER invent or assume a document is verified if it is null or "Not Uploaded / Missing".
   - Build evidenceChecklist with items having status "verified", "mismatch", or "missing" derived strictly from the record.
   - Set delayRisk ("High" | "Medium" | "Low"), riskScore (0-100), exactEvidenceGaps, and a concise 1-line delayRiskReason.
   - Write spokenReply in under 3 sentences in ${selectedLanguage} (natural conversational ${selectedLanguage} / Hinglish mix for Indian MSME owners), explaining the actual document discrepancies found or missing documents, decoding terms like GRN ("Goods Receipt Note / delivery receipt") in plain language, and ending with a confirmation question ("Kya main follow-up message bhej doon? Haan, bhej do ya Cancel bolein").
   - Write followUpDraft: a polite, evidence-backed Email/WhatsApp message to the buyer citing ONLY verified invoice numbers, PO numbers, and actual document facts from the matched record.`;

      const response = await generateWithRetry(ai, {
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are MSME Payment Rescue, a factual, zero-hallucination B2B payment recovery investigator for Indian MSMEs. You strictly audit saved invoice cases from localStorage and never invent invoice numbers, PO numbers, or GRN statuses.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              matchStatus: { type: Type.STRING },
              matchedInvoiceId: { type: Type.STRING },
              ambiguousCandidateIds: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              spokenReply: { type: Type.STRING },
              evidenceChecklist: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    item: { type: Type.STRING },
                    status: { type: Type.STRING },
                    detail: { type: Type.STRING },
                  },
                  required: ['item', 'status', 'detail'],
                },
              },
              delayRisk: { type: Type.STRING },
              riskScore: { type: Type.INTEGER },
              delayRiskReason: { type: Type.STRING },
              exactEvidenceGaps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              followUpDraft: { type: Type.STRING },
            },
            required: [
              'matchStatus',
              'matchedInvoiceId',
              'ambiguousCandidateIds',
              'spokenReply',
              'evidenceChecklist',
              'delayRisk',
              'riskScore',
              'delayRiskReason',
              'exactEvidenceGaps',
              'followUpDraft',
            ],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);

      res.json({
        ...parsed,
        matchedInvoiceId: parsed.matchedInvoiceId
          ? parsed.matchedInvoiceId
          : null,
      });
    } catch (error: unknown) {
      const message = formatGeminiError(
        error,
        'Investigation request failed.'
      );
      console.error('Error in /api/gemini/investigate:', message);
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `MSME Payment Rescue server running on http://0.0.0.0:${PORT}`
    );
  });
}

startServer();
