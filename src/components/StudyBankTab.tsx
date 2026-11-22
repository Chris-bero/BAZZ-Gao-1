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
import { ConversationItem, CustomStudySentence, ReadingPassage } from '../data';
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
  onPlayText: (key: string, text: string, label: string) => void;
  onPlaySequence: (key: string, texts: string[], label: string) => void;
  onStopAudio: () => void;
  onDownloadAudio: (key: string, text: string, filename: string) => void;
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
  const [filterMode, setFilterMode] = useState<'all' | 'bookmarked'>('all');
  const [globalShowPinyin, setGlobalShowPinyin] = useState(true);
  const [globalShowArabic, setGlobalShowArabic] = useState(true);
  const [globalShowAnswer, setGlobalShowAnswer] = useState(true);

  // Per-card visibility overrides (map of cardId -> boolean)
  const [cardPinyinOverrides, setCardPinyinOverrides] = useState<Record<string, boolean>>({});
  const [cardArabicOverrides, setCardArabicOverrides] = useState<Record<string, boolean>>({});
  const [cardAnswerOverrides, setCardAnswerOverrides] = useState<Record<string, boolean>>({});

  // Inline edit state for editable questions (4, 5, 6)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftZh, setDraftZh] = useState('');
  const [draftPinyin, setDraftPinyin] = useState('');
  const [draftAr, setDraftAr] = useState('');

  const isPinyinVisible = (id: string) => cardPinyinOverrides[id] ?? globalShowPinyin;
  const isArabicVisible = (id: string) => cardArabicOverrides[id] ?? globalShowArabic;
  const isAnswerVisible = (id: string) => cardAnswerOverrides[id] ?? globalShowAnswer;

  const toggleGlobalPinyin = () => {
    const next = !globalShowPinyin;
    setGlobalShowPinyin(next);
    setCardPinyinOverrides({});
  };

  const toggleGlobalArabic = () => {
    const next = !globalShowArabic;
    setGlobalShowArabic(next);
    setCardArabicOverrides({});
  };

  const toggleGlobalAnswer = () => {
    const next = !globalShowAnswer;
    setGlobalShowAnswer(next);
    setCardAnswerOverrides({});
  };

  const filteredItems =
    filterMode === 'bookmarked' ? items.filter((item) => bookmarks.has(item.id)) : items;
  const filteredPassages =
    filterMode === 'bookmarked' ? passages.filter((p) => bookmarks.has(p.id)) : passages;
  const filteredCustom =
    filterMode === 'bookmarked' ? customSentences.filter((s) => bookmarks.has(s.id)) : customSentences;

  const totalAllCount = items.length + passages.length + customSentences.length;
  const totalBookmarkedCount =
    items.filter((i) => bookmarks.has(i.id)).length +
    passages.filter((p) => bookmarks.has(p.id)).length +
    customSentences.filter((s) => bookmarks.has(s.id)).length;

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
    <div className="space-y-8">
      {/* Section Intro & Filter Toolbar */}
      <div className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              بنك الأسئلة والفقرات — BAZZ 1
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500 tabular-nums">
              <span>{items.length} سؤال محادثة</span>
              <span aria-hidden="true">·</span>
              <span>{passages.length} فقرة قراءة</span>
              {customSentences.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{customSentences.length} جملة مخصصة</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="text-amber-700 font-medium">{totalBookmarkedCount} مهمة للامتحان</span>
            </div>
          </div>

          {/* Filter Segmented Control */}
          <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-xl self-start md:self-auto">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums ${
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
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                filterMode === 'bookmarked'
                  ? 'bg-white text-amber-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
              المهمة فقط ({totalBookmarkedCount})
            </button>
          </div>
        </div>

        {/* Global Self-Test Toggles */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <span className="text-xs font-medium text-slate-500 ml-1 whitespace-nowrap shrink-0">
            خيارات الاختبار الذاتي:
          </span>
          <button
            type="button"
            onClick={toggleGlobalPinyin}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              globalShowPinyin
                ? 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                : 'bg-[#0F4C81] border-[#0F4C81] text-white hover:bg-[#0c3e6b]'
            }`}
          >
            {globalShowPinyin ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            {globalShowPinyin ? 'إخفاء البينيين (Pinyin)' : 'إظهار البينيين (Pinyin)'}
          </button>

          <button
            type="button"
            onClick={toggleGlobalArabic}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              globalShowArabic
                ? 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                : 'bg-[#0F4C81] border-[#0F4C81] text-white hover:bg-[#0c3e6b]'
            }`}
          >
            {globalShowArabic ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            {globalShowArabic ? 'إخفاء الترجمة العربية' : 'إظهار الترجمة العربية'}
          </button>

          <button
            type="button"
            onClick={toggleGlobalAnswer}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              globalShowAnswer
                ? 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                : 'bg-[#0F4C81] border-[#0F4C81] text-white hover:bg-[#0c3e6b]'
            }`}
          >
            {globalShowAnswer ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            {globalShowAnswer ? 'إخفاء الإجابات للمراجعة' : 'إظهار الإجابات'}
          </button>
        </div>
      </div>

      {/* Empty Bookmarked State */}
      {filterMode === 'bookmarked' && totalBookmarkedCount === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <Bookmark className="w-8 h-8 text-slate-300 mx-auto" />
          <h2 className="text-lg font-semibold text-slate-800">لا توجد عناصر مميزة بنجمة حالياً</h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            اضغط على أيقونة النجمة بجانب أي سؤال أو فقرة لحفظها هنا ومراجعتها بسرعة قبل الامتحان.
          </p>
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className="mt-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-lg hover:bg-[#0c3e6b] transition-colors"
          >
            عرض جميع الأسئلة
          </button>
        </div>
      )}

      {/* Section A: Conversation Q&A */}
      {filteredItems.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-baseline justify-between border-b border-slate-200 pb-2.5">
            <h2 className="text-lg font-semibold text-slate-900">
              القسم الأول: أسئلة المحادثة
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {filteredItems.length} من {items.length}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {filteredItems.map((item) => {
              const isBookmarked = bookmarks.has(item.id);
              const edited = editedAnswers[item.id];
              const answerZh = edited?.answerZh ?? item.answerZh;
              const answerAudioZh = edited?.answerZh ?? item.answerAudioZh ?? item.answerZh;
              const answerPinyin = edited?.answerPinyin ?? item.answerPinyin;
              const answerAr = edited?.answerAr ?? item.answerAr;
              const questionAudioZh = item.questionAudioZh ?? item.questionZh;

              const qPlayKey = `${item.id}-q`;
              const aPlayKey = `${item.id}-a`;
              const qaPlayKey = `${item.id}-qa`;
              const qDlKey = `${item.id}-q-dl`;
              const aDlKey = `${item.id}-a-dl`;

              const showPinyin = isPinyinVisible(item.id);
              const showArabic = isArabicVisible(item.id);
              const showAnswer = isAnswerVisible(item.id);
              const isEditingThis = editingId === item.id;

              return (
                <article
                  key={item.id}
                  className={`bg-white border rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                    isBookmarked ? 'border-amber-300/90' : 'border-slate-200/90'
                  }`}
                >
                  {/* Top Bar: Index + Per-Card Toggles + Bookmark */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {String(item.number).padStart(2, '0')}
                      </span>
                      {item.editable && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>إجابة قابلة للتعديل</span>
                        </>
                      )}
                      {isBookmarked && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-700 font-medium">مهم للامتحان</span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setCardPinyinOverrides((prev) => ({
                            ...prev,
                            [item.id]: !showPinyin,
                          }))
                        }
                        title={showPinyin ? 'إخفاء البينيين لهذا السؤال' : 'إظهار البينيين لهذا السؤال'}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          showPinyin
                            ? 'text-slate-600 hover:bg-slate-100'
                            : 'text-[#0F4C81] bg-[#0F4C81]/10'
                        }`}
                      >
                        Pinyin
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCardArabicOverrides((prev) => ({
                            ...prev,
                            [item.id]: !showArabic,
                          }))
                        }
                        title={showArabic ? 'إخفاء الترجمة لهذا السؤال' : 'إظهار الترجمة لهذا السؤال'}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          showArabic
                            ? 'text-slate-600 hover:bg-slate-100'
                            : 'text-[#0F4C81] bg-[#0F4C81]/10'
                        }`}
                      >
                        عربي
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleBookmark(item.id)}
                        aria-label={isBookmarked ? 'إزالة من الأسئلة المهمة' : 'إضافة للأسئلة المهمة'}
                        aria-pressed={isBookmarked}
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

                  {/* Question Section */}
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 flex-1 min-w-0">
                        <p className="text-xs font-medium text-slate-400">السؤال</p>
                        <p
                          className="font-zh text-2xl font-medium text-slate-900 leading-snug tracking-wide"
                          dir="ltr"
                          style={{ textAlign: 'right' }}
                        >
                          {item.questionZh}
                        </p>
                        {showPinyin && (
                          <p
                            className="font-pinyin text-sm text-slate-500 leading-relaxed"
                            dir="ltr"
                            style={{ textAlign: 'right' }}
                          >
                            {item.questionPinyin}
                          </p>
                        )}
                        {showArabic && (
                          <p className="text-sm text-slate-700 leading-relaxed">{item.questionAr}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          playingKey === qPlayKey
                            ? onStopAudio()
                            : onPlayText(qPlayKey, questionAudioZh, item.questionZh)
                        }
                        disabled={loadingKey === qPlayKey}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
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
                          <Play className="w-3.5 h-3.5 fill-current" />
                        )}
                        استماع للسؤال
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onDownloadAudio(
                            qDlKey,
                            questionAudioZh,
                            `BAZZ_Q${String(item.number).padStart(2, '0')}_${questionAudioZh}`
                          )
                        }
                        disabled={downloadingKey === qDlKey}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                        title="تحميل صوت السؤال بصيغة WAV"
                      >
                        {downloadingKey === qDlKey ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        تحميل
                      </button>
                    </div>
                  </div>

                  {/* Subtle Hairline Divider */}
                  <hr className="border-slate-100" />

                  {/* Answer Section */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-400">الإجابة النموذجية</span>
                      <div className="flex items-center gap-1.5">
                        {!showAnswer && (
                          <button
                            type="button"
                            onClick={() =>
                              setCardAnswerOverrides((prev) => ({ ...prev, [item.id]: true }))
                            }
                            className="text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap shrink-0"
                          >
                            كشف الإجابة
                          </button>
                        )}
                        {item.editable && !isEditingThis && (
                          <button
                            type="button"
                            onClick={() => startEditing(item)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-[#0F4C81] hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            <Pencil className="w-3 h-3" />
                            تعديل
                          </button>
                        )}
                        {item.editable && edited && !isEditingThis && (
                          <button
                            type="button"
                            onClick={() => onResetEditedAnswer(item.id)}
                            title="استعادة الإجابة الأصلية"
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="w-3 h-3" />
                            استعادة
                          </button>
                        )}
                      </div>
                    </div>

                    {isEditingThis ? (
                      <div className="space-y-2.5 pt-1">
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">الإجابة بالصينية (Hanzi)</label>
                          <input
                            type="text"
                            value={draftZh}
                            onChange={(e) => setDraftZh(e.target.value)}
                            dir="ltr"
                            className="w-full px-3 py-2 text-base font-zh bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F4C81] focus:bg-white"
                            placeholder="اكتب إجابتك بالصينية..."
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-xs text-slate-500 mb-1">البينيين (اختياري)</label>
                            <input
                              type="text"
                              value={draftPinyin}
                              onChange={(e) => setDraftPinyin(e.target.value)}
                              dir="ltr"
                              className="w-full px-3 py-1.5 text-sm font-pinyin bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F4C81] focus:bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-slate-500 mb-1">الترجمة العربية (اختياري)</label>
                            <input
                              type="text"
                              value={draftAr}
                              onChange={(e) => setDraftAr(e.target.value)}
                              className="w-full px-3 py-1.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F4C81] focus:bg-white"
                            />
                          </div>
                        </div>
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => commitEdit(item)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F4C81] hover:bg-[#0c3e6b] rounded-lg transition-colors whitespace-nowrap shrink-0"
                          >
                            <Check className="w-3.5 h-3.5" />
                            حفظ الإجابة
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                            إلغاء
                          </button>
                        </div>
                      </div>
                    ) : showAnswer ? (
                      <>
                        <div className="space-y-1">
                          <p
                            className="font-zh text-xl font-medium text-[#0F4C81] leading-snug"
                            dir="ltr"
                            style={{ textAlign: 'right' }}
                          >
                            {answerZh}
                          </p>
                          {showPinyin && answerPinyin && (
                            <p
                              className="font-pinyin text-sm text-slate-500"
                              dir="ltr"
                              style={{ textAlign: 'right' }}
                            >
                              {answerPinyin}
                            </p>
                          )}
                          {showArabic && answerAr && (
                            <p className="text-sm text-slate-600">{answerAr}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                playingKey === aPlayKey
                                  ? onStopAudio()
                                  : onPlayText(aPlayKey, answerAudioZh, answerZh)
                              }
                              disabled={loadingKey === aPlayKey}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                                playingKey === aPlayKey
                                  ? 'bg-[#0F4C81] text-white'
                                  : 'bg-[#0F4C81]/10 text-[#0F4C81] hover:bg-[#0F4C81]/15'
                              }`}
                            >
                              {loadingKey === aPlayKey ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : playingKey === aPlayKey ? (
                                <Square className="w-3 h-3 fill-current" />
                              ) : (
                                <Play className="w-3.5 h-3.5 fill-current" />
                              )}
                              استماع للإجابة
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                onDownloadAudio(
                                  aDlKey,
                                  answerAudioZh,
                                  `BAZZ_A${String(item.number).padStart(2, '0')}_${answerZh}`
                                )
                              }
                              disabled={downloadingKey === aDlKey}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                              title="تحميل صوت الإجابة بصيغة WAV"
                            >
                              {downloadingKey === aDlKey ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                              تحميل
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              playingKey === qaPlayKey
                                ? onStopAudio()
                                : onPlaySequence(
                                    qaPlayKey,
                                    [questionAudioZh, answerAudioZh],
                                    `محادثة ${item.number}`
                                  )
                            }
                            disabled={loadingKey === qaPlayKey}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                              playingKey === qaPlayKey
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                            }`}
                          >
                            {loadingKey === qaPlayKey ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Volume2 className="w-3.5 h-3.5" />
                            )}
                            سؤال + إجابة
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="py-3 text-sm text-slate-400">
                        الإجابة مخفية للاختبار الذاتي — حاول الرد بصوتك ثم اضغط «كشف الإجابة».
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Section B: Reading Passages */}
      {filteredPassages.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-baseline justify-between border-b border-slate-200 pb-2.5">
            <h2 className="text-lg font-semibold text-slate-900">القسم الثاني: فقرات القراءة</h2>
            <span className="text-xs text-slate-500">اضغط على أي جملة للاستماع إليها منفردة</span>
          </div>

          <div className="space-y-5">
            {filteredPassages.map((passage) => {
              const isBookmarked = bookmarks.has(passage.id);
              const fullPlayKey = `${passage.id}-full`;
              const fullDlKey = `${passage.id}-full-dl`;
              const showPinyin = isPinyinVisible(passage.id);
              const showArabic = isArabicVisible(passage.id);

              return (
                <article
                  key={passage.id}
                  className={`bg-white border rounded-xl p-6 space-y-5 ${
                    isBookmarked ? 'border-amber-300/90' : 'border-slate-200/90'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2.5">
                        <h3 className="font-zh text-xl font-semibold text-slate-900" dir="ltr">
                          {passage.titleZh} ({passage.titleEn})
                        </h3>
                        <span className="text-sm text-slate-500">— {passage.titleAr}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          playingKey === fullPlayKey
                            ? onStopAudio()
                            : onPlayText(fullPlayKey, passage.textZh, passage.titleZh)
                        }
                        disabled={loadingKey === fullPlayKey}
                        className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                          playingKey === fullPlayKey
                            ? 'bg-[#0F4C81] text-white'
                            : 'bg-[#0F4C81] text-white hover:bg-[#0c3e6b]'
                        }`}
                      >
                        {loadingKey === fullPlayKey ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : playingKey === fullPlayKey ? (
                          <Square className="w-3 h-3 fill-current" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current" />
                        )}
                        {playingKey === fullPlayKey ? 'إيقاف الفقرة' : 'استماع للفقرة كاملة'}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onDownloadAudio(fullDlKey, passage.textZh, `BAZZ_Reading_${passage.titleZh}`)
                        }
                        disabled={downloadingKey === fullDlKey}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        {downloadingKey === fullDlKey ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        تحميل الصوت
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setCardPinyinOverrides((prev) => ({ ...prev, [passage.id]: !showPinyin }))
                        }
                        className={`px-2.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                          showPinyin
                            ? 'text-slate-600 hover:bg-slate-100'
                            : 'text-[#0F4C81] bg-[#0F4C81]/10'
                        }`}
                      >
                        Pinyin
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setCardArabicOverrides((prev) => ({ ...prev, [passage.id]: !showArabic }))
                        }
                        className={`px-2.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                          showArabic
                            ? 'text-slate-600 hover:bg-slate-100'
                            : 'text-[#0F4C81] bg-[#0F4C81]/10'
                        }`}
                      >
                        عربي
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleBookmark(passage.id)}
                        aria-label={isBookmarked ? 'إزالة من المهمة' : 'إضافة للمهمة'}
                        aria-pressed={isBookmarked}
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

                  {/* Interactive Hanzi Paragraph */}
                  <div className="leading-[2.3] font-zh text-2xl sm:text-[26px] text-slate-900" dir="ltr" style={{ textAlign: 'right' }}>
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

                  {(showPinyin || showArabic) && <hr className="border-slate-100" />}

                  {showPinyin && (
                    <p
                      className="font-pinyin text-base text-slate-600 leading-relaxed"
                      dir="ltr"
                      style={{ textAlign: 'right' }}
                    >
                      {passage.pinyin}
                    </p>
                  )}

                  {showArabic && (
                    <p className="text-base text-slate-700 leading-relaxed">{passage.arabic}</p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Section C: Saved Custom Sentences from Tab 3 */}
      {filteredCustom.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-baseline justify-between border-b border-slate-200 pb-2.5">
            <h2 className="text-lg font-semibold text-slate-900">القسم الثالث: الجمل المخصصة المحفوظة</h2>
            <span className="text-xs text-slate-500 tabular-nums">{filteredCustom.length} جملة</span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredCustom.map((sentence, idx) => {
              const isBookmarked = bookmarks.has(sentence.id);
              const playKey = `custom-${sentence.id}`;
              const dlKey = `custom-${sentence.id}-dl`;
              const showPinyin = isPinyinVisible(sentence.id);
              const showArabic = isArabicVisible(sentence.id);

              return (
                <article
                  key={sentence.id}
                  className={`bg-white border rounded-xl p-5 space-y-3 ${
                    isBookmarked ? 'border-amber-300/90' : 'border-slate-200/90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>جملة مخصصة</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onToggleBookmark(sentence.id)}
                        aria-label={isBookmarked ? 'إزالة من المهمة' : 'إضافة للمهمة'}
                        className={`p-2 rounded-lg transition-colors ${
                          isBookmarked
                            ? 'text-amber-500 bg-amber-50 hover:bg-amber-100'
                            : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100'
                        }`}
                      >
                        <Star className={`w-4 h-4 ${isBookmarked ? 'fill-amber-500' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCustomSentence(sentence.id)}
                        aria-label="حذف الجملة"
                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <p
                    className="font-zh text-2xl font-medium text-slate-900 leading-snug"
                    dir="ltr"
                    style={{ textAlign: 'right' }}
                  >
                    {sentence.zh}
                  </p>
                  {showPinyin && sentence.pinyin && (
                    <p
                      className="font-pinyin text-sm text-slate-500"
                      dir="ltr"
                      style={{ textAlign: 'right' }}
                    >
                      {sentence.pinyin}
                    </p>
                  )}
                  {showArabic && sentence.ar && (
                    <p className="text-sm text-slate-700">{sentence.ar}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        playingKey === playKey
                          ? onStopAudio()
                          : onPlayText(playKey, sentence.zh, sentence.zh)
                      }
                      disabled={loadingKey === playKey}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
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
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                      استماع
                    </button>

                    <button
                      type="button"
                      onClick={() => onDownloadAudio(dlKey, sentence.zh, `BAZZ_Custom_${sentence.zh}`)}
                      disabled={downloadingKey === dlKey}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {downloadingKey === dlKey ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      تحميل WAV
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
