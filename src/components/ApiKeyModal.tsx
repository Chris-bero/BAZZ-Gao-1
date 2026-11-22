import { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertCircle,
  Check,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Package,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { PREBUNDLED_AUDIO_MANIFEST } from '../data';
import {
  getMandarinAudioBlob,
  getSavedLocalApiKey,
  saveLocalApiKey,
  triggerBlobDownload,
  VOICE_OPTIONS,
  VoiceOption,
} from '../services/audioEngine';

interface ApiKeyModalProps {
  isOpen: boolean;
  voice: VoiceOption;
  onClose: () => void;
  onSaved: (hasKey: boolean) => void;
}

interface ExportProgressState {
  status: 'idle' | 'running' | 'done' | 'partial' | 'error';
  completed: number;
  total: number;
  currentFilename: string;
  currentLabel: string;
  failedFiles: string[];
  errorMessage: string | null;
}

export function ApiKeyModal({ isOpen, voice, onClose, onSaved }: ApiKeyModalProps) {
  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [serverHasKey, setServerHasKey] = useState<boolean | null>(null);

  const [exportState, setExportState] = useState<ExportProgressState>({
    status: 'idle',
    completed: 0,
    total: PREBUNDLED_AUDIO_MANIFEST.length,
    currentFilename: '',
    currentLabel: '',
    failedFiles: [],
    errorMessage: null,
  });

  const abortExportRef = useRef(false);
  const partialZipRef = useRef<Blob | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setKeyInput(getSavedLocalApiKey());
    setShowKey(false);
    setSavedNotice(false);

    let cancelled = false;
    fetch('/api/health', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { hasServerKey?: boolean } | null) => {
        if (!cancelled) setServerHasKey(Boolean(data?.hasServerKey));
      })
      .catch(() => {
        if (!cancelled) setServerHasKey(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const isExporting = exportState.status === 'running';
  const voiceLabel = VOICE_OPTIONS.find((v) => v.id === voice)?.labelAr ?? voice;

  const handleClose = () => {
    if (isExporting) {
      abortExportRef.current = true;
    }
    onClose();
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = keyInput.trim();
    saveLocalApiKey(trimmed);
    setSavedNotice(true);
    onSaved(Boolean(trimmed));
    setTimeout(() => {
      onClose();
    }, 550);
  };

  const handleClear = () => {
    saveLocalApiKey('');
    setKeyInput('');
    onSaved(false);
  };

  const handleCancelExport = () => {
    abortExportRef.current = true;
  };

  const handleExportPrebundledZip = async () => {
    if (isExporting) return;

    // Persist any unsaved key input first so the generator uses it immediately
    const trimmedKey = keyInput.trim();
    if (trimmedKey !== getSavedLocalApiKey()) {
      saveLocalApiKey(trimmedKey);
      onSaved(Boolean(trimmedKey));
    }

    abortExportRef.current = false;
    partialZipRef.current = null;

    const total = PREBUNDLED_AUDIO_MANIFEST.length;
    const zip = new JSZip();
    const failedFiles: string[] = [];
    let successCount = 0;
    let lastErrorMessage: string | null = null;

    setExportState({
      status: 'running',
      completed: 0,
      total,
      currentFilename: PREBUNDLED_AUDIO_MANIFEST[0]?.filename ?? '',
      currentLabel: PREBUNDLED_AUDIO_MANIFEST[0]?.label ?? '',
      failedFiles: [],
      errorMessage: null,
    });

    for (let i = 0; i < total; i++) {
      if (abortExportRef.current) break;

      const entry = PREBUNDLED_AUDIO_MANIFEST[i];
      setExportState({
        status: 'running',
        completed: i + 1,
        total,
        currentFilename: entry.filename,
        currentLabel: entry.label,
        failedFiles: [...failedFiles],
        errorMessage: null,
      });

      let generatedBlob: Blob | null = null;
      let itemError: unknown = null;

      // Extra retry wrapper specifically for transient 503 errors during batch export
      for (let attempt = 1; attempt <= 3; attempt++) {
        if (abortExportRef.current) break;
        try {
          generatedBlob = await getMandarinAudioBlob(entry.text, voice, {
            skipStatic: true,
            maxRetries: 3,
          });
          break;
        } catch (err: unknown) {
          itemError = err;
          const msg = err instanceof Error ? err.message : String(err);
          const isTransient503 =
            msg.includes('503') || msg.includes('502') || msg.includes('504') || msg.includes('overloaded');
          if (isTransient503 && attempt < 3) {
            await new Promise((r) => setTimeout(r, 1200 * attempt));
            continue;
          }
          break;
        }
      }

      if (abortExportRef.current) break;

      if (generatedBlob) {
        zip.file(entry.filename, generatedBlob);
        successCount += 1;
      } else {
        failedFiles.push(entry.filename);
        lastErrorMessage =
          itemError instanceof Error ? itemError.message : 'تعذر توليد الملف الصوتي عبر Gemini TTS.';
        console.error(`[Audio Pack Export Error] ${entry.filename}`, itemError);

        // Stop early on hard quota/auth errors rather than hammering failing calls
        if (
          lastErrorMessage.includes('الحصة المجانية') ||
          lastErrorMessage.includes('غير صالح') ||
          lastErrorMessage.includes('غير متوفر')
        ) {
          break;
        }
      }

      // Gentle 800ms delay between requests to avoid overloading Gemini TTS
      if (i < total - 1 && !abortExportRef.current) {
        await new Promise((r) => setTimeout(r, 800));
      }
    }

    if (successCount > 0) {
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      partialZipRef.current = zipBlob;

      if (failedFiles.length === 0 && !abortExportRef.current) {
        triggerBlobDownload(zipBlob, 'audio.zip');
        setExportState({
          status: 'done',
          completed: total,
          total,
          currentFilename: '',
          currentLabel: '',
          failedFiles: [],
          errorMessage: null,
        });
        return;
      }

      // Partial completion (e.g., cancelled or quota hit mid-run)
      triggerBlobDownload(zipBlob, 'audio.zip');
      setExportState({
        status: 'partial',
        completed: successCount,
        total,
        currentFilename: '',
        currentLabel: '',
        failedFiles,
        errorMessage: abortExportRef.current
          ? `تم إيقاف التوليد بعد ${successCount} من ${total} ملف، وتم تحميل الملفات الجاهزة.`
          : `تم توليد ${successCount} من ${total} ملف وتحميل audio.zip. توقّف الباقي بسبب: ${lastErrorMessage ?? 'خطأ مؤقت'}.`,
      });
      return;
    }

    setExportState({
      status: 'error',
      completed: 0,
      total,
      currentFilename: '',
      currentLabel: '',
      failedFiles,
      errorMessage: abortExportRef.current
        ? 'تم إلغاء توليد حزمة الصوتيات.'
        : lastErrorMessage ?? 'تعذر توليد حزمة الصوتيات. تحقق من مفتاح API أو الحصة المتاحة.',
    });
  };

  const progressPct =
    exportState.total > 0 ? Math.round((exportState.completed / exportState.total) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-key-modal-title"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-lg my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#0F4C81]/10 text-[#0F4C81] flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 id="api-key-modal-title" className="text-base font-bold text-slate-900">
                إعدادات الصوت / Gemini API Key
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                مطلوب فقط عند التشغيل المستقل بدون خادم أو لاستخدام حصتك الخاصة
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="إغلاق"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {serverHasKey && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed">
            الصوت يعمل تلقائياً عبر مفتاح الخادم المدمج. يمكنك ترك الحقل فارغاً لاستخدامه مباشرة، أو إدخال مفتاح Google AI Studio الشخصي.
          </div>
        )}

        {/* API Key Form */}
        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="gemini-api-key-input" className="block text-xs font-medium text-slate-700">
              مفتاح Gemini API
            </label>
            <div className="relative">
              <input
                id="gemini-api-key-input"
                type={showKey ? 'text' : 'password'}
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                dir="ltr"
                placeholder="AIza... أو AQ...."
                autoComplete="off"
                className="w-full pl-10 pr-3 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F4C81] focus:bg-white"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? 'إخفاء المفتاح' : 'إظهار المفتاح'}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              يُحفظ المفتاح محلياً في متصفحك فقط (<code className="font-mono">localStorage</code>) ولا يُشارك مع أي جهة أخرى.
            </p>
          </div>

          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F4C81] hover:underline"
          >
            احصل على مفتاح مجاني من Google AI Studio
            <ExternalLink className="w-3.5 h-3.5" />
          </a>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
            {getSavedLocalApiKey() ? (
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                مسح المفتاح
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0c3e6b] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {savedNotice ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    تم الحفظ
                  </>
                ) : (
                  'حفظ المفتاح'
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Pre-Bundled Offline Audio Pack (ZIP) Admin Tool */}
        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5 text-[#0F4C81]" />
                حزمة الصوتيات المدمجة (Offline Pack)
              </h3>
              <span className="text-[11px] text-slate-500 tabular-nums">
                {PREBUNDLED_AUDIO_MANIFEST.length} ملف WAV · {voiceLabel}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              توليد جميع الأسئلة (q1–q14)، الإجابات (a1–a14)، وفقرة القراءة (p1) داخل ملف{' '}
              <code className="font-mono text-slate-700">audio.zip</code> لوضعها في{' '}
              <code className="font-mono text-slate-700">public/audio/</code> وتشغيل بنك الأسئلة والامتحان بدون إنترنت أو أخطاء API.
            </p>
          </div>

          {isExporting ? (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 tabular-nums">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F4C81]" />
                  <span>
                    Generating {exportState.completed} / {exportState.total}...
                  </span>
                </span>
                <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                  {exportState.currentFilename}
                </span>
              </div>

              <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#0F4C81] transition-all duration-300 rounded-full"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>{exportState.currentLabel}</span>
                <button
                  type="button"
                  onClick={handleCancelExport}
                  className="inline-flex items-center gap-1 text-rose-700 hover:underline font-medium"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  إيقاف
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleExportPrebundledZip()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0F4C81] bg-[#0F4C81]/10 hover:bg-[#0F4C81]/15 border border-[#0F4C81]/20 rounded-lg transition-colors"
            >
              <Package className="w-4 h-4 shrink-0" />
              <span>توليد وتحميل حزمة الصوتيات للمشروع (ZIP)</span>
            </button>
          )}

          {exportState.status === 'done' && (
            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
              <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                تم توليد وتحميل <code className="font-mono font-semibold">audio.zip</code> ({exportState.total} ملفاً). فك الضغط داخل <code className="font-mono">public/audio/</code> لتفعيل التشغيل الفوري دون API.
              </span>
            </div>
          )}

          {(exportState.status === 'partial' || exportState.status === 'error') && exportState.errorMessage && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{exportState.errorMessage}</span>
              </div>
              {partialZipRef.current && (
                <button
                  type="button"
                  onClick={() => {
                    if (partialZipRef.current) {
                      triggerBlobDownload(partialZipRef.current, 'audio.zip');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200/80 rounded-md transition-colors"
                >
                  <Download className="w-3 h-3" />
                  إعادة تحميل الملفات الجاهزة (audio.zip)
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
