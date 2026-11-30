import React, { useEffect, useRef, useState } from 'react';
import { Mic, Volume2 } from 'lucide-react';
import { speechService } from '../../services/speechService';

export interface VoiceVisualizerProps {
  /** Whether the microphone is currently active and listening */
  isActive: boolean;
  /** Optional external MediaStream; if omitted, uses active speechService stream or opens a mic stream */
  stream?: MediaStream | null;
  /** Visual mode: 'waveform', 'orb', or 'combined' */
  variant?: 'waveform' | 'orb' | 'combined';
  /** Enable browser acoustic echo cancellation when acquiring mic stream */
  echoCancellation?: boolean;
  /** Enable browser noise suppression when acquiring mic stream */
  noiseSuppression?: boolean;
  /** Respect reduced motion accessibility setting */
  reducedMotion?: boolean;
  /** Optional status caption */
  caption?: string;
}

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}

const BAR_COUNT = 28;

export const VoiceVisualizer: React.FC<VoiceVisualizerProps> = ({
  isActive,
  stream,
  variant = 'combined',
  echoCancellation = true,
  noiseSuppression = true,
  reducedMotion = false,
  caption,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const orbRingRef = useRef<HTMLDivElement | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [micReady, setMicReady] = useState(false);
  const [micUnavailable, setMicUnavailable] = useState(false);

  useEffect(() => {
    if (!isActive) {
      setAudioLevel(0);
      setMicReady(false);
      setMicUnavailable(false);
      if (orbRingRef.current) {
        orbRingRef.current.style.transform = 'scale(1)';
      }
      return;
    }

    let cancelled = false;
    let rafId: number | null = null;
    let startDelayTimer: ReturnType<typeof setTimeout> | null = null;
    let audioCtx: AudioContext | null = null;
    let sourceNode: MediaStreamAudioSourceNode | null = null;
    let analyserNode: AnalyserNode | null = null;
    let ownedStream: MediaStream | null = null;
    let lastUiLevelUpdate = 0;

    const cleanupAudio = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (sourceNode) {
        try {
          sourceNode.disconnect();
        } catch {
          // ignore
        }
        sourceNode = null;
      }
      if (analyserNode) {
        try {
          analyserNode.disconnect();
        } catch {
          // ignore
        }
        analyserNode = null;
      }
      if (audioCtx && audioCtx.state !== 'closed') {
        void audioCtx.close();
        audioCtx = null;
      }
      if (ownedStream) {
        ownedStream.getTracks().forEach((t) => t.stop());
        ownedStream = null;
      }
    };

    const drawIdleBars = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const borderCol =
        getComputedStyle(document.documentElement).getPropertyValue('--sv-border').trim() ||
        '#DFD9C9';
      ctx.fillStyle = borderCol;
      const gap = 4;
      const barWidth = Math.max(3, (width - gap * (BAR_COUNT - 1)) / BAR_COUNT);
      for (let i = 0; i < BAR_COUNT; i++) {
        const x = i * (barWidth + gap);
        const h = 6;
        const y = (height - h) / 2;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, h, barWidth / 2);
        ctx.fill();
      }
    };

    const startAudioAnalysis = async (forcedStream?: MediaStream | null) => {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) {
          setMicUnavailable(true);
          return;
        }

        let targetStream = forcedStream ?? stream ?? speechService.getActiveStream();
        if (!targetStream) {
          if (!navigator.mediaDevices?.getUserMedia) {
            setMicUnavailable(true);
            return;
          }
          targetStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation,
              noiseSuppression,
              autoGainControl: true,
              channelCount: 1,
            },
          });
          ownedStream = targetStream;
        }

        if (cancelled) {
          if (ownedStream) {
            ownedStream.getTracks().forEach((t) => t.stop());
            ownedStream = null;
          }
          return;
        }

        audioCtx = new AudioCtx();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume();
        }

        sourceNode = audioCtx.createMediaStreamSource(targetStream);
        analyserNode = audioCtx.createAnalyser();
        analyserNode.fftSize = 128;
        analyserNode.smoothingTimeConstant = 0.78;
        sourceNode.connect(analyserNode);

        setMicReady(true);
        setMicUnavailable(false);

        const freqData = new Uint8Array(analyserNode.frequencyBinCount);
        const timeData = new Uint8Array(analyserNode.fftSize);

        const renderFrame = (now: number) => {
          if (cancelled || !analyserNode) return;

          analyserNode.getByteFrequencyData(freqData);
          analyserNode.getByteTimeDomainData(timeData);

          // Compute normalized RMS amplitude from time-domain waveform
          let sumSq = 0;
          for (let i = 0; i < timeData.length; i++) {
            const norm = (timeData[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.min(1, Math.sqrt(sumSq / timeData.length) * 3.2);

          // Throttle React state update for accessible level readout (~8 Hz)
          if (now - lastUiLevelUpdate > 120) {
            lastUiLevelUpdate = now;
            setAudioLevel(rms);
          }

          // Update reactive orb ring smoothly via compositor transform
          if (orbRingRef.current && !reducedMotion) {
            const scale = 1 + rms * 0.34;
            orbRingRef.current.style.transform = `scale(${scale.toFixed(3)})`;
          }

          // Render reactive waveform bars on canvas
          const canvas = canvasRef.current;
          if (canvas && !reducedMotion) {
            const ctx = canvas.getContext('2d');
            if (ctx) {
              const dpr = window.devicePixelRatio || 1;
              const width = canvas.clientWidth;
              const height = canvas.clientHeight;
              if (width > 0 && height > 0) {
                if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
                  canvas.width = width * dpr;
                  canvas.height = height * dpr;
                }
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                ctx.clearRect(0, 0, width, height);

                const styles = getComputedStyle(document.documentElement);
                const primaryCol = styles.getPropertyValue('--sv-terracotta').trim() || '#A84E14';
                const secondaryCol = styles.getPropertyValue('--sv-green').trim() || '#246348';

                const gap = 4;
                const barWidth = Math.max(3, (width - gap * (BAR_COUNT - 1)) / BAR_COUNT);
                const half = Math.floor(BAR_COUNT / 2);

                for (let i = 0; i < BAR_COUNT; i++) {
                  // Mirror frequency bins symmetrically from center outward
                  const distFromCenter = Math.abs(i - (half - 0.5));
                  const binIdx = Math.min(
                    freqData.length - 1,
                    Math.floor((distFromCenter / half) * (freqData.length * 0.65))
                  );
                  const energy = freqData[binIdx] / 255;
                  const combined = Math.max(0.08, Math.min(1, energy * 0.78 + rms * 0.45));
                  const barHeight = Math.max(6, combined * (height - 8));
                  const x = i * (barWidth + gap);
                  const y = (height - barHeight) / 2;

                  ctx.fillStyle = distFromCenter < half * 0.45 ? primaryCol : secondaryCol;
                  ctx.beginPath();
                  ctx.roundRect(x, y, barWidth, barHeight, barWidth / 2);
                  ctx.fill();
                }
              }
            }
          }

          rafId = requestAnimationFrame(renderFrame);
        };

        drawIdleBars();
        rafId = requestAnimationFrame(renderFrame);
      } catch {
        if (!cancelled) {
          setMicUnavailable(true);
          drawIdleBars();
        }
      }
    };

    const unsubscribeStream = speechService.onStreamChange((nextStream) => {
      if (cancelled || stream) return;
      if (nextStream) {
        if (startDelayTimer) {
          clearTimeout(startDelayTimer);
          startDelayTimer = null;
        }
        cleanupAudio();
        void startAudioAnalysis(nextStream);
      }
    });

    const immediateStream = stream || speechService.getActiveStream();
    if (immediateStream) {
      void startAudioAnalysis(immediateStream);
    } else {
      // Allow SpeechRecognition to initialize first before opening auxiliary visualizer stream
      drawIdleBars();
      startDelayTimer = setTimeout(() => {
        startDelayTimer = null;
        if (!cancelled) {
          void startAudioAnalysis(speechService.getActiveStream());
        }
      }, 280);
    }

    return () => {
      cancelled = true;
      unsubscribeStream();
      if (startDelayTimer) {
        clearTimeout(startDelayTimer);
        startDelayTimer = null;
      }
      cleanupAudio();
    };
  }, [isActive, stream, echoCancellation, noiseSuppression, reducedMotion]);

  if (!isActive) {
    return null;
  }

  const levelPct = Math.round(audioLevel * 100);
  const hearingSpeech = audioLevel > 0.08;

  return (
    <div
      className="w-full max-w-md mx-auto rounded-2xl bg-[var(--sv-surface)] border border-[var(--sv-border)] p-4 space-y-3"
      role="status"
      aria-live="polite"
      aria-label="Live microphone voice visualizer"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {(variant === 'orb' || variant === 'combined') && (
            <div className="relative w-10 h-10 flex items-center justify-center shrink-0">
              <div
                ref={orbRingRef}
                aria-hidden="true"
                className="absolute inset-0 rounded-full bg-[var(--sv-peach)] border border-[var(--sv-terracotta)]/45 transition-transform duration-75 will-change-transform"
              />
              <span className="relative z-10 w-6 h-6 rounded-full bg-[var(--sv-terracotta)] text-white flex items-center justify-center">
                <Mic className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </div>
          )}
          <div className="text-start min-w-0">
            <p className="text-sm font-bold text-[var(--sv-ink)] truncate">
              {caption || (micUnavailable ? 'Microphone listening (visual meter unavailable)' : 'Live Voice Input')}
            </p>
            <p className="text-xs text-[var(--sv-ink-muted)]">
              {micUnavailable
                ? 'Speak normally — SathiVaani is listening'
                : micReady
                  ? hearingSpeech
                    ? 'Hearing your voice clearly'
                    : 'Waiting for you to speak...'
                  : 'Preparing microphone...'}
            </p>
          </div>
        </div>

        <span className="text-xs font-bold tabular-nums text-[var(--sv-terracotta)] inline-flex items-center gap-1 shrink-0">
          <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{levelPct}%</span>
        </span>
      </div>

      {(variant === 'waveform' || variant === 'combined') && (
        <>
          {reducedMotion ? (
            <div className="h-4 w-full rounded-full bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] overflow-hidden p-0.5">
              <div
                className="h-full rounded-full bg-[var(--sv-terracotta)] transition-transform duration-100 origin-left"
                style={{ transform: `scaleX(${Math.max(0.06, audioLevel)})` }}
              />
            </div>
          ) : (
            <canvas
              ref={canvasRef}
              className="w-full h-12 block"
              aria-hidden="true"
            />
          )}
        </>
      )}
    </div>
  );
};
