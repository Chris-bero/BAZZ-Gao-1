import { useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Package,
  RefreshCw,
  Sparkles,
  Square,
  XCircle,
} from 'lucide-react';
import { PREBUNDLED_AUDIO_MANIFEST, PrebundledAudioEntry } from '../data';
import {
  getMandarinAudioBlob,
  triggerBlobDownload,
  VOICE_OPTIONS,
  VoiceOption,
} from '../services/audioEngine';

interface MissingAudioPackCardProps {
  voice: VoiceOption;
}

interface RemainingTargetItem {
  filename: string;
  text: string;
  label: string;
}

const BAZZ2_REMAINING_10_ENTRIES: RemainingTargetItem[] = [
  { filename: 'bazz2_q3.wav', text: '你穿的衣服是什么颜色？', label: 'BAZZ 2 — سؤال 3' },
  { filename: 'bazz2_q4.wav', text: '你会骑自行车？', label: 'BAZZ 2 — سؤال 4' },
  { filename: 'bazz2_q5.wav', text: '你会开车吗？', label: 'BAZZ 2 — سؤال 5' },
  { filename: 'bazz2_q6.wav', text: '中国人吃完饭后，喜欢喝什么？', label: 'BAZZ 2 — سؤال 6' },
  { filename: 'bazz2_q7.wav', text: '中国最有名的菜是什么？', label: 'BAZZ 2 — سؤال 7' },
  { filename: 'bazz2_q8.wav', text: '中国最重要的节日是什么？', label: 'BAZZ 2 — سؤال 8' },
  { filename: 'bazz2_q9.wav', text: '埃及最重要的节日是什么？', label: 'BAZZ 2 — سؤال 9' },
  { filename: 'bazz2_q10.wav', text: '你买什么蔬菜？', label: 'BAZZ 2 — سؤال 10' },
  { filename: 'bazz2_a7.wav', text: '饺子。', label: 'BAZZ 2 — إجابة 7' },
  { filename: 'bazz2_a13.wav', text: '长城。', label: 'BAZZ 2 — إجابة 13' },
];

const INTER_REQUEST_DELAY_MS = 4000;
const RETRY_BACKOFF_MS = [3000, 6000, 10000, 12000, 15000] as const; // Up to 5 retries with exponential backoff (3s, 6s, 10s...)
const REMAINING_ZIP_FILENAME = 'bazz2_remaining_10.zip';

type ItemRunStatus = 'idle' | 'generating' | 'waiting-retry' | 'success' | 'failed';

interface ChecklistItemState {
  status: ItemRunStatus;
  retryCount: number;
  waitSeconds: number;
  error: string | null;
}

interface FullScanState {
  status: 'idle' | 'scanning' | 'generating' | 'all-present' | 'done' | 'partial' | 'error';
  scannedCount: number;
  skippedCount: number;
  missingTotal: number;
  currentIndex: number;
  currentFilename: string;
  generatedFiles: string[];
  failedFiles: string[];
  message: string | null;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function interruptibleDelay(ms: number, abortRef: { current: boolean }): Promise<boolean> {
  const step = 250;
  let elapsed = 0;
  while (elapsed < ms) {
    if (abortRef.current) return false;
    const chunk = Math.min(step, ms - elapsed);
    await delay(chunk);
    elapsed += chunk;
  }
  return !abortRef.current;
}

function isFatalAuthError(err: unknown): boolean {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = String((err as { code?: string }).code);
    if (code === 'INVALID_API_KEY' || code === 'MISSING_API_KEY') return true;
  }
  return false;
}

function isRetryableRateOrServerError(err: unknown): boolean {
  if (typeof err === 'object' && err !== null && 'status' in err) {
    const status = Number((err as { status?: number }).status);
    if (status === 429 || status === 503 || status === 502 || status === 504 || status === 500) {
      return true;
    }
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('rate') ||
    msg.includes('quota') ||
    msg.includes('unavailable') ||
    msg.includes('overloaded') ||
    msg.includes('empty_audio') ||
    msg.includes('network')
  );
}

async function checkStaticWavExists(filename: string): Promise<boolean> {
  try {
    const res = await fetch(`/audio/${filename}`, { cache: 'no-store' });
    if (res.status !== 200) return false;
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    return (
      contentType.includes('audio/wav') ||
      contentType.includes('audio/wave') ||
      contentType.includes('audio/x-wav')
    );
  } catch {
    return false;
  }
}

function createInitialChecklist(): Record<string, ChecklistItemState> {
  const map: Record<string, ChecklistItemState> = {};
  for (const item of BAZZ2_REMAINING_10_ENTRIES) {
    map[item.filename] = { status: 'idle', retryCount: 0, waitSeconds: 0, error: null };
  }
  return map;
}

export function MissingAudioPackCard({ voice }: MissingAudioPackCardProps) {
  const totalManifest = PREBUNDLED_AUDIO_MANIFEST.length;
  const voiceLabel = VOICE_OPTIONS.find((v) => v.id === voice)?.labelAr ?? voice;

  // Per-file state + in-memory blobs for the 10 remaining BAZZ 2 files
  const [checklist, setChecklist] = useState<Record<string, ChecklistItemState>>(createInitialChecklist);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchStatusText, setBatchStatusText] = useState<string | null>(null);
  const [batchBanner, setBatchBanner] = useState<{
    tone: 'success' | 'warning' | 'info';
    text: string;
  } | null>(null);
  const [zipReady, setZipReady] = useState(false);
  const [singleBusyFile, setSingleBusyFile] = useState<string | null>(null);

  const generatedBlobsRef = useRef<Map<string, Blob>>(new Map());
  const remainingZipBlobRef = useRef<Blob | null>(null);
  const abortRef = useRef(false);

  // Full project missing-files scan state
  const [fullScan, setFullScan] = useState<FullScanState>({
    status: 'idle',
    scannedCount: 0,
    skippedCount: 0,
    missingTotal: 0,
    currentIndex: 0,
    currentFilename: '',
    generatedFiles: [],
    failedFiles: [],
    message: null,
  });
  const fullZipBlobRef = useRef<Blob | null>(null);

  const succeededCount = BAZZ2_REMAINING_10_ENTRIES.filter(
    (item) => checklist[item.filename]?.status === 'success'
  ).length;
  const failedItems = BAZZ2_REMAINING_10_ENTRIES.filter(
    (item) => checklist[item.filename]?.status === 'failed'
  );
  const all10Succeeded = succeededCount === BAZZ2_REMAINING_10_ENTRIES.length;
  const isFullScanBusy = fullScan.status === 'scanning' || fullScan.status === 'generating';
  const anyBusy = batchRunning || isFullScanBusy || singleBusyFile !== null;

  const updateItemState = (filename: string, patch: Partial<ChecklistItemState>) => {
    setChecklist((prev) => ({
      ...prev,
      [filename]: {
        ...(prev[filename] ?? { status: 'idle', retryCount: 0, waitSeconds: 0, error: null }),
        ...patch,
      },
    }));
  };

  /**
   * Generates a single file with up to 5 retries and exponential backoff (3s, 6s, 10s, 12s, 15s)
   * on any 429 / 503 / transient error.
   */
  const generateSingleWithBackoff = async (
    item: RemainingTargetItem,
    checkAbort: boolean
  ): Promise<{ blob: Blob | null; error: string | null; fatalAuth: boolean }> => {
    let lastErrorMsg: string | null = null;
    const totalAttempts = 1 + RETRY_BACKOFF_MS.length; // 1 initial + 5 retries

    for (let attempt = 0; attempt < totalAttempts; attempt++) {
      if (checkAbort && abortRef.current) {
        return { blob: null, error: 'تم إيقاف العملية.', fatalAuth: false };
      }

      updateItemState(item.filename, {
        status: 'generating',
        retryCount: attempt,
        waitSeconds: 0,
        error: null,
      });

      try {
        const blob = await getMandarinAudioBlob(item.text, voice, { maxRetries: 1 });
        generatedBlobsRef.current.set(item.filename, blob);
        updateItemState(item.filename, {
          status: 'success',
          retryCount: attempt,
          waitSeconds: 0,
          error: null,
        });
        return { blob, error: null, fatalAuth: false };
      } catch (err: unknown) {
        lastErrorMsg = err instanceof Error ? err.message : 'تعذر توليد الملف الصوتي.';

        if (isFatalAuthError(err)) {
          updateItemState(item.filename, {
            status: 'failed',
            retryCount: attempt,
            waitSeconds: 0,
            error: lastErrorMsg,
          });
          return { blob: null, error: lastErrorMsg, fatalAuth: true };
        }

        const retryIndex = attempt;
        const canRetry = retryIndex < RETRY_BACKOFF_MS.length && isRetryableRateOrServerError(err);
        if (canRetry) {
          const backoffMs = RETRY_BACKOFF_MS[retryIndex];
          const backoffSec = Math.round(backoffMs / 1000);
          updateItemState(item.filename, {
            status: 'waiting-retry',
            retryCount: retryIndex + 1,
            waitSeconds: backoffSec,
            error: null,
          });
          const continued = checkAbort
            ? await interruptibleDelay(backoffMs, abortRef)
            : (await delay(backoffMs), true);
          if (!continued) {
            updateItemState(item.filename, {
              status: 'failed',
              retryCount: retryIndex + 1,
              waitSeconds: 0,
              error: 'تم إيقاف العملية.',
            });
            return { blob: null, error: 'تم إيقاف العملية.', fatalAuth: false };
          }
          continue;
        }

        break;
      }
    }

    updateItemState(item.filename, {
      status: 'failed',
      waitSeconds: 0,
      error: lastErrorMsg ?? 'تعذر توليد الملف الصوتي.',
    });
    return { blob: null, error: lastErrorMsg ?? 'تعذر توليد الملف الصوتي.', fatalAuth: false };
  };

  /** Packs and downloads bazz2_remaining_10.zip ONLY when all 10 blobs exist. */
  const packAndDownloadRemaining10Zip = async (): Promise<boolean> => {
    const allPresent = BAZZ2_REMAINING_10_ENTRIES.every((entry) =>
      generatedBlobsRef.current.has(entry.filename)
    );
    if (!allPresent) {
      setZipReady(false);
      return false;
    }

    const zip = new JSZip();
    for (const entry of BAZZ2_REMAINING_10_ENTRIES) {
      const blob = generatedBlobsRef.current.get(entry.filename);
      if (blob) {
        zip.file(entry.filename, blob);
      }
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    remainingZipBlobRef.current = zipBlob;
    setZipReady(true);
    triggerBlobDownload(zipBlob, REMAINING_ZIP_FILENAME);
    return true;
  };

  /**
   * Runs sequential paced generation (4000ms delay between requests) for either
   * all pending/failed items or only failed items, and packs the ZIP ONLY if all 10 succeed.
   */
  const runPacedRemaining10 = async (onlyFailed: boolean) => {
    if (anyBusy) return;

    const targets = BAZZ2_REMAINING_10_ENTRIES.filter((item) => {
      const hasBlob = generatedBlobsRef.current.has(item.filename);
      if (onlyFailed) {
        return !hasBlob && checklist[item.filename]?.status === 'failed';
      }
      return !hasBlob;
    });

    if (targets.length === 0) {
      const downloaded = await packAndDownloadRemaining10Zip();
      if (downloaded) {
        setBatchBanner({
          tone: 'success',
          text: `تم تجهيز وتحميل ${REMAINING_ZIP_FILENAME} بجميع الملفات الـ 10 بنجاح!`,
        });
      }
      return;
    }

    abortRef.current = false;
    setBatchRunning(true);
    setBatchBanner(null);

    let failedCount = 0;

    for (let i = 0; i < targets.length; i++) {
      if (abortRef.current) break;

      const item = targets[i];
      setBatchStatusText(`Generating ${i + 1}/${targets.length}: ${item.filename}`);

      const result = await generateSingleWithBackoff(item, true);
      if (!result.blob) {
        failedCount += 1;
        if (result.fatalAuth) {
          break;
        }
      }

      // Mandatory 4-second pacing delay between requests to respect rate limits
      if (i < targets.length - 1 && !abortRef.current) {
        setBatchStatusText(
          `انتظار 4 ثوانٍ لتجنّب حدود السرعة قبل الملف التالي (${i + 2}/${targets.length})...`
        );
        const continued = await interruptibleDelay(INTER_REQUEST_DELAY_MS, abortRef);
        if (!continued) break;
      }
    }

    setBatchRunning(false);
    setBatchStatusText(null);

    const readyNow = BAZZ2_REMAINING_10_ENTRIES.filter((entry) =>
      generatedBlobsRef.current.has(entry.filename)
    ).length;

    if (readyNow === BAZZ2_REMAINING_10_ENTRIES.length) {
      await packAndDownloadRemaining10Zip();
      setBatchBanner({
        tone: 'success',
        text: `اكتمل توليد جميع الملفات الـ 10 بنجاح (10/10) وتم تحميل ${REMAINING_ZIP_FILENAME} تلقائياً! فك الضغط وانقلها إلى public/audio/.`,
      });
    } else if (abortRef.current) {
      setBatchBanner({
        tone: 'info',
        text: `تم إيقاف الدفعة. الجاهز حالياً: ${readyNow}/10. لن يتم ضغط ZIP حتى تكتمل كل الملفات الـ 10 — يمكنك الاستكمال أو تحميل أي ملف منفرداً.`,
      });
    } else {
      const missingCount = BAZZ2_REMAINING_10_ENTRIES.length - readyNow;
      setBatchBanner({
        tone: 'warning',
        text: `اكتمل ${readyNow}/10 ملفاً وتبقّى ${missingCount} (${failedCount} فشل بسبب حد الطلبات). لم يتم إنشاء ZIP بعد — اضغط "إعادة محاولة الفاشلة فقط" أو استخدم زر التحميل المنفرد بجانب كل ملف.`,
      });
    }
  };

  /** Individual one-click Generate & Download .wav button for any single checklist row */
  const handleSingleDownload = async (item: RemainingTargetItem) => {
    if (anyBusy) return;

    const existingBlob = generatedBlobsRef.current.get(item.filename);
    if (existingBlob) {
      triggerBlobDownload(existingBlob, item.filename);
      return;
    }

    setSingleBusyFile(item.filename);
    setBatchBanner(null);

    try {
      const result = await generateSingleWithBackoff(item, false);
      if (result.blob) {
        triggerBlobDownload(result.blob, item.filename);

        const allReady = BAZZ2_REMAINING_10_ENTRIES.every((entry) =>
          generatedBlobsRef.current.has(entry.filename)
        );
        if (allReady) {
          setZipReady(true);
          setBatchBanner({
            tone: 'success',
            text: `تم تحميل ${item.filename} واكتملت جميع الملفات الـ 10! يمكنك الآن تحميل ${REMAINING_ZIP_FILENAME} بالكامل بضغطة واحدة.`,
          });
        }
      }
    } finally {
      setSingleBusyFile(null);
    }
  };

  const handleStopBatch = () => {
    abortRef.current = true;
  };

  /** Secondary tool: scans all 57 manifest items and generates only missing ones with 4s pacing */
  const handleGenerateFullMissingPack = async () => {
    if (anyBusy) return;
    abortRef.current = false;
    fullZipBlobRef.current = null;

    setFullScan({
      status: 'scanning',
      scannedCount: 0,
      skippedCount: 0,
      missingTotal: 0,
      currentIndex: 0,
      currentFilename: '',
      generatedFiles: [],
      failedFiles: [],
      message: null,
    });

    const missingEntries: PrebundledAudioEntry[] = [];
    let skippedCount = 0;

    for (let i = 0; i < totalManifest; i++) {
      if (abortRef.current) break;
      const entry = PREBUNDLED_AUDIO_MANIFEST[i];
      const exists = await checkStaticWavExists(entry.filename);
      if (exists) {
        skippedCount += 1;
      } else {
        missingEntries.push(entry);
      }
      setFullScan((prev) => ({
        ...prev,
        scannedCount: i + 1,
        skippedCount,
        missingTotal: missingEntries.length,
        currentFilename: entry.filename,
      }));
    }

    if (abortRef.current) {
      setFullScan((prev) => ({ ...prev, status: 'error', message: 'تم إيقاف فحص الملفات.' }));
      return;
    }

    if (missingEntries.length === 0) {
      setFullScan((prev) => ({ ...prev, status: 'all-present', skippedCount, missingTotal: 0 }));
      return;
    }

    const zip = new JSZip();
    const generatedFiles: string[] = [];
    const failedFiles: string[] = [];

    for (let i = 0; i < missingEntries.length; i++) {
      if (abortRef.current) break;
      const entry = missingEntries[i];
      setFullScan((prev) => ({
        ...prev,
        status: 'generating',
        currentIndex: i + 1,
        currentFilename: entry.filename,
        generatedFiles: [...generatedFiles],
        failedFiles: [...failedFiles],
      }));

      let blob: Blob | null = null;
      for (let attempt = 0; attempt <= RETRY_BACKOFF_MS.length; attempt++) {
        if (abortRef.current) break;
        try {
          blob = await getMandarinAudioBlob(entry.text, voice, { maxRetries: 1 });
          break;
        } catch (err: unknown) {
          if (isFatalAuthError(err)) break;
          if (attempt < RETRY_BACKOFF_MS.length && isRetryableRateOrServerError(err)) {
            const ok = await interruptibleDelay(RETRY_BACKOFF_MS[attempt], abortRef);
            if (!ok) break;
            continue;
          }
          break;
        }
      }

      if (blob) {
        zip.file(entry.filename, blob);
        generatedFiles.push(entry.filename);
      } else {
        failedFiles.push(entry.filename);
      }

      if (i < missingEntries.length - 1 && !abortRef.current) {
        const ok = await interruptibleDelay(INTER_REQUEST_DELAY_MS, abortRef);
        if (!ok) break;
      }
    }

    if (generatedFiles.length > 0 && failedFiles.length === 0 && !abortRef.current) {
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      fullZipBlobRef.current = zipBlob;
      triggerBlobDownload(zipBlob, 'missing_audio.zip');
      setFullScan((prev) => ({
        ...prev,
        status: 'done',
        generatedFiles,
        failedFiles: [],
        message: `تم توليد ${generatedFiles.length} ملفاً ناقصاً (وتخطي ${skippedCount} موجوداً) وتحميل missing_audio.zip.`,
      }));
    } else if (generatedFiles.length > 0) {
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      fullZipBlobRef.current = zipBlob;
      setFullScan((prev) => ({
        ...prev,
        status: 'partial',
        generatedFiles,
        failedFiles,
        message: `تم توليد ${generatedFiles.length} ملفاً وتبقّى ${failedFiles.length} ملفاً لم يكتمل.`,
      }));
    } else {
      setFullScan((prev) => ({
        ...prev,
        status: 'error',
        generatedFiles: [],
        failedFiles,
        message: 'تعذر توليد الملفات الناقصة حالياً بسبب حدود سرعة أو حصة Gemini API.',
      }));
    }
  };

  const progressPct = Math.round((succeededCount / BAZZ2_REMAINING_10_ENTRIES.length) * 100);

  return (
    <section className="bg-white border border-slate-200/90 rounded-xl p-5 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
            <Package className="w-4 h-4 text-[#0F4C81]" />
            توليد الـ 10 ملفات المتبقية من BAZZ 2 (مع فاصل 4 ثوانٍ وتحميل منفرد)
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
            يولّد فقط الملفات الـ 10 الناقصة (<code className="font-mono text-slate-800">bazz2_q3–q10</code>،{' '}
            <code className="font-mono text-slate-800">bazz2_a7</code>،{' '}
            <code className="font-mono text-slate-800">bazz2_a13</code>) بالتتابع بفاصل{' '}
            <strong>4 ثوانٍ</strong> بين كل طلب و 5 محاولات تلقائية (3s، 6s، 10s...). لا يتم ضغط{' '}
            <code className="font-mono text-slate-800">{REMAINING_ZIP_FILENAME}</code> إلا عند اكتمال الـ 10 ملفات، مع زر تحميل منفرد لكل ملف.
          </p>
        </div>

        <div className="text-xs text-slate-600 tabular-nums whitespace-nowrap shrink-0 flex items-center gap-2 bg-slate-50 border border-slate-200/80 px-3 py-1.5 rounded-lg">
          <span className="font-bold text-[#0F4C81]">{succeededCount} / 10</span>
          <span className="text-slate-400">·</span>
          <span>{voiceLabel}</span>
        </div>
      </div>

      {/* Top Controls */}
      <div className="flex flex-wrap items-center gap-2.5">
        {batchRunning ? (
          <button
            type="button"
            onClick={handleStopBatch}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-colors"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            <span>إيقاف التوليد</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={anyBusy}
              onClick={() => void runPacedRemaining10(false)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0c3e6b] disabled:opacity-50 rounded-xl transition-colors"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>
                {all10Succeeded
                  ? `تحميل ${REMAINING_ZIP_FILENAME} (10/10)`
                  : succeededCount > 0
                    ? `استكمال المتبقي وتوليد ${REMAINING_ZIP_FILENAME}`
                    : `توليد الـ 10 ملفات المتبقية (${REMAINING_ZIP_FILENAME})`}
              </span>
            </button>

            {failedItems.length > 0 && (
              <button
                type="button"
                disabled={anyBusy}
                onClick={() => void runPacedRemaining10(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200/80 border border-amber-300 disabled:opacity-50 rounded-xl transition-colors"
              >
                <RefreshCw className="w-4 h-4 shrink-0" />
                <span>إعادة محاولة الفاشلة فقط ({failedItems.length})</span>
              </button>
            )}

            {zipReady && remainingZipBlobRef.current && (
              <button
                type="button"
                onClick={() => {
                  if (remainingZipBlobRef.current) {
                    triggerBlobDownload(remainingZipBlobRef.current, REMAINING_ZIP_FILENAME);
                  } else {
                    void packAndDownloadRemaining10Zip();
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تنزيل {REMAINING_ZIP_FILENAME}</span>
              </button>
            )}

            <button
              type="button"
              disabled={anyBusy}
              onClick={() => void handleGenerateFullMissingPack()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200/80 disabled:opacity-50 rounded-xl transition-colors mr-auto"
            >
              <Package className="w-3.5 h-3.5 shrink-0" />
              <span>فحص كل المشروع ({totalManifest} ملف)</span>
            </button>
          </>
        )}
      </div>

      {/* Live Progress Bar during batch */}
      {(batchRunning || succeededCount > 0) && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
            <span className="inline-flex items-center gap-2 font-medium">
              {batchRunning && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F4C81]" />}
              {batchStatusText ?? `مكتمل ${succeededCount} من 10 ملفات`}
            </span>
            <span className="font-semibold text-slate-800">{progressPct}%</span>
          </div>
          <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 rounded-full ${
                all10Succeeded ? 'bg-emerald-600' : 'bg-[#0F4C81]'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Batch Result Banner */}
      {batchBanner && (
        <div
          className={`p-3.5 rounded-xl border text-xs leading-relaxed flex items-start gap-2.5 ${
            batchBanner.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : batchBanner.tone === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-slate-50 border-slate-200 text-slate-800'
          }`}
        >
          {batchBanner.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          )}
          <span>{batchBanner.text}</span>
        </div>
      )}

      {/* Live Per-File Checklist with ✅/❌ and Individual One-Click "Generate & Download .wav" */}
      <div className="border border-slate-200/90 rounded-xl divide-y divide-slate-100 overflow-hidden">
        {BAZZ2_REMAINING_10_ENTRIES.map((item, idx) => {
          const itemState = checklist[item.filename] ?? {
            status: 'idle',
            retryCount: 0,
            waitSeconds: 0,
            error: null,
          };
          const isRowGenerating =
            itemState.status === 'generating' || itemState.status === 'waiting-retry';
          const isRowSuccess = itemState.status === 'success';
          const isRowFailed = itemState.status === 'failed';

          return (
            <div
              key={item.filename}
              className={`px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                isRowGenerating
                  ? 'bg-blue-50/50'
                  : isRowSuccess
                    ? 'bg-emerald-50/30'
                    : isRowFailed
                      ? 'bg-rose-50/40'
                      : 'bg-white hover:bg-slate-50/60'
              }`}
            >
              {/* Status Icon + Filename + Hanzi */}
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="shrink-0 w-6 h-6 flex items-center justify-center">
                  {isRowSuccess ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" aria-label="نجح" />
                  ) : isRowFailed ? (
                    <XCircle className="w-5 h-5 text-rose-600" aria-label="فشل" />
                  ) : isRowGenerating ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#0F4C81]" aria-label="جاري التوليد" />
                  ) : (
                    <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                      {idx + 1}
                    </span>
                  )}
                </div>

                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <code
                      dir="ltr"
                      className="font-mono text-xs font-semibold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded"
                    >
                      {item.filename}
                    </code>
                    <span className="text-sm font-medium text-slate-900 font-hanzi" lang="zh-Hans">
                      {item.text}
                    </span>
                    <span className="text-[11px] text-slate-400">{item.label}</span>
                  </div>

                  {itemState.status === 'waiting-retry' && (
                    <p className="text-[11px] text-amber-700 font-medium">
                      انتظار {itemState.waitSeconds} ثوانٍ قبل إعادة المحاولة ({itemState.retryCount}/5)...
                    </p>
                  )}

                  {itemState.status === 'generating' && itemState.retryCount > 0 && (
                    <p className="text-[11px] text-[#0F4C81] font-medium">
                      إعادة محاولة {itemState.retryCount}/5...
                    </p>
                  )}

                  {isRowFailed && itemState.error && (
                    <p className="text-[11px] text-rose-700 leading-snug line-clamp-2">
                      {itemState.error}
                    </p>
                  )}
                </div>
              </div>

              {/* Direct Individual Generate & Download .wav Button */}
              <button
                type="button"
                disabled={anyBusy && singleBusyFile !== item.filename}
                onClick={() => void handleSingleDownload(item)}
                className={`shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  isRowSuccess
                    ? 'text-emerald-800 bg-emerald-100/80 hover:bg-emerald-200/70'
                    : isRowFailed
                      ? 'text-rose-800 bg-rose-100 hover:bg-rose-200/80'
                      : 'text-[#0F4C81] bg-[#0F4C81]/10 hover:bg-[#0F4C81]/15'
                } disabled:opacity-50`}
              >
                {singleBusyFile === item.filename || isRowGenerating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{isRowSuccess ? 'تحميل .wav' : 'Generate & Download .wav'}</span>
              </button>
            </div>
          );
        })}
      </div>

      {/* Secondary Full-Project Scan Feedback */}
      {fullScan.status !== 'idle' && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-2">
          {isFullScanBusy ? (
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-medium">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F4C81]" />
                {fullScan.status === 'scanning'
                  ? `فحص المشروع (${fullScan.scannedCount}/${totalManifest})...`
                  : `توليد الناقص (${fullScan.currentIndex}/${fullScan.missingTotal}): ${fullScan.currentFilename}`}
              </span>
              <button
                type="button"
                onClick={handleStopBatch}
                className="text-rose-700 font-semibold hover:underline"
              >
                إيقاف
              </button>
            </div>
          ) : fullScan.status === 'all-present' ? (
            <div className="flex items-center gap-2 text-emerald-800 font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>جميع ملفات المشروع ({totalManifest}) موجودة بالفعل في public/audio/.</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{fullScan.message}</span>
              {fullZipBlobRef.current && (
                <button
                  type="button"
                  onClick={() => {
                    if (fullZipBlobRef.current) {
                      triggerBlobDownload(fullZipBlobRef.current, 'missing_audio.zip');
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-semibold text-slate-800 hover:bg-slate-100"
                >
                  <Download className="w-3 h-3" />
                  تحميل missing_audio.zip
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
