import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import {
  CustomStudySentence,
  INITIAL_CONVERSATION_ITEMS,
  INITIAL_READING_PASSAGES,
} from './data';
import {
  getMandarinAudioBlob,
  MandarinSequenceItem,
  PlaybackSpeed,
  PlayMandarinOptions,
  playMandarinSequence,
  playMandarinText,
  sanitizeFilename,
  stopActiveAudio,
  triggerBlobDownload,
  unlockAudioPlayback,
  updateActivePlaybackSpeed,
  VoiceOption,
} from './services/audioEngine';
import {
  EditedAnswer,
  loadAudioPrefs,
  loadBookmarks,
  loadCustomSentences,
  loadEditedAnswers,
  saveAudioPrefs,
  saveBookmarks,
  saveCustomSentences,
  saveEditedAnswers,
} from './services/storage';
import { AudioControlsBar } from './components/AudioControlsBar';
import { StudyBankTab } from './components/StudyBankTab';
import { ExamSimulatorTab } from './components/ExamSimulatorTab';
import { VoiceGeneratorTab } from './components/VoiceGeneratorTab';

type TabId = 'bank' | 'exam' | 'generator';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('bank');

  // Persisted study state
  const [bookmarkList, setBookmarkList] = useState<string[]>(() => loadBookmarks());
  const [editedAnswers, setEditedAnswers] = useState<Record<string, EditedAnswer>>(() =>
    loadEditedAnswers()
  );
  const [customSentences, setCustomSentences] = useState<CustomStudySentence[]>(() =>
    loadCustomSentences()
  );

  // Persisted audio preferences
  const initialPrefs = useMemo(() => loadAudioPrefs(), []);
  const [voice, setVoice] = useState<VoiceOption>(initialPrefs.voice);
  const [speed, setSpeed] = useState<PlaybackSpeed>(initialPrefs.speed);

  // Live audio playback & download UI state
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [activeAudioLabel, setActiveAudioLabel] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const bookmarksSet = useMemo(() => new Set(bookmarkList), [bookmarkList]);

  useEffect(() => {
    saveBookmarks(bookmarkList);
  }, [bookmarkList]);

  useEffect(() => {
    saveEditedAnswers(editedAnswers);
  }, [editedAnswers]);

  useEffect(() => {
    saveCustomSentences(customSentences);
  }, [customSentences]);

  useEffect(() => {
    saveAudioPrefs({ voice, speed });
  }, [voice, speed]);

  // Clean up audio on unmount
  useEffect(() => {
    return () => {
      stopActiveAudio();
    };
  }, []);

  const handleStopAudio = useCallback(() => {
    stopActiveAudio();
    setPlayingKey(null);
    setLoadingKey(null);
    setActiveAudioLabel(null);
  }, []);

  const handleVoiceChange = useCallback(
    (nextVoice: VoiceOption) => {
      handleStopAudio();
      setVoice(nextVoice);
    },
    [handleStopAudio]
  );

  const handleSpeedChange = useCallback((nextSpeed: PlaybackSpeed) => {
    setSpeed(nextSpeed);
    updateActivePlaybackSpeed(nextSpeed);
  }, []);

  const handleTabSwitch = (nextTab: TabId) => {
    handleStopAudio();
    setErrorBanner(null);
    setActiveTab(nextTab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleBookmark = useCallback((id: string) => {
    setBookmarkList((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const handleSaveEditedAnswer = useCallback((id: string, edited: EditedAnswer) => {
    setEditedAnswers((prev) => ({ ...prev, [id]: edited }));
  }, []);

  const handleResetEditedAnswer = useCallback((id: string) => {
    setEditedAnswers((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const handleSaveCustomSentence = useCallback(
    (sentence: CustomStudySentence, bookmarked: boolean) => {
      setCustomSentences((prev) => [sentence, ...prev]);
      if (bookmarked) {
        setBookmarkList((prev) => (prev.includes(sentence.id) ? prev : [...prev, sentence.id]));
      }
    },
    []
  );

  const handleDeleteCustomSentence = useCallback((id: string) => {
    setCustomSentences((prev) => prev.filter((s) => s.id !== id));
    setBookmarkList((prev) => prev.filter((b) => b !== id));
  }, []);

  const handlePlayText = useCallback(
    async (key: string, text: string, label: string, options?: PlayMandarinOptions) => {
      // Unlock AudioContext & HTMLAudioElement synchronously inside the user's click handler
      unlockAudioPlayback();
      setErrorBanner(null);
      try {
        await playMandarinText(
          text,
          voice,
          speed,
          {
            onLoading: () => {
              setLoadingKey(key);
              setPlayingKey(null);
              setActiveAudioLabel(label);
            },
            onPlaying: () => {
              setLoadingKey(null);
              setPlayingKey(key);
              setActiveAudioLabel(label);
            },
            onEnded: () => {
              setLoadingKey(null);
              setPlayingKey(null);
              setActiveAudioLabel(null);
            },
          },
          options
        );
      } catch (err: unknown) {
        setLoadingKey(null);
        setPlayingKey(null);
        setActiveAudioLabel(null);
        if (err instanceof Error && err.name === 'NotAllowedError') {
          throw err;
        }
        console.warn('[App Audio Playback Warning]', err);
      }
    },
    [voice, speed]
  );

  const handlePlaySequence = useCallback(
    async (key: string, sequenceItems: MandarinSequenceItem[], label: string) => {
      unlockAudioPlayback();
      setErrorBanner(null);
      try {
        await playMandarinSequence(sequenceItems, voice, speed, {
          onLoading: () => {
            setLoadingKey(key);
            setPlayingKey(null);
            setActiveAudioLabel(label);
          },
          onStepPlaying: () => {
            setLoadingKey(null);
            setPlayingKey(key);
            setActiveAudioLabel(label);
          },
          onEnded: () => {
            setLoadingKey(null);
            setPlayingKey(null);
            setActiveAudioLabel(null);
          },
        });
      } catch (err: unknown) {
        setLoadingKey(null);
        setPlayingKey(null);
        setActiveAudioLabel(null);
        if (err instanceof Error && err.name === 'NotAllowedError') {
          throw err;
        }
        console.warn('[App Audio Sequence Warning]', err);
      }
    },
    [voice, speed]
  );

  const handleDownloadAudio = useCallback(
    async (key: string, text: string, filenameBase: string) => {
      setErrorBanner(null);
      setDownloadingKey(key);
      try {
        const blob = await getMandarinAudioBlob(text, voice);
        triggerBlobDownload(blob, `${sanitizeFilename(filenameBase)}.wav`);
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : 'تعذر تحميل الملف الصوتي. يرجى المحاولة مرة أخرى.';
        setErrorBanner(message);
      } finally {
        setDownloadingKey(null);
      }
    },
    [voice]
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* Clean Minimal Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200/90">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8">
          {/* Brand Wordmark */}
          <button
            type="button"
            onClick={() => handleTabSwitch('bank')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            dir="ltr"
          >
            BAZZ <span className="font-zh text-[#0F4C81]">中文</span>
          </button>

          {/* Primary Text Navigation Tabs (Desktop) */}
          <nav className="hidden md:flex items-center gap-7" aria-label="الأقسام الرئيسية">
            <button
              type="button"
              onClick={() => handleTabSwitch('bank')}
              className={`py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'bank'
                  ? 'border-[#0F4C81] text-[#0F4C81]'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              بنك الأسئلة
            </button>
            <button
              type="button"
              onClick={() => handleTabSwitch('exam')}
              className={`py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'exam'
                  ? 'border-[#0F4C81] text-[#0F4C81]'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              امتحان الدكتور
            </button>
            <button
              type="button"
              onClick={() => handleTabSwitch('generator')}
              className={`py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'generator'
                  ? 'border-[#0F4C81] text-[#0F4C81]'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              مولد الصوتيات
            </button>
          </nav>
        </div>
      </header>

      {/* Mobile Tab Navigation */}
      <nav
        className="md:hidden bg-white border-b border-slate-200 px-4 py-1.5 flex items-center justify-between gap-2 overflow-x-auto"
        aria-label="التنقل على الهاتف"
      >
        <button
          type="button"
          onClick={() => handleTabSwitch('bank')}
          className={`flex-1 py-1.5 px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 text-center ${
            activeTab === 'bank'
              ? 'bg-[#0F4C81]/10 text-[#0F4C81] font-semibold'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          بنك الأسئلة
        </button>
        <button
          type="button"
          onClick={() => handleTabSwitch('exam')}
          className={`flex-1 py-1.5 px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 text-center ${
            activeTab === 'exam'
              ? 'bg-[#0F4C81]/10 text-[#0F4C81] font-semibold'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          امتحان الدكتور
        </button>
        <button
          type="button"
          onClick={() => handleTabSwitch('generator')}
          className={`flex-1 py-1.5 px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 text-center ${
            activeTab === 'generator'
              ? 'bg-[#0F4C81]/10 text-[#0F4C81] font-semibold'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          مولد الصوتيات
        </button>
      </nav>

      {/* Main Workspace */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-4 sm:py-5 space-y-4">
        {/* Global Voice & Speed Toolbar */}
        <AudioControlsBar
          voice={voice}
          speed={speed}
          activeAudioLabel={activeAudioLabel}
          isLoadingAudio={loadingKey !== null}
          onVoiceChange={handleVoiceChange}
          onSpeedChange={handleSpeedChange}
          onStopAudio={handleStopAudio}
        />

        {/* Custom Generator Notice Banner (never shown on Tab 1 / Tab 2 lessons) */}
        {errorBanner && activeTab === 'generator' && (
          <div
            role="alert"
            className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              aria-label="إغلاق التنبيه"
              className="p-1 text-amber-600 hover:text-amber-900 rounded-md"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Active Tab View */}
        {activeTab === 'bank' && (
          <StudyBankTab
            items={INITIAL_CONVERSATION_ITEMS}
            passages={INITIAL_READING_PASSAGES}
            customSentences={customSentences}
            bookmarks={bookmarksSet}
            editedAnswers={editedAnswers}
            playingKey={playingKey}
            loadingKey={loadingKey}
            downloadingKey={downloadingKey}
            onToggleBookmark={handleToggleBookmark}
            onPlayText={(key, text, label, staticUrl) =>
              void handlePlayText(key, text, label, { staticUrl, staticOnly: true })
            }
            onPlaySequence={(key, seqItems, label) => void handlePlaySequence(key, seqItems, label)}
            onStopAudio={handleStopAudio}
            onDownloadAudio={(key, text, filename) => void handleDownloadAudio(key, text, filename)}
            onSaveEditedAnswer={handleSaveEditedAnswer}
            onResetEditedAnswer={handleResetEditedAnswer}
            onDeleteCustomSentence={handleDeleteCustomSentence}
          />
        )}

        {activeTab === 'exam' && (
          <ExamSimulatorTab
            items={INITIAL_CONVERSATION_ITEMS}
            bookmarks={bookmarksSet}
            editedAnswers={editedAnswers}
            speed={speed}
            playingKey={playingKey}
            loadingKey={loadingKey}
            onSpeedChange={handleSpeedChange}
            onToggleBookmark={handleToggleBookmark}
            onPlayText={(key, text, label, staticUrl) =>
              handlePlayText(key, text, label, { staticUrl, staticOnly: true })
            }
            onPlaySequence={handlePlaySequence}
            onStopAudio={handleStopAudio}
          />
        )}

        {activeTab === 'generator' && (
          <VoiceGeneratorTab
            voice={voice}
            playingKey={playingKey}
            loadingKey={loadingKey}
            downloadingKey={downloadingKey}
            onPlayText={(key, text, label) => void handlePlayText(key, text, label)}
            onStopAudio={handleStopAudio}
            onDownloadAudio={(key, text, filename) => void handleDownloadAudio(key, text, filename)}
            onSaveToStudyBank={handleSaveCustomSentence}
            onError={(msg) => setErrorBanner(msg)}
          />
        )}
      </main>

      {/* Quiet Minimal Footer */}
      <footer className="border-t border-slate-200/80 bg-white mt-8">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>BAZZ Mandarin Studio — ممارسة المحادثة والقراءة الصينية</span>
          <span>صوتيات BAZZ 1 و BAZZ 2 تعمل مباشرة بدون إنترنت مع حفظ العلامات المرجعية محلياً</span>
        </div>
      </footer>
    </div>
  );
}
