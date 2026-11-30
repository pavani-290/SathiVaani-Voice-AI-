export interface LiveVoiceCallbacks {
  onStatus: (status: 'connecting' | 'connected' | 'closed' | 'error') => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onModelSpeaking: (speaking: boolean) => void;
  onTurnComplete?: () => void;
  onError: (msg: string) => void;
}

function downsampleTo16k(input: Float32Array, sourceRate: number): Int16Array {
  if (sourceRate === 16000) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = sourceRate / 16000;
  const newLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(newLen);
  for (let i = 0; i < newLen; i++) {
    const idx = Math.min(input.length - 1, Math.floor(i * ratio));
    const s = Math.max(-1, Math.min(1, input[idx]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToInt16(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

function createAudioContext(preferredSampleRate: number): AudioContext {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  try {
    return new AudioCtx({ sampleRate: preferredSampleRate });
  } catch {
    return new AudioCtx();
  }
}

export class LiveVoiceClient {
  private ws: WebSocket | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private silentGainNode: GainNode | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private connectSeq = 0;

  getMicStream(): MediaStream | null {
    return this.micStream;
  }

  private clearScheduledPlayback() {
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    if (this.outputCtx) {
      this.nextStartTime = this.outputCtx.currentTime;
    } else {
      this.nextStartTime = 0;
    }
  }

  private schedulePcm24k(base64Pcm: string, onSpeakingChange: (speaking: boolean) => void) {
    if (!this.outputCtx || this.outputCtx.state === 'closed') return;
    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx.resume();
    }
    const pcm16 = base64ToInt16(base64Pcm);
    if (pcm16.length === 0) return;

    const float32 = new Float32Array(pcm16.length);
    for (let i = 0; i < pcm16.length; i++) {
      float32[i] = pcm16[i] / 0x8000;
    }

    const buffer = this.outputCtx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(float32, 0);

    const src = this.outputCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.outputCtx.destination);

    const now = this.outputCtx.currentTime;
    if (this.nextStartTime < now) {
      this.nextStartTime = now + 0.02;
    }

    this.activeSources.add(src);
    onSpeakingChange(true);

    src.onended = () => {
      this.activeSources.delete(src);
      if (this.activeSources.size === 0) {
        onSpeakingChange(false);
      }
    };

    src.start(this.nextStartTime);
    this.nextStartTime += buffer.duration;
  }

  async connect(options: {
    languageName: string;
    nativeName: string;
    contextSummary?: string;
    echoCancellation?: boolean;
    noiseSuppression?: boolean;
    callbacks: LiveVoiceCallbacks;
  }): Promise<void> {
    this.disconnect();
    const mySeq = ++this.connectSeq;
    const {
      languageName,
      nativeName,
      contextSummary = '',
      echoCancellation = true,
      noiseSuppression = true,
      callbacks,
    } = options;

    callbacks.onStatus('connecting');

    // Create & resume AudioContexts synchronously during user tap so playback stays unlocked
    try {
      this.inputCtx = createAudioContext(16000);
      this.outputCtx = createAudioContext(24000);
      if (this.inputCtx.state === 'suspended') void this.inputCtx.resume();
      if (this.outputCtx.state === 'suspended') void this.outputCtx.resume();
      this.nextStartTime = this.outputCtx.currentTime;
    } catch {
      this.disconnect();
      callbacks.onError('Audio playback is unavailable in this browser.');
      callbacks.onStatus('error');
      return;
    }

    let hadError = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation,
          noiseSuppression,
          autoGainControl: true,
          channelCount: 1,
        },
      });

      if (this.connectSeq !== mySeq) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.micStream = stream;
      if (this.inputCtx.state === 'suspended') await this.inputCtx.resume();
      if (this.outputCtx.state === 'suspended') await this.outputCtx.resume();

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams({
        name: languageName,
        native: nativeName,
        ctx: contextSummary.slice(0, 1000),
      });
      const ws = new WebSocket(`${proto}//${window.location.host}/live?${params.toString()}`);
      this.ws = ws;

      let opened = false;
      const connectTimer = setTimeout(() => {
        if (this.connectSeq === mySeq && !opened && ws.readyState !== WebSocket.OPEN) {
          hadError = true;
          this.cleanupAudioOnly();
          try {
            ws.close();
          } catch {
            // ignore
          }
          callbacks.onError('Live voice connection timed out. Please use Start Voice Conversation or try again.');
          callbacks.onStatus('error');
        }
      }, 10000);

      ws.onmessage = (event) => {
        if (this.connectSeq !== mySeq) return;
        try {
          const msg = JSON.parse(event.data as string) as {
            ready?: boolean;
            audio?: string;
            inputTranscript?: string;
            outputTranscript?: string;
            interrupted?: boolean;
            turnComplete?: boolean;
            error?: string;
          };

          if (msg.error) {
            clearTimeout(connectTimer);
            hadError = true;
            callbacks.onError(msg.error);
            callbacks.onStatus('error');
            this.cleanupAudioOnly();
            return;
          }
          if (msg.ready) {
            opened = true;
            clearTimeout(connectTimer);
            callbacks.onStatus('connected');
          }
          if (msg.inputTranscript) {
            callbacks.onInputTranscript(msg.inputTranscript);
          }
          if (msg.outputTranscript) {
            callbacks.onOutputTranscript(msg.outputTranscript);
          }
          if (msg.interrupted) {
            this.clearScheduledPlayback();
            callbacks.onModelSpeaking(false);
          }
          if (msg.audio) {
            this.schedulePcm24k(msg.audio, callbacks.onModelSpeaking);
          }
          if (msg.turnComplete) {
            callbacks.onTurnComplete?.();
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        clearTimeout(connectTimer);
        if (this.connectSeq !== mySeq) return;
        hadError = true;
        this.cleanupAudioOnly();
        callbacks.onError('Could not maintain real-time voice connection.');
        callbacks.onStatus('error');
      };

      ws.onclose = () => {
        clearTimeout(connectTimer);
        if (this.connectSeq !== mySeq) return;
        this.cleanupAudioOnly();
        this.ws = null;
        callbacks.onModelSpeaking(false);
        if (!hadError && !opened) {
          callbacks.onError('Live voice connection closed before opening. Please try again.');
          callbacks.onStatus('error');
        } else if (!hadError) {
          callbacks.onStatus('closed');
        }
      };

      ws.onopen = () => {
        if (this.connectSeq !== mySeq || !this.inputCtx || !this.micStream) return;
        const source = this.inputCtx.createMediaStreamSource(this.micStream);
        const processor = this.inputCtx.createScriptProcessor(4096, 1, 1);
        const silentGain = this.inputCtx.createGain();
        silentGain.gain.value = 0;

        this.sourceNode = source;
        this.processorNode = processor;
        this.silentGainNode = silentGain;

        processor.onaudioprocess = (e) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const channel = e.inputBuffer.getChannelData(0);
          const pcm16 = downsampleTo16k(channel, this.inputCtx?.sampleRate || 16000);
          const base64 = int16ToBase64(pcm16);
          ws.send(JSON.stringify({ audio: base64 }));
        };

        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(this.inputCtx.destination);
      };
    } catch {
      this.disconnect();
      callbacks.onError('Microphone access is needed for real-time voice conversation.');
      callbacks.onStatus('error');
    }
  }

  private cleanupAudioOnly() {
    this.clearScheduledPlayback();
    if (this.processorNode) {
      try {
        this.processorNode.disconnect();
        this.processorNode.onaudioprocess = null;
      } catch {
        // ignore
      }
      this.processorNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.silentGainNode) {
      try {
        this.silentGainNode.disconnect();
      } catch {
        // ignore
      }
      this.silentGainNode = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.inputCtx && this.inputCtx.state !== 'closed') {
      void this.inputCtx.close();
      this.inputCtx = null;
    }
    if (this.outputCtx && this.outputCtx.state !== 'closed') {
      void this.outputCtx.close();
      this.outputCtx = null;
    }
  }

  disconnect() {
    this.connectSeq += 1;
    this.cleanupAudioOnly();
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.onmessage = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}

export const liveVoiceClient = new LiveVoiceClient();
