import React, { useState } from 'react';
import { Globe, RotateCcw, ShieldCheck } from 'lucide-react';
import { useSathi } from '../context/SathiContext';
import { LanguagePicker } from '../components/LanguagePicker';
import { getLanguageById, SCHEDULED_LANGUAGES } from '../data/languages';
import { SpeechSpeed } from '../types/sathivaani';

export const SettingsPage: React.FC = () => {
  const { prefs, updatePrefs, language, ui, resetDemoData, speakText, announce } = useSathi();
  const [confirmReset, setConfirmReset] = useState(false);

  const handleGlobalLanguageChange = (langId: string) => {
    const chosen = getLanguageById(langId);
    updatePrefs({ languageId: chosen.id });
    announce(`Preferred language changed to ${chosen.englishName}`);
    if (prefs.voiceAssistance) {
      void speakText(chosen.greeting, chosen);
    }
  };

  return (
    <div className="space-y-8">
      <section className="rounded-3xl bg-[var(--sv-surface)] border border-[var(--sv-border)] p-5 sm:p-7 space-y-2">
        <p className="text-sm font-medium text-[var(--sv-ink-muted)]">
          Profile, Language & Accessibility
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold">{ui.settingsTitle}</h1>
        <p className="text-base text-[var(--sv-ink-muted)]">
          Customize how SathiVaani looks, speaks, and greets you. All preferences stay safely on
          your device.
        </p>
      </section>

      {/* Language Selector Menu & Searchable Picker (All 22 + English) */}
      <section className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-5 sm:p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-bold">
            Preferred Language (All 22 Scheduled Indian Languages + English)
          </h2>
          <p className="text-sm text-[var(--sv-ink-muted)]">
            Switching language updates interface labels, AI assistant responses, Urdu/Sindhi
            right-to-left layout, and spoken voice globally across SathiVaani.
          </p>
        </div>

        {/* Accessible Quick Language Menu */}
        <div className="p-4 rounded-2xl bg-[var(--sv-sage-soft)] border border-[var(--sv-green)]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <label
            htmlFor="settings-language-menu"
            className="font-semibold text-base flex items-center gap-2 shrink-0"
          >
            <Globe className="w-5 h-5 text-[var(--sv-green)]" aria-hidden="true" />
            <span>Language Selection Menu</span>
          </label>
          <select
            id="settings-language-menu"
            value={prefs.languageId}
            onChange={(e) => handleGlobalLanguageChange(e.target.value)}
            className="min-h-[48px] flex-1 max-w-md px-4 py-2.5 rounded-xl bg-[var(--sv-surface-elevated)] border-2 border-[var(--sv-green)] text-base font-semibold text-[var(--sv-ink)] cursor-pointer"
          >
            {SCHEDULED_LANGUAGES.map((lang) => (
              <option key={lang.id} value={lang.id}>
                {lang.nativeName} — {lang.englishName}
              </option>
            ))}
          </select>
        </div>

        <p className="text-sm text-[var(--sv-ink-muted)]">
          Active global language: <strong>{language.nativeName} ({language.englishName})</strong> —
          SathiVaani’s chat, Live Voice, SMS safety check, bills, and travel responses all reply in
          this language.
        </p>

        <LanguagePicker
          selectedId={prefs.languageId}
          onSelect={(lang) => handleGlobalLanguageChange(lang.id)}
          onPreviewGreeting={(lang) => {
            void speakText(lang.greeting, lang);
          }}
        />
      </section>

      {/* Accessibility & Voice Comfort */}
      <section className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-5 sm:p-6 space-y-5">
        <h2 className="font-display text-xl font-bold">Accessibility & Display</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            {
              key: 'largeText' as const,
              title: 'Large Text Size',
              desc: 'Enlarges reading text and controls across every page.',
            },
            {
              key: 'highContrast' as const,
              title: 'High Contrast Mode',
              desc: 'Maximizes text darkness and border clarity for low vision.',
            },
            {
              key: 'darkMode' as const,
              title: 'Calm Dusk Theme (Dark Mode)',
              desc: 'Low-glare dark green surface for comfortable evening reading.',
            },
            {
              key: 'simplifiedMode' as const,
              title: 'Simplified Interface Mode',
              desc: 'Hides extra dashboard panels to keep only core actions visible.',
            },
            {
              key: 'voiceAssistance' as const,
              title: 'Automatic Spoken Replies',
              desc: 'Reads SathiVaani answers aloud automatically.',
            },
            {
              key: 'preferAiVoice' as const,
              title: 'Natural AI Voice Output',
              desc: 'Uses server-side natural audio synthesis when available instead of device robot voices.',
            },
            {
              key: 'echoCancellation' as const,
              title: 'Voice Echo Cancellation',
              desc: 'Blocks speaker feedback and double-voice overlap during listening and playback.',
            },
            {
              key: 'noiseSuppression' as const,
              title: 'Background Noise Suppression',
              desc: 'Reduces room echo and fan noise so your spoken words come through clearly.',
            },
            {
              key: 'screenReaderMode' as const,
              title: 'Screen Reader Friendly Announcements',
              desc: 'Announces state updates cleanly via polite live regions.',
            },
            {
              key: 'reducedMotion' as const,
              title: 'Reduced Animations',
              desc: 'Stops ripples and breathing animations on the voice button.',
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
                className={`p-4 rounded-2xl border text-start flex items-start justify-between gap-4 cursor-pointer ${
                  checked
                    ? 'bg-[var(--sv-sage-soft)] border-2 border-[var(--sv-green)]'
                    : 'bg-[var(--sv-surface)] border-[var(--sv-border)]'
                }`}
              >
                <div className="space-y-1">
                  <p className="font-semibold text-base">{item.title}</p>
                  <p className="text-sm text-[var(--sv-ink-muted)]">{item.desc}</p>
                </div>
                <span
                  className={`min-w-[52px] h-8 rounded-full px-2 flex items-center justify-center text-xs font-bold shrink-0 ${
                    checked
                      ? 'bg-[var(--sv-green)] text-white'
                      : 'bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] text-[var(--sv-ink-muted)]'
                  }`}
                >
                  {checked ? 'ON' : 'OFF'}
                </span>
              </button>
            );
          })}
        </div>

        {/* Speech Speed */}
        <div className="p-4 rounded-2xl bg-[var(--sv-surface)] border border-[var(--sv-border)] space-y-3">
          <p className="font-semibold text-base">Voice Speaking Speed</p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { value: 0.75, label: '0.75× Slow' },
                { value: 0.9, label: '0.9× Calm' },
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
                    : 'bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Preferred Destination */}
        <div className="space-y-2 max-w-xl">
          <label htmlFor="settings-dest" className="block font-semibold text-base">
            Preferred Daily Destination
          </label>
          <input
            id="settings-dest"
            type="text"
            value={prefs.preferredDestination}
            onChange={(e) => updatePrefs({ preferredDestination: e.target.value })}
            className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] text-base"
          />
        </div>
      </section>

      {/* Privacy & Demo Controls */}
      <section className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-6 h-6 text-[var(--sv-green)] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="font-display text-xl font-bold">Privacy & Demo Mode Information</h2>
            <p className="text-base text-[var(--sv-ink-muted)] leading-relaxed">
              SathiVaani never stores bank passwords, OTPs, PINs, CVVs, or real financial accounts.
              Bills, sample SMS notifications, and bus/train routes shown here are demonstration
              data so you can safely practice and explore.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => updatePrefs({ onboardingComplete: false })}
            className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] font-semibold text-sm cursor-pointer"
          >
            Re-open Welcome & Setup Guide
          </button>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[var(--sv-peach-soft)] border border-[var(--sv-terracotta)]/35 text-[var(--sv-terracotta)] font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Reset Demo Data</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  resetDemoData();
                  setConfirmReset(false);
                }}
                className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[var(--sv-danger)] text-white font-semibold text-sm cursor-pointer"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] font-semibold text-sm cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
