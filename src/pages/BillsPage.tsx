import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Droplets,
  Flame,
  Loader2,
  Mic,
  Receipt,
  Send,
  Smartphone,
  Volume2,
  Wifi,
  XCircle,
  Zap,
} from 'lucide-react';
import { useSathi } from '../context/SathiContext';
import { BillCategory, BillItem, BillStatus } from '../types/sathivaani';
import { SpeechControlsBar } from '../components/SpeechControlsBar';

const BILLS_ART = '/src/assets/images/sathivaani_bills_art_1795948547665.jpg';

function getCategoryIcon(cat: BillCategory) {
  switch (cat) {
    case 'electricity':
      return <Zap className="w-5 h-5" aria-hidden="true" />;
    case 'water':
      return <Droplets className="w-5 h-5" aria-hidden="true" />;
    case 'gas':
      return <Flame className="w-5 h-5" aria-hidden="true" />;
    case 'mobile':
      return <Smartphone className="w-5 h-5" aria-hidden="true" />;
    case 'internet':
      return <Wifi className="w-5 h-5" aria-hidden="true" />;
  }
}

function getStatusBadge(status: BillStatus) {
  switch (status) {
    case 'overdue':
      return {
        label: 'Overdue',
        icon: <AlertCircle className="w-4 h-4" aria-hidden="true" />,
        cls: 'text-[var(--sv-danger)] bg-[var(--sv-danger-bg)]',
      };
    case 'due_soon':
      return {
        label: 'Due Soon',
        icon: <Clock className="w-4 h-4" aria-hidden="true" />,
        cls: 'text-[var(--sv-warn)] bg-[var(--sv-warn-bg)]',
      };
    case 'upcoming':
      return {
        label: 'Upcoming',
        icon: <Clock className="w-4 h-4" aria-hidden="true" />,
        cls: 'text-[var(--sv-ink)] bg-[var(--sv-surface)]',
      };
    case 'paid':
      return {
        label: 'Paid',
        icon: <CheckCircle2 className="w-4 h-4" aria-hidden="true" />,
        cls: 'text-[var(--sv-green)] bg-[var(--sv-sage-soft)]',
      };
  }
}

export const BillsPage: React.FC = () => {
  const {
    bills,
    markBillPaidDemo,
    focusedItemId,
    language,
    ui,
    speakText,
    speakLocalized,
    startListening,
    stopListening,
    voiceState,
  } = useSathi();

  const [filter, setFilter] = useState<'all' | 'pending' | 'overdue' | 'paid'>('all');
  const [selectedBillId, setSelectedBillId] = useState<string>(
    focusedItemId || bills[0]?.id || 'bill-electricity-nov'
  );
  const [question, setQuestion] = useState('');
  const [aiAnswer, setAiAnswer] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  // Payment simulation modal state
  const [confirmPayBill, setConfirmPayBill] = useState<BillItem | null>(null);
  const [selectedMethod, setSelectedMethod] = useState('UPI Demo Check');
  const [paymentOutcome, setPaymentOutcome] = useState<{
    status: 'success' | 'cancelled';
    billTitle: string;
    amount: number;
  } | null>(null);

  useEffect(() => {
    if (focusedItemId && bills.some((b) => b.id === focusedItemId)) {
      setSelectedBillId(focusedItemId);
    }
  }, [focusedItemId, bills]);

  const filteredBills = bills.filter((b) => {
    if (filter === 'pending') return b.status === 'due_soon' || b.status === 'upcoming' || b.status === 'overdue';
    if (filter === 'overdue') return b.status === 'overdue';
    if (filter === 'paid') return b.status === 'paid';
    return true;
  });

  const activeBill = bills.find((b) => b.id === selectedBillId) || filteredBills[0] || bills[0];

  const handleAskBillQuestion = async (promptText?: string) => {
    const q = (promptText ?? question).trim();
    if (!q) return;
    setQuestion(q);
    setAsking(true);
    setAskError('');

    try {
      const resp = await fetch('/api/bills/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          languageName: language.englishName,
          nativeName: language.nativeName,
          bills,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        answer?: string;
        matchingBillId?: string;
        wantsToPay?: boolean;
        error?: string;
      };
      if (!resp.ok || !data.answer) {
        throw new Error(data.error || 'Could not answer bill question right now.');
      }
      setAiAnswer(data.answer);
      if (data.matchingBillId) {
        const match = bills.find((b) => b.id === data.matchingBillId);
        if (match) {
          setSelectedBillId(match.id);
          if (data.wantsToPay && match.status !== 'paid') {
            setConfirmPayBill(match);
          }
        }
      }
      void speakText(data.answer);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Unable to check bills right now.');
    } finally {
      setAsking(false);
    }
  };

  const speakBillSummary = (bill: BillItem) => {
    const text =
      bill.status === 'paid'
        ? `Your ${bill.title} from ${bill.provider} for ₹${bill.amount} was paid on ${bill.paidOn || bill.dueDateLabel}.`
        : `Your ${bill.title} from ${bill.provider} is ₹${bill.amount}, ${bill.daysLeftLabel} on ${bill.dueDateLabel}. ${bill.usageSummary} ${bill.lateFeeNote} Would you like to start a demo payment?`;
    void speakLocalized(text);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-3xl bg-[var(--sv-surface)] border border-[var(--sv-border)] p-5 sm:p-7 grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
        <div className="md:col-span-2 space-y-2.5">
          <p className="text-sm font-medium text-[var(--sv-ink-muted)]">
            Bill Saathi · Demo Utility Bills & Simulated Payments Only
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">{ui.billSaathiTitle}</h1>
          <p className="text-base text-[var(--sv-ink-muted)] leading-relaxed">
            Listen to bill summaries, ask why a bill changed, and practice safe simulated payments with
            step-by-step confirmation. No real bank or UPI accounts are connected.
          </p>
        </div>
        <div className="rounded-2xl overflow-hidden border border-[var(--sv-border)] bg-[var(--sv-surface-elevated)] aspect-[4/3] max-h-44 w-full flex items-center justify-center">
          {!imgFailed ? (
            <img
              src={BILLS_ART}
              alt="Warm illustration of a household lamp, water droplet, and tidy paper bill"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <Receipt className="w-10 h-10 text-[var(--sv-green)]" aria-hidden="true" />
          )}
        </div>
      </section>

      {/* Ask About Bills Bar */}
      <section className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-5 sm:p-6 space-y-4">
        <h2 className="font-display text-xl font-bold">Ask SathiVaani About Your Bills</h2>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (voiceState === 'listening') {
                stopListening();
              } else {
                startListening((spoken) => {
                  void handleAskBillQuestion(spoken);
                });
              }
            }}
            className="min-h-[48px] px-5 py-3 rounded-xl bg-[var(--sv-peach-soft)] border border-[var(--sv-terracotta)]/30 text-[var(--sv-ink)] font-semibold text-sm inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
          >
            <Mic className="w-4 h-4 text-[var(--sv-terracotta)]" aria-hidden="true" />
            <span>{voiceState === 'listening' ? 'Tap to Finish' : 'Ask by Voice'}</span>
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAskBillQuestion();
            }}
            className="flex-1 flex flex-col sm:flex-row gap-2.5"
          >
            <label htmlFor="bill-question-input" className="sr-only">
              Ask a question about your bills
            </label>
            <input
              id="bill-question-input"
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask: Why is my electricity bill so high? or Help me pay it"
              className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] text-base"
            />
            <button
              type="submit"
              disabled={asking}
              className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {asking ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="w-4 h-4" aria-hidden="true" />
              )}
              <span>Ask</span>
            </button>
          </form>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            'Why is my electricity bill so high?',
            'When is my water bill due?',
            'Help me pay my electricity bill',
          ].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => void handleAskBillQuestion(preset)}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] hover:border-[var(--sv-green)] text-sm font-medium cursor-pointer"
            >
              “{preset}”
            </button>
          ))}
        </div>

        {askError && (
          <p role="alert" className="p-3 rounded-xl bg-[var(--sv-danger-bg)] text-[var(--sv-danger)] text-sm font-medium">
            {askError}
          </p>
        )}

        {aiAnswer && (
          <div className="p-4 rounded-2xl bg-[var(--sv-sage-soft)] border border-[var(--sv-green)]/30 space-y-3">
            <p className="text-base sm:text-lg leading-relaxed">{aiAnswer}</p>
            <SpeechControlsBar textToSpeak={aiAnswer} />
          </div>
        )}
      </section>

      {/* Payment Outcome Screen */}
      {paymentOutcome && (
        <section
          role="status"
          className={`rounded-3xl p-6 border-2 space-y-3 ${
            paymentOutcome.status === 'success'
              ? 'bg-[var(--sv-sage-soft)] border-[var(--sv-green)]'
              : 'bg-[var(--sv-surface)] border-[var(--sv-border)]'
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              {paymentOutcome.status === 'success' ? (
                <CheckCircle2 className="w-7 h-7 text-[var(--sv-green)] shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <XCircle className="w-7 h-7 text-[var(--sv-ink-muted)] shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="space-y-1">
                <h2 className="font-display text-xl font-bold">
                  {paymentOutcome.status === 'success'
                    ? 'Demo Payment Completed Successfully'
                    : 'Demo Payment Cancelled'}
                </h2>
                <p className="text-base text-[var(--sv-ink)]">
                  {paymentOutcome.status === 'success'
                    ? `Simulated payment of ₹${paymentOutcome.amount} for ${paymentOutcome.billTitle} has been recorded in demo history. No real money was moved.`
                    : `You cancelled the simulated payment for ${paymentOutcome.billTitle}. No changes were made.`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPaymentOutcome(null)}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] text-sm font-semibold cursor-pointer"
            >
              Close
            </button>
          </div>
        </section>
      )}

      {/* Segmented Filter Controls */}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter bills">
        {(
          [
            { id: 'all', label: `All Bills (${bills.length})` },
            {
              id: 'pending',
              label: `Due & Upcoming (${bills.filter((b) => b.status !== 'paid').length})`,
            },
            { id: 'overdue', label: `Overdue (${bills.filter((b) => b.status === 'overdue').length})` },
            { id: 'paid', label: `Bill History (${bills.filter((b) => b.status === 'paid').length})` },
          ] as const
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(tab.id)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer whitespace-nowrap tabular-nums ${
                active
                  ? 'bg-[var(--sv-green)] text-white'
                  : 'bg-[var(--sv-surface)] border border-[var(--sv-border)] text-[var(--sv-ink)] hover:bg-[var(--sv-sage-soft)]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Bills List + Selected Detail View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-3">
          {filteredBills.map((bill) => {
            const isSelected = activeBill?.id === bill.id;
            const badge = getStatusBadge(bill.status);
            return (
              <button
                key={bill.id}
                type="button"
                onClick={() => setSelectedBillId(bill.id)}
                className={`w-full p-4 rounded-2xl border text-start transition-colors flex items-center justify-between gap-4 cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--sv-sage-soft)] border-2 border-[var(--sv-green)]'
                    : 'bg-[var(--sv-surface-elevated)] border-[var(--sv-border)] hover:bg-[var(--sv-surface)]'
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <span className="w-11 h-11 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] flex items-center justify-center text-[var(--sv-green)] shrink-0">
                    {getCategoryIcon(bill.category)}
                  </span>
                  <div className="space-y-1 min-w-0">
                    <p className="font-bold text-base truncate">{bill.title}</p>
                    <p className="text-sm text-[var(--sv-ink-muted)] truncate">
                      {bill.provider} · {bill.dueDateLabel}
                    </p>
                    <span className={`inline-flex items-center gap-1.5 text-xs font-bold px-2 py-0.5 rounded-md ${badge.cls}`}>
                      {badge.icon}
                      <span>{badge.label}</span>
                    </span>
                  </div>
                </div>
                <div className="text-end shrink-0">
                  <p className="font-display text-xl font-bold tabular-nums">₹{bill.amount}</p>
                  <p className="text-xs text-[var(--sv-ink-muted)]">{bill.daysLeftLabel}</p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Bill Detail Panel */}
        {activeBill && (
          <section className="lg:col-span-7 rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[var(--sv-border)]">
              <div className="space-y-1">
                <p className="text-sm text-[var(--sv-ink-muted)]">
                  {activeBill.provider} · {activeBill.accountNumber}
                </p>
                <h2 className="font-display text-2xl font-bold">{activeBill.title}</h2>
              </div>
              <div className="text-end">
                <p className="font-display text-3xl font-bold tabular-nums text-[var(--sv-green)]">
                  ₹{activeBill.amount}
                </p>
                <p className="text-sm font-medium text-[var(--sv-ink-muted)]">
                  {activeBill.status === 'paid'
                    ? `Paid on ${activeBill.paidOn}`
                    : `Due ${activeBill.dueDateLabel} (${activeBill.daysLeftLabel})`}
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-[var(--sv-ink-muted)] mb-1">
                  Simple Breakdown
                </h3>
                <p className="text-base leading-relaxed">{activeBill.usageSummary}</p>
                {activeBill.lastMonthAmount !== undefined && (
                  <p className="text-sm text-[var(--sv-ink-muted)] mt-1 tabular-nums">
                    Last month’s bill was ₹{activeBill.lastMonthAmount}.
                  </p>
                )}
              </div>

              <div>
                <h3 className="text-sm font-bold text-[var(--sv-ink-muted)] mb-1">
                  Late Payment Information
                </h3>
                <p className="text-base">{activeBill.lateFeeNote}</p>
              </div>

              <div>
                <h3 className="text-sm font-bold text-[var(--sv-ink-muted)] mb-1.5">
                  Payment Ways Explained Simply
                </h3>
                <p className="text-sm text-[var(--sv-ink-muted)]">
                  Available options: {activeBill.paymentOptions.join(' · ')}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => speakBillSummary(activeBill)}
                className="min-h-[48px] px-5 py-3 rounded-xl bg-[var(--sv-sage-soft)] border border-[var(--sv-green)]/30 text-[var(--sv-ink)] font-semibold text-base inline-flex items-center gap-2 cursor-pointer"
              >
                <Volume2 className="w-5 h-5 text-[var(--sv-green)]" aria-hidden="true" />
                <span>Explain Bill Aloud</span>
              </button>

              {activeBill.status !== 'paid' && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMethod(activeBill.paymentOptions[0] || 'UPI Demo Check');
                    setConfirmPayBill(activeBill);
                    void speakLocalized(
                      `Your ${activeBill.title} is ₹${activeBill.amount}, due on ${activeBill.dueDateLabel}. Please confirm if you want to proceed with the simulated demo payment.`
                    );
                  }}
                  className="min-h-[48px] px-6 py-3 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-base cursor-pointer"
                >
                  Simulate Demo Payment
                </button>
              )}
            </div>
          </section>
        )}
      </div>

      {/* Explicit Confirmation Modal for Simulated Payment */}
      {confirmPayBill && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-pay-title"
        >
          <div className="max-w-lg w-full rounded-3xl bg-[var(--sv-bg)] border-2 border-[var(--sv-border)] p-6 sm:p-7 space-y-5 shadow-xl">
            <div className="space-y-1">
              <p className="text-xs font-bold text-[var(--sv-terracotta)]">
                SIMULATED PAYMENT CONFIRMATION · DEMO ONLY
              </p>
              <h2 id="confirm-pay-title" className="font-display text-2xl font-bold">
                Confirm Demo Payment?
              </h2>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--sv-surface)] border border-[var(--sv-border)] space-y-2">
              <p className="text-base font-semibold">{confirmPayBill.title}</p>
              <p className="text-sm text-[var(--sv-ink-muted)]">{confirmPayBill.provider}</p>
              <p className="font-display text-3xl font-bold tabular-nums text-[var(--sv-green)]">
                ₹{confirmPayBill.amount}
              </p>
              <p className="text-sm text-[var(--sv-ink-muted)]">
                Due date: {confirmPayBill.dueDateLabel}
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-semibold">Choose simulated method:</p>
              <div className="flex flex-wrap gap-2">
                {confirmPayBill.paymentOptions.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={selectedMethod === opt}
                    onClick={() => setSelectedMethod(opt)}
                    className={`min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
                      selectedMethod === opt
                        ? 'bg-[var(--sv-green)] text-white'
                        : 'bg-[var(--sv-surface)] border border-[var(--sv-border)]'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>

            <p className="text-xs text-[var(--sv-ink-muted)]">
              Safety note: This is a safe demonstration. No real bank account, UPI PIN, or money is used.
            </p>

            <div className="flex flex-wrap justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  const title = confirmPayBill.title;
                  const amt = confirmPayBill.amount;
                  setConfirmPayBill(null);
                  setPaymentOutcome({ status: 'cancelled', billTitle: title, amount: amt });
                  void speakLocalized('Demo payment cancelled. No changes were made.');
                }}
                className="min-h-[48px] px-5 py-3 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] font-semibold text-base cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const bill = confirmPayBill;
                  markBillPaidDemo(bill.id);
                  setConfirmPayBill(null);
                  setPaymentOutcome({
                    status: 'success',
                    billTitle: bill.title,
                    amount: bill.amount,
                  });
                  void speakLocalized(
                    `Your demo payment of ₹${bill.amount} for ${bill.title} has been completed successfully.`
                  );
                }}
                className="min-h-[48px] px-6 py-3 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-base cursor-pointer"
              >
                Yes, Complete Demo Payment
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
