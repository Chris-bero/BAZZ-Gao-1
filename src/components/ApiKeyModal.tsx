import { useEffect, useState } from 'react';
import { Check, ExternalLink, Eye, EyeOff, KeyRound, Trash2, X } from 'lucide-react';
import { getSavedLocalApiKey, saveLocalApiKey } from '../services/audioEngine';

interface ApiKeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (hasKey: boolean) => void;
}

export function ApiKeyModal({ isOpen, onClose, onSaved }: ApiKeyModalProps) {
  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [serverHasKey, setServerHasKey] = useState<boolean | null>(null);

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-key-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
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
            onClick={onClose}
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
                onClick={onClose}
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
      </div>
    </div>
  );
}
