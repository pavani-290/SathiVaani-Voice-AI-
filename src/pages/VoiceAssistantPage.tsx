import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  FileAudio,
  Globe,
  Loader2,
  PhoneCall,
  PhoneOff,
  Send,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useSathi } from '../context/SathiContext';
import { VoiceMedallion } from '../components/VoiceMedallion';
import { VoiceVisualizer } from '../components/voice/VoiceVisualizer';
import { SpeechControlsBar } from '../components/SpeechControlsBar';
import { liveVoiceClient } from '../services/liveVoiceClient';
import { speechService } from '../services/speechService';

export const VoiceAssistantPage: React.FC = () => {
  const {
    prefs,
    language,
    ui,
    bills,
    routes,
    setActivePage,
    voiceState,
    liveTranscript,
    setLiveTranscript,
    voiceError,
    setVoiceError,
    conversation,
    clearConversation,
    startListening,
    stopListening,
    stopSpeech,
    sendToAssistant,
    speakText,
  } = useSathi();

  const [manualInput, setManualInput] = useState('');
  const [confirmMode, setConfirmMode] = useState(false);

  // Real-time Live API (gemini-3.8-live) conversation state
  const [liveStatus, setLiveStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [liveModelSpeaking, setLiveModelSpeaking] = useState(false);
  const [liveStream, setLiveStream] = useState<MediaStream | null>(null);
  const [liveCaptions, setLiveCaptions] = useState<Array<{ id: string; role: 'user' | 'assistant'; text: string }>>([]);
  const liveUserBufferRef = useRef('');
  const liveAssistantBufferRef = useRef('');

  // Explicit Gemini 3.5 Transcribe audio recording state
  const [transcribePhase, setTranscribePhase] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [transcribeStream, setTranscribeStream] = useState<MediaStream | null>(null);

  useEffect(() => {
    return () => {
      liveVoiceClient.disconnect();
      speechService.stopListening();
    };
  }, []);

  const handleMicPress = () => {
    if (liveStatus === 'connected' || liveStatus === 'connecting') {
      endLiveConversation();
      return;
    }
    if (voiceState === 'listening') {
      stopListening();
    } else {
      startListening((finalText) => {
        setManualInput(finalText);
        setConfirmMode(true);
      });
    }
  };

  const toggleLiveConversation = async () => {
    if (liveStatus === 'connected' || liveStatus === 'connecting') {
      endLiveConversation();
      return;
    }

    stopListening();
    stopSpeech();
    setVoiceError('');
    setLiveCaptions([]);
    liveUserBufferRef.current = '';
    liveAssistantBufferRef.current = '';

    const dueBillsSummary = bills
      .filter((b) => b.status !== 'paid')
      .map((b) => `${b.title}: ₹${b.amount} (${b.daysLeftLabel})`)
      .join('; ');
    const routesSummary = routes
      .filter((r) => r.saved)
      .map((r) => `${r.origin} to ${r.destination} via ${r.modeSummary} (${r.durationLabel}, ${r.fareLabel})`)
      .join('; ');

    await liveVoiceClient.connect({
      languageName: language.englishName,
      nativeName: language.nativeName,
      contextSummary: `Bills: ${dueBillsSummary}. Saved routes: ${routesSummary}`,
      echoCancellation: prefs.echoCancellation,
      noiseSuppression: prefs.noiseSuppression,
      callbacks: {
        onStatus: (status) => {
          if (status === 'connecting') {
            setLiveStatus('connecting');
          } else if (status === 'connected') {
            setLiveStatus('connected');
            setLiveStream(liveVoiceClient.getMicStream());
          } else if (status === 'closed') {
            setLiveStatus('idle');
            setLiveStream(null);
            setLiveModelSpeaking(false);
          } else if (status === 'error') {
            setLiveStatus('error');
            setLiveStream(null);
            setLiveModelSpeaking(false);
          }
        },
        onInputTranscript: (chunk) => {
          liveUserBufferRef.current = `${liveUserBufferRef.current} ${chunk}`.trim();
          const textNow = liveUserBufferRef.current;
          setLiveCaptions((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.role === 'user') {
              return [...prev.slice(0, -1), { ...last, text: textNow }];
            }
            liveAssistantBufferRef.current = '';
            return [...prev, { id: `lu-${Date.now()}`, role: 'user', text: textNow }];
          });
        },
        onOutputTranscript: (chunk) => {
          liveAssistantBufferRef.current = `${liveAssistantBufferRef.current} ${chunk}`.trim();
          const textNow = liveAssistantBufferRef.current;
          setLiveCaptions((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.role === 'assistant') {
              return [...prev.slice(0, -1), { ...last, text: textNow }];
            }
            liveUserBufferRef.current = '';
            return [...prev, { id: `la-${Date.now()}`, role: 'assistant', text: textNow }];
          });
        },
        onModelSpeaking: (speaking) => {
          setLiveModelSpeaking(speaking);
        },
        onError: (msg) => {
          setVoiceError(msg);
        },
      },
    });
  };

  const endLiveConversation = () => {
    liveVoiceClient.disconnect();
    setLiveStatus('idle');
    setLiveStream(null);
    setLiveModelSpeaking(false);
  };

  const handleAudioTranscribePress = async () => {
    if (transcribePhase === 'recording') {
      speechService.stopAudioTranscription();
      return;
    }
    if (transcribePhase === 'transcribing') return;

    if (liveStatus === 'connected' || liveStatus === 'connecting') {
      endLiveConversation();
    }

    setVoiceError('');
    await speechService.startAudioTranscription({
      languageName: language.englishName,
      echoCancellation: prefs.echoCancellation,
      noiseSuppression: prefs.noiseSuppression,
      onReady: (stream) => {
        setTranscribeStream(stream);
        setTranscribePhase('recording');
      },
      onTranscribing: () => {
        setTranscribeStream(null);
        setTranscribePhase('transcribing');
      },
      onTranscribed: (transcript) => {
        setTranscribePhase('idle');
        setManualInput(transcript);
        setLiveTranscript(transcript);
        setConfirmMode(true);
      },
      onError: (msg) => {
        setTranscribeStream(null);
        setTranscribePhase('idle');
        setVoiceError(msg);
      },
    });
  };

  const handleSend = (e?: React.FormEvent) => {
    e?.preventDefault();
    const toSend = manualInput.trim();
    if (!toSend) return;
    setManualInput('');
    setLiveTranscript('');
    setConfirmMode(false);
    void sendToAssistant(toSend);
  };

  const handleActionNavigation = (actionType?: string, targetId?: string) => {
    if (actionType === 'open_bill_pay' || actionType === 'navigate_bills') {
      setActivePage('bills', targetId || 'bill-electricity-nov');
    } else if (actionType === 'navigate_messages') {
      setActivePage('messages', targetId);
    } else if (actionType === 'navigate_travel') {
      setActivePage('travel', targetId);
    } else if (actionType === 'navigate_notifications') {
      setActivePage('notifications');
    } else if (actionType === 'navigate_settings') {
      setActivePage('settings');
    }
  };

  const isLiveActive = liveStatus === 'connected';
  const effectiveMedallionState =
    liveStatus === 'connecting'
      ? 'processing'
      : isLiveActive
        ? liveModelSpeaking
          ? 'responding'
          : 'listening'
        : transcribePhase === 'recording'
          ? 'listening'
          : transcribePhase === 'transcribing'
            ? 'processing'
            : voiceState;

  const statusText =
    liveStatus === 'connecting'
      ? 'Connecting real-time voice conversation...'
      : isLiveActive
        ? liveModelSpeaking
          ? `SathiVaani is speaking in ${language.nativeName}...`
          : `Live conversation active — speak naturally in ${language.nativeName}`
        : transcribePhase === 'recording'
          ? 'Recording audio for transcription — tap Stop when done'
          : transcribePhase === 'transcribing'
            ? 'Transcribing your audio...'
            : voiceState === 'listening'
              ? ui.listening
              : voiceState === 'processing'
                ? ui.processing
                : voiceState === 'responding'
                  ? ui.responding
                  : voiceState === 'completed'
                    ? ui.completed
                    : voiceState === 'error'
                      ? voiceError || 'Could not understand. Please try again.'
                      : ui.readyPrompt;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Top voice studio bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            endLiveConversation();
            setActivePage('home');
          }}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Exit Voice Screen</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActivePage('settings')}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--sv-sage-soft)] border border-[var(--sv-green)]/30 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Globe className="w-4 h-4 text-[var(--sv-green)]" aria-hidden="true" />
            <span>
              {language.nativeName} ({language.englishName})
            </span>
          </button>
          {(conversation.length > 0 || liveCaptions.length > 0) && (
            <button
              type="button"
              onClick={() => {
                clearConversation();
                setLiveCaptions([]);
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] text-sm font-semibold text-[var(--sv-ink-muted)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* Central Voice Interaction Stage */}
      <section className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-6 sm:p-10 flex flex-col items-center text-center space-y-6">
        <VoiceMedallion
          state={effectiveMedallionState}
          size="lg"
          onPress={handleMicPress}
          label={statusText}
        />

        <VoiceVisualizer
          isActive={
            voiceState === 'listening' ||
            isLiveActive ||
            transcribePhase === 'recording'
          }
          stream={liveStream || transcribeStream}
          variant="combined"
          echoCancellation={prefs.echoCancellation}
          noiseSuppression={prefs.noiseSuppression}
          reducedMotion={prefs.reducedMotion}
          caption={
            isLiveActive
              ? 'Live Two-Way Voice Stream'
              : transcribePhase === 'recording'
                ? 'Recording Audio for Transcription'
                : 'Live Voice Input'
          }
        />

        <div className="space-y-2 max-w-xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold" aria-live="polite">
            {statusText}
          </h1>
          {voiceError && (
            <p role="alert" className="text-sm font-medium text-[var(--sv-danger)]">
              {voiceError}
            </p>
          )}
          {liveTranscript && !confirmMode && (
            <p className="text-lg text-[var(--sv-ink-muted)]">“{liveTranscript}”</p>
          )}
        </div>

        {/* Dedicated Live Conversation & Audio Transcription Actions */}
        <div className="flex flex-wrap items-center justify-center gap-3 w-full max-w-2xl">
          <button
            type="button"
            onClick={() => void toggleLiveConversation()}
            className={`min-h-[48px] px-5 py-3 rounded-xl font-semibold text-sm sm:text-base inline-flex items-center gap-2 cursor-pointer transition-colors ${
              isLiveActive || liveStatus === 'connecting'
                ? 'bg-[var(--sv-danger)] text-white'
                : 'bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white'
            }`}
          >
            {liveStatus === 'connecting' ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                <span>Connecting Live Voice...</span>
              </>
            ) : isLiveActive ? (
              <>
                <PhoneOff className="w-5 h-5" aria-hidden="true" />
                <span>End Live Conversation</span>
              </>
            ) : (
              <>
                <PhoneCall className="w-5 h-5" aria-hidden="true" />
                <span>Start Live Voice Conversation</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={transcribePhase === 'transcribing'}
            onClick={() => void handleAudioTranscribePress()}
            className={`min-h-[48px] px-5 py-3 rounded-xl border font-semibold text-sm sm:text-base inline-flex items-center gap-2 cursor-pointer ${
              transcribePhase === 'recording'
                ? 'bg-[var(--sv-terracotta)] text-white border-[var(--sv-terracotta)]'
                : 'bg-[var(--sv-peach-soft)] border-[var(--sv-terracotta)]/35 text-[var(--sv-ink)]'
            }`}
          >
            {transcribePhase === 'recording' ? (
              <>
                <Square className="w-4 h-4" aria-hidden="true" />
                <span>Stop & Transcribe Audio</span>
              </>
            ) : transcribePhase === 'transcribing' ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Transcribing...</span>
              </>
            ) : (
              <>
                <FileAudio className="w-5 h-5 text-[var(--sv-terracotta)]" aria-hidden="true" />
                <span>Record & Transcribe Audio</span>
              </>
            )}
          </button>
        </div>

        {/* Confirm or edit recognized / transcribed speech before sending */}
        {confirmMode && manualInput && (
          <div className="w-full max-w-xl p-4 rounded-2xl bg-[var(--sv-peach-soft)] border border-[var(--sv-terracotta)]/30 text-start space-y-3">
            <p className="text-sm font-semibold text-[var(--sv-terracotta)]">
              Transcribed speech — edit if needed, or tap Confirm & Ask:
            </p>
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              aria-label="Edit transcribed speech"
              className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] text-base"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleSend()}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[var(--sv-green)] text-white font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>Confirm & Ask</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmMode(false);
                  setManualInput('');
                  setLiveTranscript('');
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] text-sm font-semibold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Playback Controls */}
        <div className="w-full max-w-2xl">
          <SpeechControlsBar />
        </div>

        {/* Text Input Fallback */}
        <form onSubmit={handleSend} className="w-full max-w-2xl flex flex-col sm:flex-row gap-2.5">
          <label htmlFor="voice-page-input" className="sr-only">
            Type your message to SathiVaani
          </label>
          <input
            id="voice-page-input"
            type="text"
            value={manualInput}
            onChange={(e) => {
              setManualInput(e.target.value);
              setConfirmMode(false);
            }}
            placeholder={ui.typeFallbackPlaceholder}
            className="flex-1 min-h-[50px] px-4 py-3 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] text-base"
          />
          <button
            type="submit"
            className="min-h-[50px] px-6 py-3 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-base inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            <span>{ui.send}</span>
          </button>
        </form>
      </section>

      {/* Real-Time Live Voice Captions */}
      {liveCaptions.length > 0 && (
        <section aria-label="Live voice transcript" className="space-y-3">
          <h2 className="font-display text-lg font-bold">Live Conversation Transcript</h2>
          <div className="space-y-2.5">
            {liveCaptions.map((cap) => (
              <div
                key={cap.id}
                className={`p-4 rounded-2xl border ${
                  cap.role === 'user'
                    ? 'bg-[var(--sv-surface)] border-[var(--sv-border)] ms-4 sm:ms-12'
                    : 'bg-[var(--sv-sage-soft)] border-[var(--sv-green)]/30 me-4 sm:me-12'
                }`}
              >
                <p className="text-xs font-bold text-[var(--sv-ink-muted)] mb-1">
                  {cap.role === 'user' ? 'You (Live)' : 'SathiVaani (Live)'}
                </p>
                <p className="text-base sm:text-lg leading-relaxed">{cap.text}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Standard Conversation Transcript */}
      <section aria-label="Conversation history" className="space-y-3">
        {conversation.length === 0 && liveCaptions.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[var(--sv-surface)] border border-[var(--sv-border)] space-y-3">
            <p className="font-semibold text-base">Try asking SathiVaani:</p>
            <div className="flex flex-wrap gap-2.5">
              {[
                'Why is my electricity bill so high?',
                'Help me pay my electricity bill',
                'How can I go to the railway station?',
                'Is a message asking for KYC update safe?',
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendToAssistant(prompt)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] hover:border-[var(--sv-green)] text-sm font-medium text-start cursor-pointer"
                >
                  “{prompt}”
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {conversation.map((turn) => (
              <div
                key={turn.id}
                className={`p-5 rounded-2xl border ${
                  turn.role === 'user'
                    ? 'bg-[var(--sv-surface)] border-[var(--sv-border)] ms-4 sm:ms-12'
                    : 'bg-[var(--sv-sage-soft)] border-[var(--sv-green)]/30 me-4 sm:me-12'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-bold text-[var(--sv-ink-muted)]">
                    {turn.role === 'user' ? 'You' : 'SathiVaani'} · {turn.timestamp}
                  </span>
                  {turn.role === 'assistant' && (
                    <button
                      type="button"
                      onClick={() => void speakText(turn.text)}
                      className="min-h-[36px] px-3 py-1 rounded-lg bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-[var(--sv-green)]" aria-hidden="true" />
                      <span>{ui.readAloud}</span>
                    </button>
                  )}
                </div>
                <p className="text-base sm:text-lg leading-relaxed">{turn.text}</p>

                {turn.role === 'assistant' &&
                  turn.actionType &&
                  turn.actionType !== 'none' && (
                    <div className="mt-3 pt-3 border-t border-[var(--sv-border)]">
                      <button
                        type="button"
                        onClick={() => handleActionNavigation(turn.actionType, turn.targetId)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--sv-green)] text-white font-semibold text-sm cursor-pointer"
                      >
                        {turn.actionType === 'open_bill_pay'
                          ? 'Open Bill & Demo Payment'
                          : turn.actionType === 'navigate_travel'
                            ? 'Open Travel Directions'
                            : turn.actionType === 'navigate_messages'
                              ? 'Open Message Saathi'
                              : 'Open Suggested Screen'}
                      </button>
                    </div>
                  )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
