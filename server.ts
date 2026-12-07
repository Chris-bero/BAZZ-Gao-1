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

const TTS_MODEL_CHAIN = [
  'gemini-2.5-flash-preview-tts',
  'gemini-3.8-flash-lite-tts',
  'gemini-3.8-flash-tts',
] as const;

const GEMINI_38_VOICE_MAP: Record<string, string> = {
  Aoede: 'Kore',
  Kore: 'Kore',
  Zephyr: 'Zephyr',
  Fenrir: 'Fenrir',
  Charon: 'Charon',
  Puck: 'Puck',
};

const DISK_CACHE_DIR = '/tmp/bazz-mandarin-tts-cache';
try {
  fs.mkdirSync(DISK_CACHE_DIR, { recursive: true });
} catch {
  // Ignore if read-only fs
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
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

// Server-side RAM + disk cache so generated clips survive restarts and never burn quota twice
const serverAudioCache = new Map<string, GeneratedTtsAudio>();
const MAX_SERVER_CACHE_ENTRIES = 250;

function cacheKeyToFilename(key: string): string {
  const hash = Buffer.from(key, 'utf8').toString('base64url').slice(0, 120);
  return path.join(DISK_CACHE_DIR, `${hash}.json`);
}

function getServerCache(key: string): GeneratedTtsAudio | null {
  const mem = serverAudioCache.get(key);
  if (mem) return mem;

  try {
    const file = cacheKeyToFilename(key);
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as GeneratedTtsAudio;
      if (parsed?.audioBase64) {
        serverAudioCache.set(key, parsed);
        return parsed;
      }
    }
  } catch {
    // Ignore corrupt disk cache entry
  }
  return null;
}

function setServerCache(key: string, value: GeneratedTtsAudio): void {
  if (serverAudioCache.size >= MAX_SERVER_CACHE_ENTRIES) {
    const firstKey = serverAudioCache.keys().next().value;
    if (firstKey) serverAudioCache.delete(firstKey);
  }
  serverAudioCache.set(key, value);

  try {
    fs.writeFileSync(cacheKeyToFilename(key), JSON.stringify(value), 'utf8');
  } catch {
    // Ignore disk write errors
  }
}

async function callSingleTtsModel(
  ai: GoogleGenAI,
  model: string,
  text: string,
  requestedVoice: string
): Promise<GeneratedTtsAudio> {
  const is25Model = model === 'gemini-2.5-flash-preview-tts';
  const voiceName = is25Model ? requestedVoice : GEMINI_38_VOICE_MAP[requestedVoice] ?? 'Kore';
  const promptText = is25Model ? `Read aloud in clear standard Mandarin Chinese: ${text}` : text;

  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: 'user',
        parts: is25Model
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
  const mimeType = audioPart?.inlineData?.mimeType ?? (is25Model ? 'audio/L16;codec=pcm;rate=24000' : 'audio/wav');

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

// Track per-model cooldowns on the server key so exhausted models are skipped without hammering upstream APIs
const modelCooldownUntil = new Map<string, number>();
let lastCooldownError: unknown = null;

async function generateWithServerClient(
  ai: GoogleGenAI,
  text: string,
  voiceName: string
): Promise<GeneratedTtsAudio> {
  let lastError: unknown;

  for (const model of TTS_MODEL_CHAIN) {
    const cooldown = modelCooldownUntil.get(model) ?? 0;
    if (Date.now() < cooldown) {
      continue;
    }

    try {
      const result = await callSingleTtsModel(ai, model, text, voiceName);
      // Clear cooldown state if a model succeeds
      modelCooldownUntil.delete(model);
      return result;
    } catch (err: unknown) {
      const firstStatus =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : undefined;

      // Retry once automatically on transient HTTP 503 (Service Unavailable / Overloaded)
      if (firstStatus === 503) {
        await new Promise((r) => setTimeout(r, 900));
        try {
          const retryResult = await callSingleTtsModel(ai, model, text, voiceName);
          modelCooldownUntil.delete(model);
          return retryResult;
        } catch (retryErr: unknown) {
          err = retryErr;
        }
      }

      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : undefined;

      if (
        status === 401 ||
        status === 403 ||
        (status === 400 && (msg.includes('API_KEY_INVALID') || msg.includes('API key')))
      ) {
        throw err;
      }

      if (status === 429) {
        const isDailyQuota =
          msg.includes('PerDay') ||
          msg.includes('per day') ||
          msg.includes('GenerateRequestsPerDay');
        if (isDailyQuota) {
          // Only cooldown for 10 min on true daily quota exhaustion
          modelCooldownUntil.set(model, Date.now() + 10 * 60_000);
          lastCooldownError = err;
        }
      } else if (status === 404) {
        // Cooldown unsupported/unavailable model for 10 min so subsequent requests jump straight to working models
        modelCooldownUntil.set(model, Date.now() + 10 * 60_000);
      }

      console.log('[Gemini TTS failover]', {
        model,
        status,
        reason: msg.slice(0, 140),
      });
    }
  }

  // If all models are currently in cooldown, immediately return the stored quota error without firing redundant upstream 429s
  if (!lastError && lastCooldownError) {
    throw lastCooldownError;
  }

  if (!lastError) {
    return await callSingleTtsModel(ai, TTS_MODEL_CHAIN[0], text, voiceName);
  }

  throw lastError;
}

async function generateMandarinTts(
  text: string,
  voiceName: string
): Promise<GeneratedTtsAudio> {
  const cacheKey = `${voiceName}::${text}`;
  const cached = getServerCache(cacheKey);
  if (cached) {
    return cached;
  }

  const serverAi = getGeminiClient();
  const serverResult = await generateWithServerClient(serverAi, text, voiceName);
  setServerCache(cacheKey, serverResult);
  return serverResult;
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

      if (!rawText) {
        res.status(400).json({ error: 'النص الصيني مطلوب لتوليد الصوت.' });
        return;
      }

      if (rawText.length > 2000) {
        res.status(400).json({ error: 'النص طويل جداً. الحد الأقصى ٢٠٠٠ حرف لكل ملف صوتي.' });
        return;
      }

      const result = await generateMandarinTts(rawText, voiceName);

      res.status(200);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 500;

      if (status === 429) {
        const isDailyQuota = message.includes('PerDay') || message.includes('per day');
        console.log('[Gemini TTS Quota Limit]', {
          status,
          code: isDailyQuota ? 'DAILY_QUOTA_EXCEEDED' : 'RATE_LIMITED',
        });
        res.status(429).json({
          error: isDailyQuota
            ? 'تم استنفاد الحصة المجانية اليومية لصوت Gemini على هذا المشروع (10 طلبات/يوم لكل نموذج). لزيادة الحصة، اختر مفتاح API مفعّل عليه الفوترة من Settings > Secrets، أو حاول بعد تجديد الحصة اليومية.'
            : 'تم تجاوز حد الطلبات في الدقيقة لخدمة صوت Gemini. انتظر دقيقة ثم حاول مجدداً.',
          code: isDailyQuota ? 'DAILY_QUOTA_EXCEEDED' : 'RATE_LIMITED',
          detail: message,
        });
        return;
      }

      console.error('[Gemini TTS API Error]', { status, message });

      if (message === 'MISSING_API_KEY') {
        res.status(500).json({
          error: 'مفتاح Gemini API غير مضبوط على الخادم. يرجى التحقق منه في Settings > Secrets.',
          code: 'MISSING_API_KEY',
          detail: message,
        });
        return;
      }

      if (
        status === 401 ||
        status === 403 ||
        (status === 400 && (message.includes('API_KEY_INVALID') || message.includes('API key')))
      ) {
        res.status(status).json({
          error: 'مفتاح Gemini API غير صالح أو لا يملك صلاحية الوصول. يرجى مراجعته في Settings > Secrets.',
          code: 'INVALID_API_KEY',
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

  // Serve pre-bundled static audio files directly and return a real 404 if missing
  // (preventing Vite/Express SPA fallback from returning index.html with HTTP 200)
  const staticAudioDir = isProd
    ? path.resolve(__dirname, 'dist', 'audio')
    : path.resolve(__dirname, 'public', 'audio');
  app.use('/audio', express.static(staticAudioDir, { fallthrough: true }));
  app.use('/audio', (_req, res) => {
    res.status(404).json({ error: 'Static audio file not found' });
  });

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
