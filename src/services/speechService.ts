import { SpeechSpeed } from '../types/sathivaani';

export interface SpeechSupportInfo {
  hasBrowserRecognition: boolean;
  hasMediaRecorder: boolean;
  hasBrowserSynthesis: boolean;
  hasNativeVoiceForLanguage: boolean;
  activeSpeechSummary: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitAudioContext?: typeof AudioContext;
  }
}

export function getSpeechSupportInfo(bcp47: string): SpeechSupportInfo {
  const hasBrowserRecognition =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  const hasMediaRecorder =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';
  const hasBrowserSynthesis =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  let hasNativeVoiceForLanguage = false;
  if (hasBrowserSynthesis) {
    const voices = window.speechSynthesis.getVoices();
    const base = bcp47.split('-')[0].toLowerCase();
    hasNativeVoiceForLanguage = voices.some(
      (v) => v.lang.toLowerCase() === bcp47.toLowerCase() || v.lang.toLowerCase().startsWith(base)
    );
  }

  let activeSpeechSummary = 'Text and Natural AI audio assistance available.';
  if (hasBrowserRecognition && hasNativeVoiceForLanguage) {
    activeSpeechSummary = 'Voice recognition and Natural AI spoken output are ready for this language.';
  } else if (hasBrowserRecognition && !hasNativeVoiceForLanguage) {
    activeSpeechSummary =
      'Voice input is available; SathiVaani uses Natural AI Voice to speak clearly in this language.';
  } else if (hasMediaRecorder) {
    activeSpeechSummary =
      'Microphone recording with AI transcription and Natural AI Voice are ready for this language.';
  }

  return {
    hasBrowserRecognition,
    hasMediaRecorder,
    hasBrowserSynthesis,
    hasNativeVoiceForLanguage,
    activeSpeechSummary,
  };
}

function pickSupportedRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  return candidates.find((c) => MediaRecorder.isTypeSupported(c));
}

class ModularSpeechService {
  private activeRecognition: SpeechRecognitionInstance | null = null;
  private activeRecorder: MediaRecorder | null = null;
  private activeStream: MediaStream | null = null;
  private activeAudio: HTMLAudioElement | null = null;
  private activeBufferSource: AudioBufferSourceNode | null = null;
  private activeStreamSources = new Set<AudioBufferSourceNode>();
  private streamNextStartTime = 0;
  private playbackCtx: AudioContext | null = null;
  private vadCtx: AudioContext | null = null;
  private vadRafId: number | null = null;
  private vadMaxTimer: ReturnType<typeof setTimeout> | null = null;
  private ttsAbortController: AbortController | null = null;
  private browserWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private listenDelayTimer: ReturnType<typeof setTimeout> | null = null;
  private speakRequestId = 0;
  private listenSessionId = 0;
  private isPaused = false;
  private currentMode: 'browser' | 'ai-audio' | 'ai-buffer' | 'ai-stream' | null = null;
  private streamListeners = new Set<(stream: MediaStream | null) => void>();
  private speakDoneResolvers = new Set<() => void>();
  private aiTtsCooldownUntil = 0;
  private clientTtsCache = new Map<string, { audioBase64: string; mimeType: string }>();

  onStreamChange(listener: (stream: MediaStream | null) => void): () => void {
    this.streamListeners.add(listener);
    return () => {
      this.streamListeners.delete(listener);
    };
  }

  private setActiveStream(stream: MediaStream | null) {
    this.activeStream = stream;
    for (const listener of this.streamListeners) {
      try {
        listener(stream);
      } catch {
        // ignore listener errors
      }
    }
  }

  getActiveStream(): MediaStream | null {
    return this.activeStream;
  }

  isRecognitionActive(): boolean {
    return Boolean(this.activeRecognition);
  }

  /**
   * Call synchronously inside user tap/click handlers so audio output stays unlocked
   * across async API round-trips in Safari/Chrome/iOS WebViews.
   */
  unlockAudio() {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
        this.playbackCtx = new AudioCtx();
      }
      if (this.playbackCtx.state === 'suspended') {
        void this.playbackCtx.resume();
      }
      // Play a 1-sample silent buffer to unlock hardware audio output
      const buf = this.playbackCtx.createBuffer(1, 1, 22050);
      const src = this.playbackCtx.createBufferSource();
      src.buffer = buf;
      src.connect(this.playbackCtx.destination);
      src.start(0);
    } catch {
      // ignore if audio context blocked
    }
  }

  private clearVad() {
    if (this.vadRafId !== null) {
      cancelAnimationFrame(this.vadRafId);
      this.vadRafId = null;
    }
    if (this.vadMaxTimer) {
      clearTimeout(this.vadMaxTimer);
      this.vadMaxTimer = null;
    }
    if (this.vadCtx && this.vadCtx.state !== 'closed') {
      void this.vadCtx.close();
      this.vadCtx = null;
    }
  }

  stopSpeaking() {
    this.speakRequestId += 1;
    if (this.browserWatchdogTimer) {
      clearTimeout(this.browserWatchdogTimer);
      this.browserWatchdogTimer = null;
    }
    if (this.ttsAbortController) {
      this.ttsAbortController.abort();
      this.ttsAbortController = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    if (this.activeAudio) {
      this.activeAudio.onended = null;
      this.activeAudio.onerror = null;
      this.activeAudio.pause();
      this.activeAudio.currentTime = 0;
      this.activeAudio.removeAttribute('src');
      this.activeAudio = null;
    }
    if (this.activeBufferSource) {
      try {
        this.activeBufferSource.onended = null;
        this.activeBufferSource.stop();
        this.activeBufferSource.disconnect();
      } catch {
        // ignore
      }
      this.activeBufferSource = null;
    }
    for (const src of this.activeStreamSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeStreamSources.clear();
    this.streamNextStartTime = 0;
    this.isPaused = false;
    this.currentMode = null;
    for (const resolve of this.speakDoneResolvers) {
      try {
        resolve();
      } catch {
        // ignore
      }
    }
    this.speakDoneResolvers.clear();
  }

  pauseSpeaking() {
    if (this.currentMode === 'browser' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.pause();
      this.isPaused = true;
    } else if (this.currentMode === 'ai-audio' && this.activeAudio) {
      this.activeAudio.pause();
      this.isPaused = true;
    } else if ((this.currentMode === 'ai-buffer' || this.currentMode === 'ai-stream') && this.playbackCtx) {
      void this.playbackCtx.suspend();
      this.isPaused = true;
    }
  }

  resumeSpeaking() {
    if (this.currentMode === 'browser' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.resume();
      this.isPaused = false;
    } else if (this.currentMode === 'ai-audio' && this.activeAudio) {
      void this.activeAudio.play();
      this.isPaused = false;
    } else if ((this.currentMode === 'ai-buffer' || this.currentMode === 'ai-stream') && this.playbackCtx) {
      void this.playbackCtx.resume();
      this.isPaused = false;
    }
  }

  getPaused() {
    return this.isPaused;
  }

  private async playBase64ViaAudioContext(
    base64Audio: string,
    speed: SpeechSpeed,
    myRequestId: number,
    onEnd?: () => void,
    onError?: (msg: string) => void
  ): Promise<boolean> {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
        this.playbackCtx = new AudioCtx();
      }
      if (this.playbackCtx.state === 'suspended') {
        await this.playbackCtx.resume();
      }
      const binary = atob(base64Audio);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const decoded = await this.playbackCtx.decodeAudioData(bytes.buffer.slice(0));
      if (this.speakRequestId !== myRequestId) return true;

      const src = this.playbackCtx.createBufferSource();
      src.buffer = decoded;
      src.playbackRate.value = speed;
      src.connect(this.playbackCtx.destination);
      this.activeBufferSource = src;
      this.currentMode = 'ai-buffer';

      src.onended = () => {
        if (this.speakRequestId === myRequestId) {
          this.activeBufferSource = null;
          this.currentMode = null;
          onEnd?.();
        }
      };
      src.start(0);
      return true;
    } catch {
      if (this.speakRequestId === myRequestId) {
        onError?.('Could not play audio on this device. You can read the text on screen.');
      }
      return false;
    }
  }

  private scheduleStreamPcm24k(
    base64Pcm: string,
    speed: SpeechSpeed,
    myRequestId: number,
    onAllEnded: () => void
  ): boolean {
    if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.playbackCtx = new AudioCtx();
    }
    if (this.playbackCtx.state === 'suspended') {
      void this.playbackCtx.resume();
    }
    const binary = atob(base64Pcm);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const sampleCount = Math.floor(bytes.byteLength / 2);
    if (sampleCount <= 0) return false;

    const pcm16 = new Int16Array(bytes.buffer, 0, sampleCount);
    const float32 = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      float32[i] = pcm16[i] / 0x8000;
    }

    const buffer = this.playbackCtx.createBuffer(1, sampleCount, 24000);
    buffer.copyToChannel(float32, 0);

    const src = this.playbackCtx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = speed;
    src.connect(this.playbackCtx.destination);

    const now = this.playbackCtx.currentTime;
    if (this.streamNextStartTime < now) {
      this.streamNextStartTime = now + 0.015;
    }

    this.activeStreamSources.add(src);
    this.currentMode = 'ai-stream';

    src.onended = () => {
      this.activeStreamSources.delete(src);
      if (this.speakRequestId === myRequestId && this.activeStreamSources.size === 0) {
        onAllEnded();
      }
    };

    src.start(this.streamNextStartTime);
    this.streamNextStartTime += buffer.duration / Math.max(0.5, speed);
    return true;
  }

  private async tryStreamAiTts(options: {
    text: string;
    languageName: string;
    speed: SpeechSpeed;
    myRequestId: number;
    controller: AbortController;
    onEnd?: () => void;
  }): Promise<{ handled: boolean; status?: number }> {
    const { text, languageName, speed, myRequestId, controller, onEnd } = options;
    const AudioCtx = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : undefined;
    if (!AudioCtx) return { handled: false };

    try {
      const resp = await fetch('/api/speech/tts-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ text: text.slice(0, 880), languageName }),
      });
      if (!resp.ok || !resp.body) {
        return { handled: false, status: resp.status };
      }

      if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
        this.playbackCtx = new AudioCtx();
      }
      if (this.playbackCtx.state === 'suspended') {
        await this.playbackCtx.resume();
      }
      this.streamNextStartTime = this.playbackCtx.currentTime;

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let lineBuf = '';
      let streamFinished = false;
      let anyScheduled = false;
      let endedFired = false;

      const finishIfDone = () => {
        if (endedFired || this.speakRequestId !== myRequestId) return;
        if (streamFinished && this.activeStreamSources.size === 0) {
          endedFired = true;
          this.currentMode = null;
          onEnd?.();
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (this.speakRequestId !== myRequestId) {
          try {
            await reader.cancel();
          } catch {
            // ignore
          }
          return { handled: true };
        }
        if (done) break;
        lineBuf += decoder.decode(value, { stream: true });
        const lines = lineBuf.split('\n');
        lineBuf = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const parsed = JSON.parse(trimmed) as { chunk?: string; error?: string };
            if (parsed.chunk) {
              if (this.scheduleStreamPcm24k(parsed.chunk, speed, myRequestId, finishIfDone)) {
                anyScheduled = true;
              }
            } else if (parsed.error && !anyScheduled) {
              return { handled: false };
            }
          } catch {
            // ignore malformed line
          }
        }
      }

      if (lineBuf.trim()) {
        try {
          const parsed = JSON.parse(lineBuf.trim()) as { chunk?: string };
          if (parsed.chunk) {
            if (this.scheduleStreamPcm24k(parsed.chunk, speed, myRequestId, finishIfDone)) {
              anyScheduled = true;
            }
          }
        } catch {
          // ignore
        }
      }

      if (!anyScheduled) return { handled: false };
      streamFinished = true;
      await new Promise<void>((resolve) => {
        const waitInterval = setInterval(() => {
          if (this.speakRequestId !== myRequestId || this.activeStreamSources.size === 0) {
            clearInterval(waitInterval);
            finishIfDone();
            resolve();
          }
        }, 60);
      });
      return { handled: true };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { handled: true };
      }
      return { handled: false };
    }
  }

  private async speakBrowserFallback(
    text: string,
    bcp47: string,
    speed: SpeechSpeed,
    myRequestId: number,
    onEnd?: () => void
  ): Promise<boolean> {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return false;
    }
    return await new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        this.speakDoneResolvers.delete(onCancel);
        resolve(ok);
      };
      const onCancel = () => finish(true);
      this.speakDoneResolvers.add(onCancel);

      try {
        let started = false;
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = bcp47;
        utterance.rate = speed;
        const voices = window.speechSynthesis.getVoices();
        const base = bcp47.split('-')[0].toLowerCase();
        const match =
          voices.find((v) => v.lang.toLowerCase() === bcp47.toLowerCase()) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(base));
        if (match) utterance.voice = match;

        this.currentMode = 'browser';
        const watchdog = setTimeout(() => {
          if (!started && !done) {
            try {
              window.speechSynthesis.cancel();
            } catch {
              // ignore
            }
            this.currentMode = null;
            finish(false);
          }
        }, 900);

        utterance.onstart = () => {
          started = true;
          clearTimeout(watchdog);
        };
        utterance.onend = () => {
          clearTimeout(watchdog);
          if (this.speakRequestId === myRequestId) {
            this.currentMode = null;
            onEnd?.();
          }
          finish(true);
        };
        utterance.onerror = () => {
          clearTimeout(watchdog);
          this.currentMode = null;
          finish(false);
        };
        window.speechSynthesis.speak(utterance);
      } catch {
        finish(false);
      }
    });
  }

  private async speakViaAiTts(options: {
    text: string;
    bcp47: string;
    languageName: string;
    speed: SpeechSpeed;
    myRequestId: number;
    alreadyStarted?: boolean;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (msg: string) => void;
  }): Promise<void> {
    const { text, bcp47, languageName, speed, myRequestId, alreadyStarted, onStart, onEnd, onError } =
      options;
    const controller = new AbortController();
    this.ttsAbortController = controller;
    const cacheKey = `${languageName}:${text.slice(0, 880)}`;

    try {
      if (!alreadyStarted) {
        onStart?.();
      }

      const cached = this.clientTtsCache.get(cacheKey);
      let data: { audioBase64?: string; mimeType?: string } | null = cached ?? null;

      if (!data) {
        if (Date.now() < this.aiTtsCooldownUntil) {
          const browserOk = await this.speakBrowserFallback(text, bcp47, speed, myRequestId, onEnd);
          if (!browserOk && this.speakRequestId === myRequestId) {
            onEnd?.();
          }
          return;
        }

        // Stream PCM first so speech begins immediately on the first chunk
        const streamRes = await this.tryStreamAiTts({
          text,
          languageName,
          speed,
          myRequestId,
          controller,
          onEnd,
        });
        if (streamRes.handled || this.speakRequestId !== myRequestId) {
          return;
        }

        // If stream failed due to quota/auth (429/403), do NOT make a duplicate /api/speech/tts call
        if (streamRes.status === 429 || streamRes.status === 403) {
          this.aiTtsCooldownUntil = Date.now() + 5 * 60_000;
          const browserOk = await this.speakBrowserFallback(text, bcp47, speed, myRequestId, onEnd);
          if (!browserOk && this.speakRequestId === myRequestId) {
            onEnd?.();
          }
          return;
        }

        const resp = await fetch('/api/speech/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ text: text.slice(0, 880), languageName }),
        });

        if (this.speakRequestId !== myRequestId) return;

        if (!resp.ok) {
          if (resp.status === 429 || resp.status === 403) {
            this.aiTtsCooldownUntil = Date.now() + 5 * 60_000;
          }
          const browserOk = await this.speakBrowserFallback(text, bcp47, speed, myRequestId, onEnd);
          if (!browserOk && this.speakRequestId === myRequestId) {
            if (resp.status !== 429) {
              const errData = (await resp.json().catch(() => ({}))) as { error?: string };
              onError?.(errData.error || `Voice playback in ${languageName} is unavailable right now.`);
            }
            onEnd?.();
          }
          return;
        }

        data = (await resp.json()) as { audioBase64?: string; mimeType?: string };
        if (data.audioBase64) {
          if (this.clientTtsCache.size >= 30) {
            const oldest = this.clientTtsCache.keys().next().value;
            if (oldest) this.clientTtsCache.delete(oldest);
          }
          this.clientTtsCache.set(cacheKey, {
            audioBase64: data.audioBase64,
            mimeType: data.mimeType || 'audio/wav',
          });
        }
      }

      if (this.speakRequestId !== myRequestId) return;
      if (!data?.audioBase64) {
        onEnd?.();
        return;
      }

      await new Promise<void>((resolve) => {
        const audio = new Audio(`data:${data!.mimeType || 'audio/wav'};base64,${data!.audioBase64}`);
        audio.playbackRate = speed;
        this.activeAudio = audio;
        this.currentMode = 'ai-audio';

        const done = () => {
          resolve();
        };

        audio.onended = () => {
          if (this.speakRequestId === myRequestId) {
            this.activeAudio = null;
            this.currentMode = null;
            onEnd?.();
          }
          done();
        };
        audio.onerror = () => {
          if (this.speakRequestId === myRequestId) {
            this.activeAudio = null;
            this.currentMode = null;
            void this.playBase64ViaAudioContext(
              data!.audioBase64!,
              speed,
              myRequestId,
              () => {
                onEnd?.();
                done();
              },
              (msg) => {
                onError?.(msg);
                done();
              }
            ).then((ok) => {
              if (!ok && this.speakRequestId === myRequestId) {
                onEnd?.();
                done();
              }
            });
          } else {
            done();
          }
        };

        void audio.play().catch(async () => {
          if (this.speakRequestId !== myRequestId) {
            done();
            return;
          }
          this.activeAudio = null;
          this.currentMode = null;
          const ok = await this.playBase64ViaAudioContext(
            data!.audioBase64!,
            speed,
            myRequestId,
            () => {
              onEnd?.();
              done();
            },
            (msg) => {
              onError?.(msg);
              done();
            }
          );
          if (!ok && this.speakRequestId === myRequestId) {
            onEnd?.();
            done();
          }
        });
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (this.speakRequestId === myRequestId) {
        this.currentMode = null;
        const browserOk = await this.speakBrowserFallback(text, bcp47, speed, myRequestId, onEnd);
        if (!browserOk && this.speakRequestId === myRequestId) {
          onEnd?.();
        }
      }
    } finally {
      if (this.ttsAbortController === controller) {
        this.ttsAbortController = null;
      }
    }
  }

  async speak(options: {
    text: string;
    bcp47: string;
    languageName: string;
    speed: SpeechSpeed;
    preferAiVoice?: boolean;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (msg: string) => void;
  }): Promise<void> {
    this.unlockAudio();
    // Prevent microphone feedback echo while speaking
    this.stopListening();
    this.stopSpeaking();

    const myRequestId = this.speakRequestId;
    const { text, bcp47, languageName, speed, preferAiVoice, onStart, onEnd, onError } = options;
    if (!text.trim()) {
      onEnd?.();
      return;
    }

    const support = getSpeechSupportInfo(bcp47);

    // Use browser speechSynthesis only when user prefers device voices AND a matching voice exists
    if (!preferAiVoice && support.hasBrowserSynthesis && support.hasNativeVoiceForLanguage) {
      let fellBack = false;
      const shouldFallback = await new Promise<boolean>((resolve) => {
        let resolved = false;
        const finish = (useFallback: boolean) => {
          if (resolved) return;
          resolved = true;
          this.speakDoneResolvers.delete(onCancel);
          resolve(useFallback);
        };
        const onCancel = () => finish(false);
        this.speakDoneResolvers.add(onCancel);

        try {
          let settled = false;
          let started = false;
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.lang = bcp47;
          utterance.rate = speed;
          const voices = window.speechSynthesis.getVoices();
          const base = bcp47.split('-')[0].toLowerCase();
          const match =
            voices.find((v) => v.lang.toLowerCase() === bcp47.toLowerCase()) ||
            voices.find((v) => v.lang.toLowerCase().startsWith(base));
          if (match) utterance.voice = match;

          const fallbackToAi = () => {
            if (settled || this.speakRequestId !== myRequestId) return;
            settled = true;
            if (this.browserWatchdogTimer) {
              clearTimeout(this.browserWatchdogTimer);
              this.browserWatchdogTimer = null;
            }
            try {
              window.speechSynthesis.cancel();
            } catch {
              // ignore
            }
            fellBack = true;
            finish(true);
          };

          this.currentMode = 'browser';
          utterance.onstart = () => {
            if (this.speakRequestId === myRequestId && !settled) {
              started = true;
              if (this.browserWatchdogTimer) {
                clearTimeout(this.browserWatchdogTimer);
                this.browserWatchdogTimer = null;
              }
              onStart?.();
            }
          };
          utterance.onend = () => {
            if (this.speakRequestId === myRequestId && !settled) {
              settled = true;
              if (this.browserWatchdogTimer) {
                clearTimeout(this.browserWatchdogTimer);
                this.browserWatchdogTimer = null;
              }
              this.currentMode = null;
              onEnd?.();
              finish(false);
            }
          };
          utterance.onerror = () => {
            fallbackToAi();
          };

          this.browserWatchdogTimer = setTimeout(() => {
            if (!started && !settled && this.speakRequestId === myRequestId) {
              fallbackToAi();
            }
          }, 900);

          window.speechSynthesis.speak(utterance);
        } catch {
          fellBack = true;
          finish(true);
        }
      });

      if (!fellBack || this.speakRequestId !== myRequestId) {
        return;
      }
    }

    await this.speakViaAiTts({
      text,
      bcp47,
      languageName,
      speed,
      myRequestId,
      onStart,
      onEnd,
      onError,
    });
  }

  private async startMediaRecorderListening(options: {
    sessionId: number;
    languageName: string;
    echoCancellation: boolean;
    noiseSuppression: boolean;
    onInterim: (text: string) => void;
    onFinal: (text: string) => void;
    onError: (msg: string) => void;
    onEnd: () => void;
    onNoSpeech?: () => void;
  }): Promise<void> {
    const {
      sessionId,
      languageName,
      echoCancellation,
      noiseSuppression,
      onInterim,
      onFinal,
      onError,
      onEnd,
      onNoSpeech,
    } = options;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      onError('Voice input is not supported in this browser. Please type your question below.');
      onEnd();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation,
          noiseSuppression,
          autoGainControl: true,
          channelCount: 1,
        },
      });

      if (this.listenSessionId !== sessionId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.setActiveStream(stream);
      const mime = pickSupportedRecorderMime();
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      this.activeRecorder = recorder;

      let finished = false;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        if (finished) return;
        finished = true;
        this.clearVad();
        stream.getTracks().forEach((t) => t.stop());
        if (this.activeStream === stream) {
          this.setActiveStream(null);
        }
        if (this.activeRecorder === recorder) {
          this.activeRecorder = null;
        }

        if (this.listenSessionId !== sessionId) {
          onEnd();
          return;
        }

        const blob = new Blob(chunks, { type: recorder.mimeType || mime || 'audio/webm' });
        if (blob.size < 350) {
          if (onNoSpeech) {
            onNoSpeech();
          } else {
            onError('I did not hear anything. Please tap the microphone and speak again.');
            onEnd();
          }
          return;
        }

        onInterim('Understanding what you said...');
        const reader = new FileReader();
        reader.onloadend = async () => {
          try {
            const resultStr = typeof reader.result === 'string' ? reader.result : '';
            const base64 = resultStr.split(',')[1] || '';
            const resp = await fetch('/api/speech/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                audioBase64: base64,
                mimeType: blob.type || mime || 'audio/webm',
                languageName,
              }),
            });
            const data = (await resp.json().catch(() => ({}))) as {
              transcript?: string;
              error?: string;
            };
            if (!resp.ok || !data.transcript?.trim()) {
              if (resp.ok && !data.transcript?.trim() && onNoSpeech) {
                onNoSpeech();
              } else {
                onError(data.error || 'Could not hear clearly. Please speak again or type below.');
                onEnd();
              }
            } else {
              onFinal(data.transcript.trim());
            }
          } catch {
            onError('Audio transcription failed. Please try again or type your message below.');
            onEnd();
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start(250);
      onInterim('Listening... speak now, pause when finished.');

      // Automatic Web Audio VAD silence detection so users don't have to tap Stop manually
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          const vadCtx = new AudioCtx();
          this.vadCtx = vadCtx;
          if (vadCtx.state === 'suspended') {
            await vadCtx.resume();
          }
          const src = vadCtx.createMediaStreamSource(stream);
          const analyser = vadCtx.createAnalyser();
          analyser.fftSize = 512;
          src.connect(analyser);

          const data = new Uint8Array(analyser.fftSize);
          let hasSpoken = false;
          let speechFrames = 0;
          let silenceStart: number | null = null;
          const startedAt = performance.now();

          const checkLevel = (now: number) => {
            if (this.listenSessionId !== sessionId || recorder.state !== 'recording') return;
            analyser.getByteTimeDomainData(data);
            let sumSq = 0;
            for (let i = 0; i < data.length; i++) {
              const v = (data[i] - 128) / 128;
              sumSq += v * v;
            }
            const rms = Math.sqrt(sumSq / data.length);

            if (rms > 0.022) {
              speechFrames += 1;
              if (speechFrames >= 4) {
                hasSpoken = true;
              }
              silenceStart = null;
            } else if (hasSpoken) {
              if (silenceStart === null) {
                silenceStart = now;
              } else if (now - silenceStart > 950) {
                try {
                  recorder.stop();
                } catch {
                  // ignore
                }
                return;
              }
            } else if (now - startedAt > 6500) {
              // No speech detected after 6.5s
              try {
                recorder.stop();
              } catch {
                // ignore
              }
              return;
            }

            this.vadRafId = requestAnimationFrame(checkLevel);
          };

          this.vadRafId = requestAnimationFrame(checkLevel);
        }
      } catch {
        // Fallback: user can tap Stop manually or wait for 15s max cap
      }

      this.vadMaxTimer = setTimeout(() => {
        if (recorder.state === 'recording') {
          try {
            recorder.stop();
          } catch {
            // ignore
          }
        }
      }, 15000);
    } catch {
      onError('Microphone permission was denied or unavailable. Please allow mic access or type below.');
      onEnd();
    }
  }

  startListening(options: {
    bcp47: string;
    languageName: string;
    echoCancellation?: boolean;
    noiseSuppression?: boolean;
    onInterim: (text: string) => void;
    onFinal: (text: string) => void;
    onError: (msg: string) => void;
    onEnd: () => void;
    onNoSpeech?: () => void;
  }): () => void {
    this.unlockAudio();
    this.stopListening();
    this.stopSpeaking();

    const mySessionId = ++this.listenSessionId;
    const {
      bcp47,
      languageName,
      echoCancellation = true,
      noiseSuppression = true,
      onInterim,
      onFinal,
      onError,
      onEnd,
      onNoSpeech,
    } = options;

    const beginCapture = async () => {
      if (this.listenSessionId !== mySessionId) return;

      const SpeechRec =
        typeof window !== 'undefined'
          ? window.SpeechRecognition || window.webkitSpeechRecognition
          : undefined;

      if (SpeechRec) {
        let receivedFinal = false;
        let latestTranscript = '';
        let fallingBackToRecorder = false;

        const recognition = new SpeechRec();
        recognition.lang = bcp47;
        recognition.interimResults = true;
        recognition.continuous = false;
        recognition.maxAlternatives = 1;

        recognition.onresult = (event) => {
          if (this.listenSessionId !== mySessionId) return;
          let combined = '';
          let anyFinal = false;
          for (let i = 0; i < event.results.length; i++) {
            const res = event.results[i];
            combined += res[0].transcript;
            if (res.isFinal) anyFinal = true;
          }
          latestTranscript = combined.trim();
          onInterim(latestTranscript);
          if (anyFinal && latestTranscript) {
            receivedFinal = true;
            onFinal(latestTranscript);
          }
        };

        recognition.onerror = (event) => {
          if (this.listenSessionId !== mySessionId) return;
          if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
            if (event.error === 'service-not-allowed') {
              fallingBackToRecorder = true;
              try {
                recognition.abort();
              } catch {
                // ignore
              }
              this.activeRecognition = null;
              void this.startMediaRecorderListening({
                sessionId: mySessionId,
                languageName,
                echoCancellation,
                noiseSuppression,
                onInterim,
                onFinal,
                onError,
                onEnd,
                onNoSpeech,
              });
              return;
            }
            onError('Microphone permission was denied. Please allow microphone access or type below.');
            return;
          }

          if (event.error === 'no-speech') {
            if (latestTranscript) {
              return;
            }
            if (onNoSpeech) {
              receivedFinal = true;
              this.activeRecognition = null;
              onNoSpeech();
              return;
            }
          }

          // Automatically fall back to MediaRecorder + Gemini 3.5 Transcribe on browser SpeechRec issues
          if (
            event.error === 'network' ||
            event.error === 'audio-capture' ||
            event.error === 'language-not-supported' ||
            event.error === 'aborted' ||
            event.error === 'no-speech'
          ) {
            fallingBackToRecorder = true;
            try {
              recognition.abort();
            } catch {
              // ignore
            }
            this.activeRecognition = null;
            void this.startMediaRecorderListening({
              sessionId: mySessionId,
              languageName,
              echoCancellation,
              noiseSuppression,
              onInterim,
              onFinal,
              onError,
              onEnd,
              onNoSpeech,
            });
            return;
          }

          onError('Could not hear clearly. Please try again or type your message.');
        };

        recognition.onend = () => {
          this.activeRecognition = null;
          if (fallingBackToRecorder || this.listenSessionId !== mySessionId) {
            return;
          }
          if (!receivedFinal && latestTranscript) {
            onFinal(latestTranscript);
            return;
          }
          if (!receivedFinal) {
            if (onNoSpeech) {
              onNoSpeech();
            } else {
              onEnd();
            }
          }
        };

        this.activeRecognition = recognition;
        try {
          recognition.start();
          return;
        } catch {
          this.activeRecognition = null;
        }
      }

      await this.startMediaRecorderListening({
        sessionId: mySessionId,
        languageName,
        echoCancellation,
        noiseSuppression,
        onInterim,
        onFinal,
        onError,
        onEnd,
        onNoSpeech,
      });
    };

    // Brief 120ms acoustic settle tail prevents residual speaker output from echoing into the mic
    this.listenDelayTimer = setTimeout(() => {
      this.listenDelayTimer = null;
      void beginCapture();
    }, 120);

    return () => {
      this.stopListening();
    };
  }

  async startAudioTranscription(options: {
    languageName: string;
    echoCancellation?: boolean;
    noiseSuppression?: boolean;
    onReady?: (stream: MediaStream) => void;
    onTranscribing?: () => void;
    onTranscribed: (transcript: string) => void;
    onError: (msg: string) => void;
  }): Promise<void> {
    this.unlockAudio();
    this.stopListening();
    this.stopSpeaking();

    const {
      languageName,
      echoCancellation = true,
      noiseSuppression = true,
      onReady,
      onTranscribing,
      onTranscribed,
      onError,
    } = options;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      onError('Microphone audio recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation,
          noiseSuppression,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      this.setActiveStream(stream);
      const mime = pickSupportedRecorderMime();
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      this.activeRecorder = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (this.activeStream === stream) {
          this.setActiveStream(null);
        }
        if (this.activeRecorder === recorder) {
          this.activeRecorder = null;
        }

        const blob = new Blob(chunks, { type: recorder.mimeType || mime || 'audio/webm' });
        if (blob.size < 350) {
          onError('Recording was too short. Please speak clearly and try again.');
          return;
        }

        onTranscribing?.();
        const reader = new FileReader();
        reader.onloadend = async () => {
          try {
            const resultStr = typeof reader.result === 'string' ? reader.result : '';
            const base64 = resultStr.split(',')[1] || '';
            const resp = await fetch('/api/speech/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                audioBase64: base64,
                mimeType: blob.type || mime || 'audio/webm',
                languageName,
              }),
            });
            const data = (await resp.json().catch(() => ({}))) as {
              transcript?: string;
              error?: string;
            };
            if (!resp.ok || !data.transcript?.trim()) {
              onError(data.error || 'Could not transcribe audio. Please try again.');
            } else {
              onTranscribed(data.transcript.trim());
            }
          } catch {
            onError('Audio transcription failed. Please try again.');
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start(250);
      onReady?.(stream);
    } catch {
      onError('Microphone permission was denied or unavailable.');
    }
  }

  stopAudioTranscription() {
    if (this.activeRecorder && this.activeRecorder.state === 'recording') {
      try {
        this.activeRecorder.stop();
      } catch {
        // ignore
      }
    }
  }

  stopListening() {
    this.listenSessionId += 1;
    this.clearVad();
    if (this.listenDelayTimer) {
      clearTimeout(this.listenDelayTimer);
      this.listenDelayTimer = null;
    }
    if (this.activeRecognition) {
      try {
        this.activeRecognition.stop();
      } catch {
        // ignore
      }
      this.activeRecognition = null;
    }
    if (this.activeRecorder && this.activeRecorder.state === 'recording') {
      try {
        this.activeRecorder.stop();
      } catch {
        // ignore
      }
    } else if (this.activeStream) {
      this.activeStream.getTracks().forEach((t) => t.stop());
      this.setActiveStream(null);
    }
  }
}

export const speechService = new ModularSpeechService();
