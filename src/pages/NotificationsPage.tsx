import React from 'react';
import { AlertCircle, ArrowRight, Bell, Check, Clock, Info, Volume2 } from 'lucide-react';
import { useSathi } from '../context/SathiContext';
import { NotificationPriority } from '../types/sathivaani';

export const NotificationsPage: React.FC = () => {
  const {
    notifications,
    dismissNotification,
    setActivePage,
    prefs,
    updatePrefs,
    ui,
    speakLocalized,
  } = useSathi();

  const activeItems = notifications.filter((n) => !n.dismissed);

  const groups: Array<{
    key: NotificationPriority;
    title: string;
    icon: React.ReactNode;
    accentCls: string;
  }> = [
    {
      key: 'urgent',
      title: 'Urgent',
      icon: <AlertCircle className="w-5 h-5 text-[var(--sv-danger)]" aria-hidden="true" />,
      accentCls: 'bg-[var(--sv-danger-bg)] text-[var(--sv-danger)]',
    },
    {
      key: 'upcoming',
      title: 'Upcoming',
      icon: <Clock className="w-5 h-5 text-[var(--sv-warn)]" aria-hidden="true" />,
      accentCls: 'bg-[var(--sv-warn-bg)] text-[var(--sv-warn)]',
    },
    {
      key: 'informational',
      title: 'Informational',
      icon: <Info className="w-5 h-5 text-[var(--sv-green)]" aria-hidden="true" />,
      accentCls: 'bg-[var(--sv-sage-soft)] text-[var(--sv-green)]',
    },
  ];

  const speakAllReminders = () => {
    if (activeItems.length === 0) {
      void speakLocalized('You have no pending reminders right now.');
      return;
    }
    const summary = activeItems
      .map((n, i) => `Reminder ${i + 1}: ${n.title}. ${n.description}`)
      .join(' ');
    void speakLocalized(summary);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="rounded-3xl bg-[var(--sv-surface)] border border-[var(--sv-border)] p-5 sm:p-7 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-sm font-medium text-[var(--sv-ink-muted)]">
            Proactive Companion · Based on Demo Sample Data Only
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">{ui.alertsTitle}</h1>
          <p className="text-base text-[var(--sv-ink-muted)]">
            SathiVaani organizes bill deadlines, sample message alerts, and saved journeys here. It
            does not read live bank SMS or GPS unless real permissions exist.
          </p>
        </div>
        <button
          type="button"
          onClick={speakAllReminders}
          className="min-h-[48px] px-5 py-3 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-base inline-flex items-center gap-2 cursor-pointer"
        >
          <Volume2 className="w-5 h-5" aria-hidden="true" />
          <span>Listen to All Reminders</span>
        </button>
      </section>

      {/* Notification Groups */}
      {activeItems.length === 0 ? (
        <div className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-10 text-center space-y-3">
          <Bell className="w-10 h-10 mx-auto text-[var(--sv-green)]" aria-hidden="true" />
          <h2 className="font-display text-xl font-bold">All Caught Up</h2>
          <p className="text-base text-[var(--sv-ink-muted)]">
            You have reviewed all current demo reminders. You can reset demo data anytime in
            Settings.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map((grp) => {
            const items = activeItems.filter((n) => n.priority === grp.key);
            if (items.length === 0) return null;
            return (
              <section key={grp.key} className="space-y-3">
                <h2 className="font-display text-xl font-bold flex items-center gap-2">
                  {grp.icon}
                  <span>
                    {grp.title} ({items.length})
                  </span>
                </h2>
                <div className="space-y-3">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 text-xs font-bold">
                          <span className={`px-2 py-0.5 rounded-md ${grp.accentCls}`}>
                            {grp.title}
                          </span>
                          <span className="text-[var(--sv-ink-muted)]">{item.timeLabel}</span>
                        </div>
                        <p className="font-display text-lg font-bold">{item.title}</p>
                        <p className="text-base text-[var(--sv-ink-muted)]">{item.description}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void speakLocalized(`${item.title}. ${item.description}`)}
                          aria-label={`Listen to ${item.title}`}
                          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] font-semibold text-sm inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Volume2 className="w-4 h-4 text-[var(--sv-green)]" aria-hidden="true" />
                          <span>Listen</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActivePage(item.targetPage, item.targetId)}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-sm inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <span>Open</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => dismissNotification(item.id)}
                          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] text-sm font-semibold text-[var(--sv-ink-muted)] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Check className="w-4 h-4" aria-hidden="true" />
                          <span>Dismiss</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Reminder Controls */}
      <section className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-6 space-y-4">
        <h2 className="font-display text-xl font-bold">Manage Proactive Suggestions</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            role="switch"
            aria-checked={prefs.proactiveSuggestions}
            onClick={() => updatePrefs({ proactiveSuggestions: !prefs.proactiveSuggestions })}
            className="p-4 rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)] flex items-center justify-between gap-4 text-start cursor-pointer"
          >
            <div>
              <p className="font-semibold text-base">Proactive Daily Suggestions</p>
              <p className="text-sm text-[var(--sv-ink-muted)]">
                Greet with due bills and saved journeys on Home.
              </p>
            </div>
            <span className="font-bold text-sm text-[var(--sv-green)]">
              {prefs.proactiveSuggestions ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={prefs.billRemindersEnabled}
            onClick={() => updatePrefs({ billRemindersEnabled: !prefs.billRemindersEnabled })}
            className="p-4 rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)] flex items-center justify-between gap-4 text-start cursor-pointer"
          >
            <div>
              <p className="font-semibold text-base">Bill Deadline Alerts</p>
              <p className="text-sm text-[var(--sv-ink-muted)]">
                Highlight upcoming and overdue demo bills.
              </p>
            </div>
            <span className="font-bold text-sm text-[var(--sv-green)]">
              {prefs.billRemindersEnabled ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>

        <div className="space-y-2 pt-1">
          <p className="text-sm font-semibold">Reminder Frequency</p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'calm', label: 'Calm (Morning summary only)' },
                { id: 'regular', label: 'Regular (As deadlines approach)' },
                { id: 'minimal', label: 'Minimal (Urgent only)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={prefs.notificationFrequency === opt.id}
                onClick={() => updatePrefs({ notificationFrequency: opt.id })}
                className={`min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
                  prefs.notificationFrequency === opt.id
                    ? 'bg-[var(--sv-green)] text-white'
                    : 'bg-[var(--sv-surface)] border border-[var(--sv-border)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
