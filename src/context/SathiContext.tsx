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
  VoiceInputSource,
  VoiceInteractionEntry,
  VoiceState,
} from '../types/sathivaani';

const PREFS_STORAGE_KEY = 'sathivaani_prefs_v1';
const DEMO_STATE_KEY = 'sathivaani_demo_v1';
const VOICE_HISTORY_KEY = 'sathivaani_voice_history_v1';
const MAX_VOICE_HISTORY = 5;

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
  voiceHistory: VoiceInteractionEntry[];
  recordVoiceInteraction: (entry: {
    userTranscript: string;
    aiResponse: string;
    source: VoiceInputSource;
  }) => void;
  clearVoiceHistory: () => void;
  isSpeaking: boolean;
  isSpeechPaused: boolean;
  lastSpokenText: string;
  speakText: (text: string, overrideLang?: LanguageOption, forceSpeak?: boolean) => Promise<void>;
  speakLocalized: (
    englishOrSourceText: string,
    overrideLang?: LanguageOption,
    forceSpeak?: boolean
  ) => Promise<void>;
  pauseSpeech: () => void;
  resumeSpeech: () => void;
  stopSpeech: () => void;
  repeatLastSpeech: () => void;
  startListening: (onTranscriptReady?: (transcript: string) => void) => void;
  stopListening: () => void;
  continuousVoice: boolean;
  startVoiceConversation: () => void;
  stopVoiceConversation: () => void;
  sendToAssistant: (userText: string, source?: VoiceInputSource) => Promise<void>;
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

function loadStoredVoiceHistory(): VoiceInteractionEntry[] {
  try {
    const raw = localStorage.getItem(VOICE_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is VoiceInteractionEntry =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof item.id === 'string' &&
              typeof item.userTranscript === 'string' &&
              typeof item.aiResponse === 'string'
          )
      )
      .slice(0, MAX_VOICE_HISTORY);
  } catch {
    return [];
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
  const [voiceHistory, setVoiceHistory] = useState<VoiceInteractionEntry[]>(loadStoredVoiceHistory);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isSpeechPaused, setIsSpeechPaused] = useState(false);
  const [lastSpokenText, setLastSpokenText] = useState('');
  const [srAnnouncement, setSrAnnouncement] = useState('');
  const [continuousVoice, setContinuousVoice] = useState(false);
  const translationCacheRef = React.useRef<Record<string, string>>({});
  const conversationRef = React.useRef<ConversationTurn[]>([]);
  conversationRef.current = conversation;
  const continuousVoiceRef = React.useRef(false);
  const chatAbortRef = React.useRef<AbortController | null>(null);
  const autoRelistenTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const emptyListenCountRef = React.useRef(0);
  const startListeningRef = React.useRef<(onTranscriptReady?: (transcript: string) => void) => void>(() => {});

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

  useEffect(() => {
    try {
      localStorage.setItem(VOICE_HISTORY_KEY, JSON.stringify(voiceHistory));
    } catch {
      // ignore
    }
  }, [voiceHistory]);

  const recordVoiceInteraction = useCallback(
    (entry: { userTranscript: string; aiResponse: string; source: VoiceInputSource }) => {
      const userTranscript = entry.userTranscript.trim();
      const aiResponse = entry.aiResponse.trim();
      if (!userTranscript || !aiResponse) return;

      const newItem: VoiceInteractionEntry = {
        id: `vh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userTranscript,
        aiResponse,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        languageId: language.id,
        languageName: language.nativeName,
        source: entry.source,
      };

      setVoiceHistory((prev) => [newItem, ...prev].slice(0, MAX_VOICE_HISTORY));
    },
    [language.id, language.nativeName]
  );

  const clearVoiceHistory = useCallback(() => {
    setVoiceHistory([]);
  }, []);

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
    async (text: string, overrideLang?: LanguageOption, forceSpeak = false) => {
      const targetLang = overrideLang ?? language;
      setLastSpokenText(text);
      if (!prefs.voiceAssistance && !overrideLang && !forceSpeak) {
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
    async (sourceText: string, overrideLang?: LanguageOption, forceSpeak = true) => {
      const targetLang = overrideLang ?? language;
      const clean = sourceText.trim();
      if (!clean) return;

      if (targetLang.id === 'en' && /^[\x00-\x7F\s₹—–’‘“”•·]+$/.test(clean)) {
        await speakText(clean, targetLang, forceSpeak);
        return;
      }

      const cacheKey = `${targetLang.id}:${clean}`;
      const cached = translationCacheRef.current[cacheKey];
      if (cached) {
        await speakText(cached, targetLang, forceSpeak);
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
        await speakText(finalText, targetLang, forceSpeak);
      } catch {
        await speakText(clean, targetLang, forceSpeak);
      }
    },
    [language, speakText]
  );

  const repeatLastSpeech = useCallback(() => {
    if (lastSpokenText) {
      void speakText(lastSpokenText, language, true);
    }
  }, [lastSpokenText, language, speakText]);

  const sendToAssistant = useCallback(
    async (userText: string, source: VoiceInputSource = 'text') => {
      const clean = userText.trim();
      if (!clean) return;

      if (autoRelistenTimerRef.current) {
        clearTimeout(autoRelistenTimerRef.current);
        autoRelistenTimerRef.current = null;
      }
      if (chatAbortRef.current) {
        chatAbortRef.current.abort();
        chatAbortRef.current = null;
      }

      const controller = new AbortController();
      chatAbortRef.current = controller;

      speechService.unlockAudio();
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

      const nextHistory = [...conversationRef.current, userTurn];
      setConversation((prev) => [...prev, userTurn]);

      try {
        const resp = await fetch('/api/assistant/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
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
              })),
              savedRoutes: routes.map((r) => ({
                id: r.id,
                origin: r.origin,
                destination: r.destination,
                modeSummary: r.modeSummary,
                durationLabel: r.durationLabel,
                fareLabel: r.fareLabel,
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

        if (controller.signal.aborted) return;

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

        emptyListenCountRef.current = 0;
        setConversation((prev) => [...prev, assistantTurn]);
        recordVoiceInteraction({
          userTranscript: clean,
          aiResponse: data.reply,
          source,
        });
        setVoiceState('responding');
        announce(data.reply);

        if (prefs.voiceAssistance || continuousVoiceRef.current) {
          await speakText(data.reply, language, true);
        } else {
          setLastSpokenText(data.reply);
          setVoiceState('completed');
        }

        if (continuousVoiceRef.current && !controller.signal.aborted) {
          autoRelistenTimerRef.current = setTimeout(() => {
            autoRelistenTimerRef.current = null;
            if (continuousVoiceRef.current) {
              startListeningRef.current();
            }
          }, 260);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        const msg = err instanceof Error ? err.message : 'Something went wrong. Please try again.';
        setVoiceError(msg);
        setVoiceState('error');
        announce(msg);
        if (continuousVoiceRef.current) {
          continuousVoiceRef.current = false;
          setContinuousVoice(false);
        }
      } finally {
        if (chatAbortRef.current === controller) {
          chatAbortRef.current = null;
        }
      }
    },
    [
      stopSpeech,
      announce,
      language,
      activePage,
      bills,
      routes,
      notifications,
      prefs.voiceAssistance,
      speakText,
      recordVoiceInteraction,
    ]
  );

  const startListening = useCallback(
    (onTranscriptReady?: (transcript: string) => void) => {
      if (autoRelistenTimerRef.current) {
        clearTimeout(autoRelistenTimerRef.current);
        autoRelistenTimerRef.current = null;
      }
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
          emptyListenCountRef.current = 0;
          setLiveTranscript(finalText);
          if (onTranscriptReady) {
            onTranscriptReady(finalText);
          } else {
            void sendToAssistant(finalText, 'voice');
          }
        },
        onNoSpeech: continuousVoiceRef.current
          ? () => {
              if (!continuousVoiceRef.current) {
                setVoiceState('ready');
                return;
              }
              emptyListenCountRef.current += 1;
              if (emptyListenCountRef.current <= 5) {
                setLiveTranscript('Still listening — speak whenever you are ready...');
                autoRelistenTimerRef.current = setTimeout(() => {
                  autoRelistenTimerRef.current = null;
                  if (continuousVoiceRef.current) {
                    startListeningRef.current(onTranscriptReady);
                  }
                }, 250);
              } else {
                continuousVoiceRef.current = false;
                setContinuousVoice(false);
                setVoiceState('ready');
                setLiveTranscript('Voice conversation paused. Tap Start Voice Conversation to continue.');
              }
            }
          : undefined,
        onError: (msg) => {
          continuousVoiceRef.current = false;
          setContinuousVoice(false);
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

  startListeningRef.current = startListening;

  const stopListening = useCallback(() => {
    if (autoRelistenTimerRef.current) {
      clearTimeout(autoRelistenTimerRef.current);
      autoRelistenTimerRef.current = null;
    }
    speechService.stopListening();
    setVoiceState((prev) => (prev === 'listening' ? 'ready' : prev));
  }, []);

  const startVoiceConversation = useCallback(() => {
    speechService.unlockAudio();
    if (autoRelistenTimerRef.current) {
      clearTimeout(autoRelistenTimerRef.current);
      autoRelistenTimerRef.current = null;
    }
    emptyListenCountRef.current = 0;
    continuousVoiceRef.current = true;
    setContinuousVoice(true);
    announce('Voice conversation started. Speak naturally.');
    startListening();
  }, [announce, startListening]);

  const stopVoiceConversation = useCallback(() => {
    continuousVoiceRef.current = false;
    setContinuousVoice(false);
    emptyListenCountRef.current = 0;
    if (autoRelistenTimerRef.current) {
      clearTimeout(autoRelistenTimerRef.current);
      autoRelistenTimerRef.current = null;
    }
    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
      chatAbortRef.current = null;
    }
    speechService.stopListening();
    stopSpeech();
    setLiveTranscript('');
    setVoiceError('');
    setVoiceState('ready');
    announce('Voice conversation stopped.');
  }, [stopSpeech, announce]);

  const clearConversation = useCallback(() => {
    stopVoiceConversation();
    setConversation([]);
  }, [stopVoiceConversation]);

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
    setVoiceHistory([]);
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
        voiceHistory,
        recordVoiceInteraction,
        clearVoiceHistory,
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
        continuousVoice,
        startVoiceConversation,
        stopVoiceConversation,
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
