import React from 'react';
import { Bell, Bus, Home, MessageSquareText, Mic, Receipt, Settings } from 'lucide-react';
import { useSathi } from '../context/SathiContext';
import { PageId } from '../types/sathivaani';

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { activePage, setActivePage, ui, language, notifications, srAnnouncement } = useSathi();

  const activeAlertsCount = notifications.filter((n) => !n.dismissed).length;

  const navLinks: Array<{ id: PageId; label: string }> = [
    { id: 'home', label: ui.navHome },
    { id: 'bills', label: ui.navBills },
    { id: 'messages', label: ui.navMessages },
    { id: 'travel', label: ui.navTravel },
    {
      id: 'notifications',
      label: activeAlertsCount > 0 ? `${ui.navAlerts} (${activeAlertsCount})` : ui.navAlerts,
    },
    { id: 'settings', label: ui.navSettings },
  ];

  const mobileTabs: Array<{ id: PageId; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: ui.navHome, icon: <Home className="w-5 h-5" aria-hidden="true" /> },
    { id: 'bills', label: ui.navBills, icon: <Receipt className="w-5 h-5" aria-hidden="true" /> },
    { id: 'voice', label: ui.speakAction, icon: <Mic className="w-5 h-5" aria-hidden="true" /> },
    { id: 'messages', label: ui.navMessages, icon: <MessageSquareText className="w-5 h-5" aria-hidden="true" /> },
    { id: 'travel', label: ui.navTravel, icon: <Bus className="w-5 h-5" aria-hidden="true" /> },
  ];

  return (
    <div className="min-h-screen bg-[var(--sv-bg)] text-[var(--sv-ink)] flex flex-col">
      {/* Screen reader live region */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {srAnnouncement}
      </div>

      {/* Skip link for keyboard & screen reader users */}
      <a
        href="#sathivaani-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-50 focus:px-4 focus:py-3 focus:rounded-xl focus:bg-[var(--sv-green)] focus:text-white focus:font-semibold"
      >
        Skip to main content
      </a>

      {/* Desktop 3-zone Top Bar + Compact Mobile Bar */}
      <header className="sticky top-0 z-30 bg-[var(--sv-bg)]/95 backdrop-blur-sm border-b border-[var(--sv-border)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Wordmark */}
          <button
            type="button"
            onClick={() => setActivePage('home')}
            className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--sv-green)] whitespace-nowrap shrink-0 cursor-pointer text-start"
          >
            SathiVaani
          </button>

          {/* Zone 2: Clean single-line navigation links (Desktop) */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-semibold"
          >
            {navLinks.map((link) => {
              const active = activePage === link.id;
              return (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => setActivePage(link.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`py-2 whitespace-nowrap shrink-0 cursor-pointer border-b-2 transition-colors ${
                    active
                      ? 'text-[var(--sv-green)] border-[var(--sv-green)]'
                      : 'text-[var(--sv-ink-muted)] border-transparent hover:text-[var(--sv-ink)]'
                  }`}
                >
                  {link.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action on desktop, compact Alerts/Settings on mobile */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActivePage('notifications')}
              aria-label={ui.navAlerts}
              className="md:hidden min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[var(--sv-ink)] hover:bg-[var(--sv-surface)] cursor-pointer relative"
            >
              <Bell className="w-5 h-5" aria-hidden="true" />
              {activeAlertsCount > 0 && (
                <span className="text-[11px] font-bold ms-0.5 text-[var(--sv-terracotta)] tabular-nums">
                  {activeAlertsCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActivePage('settings')}
              aria-label={ui.navSettings}
              className="md:hidden min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[var(--sv-ink)] hover:bg-[var(--sv-surface)] cursor-pointer"
            >
              <Settings className="w-5 h-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setActivePage('voice')}
              className="hidden md:inline-flex min-h-[42px] px-4 py-2 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-sm items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Mic className="w-4 h-4" aria-hidden="true" />
              <span>{ui.speakAction}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main
        id="sathivaani-main"
        className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-24 md:pb-12"
      >
        {children}
      </main>

      {/* Quiet honest demo-mode footer (Desktop) */}
      <footer className="hidden md:block border-t border-[var(--sv-border)] bg-[var(--sv-surface)]/60">
        <div className="max-w-6xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-[var(--sv-ink-muted)]">
          <span>
            SathiVaani · {language.nativeName} ({language.englishName}) · {ui.demoNotice}
          </span>
          <span>
            Simulated demo data only — no real bank accounts, live GPS, or payments connected.
          </span>
        </div>
      </footer>

      {/* Mobile Bottom Tab Bar (under 15% height) */}
      <nav
        aria-label="Mobile quick navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--sv-bg)]/95 backdrop-blur-md border-t border-[var(--sv-border)] h-16 grid grid-cols-5 items-center"
      >
        {mobileTabs.map((tab) => {
          const isActive = activePage === tab.id;
          const isVoice = tab.id === 'voice';
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActivePage(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer px-1 ${
                isVoice
                  ? 'text-[var(--sv-green)] font-bold'
                  : isActive
                    ? 'text-[var(--sv-green)] font-semibold'
                    : 'text-[var(--sv-ink-muted)]'
              }`}
            >
              {tab.icon}
              <span className="text-[11px] leading-tight truncate max-w-full">{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
