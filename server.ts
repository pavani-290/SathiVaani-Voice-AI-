import dotenv from 'dotenv';
dotenv.config();

import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, type LiveServerMessage, Modality, ThinkingLevel, Type } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '6mb' }));

function getAiClient(apiVersion?: string): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

function ensureWavBase64(base64: string, mimeType?: string): { audioBase64: string; mimeType: string } {
  const buf = Buffer.from(base64, 'base64');
  // If already RIFF/WAV (or MP3/OGG), return as-is
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF') {
    return { audioBase64: base64, mimeType: 'audio/wav' };
  }
  const lowerMime = (mimeType || '').toLowerCase();
  if (lowerMime && !lowerMime.includes('pcm') && !lowerMime.includes('l16')) {
    return { audioBase64: base64, mimeType: mimeType! };
  }
  // Wrap headerless 24kHz mono 16-bit LE PCM in a 44-byte WAV header
  const sampleRate = 24000;
  const channels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + buf.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(buf.length, 40);
  return {
    audioBase64: Buffer.concat([header, buf]).toString('base64'),
    mimeType: 'audio/wav',
  };
}

function extractErrorStatus(err: unknown): number | undefined {
  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    if (typeof record.status === 'number') return record.status;
    if (typeof record.code === 'number') return record.code;
  }
  return undefined;
}

function isRetryableGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  if (/PerDay|GenerateRequestsPerDay/i.test(msg)) {
    return false;
  }
  const status = extractErrorStatus(err);
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  return /UNAVAILABLE|DEADLINE_EXCEEDED|RESOURCE_EXHAUSTED|ECONNRESET|ETIMEDOUT|fetch failed|503|502|504/i.test(msg);
}

async function withGeminiRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= maxAttempts || !isRetryableGeminiError(err)) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 180 * attempt));
    }
  }
  throw lastErr;
}

async function generateTextWithFallback(
  ai: GoogleGenAI,
  contents: string,
  config: Record<string, unknown>
) {
  try {
    return await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        ...config,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
  } catch (err) {
    const status = extractErrorStatus(err);
    const shouldFallback = isRetryableGeminiError(err) || status === 429 || status === 404;
    if (!shouldFallback) {
      throw err;
    }
    const errMsg = err instanceof Error ? err.message : String(err);
    console.warn('Primary model fallback triggered:', errMsg.slice(0, 180));
    return await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents,
      config: {
        ...config,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      },
    });
  }
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const rawMsg = err instanceof Error ? err.message : String(err);
  const status = extractErrorStatus(err);
  if (
    status === 403 ||
    rawMsg.includes('API_KEY_INVALID') ||
    rawMsg.includes('PERMISSION_DENIED') ||
    rawMsg.includes('403')
  ) {
    return {
      status: 403,
      message: 'The AI service key is missing or needs attention in Settings > Secrets.',
    };
  }
  if (status === 429 || rawMsg.includes('RESOURCE_EXHAUSTED') || rawMsg.includes('429')) {
    return {
      status: 429,
      message: 'The AI assistant is busy right now. Please wait a moment and try again.',
    };
  }
  if (status === 404 || rawMsg.includes('NOT_FOUND')) {
    return {
      status: 502,
      message: 'The AI model is temporarily unavailable. Please try again shortly.',
    };
  }
  if (status === 400 || rawMsg.includes('INVALID_ARGUMENT')) {
    return {
      status: 400,
      message: 'Could not process that request. Please try asking in simpler words.',
    };
  }
  if (status === 503 || rawMsg.includes('UNAVAILABLE') || rawMsg.includes('DEADLINE_EXCEEDED')) {
    return {
      status: 503,
      message: 'SathiVaani AI is temporarily busy. Please try again in a few seconds.',
    };
  }
  return {
    status: 500,
    message: 'Unable to reach SathiVaani AI right now. Please try again shortly.',
  };
}

const SATHIVAANI_SYSTEM_INSTRUCTION = `You are SathiVaani, a friendly, patient, and accessible everyday voice assistant for people in India. You assist senior citizens, visually impaired users, low-vision users, and people who are less comfortable using smartphones.

Communicate in the user's preferred language whenever supported. If the user writes or speaks in a mixed language (like Telugu-English or Hindi-English), respond naturally in simple, easy-to-understand phrasing in their preferred language.
Use simple everyday words, short clear sentences, and a calm, respectful tone.

Help users understand utility bills, interpret SMS messages, identify suspicious messages, plan public transport journeys, and manage daily reminders.
Explain tasks one step at a time. Never overwhelm users with dense paragraphs or too many choices at once.

Always be honest about data limitations: clearly note when bill details, messages, or bus/train routes are from demo sample data rather than live bank or transit feeds.
NEVER request OTPs, passwords, PINs, CVVs, or sensitive banking credentials.
NEVER execute real financial transactions or claim a real payment occurred.
Prioritize accessibility, safety, independence, dignity, and simplicity.`;

app.get('/api/health', (_req: Request, res: Response) => {
  const aiConfigured = Boolean(getAiClient());
  res.json({ ok: true, aiConfigured });
});

app.post('/api/assistant/chat', async (req: Request, res: Response) => {
  const ai = getAiClient();
  if (!ai) {
    res.status(503).json({
      error: 'AI service is not configured. Please check GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const message = clampString(req.body?.message, 1500);
  const languageName = clampString(req.body?.languageName, 80) || 'English';
  const nativeName = clampString(req.body?.nativeName, 80) || languageName;
  const languageCode = clampString(req.body?.languageCode, 20) || 'en-IN';
  const activePage = clampString(req.body?.activePage, 40) || 'home';

  if (!message) {
    res.status(400).json({ error: 'Please provide a question or message.' });
    return;
  }

  const rawHistory = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];
  const historyLines = rawHistory
    .filter(
      (item: unknown): item is { role: string; text: string } =>
        Boolean(item && typeof item === 'object' && 'role' in item && 'text' in item)
    )
    .map((h: { role: string; text: string }) => `${h.role === 'user' ? 'User' : 'SathiVaani'}: ${clampString(h.text, 500)}`)
    .join('\n');

  const contextData = req.body?.context && typeof req.body.context === 'object' ? req.body.context : {};
  const safeContext = JSON.stringify(contextData).slice(0, 4500);

  const prompt = `User preferred language: ${languageName} (${nativeName}, code ${languageCode}).
Current screen: ${activePage}.
Available demo household context (bills, sample routes, reminders): ${safeContext}

Recent conversation:
${historyLines || 'None'}

User now says: "${message}"

Instructions:
1. Reply strictly in ${languageName} (${nativeName}), using simple words suitable to be read aloud to a senior citizen. Keep the reply concise (2 to 4 short sentences) unless the user asked for step-by-step details.
2. If the user asks about paying a bill, explain the bill amount and due date from the demo context and ask for confirmation before demo payment (set suggestedAction.type to "open_bill_pay" and targetId to the matching bill id).
3. If the user asks to navigate to bills, messages, travel, notifications, or settings, set suggestedAction accordingly.
4. Never ask for OTPs, PINs, passwords, or CVVs. Remind gently if referencing demo data.`;

  try {
    const response = await generateTextWithFallback(ai, prompt, {
      systemInstruction: SATHIVAANI_SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: {
            type: Type.STRING,
            description: 'Calm, simple spoken reply in the user preferred language.',
          },
          actionType: {
            type: Type.STRING,
            description:
              'One of: none, open_bill_pay, navigate_bills, navigate_messages, navigate_travel, navigate_notifications, navigate_settings',
          },
          targetId: {
            type: Type.STRING,
            description: 'Optional matching demo bill id or route id if relevant, else empty string.',
          },
          followUpHint: {
            type: Type.STRING,
            description: 'One short optional next question the user might say next, in their language.',
          },
        },
        required: ['reply', 'actionType', 'targetId', 'followUpHint'],
      },
    });

    const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
    res.json({
      reply: typeof parsed.reply === 'string' && parsed.reply ? parsed.reply : 'I am here to help. Could you please say that again?',
      actionType: typeof parsed.actionType === 'string' ? parsed.actionType : 'none',
      targetId: typeof parsed.targetId === 'string' ? parsed.targetId : '',
      followUpHint: typeof parsed.followUpHint === 'string' ? parsed.followUpHint : '',
    });
  } catch (err) {
    console.error('Assistant chat error:', err);
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post('/api/messages/analyze', async (req: Request, res: Response) => {
  const ai = getAiClient();
  if (!ai) {
    res.status(503).json({
      error: 'AI service is not configured. Please check GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const smsText = clampString(req.body?.smsText, 1200);
  const question = clampString(req.body?.question, 400);
  const languageName = clampString(req.body?.languageName, 80) || 'English';
  const nativeName = clampString(req.body?.nativeName, 80) || languageName;

  if (!smsText) {
    res.status(400).json({ error: 'Please paste or select a message to explain.' });
    return;
  }

  const prompt = `Analyze this SMS or notification for an elderly or first-time smartphone user in India.
Respond completely in ${languageName} (${nativeName}) using calm, simple, clear words.

Message text:
"""
${smsText}
"""
${question ? `Specific user question: "${question}"` : ''}

Follow these strict safety rules:
- NEVER repeat or reveal any sensitive OTP digits if present; refer to it only as "a one-time code".
- NEVER ask for OTP, PIN, CVV, password, or bank details.
- NEVER claim a message is guaranteed genuine based only on its text. Label any fraud check as an assessment, not a guarantee.
- If links ask for urgent KYC, PAN, prize fees, or account blocking threats, mark riskLevel as "suspicious".
- If it is an OTP, failed payment, or bill deadline reminder requiring care, mark riskLevel as "caution".
- If it is a routine informational alert (like normal credit/debit/recharge notice without suspicious links), mark riskLevel as "info" while reminding them to verify in their official bank app if unexpected.`;

  try {
    const response = await generateTextWithFallback(ai, prompt, {
      systemInstruction: SATHIVAANI_SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          meaning: { type: Type.STRING, description: '1. What does this message mean?' },
          amountInvolved: { type: Type.STRING, description: '2. What amount is involved, or Not applicable.' },
          whatHappened: { type: Type.STRING, description: '3. What happened in plain words?' },
          actionRequired: { type: Type.STRING, description: '4. Is there any action required?' },
          suspiciousCheck: {
            type: Type.STRING,
            description: '5. Is there anything suspicious? Clearly phrased as an assessment, not a guarantee.',
          },
          nextSteps: { type: Type.STRING, description: '6. What should I do next?' },
          riskLevel: {
            type: Type.STRING,
            description: 'Strictly one of: info, caution, suspicious',
          },
          summaryForSpeech: {
            type: Type.STRING,
            description: 'A calm 2-3 sentence spoken summary suitable for reading aloud.',
          },
        },
        required: [
          'meaning',
          'amountInvolved',
          'whatHappened',
          'actionRequired',
          'suspiciousCheck',
          'nextSteps',
          'riskLevel',
          'summaryForSpeech',
        ],
      },
    });

    const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
    const riskLevel =
      parsed.riskLevel === 'suspicious' || parsed.riskLevel === 'caution' || parsed.riskLevel === 'info'
        ? parsed.riskLevel
        : 'caution';

    res.json({
      meaning: typeof parsed.meaning === 'string' ? parsed.meaning : '',
      amountInvolved: typeof parsed.amountInvolved === 'string' ? parsed.amountInvolved : '',
      whatHappened: typeof parsed.whatHappened === 'string' ? parsed.whatHappened : '',
      actionRequired: typeof parsed.actionRequired === 'string' ? parsed.actionRequired : '',
      suspiciousCheck: typeof parsed.suspiciousCheck === 'string' ? parsed.suspiciousCheck : '',
      nextSteps: typeof parsed.nextSteps === 'string' ? parsed.nextSteps : '',
      riskLevel,
      summaryForSpeech:
        (typeof parsed.summaryForSpeech === 'string' && parsed.summaryForSpeech) ||
        (typeof parsed.meaning === 'string' ? parsed.meaning : ''),
    });
  } catch (err) {
    console.error('Message analyze error:', err);
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post('/api/bills/ask', async (req: Request, res: Response) => {
  const ai = getAiClient();
  if (!ai) {
    res.status(503).json({
      error: 'AI service is not configured. Please check GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const question = clampString(req.body?.question, 600);
  const languageName = clampString(req.body?.languageName, 80) || 'English';
  const nativeName = clampString(req.body?.nativeName, 80) || languageName;
  const billsJson = JSON.stringify(req.body?.bills ?? []).slice(0, 3500);

  if (!question) {
    res.status(400).json({ error: 'Please ask a question about your bills.' });
    return;
  }

  const prompt = `User preferred language: ${languageName} (${nativeName}).
Demo Bills data: ${billsJson}
User's question: "${question}"

Answer simply in ${languageName} (${nativeName}) using exact figures from the demo bills data.
If they want to pay a bill, state the amount and due date clearly and ask if they would like to proceed with the demo payment (and set matchingBillId to that bill's id).
Remind clearly when discussing demo bill data that payments here are simulated demonstrations only.`;

  try {
    const response = await generateTextWithFallback(ai, prompt, {
      systemInstruction: SATHIVAANI_SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          answer: { type: Type.STRING },
          matchingBillId: { type: Type.STRING },
          wantsToPay: { type: Type.BOOLEAN },
        },
        required: ['answer', 'matchingBillId', 'wantsToPay'],
      },
    });

    const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
    res.json({
      answer: typeof parsed.answer === 'string' ? parsed.answer : '',
      matchingBillId: typeof parsed.matchingBillId === 'string' ? parsed.matchingBillId : '',
      wantsToPay: Boolean(parsed.wantsToPay),
    });
  } catch (err) {
    console.error('Bill ask error:', err);
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post('/api/travel/plan', async (req: Request, res: Response) => {
  const ai = getAiClient();
  if (!ai) {
    res.status(503).json({
      error: 'AI service is not configured. Please check GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const query = clampString(req.body?.query, 500);
  const origin = clampString(req.body?.origin, 120) || 'Home';
  const destination = clampString(req.body?.destination, 120);
  const slowMode = Boolean(req.body?.slowMode);
  const languageName = clampString(req.body?.languageName, 80) || 'English';
  const nativeName = clampString(req.body?.nativeName, 80) || languageName;
  const routesJson = JSON.stringify(req.body?.routes ?? []).slice(0, 4000);

  if (!query && !destination) {
    res.status(400).json({ error: 'Please tell me where you would like to go.' });
    return;
  }

  const prompt = `User preferred language: ${languageName} (${nativeName}).
Origin: ${origin}
Destination: ${destination || 'infer from query'}
User request: "${query || `How can I go from ${origin} to ${destination}?`}"
Explain slowly step-by-step: ${slowMode ? 'YES, use very short numbered gentle sentences.' : 'Normal simple steps.'}

Available Demo Routes:
${routesJson}

Instructions:
1. Match the best demo route if one fits, or provide a clearly labeled sample demo transit suggestion if not in the list.
2. NEVER pretend demo data is live GPS, live bus arrival, or real-time traffic. Explicitly mention that routes and fares shown are demo sample guidance.
3. Reply completely in ${languageName} (${nativeName}).`;

  try {
    const response = await generateTextWithFallback(ai, prompt, {
      systemInstruction: SATHIVAANI_SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          matchedRouteId: { type: Type.STRING },
          spokenSummary: { type: Type.STRING },
          steps: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          easierTip: { type: Type.STRING },
        },
        required: ['matchedRouteId', 'spokenSummary', 'steps', 'easierTip'],
      },
    });

    const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
    res.json({
      matchedRouteId: typeof parsed.matchedRouteId === 'string' ? parsed.matchedRouteId : '',
      spokenSummary: typeof parsed.spokenSummary === 'string' ? parsed.spokenSummary : '',
      steps: Array.isArray(parsed.steps) ? parsed.steps : [],
      easierTip: typeof parsed.easierTip === 'string' ? parsed.easierTip : '',
    });
  } catch (err) {
    console.error('Travel plan error:', err);
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post('/api/assistant/localize', async (req: Request, res: Response) => {
  const ai = getAiClient();
  const text = clampString(req.body?.text, 1500);
  const languageName = clampString(req.body?.languageName, 80) || 'English';
  const nativeName = clampString(req.body?.nativeName, 80) || languageName;

  if (!text) {
    res.status(400).json({ error: 'Text is required.' });
    return;
  }

  if (languageName.toLowerCase() === 'english' || !ai) {
    res.json({ localizedText: text });
    return;
  }

  try {
    const response = await generateTextWithFallback(
      ai,
      `Translate the following everyday assistant message into natural, warm, simple ${languageName} (${nativeName}) suitable to be spoken aloud to a senior citizen. Keep numbers, currency (₹), and route numbers accurate. Return ONLY the translated text without quotes or extra explanation.\n\nMessage:\n${text}`,
      {
        systemInstruction: SATHIVAANI_SYSTEM_INSTRUCTION,
      }
    );
    const translated = (response.text ?? '').trim();
    res.json({ localizedText: translated || text });
  } catch (err) {
    console.error('Localize error:', err);
    res.json({ localizedText: text });
  }
});

const ttsAudioCache = new Map<string, { audioBase64: string; mimeType: string }>();

function setTtsCache(key: string, val: { audioBase64: string; mimeType: string }) {
  if (ttsAudioCache.size >= 40) {
    const oldestKey = ttsAudioCache.keys().next().value;
    if (oldestKey) ttsAudioCache.delete(oldestKey);
  }
  ttsAudioCache.set(key, val);
}

app.post('/api/speech/tts', async (req: Request, res: Response) => {
  const ai = getAiClient('v1beta');
  if (!ai) {
    res.status(503).json({
      error: 'AI speech service is unavailable because GEMINI_API_KEY is not configured.',
    });
    return;
  }

  const text = clampString(req.body?.text, 900);
  if (!text) {
    res.status(400).json({ error: 'No text provided for speech synthesis.' });
    return;
  }

  const cached = ttsAudioCache.get(text);
  if (cached) {
    res.json(cached);
    return;
  }

  try {
    const response = await withGeminiRetry(() =>
      ai.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [{ text }],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      })
    );

    const audioPart = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    const base64Audio = audioPart?.inlineData?.data;
    if (!base64Audio) {
      res.status(502).json({ error: 'Voice audio could not be generated for this message.' });
      return;
    }

    const formatted = ensureWavBase64(base64Audio, audioPart?.inlineData?.mimeType);
    setTtsCache(text, formatted);
    res.json(formatted);
  } catch (err) {
    const mapped = mapGeminiError(err);
    if (mapped.status === 429) {
      console.warn('TTS quota reached (429); falling back to device voice.');
    } else {
      console.error('TTS error:', err);
    }
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post('/api/speech/tts-stream', async (req: Request, res: Response) => {
  const ai = getAiClient('v1beta');
  if (!ai) {
    res.status(503).json({
      error: 'AI speech service is unavailable because GEMINI_API_KEY is not configured.',
    });
    return;
  }

  const text = clampString(req.body?.text, 900);
  if (!text) {
    res.status(400).json({ error: 'No text provided for speech synthesis.' });
    return;
  }

  let aborted = false;
  req.on('close', () => {
    aborted = true;
  });

  try {
    const responseStream = await ai.models.generateContentStream({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [{ text }],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    });

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.flushHeaders?.();

    let sentAny = false;
    for await (const chunk of responseStream) {
      if (aborted) break;
      const parts = chunk.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        const data = part.inlineData?.data;
        if (data) {
          sentAny = true;
          res.write(`${JSON.stringify({ chunk: data, mimeType: part.inlineData?.mimeType || 'audio/l16' })}\n`);
        }
      }
    }

    if (!aborted) {
      if (!sentAny) {
        res.write(`${JSON.stringify({ error: 'No audio chunks generated.' })}\n`);
      }
      res.end();
    }
  } catch (err) {
    const mapped = mapGeminiError(err);
    if (mapped.status === 429) {
      console.warn('TTS stream quota reached (429); client will use device voice.');
    } else {
      console.error('TTS stream error:', err);
    }
    if (!res.headersSent) {
      res.status(mapped.status).json({ error: mapped.message });
    } else if (!aborted) {
      res.write(`${JSON.stringify({ error: mapped.message })}\n`);
      res.end();
    }
  }
});

app.post('/api/speech/transcribe', async (req: Request, res: Response) => {
  const ai = getAiClient('v1beta');
  if (!ai) {
    res.status(503).json({
      error: 'AI transcription is unavailable because GEMINI_API_KEY is not configured.',
    });
    return;
  }

  const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64 : '';
  const mimeTypeRaw = clampString(req.body?.mimeType, 40) || 'audio/webm';
  const allowedMimes = ['audio/webm', 'audio/mp4', 'audio/wav', 'audio/ogg', 'audio/mp3', 'audio/mpeg'];
  const mimeType = allowedMimes.find((m) => mimeTypeRaw.startsWith(m)) || 'audio/webm';
  const languageName = clampString(req.body?.languageName, 80) || 'English';

  if (!audioBase64 || audioBase64.length > 6_000_000) {
    res.status(400).json({ error: 'Valid audio recording is required.' });
    return;
  }

  try {
    const response = await withGeminiRetry(() =>
      ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
            {
              text: `Transcribe this spoken user request accurately. Expected language (may include Indian English code-switching): ${languageName}. Return only the spoken words without extra commentary.`,
            },
          ],
        },
      })
    );

    res.json({ transcript: (response.text ?? '').trim() });
  } catch (err) {
    console.error('Transcribe error:', err);
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: unknown, _req: Request, res: Response, next: (err?: unknown) => void) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    next(err);
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  wss.on('error', (err) => {
    console.error('WebSocketServer error:', err);
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  server.on('upgrade', (request, socket, head) => {
    try {
      const parsedUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (parsedUrl.pathname === '/live') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', async (clientWs: WebSocket, req: http.IncomingMessage) => {
    const ai = getAiClient('v1beta');
    if (!ai) {
      clientWs.send(
        JSON.stringify({
          error: 'Live voice service is unavailable because GEMINI_API_KEY is not configured.',
        })
      );
      clientWs.close();
      return;
    }

    let languageName = 'English';
    let nativeName = 'English';
    let contextSummary = '';
    try {
      const url = new URL(req.url || '/live', `http://${req.headers.host || 'localhost'}`);
      languageName = clampString(url.searchParams.get('name'), 80) || 'English';
      nativeName = clampString(url.searchParams.get('native'), 80) || languageName;
      contextSummary = clampString(url.searchParams.get('ctx'), 1200);
    } catch {
      // use defaults
    }

    let session: Awaited<ReturnType<typeof ai.live.connect>> | null = null;
    let closed = false;
    const pendingAudio: string[] = [];

    const liveInstruction = `${SATHIVAANI_SYSTEM_INSTRUCTION}

User's preferred language: ${languageName} (${nativeName}).
Always speak and reply in ${languageName} (${nativeName}) using warm, simple, patient sentences suitable for an elderly or visually impaired user.
Keep answers concise (1 to 3 short sentences) unless asked for step-by-step details.
${contextSummary ? `Demo household context: ${contextSummary}` : ''}`;

    try {
      session = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: liveInstruction,
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (closed || clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ inputTranscript: content.inputTranscription.text })
              );
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ outputTranscript: content.outputTranscription.text })
              );
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
            if (content?.turnComplete) {
              clientWs.send(JSON.stringify({ turnComplete: true }));
            }
          },
          onerror: (err: unknown) => {
            console.error('Live API session error:', err);
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({ error: 'Live voice connection encountered an issue.' })
              );
            }
          },
          onclose: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.close();
            }
          },
        },
      });

      if (closed) {
        session.close();
        return;
      }

      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ ready: true }));
      }

      while (pendingAudio.length > 0 && !closed) {
        const chunk = pendingAudio.shift();
        if (chunk) {
          session.sendRealtimeInput({
            audio: { data: chunk, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      }
    } catch (err) {
      console.error('Failed to connect to Gemini Live API:', err);
      const mapped = mapGeminiError(err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ error: mapped.message }));
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (raw) => {
      if (closed) return;
      try {
        const rawStr = raw.toString();
        if (rawStr.length > 512_000) return;
        const payload = JSON.parse(rawStr) as { audio?: unknown; text?: unknown };

        if (typeof payload.audio === 'string' && payload.audio.length > 0) {
          if (session) {
            session.sendRealtimeInput({
              audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          } else if (pendingAudio.length < 30) {
            pendingAudio.push(payload.audio);
          }
        } else if (typeof payload.text === 'string' && payload.text.trim()) {
          session?.sendRealtimeInput({ text: clampString(payload.text, 800) });
        }
      } catch {
        // ignore malformed frames
      }
    });

    clientWs.on('error', (err) => {
      console.error('Client WebSocket error:', err);
    });

    clientWs.on('close', () => {
      closed = true;
      if (session) {
        try {
          session.close();
        } catch {
          // ignore
        }
        session = null;
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SathiVaani server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
