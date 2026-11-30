import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Bus,
  Clock,
  Footprints,
  Loader2,
  MapPin,
  Mic,
  Repeat,
  Send,
  TrainFront,
  Volume2,
} from 'lucide-react';
import { useSathi } from '../context/SathiContext';
import { SpeechControlsBar } from '../components/SpeechControlsBar';
import { TravelRoute } from '../types/sathivaani';

const TRAVEL_ART = '/src/assets/images/sathivaani_travel_art_1795948547542.jpg';

export const TravelPage: React.FC = () => {
  const {
    routes,
    toggleSaveRoute,
    focusedItemId,
    prefs,
    language,
    ui,
    speakText,
    speakLocalized,
    startListening,
    stopListening,
    voiceState,
  } = useSathi();

  const [origin, setOrigin] = useState('Home (Gandhi Nagar Stop)');
  const [destination, setDestination] = useState(prefs.preferredDestination || 'Railway Station');
  const [slowMode, setSlowMode] = useState(true);
  const [selectedRouteId, setSelectedRouteId] = useState(focusedItemId || routes[0]?.id || '');
  const [customPlan, setCustomPlan] = useState<{
    spokenSummary: string;
    steps: string[];
    easierTip: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    if (focusedItemId && routes.some((r) => r.id === focusedItemId)) {
      setSelectedRouteId(focusedItemId);
      setCustomPlan(null);
    }
  }, [focusedItemId, routes]);

  const activeRoute: TravelRoute | undefined =
    routes.find((r) => r.id === selectedRouteId) || routes[0];

  const speakRoute = (route: TravelRoute, slow = slowMode) => {
    const stepText = route.steps
      .map((s) => `Step ${s.stepNumber}: ${s.instruction} ${slow ? s.detail : ''}`)
      .join(' ');
    const full = `Demo route from ${route.origin} to ${route.destination}. ${route.modeSummary}. Estimated time ${route.durationLabel}, approximate fare ${route.fareLabel}. ${stepText}`;
    void speakLocalized(full);
  };

  const askTravelPlan = async (queryText?: string, forceSlow?: boolean) => {
    setLoading(true);
    setErrorMsg('');
    const useSlow = forceSlow ?? slowMode;

    try {
      const resp = await fetch('/api/travel/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin,
          destination,
          query: queryText || `How can I reach ${destination} from ${origin}?`,
          slowMode: useSlow,
          languageName: language.englishName,
          nativeName: language.nativeName,
          routes,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        matchedRouteId?: string;
        spokenSummary?: string;
        steps?: string[];
        easierTip?: string;
        error?: string;
      };
      if (!resp.ok || !data.spokenSummary) {
        throw new Error(data.error || 'Could not plan route right now.');
      }

      if (data.matchedRouteId && routes.some((r) => r.id === data.matchedRouteId)) {
        setSelectedRouteId(data.matchedRouteId);
      }

      setCustomPlan({
        spokenSummary: data.spokenSummary,
        steps: Array.isArray(data.steps) ? data.steps : [],
        easierTip: data.easierTip || '',
      });

      const speechBody = `${data.spokenSummary} ${(data.steps || []).join(' ')}`;
      void speakText(speechBody);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to find route right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header with Travel Illustration & Clear Demo Label */}
      <section className="rounded-3xl bg-[var(--sv-surface)] border border-[var(--sv-border)] p-5 sm:p-7 grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
        <div className="md:col-span-2 space-y-2.5">
          <p className="text-sm font-medium text-[var(--sv-ink-muted)]">
            Travel Saathi · Demo Sample Routes & Fares (Not Live GPS or Real-Time Schedules)
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">{ui.travelSaathiTitle}</h1>
          <p className="text-base text-[var(--sv-ink-muted)] leading-relaxed">
            Ask naturally where you want to go. SathiVaani explains bus connections, approximate
            demo fares, and walking steps calmly.
          </p>
        </div>
        <div className="rounded-2xl overflow-hidden border border-[var(--sv-border)] bg-[var(--sv-surface-elevated)] aspect-[4/3] max-h-44 w-full flex items-center justify-center">
          {!imgFailed ? (
            <img
              src={TRAVEL_ART}
              alt="Warm gouache illustration of an Indian city bus and railway station"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <Bus className="w-10 h-10 text-[var(--sv-green)]" aria-hidden="true" />
          )}
        </div>
      </section>

      {/* Voice & Text Journey Finder */}
      <section className="rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-5 sm:p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="travel-origin" className="text-sm font-bold text-[var(--sv-ink-muted)]">
              Starting From
            </label>
            <input
              id="travel-origin"
              type="text"
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
              className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] text-base"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="travel-dest" className="text-sm font-bold text-[var(--sv-ink-muted)]">
              Where Do You Want to Go?
            </label>
            <input
              id="travel-dest"
              type="text"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="e.g. Railway Station, Tirupati Bus Stand, Hospital"
              className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] text-base"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (voiceState === 'listening') {
                stopListening();
              } else {
                startListening((spoken) => {
                  setDestination(spoken);
                  void askTravelPlan(spoken);
                });
              }
            }}
            className="min-h-[48px] px-5 py-3 rounded-xl bg-[var(--sv-peach-soft)] border border-[var(--sv-terracotta)]/30 font-semibold text-base inline-flex items-center gap-2 cursor-pointer"
          >
            <Mic className="w-5 h-5 text-[var(--sv-terracotta)]" aria-hidden="true" />
            <span>{voiceState === 'listening' ? 'Tap to Finish' : 'Speak Destination'}</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void askTravelPlan()}
            className="min-h-[48px] px-6 py-3 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-base inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="w-4 h-4" aria-hidden="true" />
            )}
            <span>Find Demo Route</span>
          </button>

          <button
            type="button"
            aria-pressed={slowMode}
            onClick={() => setSlowMode((v) => !v)}
            className={`min-h-[48px] px-4 py-2.5 rounded-xl border text-sm font-semibold cursor-pointer ${
              slowMode
                ? 'bg-[var(--sv-sage-soft)] border-[var(--sv-green)] text-[var(--sv-ink)]'
                : 'bg-[var(--sv-surface)] border-[var(--sv-border)] text-[var(--sv-ink-muted)]'
            }`}
          >
            Slow Step-by-Step: {slowMode ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            'How can I reach the railway station?',
            'I want to go to Tirupati bus stand',
            'Is there an easier route?',
            'Explain the journey slowly',
          ].map((sampleQ) => (
            <button
              key={sampleQ}
              type="button"
              onClick={() =>
                void askTravelPlan(sampleQ, sampleQ.includes('slowly') ? true : slowMode)
              }
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] hover:border-[var(--sv-green)] text-sm font-medium cursor-pointer"
            >
              “{sampleQ}”
            </button>
          ))}
        </div>

        {errorMsg && (
          <p role="alert" className="p-3 rounded-xl bg-[var(--sv-danger-bg)] text-[var(--sv-danger)] text-sm font-medium">
            {errorMsg}
          </p>
        )}
      </section>

      {/* AI Guided Explanation Banner (when asked) */}
      {customPlan && (
        <section className="rounded-3xl bg-[var(--sv-sage-soft)] border-2 border-[var(--sv-green)]/40 p-6 space-y-4">
          <div className="space-y-1">
            <p className="text-xs font-bold text-[var(--sv-green)]">
              SPOKEN ROUTE GUIDANCE · DEMO DATA
            </p>
            <p className="text-lg font-medium leading-relaxed">{customPlan.spokenSummary}</p>
          </div>
          {customPlan.steps.length > 0 && (
            <ol className="space-y-2 list-decimal list-inside text-base">
              {customPlan.steps.map((st, idx) => (
                <li key={idx} className="leading-relaxed">
                  {st}
                </li>
              ))}
            </ol>
          )}
          {customPlan.easierTip && (
            <p className="text-sm text-[var(--sv-ink-muted)]">
              <strong>Easier option note:</strong> {customPlan.easierTip}
            </p>
          )}
          <SpeechControlsBar
            textToSpeak={`${customPlan.spokenSummary} ${customPlan.steps.join(' ')}`}
          />
        </section>
      )}

      {/* Sample Routes Selector + Detailed Route Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 space-y-3">
          <h2 className="font-display text-lg font-bold">Sample & Saved Routes</h2>
          {routes.map((r) => {
            const active = activeRoute?.id === r.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setSelectedRouteId(r.id);
                  setOrigin(r.origin);
                  setDestination(r.destination);
                }}
                className={`w-full p-4 rounded-2xl border text-start transition-colors space-y-1.5 cursor-pointer ${
                  active
                    ? 'bg-[var(--sv-sage-soft)] border-2 border-[var(--sv-green)]'
                    : 'bg-[var(--sv-surface-elevated)] border-[var(--sv-border)] hover:bg-[var(--sv-surface)]'
                }`}
              >
                <p className="font-bold text-base">
                  {r.origin} → {r.destination}
                </p>
                <p className="text-sm text-[var(--sv-ink-muted)] tabular-nums">
                  {r.modeSummary} · {r.durationLabel} · {r.fareLabel}
                </p>
              </button>
            );
          })}
        </div>

        {activeRoute && (
          <section className="lg:col-span-8 rounded-3xl bg-[var(--sv-surface-elevated)] border border-[var(--sv-border)] p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[var(--sv-border)]">
              <div className="space-y-1">
                <p className="text-xs font-bold text-[var(--sv-terracotta)]">
                  DEMO ROUTE CARD · SAMPLE SCHEDULE
                </p>
                <h2 className="font-display text-2xl font-bold">
                  {activeRoute.origin} → {activeRoute.destination}
                </h2>
                <p className="text-base text-[var(--sv-ink-muted)]">{activeRoute.modeSummary}</p>
              </div>
              <button
                type="button"
                onClick={() => toggleSaveRoute(activeRoute.id)}
                aria-pressed={activeRoute.saved}
                className={`min-h-[44px] px-4 py-2 rounded-xl border text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${
                  activeRoute.saved
                    ? 'bg-[var(--sv-sage-soft)] border-[var(--sv-green)] text-[var(--sv-green)]'
                    : 'bg-[var(--sv-surface)] border-[var(--sv-border)]'
                }`}
              >
                <Bookmark className="w-4 h-4" aria-hidden="true" />
                <span>{activeRoute.saved ? 'Saved Journey' : 'Save Journey'}</span>
              </button>
            </div>

            {/* Key Journey Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-2xl bg-[var(--sv-surface)] border border-[var(--sv-border)]">
              <div>
                <p className="text-xs font-semibold text-[var(--sv-ink-muted)]">Estimated Time</p>
                <p className="font-display text-xl font-bold tabular-nums flex items-center gap-1.5 mt-0.5">
                  <Clock className="w-4 h-4 text-[var(--sv-green)]" aria-hidden="true" />
                  <span>{activeRoute.durationLabel}</span>
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-[var(--sv-ink-muted)]">Sample Fare</p>
                <p className="font-display text-xl font-bold tabular-nums mt-0.5">
                  {activeRoute.fareLabel}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-[var(--sv-ink-muted)]">Connections</p>
                <p className="font-display text-xl font-bold tabular-nums mt-0.5">
                  {activeRoute.transfersCount === 0
                    ? 'Direct (No transfer)'
                    : `${activeRoute.transfersCount} bus change`}
                </p>
              </div>
            </div>

            <p className="text-sm text-[var(--sv-ink-muted)]">{activeRoute.departureNote}</p>

            {/* Step-by-Step Numbered Journey */}
            <div className="space-y-3">
              <h3 className="font-display text-lg font-bold">Step-by-Step Instructions</h3>
              <ol className="space-y-3">
                {activeRoute.steps.map((step) => (
                  <li
                    key={step.stepNumber}
                    className="p-4 rounded-2xl bg-[var(--sv-surface)]/70 border border-[var(--sv-border)] flex items-start gap-4"
                  >
                    <span className="w-10 h-10 rounded-full bg-[var(--sv-green)] text-white font-bold flex items-center justify-center shrink-0 tabular-nums">
                      {step.stepNumber}
                    </span>
                    <div className="space-y-1 flex-1">
                      <p className="font-bold text-base flex items-center gap-2">
                        {step.mode === 'walk' ? (
                          <Footprints className="w-4 h-4 text-[var(--sv-terracotta)]" aria-hidden="true" />
                        ) : step.mode === 'train' ? (
                          <TrainFront className="w-4 h-4 text-[var(--sv-green)]" aria-hidden="true" />
                        ) : (
                          <Bus className="w-4 h-4 text-[var(--sv-green)]" aria-hidden="true" />
                        )}
                        <span>{step.instruction}</span>
                      </p>
                      <p className="text-sm text-[var(--sv-ink-muted)]">{step.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--sv-peach-soft)] border border-[var(--sv-terracotta)]/25 flex items-start gap-3">
              <MapPin className="w-5 h-5 text-[var(--sv-terracotta)] shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-sm">
                <strong>Easier alternative:</strong> {activeRoute.easierAlternative}
              </p>
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                onClick={() => speakRoute(activeRoute, false)}
                className="min-h-[48px] px-5 py-3 rounded-xl bg-[var(--sv-green)] hover:bg-[var(--sv-green-hover)] text-white font-semibold text-base inline-flex items-center gap-2 cursor-pointer"
              >
                <Volume2 className="w-5 h-5" aria-hidden="true" />
                <span>Speak Directions</span>
              </button>
              <button
                type="button"
                onClick={() => speakRoute(activeRoute, true)}
                className="min-h-[48px] px-5 py-3 rounded-xl bg-[var(--sv-sage-soft)] border border-[var(--sv-green)]/35 font-semibold text-base inline-flex items-center gap-2 cursor-pointer"
              >
                <Repeat className="w-5 h-5 text-[var(--sv-green)]" aria-hidden="true" />
                <span>Repeat Journey Slowly</span>
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
