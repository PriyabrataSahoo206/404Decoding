import { GoogleGenAI } from '@google/genai';

interface NetlifyEvent {
  httpMethod: string;
  queryStringParameters?: Record<string, string | undefined>;
  body: string | null;
}

export const handler = async (event: NetlifyEvent) => {
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      body: JSON.stringify({ error: 'Method Not Allowed' }),
    };
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      statusCode: 500,
      body: JSON.stringify({
        error: 'GEMINI_API_KEY is not configured in Netlify environment variables.',
      }),
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const payload = event.body ? JSON.parse(event.body) : {};
    const action =
      event.queryStringParameters?.action || payload.action || 'investigate';

    if (action === 'transcribe-audio') {
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: payload.mimeType || 'audio/webm',
                data: payload.base64Audio,
              },
            },
            {
              text: `Transcribe spoken query in ${payload.selectedLanguage || 'Hinglish'} preserving GRN, PO, challan, GST, lakh, crore, pending. Return [UNCLEAR_NOISE] if only noise.`,
            },
          ],
        },
      });
      const transcript = (response.text ?? '').trim();
      const isNoise = !transcript || transcript.includes('[UNCLEAR_NOISE]');
      return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: isNoise ? '' : transcript,
          confidence: isNoise ? 0.2 : 0.92,
          isNoise,
        }),
      };
    }

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: JSON.stringify(payload),
      config: {
        responseMimeType: 'application/json',
      },
    });

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: response.text ?? '{}',
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Netlify Gemini proxy error';
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: message }),
    };
  }
};
