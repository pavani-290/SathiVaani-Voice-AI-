import React from 'react';
import { Check, Loader2, Mic, MicOff, RotateCcw, Volume2 } from 'lucide-react';
import { VoiceState } from '../types/sathivaani';

interface VoiceMedallionProps {
  state: VoiceState;
  size?: 'md' | 'lg';
  onPress: () => void;
  label: string;
}

export const VoiceMedallion: React.FC<VoiceMedallionProps> = ({
  state,
  size = 'lg',
  onPress,
  label,
}) => {
  const isListening = state === 'listening';
  const isProcessing = state === 'processing';
  const isResponding = state === 'responding';
  const isError = state === 'error';
  const isCompleted = state === 'completed';

  const outerSize = size === 'lg' ? 'w-44 h-44 sm:w-52 sm:h-52' : 'w-28 h-28 sm:w-32 sm:h-32';
  const innerSize = size === 'lg' ? 'w-32 h-32 sm:w-36 sm:h-36' : 'w-20 h-20 sm:w-24 sm:h-24';

  return (
    <div className={`relative flex items-center justify-center ${outerSize}`}>
      {/* Outer organic acoustic ring */}
      <span
        aria-hidden="true"
        className={`absolute inset-0 rounded-full transition-transform duration-300 ${
          isListening
            ? 'bg-[var(--sv-peach)]/55 sv-animate-ripple'
            : isResponding
              ? 'bg-[var(--sv-sage)]/75 sv-animate-breathe'
              : 'bg-[var(--sv-sage-soft)]'
        }`}
      />
      <span
        aria-hidden="true"
        className={`absolute inset-3 rounded-full border-2 transition-colors duration-200 ${
          isListening
            ? 'border-[var(--sv-terracotta)]/50 scale-105'
            : isResponding
              ? 'border-[var(--sv-green)]/45'
              : 'border-[var(--sv-border)]'
        }`}
      />

      {/* Primary accessible voice button */}
      <button
        type="button"
        onClick={onPress}
        aria-label={label}
        aria-pressed={isListening}
        className={`relative z-10 ${innerSize} rounded-full flex flex-col items-center justify-center gap-1.5 shadow-md transition-transform duration-200 active:scale-95 cursor-pointer border-2 ${
          isListening
            ? 'bg-[var(--sv-terracotta)] text-white border-[var(--sv-terracotta)]'
            : isError
              ? 'bg-[var(--sv-danger)] text-white border-[var(--sv-danger)]'
              : 'bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white border-[var(--sv-green)]'
        }`}
      >
        {isListening ? (
          <MicOff className={size === 'lg' ? 'w-11 h-11' : 'w-8 h-8'} aria-hidden="true" />
        ) : isProcessing ? (
          <Loader2 className={`${size === 'lg' ? 'w-11 h-11' : 'w-8 h-8'} animate-spin`} aria-hidden="true" />
        ) : isResponding ? (
          <Volume2 className={size === 'lg' ? 'w-11 h-11' : 'w-8 h-8'} aria-hidden="true" />
        ) : isError ? (
          <RotateCcw className={size === 'lg' ? 'w-10 h-10' : 'w-7 h-7'} aria-hidden="true" />
        ) : isCompleted ? (
          <Check className={size === 'lg' ? 'w-10 h-10' : 'w-7 h-7'} aria-hidden="true" />
        ) : (
          <Mic className={size === 'lg' ? 'w-11 h-11' : 'w-8 h-8'} aria-hidden="true" />
        )}
      </button>
    </div>
  );
};
