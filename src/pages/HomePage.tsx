import React, { useState } from 'react';
import {
  ArrowRight,
  Bell,
  Bus,
  MessageSquareText,
  Mic,
  Receipt,
  Send,
  Volume2,
} from 'lucide-react';
import { useSathi } from '../context/SathiContext';
import { VoiceMedallion } from '../components/VoiceMedallion';
import { VoiceVisualizer } from '../components/voice/VoiceVisualizer';
import { SpeechControlsBar } from '../components/SpeechControlsBar';

export const HomePage: React.FC = () => {
  const {
    prefs,
    language,
    ui,
    setActivePage,
    bills,
    routes,
    notifications,
    voiceState,
    liveTranscript,
    voiceError,
    conversation,
    startListening,
    stopListening,
    sendToAssistant,
    speakLocalized,
  } = useSathi();

  const [typedQuery, setTypedQuery] = useState('');

  const dueBills = bills.filter((b) => b.status === 'due_soon' || b.status === 'overdue');
  const activeReminders = notifications.filter((n) => !n.dismissed).slice(0, 3);
  const savedRoutes = routes.filter((r) => r.saved);
  const latestReply = [...conversation].reverse().find((c) => c.role === 'assistant');

  const proactiveBriefing =
    dueBills.length > 0
      ? `Your ${dueBills[0].title} of ₹${dueBills[0].amount} is ${dueBills[0].daysLeftLabel.toLowerCase()}. You also saved your ${savedRoutes[0]?.destination || prefs.preferredDestination} journey. Would you like to review either of them?`
      : `All your demo bills are up to date. Tap Speak anytime for help with SMS messages or public transport.`;

  const handleVoicePress = () => {
    if (voiceState === 'listening') {
      stopListening();
    } else {
      startListening();
    }
  };

  const handleQuickTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedQuery.trim()) return;
    const text = typedQuery.trim();
    setTypedQuery('');
    void sendToAssistant(text);
  };

  const stateHint =
    voiceState === 'listening'
      ? ui.listening
      : voiceState === 'processing'
        ? ui.processing
        : voiceState === 'responding'
          ? ui.responding
          : voiceState === 'error'
            ? voiceError
            : ui.tapToSpeak;

  return (
    <div className="space-y-8">
      {/* Greeting & Proactive Companion Strip */}
      <section className="rounded-3xl bg-[var(--sv-surface)] border border-[var(--sv-border)] p-5 sm:p-7 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <p className="text-sm font-medium text-[var(--sv-ink-muted)]">
              {language.nativeName} ({language.englishName}) · {ui.demoNotice}
            </p>
            {prefs.dailyGreetingEnabled && (
              <h1 className="font-display text-2xl sm:text-3xl font-bold leading-snug">
                {language.greeting}
              </h1>
            )}
            {prefs.proactiveSuggestions && (
              <p className="text-base sm:text-lg text-[var(--sv-ink)] leading-relaxed">
                {dueBills.length > 0
                  ? `Reminder: Your ${dueBills[0].title} of ₹${dueBills[0].amount} is ${dueBills[0].daysLeftLabel.toLowerCase()}. Your ${savedRoutes[0]?.destination || 'Railway Station'} route is also ready.`
                  : 'Your upcoming bills and saved routes are organized here.'}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => void speakLocalized(`${language.greeting} ${proactiveBriefing}`)}
            className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[var(--sv-sage-soft)] border border-[var(--sv-green)]/35 text-[var(--sv-ink)] font-semibold text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Volume2 className="w-5 h-5 text-[var(--sv-green)]" aria-hidden="true" />
            <span>Hear Today’s Summary</span>
          </button>
        </div>
      </section>

      {/* Hero Focal Point: Central Voice Assistant */}
      <section
        aria-labelledby="speak-section-heading"
        className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-6 sm:p-10 shadow-sm"
      >
        <div className="max-w-2xl mx-auto flex flex-col items-center text-center space-y-5">
          <h2 id="speak-section-heading" className="font-display text-2xl sm:text-3xl font-bold">
            {ui.speakHeading}
          </h2>

          <VoiceMedallion
            state={voiceState}
            size="lg"
            onPress={handleVoicePress}
            label={stateHint}
          />

          <VoiceVisualizer
            isActive={voiceState === 'listening'}
            variant="combined"
            echoCancellation={prefs.echoCancellation}
            noiseSuppression={prefs.noiseSuppression}
            reducedMotion={prefs.reducedMotion}
          />

          <div className="space-y-1.5 min-h-[3.25rem]">
            <p className="text-lg font-semibold text-[var(--sv-ink)]" aria-live="polite">
              {stateHint}
            </p>
            {liveTranscript && (
              <p className="text-base text-[var(--sv-ink-muted)]">
                “{liveTranscript}”
              </p>
            )}
          </div>

          {latestReply && (
            <div className="w-full text-start p-5 rounded-2xl bg-[var(--sv-sage-soft)] border border-[var(--sv-green)]/30 space-y-3">
              <p className="text-sm font-semibold text-[var(--sv-green)]">SathiVaani answered</p>
              <p className="text-lg leading-relaxed text-[var(--sv-ink)]">{latestReply.text}</p>
              <SpeechControlsBar textToSpeak={latestReply.text} />
            </div>
          )}

          {/* Simple fallback text box + link to full voice studio */}
          <form onSubmit={handleQuickTextSubmit} className="w-full flex flex-col sm:flex-row gap-2.5">
            <label htmlFor="home-voice-fallback" className="sr-only">
              Type a question for SathiVaani
            </label>
            <input
              id="home-voice-fallback"
              type="text"
              value={typedQuery}
              onChange={(e) => setTypedQuery(e.target.value)}
              placeholder={ui.typeFallbackPlaceholder}
              className="flex-1 min-h-[48px] px-4 py-3 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] text-base text-[var(--sv-ink)]"
            />
            <button
              type="submit"
              className="min-h-[48px] px-5 py-3 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-base inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>{ui.send}</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {[
              'When is my electricity bill due?',
              'How can I reach the railway station?',
              'Help me check a bank SMS',
            ].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => void sendToAssistant(sample)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[var(--sv-surface)] hover:bg-[var(--sv-sage-soft)] border border-[var(--sv-border)] text-sm font-medium text-[var(--sv-ink)] cursor-pointer"
              >
                “{sample}”
              </button>
            ))}
            <button
              type="button"
              onClick={() => setActivePage('voice')}
              className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold text-[var(--sv-green)] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Full Voice Screen</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* 4 Large Quick Actions */}
      <section aria-labelledby="quick-actions-heading" className="space-y-4">
        <h2 id="quick-actions-heading" className="font-display text-xl sm:text-2xl font-bold">
          Quick Actions
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              page: 'voice' as const,
              title: ui.quickAsk,
              desc: 'Open full-screen voice conversation',
              icon: <Mic className="w-6 h-6 text-[var(--sv-green)]" aria-hidden="true" />,
              bg: 'bg-[var(--sv-sage-soft)]',
            },
            {
              page: 'messages' as const,
              title: ui.quickSms,
              desc: 'Check a bank or KYC SMS safely',
              icon: <MessageSquareText className="w-6 h-6 text-[var(--sv-terracotta)]" aria-hidden="true" />,
              bg: 'bg-[var(--sv-peach-soft)]',
            },
            {
              page: 'bills' as const,
              title: ui.quickBill,
              desc: 'Review due dates & demo payment',
              icon: <Receipt className="w-6 h-6 text-[var(--sv-green)]" aria-hidden="true" />,
              bg: 'bg-[var(--sv-sage-soft)]',
            },
            {
              page: 'travel' as const,
              title: ui.quickTravel,
              desc: 'Step-by-step bus & train routes',
              icon: <Bus className="w-6 h-6 text-[var(--sv-terracotta)]" aria-hidden="true" />,
              bg: 'bg-[var(--sv-peach-soft)]',
            },
          ].map((item) => (
            <button
              key={item.page}
              type="button"
              onClick={() => setActivePage(item.page)}
              className="min-h-[108px] p-5 rounded-2xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] hover:border-[var(--sv-green)] text-start flex items-start gap-4 transition-colors cursor-pointer"
            >
              <span className={`w-12 h-12 rounded-xl ${item.bg} flex items-center justify-center shrink-0`}>
                {item.icon}
              </span>
              <div className="space-y-1">
                <p className="font-display text-lg font-bold">{item.title}</p>
                <p className="text-sm text-[var(--sv-ink-muted)]">{item.desc}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Secondary Dashboard Cards (Hidden in Simplified Mode for maximum clarity) */}
      {!prefs.simplifiedMode && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Today's Reminders & Upcoming Bills */}
          <section className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-6 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-xl font-bold flex items-center gap-2">
                <Bell className="w-5 h-5 text-[var(--sv-terracotta)]" aria-hidden="true" />
                <span>{ui.todaysReminders}</span>
              </h2>
              <button
                type="button"
                onClick={() => setActivePage('notifications')}
                className="text-sm font-semibold text-[var(--sv-green)] hover:underline min-h-[40px] px-2 cursor-pointer"
              >
                See all
              </button>
            </div>

            <div className="divide-y divide-[var(--sv-border)]">
              {activeReminders.map((rem) => (
                <button
                  key={rem.id}
                  type="button"
                  onClick={() => setActivePage(rem.targetPage, rem.targetId)}
                  className="w-full py-3.5 text-start flex items-center justify-between gap-4 hover:bg-[var(--sv-surface)]/70 rounded-xl px-2 transition-colors cursor-pointer"
                >
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-[var(--sv-terracotta)]">
                      {rem.priority === 'urgent'
                        ? 'Urgent'
                        : rem.priority === 'upcoming'
                          ? 'Upcoming'
                          : 'Information'}
                      {' · '}
                      {rem.timeLabel}
                    </p>
                    <p className="font-semibold text-base">{rem.title}</p>
                  </div>
                  <ArrowRight className="w-5 h-5 text-[var(--sv-ink-muted)] shrink-0" aria-hidden="true" />
                </button>
              ))}
            </div>

            <div className="pt-2 border-t border-[var(--sv-border)] flex items-center justify-between gap-4">
              <div>
                <p className="text-sm text-[var(--sv-ink-muted)]">{ui.upcomingBills}</p>
                <p className="font-semibold text-base tabular-nums">
                  {bills.filter((b) => b.status !== 'paid').length} bills need attention
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActivePage('bills')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--sv-sage-soft)] text-[var(--sv-ink)] font-semibold text-sm cursor-pointer"
              >
                Open Bills
              </button>
            </div>
          </section>

          {/* Saved Journeys & Recent Messages */}
          <section className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-6 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-xl font-bold flex items-center gap-2">
                <Bus className="w-5 h-5 text-[var(--sv-green)]" aria-hidden="true" />
                <span>{ui.savedJourneys}</span>
              </h2>
              <button
                type="button"
                onClick={() => setActivePage('travel')}
                className="text-sm font-semibold text-[var(--sv-green)] hover:underline min-h-[40px] px-2 cursor-pointer"
              >
                Plan route
              </button>
            </div>

            <div className="divide-y divide-[var(--sv-border)]">
              {savedRoutes.map((route) => (
                <button
                  key={route.id}
                  type="button"
                  onClick={() => setActivePage('travel', route.id)}
                  className="w-full py-3.5 text-start flex items-center justify-between gap-4 hover:bg-[var(--sv-surface)]/70 rounded-xl px-2 transition-colors cursor-pointer"
                >
                  <div className="space-y-1">
                    <p className="font-semibold text-base">
                      {route.origin} → {route.destination}
                    </p>
                    <p className="text-sm text-[var(--sv-ink-muted)] tabular-nums">
                      {route.modeSummary} · {route.durationLabel} · {route.fareLabel}
                    </p>
                  </div>
                  <ArrowRight className="w-5 h-5 text-[var(--sv-ink-muted)] shrink-0" aria-hidden="true" />
                </button>
              ))}
            </div>

            <div className="pt-2 border-t border-[var(--sv-border)] flex items-center justify-between gap-4">
              <div>
                <p className="text-sm text-[var(--sv-ink-muted)]">{ui.recentMessages}</p>
                <p className="font-semibold text-base">
                  10 sample SMS messages ready to explain
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActivePage('messages')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--sv-peach-soft)] text-[var(--sv-ink)] font-semibold text-sm cursor-pointer"
              >
                Check SMS
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
