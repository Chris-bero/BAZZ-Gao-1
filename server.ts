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
const TTS_MODEL = 'gemini-2.5-flash-preview-tts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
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
}

async function generateMandarinTtsWithRetry(text: string, voiceName: string): Promise<GeneratedTtsAudio> {
  const ai = getGeminiClient();
  const maxAttempts = 3;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: TTS_MODEL,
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
      const mimeType = audioPart?.inlineData?.mimeType ?? 'audio/L16;codec=pcm;rate=24000';

      if (!base64Audio) {
        throw new Error('EMPTY_AUDIO_RESPONSE: Gemini returned no inline audio data.');
      }

      return {
        audioBase64: base64Audio,
        mimeType,
        sampleRate: parseSampleRateFromMimeType(mimeType),
      };
    } catch (err: unknown) {
      lastError = err;
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : undefined;

      const isRetryable = status === 429 || (status !== undefined && status >= 500);
      if (attempt < maxAttempts && isRetryable) {
        await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, attempt - 1)));
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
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

      const result = await generateMandarinTtsWithRetry(rawText, voiceName);

      res.status(200);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 500;

      console.error('[Gemini TTS API Error]', { model: TTS_MODEL, status, message, err });

      if (message === 'MISSING_API_KEY') {
        res.status(500).json({
          error: 'مفتاح Gemini API غير متوفر. يرجى التحقق من إعدادات المفاتيح في Settings > Secrets.',
          detail: message,
        });
        return;
      }

      if (status === 403 || (status === 400 && (message.includes('API_KEY_INVALID') || message.includes('API key')))) {
        res.status(status).json({
          error: 'تعذر الوصول إلى خدمة الصوت. يرجى التأكد من صحة مفتاح API في Settings > Secrets.',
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
