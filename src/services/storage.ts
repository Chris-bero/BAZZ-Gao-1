import { CustomStudySentence, DEFAULT_BOOKMARK_IDS } from '../data';
import { PlaybackSpeed, VoiceOption } from './audioEngine';

const KEYS = {
  BOOKMARKS: 'bazz_bookmarks_v1',
  EDITED_ANSWERS: 'bazz_edited_answers_v1',
  CUSTOM_SENTENCES: 'bazz_custom_sentences_v1',
  AUDIO_PREFS: 'bazz_audio_prefs_v1',
} as const;

export interface EditedAnswer {
  answerZh: string;
  answerPinyin: string;
  answerAr: string;
}

export interface AudioPrefs {
  voice: VoiceOption;
  speed: PlaybackSpeed;
}

export function loadBookmarks(): string[] {
  try {
    const raw = localStorage.getItem(KEYS.BOOKMARKS);
    if (!raw) {
      return [...DEFAULT_BOOKMARK_IDS];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [...DEFAULT_BOOKMARK_IDS];
  } catch {
    return [...DEFAULT_BOOKMARK_IDS];
  }
}

export function saveBookmarks(ids: string[]): void {
  try {
    localStorage.setItem(KEYS.BOOKMARKS, JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadEditedAnswers(): Record<string, EditedAnswer> {
  try {
    const raw = localStorage.getItem(KEYS.EDITED_ANSWERS);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveEditedAnswers(edits: Record<string, EditedAnswer>): void {
  try {
    localStorage.setItem(KEYS.EDITED_ANSWERS, JSON.stringify(edits));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCustomSentences(): CustomStudySentence[] {
  try {
    const raw = localStorage.getItem(KEYS.CUSTOM_SENTENCES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomSentences(sentences: CustomStudySentence[]): void {
  try {
    localStorage.setItem(KEYS.CUSTOM_SENTENCES, JSON.stringify(sentences));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAudioPrefs(): AudioPrefs {
  try {
    const raw = localStorage.getItem(KEYS.AUDIO_PREFS);
    if (!raw) return { voice: 'Aoede', speed: 0.9 };
    const parsed = JSON.parse(raw);
    const voice: VoiceOption =
      parsed?.voice === 'Fenrir' || parsed?.voice === 'Charon' ? 'Fenrir' : 'Aoede';
    const validSpeeds: PlaybackSpeed[] = [0.75, 0.9, 1.0, 1.2];
    const speed: PlaybackSpeed = validSpeeds.includes(parsed?.speed) ? parsed.speed : 0.9;
    return { voice, speed };
  } catch {
    return { voice: 'Aoede', speed: 0.9 };
  }
}

export function saveAudioPrefs(prefs: AudioPrefs): void {
  try {
    localStorage.setItem(KEYS.AUDIO_PREFS, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}
