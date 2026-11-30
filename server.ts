import dotenv from 'dotenv';
dotenv.config();

import express, { Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, LiveServerMessage, Modality, Type } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '6mb' }));

function getAiClient(apiVersion: string = 'v1beta'): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion,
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

function mapGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 403,
      message: 'The AI service key is missing or needs attention in Settings > Secrets.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: 'The AI assistant is busy right now. Please wait a moment and try again.',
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
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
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
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim() || '{}');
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
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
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
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim() || '{}');
    const riskLevel =
      parsed.riskLevel === 'suspicious' || parsed.riskLevel === 'caution' || parsed.riskLevel === 'info'
        ? parsed.riskLevel
        : 'caution';

    res.json({
      meaning: parsed.meaning || '',
      amountInvolved: parsed.amountInvolved || '',
      whatHappened: parsed.whatHappened || '',
      actionRequired: parsed.actionRequired || '',
      suspiciousCheck: parsed.suspiciousCheck || '',
      nextSteps: parsed.nextSteps || '',
      riskLevel,
      summaryForSpeech: parsed.summaryForSpeech || parsed.meaning || '',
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
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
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
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim() || '{}');
    res.json({
      answer: parsed.answer || '',
      matchingBillId: parsed.matchingBillId || '',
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
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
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
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim() || '{}');
    res.json({
      matchedRouteId: parsed.matchedRouteId || '',
      spokenSummary: parsed.spokenSummary || '',
      steps: Array.isArray(parsed.steps) ? parsed.steps : [],
      easierTip: parsed.easierTip || '',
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
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Translate the following everyday assistant message into natural, warm, simple ${languageName} (${nativeName}) suitable to be spoken aloud to a senior citizen. Keep numbers, currency (₹), and route numbers accurate. Return ONLY the translated text without quotes or extra explanation.\n\nMessage:\n${text}`,
      config: {
        systemInstruction: SATHIVAANI_SYSTEM_INSTRUCTION,
      },
    });
    const translated = (response.text ?? '').trim();
    res.json({ localizedText: translated || text });
  } catch (err) {
    console.error('Localize error:', err);
    res.json({ localizedText: text });
  }
});

app.post('/api/speech/tts', async (req: Request, res: Response) => {
  const ai = getAiClient();
  if (!ai) {
    res.status(503).json({
      error: 'AI speech service is unavailable because GEMINI_API_KEY is not configured.',
    });
    return;
  }

  const text = clampString(req.body?.text, 900);
  const languageName = clampString(req.body?.languageName, 80) || 'English';

  if (!text) {
    res.status(400).json({ error: 'No text provided for speech synthesis.' });
    return;
  }

  try {
    const ttsConfig = {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: 'Kore' },
        },
      },
    };

    let response;
    try {
      response = await ai.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text,
                speechMetadata: {
                  style: `Warm, patient, calm, and clearly articulated voice speaking in ${languageName} for a senior citizen`,
                },
              },
            ],
          },
        ],
        config: ttsConfig,
      });
    } catch (innerErr) {
      const innerMsg = innerErr instanceof Error ? innerErr.message : String(innerErr);
      if (innerMsg.includes('speechMetadata')) {
        response = await ai.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [{ text }],
            },
          ],
          config: ttsConfig,
        });
      } else {
        throw innerErr;
      }
    }

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      res.status(502).json({ error: 'Voice audio could not be generated for this message.' });
      return;
    }

    res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
  } catch (err) {
    console.error('TTS error:', err);
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post('/api/speech/transcribe', async (req: Request, res: Response) => {
  const ai = getAiClient();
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
    const response = await ai.models.generateContent({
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
    });

    res.json({ transcript: (response.text ?? '').trim() });
  } catch (err) {
    console.error('Transcribe error:', err);
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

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
