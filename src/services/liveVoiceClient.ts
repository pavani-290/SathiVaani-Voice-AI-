export interface LiveVoiceCallbacks {
  onStatus: (status: 'connecting' | 'connected' | 'closed' | 'error') => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onModelSpeaking: (speaking: boolean) => void;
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

export class LiveVoiceClient {
  private ws: WebSocket | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();

  getMicStream(): MediaStream | null {
    return this.micStream;
  }

  private clearScheduledPlayback() {
    for (const src of this.activeSources) {
      try {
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
    if (!this.outputCtx) return;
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
    const {
      languageName,
      nativeName,
      contextSummary = '',
      echoCancellation = true,
      noiseSuppression = true,
      callbacks,
    } = options;

    callbacks.onStatus('connecting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation,
          noiseSuppression,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      this.micStream = stream;

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.inputCtx = new AudioCtx({ sampleRate: 16000 });
      this.outputCtx = new AudioCtx({ sampleRate: 24000 });
      if (this.inputCtx.state === 'suspended') await this.inputCtx.resume();
      if (this.outputCtx.state === 'suspended') await this.outputCtx.resume();
      this.nextStartTime = this.outputCtx.currentTime;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams({
        name: languageName,
        native: nativeName,
        ctx: contextSummary.slice(0, 1000),
      });
      const ws = new WebSocket(`${proto}//${window.location.host}/live?${params.toString()}`);
      this.ws = ws;

      ws.onmessage = (event) => {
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
            callbacks.onError(msg.error);
            callbacks.onStatus('error');
            return;
          }
          if (msg.ready) {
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
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        callbacks.onError('Could not maintain real-time voice connection.');
        callbacks.onStatus('error');
      };

      ws.onclose = () => {
        callbacks.onModelSpeaking(false);
        callbacks.onStatus('closed');
      };

      ws.onopen = () => {
        if (!this.inputCtx || !this.micStream) return;
        const source = this.inputCtx.createMediaStreamSource(this.micStream);
        const processor = this.inputCtx.createScriptProcessor(4096, 1, 1);
        this.sourceNode = source;
        this.processorNode = processor;

        // Route through silent gain so mic audio isn't echoed back to local speakers
        const silentGain = this.inputCtx.createGain();
        silentGain.gain.value = 0;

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

  disconnect() {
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
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}

export const liveVoiceClient = new LiveVoiceClient();
