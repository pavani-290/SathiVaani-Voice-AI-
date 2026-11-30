import React from 'react';
import { Pause, Play, RotateCcw, Square, Volume2 } from 'lucide-react';
import { useSathi } from '../context/SathiContext';
import { SpeechSpeed } from '../types/sathivaani';

const SPEED_OPTIONS: Array<{ value: SpeechSpeed; label: string }> = [
  { value: 0.75, label: '0.75× Slow' },
  { value: 0.9, label: '0.9× Calm' },
  { value: 1.0, label: '1.0× Normal' },
  { value: 1.15, label: '1.15× Brisk' },
];

export const SpeechControlsBar: React.FC<{ textToSpeak?: string }> = ({ textToSpeak }) => {
  const {
    prefs,
    updatePrefs,
    ui,
    isSpeaking,
    isSpeechPaused,
    lastSpokenText,
    speakText,
    pauseSpeech,
    resumeSpeech,
    stopSpeech,
    repeatLastSpeech,
  } = useSathi();

  const targetText = textToSpeak || lastSpokenText;

  return (
    <div
      className="flex flex-wrap items-center gap-2.5 p-3 rounded-2xl bg-[var(--sv-surface)] border border-[var(--sv-border)]"
      role="group"
      aria-label="Speech playback controls"
    >
      {targetText && (
        <button
          type="button"
          onClick={() =>
            textToSpeak ? void speakText(textToSpeak, undefined, true) : repeatLastSpeech()
          }
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {textToSpeak ? (
            <>
              <Volume2 className="w-4 h-4" aria-hidden="true" />
              <span>{ui.readAloud}</span>
            </>
          ) : (
            <>
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>{ui.repeatSpeech}</span>
            </>
          )}
        </button>
      )}

      {isSpeaking && (
        <>
          <button
            type="button"
            onClick={isSpeechPaused ? resumeSpeech : pauseSpeech}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] text-[var(--sv-ink)] font-semibold text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isSpeechPaused ? (
              <>
                <Play className="w-4 h-4" aria-hidden="true" />
                <span>{ui.resumeSpeech}</span>
              </>
            ) : (
              <>
                <Pause className="w-4 h-4" aria-hidden="true" />
                <span>{ui.pauseSpeech}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={stopSpeech}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--sv-danger-bg)] border border-[var(--sv-danger)]/30 text-[var(--sv-danger)] font-semibold text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Square className="w-4 h-4" aria-hidden="true" />
            <span>{ui.stopSpeech}</span>
          </button>
        </>
      )}

      <div className="flex items-center gap-1.5 ms-auto flex-wrap">
        <button
          type="button"
          aria-pressed={prefs.echoCancellation}
          onClick={() =>
            updatePrefs({
              echoCancellation: !prefs.echoCancellation,
              noiseSuppression: !prefs.echoCancellation,
            })
          }
          className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            prefs.echoCancellation
              ? 'bg-[var(--sv-sage-soft)] text-[var(--sv-green)] border border-[var(--sv-green)]/40'
              : 'bg-[var(--sv-surface-elevated)] text-[var(--sv-ink-muted)] border border-[var(--sv-border)]'
          }`}
        >
          {prefs.echoCancellation ? 'Echo Control: ON' : 'Echo Control: OFF'}
        </button>

        <span className="text-xs font-medium text-[var(--sv-ink-muted)] ms-2 me-1">Voice Speed:</span>
        {SPEED_OPTIONS.map((opt) => {
          const active = prefs.speechSpeed === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => updatePrefs({ speechSpeed: opt.value })}
              className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                active
                  ? 'bg-[var(--sv-green)] text-white'
                  : 'bg-[var(--sv-surface-elevated)] text-[var(--sv-ink)] border border-[var(--sv-border)] hover:bg-[var(--sv-sage-soft)]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};
