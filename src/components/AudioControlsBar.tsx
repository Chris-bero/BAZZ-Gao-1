import { Square, Volume2, Gauge } from 'lucide-react';
import { PlaybackSpeed, SPEED_OPTIONS, VOICE_OPTIONS, VoiceOption } from '../services/audioEngine';

interface AudioControlsBarProps {
  voice: VoiceOption;
  speed: PlaybackSpeed;
  activeAudioLabel: string | null;
  isLoadingAudio: boolean;
  onVoiceChange: (voice: VoiceOption) => void;
  onSpeedChange: (speed: PlaybackSpeed) => void;
  onStopAudio: () => void;
}

export function AudioControlsBar({
  voice,
  speed,
  activeAudioLabel,
  isLoadingAudio,
  onVoiceChange,
  onSpeedChange,
  onStopAudio,
}: AudioControlsBarProps) {
  return (
    <div className="bg-white border border-slate-200/90 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-4">
      <div className="flex flex-wrap items-center gap-5">
        {/* Voice Selector */}
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
            <Volume2 className="w-3.5 h-3.5 text-slate-400" />
            المتحدث
          </span>
          <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg" role="group" aria-label="اختيار الصوت">
            {VOICE_OPTIONS.map((opt) => {
              const active = voice === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onVoiceChange(opt.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-[#0F4C81] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.labelAr}
                </button>
              );
            })}
          </div>
        </div>

        {/* Divider */}
        <div className="hidden sm:block h-5 w-px bg-slate-200" aria-hidden="true" />

        {/* Playback Speed Selector */}
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
            <Gauge className="w-3.5 h-3.5 text-slate-400" />
            السرعة
          </span>
          <div
            className="inline-flex flex-wrap items-center p-0.5 bg-slate-100 rounded-lg"
            dir="ltr"
            role="group"
            aria-label="سرعة النطق"
          >
            {SPEED_OPTIONS.map((s) => {
              const active = speed === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => onSpeedChange(s)}
                  className={`px-2 py-1.5 text-xs font-medium tabular-nums rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-[#0F4C81] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {s === 1 ? '1.0x' : `${s}x`}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Active playback stop control */}
      {(activeAudioLabel || isLoadingAudio) && (
        <div className="flex items-center gap-3 text-xs">
          <span className="text-slate-600 max-w-[200px] truncate" dir="auto">
            {isLoadingAudio ? 'جاري تجهيز الصوت...' : activeAudioLabel}
          </span>
          <button
            type="button"
            onClick={onStopAudio}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Square className="w-3 h-3 fill-current" />
            إيقاف
          </button>
        </div>
      )}
    </div>
  );
}
