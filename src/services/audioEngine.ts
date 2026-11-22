export type VoiceOption = 'Aoede' | 'Fenrir';
export type PlaybackSpeed = 0.5 | 0.65 | 0.75 | 0.9 | 1.0 | 1.2 | 1.35 | 1.5;

export const VOICE_OPTIONS: { id: VoiceOption; labelAr: string; labelEn: string }[] = [
  { id: 'Aoede', labelAr: 'صوت نسائي (Aoede)', labelEn: 'Female' },
  { id: 'Fenrir', labelAr: 'صوت رجالي (Fenrir)', labelEn: 'Male' },
];

export const SPEED_OPTIONS: PlaybackSpeed[] = [0.5, 0.65, 0.75, 0.9, 1.0, 1.2, 1.35, 1.5];

export const GEMINI_API_KEY_STORAGE_KEY = 'GEMINI_API_KEY';

const DB_NAME = 'bazz_mandarin_audio_cache_v2';
const STORE_NAME = 'audio_clips';
const DIRECT_FAILOVER_VOICE_MAP: Record<VoiceOption, string> = {
  Aoede: 'Kore',
  Fenrir: 'Fenrir',
};

// Tiny valid 1-sample silent WAV used to unlock HTMLAudioElement synchronously inside user click gestures
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=';

const memoryCache = new Map<string, Blob>();
const inFlightRequests = new Map<string, Promise<Blob>>();
const staticAudioCache = new Map<string, Blob | null>();
const staticAudioInFlight = new Map<string, Promise<Blob | null>>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function isValidAudioBlob(blob: Blob): Promise<boolean> {
  if (!blob || blob.size <= 44) return false;
  const type = blob.type.toLowerCase();
  if (type.includes('text/html') || type.includes('application/json') || type.includes('text/plain')) {
    return false;
  }
  try {
    const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    // Reject HTML documents disguised with 200 OK
    if (header[0] === 0x3c /* '<' */) return false;
    // Accept RIFF....WAVE
    const isWav =
      header[0] === 0x52 &&
      header[1] === 0x49 &&
      header[2] === 0x46 &&
      header[3] === 0x46 &&
      header[8] === 0x57 &&
      header[9] === 0x41 &&
      header[10] === 0x56 &&
      header[11] === 0x45;
    if (isWav) return true;
    // Also accept other valid audio mime types (e.g. audio/mpeg, audio/ogg)
    return type.startsWith('audio/');
  } catch {
    return type.startsWith('audio/');
  }
}

/**
 * Checks whether a pre-bundled static audio file (e.g. /audio/q1.wav) exists and is valid audio.
 * Returns the audio Blob if available, or null if missing (404 / non-audio SPA fallback).
 */
export async function tryLoadStaticAudioBlob(staticUrl: string): Promise<Blob | null> {
  if (!staticUrl) return null;

  if (staticAudioCache.has(staticUrl)) {
    return staticAudioCache.get(staticUrl) ?? null;
  }

  const existing = staticAudioInFlight.get(staticUrl);
  if (existing) return existing;

  const loader = (async (): Promise<Blob | null> => {
    try {
      const headRes = await fetch(staticUrl, { method: 'HEAD' });
      if (!headRes.ok) {
        staticAudioCache.set(staticUrl, null);
        return null;
      }

      const headContentType = (headRes.headers.get('content-type') ?? '').toLowerCase();
      if (
        headContentType.includes('text/html') ||
        headContentType.includes('application/json') ||
        headContentType.includes('text/plain')
      ) {
        staticAudioCache.set(staticUrl, null);
        return null;
      }

      const getRes = await fetch(staticUrl, { method: 'GET' });
      if (!getRes.ok) {
        staticAudioCache.set(staticUrl, null);
        return null;
      }

      const rawBlob = await getRes.blob();
      if (!(await isValidAudioBlob(rawBlob))) {
        staticAudioCache.set(staticUrl, null);
        return null;
      }

      const audioBlob =
        rawBlob.type && rawBlob.type.startsWith('audio/')
          ? rawBlob
          : new Blob([rawBlob], { type: 'audio/wav' });
      staticAudioCache.set(staticUrl, audioBlob);
      return audioBlob;
    } catch {
      return null;
    }
  })();

  staticAudioInFlight.set(staticUrl, loader);
  try {
    return await loader;
  } finally {
    staticAudioInFlight.delete(staticUrl);
  }
}

/**
 * Resolves a client-side Gemini API key in exact priority order:
 * 1. localStorage.getItem('GEMINI_API_KEY')
 * 2. import.meta.env.VITE_GEMINI_API_KEY
 * 3. process.env.API_KEY (safely defined via vite.config.ts)
 */
export function resolveClientGeminiApiKey(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(GEMINI_API_KEY_STORAGE_KEY)?.trim();
      if (stored) return stored;
    }
  } catch {
    // Ignore restricted storage environments
  }

  try {
    const viteKey = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env
      ?.VITE_GEMINI_API_KEY?.trim();
    if (viteKey) return viteKey;
  } catch {
    // Ignore
  }

  try {
    const procKey = typeof process !== 'undefined' ? process.env?.API_KEY?.trim() : '';
    if (procKey) return procKey;
  } catch {
    // Ignore
  }

  return '';
}

export function getSavedLocalApiKey(): string {
  try {
    return localStorage.getItem(GEMINI_API_KEY_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function saveLocalApiKey(key: string): void {
  try {
    const cleaned = key.trim();
    if (cleaned) {
      localStorage.setItem(GEMINI_API_KEY_STORAGE_KEY, cleaned);
    } else {
      localStorage.removeItem(GEMINI_API_KEY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function isRunningInExternalBrowser(): boolean {
  try {
    return typeof window !== 'undefined' && window.self === window.top;
  } catch {
    return false;
  }
}

// Shared AudioContext & unlocked HTMLAudioElement for reliable Chrome/Edge/Safari external tab playback
let sharedAudioContext: AudioContext | null = null;
let sharedAudioElement: HTMLAudioElement | null = null;

/**
 * Call synchronously inside user click event handlers BEFORE any async fetch()
 * so Chrome, Edge, and Safari/iOS keep audio playback unlocked after async TTS generation.
 */
export function unlockAudioPlayback(): void {
  if (typeof window === 'undefined') return;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      if (!sharedAudioContext) {
        sharedAudioContext = new AudioCtx();
      }
      if (sharedAudioContext.state === 'suspended') {
        void sharedAudioContext.resume().catch(() => {});
      }
    }
  } catch {
    // Ignore AudioContext errors
  }

  try {
    if (!sharedAudioElement) {
      sharedAudioElement = new Audio();
      sharedAudioElement.preload = 'auto';
    }
    // Prime element synchronously within the user gesture only if idle
    if (sharedAudioElement.paused && !sharedAudioElement.src) {
      sharedAudioElement.src = SILENT_WAV_DATA_URI;
      const playPromise = sharedAudioElement.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (sharedAudioElement && sharedAudioElement.src === SILENT_WAV_DATA_URI) {
              sharedAudioElement.pause();
            }
          })
          .catch(() => {});
      }
    }
  } catch {
    // Ignore priming errors
  }
}

function openAudioDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

function makeCacheKey(text: string, voice: VoiceOption): string {
  return `${voice}::${text.trim()}`;
}

async function readFromIndexedDb(key: string): Promise<Blob | null> {
  const db = await openAudioDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const result = req.result;
        resolve(result instanceof Blob ? result : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeToIndexedDb(key: string, blob: Blob): Promise<void> {
  const db = await openAudioDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function writeAsciiString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function parseSampleRate(mimeType?: string): number {
  if (!mimeType) return 24000;
  const match = mimeType.match(/rate=(\d+)/i);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 24000;
}

/**
 * Converts base64-encoded raw 16-bit little-endian mono PCM audio (default 24000Hz)
 * returned by Gemini TTS into a valid, playable & downloadable `audio/wav` Blob
 * by prepending a standard 44-byte RIFF/WAV header.
 */
export function pcmToWavBlob(base64Pcm: string, sampleRate = 24000): Blob {
  const binaryStr = atob(base64Pcm);
  const pcmBytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    pcmBytes[i] = binaryStr.charCodeAt(i);
  }

  // If the bytes already carry a valid RIFF/WAVE header, return directly
  if (
    pcmBytes.length >= 12 &&
    pcmBytes[0] === 0x52 && // R
    pcmBytes[1] === 0x49 && // I
    pcmBytes[2] === 0x46 && // F
    pcmBytes[3] === 0x46 && // F
    pcmBytes[8] === 0x57 && // W
    pcmBytes[9] === 0x41 && // A
    pcmBytes[10] === 0x56 && // V
    pcmBytes[11] === 0x45 // E
  ) {
    return new Blob([pcmBytes], { type: 'audio/wav' });
  }

  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBytes.byteLength;

  const wavBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wavBuffer);

  // RIFF chunk descriptor
  writeAsciiString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAsciiString(view, 8, 'WAVE');

  // fmt sub-chunk
  writeAsciiString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // AudioFormat = 1 (Linear PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  // data sub-chunk
  writeAsciiString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  new Uint8Array(wavBuffer, 44).set(pcmBytes);

  return new Blob([wavBuffer], { type: 'audio/wav' });
}

class TtsApiError extends Error {
  code?: string;
  status?: number;
  constructor(message: string, opts?: { code?: string; status?: number }) {
    super(message);
    this.code = opts?.code;
    this.status = opts?.status;
  }
}

async function fetchDirectGeminiTts(text: string, voice: VoiceOption, apiKey: string): Promise<Blob> {
  const attempts: { model: string; voiceName: string; promptText: string }[] = [
    {
      model: 'gemini-2.5-flash-preview-tts',
      voiceName: voice,
      promptText: `Read aloud in clear standard Mandarin Chinese: ${text}`,
    },
    {
      model: 'gemini-3.8-flash-lite-tts',
      voiceName: DIRECT_FAILOVER_VOICE_MAP[voice] ?? 'Kore',
      promptText: text,
    },
    {
      model: 'gemini-3.8-flash-tts',
      voiceName: DIRECT_FAILOVER_VOICE_MAP[voice] ?? 'Kore',
      promptText: text,
    },
  ];

  let lastError: unknown;

  for (const cfg of attempts) {
    for (let retry = 0; retry < 3; retry++) {
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.model}:generateContent`;

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [{ text: cfg.promptText }],
              },
            ],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: cfg.voiceName,
                  },
                },
              },
            },
          }),
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          let upstreamMsg = '';
          try {
            const parsed = JSON.parse(errText);
            upstreamMsg = parsed?.error?.message ?? '';
          } catch {
            upstreamMsg = errText.slice(0, 140);
          }

          // Automatic retry on transient HTTP 503 / 502 / 504
          if ((res.status === 503 || res.status === 502 || res.status === 504) && retry < 2) {
            await delay(900 * (retry + 1));
            continue;
          }

          console.error('[Direct Gemini TTS Error]', {
            model: cfg.model,
            status: res.status,
            upstreamMsg,
            errText,
          });
          if (
            res.status === 401 ||
            res.status === 403 ||
            (res.status === 400 && (errText.includes('API_KEY_INVALID') || errText.includes('API key')))
          ) {
            throw new TtsApiError(
              'مفتاح Gemini API غير صالح أو لا يملك صلاحية الوصول. يرجى مراجعته من «إعدادات الصوت / API Key».',
              { code: 'INVALID_API_KEY', status: res.status }
            );
          }
          if (res.status === 429) {
            const isDaily = errText.includes('PerDay') || errText.includes('per day');
            lastError = new TtsApiError(
              isDaily
                ? 'تم استنفاد الحصة المجانية اليومية لصوت Gemini على هذا المشروع (10 طلبات/يوم لكل نموذج). استخدم مفتاحاً من مشروع آخر أو فعّل الفوترة في Google AI Studio.'
                : 'تم تجاوز حد الطلبات المؤقت (429) لمفتاح Gemini API. انتظر دقيقة ثم حاول مجدداً.',
              { code: isDaily ? 'DAILY_QUOTA_EXCEEDED' : 'RATE_LIMITED', status: 429 }
            );
            break;
          }
          lastError = new TtsApiError(
            `تعذر توليد الصوت من Gemini API (HTTP ${res.status}${upstreamMsg ? `: ${upstreamMsg.slice(0, 80)}` : ''}).`,
            { status: res.status }
          );
          break;
        }

        const json = (await res.json()) as {
          candidates?: Array<{
            content?: {
              parts?: Array<{
                inlineData?: { data?: string; mimeType?: string };
              }>;
            };
          }>;
        };
        const parts = json?.candidates?.[0]?.content?.parts ?? [];
        const audioPart = parts.find((p) => p.inlineData?.data);
        const base64Audio = audioPart?.inlineData?.data;
        if (!base64Audio) {
          lastError = new Error(`EMPTY_AUDIO_RESPONSE (${cfg.model})`);
          break;
        }

        return pcmToWavBlob(base64Audio, parseSampleRate(audioPart?.inlineData?.mimeType));
      } catch (err) {
        if (err instanceof TtsApiError && err.code === 'INVALID_API_KEY') {
          throw err;
        }
        lastError = err;
        if (retry < 2) {
          await delay(800 * (retry + 1));
          continue;
        }
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('تعذر توليد الصوت عبر Gemini.');
}

export interface AudioFetchOptions {
  /** Pre-bundled static WAV path (e.g. /audio/q1.wav) to check before calling Gemini TTS */
  staticUrl?: string;
  /** Skip checking static pre-bundled audio (used by ZIP pack exporter to generate fresh TTS files) */
  skipStatic?: boolean;
  /** Maximum attempts on transient HTTP 503/502/504 errors (default 3) */
  maxRetries?: number;
}

export async function getMandarinAudioBlob(
  text: string,
  voice: VoiceOption,
  options?: AudioFetchOptions
): Promise<Blob> {
  // 1. Primary source for pre-loaded BAZZ items: pre-bundled static audio inside public/audio/
  if (options?.staticUrl && !options?.skipStatic) {
    const staticBlob = await tryLoadStaticAudioBlob(options.staticUrl);
    if (staticBlob) {
      return staticBlob;
    }
  }

  const cleanText = text.trim();
  const key = makeCacheKey(cleanText, voice);

  const memBlob = memoryCache.get(key);
  if (memBlob) return memBlob;

  const dbBlob = await readFromIndexedDb(key);
  if (dbBlob) {
    memoryCache.set(key, dbBlob);
    return dbBlob;
  }

  const existingPromise = inFlightRequests.get(key);
  if (existingPromise) return existingPromise;

  const maxAttempts = Math.max(1, options?.maxRetries ?? 3);

  const fetchPromise = (async () => {
    const clientApiKey = resolveClientGeminiApiKey();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (clientApiKey) {
      headers['x-gemini-api-key'] = clientApiKey;
    }

    let response: Response | null = null;
    let serverNetworkError: unknown = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        response = await fetch('/api/tts', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({ text: cleanText, voice }),
        });
        if (response.ok || (response.status !== 502 && response.status !== 503 && response.status !== 504)) {
          break;
        }
      } catch (netErr) {
        serverNetworkError = netErr;
        if (attempt === maxAttempts) break;
      }
      if (attempt < maxAttempts) {
        await delay(750 * attempt);
      }
    }

    // If backend /api/tts is unavailable (e.g., standalone static tab or redirected proxy)
    // and we have a client-side API key, call Gemini REST API directly.
    const serverContentType = response?.headers.get('content-type') ?? '';
    const serverReturnedNonJsonFailure =
      response !== null && !response.ok && !serverContentType.includes('application/json');

    if ((!response || serverReturnedNonJsonFailure || response.status === 404 || response.status === 405) && clientApiKey) {
      console.warn('[TTS] /api/tts unavailable in external browser; using direct Gemini API with user key.');
      const directBlob = await fetchDirectGeminiTts(cleanText, voice, clientApiKey);
      memoryCache.set(key, directBlob);
      await writeToIndexedDb(key, directBlob);
      return directBlob;
    }

    if (!response) {
      console.error('[Gemini TTS Network Error]', serverNetworkError);
      throw new TtsApiError(
        clientApiKey
          ? 'تعذر الاتصال بخادم الصوت. تحقق من الاتصال بالإنترنت.'
          : 'تعذر الاتصال بخادم الصوت. أضف مفتاح Gemini API من «إعدادات الصوت / API Key» للتشغيل في المتصفح الخارجي.',
        { code: clientApiKey ? 'NETWORK_ERROR' : 'MISSING_API_KEY' }
      );
    }

    if (!response.ok) {
      let errorMsg = 'تعذر توليد الصوت الصيني. يرجى المحاولة مرة أخرى.';
      let code: string | undefined;
      let detail = `HTTP ${response.status}`;

      if (serverContentType.includes('application/json')) {
        try {
          const errJson = await response.json();
          if (typeof errJson?.error === 'string') errorMsg = errJson.error;
          if (typeof errJson?.code === 'string') code = errJson.code;
          if (typeof errJson?.detail === 'string') detail = errJson.detail;
        } catch {
          // Ignore JSON parse errors
        }
      } else if (!clientApiKey) {
        code = 'MISSING_API_KEY';
        errorMsg = 'لتشغيل الصوت في متصفح خارجي، أدخل مفتاح Gemini API من «إعدادات الصوت / API Key».';
      }

      console.error('[Gemini TTS Client Error]', {
        status: response.status,
        voice,
        text: cleanText,
        code,
        errorMsg,
        detail,
      });

      // If server lacked a key or returned non-JSON proxy error, try direct call if user supplied a key
      if (clientApiKey && code !== 'INVALID_API_KEY' && response.status >= 500) {
        const directBlob = await fetchDirectGeminiTts(cleanText, voice, clientApiKey);
        memoryCache.set(key, directBlob);
        await writeToIndexedDb(key, directBlob);
        return directBlob;
      }

      throw new TtsApiError(errorMsg, { code, status: response.status });
    }

    let wavBlob: Blob;
    if (serverContentType.includes('application/json')) {
      const data = (await response.json()) as {
        audioBase64?: string;
        sampleRate?: number;
      };
      if (!data?.audioBase64) {
        const err = new Error('استجابة الصوت من Gemini غير مكتملة.');
        console.error('[Gemini TTS Client Error]', err, data);
        throw err;
      }
      wavBlob = pcmToWavBlob(data.audioBase64, data.sampleRate ?? 24000);
    } else if (serverContentType.includes('audio/')) {
      const rawBlob = await response.blob();
      wavBlob = rawBlob.type === 'audio/wav' ? rawBlob : new Blob([rawBlob], { type: 'audio/wav' });
    } else {
      // Proxy returned HTML (e.g. login redirect in standalone tab) instead of JSON/audio
      if (clientApiKey) {
        wavBlob = await fetchDirectGeminiTts(cleanText, voice, clientApiKey);
      } else {
        throw new TtsApiError(
          'لتشغيل الصوت في نافذة متصفح خارجية، يرجى إضافة مفتاح Gemini API من «إعدادات الصوت / API Key».',
          { code: 'MISSING_API_KEY' }
        );
      }
    }

    memoryCache.set(key, wavBlob);
    await writeToIndexedDb(key, wavBlob);
    return wavBlob;
  })();

  inFlightRequests.set(key, fetchPromise);
  try {
    return await fetchPromise;
  } finally {
    inFlightRequests.delete(key);
  }
}

export function sanitizeFilename(text: string, fallback = 'mandarin-audio'): string {
  const cleaned = text
    .trim()
    .replace(/[\\/:*?"<>|؟?!！。，、（）()\s]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 42);
  return cleaned || fallback;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const safeName = filename.endsWith('.wav') || filename.endsWith('.zip') ? filename : `${filename}.wav`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 1500);
}

// Single active playback controller (handles both WAV <audio> and fallback SpeechSynthesis)
let activeObjectUrl: string | null = null;
let activeSessionId = 0;

export function stopActiveAudio(): void {
  activeSessionId += 1;
  if (sharedAudioElement) {
    sharedAudioElement.pause();
    sharedAudioElement.onended = null;
    sharedAudioElement.onerror = null;
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }
}

export function updateActivePlaybackSpeed(speed: PlaybackSpeed): void {
  if (sharedAudioElement) {
    sharedAudioElement.playbackRate = speed;
  }
}

function speakWithBrowserFallback(
  text: string,
  speed: PlaybackSpeed,
  voicePref: VoiceOption,
  sessionId: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (sessionId !== activeSessionId) {
      resolve();
      return;
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      reject(new Error('المتصفح لا يدعم النطق الاحتياطي (speechSynthesis).'));
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'zh-CN';
      utterance.rate = speed;

      const voices = window.speechSynthesis.getVoices();
      const zhVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('zh'));
      if (zhVoices.length > 0) {
        const cnVoices = zhVoices.filter((v) => v.lang.toLowerCase().includes('cn'));
        const pool = cnVoices.length > 0 ? cnVoices : zhVoices;
        const preferred =
          voicePref === 'Fenrir'
            ? pool.find((v) => /male|kangkang|yunxi|yunjian|sinji|daniel/i.test(v.name))
            : pool.find((v) => /female|xiaoxiao|huihui|yaoyao|ting-?ting|mei-?jia|google 普通话/i.test(v.name));
        utterance.voice = preferred ?? pool[0];
      }

      utterance.onend = () => resolve();
      utterance.onerror = (ev) => {
        if (ev.error === 'canceled' || ev.error === 'interrupted') {
          resolve();
        } else {
          reject(new Error(`تعذر تشغيل الصوت الاحتياطي: ${ev.error}`));
        }
      };

      window.speechSynthesis.speak(utterance);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('تعذر تشغيل الصوت الاحتياطي.'));
    }
  });
}

function playBlobOnce(blob: Blob, speed: PlaybackSpeed, sessionId: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (sessionId !== activeSessionId) {
      resolve();
      return;
    }

    if (activeObjectUrl) {
      URL.revokeObjectURL(activeObjectUrl);
      activeObjectUrl = null;
    }

    const url = URL.createObjectURL(blob);
    activeObjectUrl = url;

    // Reuse the user-gesture-unlocked HTMLAudioElement for Safari/Edge/Chrome reliability
    const audio = sharedAudioElement ?? new Audio();
    sharedAudioElement = audio;
    audio.pause();
    audio.onended = null;
    audio.onerror = null;
    audio.src = url;
    audio.playbackRate = speed;

    const cleanup = () => {
      if (activeObjectUrl === url) {
        URL.revokeObjectURL(url);
        activeObjectUrl = null;
      }
      audio.onended = null;
      audio.onerror = null;
    };

    audio.onended = () => {
      cleanup();
      resolve();
    };

    audio.onerror = () => {
      cleanup();
      reject(new Error('تعذر تشغيل الملف الصوتي في المتصفح.'));
    };

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err) => {
        cleanup();
        reject(err instanceof Error ? err : new Error('تعذر تشغيل الصوت.'));
      });
    }
  });
}

export async function playMandarinText(
  text: string,
  voice: VoiceOption,
  speed: PlaybackSpeed,
  callbacks?: {
    onLoading?: () => void;
    onPlaying?: () => void;
    onEnded?: () => void;
    onFallback?: (reason: string, needsApiKey?: boolean) => void;
  },
  staticUrl?: string
): Promise<void> {
  // Synchronously unlock AudioContext & HTMLAudioElement inside the user click gesture
  unlockAudioPlayback();
  stopActiveAudio();
  const sessionId = activeSessionId;

  callbacks?.onLoading?.();
  try {
    const blob = await getMandarinAudioBlob(text, voice, { staticUrl });
    if (sessionId !== activeSessionId) return;

    callbacks?.onPlaying?.();
    await playBlobOnce(blob, speed, sessionId);
  } catch (err: unknown) {
    if (sessionId !== activeSessionId) return;
    if (err instanceof Error && err.name === 'NotAllowedError') {
      throw err;
    }

    console.error('[TTS Playback Fallback Triggered]', err);
    const needsApiKey =
      err instanceof TtsApiError &&
      (err.code === 'MISSING_API_KEY' || err.code === 'INVALID_API_KEY');
    const reason =
      err instanceof Error ? err.message : 'تعذر الاتصال بخدمة صوت Gemini.';
    callbacks?.onFallback?.(
      `${reason} — تم التبديل تلقائياً لصوت المتصفح الصيني (zh-CN) مؤقتاً.`,
      needsApiKey
    );
    callbacks?.onPlaying?.();
    await speakWithBrowserFallback(text, speed, voice, sessionId);
  } finally {
    if (sessionId === activeSessionId) {
      callbacks?.onEnded?.();
    }
  }
}

export type MandarinSequenceItem = string | { text: string; staticUrl?: string };

export async function playMandarinSequence(
  items: MandarinSequenceItem[],
  voice: VoiceOption,
  speed: PlaybackSpeed,
  callbacks?: {
    onLoading?: () => void;
    onStepPlaying?: (index: number) => void;
    onEnded?: () => void;
    onFallback?: (reason: string, needsApiKey?: boolean) => void;
  },
  pauseMs = 450
): Promise<void> {
  unlockAudioPlayback();
  stopActiveAudio();
  const sessionId = activeSessionId;

  const normalized = items.map((entry) =>
    typeof entry === 'string' ? { text: entry, staticUrl: undefined } : entry
  );

  callbacks?.onLoading?.();
  let useFallback = false;
  const blobs: Blob[] = [];

  try {
    for (const step of normalized) {
      if (sessionId !== activeSessionId) return;
      const blob = await getMandarinAudioBlob(step.text, voice, { staticUrl: step.staticUrl });
      blobs.push(blob);
    }
  } catch (err: unknown) {
    if (sessionId !== activeSessionId) return;
    console.error('[TTS Sequence Fallback Triggered]', err);
    const needsApiKey =
      err instanceof TtsApiError &&
      (err.code === 'MISSING_API_KEY' || err.code === 'INVALID_API_KEY');
    const reason =
      err instanceof Error ? err.message : 'تعذر الاتصال بخدمة صوت Gemini.';
    callbacks?.onFallback?.(
      `${reason} — تم التبديل تلقائياً لصوت المتصفح الصيني (zh-CN) مؤقتاً.`,
      needsApiKey
    );
    useFallback = true;
  }

  try {
    for (let i = 0; i < normalized.length; i++) {
      if (sessionId !== activeSessionId) return;
      callbacks?.onStepPlaying?.(i);
      if (useFallback) {
        await speakWithBrowserFallback(normalized[i].text, speed, voice, sessionId);
      } else {
        await playBlobOnce(blobs[i], speed, sessionId);
      }
      if (i < normalized.length - 1 && sessionId === activeSessionId) {
        await new Promise((r) => setTimeout(r, pauseMs));
      }
    }
  } finally {
    if (sessionId === activeSessionId) {
      callbacks?.onEnded?.();
    }
  }
}
