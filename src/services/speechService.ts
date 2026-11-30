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

  let activeSpeechSummary = 'Text and AI audio assistance available.';
  if (hasBrowserRecognition && hasNativeVoiceForLanguage) {
    activeSpeechSummary = 'Browser voice recognition and spoken output are ready for this language.';
  } else if (hasBrowserRecognition && !hasNativeVoiceForLanguage) {
    activeSpeechSummary =
      'Voice recognition is available; SathiVaani uses Natural AI Voice or text fallback where your browser lacks a native voice for this language.';
  } else if (hasMediaRecorder) {
    activeSpeechSummary =
      'Browser live speech recognition is unavailable here; SathiVaani can record short audio for AI transcription plus text input.';
  }

  return {
    hasBrowserRecognition,
    hasMediaRecorder,
    hasBrowserSynthesis,
    hasNativeVoiceForLanguage,
    activeSpeechSummary,
  };
}

class ModularSpeechService {
  private activeRecognition: SpeechRecognitionInstance | null = null;
  private activeRecorder: MediaRecorder | null = null;
  private activeStream: MediaStream | null = null;
  private activeAudio: HTMLAudioElement | null = null;
  private ttsAbortController: AbortController | null = null;
  private listenDelayTimer: ReturnType<typeof setTimeout> | null = null;
  private speakRequestId = 0;
  private isPaused = false;
  private currentMode: 'browser' | 'ai-audio' | null = null;

  stopSpeaking() {
    this.speakRequestId += 1;
    if (this.ttsAbortController) {
      this.ttsAbortController.abort();
      this.ttsAbortController = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (this.activeAudio) {
      this.activeAudio.onended = null;
      this.activeAudio.onerror = null;
      this.activeAudio.pause();
      this.activeAudio.currentTime = 0;
      this.activeAudio.removeAttribute('src');
      this.activeAudio = null;
    }
    this.isPaused = false;
    this.currentMode = null;
  }

  pauseSpeaking() {
    if (this.currentMode === 'browser' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.pause();
      this.isPaused = true;
    } else if (this.currentMode === 'ai-audio' && this.activeAudio) {
      this.activeAudio.pause();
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
    }
  }

  getPaused() {
    return this.isPaused;
  }

  getActiveStream(): MediaStream | null {
    return this.activeStream;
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

    // Use native browser speech only when a real voice exists for the user's selected language
    if (!preferAiVoice && support.hasBrowserSynthesis && support.hasNativeVoiceForLanguage) {
      try {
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
        utterance.onstart = () => {
          if (this.speakRequestId === myRequestId) onStart?.();
        };
        utterance.onend = () => {
          if (this.speakRequestId === myRequestId) {
            this.currentMode = null;
            onEnd?.();
          }
        };
        utterance.onerror = () => {
          if (this.speakRequestId === myRequestId) {
            this.currentMode = null;
            onEnd?.();
          }
        };
        window.speechSynthesis.speak(utterance);
        return;
      } catch {
        // Fall through to AI TTS
      }
    }

    // Modular AI TTS (speaks all 22 languages cleanly without falling back to an English voice)
    const controller = new AbortController();
    this.ttsAbortController = controller;

    try {
      onStart?.();
      const resp = await fetch('/api/speech/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ text: text.slice(0, 880), languageName }),
      });

      if (this.speakRequestId !== myRequestId) return;

      if (!resp.ok) {
        // Only fall back to browser synthesis if the browser actually has a matching voice for this language
        if (support.hasBrowserSynthesis && support.hasNativeVoiceForLanguage) {
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.lang = bcp47;
          utterance.rate = speed;
          this.currentMode = 'browser';
          utterance.onend = () => {
            if (this.speakRequestId === myRequestId) {
              this.currentMode = null;
              onEnd?.();
            }
          };
          utterance.onerror = () => {
            if (this.speakRequestId === myRequestId) {
              this.currentMode = null;
              onEnd?.();
            }
          };
          window.speechSynthesis.speak(utterance);
          return;
        }
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        onError?.(errData.error || `Voice playback in ${languageName} is unavailable right now.`);
        onEnd?.();
        return;
      }

      const data = (await resp.json()) as { audioBase64?: string; mimeType?: string };
      if (this.speakRequestId !== myRequestId) return;
      if (!data.audioBase64) {
        onEnd?.();
        return;
      }

      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      audio.playbackRate = speed;
      this.activeAudio = audio;
      this.currentMode = 'ai-audio';

      audio.onended = () => {
        if (this.speakRequestId === myRequestId) {
          this.activeAudio = null;
          this.currentMode = null;
          onEnd?.();
        }
      };
      audio.onerror = () => {
        if (this.speakRequestId === myRequestId) {
          this.activeAudio = null;
          this.currentMode = null;
          onError?.('Could not play audio on this device.');
          onEnd?.();
        }
      };

      await audio.play();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (this.speakRequestId === myRequestId) {
        this.currentMode = null;
        onError?.('Voice playback could not start. You can read the text on screen.');
        onEnd?.();
      }
    } finally {
      if (this.ttsAbortController === controller) {
        this.ttsAbortController = null;
      }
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
  }): () => void {
    this.stopListening();
    this.stopSpeaking();

    const {
      bcp47,
      languageName,
      echoCancellation = true,
      noiseSuppression = true,
      onInterim,
      onFinal,
      onError,
      onEnd,
    } = options;

    let cancelled = false;

    const beginCapture = async () => {
      // Prime browser hardware AEC (Acoustic Echo Cancellation) when available
      if (
        echoCancellation &&
        typeof navigator !== 'undefined' &&
        navigator.mediaDevices?.getUserMedia
      ) {
        try {
          const warmStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression,
              autoGainControl: true,
              channelCount: 1,
            },
          });
          // Only hold stream directly for MediaRecorder; release immediately for Web Speech API
          if (window.SpeechRecognition || window.webkitSpeechRecognition) {
            warmStream.getTracks().forEach((t) => t.stop());
          } else {
            this.activeStream = warmStream;
          }
        } catch {
          // Continue gracefully; SpeechRecognition or error handler below will manage permissions
        }
      }

      if (cancelled) return;

      const SpeechRec =
        typeof window !== 'undefined'
          ? window.SpeechRecognition || window.webkitSpeechRecognition
          : undefined;

      if (SpeechRec) {
        let receivedFinal = false;
        let latestTranscript = '';
        const recognition = new SpeechRec();
        recognition.lang = bcp47;
        recognition.interimResults = true;
        recognition.continuous = false;
        recognition.maxAlternatives = 1;

        recognition.onresult = (event) => {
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
          if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
            onError('Microphone permission was denied. Please allow microphone access or type below.');
          } else if (event.error === 'no-speech') {
            onError('I did not hear anything. Please tap the microphone and speak again.');
          } else if (event.error === 'language-not-supported') {
            onError(
              `Your browser does not support live voice recognition for ${languageName}. Please type below or switch to English/Hindi.`
            );
          } else {
            onError('Could not hear clearly. Please try again or type your message.');
          }
        };

        recognition.onend = () => {
          this.activeRecognition = null;
          if (!receivedFinal && latestTranscript) {
            onFinal(latestTranscript);
          }
          onEnd();
        };

        this.activeRecognition = recognition;
        try {
          recognition.start();
        } catch {
          onError('Could not start microphone. Please check browser permissions.');
          onEnd();
        }
        return;
      }

      // Modular MediaRecorder + Gemini Transcribe fallback with explicit echo cancellation
      if (
        typeof navigator !== 'undefined' &&
        navigator.mediaDevices?.getUserMedia &&
        typeof MediaRecorder !== 'undefined'
      ) {
        try {
          const stream =
            this.activeStream ||
            (await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation,
                noiseSuppression,
                autoGainControl: true,
                channelCount: 1,
              },
            }));

          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }

          this.activeStream = stream;
          const recorder = new MediaRecorder(stream);
          const chunks: BlobPart[] = [];
          this.activeRecorder = recorder;

          recorder.ondataavailable = (e) => {
            if (e.data.size > 0) chunks.push(e.data);
          };

          recorder.onstop = async () => {
            stream.getTracks().forEach((t) => t.stop());
            this.activeStream = null;
            this.activeRecorder = null;

            const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
            if (blob.size < 400) {
              onError('Recording was too short. Please try speaking again.');
              onEnd();
              return;
            }

            try {
              const reader = new FileReader();
              reader.onloadend = async () => {
                const resultStr = typeof reader.result === 'string' ? reader.result : '';
                const base64 = resultStr.split(',')[1] || '';
                const resp = await fetch('/api/speech/transcribe', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    audioBase64: base64,
                    mimeType: blob.type || 'audio/webm',
                    languageName,
                  }),
                });
                const data = (await resp.json().catch(() => ({}))) as {
                  transcript?: string;
                  error?: string;
                };
                if (!resp.ok || !data.transcript) {
                  onError(data.error || 'Could not transcribe audio. Please type your message below.');
                } else {
                  onFinal(data.transcript);
                }
                onEnd();
              };
              reader.readAsDataURL(blob);
            } catch {
              onError('Audio transcription failed. Please type your message below.');
              onEnd();
            }
          };

          recorder.start();
          onInterim('Recording audio... tap again to finish.');
        } catch {
          onError('Microphone access is unavailable. Please type your question below.');
          onEnd();
        }
        return;
      }

      onError('Voice input is not supported in this browser. Please type your question below.');
      onEnd();
    };

    // Brief 160ms acoustic settle tail prevents residual speaker output from echoing into the mic
    this.listenDelayTimer = setTimeout(() => {
      this.listenDelayTimer = null;
      void beginCapture();
    }, 160);

    return () => {
      cancelled = true;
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
      this.activeStream = stream;
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      this.activeRecorder = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (this.activeStream === stream) {
          this.activeStream = null;
        }
        if (this.activeRecorder === recorder) {
          this.activeRecorder = null;
        }

        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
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
                mimeType: blob.type || 'audio/webm',
                languageName,
              }),
            });
            const data = (await resp.json().catch(() => ({}))) as {
              transcript?: string;
              error?: string;
            };
            if (!resp.ok || !data.transcript) {
              onError(data.error || 'Could not transcribe audio. Please try again.');
            } else {
              onTranscribed(data.transcript);
            }
          } catch {
            onError('Audio transcription failed. Please try again.');
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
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
      this.activeStream = null;
    }
  }
}

export const speechService = new ModularSpeechService();
