export type VoiceOption = 'Aoede' | 'Fenrir';
export type PlaybackSpeed = 0.75 | 0.9 | 1.0 | 1.2;

export const VOICE_OPTIONS: { id: VoiceOption; labelAr: string; labelEn: string }[] = [
  { id: 'Aoede', labelAr: 'صوت نسائي (Aoede)', labelEn: 'Female' },
  { id: 'Fenrir', labelAr: 'صوت رجالي (Fenrir)', labelEn: 'Male' },
];

export const SPEED_OPTIONS: PlaybackSpeed[] = [0.75, 0.9, 1.0, 1.2];

const DB_NAME = 'bazz_mandarin_audio_cache_v2';
const STORE_NAME = 'audio_clips';

const memoryCache = new Map<string, Blob>();
const inFlightRequests = new Map<string, Promise<Blob>>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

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
        if (result instanceof Blob) {
          resolve(result);
        } else {
          resolve(null);
        }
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
  view.setUint32(16, 16, true); // PCM subchunk1 size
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

export async function isAudioCached(text: string, voice: VoiceOption): Promise<boolean> {
  const key = makeCacheKey(text, voice);
  if (memoryCache.has(key)) return true;
  const dbBlob = await readFromIndexedDb(key);
  if (dbBlob) {
    memoryCache.set(key, dbBlob);
    return true;
  }
  return false;
}

export async function getMandarinAudioBlob(text: string, voice: VoiceOption): Promise<Blob> {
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

  const fetchPromise = (async () => {
    let response: Response | null = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        response = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: cleanText, voice }),
        });
        if (response.ok || (response.status !== 502 && response.status !== 503 && response.status !== 504)) {
          break;
        }
      } catch (netErr) {
        if (attempt === 2) throw netErr;
      }
      await new Promise((r) => setTimeout(r, 350));
    }

    if (!response) {
      throw new Error('تعذر الاتصال بخادم الصوت.');
    }

    if (!response.ok) {
      let errorMsg = 'تعذر توليد الصوت الصيني. يرجى المحاولة مرة أخرى.';
      let detail = `HTTP ${response.status}`;
      try {
        const errJson = await response.json();
        if (typeof errJson?.error === 'string') {
          errorMsg = errJson.error;
        }
        if (typeof errJson?.detail === 'string') {
          detail = errJson.detail;
        }
      } catch {
        // Ignore non-JSON body
      }
      console.error('[Gemini TTS Client Error]', {
        status: response.status,
        voice,
        text: cleanText,
        errorMsg,
        detail,
      });
      throw new Error(errorMsg);
    }

    const contentType = response.headers.get('content-type') ?? '';
    let wavBlob: Blob;

    if (contentType.includes('application/json')) {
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
    } else {
      const rawBlob = await response.blob();
      wavBlob = rawBlob.type === 'audio/wav' ? rawBlob : new Blob([rawBlob], { type: 'audio/wav' });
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
let activeAudio: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let activeSessionId = 0;

export function stopActiveAudio(): void {
  activeSessionId += 1;
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.onended = null;
    activeAudio.onerror = null;
    activeAudio = null;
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
  if (activeAudio) {
    activeAudio.playbackRate = speed;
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

    if (activeAudio) {
      activeAudio.pause();
      activeAudio = null;
    }
    if (activeObjectUrl) {
      URL.revokeObjectURL(activeObjectUrl);
      activeObjectUrl = null;
    }

    const url = URL.createObjectURL(blob);
    activeObjectUrl = url;
    const audio = new Audio(url);
    audio.playbackRate = speed;
    activeAudio = audio;

    audio.onended = () => {
      if (activeAudio === audio) {
        activeAudio = null;
      }
      if (activeObjectUrl === url) {
        URL.revokeObjectURL(url);
        activeObjectUrl = null;
      }
      resolve();
    };

    audio.onerror = () => {
      if (activeAudio === audio) {
        activeAudio = null;
      }
      if (activeObjectUrl === url) {
        URL.revokeObjectURL(url);
        activeObjectUrl = null;
      }
      reject(new Error('تعذر تشغيل الملف الصوتي في المتصفح.'));
    };

    audio.play().catch((err) => {
      if (activeAudio === audio) {
        activeAudio = null;
      }
      if (activeObjectUrl === url) {
        URL.revokeObjectURL(url);
        activeObjectUrl = null;
      }
      reject(err instanceof Error ? err : new Error('تعذر تشغيل الصوت.'));
    });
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
    onFallback?: (reason: string) => void;
  }
): Promise<void> {
  stopActiveAudio();
  const sessionId = activeSessionId;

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

    console.error('[TTS Playback Fallback Triggered]', err);
    const reason =
      err instanceof Error ? err.message : 'تعذر الاتصال بخدمة صوت Gemini.';
    callbacks?.onFallback?.(
      `${reason} — تم التبديل تلقائياً لصوت المتصفح الصيني (zh-CN) مؤقتاً.`
    );
    callbacks?.onPlaying?.();
    await speakWithBrowserFallback(text, speed, voice, sessionId);
  } finally {
    if (sessionId === activeSessionId) {
      callbacks?.onEnded?.();
    }
  }
}

export async function playMandarinSequence(
  texts: string[],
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
  stopActiveAudio();
  const sessionId = activeSessionId;

  callbacks?.onLoading?.();
  let useFallback = false;
  const blobs: Blob[] = [];

  try {
    for (const text of texts) {
      if (sessionId !== activeSessionId) return;
      const blob = await getMandarinAudioBlob(text, voice);
      blobs.push(blob);
    }
  } catch (err: unknown) {
    if (sessionId !== activeSessionId) return;
    console.error('[TTS Sequence Fallback Triggered]', err);
    const reason =
      err instanceof Error ? err.message : 'تعذر الاتصال بخدمة صوت Gemini.';
    callbacks?.onFallback?.(
      `${reason} — تم التبديل تلقائياً لصوت المتصفح الصيني (zh-CN) مؤقتاً.`
    );
    useFallback = true;
  }

  try {
    for (let i = 0; i < texts.length; i++) {
      if (sessionId !== activeSessionId) return;
      callbacks?.onStepPlaying?.(i);
      if (useFallback) {
        await speakWithBrowserFallback(texts[i], speed, voice, sessionId);
      } else {
        await playBlobOnce(blobs[i], speed, sessionId);
      }
      if (i < texts.length - 1 && sessionId === activeSessionId) {
        await new Promise((r) => setTimeout(r, pauseMs));
      }
    }
  } finally {
    if (sessionId === activeSessionId) {
      callbacks?.onEnded?.();
    }
  }
}
