import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Headphones,
  Loader2,
  Play,
  RotateCcw,
  Square,
  Star,
  Volume2,
  XCircle,
} from 'lucide-react';
import { ConversationItem, LessonFilter } from '../data';
import {
  MandarinSequenceItem,
  PlaybackSpeed,
  SPEED_OPTIONS,
  unlockAudioPlayback,
} from '../services/audioEngine';
import { EditedAnswer } from '../services/storage';

interface ExamSimulatorTabProps {
  items: ConversationItem[];
  bookmarks: Set<string>;
  editedAnswers: Record<string, EditedAnswer>;
  speed: PlaybackSpeed;
  playingKey: string | null;
  loadingKey: string | null;
  onSpeedChange: (speed: PlaybackSpeed) => void;
  onToggleBookmark: (id: string) => void;
  onPlayText: (key: string, text: string, label: string, staticUrl?: string) => Promise<void>;
  onPlaySequence: (key: string, items: MandarinSequenceItem[], label: string) => Promise<void>;
  onStopAudio: () => void;
}

interface QuestionChoice {
  id: string;
  zh: string;
  pinyin: string;
}

interface ExamRound {
  item: ConversationItem;
  resolvedAnswerZh: string;
  resolvedAnswerAudioZh: string;
  resolvedAnswerStaticUrl?: string;
  resolvedAnswerPinyin: string;
  resolvedAnswerAr: string;
  questionChoices: QuestionChoice[];
  answerChoices: QuestionChoice[];
}

interface AttemptRecord {
  round: ExamRound;
  selectedQuestionId: string;
  selectedAnswerId: string;
  questionCorrect: boolean;
  answerCorrect: boolean;
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildExamRounds(
  sourceItems: ConversationItem[],
  allItems: ConversationItem[],
  editedAnswers: Record<string, EditedAnswer>
): ExamRound[] {
  const shuffledSource = shuffleArray(sourceItems);
  const byId = new Map(allItems.map((i) => [i.id, i]));

  return shuffledSource.map((item) => {
    const edited = editedAnswers[item.id];
    const resolvedAnswerZh = edited?.answerZh ?? item.answerZh;
    const resolvedAnswerAudioZh = edited?.answerZh ?? item.answerAudioZh ?? item.answerZh;
    const resolvedAnswerPinyin = edited?.answerPinyin ?? item.answerPinyin;
    const resolvedAnswerAr = edited?.answerAr ?? item.answerAr;

    // Pick 3 plausible distractors prioritizing confusableIds
    const distractorCandidates: ConversationItem[] = [];
    for (const cid of item.confusableIds) {
      const candidate = byId.get(cid);
      if (candidate && candidate.id !== item.id && !distractorCandidates.some((d) => d.id === candidate.id)) {
        distractorCandidates.push(candidate);
      }
    }

    const remaining = shuffleArray(
      allItems.filter(
        (candidate) =>
          candidate.id !== item.id && !distractorCandidates.some((d) => d.id === candidate.id)
      )
    );

    const distractorPool = [...shuffleArray(distractorCandidates), ...remaining];
    const qDistractors = distractorPool.slice(0, 3);

    // Ensure distinct answer texts for Step 2 distractors
    const usedAnswers = new Set([resolvedAnswerZh]);
    const aDistractors: ConversationItem[] = [];
    for (const candidate of distractorPool) {
      const candAns = editedAnswers[candidate.id]?.answerZh ?? candidate.answerZh;
      if (!usedAnswers.has(candAns)) {
        usedAnswers.add(candAns);
        aDistractors.push(candidate);
      }
      if (aDistractors.length === 3) break;
    }

    const questionChoices = shuffleArray([
      { id: item.id, zh: item.questionZh, pinyin: item.questionPinyin },
      ...qDistractors.map((d) => ({ id: d.id, zh: d.questionZh, pinyin: d.questionPinyin })),
    ]);

    const answerChoices = shuffleArray([
      { id: item.id, zh: resolvedAnswerZh, pinyin: resolvedAnswerPinyin },
      ...aDistractors.map((d) => ({
        id: d.id,
        zh: editedAnswers[d.id]?.answerZh ?? d.answerZh,
        pinyin: editedAnswers[d.id]?.answerPinyin ?? d.answerPinyin,
      })),
    ]);

    return {
      item,
      resolvedAnswerZh,
      resolvedAnswerAudioZh,
      resolvedAnswerStaticUrl: edited ? undefined : item.answerAudioUrl,
      resolvedAnswerPinyin,
      resolvedAnswerAr,
      questionChoices,
      answerChoices,
    };
  });
}

export function ExamSimulatorTab({
  items,
  bookmarks,
  editedAnswers,
  speed,
  playingKey,
  loadingKey,
  onSpeedChange,
  onToggleBookmark,
  onPlayText,
  onPlaySequence,
  onStopAudio,
}: ExamSimulatorTabProps) {
  const [lessonFilter, setLessonFilter] = useState<LessonFilter>('all');
  const [sourceMode, setSourceMode] = useState<'all' | 'bookmarked'>('all');
  const [showChoicePinyin, setShowChoicePinyin] = useState(true);

  const [phase, setPhase] = useState<'setup' | 'active' | 'summary'>('setup');
  const [rounds, setRounds] = useState<ExamRound[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [selectedAnswerId, setSelectedAnswerId] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [autoplayBlockedNotice, setAutoplayBlockedNotice] = useState(false);

  const autoPlayTriggerRef = useRef<string | null>(null);

  const lessonScopedItems = useMemo(
    () => (lessonFilter === 'all' ? items : items.filter((i) => i.lesson === lessonFilter)),
    [items, lessonFilter]
  );

  const bazz1Count = useMemo(() => items.filter((i) => i.lesson === 'bazz1').length, [items]);
  const bazz2Count = useMemo(() => items.filter((i) => i.lesson === 'bazz2').length, [items]);

  const bookmarkedItems = useMemo(
    () => lessonScopedItems.filter((i) => bookmarks.has(i.id)),
    [lessonScopedItems, bookmarks]
  );

  const currentRound = rounds[currentIndex] ?? null;
  const examAudioKey = currentRound ? `exam-prompt-${currentIndex}-${currentRound.item.id}` : '';
  const reviewAudioKey = currentRound ? `exam-review-${currentIndex}-${currentRound.item.id}` : '';

  const playCurrentPrompt = useCallback(
    async (round: ExamRound, idx: number) => {
      const audioText = round.item.questionAudioZh ?? round.item.questionZh;
      const key = `exam-prompt-${idx}-${round.item.id}`;
      setAutoplayBlockedNotice(false);
      try {
        await onPlayText(key, audioText, `سؤال الامتحان ${idx + 1}`, round.item.questionAudioUrl);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'NotAllowedError') {
          setAutoplayBlockedNotice(true);
        }
      }
    },
    [onPlayText]
  );

  // Auto-play professor prompt when entering a new round
  useEffect(() => {
    if (phase !== 'active' || !currentRound) return;
    const token = `${currentIndex}-${currentRound.item.id}`;
    if (autoPlayTriggerRef.current === token) return;
    autoPlayTriggerRef.current = token;
    void playCurrentPrompt(currentRound, currentIndex);
  }, [phase, currentIndex, currentRound, playCurrentPrompt]);

  const startExam = (customSource?: ConversationItem[]) => {
    const pool = customSource ?? (sourceMode === 'bookmarked' ? bookmarkedItems : lessonScopedItems);
    if (pool.length === 0) return;

    unlockAudioPlayback();
    onStopAudio();
    const distractorScope = lessonScopedItems.length >= 4 ? lessonScopedItems : items;
    const generated = buildExamRounds(pool, distractorScope, editedAnswers);
    autoPlayTriggerRef.current = null;
    setRounds(generated);
    setCurrentIndex(0);
    setSelectedQuestionId(null);
    setSelectedAnswerId(null);
    setAttempts([]);
    setAutoplayBlockedNotice(false);
    setPhase('active');
  };

  const handleSelectQuestion = (choiceId: string) => {
    if (!currentRound || selectedQuestionId !== null) return;
    setSelectedQuestionId(choiceId);
  };

  const handleSelectAnswer = (choiceId: string) => {
    if (!currentRound || selectedQuestionId === null || selectedAnswerId !== null) return;
    setSelectedAnswerId(choiceId);

    const questionCorrect = selectedQuestionId === currentRound.item.id;
    const answerCorrect = choiceId === currentRound.item.id;

    setAttempts((prev) => [
      ...prev,
      {
        round: currentRound,
        selectedQuestionId,
        selectedAnswerId: choiceId,
        questionCorrect,
        answerCorrect,
      },
    ]);

    // Auto-play full Q&A sequence for instant auditory reinforcement
    const qAudio = currentRound.item.questionAudioZh ?? currentRound.item.questionZh;
    const aAudio = currentRound.resolvedAnswerAudioZh;
    void onPlaySequence(
      reviewAudioKey,
      [
        { text: qAudio, staticUrl: currentRound.item.questionAudioUrl },
        { text: aAudio, staticUrl: currentRound.resolvedAnswerStaticUrl },
      ],
      'مراجعة السؤال والإجابة'
    ).catch(() => {
      // Ignore autoplay errors in review; user has explicit replay button
    });
  };

  const handleNext = () => {
    unlockAudioPlayback();
    onStopAudio();
    if (currentIndex + 1 < rounds.length) {
      setCurrentIndex((prev) => prev + 1);
      setSelectedQuestionId(null);
      setSelectedAnswerId(null);
      setAutoplayBlockedNotice(false);
    } else {
      setPhase('summary');
    }
  };

  const handleExitToSetup = () => {
    onStopAudio();
    autoPlayTriggerRef.current = null;
    setPhase('setup');
  };

  // Summary calculations
  const totalSteps = attempts.length * 2;
  const listeningCorrectCount = attempts.filter((a) => a.questionCorrect).length;
  const responseCorrectCount = attempts.filter((a) => a.answerCorrect).length;
  const totalPoints = listeningCorrectCount + responseCorrectCount;
  const accuracyPct = totalSteps > 0 ? Math.round((totalPoints / totalSteps) * 100) : 0;
  const mistakeItems = attempts
    .filter((a) => !a.questionCorrect || !a.answerCorrect)
    .map((a) => a.round.item);

  // ---------------- SETUP SCREEN ----------------
  if (phase === 'setup') {
    const selectedCount = sourceMode === 'bookmarked' ? bookmarkedItems.length : lessonScopedItems.length;
    const activeLessonLabel =
      lessonFilter === 'all' ? 'BAZZ 1 & 2' : lessonFilter === 'bazz1' ? 'BAZZ 1' : 'BAZZ 2';

    return (
      <div className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              محاكي امتحان الدكتور — استماع ومحادثة
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl">
              تدريب تفاعلي يحاكي الامتحان الشفوي: استمع لسؤال الدكتور دون رؤية النص، ثم حدد السؤال الذي سمعته واختر الرد الصحيح.
            </p>
          </div>

          {/* Lesson Switcher: الكل | BAZZ 1 | BAZZ 2 */}
          <div
            className="inline-flex items-center p-0.5 bg-slate-200/75 rounded-lg self-start md:self-auto shrink-0"
            role="group"
            aria-label="اختيار درس الامتحان"
          >
            <button
              type="button"
              onClick={() => setLessonFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                lessonFilter === 'all'
                  ? 'bg-white text-[#0F4C81] font-semibold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              الكل ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setLessonFilter('bazz1')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                lessonFilter === 'bazz1'
                  ? 'bg-white text-[#0F4C81] font-semibold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              BAZZ 1 ({bazz1Count})
            </button>
            <button
              type="button"
              onClick={() => setLessonFilter('bazz2')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                lessonFilter === 'bazz2'
                  ? 'bg-white text-[#0F4C81] font-semibold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              BAZZ 2 ({bazz2Count})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Configuration Card */}
          <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-xl p-6 flex flex-col justify-between gap-6">
            <div className="space-y-6">
              {/* Source selection */}
              <div className="space-y-2.5">
                <h2 className="text-sm font-semibold text-slate-900">
                  ١. مصدر الأسئلة ({activeLessonLabel})
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setSourceMode('all')}
                    className={`p-4 text-right rounded-xl border transition-colors ${
                      sourceMode === 'all'
                        ? 'border-[#0F4C81] bg-[#0F4C81]/5 text-slate-900'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">جميع الأسئلة</span>
                      <span className="text-xs font-medium text-slate-500 tabular-nums">
                        {lessonScopedItems.length} سؤال
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      تدريب شامل على كامل بنك أسئلة {activeLessonLabel} بترتيب عشوائي.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSourceMode('bookmarked')}
                    className={`p-4 text-right rounded-xl border transition-colors ${
                      sourceMode === 'bookmarked'
                        ? 'border-amber-500 bg-amber-50/70 text-slate-900'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                        <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                        الأسئلة المهمة فقط
                      </span>
                      <span className="text-xs font-medium text-amber-700 tabular-nums">
                        {bookmarkedItems.length} سؤال
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      مراجعة مركزة على الأسئلة المميزة بنجمة في بنك الأسئلة.
                    </p>
                  </button>
                </div>
              </div>

              <hr className="border-slate-100" />

              {/* Pinyin difficulty toggle */}
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <h2 className="text-sm font-semibold text-slate-900">٢. مستوى الصعوبة (البينيين)</h2>
                  <p className="text-xs text-slate-500">
                    إخفاء البينيين من الاختيارات لاختبار قراءة الرموز الصينية (Hanzi) فقط.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowChoicePinyin((v) => !v)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    showChoicePinyin
                      ? 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                      : 'bg-[#0F4C81] border-[#0F4C81] text-white'
                  }`}
                >
                  {showChoicePinyin ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  {showChoicePinyin ? 'البينيين ظاهر (عادي)' : 'البينيين مخفي (صعب)'}
                </button>
              </div>
            </div>

            {selectedCount === 0 ? (
              <div className="p-3.5 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg">
                لا توجد أسئلة محادثة مميزة بنجمة حالياً. قم بتمييز سؤال واحد على الأقل أو اختر «جميع الأسئلة».
              </div>
            ) : (
              <button
                type="button"
                onClick={() => startExam()}
                className="w-full py-3 px-5 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0c3e6b] rounded-xl transition-colors"
              >
                <Headphones className="w-4 h-4" />
                بدء الامتحان الشفوي ({selectedCount} {selectedCount === 1 ? 'سؤال' : 'أسئلة'})
              </button>
            )}
          </div>

          {/* Exam Flow Guide Card */}
          <div className="lg:col-span-5 bg-white border border-slate-200/90 rounded-xl p-6 space-y-5">
            <h2 className="text-sm font-semibold text-slate-900">كيف يعمل الامتحان؟</h2>
            <ol className="space-y-4 text-sm">
              <li className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                  1
                </span>
                <div>
                  <p className="font-medium text-slate-900">الاستماع الأعمى (???)</p>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    يُنطق سؤال عشوائي بصوت طبيعي دون عرض نصه، مع إمكانية الإعادة والتحكم في السرعة.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                  2
                </span>
                <div>
                  <p className="font-medium text-slate-900">ماذا سمعت؟ (الخطوة الأولى)</p>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    اختر النص الصيني المطابق لما سمعته من بين ٤ اختيارات متقاربة مثل 几节课 و 几门课.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                  3
                </span>
                <div>
                  <p className="font-medium text-slate-900">اختر الرد المناسب (الخطوة الثانية)</p>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    اختر الإجابة الصحيحة، ثم راجع النطق الكامل للسؤال والإجابة مع الترجمة والبينيين.
                  </p>
                </div>
              </li>
            </ol>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- SUMMARY SCREEN ----------------
  if (phase === 'summary') {
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200/90 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-6">
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-500">ملخص نتيجة الامتحان الشفوي</p>
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
                {accuracyPct >= 85
                  ? 'أداء ممتاز ومستعد للامتحان'
                  : accuracyPct >= 60
                    ? 'نتيجة جيدة — راجع الأخطاء لتثبيتها'
                    : 'بداية جيدة — كرّر الاستماع للأخطاء'}
              </h1>
            </div>

            <div className="text-right sm:text-left">
              <p className="text-4xl font-bold text-[#0F4C81] tabular-nums">{accuracyPct}%</p>
              <p className="text-xs text-slate-500 tabular-nums">
                {totalPoints} من {totalSteps} نقطة صحيحة
              </p>
            </div>
          </div>

          {/* Breakdown Metrics (clean typographic grid, no floating pill badges) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 bg-slate-50/80 rounded-xl space-y-1">
              <p className="text-xs text-slate-500">تمييز السؤال المسموع</p>
              <p className="text-xl font-bold text-slate-900 tabular-nums">
                {listeningCorrectCount} / {attempts.length}
              </p>
            </div>
            <div className="p-4 bg-slate-50/80 rounded-xl space-y-1">
              <p className="text-xs text-slate-500">اختيار الرد المناسب</p>
              <p className="text-xl font-bold text-slate-900 tabular-nums">
                {responseCorrectCount} / {attempts.length}
              </p>
            </div>
            <div className="p-4 bg-slate-50/80 rounded-xl space-y-1">
              <p className="text-xs text-slate-500">أسئلة تحتاج مراجعة</p>
              <p className="text-xl font-bold text-slate-900 tabular-nums">{mistakeItems.length}</p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {mistakeItems.length > 0 && (
              <button
                type="button"
                onClick={() => startExam(mistakeItems)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0c3e6b] rounded-xl transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
                إعادة الأخطاء فقط ({mistakeItems.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => startExam()}
              className={`inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 ${
                mistakeItems.length === 0
                  ? 'text-white bg-[#0F4C81] hover:bg-[#0c3e6b]'
                  : 'text-slate-700 bg-slate-100 hover:bg-slate-200/80'
              }`}
            >
              <Play className="w-4 h-4 fill-current" />
              امتحان جديد
            </button>
            <button
              type="button"
              onClick={handleExitToSetup}
              className="px-4 py-2.5 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              تعديل الإعدادات
            </button>
          </div>
        </div>

        {/* Detailed Question Review List */}
        <div className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">مراجعة تفصيلية للأسئلة</h2>
            <span className="text-xs text-slate-500 tabular-nums">{attempts.length} سؤال</span>
          </div>

          <div className="divide-y divide-slate-100">
            {attempts.map((rec, idx) => {
              const allRight = rec.questionCorrect && rec.answerCorrect;
              const isBookmarked = bookmarks.has(rec.round.item.id);
              const seqKey = `summary-seq-${idx}-${rec.round.item.id}`;
              const qAudio = rec.round.item.questionAudioZh ?? rec.round.item.questionZh;

              return (
                <div key={`${rec.round.item.id}-${idx}`} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2.5 text-xs">
                      <span className="font-semibold text-slate-400 tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      {allRight ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          إجابة كاملة صحيحة
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                          <XCircle className="w-3.5 h-3.5" />
                          {!rec.questionCorrect && !rec.answerCorrect
                            ? 'خطأ في الاستماع والرد'
                            : !rec.questionCorrect
                              ? 'خطأ في تحديد السؤال المسموع'
                              : 'خطأ في اختيار الرد'}
                        </span>
                      )}
                    </div>

                    <p className="font-zh text-lg font-medium text-slate-900" dir="ltr" style={{ textAlign: 'right' }}>
                      {rec.round.item.questionZh}
                      <span className="mx-2 text-slate-300">→</span>
                      <span className="text-[#0F4C81]">{rec.round.resolvedAnswerZh}</span>
                    </p>
                    <p className="text-xs text-slate-500">
                      {rec.round.item.questionAr} — {rec.round.resolvedAnswerAr}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        playingKey === seqKey
                          ? onStopAudio()
                          : void onPlaySequence(
                              seqKey,
                              [
                                { text: qAudio, staticUrl: rec.round.item.questionAudioUrl },
                                {
                                  text: rec.round.resolvedAnswerAudioZh,
                                  staticUrl: rec.round.resolvedAnswerStaticUrl,
                                },
                              ],
                              `مراجعة ${idx + 1}`
                            )
                      }
                      disabled={loadingKey === seqKey}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {loadingKey === seqKey ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : playingKey === seqKey ? (
                        <Square className="w-3 h-3 fill-current" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                      استماع
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleBookmark(rec.round.item.id)}
                      aria-label={isBookmarked ? 'إزالة النجمة' : 'تمييز بنجمة'}
                      className={`p-2 rounded-lg transition-colors ${
                        isBookmarked
                          ? 'text-amber-500 bg-amber-50 hover:bg-amber-100'
                          : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100'
                      }`}
                    >
                      <Star className={`w-4 h-4 ${isBookmarked ? 'fill-amber-500' : ''}`} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ---------------- ACTIVE EXAM SCREEN ----------------
  if (!currentRound) return null;

  const isStep1Done = selectedQuestionId !== null;
  const isStep2Done = selectedAnswerId !== null;
  const progressPct = Math.round(((currentIndex + (isStep2Done ? 1 : 0)) / rounds.length) * 100);
  const isCurrentBookmarked = bookmarks.has(currentRound.item.id);
  const isPromptLoading = loadingKey === examAudioKey;
  const isPromptPlaying = playingKey === examAudioKey;
  const isReviewLoading = loadingKey === reviewAudioKey;
  const isReviewPlaying = playingKey === reviewAudioKey;

  return (
    <div className="space-y-6">
      {/* Progress Header */}
      <div className="bg-white border border-slate-200/90 rounded-xl px-5 py-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-sm">
            <span className="font-semibold text-slate-900 tabular-nums">
              سؤال {currentIndex + 1} من {rounds.length}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="text-slate-500 tabular-nums">
              النقاط: {totalPoints} / {totalSteps}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowChoicePinyin((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {showChoicePinyin ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              {showChoicePinyin ? 'إخفاء البينيين' : 'إظهار البينيين'}
            </button>
            <button
              type="button"
              onClick={handleExitToSetup}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              إنهاء الامتحان
            </button>
          </div>
        </div>

        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-[#0F4C81] transition-all duration-300 rounded-full"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Blind Audio Prompt Card */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-6 sm:p-8 text-center space-y-5">
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-500">
            {isStep2Done ? 'نص السؤال الذي طرحه الدكتور' : 'استمع جيداً لسؤال الدكتور'}
          </p>

          {isStep2Done ? (
            <div className="space-y-1">
              <p className="font-zh text-3xl sm:text-4xl font-semibold text-slate-900" dir="ltr">
                {currentRound.item.questionZh}
              </p>
              <p className="font-pinyin text-sm text-slate-500" dir="ltr">
                {currentRound.item.questionPinyin}
              </p>
              <p className="text-sm text-slate-700">{currentRound.item.questionAr}</p>
            </div>
          ) : (
            <p className="font-display text-4xl sm:text-5xl font-bold tracking-[0.2em] text-slate-300 select-none" dir="ltr">
              ？？？
            </p>
          )}
        </div>

        {autoplayBlockedNotice && !isPromptPlaying && (
          <p className="text-xs text-amber-700">
            اضغط على زر «إعادة الاستماع» لتشغيل صوت السؤال.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() =>
              isPromptPlaying ? onStopAudio() : void playCurrentPrompt(currentRound, currentIndex)
            }
            disabled={isPromptLoading}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0c3e6b] rounded-xl transition-colors whitespace-nowrap shrink-0"
          >
            {isPromptLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isPromptPlaying ? (
              <Square className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
            {isPromptLoading
              ? 'جاري تجهيز الصوت...'
              : isPromptPlaying
                ? 'إيقاف الصوت'
                : 'إعادة الاستماع'}
          </button>

          <div
            className="inline-flex flex-wrap items-center justify-center p-0.5 bg-slate-100 rounded-lg"
            dir="ltr"
            role="group"
            aria-label="سرعة صوت الامتحان"
          >
            {SPEED_OPTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onSpeedChange(s)}
                className={`px-2 py-1.5 text-xs font-medium tabular-nums rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  speed === s
                    ? 'bg-white text-[#0F4C81] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {s === 1 ? '1.0x' : `${s}x`}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Step 1: Identify Question Heard */}
      <section className="bg-white border border-slate-200/90 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            الخطوة ١: ماذا سمعت؟ (اختر السؤال الصحيح)
          </h2>
          {isStep1Done && (
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                selectedQuestionId === currentRound.item.id ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {selectedQuestionId === currentRound.item.id ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  إجابة صحيحة
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4" />
                  إجابة خاطئة
                </>
              )}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {currentRound.questionChoices.map((choice) => {
            const isCorrectChoice = choice.id === currentRound.item.id;
            const isSelected = selectedQuestionId === choice.id;

            let cardStyle =
              'border-slate-200 bg-white hover:border-[#0F4C81] hover:bg-slate-50/70 text-slate-900';
            if (isStep1Done) {
              if (isCorrectChoice) {
                cardStyle = 'border-emerald-500 bg-emerald-50/80 text-emerald-950';
              } else if (isSelected) {
                cardStyle = 'border-rose-500 bg-rose-50/80 text-rose-950';
              } else {
                cardStyle = 'border-slate-200/70 bg-slate-50/50 text-slate-400';
              }
            }

            return (
              <button
                key={choice.id}
                type="button"
                disabled={isStep1Done}
                onClick={() => handleSelectQuestion(choice.id)}
                className={`p-4 rounded-xl border text-right transition-colors flex items-center justify-between gap-3 ${cardStyle}`}
              >
                <div className="space-y-1 flex-1 min-w-0">
                  <p className="font-zh text-xl font-medium leading-snug" dir="ltr" style={{ textAlign: 'right' }}>
                    {choice.zh}
                  </p>
                  {showChoicePinyin && (
                    <p
                      className={`font-pinyin text-xs ${
                        isStep1Done && !isCorrectChoice && !isSelected
                          ? 'text-slate-400'
                          : 'text-slate-500'
                      }`}
                      dir="ltr"
                      style={{ textAlign: 'right' }}
                    >
                      {choice.pinyin}
                    </p>
                  )}
                </div>

                {isStep1Done && isCorrectChoice && (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                )}
                {isStep1Done && isSelected && !isCorrectChoice && (
                  <XCircle className="w-5 h-5 text-rose-600 shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Step 2: Choose Appropriate Response (Unlocked after Step 1) */}
      {isStep1Done && (
        <section className="bg-white border border-slate-200/90 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              الخطوة ٢: اختر الرد المناسب على هذا السؤال
            </h2>
            {isStep2Done && (
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                  selectedAnswerId === currentRound.item.id ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {selectedAnswerId === currentRound.item.id ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    رد صحيح
                  </>
                ) : (
                  <>
                    <XCircle className="w-4 h-4" />
                    رد غير مناسب
                  </>
                )}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {currentRound.answerChoices.map((choice) => {
              const isCorrectChoice = choice.id === currentRound.item.id;
              const isSelected = selectedAnswerId === choice.id;

              let cardStyle =
                'border-slate-200 bg-white hover:border-[#0F4C81] hover:bg-slate-50/70 text-slate-900';
              if (isStep2Done) {
                if (isCorrectChoice) {
                  cardStyle = 'border-emerald-500 bg-emerald-50/80 text-emerald-950';
                } else if (isSelected) {
                  cardStyle = 'border-rose-500 bg-rose-50/80 text-rose-950';
                } else {
                  cardStyle = 'border-slate-200/70 bg-slate-50/50 text-slate-400';
                }
              }

              return (
                <button
                  key={choice.id}
                  type="button"
                  disabled={isStep2Done}
                  onClick={() => handleSelectAnswer(choice.id)}
                  className={`p-4 rounded-xl border text-right transition-colors flex items-center justify-between gap-3 ${cardStyle}`}
                >
                  <div className="space-y-1 flex-1 min-w-0">
                    <p className="font-zh text-xl font-medium leading-snug" dir="ltr" style={{ textAlign: 'right' }}>
                      {choice.zh}
                    </p>
                    {showChoicePinyin && choice.pinyin && (
                      <p
                        className={`font-pinyin text-xs ${
                          isStep2Done && !isCorrectChoice && !isSelected
                            ? 'text-slate-400'
                            : 'text-slate-500'
                        }`}
                        dir="ltr"
                        style={{ textAlign: 'right' }}
                      >
                        {choice.pinyin}
                      </p>
                    )}
                  </div>

                  {isStep2Done && isCorrectChoice && (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  )}
                  {isStep2Done && isSelected && !isCorrectChoice && (
                    <XCircle className="w-5 h-5 text-rose-600 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Full Reveal & Audio Sequence Review Panel */}
      {isStep2Done && (
        <section className="bg-white border border-slate-200/90 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <h3 className="text-sm font-semibold text-slate-900">المراجعة الكاملة للسؤال والإجابة</h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  isReviewPlaying
                    ? onStopAudio()
                    : void onPlaySequence(
                        reviewAudioKey,
                        [
                          {
                            text: currentRound.item.questionAudioZh ?? currentRound.item.questionZh,
                            staticUrl: currentRound.item.questionAudioUrl,
                          },
                          {
                            text: currentRound.resolvedAnswerAudioZh,
                            staticUrl: currentRound.resolvedAnswerStaticUrl,
                          },
                        ],
                        'مراجعة السؤال والإجابة'
                      )
                }
                disabled={isReviewLoading}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {isReviewLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isReviewPlaying ? (
                  <Square className="w-3 h-3 fill-current" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
                إعادة المحادثة كاملة
              </button>

              <button
                type="button"
                onClick={() => onToggleBookmark(currentRound.item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  isCurrentBookmarked
                    ? 'text-amber-700 bg-amber-50 hover:bg-amber-100'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${isCurrentBookmarked ? 'fill-amber-500 text-amber-500' : ''}`} />
                {isCurrentBookmarked ? 'مميز للمراجعة' : 'تمييز بنجمة'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-400">السؤال</p>
              <p className="font-zh text-2xl font-medium text-slate-900" dir="ltr" style={{ textAlign: 'right' }}>
                {currentRound.item.questionZh}
              </p>
              <p className="font-pinyin text-sm text-slate-500" dir="ltr" style={{ textAlign: 'right' }}>
                {currentRound.item.questionPinyin}
              </p>
              <p className="text-sm text-slate-700">{currentRound.item.questionAr}</p>
            </div>

            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-400">الإجابة النموذجية</p>
              <p className="font-zh text-2xl font-medium text-[#0F4C81]" dir="ltr" style={{ textAlign: 'right' }}>
                {currentRound.resolvedAnswerZh}
              </p>
              {currentRound.resolvedAnswerPinyin && (
                <p className="font-pinyin text-sm text-slate-500" dir="ltr" style={{ textAlign: 'right' }}>
                  {currentRound.resolvedAnswerPinyin}
                </p>
              )}
              {currentRound.resolvedAnswerAr && (
                <p className="text-sm text-slate-700">{currentRound.resolvedAnswerAr}</p>
              )}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={handleNext}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0c3e6b] rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              {currentIndex + 1 < rounds.length ? 'السؤال التالي' : 'عرض النتيجة النهائية'}
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
