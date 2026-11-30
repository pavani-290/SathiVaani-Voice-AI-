import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Volume2 } from 'lucide-react';
import { useSathi } from '../context/SathiContext';
import { LanguagePicker } from './LanguagePicker';
import { SpeechSpeed } from '../types/sathivaani';

const WELCOME_IMG = '/src/assets/images/sathivaani_welcome_art_1795948547444.jpg';

export const OnboardingFlow: React.FC = () => {
  const { prefs, updatePrefs, language, speakText, speakLocalized, stopSpeech } = useSathi();
  const [step, setStep] = useState(1);
  const [imgFailed, setImgFailed] = useState(false);

  const finishOnboarding = () => {
    stopSpeech();
    updatePrefs({ onboardingComplete: true });
  };

  const toggleInterest = (key: 'bills' | 'messages' | 'travel' | 'reminders') => {
    const exists = prefs.interests.includes(key);
    const next = exists ? prefs.interests.filter((i) => i !== key) : [...prefs.interests, key];
    updatePrefs({ interests: next });
  };

  return (
    <div className="min-h-screen bg-[var(--sv-bg)] text-[var(--sv-ink)] py-6 px-4 sm:px-8 flex flex-col">
      <div className="max-w-4xl w-full mx-auto flex-1 flex flex-col justify-between gap-6">
        {/* Minimal header bar */}
        <header className="flex items-center justify-between gap-4 pb-3 border-b border-[var(--sv-border)]">
          <div className="flex items-center gap-3">
            <span className="font-display text-2xl font-bold text-[var(--sv-green)]">
              SathiVaani
            </span>
            <span className="text-sm text-[var(--sv-ink-muted)] tabular-nums">
              Step {step} of 5
            </span>
          </div>
          <button
            type="button"
            onClick={finishOnboarding}
            className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold text-[var(--sv-ink-muted)] hover:text-[var(--sv-ink)] hover:bg-[var(--sv-surface)] cursor-pointer whitespace-nowrap"
          >
            Skip setup
          </button>
        </header>

        {/* Step body */}
        <main className="flex-1 flex flex-col justify-center">
          {step === 1 && (
            <section className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
              <div className="space-y-5">
                <p className="text-sm font-semibold text-[var(--sv-terracotta)]">
                  Friendly Voice Companion
                </p>
                <h1 className="font-display text-3xl sm:text-4xl font-bold leading-tight">
                  Welcome to SathiVaani. Your daily life, understood through voice.
                </h1>
                <p className="text-lg text-[var(--sv-ink-muted)] leading-relaxed">
                  Speak naturally to understand utility bills, check if an SMS is safe, and find
                  simple public bus or train directions — with large text and calm spoken guidance.
                </p>
                <div className="flex flex-wrap gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      void speakLocalized(
                        'Welcome to SathiVaani. Your daily life, understood through voice. I can help you with bills, SMS messages, and bus or train directions, one simple step at a time.'
                      )
                    }
                    className="min-h-[48px] px-5 py-3 rounded-xl bg-[var(--sv-sage-soft)] border border-[var(--sv-green)]/30 text-[var(--sv-ink)] font-semibold text-base inline-flex items-center gap-2.5 cursor-pointer"
                  >
                    <Volume2 className="w-5 h-5 text-[var(--sv-green)]" aria-hidden="true" />
                    <span>Listen to Welcome</span>
                  </button>
                </div>
                <p className="text-sm text-[var(--sv-ink-muted)]">
                  No bank login, passwords, or personal financial details needed to begin.
                </p>
              </div>

              <div className="rounded-3xl overflow-hidden border border-[var(--sv-border)] bg-[var(--sv-surface)] aspect-[4/3] flex items-center justify-center">
                {!imgFailed ? (
                  <img
                    src={WELCOME_IMG}
                    alt="An elder relaxing on a sunlit Indian veranda with tea while listening to SathiVaani on a phone"
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="p-8 text-center space-y-2">
                    <Volume2 className="w-12 h-12 mx-auto text-[var(--sv-green)]" aria-hidden="true" />
                    <p className="font-display text-xl font-semibold">SathiVaani</p>
                    <p className="text-sm text-[var(--sv-ink-muted)]">
                      Warm voice assistance in your language
                    </p>
                  </div>
                )}
              </div>
            </section>
          )}

          {step === 2 && (
            <section className="space-y-5">
              <div className="space-y-2">
                <h1 className="font-display text-2xl sm:text-3xl font-bold">
                  Choose Your Preferred Language
                </h1>
                <p className="text-base text-[var(--sv-ink-muted)]">
                  All 22 scheduled Indian languages plus English are supported in our language selector. You can change this anytime in Settings.
                </p>
              </div>
              <LanguagePicker
                selectedId={prefs.languageId}
                onSelect={(lang) => {
                  updatePrefs({ languageId: lang.id });
                  if (prefs.voiceAssistance) {
                    void speakText(lang.greeting, lang);
                  } else {
                    stopSpeech();
                  }
                }}
                onPreviewGreeting={(lang) => {
                  void speakText(lang.greeting, lang);
                }}
              />
            </section>
          )}

          {step === 3 && (
            <section className="space-y-6">
              <div className="space-y-2">
                <h1 className="font-display text-2xl sm:text-3xl font-bold">
                  Comfort & Accessibility Preferences
                </h1>
                <p className="text-base text-[var(--sv-ink-muted)]">
                  Adjust text size, contrast, voice speed, and simplicity to feel most comfortable.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  {
                    key: 'largeText' as const,
                    title: 'Large Readable Text',
                    desc: 'Increases font sizes across buttons, bills, and explanations.',
                  },
                  {
                    key: 'highContrast' as const,
                    title: 'High Contrast Mode',
                    desc: 'Sharper borders and extra-clear ink contrast for low vision.',
                  },
                  {
                    key: 'voiceAssistance' as const,
                    title: 'Voice Assistance',
                    desc: 'Automatically speak SathiVaani answers aloud.',
                  },
                  {
                    key: 'simplifiedMode' as const,
                    title: 'Simplified Interface',
                    desc: 'Shows fewer cards on the home screen for calm focus.',
                  },
                  {
                    key: 'screenReaderMode' as const,
                    title: 'Screen Reader Friendly Mode',
                    desc: 'Adds extra spoken status announcements when actions complete.',
                  },
                  {
                    key: 'reducedMotion' as const,
                    title: 'Reduced Animations',
                    desc: 'Disables gentle ripple and breathing motion effects.',
                  },
                ].map((item) => {
                  const checked = prefs[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      onClick={() => updatePrefs({ [item.key]: !checked })}
                      className={`p-4 rounded-2xl border text-start flex items-start justify-between gap-4 cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[var(--sv-sage-soft)] border-2 border-[var(--sv-green)]'
                          : 'bg-[var(--sv-surface-elevated)] border-[var(--sv-border)]'
                      }`}
                    >
                      <div className="space-y-1">
                        <p className="font-semibold text-base">{item.title}</p>
                        <p className="text-sm text-[var(--sv-ink-muted)]">{item.desc}</p>
                      </div>
                      <span
                        className={`min-w-[54px] h-8 rounded-full px-2 flex items-center text-xs font-bold shrink-0 justify-center ${
                          checked
                            ? 'bg-[var(--sv-green)] text-white'
                            : 'bg-[var(--sv-surface)] text-[var(--sv-ink-muted)] border border-[var(--sv-border)]'
                        }`}
                      >
                        {checked ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="p-4 rounded-2xl bg-[var(--sv-surface)] border border-[var(--sv-border)] space-y-3">
                <p className="font-semibold text-base">Speaking Speed</p>
                <div className="flex flex-wrap gap-2.5">
                  {(
                    [
                      { value: 0.75, label: '0.75× Very Slow' },
                      { value: 0.9, label: '0.9× Calm (Recommended)' },
                      { value: 1.0, label: '1.0× Normal' },
                      { value: 1.15, label: '1.15× Brisk' },
                    ] as Array<{ value: SpeechSpeed; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={prefs.speechSpeed === opt.value}
                      onClick={() => updatePrefs({ speechSpeed: opt.value })}
                      className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer tabular-nums ${
                        prefs.speechSpeed === opt.value
                          ? 'bg-[var(--sv-green)] text-white'
                          : 'bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] text-[var(--sv-ink)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          )}

          {step === 4 && (
            <section className="space-y-5">
              <div className="space-y-2">
                <h1 className="font-display text-2xl sm:text-3xl font-bold">
                  What Would You Like Help With?
                </h1>
                <p className="text-base text-[var(--sv-ink-muted)]">
                  Select the everyday services you want highlighted on your home screen.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  {
                    id: 'bills' as const,
                    title: 'Utility Bills (Bill Saathi)',
                    desc: 'Electricity, water, gas, mobile recharge reminders, and simple bill explanations.',
                  },
                  {
                    id: 'messages' as const,
                    title: 'SMS Safety (Message Saathi)',
                    desc: 'Understand bank messages in plain words and spot suspicious links.',
                  },
                  {
                    id: 'travel' as const,
                    title: 'Bus & Train Travel (Travel Saathi)',
                    desc: 'Step-by-step spoken directions to stations, bus stands, and hospitals.',
                  },
                  {
                    id: 'reminders' as const,
                    title: 'Daily Reminders',
                    desc: 'Calm morning summaries for upcoming due dates and saved journeys.',
                  },
                ].map((item) => {
                  const selected = prefs.interests.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleInterest(item.id)}
                      className={`p-5 rounded-2xl border text-start flex items-start justify-between gap-4 cursor-pointer ${
                        selected
                          ? 'bg-[var(--sv-sage-soft)] border-2 border-[var(--sv-green)]'
                          : 'bg-[var(--sv-surface-elevated)] border-[var(--sv-border)]'
                      }`}
                    >
                      <div className="space-y-1">
                        <p className="font-semibold text-lg">{item.title}</p>
                        <p className="text-sm text-[var(--sv-ink-muted)]">{item.desc}</p>
                      </div>
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                          selected
                            ? 'bg-[var(--sv-green)] text-white'
                            : 'border border-[var(--sv-border)] bg-[var(--sv-surface)]'
                        }`}
                      >
                        {selected && <Check className="w-4 h-4" aria-hidden="true" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {step === 5 && (
            <section className="space-y-6">
              <div className="space-y-2">
                <h1 className="font-display text-2xl sm:text-3xl font-bold">
                  Optional Personal Preferences
                </h1>
                <p className="text-base text-[var(--sv-ink-muted)]">
                  These are completely optional and stay on your device for demo personalization.
                </p>
              </div>

              <div className="space-y-4 max-w-2xl">
                <div className="space-y-2">
                  <label htmlFor="pref-dest" className="block font-semibold text-base">
                    Preferred frequent destination (Optional)
                  </label>
                  <input
                    id="pref-dest"
                    type="text"
                    value={prefs.preferredDestination}
                    onChange={(e) => updatePrefs({ preferredDestination: e.target.value })}
                    placeholder="e.g., Railway Station, District Hospital, Bus Stand"
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] text-base"
                  />
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.billRemindersEnabled}
                  onClick={() => updatePrefs({ billRemindersEnabled: !prefs.billRemindersEnabled })}
                  className="w-full p-4 rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface-elevated)] flex items-center justify-between gap-4 text-start cursor-pointer"
                >
                  <div>
                    <p className="font-semibold text-base">Bill deadline reminders</p>
                    <p className="text-sm text-[var(--sv-ink-muted)]">
                      Show gentle spoken reminders when a demo bill is due soon.
                    </p>
                  </div>
                  <span className="font-bold text-sm text-[var(--sv-green)]">
                    {prefs.billRemindersEnabled ? 'Enabled' : 'Off'}
                  </span>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.dailyGreetingEnabled}
                  onClick={() => updatePrefs({ dailyGreetingEnabled: !prefs.dailyGreetingEnabled })}
                  className="w-full p-4 rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface-elevated)] flex items-center justify-between gap-4 text-start cursor-pointer"
                >
                  <div>
                    <p className="font-semibold text-base">Daily morning greeting</p>
                    <p className="text-sm text-[var(--sv-ink-muted)]">
                      Display a calm greeting in {language.nativeName} on your dashboard.
                    </p>
                  </div>
                  <span className="font-bold text-sm text-[var(--sv-green)]">
                    {prefs.dailyGreetingEnabled ? 'Enabled' : 'Off'}
                  </span>
                </button>
              </div>
            </section>
          )}
        </main>

        {/* Bottom wizard controls */}
        <footer className="pt-4 border-t border-[var(--sv-border)] flex items-center justify-between gap-4">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s - 1)}
              className="min-h-[48px] px-5 py-3 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] text-[var(--sv-ink)] font-semibold text-base inline-flex items-center gap-2 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back</span>
            </button>
          ) : (
            <div />
          )}

          {step < 5 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s + 1)}
              className="min-h-[48px] px-6 py-3 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-base inline-flex items-center gap-2 cursor-pointer"
            >
              <span>Continue</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={finishOnboarding}
              className="min-h-[48px] px-6 py-3 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-base inline-flex items-center gap-2 cursor-pointer"
            >
              <span>Start Using SathiVaani</span>
              <Check className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </footer>
      </div>
    </div>
  );
};
