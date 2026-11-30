import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Eraser,
  Info,
  Loader2,
  Mic,
  ShieldAlert,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import { SAMPLE_MESSAGES } from '../data/demoData';
import { useSathi } from '../context/SathiContext';
import { MessageAnalysis, RiskLevel, SampleMessage } from '../types/sathivaani';
import { SpeechControlsBar } from '../components/SpeechControlsBar';

function getRiskVisuals(level: RiskLevel) {
  switch (level) {
    case 'suspicious':
      return {
        label: 'Potentially Suspicious (Assessment)',
        icon: <ShieldAlert className="w-6 h-6" aria-hidden="true" />,
        boxCls: 'bg-[var(--sv-danger-bg)] border-[var(--sv-danger)] text-[var(--sv-danger)]',
      };
    case 'caution':
      return {
        label: 'Caution Recommended (Assessment)',
        icon: <AlertTriangle className="w-6 h-6" aria-hidden="true" />,
        boxCls: 'bg-[var(--sv-warn-bg)] border-[var(--sv-warn)] text-[var(--sv-warn)]',
      };
    default:
      return {
        label: 'Information Only (Assessment)',
        icon: <Info className="w-6 h-6" aria-hidden="true" />,
        boxCls: 'bg-[var(--sv-sage-soft)] border-[var(--sv-green)] text-[var(--sv-green)]',
      };
  }
}

export const MessagesPage: React.FC = () => {
  const {
    focusedItemId,
    language,
    ui,
    speakText,
    speakLocalized,
    startListening,
    stopListening,
    voiceState,
  } = useSathi();

  const [smsText, setSmsText] = useState('');
  const [voiceQuestion, setVoiceQuestion] = useState('');
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<MessageAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const analyzeSms = async (textToAnalyze: string, question?: string) => {
    const clean = textToAnalyze.trim();
    if (!clean) {
      setErrorMsg('Please paste an SMS or pick a sample message first.');
      return;
    }
    setLoading(true);
    setErrorMsg('');

    try {
      const resp = await fetch('/api/messages/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          smsText: clean,
          question: question || '',
          languageName: language.englishName,
          nativeName: language.nativeName,
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as Partial<MessageAnalysis> & {
        error?: string;
      };
      if (!resp.ok || !data.meaning) {
        throw new Error(data.error || 'Could not explain this message right now.');
      }

      const result: MessageAnalysis = {
        meaning: data.meaning || '',
        amountInvolved: data.amountInvolved || 'Not applicable',
        whatHappened: data.whatHappened || '',
        actionRequired: data.actionRequired || '',
        suspiciousCheck: data.suspiciousCheck || '',
        nextSteps: data.nextSteps || '',
        riskLevel:
          data.riskLevel === 'suspicious' || data.riskLevel === 'caution' || data.riskLevel === 'info'
            ? data.riskLevel
            : 'caution',
        summaryForSpeech: data.summaryForSpeech || data.meaning || '',
      };

      setAnalysis(result);
      void speakText(result.summaryForSpeech);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to analyze message.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectSample = (sample: SampleMessage) => {
    setSelectedSampleId(sample.id);
    setSmsText(sample.text);
    setVoiceQuestion('');
    void analyzeSms(sample.text);
  };

  useEffect(() => {
    if (focusedItemId) {
      const found = SAMPLE_MESSAGES.find((m) => m.id === focusedItemId);
      if (found) {
        setSelectedSampleId(found.id);
        setSmsText(found.text);
        void analyzeSms(found.text);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedItemId]);

  const handleClear = () => {
    setSmsText('');
    setVoiceQuestion('');
    setSelectedSampleId(null);
    setAnalysis(null);
    setErrorMsg('');
  };

  const riskUi = analysis ? getRiskVisuals(analysis.riskLevel) : null;

  return (
    <div className="space-y-6">
      {/* Header + Strict Safety Notice */}
      <section className="rounded-3xl bg-[var(--sv-surface)] border border-[var(--sv-border)] p-5 sm:p-7 space-y-3">
        <p className="text-sm font-medium text-[var(--sv-ink-muted)]">
          Message Saathi · Simple SMS Explanation & Fraud-Awareness Check
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold">{ui.messageSaathiTitle}</h1>
        <p className="text-base text-[var(--sv-ink-muted)] leading-relaxed">
          Paste any confusing bank, UPI, or bill SMS, or click a sample message below for an instant
          plain-language explanation.
        </p>
        <div className="p-3.5 rounded-2xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[var(--sv-green)] shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-sm text-[var(--sv-ink)]">
            <strong>Safety promise:</strong> SathiVaani never asks for your OTP, PIN, CVV, or bank
            password, never clicks links, and provides risk guidance as an assessment—not a guarantee.
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: SMS Input + Sample Library */}
        <div className="lg:col-span-5 space-y-5">
          <section className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="sms-paste-box" className="font-display text-lg font-bold">
                Paste or Edit Message
              </label>
              <button
                type="button"
                onClick={handleClear}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            </div>

            <textarea
              id="sms-paste-box"
              rows={4}
              value={smsText}
              onChange={(e) => {
                setSmsText(e.target.value);
                setSelectedSampleId(null);
              }}
              placeholder="Paste an SMS here (do not enter personal PINs or passwords)..."
              className="w-full p-3.5 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] text-base leading-relaxed"
            />

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={loading}
                onClick={() => void analyzeSms(smsText, voiceQuestion)}
                className="flex-1 min-h-[48px] px-5 py-3 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-base inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                    <span>Explaining...</span>
                  </>
                ) : (
                  <span>Explain This Message</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (voiceState === 'listening') {
                    stopListening();
                  } else {
                    startListening((spoken) => {
                      setVoiceQuestion(spoken);
                      if (smsText.trim()) {
                        void analyzeSms(smsText, spoken);
                      }
                    });
                  }
                }}
                className="min-h-[48px] px-4 py-3 rounded-xl bg-[var(--sv-peach-soft)] border border-[var(--sv-terracotta)]/30 font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
              >
                <Mic className="w-4 h-4 text-[var(--sv-terracotta)]" aria-hidden="true" />
                <span>{voiceState === 'listening' ? 'Tap to Finish' : 'Ask by Voice'}</span>
              </button>
            </div>

            {smsText.trim() && (
              <button
                type="button"
                onClick={() => void speakLocalized(smsText)}
                className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Volume2 className="w-4 h-4 text-[var(--sv-green)]" aria-hidden="true" />
                <span>Read Original SMS Aloud</span>
              </button>
            )}
          </section>

          {/* 10 Sample Messages Library */}
          <section className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-5 space-y-3">
            <h2 className="font-display text-lg font-bold">Sample Message Library (Tap One)</h2>
            <div className="space-y-2 max-h-[420px] overflow-y-auto pe-1">
              {SAMPLE_MESSAGES.map((sample) => {
                const active = selectedSampleId === sample.id;
                return (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => handleSelectSample(sample)}
                    className={`w-full p-3.5 rounded-2xl border text-start transition-colors cursor-pointer space-y-1 ${
                      active
                        ? 'bg-[var(--sv-sage-soft)] border-2 border-[var(--sv-green)]'
                        : 'bg-[var(--sv-surface)]/70 border-[var(--sv-border)] hover:bg-[var(--sv-surface)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm">{sample.title}</span>
                      <span className="text-xs font-semibold text-[var(--sv-ink-muted)]">
                        {sample.category}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--sv-ink-muted)] line-clamp-2">{sample.text}</p>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right: Structured 6-Point Explanation */}
        <div className="lg:col-span-7">
          {errorMsg && (
            <div
              role="alert"
              className="mb-4 p-4 rounded-2xl bg-[var(--sv-danger-bg)] border border-[var(--sv-danger)] text-[var(--sv-danger)] font-medium"
            >
              {errorMsg}
            </div>
          )}

          {!analysis && !loading ? (
            <div className="rounded-3xl bg-[var(--sv-surface)] border border-[var(--sv-border)] p-8 text-center space-y-3">
              <ShieldCheck className="w-12 h-12 mx-auto text-[var(--sv-green)]" aria-hidden="true" />
              <h2 className="font-display text-2xl font-bold">Select or Paste Any SMS</h2>
              <p className="text-base text-[var(--sv-ink-muted)] max-w-md mx-auto">
                Tap any sample message on the left—such as “Suspicious KYC update message” or “UPI
                payment received”—to hear and read a calm 6-step explanation.
              </p>
            </div>
          ) : loading ? (
            <div className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-10 text-center space-y-3">
              <Loader2 className="w-10 h-10 mx-auto animate-spin text-[var(--sv-green)]" aria-hidden="true" />
              <p className="text-lg font-semibold">Reading the message safely...</p>
            </div>
          ) : analysis && riskUi ? (
            <section className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-6 space-y-5">
              {/* Risk Assessment Banner (Color + Icon + Explicit Text) */}
              <div className={`p-4 rounded-2xl border-2 flex items-center gap-3 ${riskUi.boxCls}`}>
                {riskUi.icon}
                <div>
                  <p className="font-display text-lg font-bold">{riskUi.label}</p>
                  <p className="text-xs opacity-90">
                    Automated safety assessment only — never a guarantee of authenticity.
                  </p>
                </div>
              </div>

              <SpeechControlsBar textToSpeak={analysis.summaryForSpeech} />

              <div className="divide-y divide-[var(--sv-border)]">
                {[
                  { num: '1', label: 'What does this message mean?', value: analysis.meaning },
                  { num: '2', label: 'What amount is involved?', value: analysis.amountInvolved },
                  { num: '3', label: 'What happened?', value: analysis.whatHappened },
                  { num: '4', label: 'Is there any action required?', value: analysis.actionRequired },
                  { num: '5', label: 'Is there anything suspicious?', value: analysis.suspiciousCheck },
                  { num: '6', label: 'What should I do next?', value: analysis.nextSteps },
                ].map((row) => (
                  <div key={row.num} className="py-4 first:pt-1 last:pb-1 space-y-1">
                    <p className="text-sm font-bold text-[var(--sv-green)]">
                      {row.num}. {row.label}
                    </p>
                    <p className="text-base sm:text-lg leading-relaxed">{row.value}</p>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
};
