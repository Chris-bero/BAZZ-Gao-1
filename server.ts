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
const ALLOWED_VOICES = new Set(['Kore', 'Charon', 'Zephyr', 'Puck', 'Fenrir']);
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';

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

/**
 * Ensures audio bytes have a valid 44-byte RIFF/WAVE header.
 * Gemini 3.8 unary TTS already returns a complete WAV file (RIFF header, 24kHz, mono, 16-bit),
 * so this passes RIFF buffers straight through untouched and only wraps raw PCM if ever needed.
 */
function ensureWavBuffer(raw: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  if (raw.length >= 12 && raw.subarray(0, 4).toString('ascii') === 'RIFF' && raw.subarray(8, 12).toString('ascii') === 'WAVE') {
    return raw;
  }

  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const dataSize = raw.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM subchunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, raw]);
}

async function generateMandarinTtsWithRetry(text: string, voiceName: string): Promise<Buffer> {
  const ai = getGeminiClient();
  const maxAttempts = 3;
  let useSpeechMetadata = true;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const part = useSpeechMetadata
        ? {
            text,
            speechMetadata: {
              style:
                'Clear, natural native Mandarin Chinese (Putonghua) language teacher speaking with crisp pronunciation and accurate tones',
            },
          }
        : { text };

      const response = await ai.models.generateContent({
        model: TTS_MODEL,
        contents: [
          {
            role: 'user',
            parts: [part],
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

      if (!base64Audio) {
        throw new Error('EMPTY_AUDIO_RESPONSE');
      }

      const rawBuffer = Buffer.from(base64Audio, 'base64');
      return ensureWavBuffer(rawBuffer);
    } catch (err: unknown) {
      lastError = err;
      const errMessage = err instanceof Error ? err.message : '';
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : undefined;

      // If a 400 mentions speechMetadata or unknown field (not API key), retry once without speechMetadata
      if (
        status === 400 &&
        useSpeechMetadata &&
        !errMessage.includes('API_KEY_INVALID') &&
        !errMessage.includes('API key')
      ) {
        useSpeechMetadata = false;
        continue;
      }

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
      const requestedVoice = typeof req.body?.voice === 'string' ? req.body.voice : 'Kore';
      const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';

      if (!rawText) {
        res.status(400).json({ error: 'النص الصيني مطلوب لتوليد الصوت.' });
        return;
      }

      if (rawText.length > 2000) {
        res.status(400).json({ error: 'النص طويل جداً. الحد الأقصى ٢٠٠٠ حرف لكل ملف صوتي.' });
        return;
      }

      const wavBuffer = await generateMandarinTtsWithRetry(rawText, voiceName);

      res.status(200);
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Content-Length', wavBuffer.length.toString());
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(wavBuffer);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 500;

      console.error('[TTS Error]', status, message);

      if (message === 'MISSING_API_KEY') {
        res.status(500).json({
          error: 'مفتاح Gemini API غير متوفر. يرجى التحقق من إعدادات المفاتيح في Settings > Secrets.',
        });
        return;
      }

      if (status === 403 || (status === 400 && (message.includes('API_KEY_INVALID') || message.includes('API key')))) {
        res.status(status).json({
          error: 'تعذر الوصول إلى خدمة الصوت. يرجى التأكد من صحة مفتاح API في Settings > Secrets.',
        });
        return;
      }

      if (status === 429) {
        res.status(429).json({
          error: 'تم تجاوز حد الطلبات المؤقت لخدمة الصوت. انتظر قليلاً ثم حاول مرة أخرى.',
        });
        return;
      }

      res.status(502).json({
        error: 'حدث خطأ أثناء توليد الصوت الصيني. يرجى المحاولة مرة أخرى.',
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
