import { useState } from 'react';
import JSZip from 'jszip';
import {
  Archive,
  BookmarkPlus,
  Check,
  Download,
  Loader2,
  Play,
  Plus,
  Square,
  Star,
  Trash2,
} from 'lucide-react';
import { CustomStudySentence } from '../data';
import {
  getMandarinAudioBlob,
  sanitizeFilename,
  triggerBlobDownload,
  VoiceOption,
} from '../services/audioEngine';
import { MissingAudioPackCard } from './MissingAudioPackCard';

interface GeneratedLineItem {
  id: string;
  zh: string;
  pinyin: string;
  ar: string;
  bookmarked: boolean;
  savedId?: string;
}

interface VoiceGeneratorTabProps {
  voice: VoiceOption;
  playingKey: string | null;
  loadingKey: string | null;
  downloadingKey: string | null;
  onPlayText: (key: string, text: string, label: string) => void;
  onStopAudio: () => void;
  onDownloadAudio: (key: string, text: string, filename: string) => void;
  onSaveToStudyBank: (sentence: CustomStudySentence, bookmarked: boolean) => void;
  onError: (msg: string) => void;
}

const SAMPLE_SETS = [
  {
    label: 'تحيات يومية',
    lines: '你好！请问你叫什么名字？\n很高兴认识你。\n今天天气很好。\n谢谢你的帮助，再见！',
  },
  {
    label: 'مراجعة أرقام ومواعيد',
    lines: '现在几点了？\n今天是星期三。\n我每天早上六点半起床。\n周末我喜欢和朋友去喝咖啡。',
  },
];

export function VoiceGeneratorTab({
  voice,
  playingKey,
  loadingKey,
  downloadingKey,
  onPlayText,
  onStopAudio,
  onDownloadAudio,
  onSaveToStudyBank,
  onError,
}: VoiceGeneratorTabProps) {
  const [inputText, setInputText] = useState('');
  const [lines, setLines] = useState<GeneratedLineItem[]>([]);
  const [isZipping, setIsZipping] = useState(false);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null);

  const handleGenerateCards = () => {
    const rawLines = inputText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (rawLines.length === 0) return;

    const newItems: GeneratedLineItem[] = rawLines.map((zh, i) => ({
      id: `gen-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
      zh,
      pinyin: '',
      ar: '',
      bookmarked: false,
    }));

    setLines((prev) => [...newItems, ...prev]);
    setInputText('');
  };

  const handleToggleLineBookmark = (id: string) => {
    setLines((prev) =>
      prev.map((item) => (item.id === id ? { ...item, bookmarked: !item.bookmarked } : item))
    );
  };

  const handleUpdateLineNote = (id: string, field: 'pinyin' | 'ar', value: string) => {
    setLines((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const handleRemoveLine = (id: string) => {
    setLines((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSaveLine = (item: GeneratedLineItem) => {
    if (item.savedId) return;
    const savedId = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    onSaveToStudyBank(
      {
        id: savedId,
        zh: item.zh,
        pinyin: item.pinyin.trim(),
        ar: item.ar.trim(),
        createdAt: Date.now(),
      },
      item.bookmarked
    );
    setLines((prev) => prev.map((l) => (l.id === item.id ? { ...l, savedId } : l)));
  };

  const handleDownloadAllZip = async () => {
    if (lines.length === 0 || isZipping) return;
    setIsZipping(true);
    setZipProgress({ done: 0, total: lines.length });

    try {
      const zip = new JSZip();
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const blob = await getMandarinAudioBlob(line.zh, voice);
        const indexPrefix = String(i + 1).padStart(2, '0');
        const safeName = sanitizeFilename(line.zh, `line_${indexPrefix}`);
        zip.file(`${indexPrefix}_${safeName}.wav`, blob);
        setZipProgress({ done: i + 1, total: lines.length });
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      triggerBlobDownload(zipBlob, `BAZZ_Mandarin_Audio_${voice}.zip`);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'تعذر تجهيز ملف ZIP للصوتيات.');
    } finally {
      setIsZipping(false);
      setZipProgress(null);
    }
  };

  const pendingLineCount = inputText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          مولد الصوتيات المخصصة والتحميل
        </h1>
        <p className="text-sm text-slate-600 max-w-2xl">
          اكتب أو الصق أي جمل باللغة الصينية (كل سطر يُقسّم إلى بطاقة صوتية مستقلة) للاستماع إليها بنطق طبيعي أو تحميلها كملفات WAV منفردة أو مجمعة في ملف ZIP.
        </p>
      </div>

      {/* Multi-Line Input Panel */}
      <section className="bg-white border border-slate-200/90 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="custom-zh-input" className="text-sm font-semibold text-slate-900">
            أدخل الجمل الصينية (سطر لكل جملة)
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400">أمثلة سريعة:</span>
            {SAMPLE_SETS.map((sample) => (
              <button
                key={sample.label}
                type="button"
                onClick={() => setInputText(sample.lines)}
                className="px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {sample.label}
              </button>
            ))}
          </div>
        </div>

        <textarea
          id="custom-zh-input"
          rows={5}
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          dir="ltr"
          placeholder={'你好，请问你叫什么名字？\n我每天八点上课。\n北京是中国的首都。'}
          className="w-full p-4 font-zh text-lg leading-relaxed bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#0F4C81] focus:bg-white resize-y text-right placeholder:text-slate-400"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-slate-500 tabular-nums">
            {pendingLineCount > 0
              ? `سيتم إنشاء ${pendingLineCount} ${pendingLineCount === 1 ? 'بطاقة صوتية' : 'بطاقات صوتية'}`
              : 'كل سطر جديد سيصبح ملفاً صوتياً مستقلاً'}
          </span>

          <button
            type="button"
            onClick={handleGenerateCards}
            disabled={pendingLineCount === 0}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0c3e6b] disabled:opacity-40 disabled:cursor-not-allowed rounded-xl transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            توليد البطاقات الصوتية
          </button>
        </div>
      </section>

      {/* Generated Cards Section */}
      {lines.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2.5">
              <h2 className="text-lg font-semibold text-slate-900">البطاقات الصوتية المولّدة</h2>
              <span className="text-xs text-slate-500 tabular-nums">({lines.length})</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDownloadAllZip()}
                disabled={isZipping}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0c3e6b] disabled:opacity-70 rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums"
              >
                {isZipping ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    جاري التجهيز ({zipProgress?.done ?? 0} / {zipProgress?.total ?? lines.length})...
                  </>
                ) : (
                  <>
                    <Archive className="w-3.5 h-3.5" />
                    تحميل الكل كملف ZIP
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  onStopAudio();
                  setLines([]);
                }}
                disabled={isZipping}
                className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                مسح القائمة
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {lines.map((line, index) => {
              const playKey = `gen-play-${line.id}`;
              const dlKey = `gen-dl-${line.id}`;
              const isPlaying = playingKey === playKey;
              const isLoading = loadingKey === playKey;
              const isDownloading = downloadingKey === dlKey;

              return (
                <article
                  key={line.id}
                  className={`bg-white border rounded-xl p-5 space-y-4 ${
                    line.bookmarked ? 'border-amber-300/90' : 'border-slate-200/90'
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1 flex-1 min-w-0">
                      <span className="text-xs font-semibold text-slate-400 tabular-nums">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <p
                        className="font-zh text-2xl font-medium text-slate-900 leading-snug"
                        dir="ltr"
                        style={{ textAlign: 'right' }}
                      >
                        {line.zh}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleLineBookmark(line.id)}
                        aria-label={line.bookmarked ? 'إزالة النجمة' : 'تمييز بنجمة'}
                        aria-pressed={line.bookmarked}
                        className={`p-2 rounded-lg transition-colors ${
                          line.bookmarked
                            ? 'text-amber-500 bg-amber-50 hover:bg-amber-100'
                            : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100'
                        }`}
                      >
                        <Star className={`w-4 h-4 ${line.bookmarked ? 'fill-amber-500' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveLine(line.id)}
                        aria-label="حذف السطر"
                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Optional Pinyin & Arabic inputs before saving to Study Bank */}
                  {!line.savedId && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={line.pinyin}
                        onChange={(e) => handleUpdateLineNote(line.id, 'pinyin', e.target.value)}
                        dir="ltr"
                        placeholder="Pinyin (اختياري قبل الحفظ)"
                        className="px-3 py-1.5 text-xs font-pinyin bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F4C81] focus:bg-white text-right"
                      />
                      <input
                        type="text"
                        value={line.ar}
                        onChange={(e) => handleUpdateLineNote(line.id, 'ar', e.target.value)}
                        placeholder="الترجمة العربية (اختياري قبل الحفظ)"
                        className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F4C81] focus:bg-white"
                      />
                    </div>
                  )}

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() =>
                          isPlaying ? onStopAudio() : onPlayText(playKey, line.zh, line.zh)
                        }
                        disabled={isLoading}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                          isPlaying
                            ? 'bg-[#0F4C81] text-white'
                            : 'bg-slate-100 text-slate-800 hover:bg-slate-200/80'
                        }`}
                      >
                        {isLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isPlaying ? (
                          <Square className="w-3 h-3 fill-current" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current" />
                        )}
                        {isLoading ? 'جاري التوليد...' : isPlaying ? 'إيقاف' : 'استماع'}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onDownloadAudio(
                            dlKey,
                            line.zh,
                            `Custom_${String(index + 1).padStart(2, '0')}_${line.zh}`
                          )
                        }
                        disabled={isDownloading}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        {isDownloading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        تحميل WAV
                      </button>
                    </div>

                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => handleSaveLine(line)}
                        disabled={Boolean(line.savedId)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                          line.savedId
                            ? 'text-emerald-700 bg-emerald-50 cursor-default'
                            : 'text-[#0F4C81] bg-[#0F4C81]/10 hover:bg-[#0F4C81]/15'
                        }`}
                      >
                        {line.savedId ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            تم الحفظ في بنك الأسئلة
                          </>
                        ) : (
                          <>
                            <BookmarkPlus className="w-3.5 h-3.5" />
                            حفظ في بنك الأسئلة
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Pre-Bundled Missing Audio Pack Generator (BAZZ 1 & BAZZ 2) */}
      <MissingAudioPackCard voice={voice} />
    </div>
  );
}
