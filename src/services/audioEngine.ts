export type VoiceOption = 'Aoede' | 'Fenrir';
export type PlaybackSpeed = 0.5 | 0.65 | 0.75 | 0.9 | 1.0 | 1.2 | 1.35 | 1.5;

export const VOICE_OPTIONS: { id: VoiceOption; labelAr: string; labelEn: string }[] = [
  { id: 'Aoede', labelAr: 'صوت نسائي (Aoede)', labelEn: 'Female' },
  { id: 'Fenrir', labelAr: 'صوت رجالي (Fenrir)', labelEn: 'Male' },
];

export const SPEED_OPTIONS: PlaybackSpeed[] = [0.5, 0.65, 0.75, 0.9, 1.0, 1.2, 1.35, 1.5];

const DB_NAME = 'bazz_mandarin_audio_cache_v2';
const STORE_NAME = 'audio_clips';

// Tiny valid 1-sample silent WAV used to unlock HTMLAudioElement synchronously inside user click gestures
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=';

const memoryCache = new Map<string, Blob>();
const inFlightRequests = new Map<string, Promise<Blob>>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Shared AudioContext & unlocked HTMLAudioElement for reliable Chrome/Edge/Safari playback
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

export interface AudioFetchOptions {
  /** Maximum attempts on transient HTTP 503/502/504 errors (default 3) */
  maxRetries?: number;
}

export async function getMandarinAudioBlob(
  text: string,
  voice: VoiceOption,
  options?: AudioFetchOptions
): Promise<Blob> {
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
    let response: Response | null = null;
    let serverNetworkError: unknown = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        response = await fetch('/api/tts', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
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

    if (!response) {
      console.warn('[Gemini TTS Network Error]', serverNetworkError);
      throw new TtsApiError('تعذر الاتصال بخادم الصوت. تحقق من الاتصال بالإنترنت.', {
        code: 'NETWORK_ERROR',
      });
    }

    const serverContentType = response.headers.get('content-type') ?? '';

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
      }

      if (response.status === 429) {
        console.warn('[Gemini TTS Quota Limit]', { status: response.status, code, voice, text: cleanText });
      } else {
        console.error('[Gemini TTS Client Error]', {
          status: response.status,
          voice,
          text: cleanText,
          code,
          errorMsg,
          detail,
        });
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
        throw new Error('استجابة الصوت من Gemini غير مكتملة.');
      }
      wavBlob = pcmToWavBlob(data.audioBase64, data.sampleRate ?? 24000);
    } else if (serverContentType.includes('audio/')) {
      const rawBlob = await response.blob();
      wavBlob = rawBlob.type === 'audio/wav' ? rawBlob : new Blob([rawBlob], { type: 'audio/wav' });
    } else {
      throw new TtsApiError('تعذر توليد الملف الصوتي حالياً.', { code: 'INVALID_RESPONSE' });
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

// Single active playback controller (handles static WAV <audio>, blob <audio>, and fallback SpeechSynthesis)
let activeObjectUrl: string | null = null;
let activeDirectAudio: HTMLAudioElement | null = null;
let activeSessionId = 0;

export function stopActiveAudio(): void {
  activeSessionId += 1;
  if (activeDirectAudio) {
    activeDirectAudio.pause();
    activeDirectAudio.onended = null;
    activeDirectAudio.onerror = null;
    activeDirectAudio.onplaying = null;
    activeDirectAudio.onloadedmetadata = null;
    activeDirectAudio = null;
  }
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
  if (activeDirectAudio) {
    activeDirectAudio.defaultPlaybackRate = speed;
    activeDirectAudio.playbackRate = speed;
  }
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
      resolve();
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

function playStaticUrlOnce(
  url: string,
  speed: PlaybackSpeed,
  sessionId: number,
  onStarted?: () => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (sessionId !== activeSessionId) {
      resolve();
      return;
    }

    const audio = new Audio(url);
    audio.defaultPlaybackRate = speed;
    audio.playbackRate = speed;
    activeDirectAudio = audio;

    let settled = false;
    const cleanup = () => {
      audio.onended = null;
      audio.onerror = null;
      audio.onplaying = null;
      audio.onloadedmetadata = null;
      if (activeDirectAudio === audio) {
        activeDirectAudio = null;
      }
    };

    audio.onloadedmetadata = () => {
      if (sessionId === activeSessionId) {
        audio.playbackRate = speed;
      }
    };

    audio.onplaying = () => {
      if (sessionId === activeSessionId) {
        audio.playbackRate = speed;
        onStarted?.();
      }
    };

    audio.onended = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    audio.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`STATIC_AUDIO_FAILED:${url}`));
    };

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err instanceof Error ? err : new Error(`STATIC_AUDIO_FAILED:${url}`));
      });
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
    audio.defaultPlaybackRate = speed;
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

export interface PlayMandarinOptions {
  /** Pre-bundled static WAV path inside public/audio/ (played directly via new Audio(url), zero API calls) */
  staticUrl?: string;
  /** When true (Tab 1 & Tab 2 lessons), never call Gemini API; fall back quietly to browser zh-CN speech only */
  staticOnly?: boolean;
}

export async function playMandarinText(
  text: string,
  voice: VoiceOption,
  speed: PlaybackSpeed,
  callbacks?: {
    onLoading?: () => void;
    onPlaying?: () => void;
    onEnded?: () => void;
    onFallback?: (reason: string) => void;
  },
  options?: PlayMandarinOptions
): Promise<void> {
  // Synchronously unlock AudioContext & HTMLAudioElement inside the user click gesture
  unlockAudioPlayback();
  stopActiveAudio();
  const sessionId = activeSessionId;

  const staticUrl = options?.staticUrl;
  const staticOnly = Boolean(options?.staticOnly || staticUrl);

  // Direct static /audio/*.wav playback path for BAZZ 1 & BAZZ 2 lessons (no HEAD check, no Gemini API)
  if (staticOnly) {
    try {
      if (staticUrl) {
        callbacks?.onLoading?.();
        await playStaticUrlOnce(staticUrl, speed, sessionId, () => {
          callbacks?.onPlaying?.();
        });
      } else {
        callbacks?.onPlaying?.();
        await speakWithBrowserFallback(text, speed, voice, sessionId);
      }
    } catch (err: unknown) {
      if (sessionId !== activeSessionId) return;
      if (err instanceof Error && err.name === 'NotAllowedError') {
        throw err;
      }
      // Quietly fall back only to local browser zh-CN speechSynthesis without showing API error banners
      console.warn('[Static Audio Fallback -> zh-CN speechSynthesis]', staticUrl ?? text);
      callbacks?.onPlaying?.();
      await speakWithBrowserFallback(text, speed, voice, sessionId).catch(() => {});
    } finally {
      if (sessionId === activeSessionId) {
        callbacks?.onEnded?.();
      }
    }
    return;
  }

  // Custom Generator tab path (uses Gemini TTS with quiet browser fallback)
  callbacks?.onLoading?.();
  try {
    const blob = await getMandarinAudioBlob(text, voice);
    if (sessionId !== activeSessionId) return;

    callbacks?.onPlaying?.();
    await playBlobOnce(blob, speed, sessionId);
  } catch (err: unknown) {
    if (sessionId !== activeSessionId) return;
    if (err instanceof Error && err.name === 'NotAllowedError') {
      throw err;
    }

    console.warn('[Custom TTS Fallback -> zh-CN speechSynthesis]', err);
    callbacks?.onPlaying?.();
    await speakWithBrowserFallback(text, speed, voice, sessionId).catch(() => {});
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
    onFallback?: (reason: string) => void;
  },
  pauseMs = 450
): Promise<void> {
  unlockAudioPlayback();
  stopActiveAudio();
  const sessionId = activeSessionId;

  const normalized = items.map((entry) =>
    typeof entry === 'string' ? { text: entry, staticUrl: undefined } : entry
  );

  try {
    for (let i = 0; i < normalized.length; i++) {
      if (sessionId !== activeSessionId) return;
      const step = normalized[i];

      if (step.staticUrl) {
        callbacks?.onLoading?.();
        try {
          await playStaticUrlOnce(step.staticUrl, speed, sessionId, () => {
            callbacks?.onStepPlaying?.(i);
          });
        } catch (err: unknown) {
          if (sessionId !== activeSessionId) return;
          if (err instanceof Error && err.name === 'NotAllowedError') {
            throw err;
          }
          console.warn('[Static Sequence Step Fallback -> zh-CN speechSynthesis]', step.staticUrl);
          callbacks?.onStepPlaying?.(i);
          await speakWithBrowserFallback(step.text, speed, voice, sessionId).catch(() => {});
        }
      } else {
        callbacks?.onStepPlaying?.(i);
        await speakWithBrowserFallback(step.text, speed, voice, sessionId).catch(() => {});
      }

      if (i < normalized.length - 1 && sessionId === activeSessionId) {
        await delay(pauseMs);
      }
    }
  } finally {
    if (sessionId === activeSessionId) {
      callbacks?.onEnded?.();
    }
  }
}
