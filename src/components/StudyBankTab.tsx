import { useState } from 'react';
import {
  Bookmark,
  Check,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Play,
  RotateCcw,
  Square,
  Star,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { ConversationItem, CustomStudySentence, LessonFilter, ReadingPassage } from '../data';
import { MandarinSequenceItem } from '../services/audioEngine';
import { EditedAnswer } from '../services/storage';

interface StudyBankTabProps {
  items: ConversationItem[];
  passages: ReadingPassage[];
  customSentences: CustomStudySentence[];
  bookmarks: Set<string>;
  editedAnswers: Record<string, EditedAnswer>;
  playingKey: string | null;
  loadingKey: string | null;
  downloadingKey: string | null;
  onToggleBookmark: (id: string) => void;
  onPlayText: (key: string, text: string, label: string, staticUrl?: string) => void;
  onPlaySequence: (key: string, items: MandarinSequenceItem[], label: string) => void;
  onStopAudio: () => void;
  onDownloadAudio: (key: string, text: string, filename: string, staticUrl?: string) => void;
  onSaveEditedAnswer: (id: string, edited: EditedAnswer) => void;
  onResetEditedAnswer: (id: string) => void;
  onDeleteCustomSentence: (id: string) => void;
}

export function StudyBankTab({
  items,
  passages,
  customSentences,
  bookmarks,
  editedAnswers,
  playingKey,
  loadingKey,
  downloadingKey,
  onToggleBookmark,
  onPlayText,
  onPlaySequence,
  onStopAudio,
  onDownloadAudio,
  onSaveEditedAnswer,
  onResetEditedAnswer,
  onDeleteCustomSentence,
}: StudyBankTabProps) {
  const [lessonFilter, setLessonFilter] = useState<LessonFilter>('all');
  const [filterMode, setFilterMode] = useState<'all' | 'bookmarked'>('all');
  const [globalShowPinyin, setGlobalShowPinyin] = useState(true);
  const [globalShowArabic, setGlobalShowArabic] = useState(true);
  const [globalShowAnswer, setGlobalShowAnswer] = useState(true);

  const [cardPinyinOverrides, setCardPinyinOverrides] = useState<Record<string, boolean>>({});
  const [cardArabicOverrides, setCardArabicOverrides] = useState<Record<string, boolean>>({});
  const [cardAnswerOverrides, setCardAnswerOverrides] = useState<Record<string, boolean>>({});

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftZh, setDraftZh] = useState('');
  const [draftPinyin, setDraftPinyin] = useState('');
  const [draftAr, setDraftAr] = useState('');

  const isPinyinVisible = (id: string) => cardPinyinOverrides[id] ?? globalShowPinyin;
  const isArabicVisible = (id: string) => cardArabicOverrides[id] ?? globalShowArabic;
  const isAnswerVisible = (id: string) => cardAnswerOverrides[id] ?? globalShowAnswer;

  const toggleGlobalPinyin = () => {
    setGlobalShowPinyin((v) => !v);
    setCardPinyinOverrides({});
  };

  const toggleGlobalArabic = () => {
    setGlobalShowArabic((v) => !v);
    setCardArabicOverrides({});
  };

  const toggleGlobalAnswer = () => {
    setGlobalShowAnswer((v) => !v);
    setCardAnswerOverrides({});
  };

  const lessonItems =
    lessonFilter === 'all' ? items : items.filter((item) => item.lesson === lessonFilter);
  const lessonPassages =
    lessonFilter === 'all' ? passages : passages.filter((p) => p.lesson === lessonFilter);
  const lessonCustom = lessonFilter === 'all' ? customSentences : [];

  const filteredItems =
    filterMode === 'bookmarked' ? lessonItems.filter((item) => bookmarks.has(item.id)) : lessonItems;
  const filteredPassages =
    filterMode === 'bookmarked' ? lessonPassages.filter((p) => bookmarks.has(p.id)) : lessonPassages;
  const filteredCustom =
    filterMode === 'bookmarked' ? lessonCustom.filter((s) => bookmarks.has(s.id)) : lessonCustom;

  const bazz1Count = items.filter((i) => i.lesson === 'bazz1').length;
  const bazz2Count = items.filter((i) => i.lesson === 'bazz2').length;

  const totalAllCount = lessonItems.length + lessonPassages.length + lessonCustom.length;
  const totalBookmarkedCount =
    lessonItems.filter((i) => bookmarks.has(i.id)).length +
    lessonPassages.filter((p) => bookmarks.has(p.id)).length +
    lessonCustom.filter((s) => bookmarks.has(s.id)).length;

  const startEditing = (item: ConversationItem) => {
    const current = editedAnswers[item.id];
    setEditingId(item.id);
    setDraftZh(current?.answerZh ?? item.answerZh);
    setDraftPinyin(current?.answerPinyin ?? item.answerPinyin);
    setDraftAr(current?.answerAr ?? item.answerAr);
  };

  const commitEdit = (item: ConversationItem) => {
    const cleanZh = draftZh.trim();
    if (!cleanZh) return;
    onSaveEditedAnswer(item.id, {
      answerZh: cleanZh,
      answerPinyin: draftPinyin.trim(),
      answerAr: draftAr.trim(),
    });
    setEditingId(null);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Compact Header, Filter & Self-Test Toolbar */}
      <div className="space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              بنك الأسئلة والفقرات —{' '}
              {lessonFilter === 'all' ? 'BAZZ 1 & 2' : lessonFilter === 'bazz1' ? 'BAZZ 1' : 'BAZZ 2'}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
              <span>{lessonItems.length} سؤال محادثة</span>
              {lessonPassages.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{lessonPassages.length} فقرة قراءة</span>
                </>
              )}
              {lessonCustom.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{lessonCustom.length} جملة مخصصة</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="text-amber-700 font-medium">{totalBookmarkedCount} مهمة للامتحان</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Lesson Switcher: الكل | BAZZ 1 | BAZZ 2 */}
            <div
              className="inline-flex items-center p-0.5 bg-slate-200/75 rounded-lg"
              role="group"
              aria-label="تصفية حسب الدرس"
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

            {/* Filter Segmented Control */}
            <div className="inline-flex items-center p-0.5 bg-slate-200/75 rounded-lg">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  filterMode === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                الكل ({totalAllCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('bookmarked')}
                className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  filterMode === 'bookmarked'
                    ? 'bg-white text-amber-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                المهمة فقط ({totalBookmarkedCount})
              </button>
            </div>
          </div>
        </div>

        {/* Compact Self-Test Toggles */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500 ml-0.5 whitespace-nowrap shrink-0">
            الاختبار الذاتي:
          </span>
          <button
            type="button"
            onClick={toggleGlobalPinyin}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              globalShowPinyin
                ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                : 'bg-[#0F4C81] border-[#0F4C81] text-white hover:bg-[#0c3e6b]'
            }`}
          >
            {globalShowPinyin ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            {globalShowPinyin ? 'إخفاء البينيين' : 'إظهار البينيين'}
          </button>

          <button
            type="button"
            onClick={toggleGlobalArabic}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              globalShowArabic
                ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                : 'bg-[#0F4C81] border-[#0F4C81] text-white hover:bg-[#0c3e6b]'
            }`}
          >
            {globalShowArabic ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            {globalShowArabic ? 'إخفاء الترجمة' : 'إظهار الترجمة'}
          </button>

          <button
            type="button"
            onClick={toggleGlobalAnswer}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              globalShowAnswer
                ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                : 'bg-[#0F4C81] border-[#0F4C81] text-white hover:bg-[#0c3e6b]'
            }`}
          >
            {globalShowAnswer ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            {globalShowAnswer ? 'إخفاء الإجابات' : 'إظهار الإجابات'}
          </button>
        </div>
      </div>

      {/* Empty Bookmarked State */}
      {filterMode === 'bookmarked' && totalBookmarkedCount === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2.5">
          <Bookmark className="w-7 h-7 text-slate-300 mx-auto" />
          <h2 className="text-base font-semibold text-slate-800">لا توجد عناصر مميزة بنجمة حالياً</h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            اضغط على أيقونة النجمة بجانب أي سؤال أو فقرة لحفظها هنا ومراجعتها بسرعة قبل الامتحان.
          </p>
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className="mt-1 px-4 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded-lg hover:bg-[#0c3e6b] transition-colors"
          >
            عرض جميع الأسئلة
          </button>
        </div>
      )}

      {/* Section A: Compact Single-Column Horizontal Rows */}
      {filteredItems.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-baseline justify-between border-b border-slate-200 pb-1.5">
            <h2 className="text-sm font-semibold text-slate-900">
              القسم الأول: أسئلة المحادثة{' '}
              <span className="text-slate-500 font-normal">
                ({lessonFilter === 'all' ? 'BAZZ 1 & 2' : lessonFilter === 'bazz1' ? 'BAZZ 1' : 'BAZZ 2'})
              </span>
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {filteredItems.length} من {lessonItems.length}
            </span>
          </div>

          <div className="flex flex-col gap-2.5">
            {filteredItems.map((item) => {
              const isBookmarked = bookmarks.has(item.id);
              const edited = editedAnswers[item.id];
              const answerZh = edited?.answerZh ?? item.answerZh;
              const answerAudioZh = edited?.answerZh ?? item.answerAudioZh ?? item.answerZh;
              const answerStaticUrl = edited ? undefined : item.answerAudioUrl;
              const answerPinyin = edited?.answerPinyin ?? item.answerPinyin;
              const answerAr = edited?.answerAr ?? item.answerAr;
              const questionAudioZh = item.questionAudioZh ?? item.questionZh;

              const qPlayKey = `${item.id}-q`;
              const aPlayKey = `${item.id}-a`;
              const qaPlayKey = `${item.id}-qa`;
              const aDlKey = `${item.id}-a-dl`;
              const questionFilename = item.questionAudioUrl.replace(/^\/audio\//, '');
              const answerFilename = item.answerAudioUrl.replace(/^\/audio\//, '');

              const showPinyin = isPinyinVisible(item.id);
              const showArabic = isArabicVisible(item.id);
              const showAnswer = isAnswerVisible(item.id);
              const isEditingThis = editingId === item.id;

              return (
                <article
                  key={item.id}
                  className={`flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 md:gap-4 p-3.5 rounded-xl border bg-white transition-colors ${
                    isBookmarked
                      ? 'border-amber-300/90 hover:border-amber-400'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {/* Right Side: Index, Lesson Tag, Bookmark Star & Quick Pinyin/Arabic Toggles */}
                  <div className="flex items-center justify-between md:justify-start gap-2 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`h-7 px-2 rounded-lg text-xs font-bold tabular-nums flex items-center justify-center shrink-0 ${
                          item.lesson === 'bazz2'
                            ? 'bg-[#0F4C81]/10 text-[#0F4C81]'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                        title={item.lesson === 'bazz2' ? 'BAZZ 2' : 'BAZZ 1'}
                      >
                        {lessonFilter === 'all'
                          ? `${item.lesson === 'bazz2' ? 'B2' : 'B1'}·${String(item.number).padStart(2, '0')}`
                          : String(item.number).padStart(2, '0')}
                      </span>

                      <button
                        type="button"
                        onClick={() => onToggleBookmark(item.id)}
                        title={isBookmarked ? 'إزالة من الأسئلة المهمة' : 'تمييز بنجمة للامتحان'}
                        aria-label={isBookmarked ? 'إزالة من الأسئلة المهمة' : 'إضافة للأسئلة المهمة'}
                        aria-pressed={isBookmarked}
                        className={`p-1.5 rounded-lg transition-colors ${
                          isBookmarked
                            ? 'text-amber-500 bg-amber-50 hover:bg-amber-100'
                            : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100'
                        }`}
                      >
                        <Star className={`w-4 h-4 ${isBookmarked ? 'fill-amber-500' : ''}`} />
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setCardPinyinOverrides((prev) => ({ ...prev, [item.id]: !showPinyin }))
                        }
                        title={showPinyin ? 'إخفاء البينيين لهذا السطر' : 'إظهار البينيين لهذا السطر'}
                        className={`w-6 h-6 text-[11px] font-semibold rounded-md transition-colors flex items-center justify-center ${
                          showPinyin
                            ? 'text-slate-500 hover:bg-slate-100'
                            : 'text-[#0F4C81] bg-[#0F4C81]/10'
                        }`}
                      >
                        P
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCardArabicOverrides((prev) => ({ ...prev, [item.id]: !showArabic }))
                        }
                        title={showArabic ? 'إخفاء الترجمة لهذا السطر' : 'إظهار الترجمة لهذا السطر'}
                        className={`w-6 h-6 text-[11px] font-semibold rounded-md transition-colors flex items-center justify-center ${
                          showArabic
                            ? 'text-slate-500 hover:bg-slate-100'
                            : 'text-[#0F4C81] bg-[#0F4C81]/10'
                        }`}
                      >
                        ع
                      </button>
                    </div>
                  </div>

                  {/* Center-Right: Question Block */}
                  <div className="flex-1 min-w-0 space-y-0.5">
                    <p
                      className="font-zh text-xl font-bold text-slate-900 leading-snug"
                      dir="ltr"
                      style={{ textAlign: 'right' }}
                    >
                      {item.questionZh}
                    </p>
                    {showPinyin && (
                      <p
                        className="font-pinyin text-xs text-slate-500 leading-tight"
                        dir="ltr"
                        style={{ textAlign: 'right' }}
                      >
                        {item.questionPinyin}
                      </p>
                    )}
                    {showArabic && (
                      <p className="text-xs text-slate-600 leading-tight">{item.questionAr}</p>
                    )}
                  </div>

                  {/* Center-Left: Compact Answer Box */}
                  <div className="bg-slate-50 px-3 py-2 rounded-lg md:w-[250px] lg:w-[290px] shrink-0">
                    {isEditingThis ? (
                      <div className="space-y-1.5">
                        <input
                          type="text"
                          value={draftZh}
                          onChange={(e) => setDraftZh(e.target.value)}
                          dir="ltr"
                          placeholder="الإجابة بالصينية..."
                          className="w-full px-2 py-1 text-sm font-zh bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={draftPinyin}
                            onChange={(e) => setDraftPinyin(e.target.value)}
                            dir="ltr"
                            placeholder="Pinyin"
                            className="w-full px-2 py-1 text-xs font-pinyin bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                          />
                          <input
                            type="text"
                            value={draftAr}
                            onChange={(e) => setDraftAr(e.target.value)}
                            placeholder="الترجمة"
                            className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                          />
                        </div>
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() => commitEdit(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-[#0F4C81] hover:bg-[#0c3e6b] rounded-md"
                          >
                            <Check className="w-3 h-3" />
                            حفظ
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200/70 rounded-md"
                          >
                            <X className="w-3 h-3" />
                            إلغاء
                          </button>
                        </div>
                      </div>
                    ) : showAnswer ? (
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5 flex-1 min-w-0">
                          <p
                            className="font-zh text-base font-semibold text-[#0F4C81] leading-snug"
                            dir="ltr"
                            style={{ textAlign: 'right' }}
                          >
                            {answerZh}
                          </p>
                          {showPinyin && answerPinyin && (
                            <p
                              className="font-pinyin text-xs text-slate-500 leading-tight"
                              dir="ltr"
                              style={{ textAlign: 'right' }}
                            >
                              {answerPinyin}
                            </p>
                          )}
                          {showArabic && answerAr && (
                            <p className="text-xs text-slate-600 leading-tight">{answerAr}</p>
                          )}
                        </div>

                        {item.editable && (
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEditing(item)}
                              title="تعديل إجابتك الشخصية"
                              aria-label="تعديل الإجابة"
                              className="p-1 text-slate-400 hover:text-[#0F4C81] hover:bg-white rounded-md transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {edited && (
                              <button
                                type="button"
                                onClick={() => onResetEditedAnswer(item.id)}
                                title="استعادة الإجابة الأصلية"
                                aria-label="استعادة الإجابة الأصلية"
                                className="p-1 text-slate-400 hover:text-slate-700 hover:bg-white rounded-md transition-colors"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setCardAnswerOverrides((prev) => ({ ...prev, [item.id]: true }))
                        }
                        className="w-full py-1 text-xs font-medium text-[#0F4C81] hover:underline text-center"
                      >
                        اضغط لكشف الإجابة
                      </button>
                    )}
                  </div>

                  {/* Left Side: Compact Icon Action Bar */}
                  <div className="flex items-center justify-end md:justify-start gap-1 shrink-0 pt-1 md:pt-0 border-t md:border-t-0 border-slate-100">
                    {/* Play Question (▶ س) */}
                    <button
                      type="button"
                      onClick={() =>
                        playingKey === qPlayKey
                          ? onStopAudio()
                          : onPlayText(qPlayKey, questionAudioZh, item.questionZh, item.questionAudioUrl)
                      }
                      disabled={loadingKey === qPlayKey}
                      title="استماع للسؤال"
                      aria-label="استماع للسؤال"
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        playingKey === qPlayKey
                          ? 'bg-[#0F4C81] text-white'
                          : 'bg-slate-100 text-slate-800 hover:bg-slate-200/80'
                      }`}
                    >
                      {loadingKey === qPlayKey ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : playingKey === qPlayKey ? (
                        <Square className="w-3 h-3 fill-current" />
                      ) : (
                        <Play className="w-3 h-3 fill-current" />
                      )}
                      <span>س</span>
                    </button>

                    {/* Download Question (⬇) — Direct static WAV link */}
                    <a
                      href={item.questionAudioUrl}
                      download={questionFilename}
                      title={`تحميل صوت السؤال (${questionFilename})`}
                      aria-label="تحميل صوت السؤال"
                      className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors shrink-0 inline-flex items-center justify-center"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>

                    {/* Play Answer (▶ ج) */}
                    <button
                      type="button"
                      onClick={() =>
                        playingKey === aPlayKey
                          ? onStopAudio()
                          : onPlayText(aPlayKey, answerAudioZh, answerZh, answerStaticUrl)
                      }
                      disabled={loadingKey === aPlayKey}
                      title="استماع للإجابة"
                      aria-label="استماع للإجابة"
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        playingKey === aPlayKey
                          ? 'bg-[#0F4C81] text-white'
                          : 'bg-[#0F4C81]/10 text-[#0F4C81] hover:bg-[#0F4C81]/20'
                      }`}
                    >
                      {loadingKey === aPlayKey ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : playingKey === aPlayKey ? (
                        <Square className="w-3 h-3 fill-current" />
                      ) : (
                        <Play className="w-3 h-3 fill-current" />
                      )}
                      <span>ج</span>
                    </button>

                    {/* Download Answer (⬇) — Direct static WAV link (or dynamic for custom-edited answer) */}
                    {answerStaticUrl ? (
                      <a
                        href={answerStaticUrl}
                        download={answerFilename}
                        title={`تحميل صوت الإجابة (${answerFilename})`}
                        aria-label="تحميل صوت الإجابة"
                        className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors shrink-0 inline-flex items-center justify-center"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          onDownloadAudio(
                            aDlKey,
                            answerAudioZh,
                            `${item.lesson === 'bazz2' ? 'BAZZ2' : 'BAZZ'}_A${String(item.number).padStart(2, '0')}_${answerZh}`
                          )
                        }
                        disabled={downloadingKey === aDlKey}
                        title="تحميل صوت الإجابة المعدّلة (WAV)"
                        aria-label="تحميل صوت الإجابة"
                        className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors shrink-0"
                      >
                        {downloadingKey === aDlKey ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}

                    {/* Play Full Q&A (🔊 الكل) */}
                    <button
                      type="button"
                      onClick={() =>
                        playingKey === qaPlayKey
                          ? onStopAudio()
                          : onPlaySequence(
                              qaPlayKey,
                              [
                                { text: questionAudioZh, staticUrl: item.questionAudioUrl },
                                { text: answerAudioZh, staticUrl: answerStaticUrl },
                              ],
                              `${item.lesson === 'bazz2' ? 'BAZZ 2' : 'BAZZ 1'} — محادثة ${item.number}`
                            )
                      }
                      disabled={loadingKey === qaPlayKey}
                      title="تشغيل السؤال ثم الإجابة"
                      aria-label="تشغيل السؤال والإجابة"
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        playingKey === qaPlayKey
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 bg-slate-100 hover:bg-slate-200/80'
                      }`}
                    >
                      {loadingKey === qaPlayKey ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                      <span>الكل</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Section B: Compact Reading Passages */}
      {filteredPassages.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-baseline justify-between border-b border-slate-200 pb-1.5">
            <h2 className="text-sm font-semibold text-slate-900">القسم الثاني: فقرات القراءة</h2>
            <span className="text-xs text-slate-500">اضغط على أي جملة للاستماع إليها منفردة</span>
          </div>

          <div className="flex flex-col gap-2.5">
            {filteredPassages.map((passage) => {
              const isBookmarked = bookmarks.has(passage.id);
              const fullPlayKey = `${passage.id}-full`;
              const passageFilename = passage.audioUrl.replace(/^\/audio\//, '');
              const showPinyin = isPinyinVisible(passage.id);
              const showArabic = isArabicVisible(passage.id);

              return (
                <article
                  key={passage.id}
                  className={`bg-white border rounded-xl p-4 sm:p-5 space-y-3 ${
                    isBookmarked ? 'border-amber-300/90' : 'border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <h3 className="font-zh text-lg font-bold text-slate-900" dir="ltr">
                        {passage.titleZh} ({passage.titleEn})
                      </h3>
                      <span className="text-xs text-slate-500">— {passage.titleAr}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          playingKey === fullPlayKey
                            ? onStopAudio()
                            : onPlayText(fullPlayKey, passage.textZh, passage.titleZh, passage.audioUrl)
                        }
                        disabled={loadingKey === fullPlayKey}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F4C81] hover:bg-[#0c3e6b] rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        {loadingKey === fullPlayKey ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : playingKey === fullPlayKey ? (
                          <Square className="w-3 h-3 fill-current" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current" />
                        )}
                        {playingKey === fullPlayKey ? 'إيقاف' : 'استماع للفقرة'}
                      </button>

                      <a
                        href={passage.audioUrl}
                        download={passageFilename}
                        title={`تحميل صوت الفقرة (${passageFilename})`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        تحميل
                      </a>

                      <button
                        type="button"
                        onClick={() =>
                          setCardPinyinOverrides((prev) => ({ ...prev, [passage.id]: !showPinyin }))
                        }
                        title="إظهار/إخفاء البينيين"
                        className={`w-7 h-7 text-xs font-semibold rounded-lg transition-colors ${
                          showPinyin
                            ? 'text-slate-600 hover:bg-slate-100'
                            : 'text-[#0F4C81] bg-[#0F4C81]/10'
                        }`}
                      >
                        P
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setCardArabicOverrides((prev) => ({ ...prev, [passage.id]: !showArabic }))
                        }
                        title="إظهار/إخفاء الترجمة"
                        className={`w-7 h-7 text-xs font-semibold rounded-lg transition-colors ${
                          showArabic
                            ? 'text-slate-600 hover:bg-slate-100'
                            : 'text-[#0F4C81] bg-[#0F4C81]/10'
                        }`}
                      >
                        ع
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleBookmark(passage.id)}
                        aria-label={isBookmarked ? 'إزالة من المهمة' : 'إضافة للمهمة'}
                        aria-pressed={isBookmarked}
                        className={`p-1.5 rounded-lg transition-colors ${
                          isBookmarked
                            ? 'text-amber-500 bg-amber-50 hover:bg-amber-100'
                            : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100'
                        }`}
                      >
                        <Star className={`w-4 h-4 ${isBookmarked ? 'fill-amber-500' : ''}`} />
                      </button>
                    </div>
                  </div>

                  <div
                    className="leading-[2.1] font-zh text-xl sm:text-2xl text-slate-900"
                    dir="ltr"
                    style={{ textAlign: 'right' }}
                  >
                    {passage.sentences.map((sentence) => {
                      const sKey = `${passage.id}-${sentence.id}`;
                      const isSentencePlaying = playingKey === sKey;
                      const isSentenceLoading = loadingKey === sKey;
                      return (
                        <button
                          key={sentence.id}
                          type="button"
                          onClick={() =>
                            isSentencePlaying
                              ? onStopAudio()
                              : onPlayText(sKey, sentence.zh, sentence.zh)
                          }
                          className={`inline text-right rounded-md px-1 py-0.5 transition-colors ${
                            isSentencePlaying
                              ? 'bg-[#0F4C81]/15 text-[#0F4C81]'
                              : isSentenceLoading
                                ? 'bg-slate-100 text-slate-600'
                                : 'hover:bg-slate-100'
                          }`}
                          title="اضغط للاستماع إلى هذه الجملة"
                        >
                          {sentence.zh}
                        </button>
                      );
                    })}
                  </div>

                  {(showPinyin || showArabic) && (
                    <div className="pt-2 border-t border-slate-100 space-y-1">
                      {showPinyin && (
                        <p
                          className="font-pinyin text-xs sm:text-sm text-slate-500 leading-relaxed"
                          dir="ltr"
                          style={{ textAlign: 'right' }}
                        >
                          {passage.pinyin}
                        </p>
                      )}
                      {showArabic && (
                        <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                          {passage.arabic}
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Section C: Compact Saved Custom Sentences */}
      {filteredCustom.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-baseline justify-between border-b border-slate-200 pb-1.5">
            <h2 className="text-sm font-semibold text-slate-900">القسم الثالث: الجمل المخصصة المحفوظة</h2>
            <span className="text-xs text-slate-500 tabular-nums">{filteredCustom.length} جملة</span>
          </div>

          <div className="flex flex-col gap-2.5">
            {filteredCustom.map((sentence, idx) => {
              const isBookmarked = bookmarks.has(sentence.id);
              const playKey = `custom-${sentence.id}`;
              const dlKey = `custom-${sentence.id}-dl`;
              const showPinyin = isPinyinVisible(sentence.id);
              const showArabic = isArabicVisible(sentence.id);

              return (
                <article
                  key={sentence.id}
                  className={`flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 p-3.5 rounded-xl border bg-white hover:border-slate-300 transition-colors ${
                    isBookmarked ? 'border-amber-300/90' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold tabular-nums flex items-center justify-center">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <button
                      type="button"
                      onClick={() => onToggleBookmark(sentence.id)}
                      aria-label={isBookmarked ? 'إزالة من المهمة' : 'إضافة للمهمة'}
                      className={`p-1.5 rounded-lg transition-colors ${
                        isBookmarked
                          ? 'text-amber-500 bg-amber-50 hover:bg-amber-100'
                          : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100'
                      }`}
                    >
                      <Star className={`w-4 h-4 ${isBookmarked ? 'fill-amber-500' : ''}`} />
                    </button>
                  </div>

                  <div className="flex-1 min-w-0 space-y-0.5">
                    <p
                      className="font-zh text-xl font-bold text-slate-900 leading-snug"
                      dir="ltr"
                      style={{ textAlign: 'right' }}
                    >
                      {sentence.zh}
                    </p>
                    {showPinyin && sentence.pinyin && (
                      <p
                        className="font-pinyin text-xs text-slate-500 leading-tight"
                        dir="ltr"
                        style={{ textAlign: 'right' }}
                      >
                        {sentence.pinyin}
                      </p>
                    )}
                    {showArabic && sentence.ar && (
                      <p className="text-xs text-slate-600 leading-tight">{sentence.ar}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        playingKey === playKey
                          ? onStopAudio()
                          : onPlayText(playKey, sentence.zh, sentence.zh)
                      }
                      disabled={loadingKey === playKey}
                      title="استماع"
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        playingKey === playKey
                          ? 'bg-[#0F4C81] text-white'
                          : 'bg-slate-100 text-slate-800 hover:bg-slate-200/80'
                      }`}
                    >
                      {loadingKey === playKey ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : playingKey === playKey ? (
                        <Square className="w-3 h-3 fill-current" />
                      ) : (
                        <Play className="w-3 h-3 fill-current" />
                      )}
                      <span>استماع</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDownloadAudio(dlKey, sentence.zh, `BAZZ_Custom_${sentence.zh}`)}
                      disabled={downloadingKey === dlKey}
                      title="تحميل WAV"
                      className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                    >
                      {downloadingKey === dlKey ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteCustomSentence(sentence.id)}
                      title="حذف الجملة"
                      aria-label="حذف الجملة"
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
