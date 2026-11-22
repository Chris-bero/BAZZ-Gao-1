import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_VOICES = new Set(['Aoede', 'Fenrir', 'Puck', 'Kore', 'Charon', 'Zephyr']);
const PRIMARY_TTS_MODEL = 'gemini-2.5-flash-preview-tts';
const FAILOVER_TTS_MODEL = 'gemini-3.8-flash-lite-tts';

const FAILOVER_VOICE_MAP: Record<string, string> = {
  Aoede: 'Kore',
  Kore: 'Kore',
  Zephyr: 'Zephyr',
  Fenrir: 'Fenrir',
  Charon: 'Charon',
  Puck: 'Puck',
};

function getGeminiClient(overrideApiKey?: string): GoogleGenAI {
  const apiKey = overrideApiKey?.trim() || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('MISSING_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseSampleRateFromMimeType(mimeType?: string): number {
  if (!mimeType) return 24000;
  const match = mimeType.match(/rate=(\d+)/i);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 24000;
}

interface GeneratedTtsAudio {
  audioBase64: string;
  mimeType: string;
  sampleRate: number;
  modelUsed: string;
}

// Server-side in-memory cache to avoid burning rate-limit quota on repeat plays
const serverAudioCache = new Map<string, GeneratedTtsAudio>();
const MAX_SERVER_CACHE_ENTRIES = 250;

function setServerCache(key: string, value: GeneratedTtsAudio): void {
  if (serverAudioCache.size >= MAX_SERVER_CACHE_ENTRIES) {
    const firstKey = serverAudioCache.keys().next().value;
    if (firstKey) serverAudioCache.delete(firstKey);
  }
  serverAudioCache.set(key, value);
}

async function callSingleTtsModel(
  ai: GoogleGenAI,
  model: string,
  text: string,
  voiceName: string
): Promise<GeneratedTtsAudio> {
  const isPrimary = model === PRIMARY_TTS_MODEL;
  // Short Mandarin fragments (e.g. "二月一号", "三十天") can produce empty audio on
  // gemini-2.5-flash-preview-tts unless given an explicit read-aloud directive.
  const promptText = isPrimary ? `Read aloud in clear standard Mandarin Chinese: ${text}` : text;

  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: 'user',
        parts: isPrimary
          ? [{ text: promptText }]
          : [
              {
                text: promptText,
                speechMetadata: {
                  style: 'Clear, natural native Mandarin Chinese (Putonghua) teacher with accurate tones',
                },
              },
            ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName,
          },
        },
      },
    },
  });

  const parts = response.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((p) => p.inlineData?.data);
  const base64Audio = audioPart?.inlineData?.data;
  const mimeType = audioPart?.inlineData?.mimeType ?? (isPrimary ? 'audio/L16;codec=pcm;rate=24000' : 'audio/wav');

  if (!base64Audio) {
    throw new Error(`EMPTY_AUDIO_RESPONSE (${model}): Gemini returned no inline audio data.`);
  }

  return {
    audioBase64: base64Audio,
    mimeType,
    sampleRate: parseSampleRateFromMimeType(mimeType),
    modelUsed: model,
  };
}

let primaryRateLimitedUntil = 0;

async function callFailoverWithRetry(
  ai: GoogleGenAI,
  text: string,
  voiceName: string
): Promise<GeneratedTtsAudio> {
  const failoverVoice = FAILOVER_VOICE_MAP[voiceName] ?? 'Kore';
  try {
    return await callSingleTtsModel(ai, FAILOVER_TTS_MODEL, text, failoverVoice);
  } catch (err: unknown) {
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: number }).status)
        : undefined;
    if (status === 429 || (status !== undefined && status >= 500)) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      return await callSingleTtsModel(ai, FAILOVER_TTS_MODEL, text, failoverVoice);
    }
    throw err;
  }
}

async function generateMandarinTts(
  text: string,
  voiceName: string,
  overrideApiKey?: string
): Promise<GeneratedTtsAudio> {
  const cacheKey = `${voiceName}::${text}`;
  const cached = serverAudioCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const ai = getGeminiClient(overrideApiKey);

  // Skip primary temporarily during its 60s free-tier 3-RPM cooldown window
  if (!overrideApiKey && Date.now() < primaryRateLimitedUntil) {
    const failoverResult = await callFailoverWithRetry(ai, text, voiceName);
    setServerCache(cacheKey, failoverResult);
    return failoverResult;
  }

  try {
    const primaryResult = await callSingleTtsModel(ai, PRIMARY_TTS_MODEL, text, voiceName);
    setServerCache(cacheKey, primaryResult);
    return primaryResult;
  } catch (primaryErr: unknown) {
    const primaryMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
    const primaryStatus =
      typeof primaryErr === 'object' && primaryErr !== null && 'status' in primaryErr
        ? Number((primaryErr as { status?: number }).status)
        : undefined;

    // Do not hide authentication/API-key errors
    if (
      primaryStatus === 403 ||
      (primaryStatus === 400 && (primaryMsg.includes('API_KEY_INVALID') || primaryMsg.includes('API key')))
    ) {
      throw primaryErr;
    }

    if (primaryStatus === 429 && !overrideApiKey) {
      primaryRateLimitedUntil = Date.now() + 60_000;
    }

    console.warn('[Gemini Primary TTS failed, switching to high-throughput Gemini TTS failover]', {
      primaryModel: PRIMARY_TTS_MODEL,
      status: primaryStatus,
      message: primaryMsg,
    });

    const failoverResult = await callFailoverWithRetry(ai, text, voiceName);
    setServerCache(cacheKey, failoverResult);
    return failoverResult;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasServerKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/tts', async (req, res) => {
    try {
      const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const requestedVoice = typeof req.body?.voice === 'string' ? req.body.voice : 'Aoede';
      const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Aoede';
      const userApiKey = req.header('x-gemini-api-key')?.trim() || undefined;

      if (!rawText) {
        res.status(400).json({ error: 'النص الصيني مطلوب لتوليد الصوت.' });
        return;
      }

      if (rawText.length > 2000) {
        res.status(400).json({ error: 'النص طويل جداً. الحد الأقصى ٢٠٠٠ حرف لكل ملف صوتي.' });
        return;
      }

      const result = await generateMandarinTts(rawText, voiceName, userApiKey);

      res.status(200);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 500;

      console.error('[Gemini TTS API Error]', { status, message, err });

      if (message === 'MISSING_API_KEY') {
        res.status(500).json({
          error: 'مفتاح Gemini API غير متوفر. يرجى إدخال المفتاح من زر «إعدادات الصوت / API Key».',
          code: 'MISSING_API_KEY',
          detail: message,
        });
        return;
      }

      if (status === 403 || (status === 400 && (message.includes('API_KEY_INVALID') || message.includes('API key')))) {
        res.status(status).json({
          error: 'مفتاح Gemini API غير صالح أو لا يملك صلاحية الوصول. يرجى مراجعته من «إعدادات الصوت / API Key».',
          code: 'INVALID_API_KEY',
          detail: message,
        });
        return;
      }

      if (status === 429) {
        res.status(429).json({
          error: 'تم تجاوز حد الطلبات المؤقت لخدمة الصوت. انتظر قليلاً ثم حاول مرة أخرى.',
          detail: message,
        });
        return;
      }

      res.status(status >= 400 && status < 600 ? status : 502).json({
        error: 'حدث خطأ أثناء توليد الصوت الصيني عبر Gemini.',
        detail: message,
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distPath, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BAZZ Mandarin Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
