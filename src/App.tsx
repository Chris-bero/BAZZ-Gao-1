import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import {
  CustomStudySentence,
  INITIAL_CONVERSATION_ITEMS,
  INITIAL_READING_PASSAGES,
} from './data';
import {
  getMandarinAudioBlob,
  PlaybackSpeed,
  playMandarinSequence,
  playMandarinText,
  sanitizeFilename,
  stopActiveAudio,
  triggerBlobDownload,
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
    async (key: string, text: string, label: string) => {
      setErrorBanner(null);
      try {
        await playMandarinText(text, voice, speed, {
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
          onFallback: (reason) => {
            setErrorBanner(reason);
          },
        });
      } catch (err: unknown) {
        setLoadingKey(null);
        setPlayingKey(null);
        setActiveAudioLabel(null);
        if (err instanceof Error && err.name === 'NotAllowedError') {
          throw err;
        }
        console.error('[App Audio Error]', err);
        setErrorBanner(
          err instanceof Error ? err.message : 'تعذر تشغيل الصوت الصيني. يرجى المحاولة مرة أخرى.'
        );
      }
    },
    [voice, speed]
  );

  const handlePlaySequence = useCallback(
    async (key: string, texts: string[], label: string) => {
      setErrorBanner(null);
      try {
        await playMandarinSequence(texts, voice, speed, {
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
          onFallback: (reason) => {
            setErrorBanner(reason);
          },
        });
      } catch (err: unknown) {
        setLoadingKey(null);
        setPlayingKey(null);
        setActiveAudioLabel(null);
        if (err instanceof Error && err.name === 'NotAllowedError') {
          throw err;
        }
        console.error('[App Audio Sequence Error]', err);
        setErrorBanner(
          err instanceof Error ? err.message : 'تعذر تشغيل التسلسل الصوتي. يرجى المحاولة مرة أخرى.'
        );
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
        setErrorBanner(
          err instanceof Error ? err.message : 'تعذر تحميل الملف الصوتي. يرجى المحاولة مرة أخرى.'
        );
      } finally {
        setDownloadingKey(null);
      }
    },
    [voice]
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200/90">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => handleTabSwitch('bank')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            dir="ltr"
          >
            BAZZ <span className="font-zh text-[#0F4C81]">中文</span>
          </button>

          {/* Zone 2: Primary Text Navigation Tabs (Desktop) */}
          <nav className="hidden md:flex items-center gap-7" aria-label="الأقسام الرئيسية">
            <button
              type="button"
              onClick={() => handleTabSwitch('bank')}
              className={`py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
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
              className={`py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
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
              className={`py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'generator'
                  ? 'border-[#0F4C81] text-[#0F4C81]'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              مولد الصوتيات
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => handleTabSwitch(activeTab === 'exam' ? 'bank' : 'exam')}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0c3e6b] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {activeTab === 'exam' ? 'العودة لبنك الأسئلة' : 'اختبار شفوي'}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Tab Navigation (in normal page flow to respect 15% sticky height cap) */}
      <nav
        className="md:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center justify-between gap-2 overflow-x-auto"
        aria-label="التنقل على الهاتف"
      >
        <button
          type="button"
          onClick={() => handleTabSwitch('bank')}
          className={`flex-1 py-2 px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 text-center ${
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
          className={`flex-1 py-2 px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 text-center ${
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
          className={`flex-1 py-2 px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 text-center ${
            activeTab === 'generator'
              ? 'bg-[#0F4C81]/10 text-[#0F4C81] font-semibold'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          مولد الصوتيات
        </button>
      </nav>

      {/* Main Workspace */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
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

        {/* Error Notification Banner */}
        {errorBanner && (
          <div
            role="alert"
            className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-sm"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              aria-label="إغلاق التنبيه"
              className="p-1 text-rose-500 hover:text-rose-800 rounded-md"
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
            onPlayText={(key, text, label) => void handlePlayText(key, text, label)}
            onPlaySequence={(key, texts, label) => void handlePlaySequence(key, texts, label)}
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
            onPlayText={handlePlayText}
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
            onError={setErrorBanner}
          />
        )}
      </main>

      {/* Quiet Minimal Footer */}
      <footer className="border-t border-slate-200/80 bg-white mt-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>BAZZ Mandarin Studio — ممارسة المحادثة والقراءة الصينية</span>
          <span>يتم حفظ العلامات المرجعية والصوتيات محلياً على جهازك لسرعة الاستماع</span>
        </div>
      </footer>
    </div>
  );
}
