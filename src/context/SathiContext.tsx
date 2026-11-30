import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_PREFERENCES,
  INITIAL_BILLS,
  INITIAL_NOTIFICATIONS,
  INITIAL_ROUTES,
} from '../data/demoData';
import { getLanguageById, LanguageOption } from '../data/languages';
import { getUiStrings, UiStrings } from '../data/translations';
import { speechService } from '../services/speechService';
import {
  BillItem,
  ConversationTurn,
  NotificationItem,
  PageId,
  TravelRoute,
  UserPreferences,
  VoiceState,
} from '../types/sathivaani';

const PREFS_STORAGE_KEY = 'sathivaani_prefs_v1';
const DEMO_STATE_KEY = 'sathivaani_demo_v1';

interface SathiContextValue {
  prefs: UserPreferences;
  updatePrefs: (patch: Partial<UserPreferences>) => void;
  language: LanguageOption;
  ui: UiStrings;
  activePage: PageId;
  setActivePage: (page: PageId, focusItemId?: string) => void;
  focusedItemId: string | null;
  setFocusedItemId: (id: string | null) => void;
  bills: BillItem[];
  markBillPaidDemo: (billId: string) => void;
  routes: TravelRoute[];
  toggleSaveRoute: (routeId: string) => void;
  notifications: NotificationItem[];
  dismissNotification: (id: string) => void;
  resetDemoData: () => void;
  voiceState: VoiceState;
  setVoiceState: (state: VoiceState) => void;
  liveTranscript: string;
  setLiveTranscript: (text: string) => void;
  voiceError: string;
  setVoiceError: (err: string) => void;
  conversation: ConversationTurn[];
  clearConversation: () => void;
  isSpeaking: boolean;
  isSpeechPaused: boolean;
  lastSpokenText: string;
  speakText: (text: string, overrideLang?: LanguageOption) => Promise<void>;
  speakLocalized: (englishOrSourceText: string, overrideLang?: LanguageOption) => Promise<void>;
  pauseSpeech: () => void;
  resumeSpeech: () => void;
  stopSpeech: () => void;
  repeatLastSpeech: () => void;
  startListening: (onTranscriptReady?: (transcript: string) => void) => void;
  stopListening: () => void;
  sendToAssistant: (userText: string) => Promise<void>;
  srAnnouncement: string;
  announce: (msg: string) => void;
}

const SathiContext = createContext<SathiContextValue | null>(null);

function loadStoredPrefs(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    return { ...DEFAULT_PREFERENCES, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function loadStoredDemo(): {
  bills: BillItem[];
  routes: TravelRoute[];
  notifications: NotificationItem[];
} {
  try {
    const raw = localStorage.getItem(DEMO_STATE_KEY);
    if (!raw) {
      return {
        bills: INITIAL_BILLS,
        routes: INITIAL_ROUTES,
        notifications: INITIAL_NOTIFICATIONS,
      };
    }
    const parsed = JSON.parse(raw);
    return {
      bills: Array.isArray(parsed.bills) ? parsed.bills : INITIAL_BILLS,
      routes: Array.isArray(parsed.routes) ? parsed.routes : INITIAL_ROUTES,
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : INITIAL_NOTIFICATIONS,
    };
  } catch {
    return {
      bills: INITIAL_BILLS,
      routes: INITIAL_ROUTES,
      notifications: INITIAL_NOTIFICATIONS,
    };
  }
}

export const SathiProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [prefs, setPrefs] = useState<UserPreferences>(loadStoredPrefs);
  const initialDemo = useMemo(loadStoredDemo, []);
  const [bills, setBills] = useState<BillItem[]>(initialDemo.bills);
  const [routes, setRoutes] = useState<TravelRoute[]>(initialDemo.routes);
  const [notifications, setNotifications] = useState<NotificationItem[]>(initialDemo.notifications);

  const [activePage, setActivePageState] = useState<PageId>('home');
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null);

  const [voiceState, setVoiceState] = useState<VoiceState>('ready');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [conversation, setConversation] = useState<ConversationTurn[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isSpeechPaused, setIsSpeechPaused] = useState(false);
  const [lastSpokenText, setLastSpokenText] = useState('');
  const [srAnnouncement, setSrAnnouncement] = useState('');
  const translationCacheRef = React.useRef<Record<string, string>>({});

  const language = useMemo(() => getLanguageById(prefs.languageId), [prefs.languageId]);
  const ui = useMemo(() => getUiStrings(prefs.languageId), [prefs.languageId]);

  const announce = useCallback((msg: string) => {
    setSrAnnouncement('');
    requestAnimationFrame(() => setSrAnnouncement(msg));
  }, []);

  const updatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage limits
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dir = language.dir;
    root.lang = language.bcp47;
    root.classList.toggle('large-text', prefs.largeText);
    root.classList.toggle('high-contrast', prefs.highContrast);
    root.classList.toggle('reduced-motion', prefs.reducedMotion);
    root.classList.toggle('dark', prefs.darkMode);
  }, [language, prefs.largeText, prefs.highContrast, prefs.reducedMotion, prefs.darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(DEMO_STATE_KEY, JSON.stringify({ bills, routes, notifications }));
    } catch {
      // ignore
    }
  }, [bills, routes, notifications]);

  const setActivePage = useCallback((page: PageId, focusItemId?: string) => {
    setActivePageState(page);
    setFocusedItemId(focusItemId ?? null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const stopSpeech = useCallback(() => {
    speechService.stopSpeaking();
    setIsSpeaking(false);
    setIsSpeechPaused(false);
    setVoiceState((prev) => (prev === 'responding' ? 'completed' : prev));
  }, []);

  const pauseSpeech = useCallback(() => {
    speechService.pauseSpeaking();
    setIsSpeechPaused(true);
  }, []);

  const resumeSpeech = useCallback(() => {
    speechService.resumeSpeaking();
    setIsSpeechPaused(false);
  }, []);

  const speakText = useCallback(
    async (text: string, overrideLang?: LanguageOption) => {
      const targetLang = overrideLang ?? language;
      setLastSpokenText(text);
      if (!prefs.voiceAssistance && !overrideLang) {
        return;
      }
      setIsSpeechPaused(false);
      await speechService.speak({
        text,
        bcp47: targetLang.bcp47,
        languageName: targetLang.englishName,
        speed: prefs.speechSpeed,
        preferAiVoice: prefs.preferAiVoice,
        onStart: () => {
          setIsSpeaking(true);
        },
        onEnd: () => {
          setIsSpeaking(false);
          setIsSpeechPaused(false);
          setVoiceState((prev) => (prev === 'responding' ? 'completed' : prev));
        },
        onError: (msg) => {
          setIsSpeaking(false);
          setIsSpeechPaused(false);
          setVoiceError(msg);
        },
      });
    },
    [language, prefs.voiceAssistance, prefs.speechSpeed, prefs.preferAiVoice]
  );

  const speakLocalized = useCallback(
    async (sourceText: string, overrideLang?: LanguageOption) => {
      const targetLang = overrideLang ?? language;
      const clean = sourceText.trim();
      if (!clean) return;

      if (targetLang.id === 'en') {
        await speakText(clean, targetLang);
        return;
      }

      const cacheKey = `${targetLang.id}:${clean}`;
      const cached = translationCacheRef.current[cacheKey];
      if (cached) {
        await speakText(cached, targetLang);
        return;
      }

      try {
        const resp = await fetch('/api/assistant/localize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: clean,
            languageName: targetLang.englishName,
            nativeName: targetLang.nativeName,
            languageCode: targetLang.bcp47,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as { localizedText?: string };
        const finalText = data.localizedText?.trim() || clean;
        translationCacheRef.current[cacheKey] = finalText;
        await speakText(finalText, targetLang);
      } catch {
        await speakText(clean, targetLang);
      }
    },
    [language, speakText]
  );

  const repeatLastSpeech = useCallback(() => {
    if (lastSpokenText) {
      void speakText(lastSpokenText);
    }
  }, [lastSpokenText, speakText]);

  const sendToAssistant = useCallback(
    async (userText: string) => {
      const clean = userText.trim();
      if (!clean) return;

      stopSpeech();
      setVoiceError('');
      setVoiceState('processing');
      announce('Understanding your request');

      const userTurn: ConversationTurn = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: clean,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      const nextHistory = [...conversation, userTurn];
      setConversation(nextHistory);

      try {
        const resp = await fetch('/api/assistant/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: clean,
            languageCode: language.bcp47,
            languageName: language.englishName,
            nativeName: language.nativeName,
            activePage,
            history: nextHistory.slice(-6).map((t) => ({ role: t.role, text: t.text })),
            context: {
              bills: bills.map((b) => ({
                id: b.id,
                title: b.title,
                amount: b.amount,
                lastMonthAmount: b.lastMonthAmount,
                dueDateLabel: b.dueDateLabel,
                daysLeftLabel: b.daysLeftLabel,
                status: b.status,
                usageSummary: b.usageSummary,
                lateFeeNote: b.lateFeeNote,
              })),
              savedRoutes: routes.map((r) => ({
                id: r.id,
                origin: r.origin,
                destination: r.destination,
                modeSummary: r.modeSummary,
                durationLabel: r.durationLabel,
                fareLabel: r.fareLabel,
                steps: r.steps.map((s) => s.instruction),
              })),
              reminders: notifications
                .filter((n) => !n.dismissed)
                .map((n) => ({ id: n.id, title: n.title, priority: n.priority })),
            },
          }),
        });

        const data = (await resp.json().catch(() => ({}))) as {
          reply?: string;
          actionType?: string;
          targetId?: string;
          error?: string;
        };

        if (!resp.ok || !data.reply) {
          throw new Error(data.error || 'Unable to get a response right now.');
        }

        const assistantTurn: ConversationTurn = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          actionType: data.actionType,
          targetId: data.targetId,
        };

        setConversation((prev) => [...prev, assistantTurn]);
        setVoiceState('responding');
        announce(data.reply);

        if (prefs.voiceAssistance) {
          await speakText(data.reply);
        } else {
          setLastSpokenText(data.reply);
          setVoiceState('completed');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Something went wrong. Please try again.';
        setVoiceError(msg);
        setVoiceState('error');
        announce(msg);
      }
    },
    [
      stopSpeech,
      announce,
      conversation,
      language,
      activePage,
      bills,
      routes,
      notifications,
      prefs.voiceAssistance,
      speakText,
    ]
  );

  const startListening = useCallback(
    (onTranscriptReady?: (transcript: string) => void) => {
      stopSpeech();
      setVoiceError('');
      setLiveTranscript('');
      setVoiceState('listening');
      announce('Listening carefully');

      speechService.startListening({
        bcp47: language.bcp47,
        languageName: language.englishName,
        echoCancellation: prefs.echoCancellation,
        noiseSuppression: prefs.noiseSuppression,
        onInterim: (text) => {
          setLiveTranscript(text);
        },
        onFinal: (finalText) => {
          setLiveTranscript(finalText);
          if (onTranscriptReady) {
            onTranscriptReady(finalText);
          } else {
            void sendToAssistant(finalText);
          }
        },
        onError: (msg) => {
          setVoiceError(msg);
          setVoiceState('error');
          announce(msg);
        },
        onEnd: () => {
          setVoiceState((prev) => (prev === 'listening' ? 'ready' : prev));
        },
      });
    },
    [stopSpeech, announce, language, prefs.echoCancellation, prefs.noiseSuppression, sendToAssistant]
  );

  const stopListening = useCallback(() => {
    speechService.stopListening();
    setVoiceState('ready');
  }, []);

  const clearConversation = useCallback(() => {
    stopSpeech();
    setConversation([]);
    setLiveTranscript('');
    setVoiceError('');
    setVoiceState('ready');
  }, [stopSpeech]);

  const markBillPaidDemo = useCallback(
    (billId: string) => {
      const todayLabel = new Date().toLocaleDateString('en-IN', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      setBills((prev) =>
        prev.map((b) =>
          b.id === billId
            ? {
                ...b,
                status: 'paid',
                daysLeftLabel: 'Paid (Demo)',
                paidOn: todayLabel,
              }
            : b
        )
      );
      setNotifications((prev) =>
        prev.map((n) => (n.targetId === billId ? { ...n, dismissed: true } : n))
      );
    },
    []
  );

  const toggleSaveRoute = useCallback((routeId: string) => {
    setRoutes((prev) => prev.map((r) => (r.id === routeId ? { ...r, saved: !r.saved } : r)));
  }, []);

  const dismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, dismissed: true } : n)));
  }, []);

  const resetDemoData = useCallback(() => {
    stopSpeech();
    setBills(INITIAL_BILLS);
    setRoutes(INITIAL_ROUTES);
    setNotifications(INITIAL_NOTIFICATIONS);
    setConversation([]);
    setLiveTranscript('');
    setVoiceError('');
    setVoiceState('ready');
    updatePrefs({ ...DEFAULT_PREFERENCES, onboardingComplete: true });
    announce('Demo data has been reset to defaults.');
  }, [stopSpeech, updatePrefs, announce]);

  return (
    <SathiContext.Provider
      value={{
        prefs,
        updatePrefs,
        language,
        ui,
        activePage,
        setActivePage,
        focusedItemId,
        setFocusedItemId,
        bills,
        markBillPaidDemo,
        routes,
        toggleSaveRoute,
        notifications,
        dismissNotification,
        resetDemoData,
        voiceState,
        setVoiceState,
        liveTranscript,
        setLiveTranscript,
        voiceError,
        setVoiceError,
        conversation,
        clearConversation,
        isSpeaking,
        isSpeechPaused,
        lastSpokenText,
        speakText,
        speakLocalized,
        pauseSpeech,
        resumeSpeech,
        stopSpeech,
        repeatLastSpeech,
        startListening,
        stopListening,
        sendToAssistant,
        srAnnouncement,
        announce,
      }}
    >
      {children}
    </SathiContext.Provider>
  );
};

export function useSathi(): SathiContextValue {
  const ctx = useContext(SathiContext);
  if (!ctx) {
    throw new Error('useSathi must be used inside SathiProvider');
  }
  return ctx;
}
