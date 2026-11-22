export type VoiceOption = 'Kore' | 'Charon';
export type PlaybackSpeed = 0.75 | 0.9 | 1.0 | 1.2;

export const VOICE_OPTIONS: { id: VoiceOption; labelAr: string; labelEn: string }[] = [
  { id: 'Kore', labelAr: 'صوت نسائي', labelEn: 'Female' },
  { id: 'Charon', labelAr: 'صوت رجالي', labelEn: 'Male' },
];

export const SPEED_OPTIONS: PlaybackSpeed[] = [0.75, 0.9, 1.0, 1.2];

const DB_NAME = 'bazz_mandarin_audio_cache_v1';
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
    const response = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleanText, voice }),
    });

    if (!response.ok) {
      let errorMsg = 'تعذر توليد الصوت الصيني. يرجى المحاولة مرة أخرى.';
      try {
        const errJson = await response.json();
        if (typeof errJson?.error === 'string') {
          errorMsg = errJson.error;
        }
      } catch {
        // Ignore JSON parse errors on non-JSON error responses
      }
      throw new Error(errorMsg);
    }

    const rawBlob = await response.blob();
    const wavBlob = rawBlob.type === 'audio/wav' ? rawBlob : new Blob([rawBlob], { type: 'audio/wav' });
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

// Single active playback controller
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
}

export function updateActivePlaybackSpeed(speed: PlaybackSpeed): void {
  if (activeAudio) {
    activeAudio.playbackRate = speed;
  }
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
      // Autoplay restriction errors should not look like API crashes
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
  }
): Promise<void> {
  stopActiveAudio();
  const sessionId = activeSessionId;

  callbacks?.onLoading?.();
  const blob = await getMandarinAudioBlob(text, voice);
  if (sessionId !== activeSessionId) return;

  callbacks?.onPlaying?.();
  try {
    await playBlobOnce(blob, speed, sessionId);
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
  },
  pauseMs = 450
): Promise<void> {
  stopActiveAudio();
  const sessionId = activeSessionId;

  callbacks?.onLoading?.();
  const blobs: Blob[] = [];
  for (const text of texts) {
    if (sessionId !== activeSessionId) return;
    const blob = await getMandarinAudioBlob(text, voice);
    blobs.push(blob);
  }

  try {
    for (let i = 0; i < blobs.length; i++) {
      if (sessionId !== activeSessionId) return;
      callbacks?.onStepPlaying?.(i);
      await playBlobOnce(blobs[i], speed, sessionId);
      if (i < blobs.length - 1 && sessionId === activeSessionId) {
        await new Promise((r) => setTimeout(r, pauseMs));
      }
    }
  } finally {
    if (sessionId === activeSessionId) {
      callbacks?.onEnded?.();
    }
  }
}
