import React, { useMemo, useState } from 'react';
import { Check, Search, Volume2 } from 'lucide-react';
import { SCHEDULED_LANGUAGES, LanguageOption } from '../data/languages';
import { getSpeechSupportInfo } from '../services/speechService';

interface LanguagePickerProps {
  selectedId: string;
  onSelect: (lang: LanguageOption) => void;
  onPreviewGreeting?: (lang: LanguageOption) => void;
  compact?: boolean;
}

export const LanguagePicker: React.FC<LanguagePickerProps> = ({
  selectedId,
  onSelect,
  onPreviewGreeting,
  compact = false,
}) => {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SCHEDULED_LANGUAGES;
    return SCHEDULED_LANGUAGES.filter(
      (l) =>
        l.englishName.toLowerCase().includes(q) ||
        l.nativeName.toLowerCase().includes(q) ||
        l.id.toLowerCase().includes(q)
    );
  }, [query]);

  const activeLang = SCHEDULED_LANGUAGES.find((l) => l.id === selectedId) ?? SCHEDULED_LANGUAGES[0];
  const speechInfo = useMemo(() => getSpeechSupportInfo(activeLang.bcp47), [activeLang.bcp47]);

  return (
    <div className="space-y-4">
      <div className="relative">
        <label htmlFor="sathi-lang-search" className="sr-only">
          Search Indian languages
        </label>
        <Search
          className="w-5 h-5 text-[var(--sv-ink-muted)] absolute top-1/2 -translate-y-1/2 start-4 pointer-events-none"
          aria-hidden="true"
        />
        <input
          id="sathi-lang-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search any of 22 Indian languages or English (e.g., Telugu, हिन्दी, தமிழ்)..."
          className="w-full min-h-[48px] ps-12 pe-4 py-3 rounded-xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] text-[var(--sv-ink)] placeholder:text-[var(--sv-ink-muted)] text-base"
        />
      </div>

      {/* Honest voice engine capability banner */}
      <div className="p-4 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold text-[var(--sv-ink)]">
            Selected: {activeLang.nativeName} ({activeLang.englishName})
            {activeLang.dir === 'rtl' ? ' · Right-to-Left layout active' : ''}
          </p>
          <p className="text-sm text-[var(--sv-ink-muted)]">{speechInfo.activeSpeechSummary}</p>
        </div>
        {onPreviewGreeting && (
          <button
            type="button"
            onClick={() => onPreviewGreeting(activeLang)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-sm inline-flex items-center gap-2 shrink-0 whitespace-nowrap cursor-pointer"
          >
            <Volume2 className="w-4 h-4" aria-hidden="true" />
            <span>Hear Greeting</span>
          </button>
        )}
      </div>

      <div
        className={`grid gap-3 ${
          compact ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4'
        }`}
        role="radiogroup"
        aria-label="Choose preferred language"
      >
        {filtered.map((lang) => {
          const isSelected = lang.id === selectedId;
          return (
            <button
              key={lang.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => onSelect(lang)}
              className={`min-h-[68px] p-4 rounded-2xl border text-start transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                isSelected
                  ? 'bg-[var(--sv-sage-soft)] border-2 border-[var(--sv-green)] text-[var(--sv-ink)]'
                  : 'bg-[var(--sv-surface-elevated)] border-[var(--sv-border)] hover:bg-[var(--sv-surface)] text-[var(--sv-ink)]'
              }`}
            >
              <div className="min-w-0">
                <p className="text-lg font-bold leading-snug truncate" dir={lang.dir}>
                  {lang.nativeName}
                </p>
                <p className="text-sm text-[var(--sv-ink-muted)] truncate">
                  {lang.englishName}
                  {lang.priorityVoiceTier ? ' · Priority Voice' : ''}
                </p>
              </div>
              {isSelected && (
                <span className="w-7 h-7 rounded-full bg-[var(--sv-green)] text-white flex items-center justify-center shrink-0">
                  <Check className="w-4 h-4" aria-hidden="true" />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <p className="text-base text-[var(--sv-ink-muted)] py-6 text-center">
          No matching language found. Try typing the English name like “Telugu” or “Marathi”.
        </p>
      )}
    </div>
  );
};
