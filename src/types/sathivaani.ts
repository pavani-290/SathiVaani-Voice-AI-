export type PageId =
  | 'home'
  | 'voice'
  | 'bills'
  | 'messages'
  | 'travel'
  | 'notifications'
  | 'settings';

export type SpeechSpeed = 0.75 | 0.9 | 1.0 | 1.15;

export type BillCategory = 'electricity' | 'water' | 'gas' | 'mobile' | 'internet';
export type BillStatus = 'due_soon' | 'upcoming' | 'overdue' | 'paid';

export interface BillItem {
  id: string;
  category: BillCategory;
  title: string;
  provider: string;
  accountNumber: string;
  amount: number;
  lastMonthAmount?: number;
  dueDateLabel: string;
  daysLeftLabel: string;
  status: BillStatus;
  lateFeeNote: string;
  usageSummary: string;
  paymentOptions: string[];
  paidOn?: string;
}

export type RiskLevel = 'info' | 'caution' | 'suspicious';

export interface SampleMessage {
  id: string;
  title: string;
  category: string;
  sender: string;
  receivedAt: string;
  text: string;
  defaultRisk: RiskLevel;
}

export interface MessageAnalysis {
  meaning: string;
  amountInvolved: string;
  whatHappened: string;
  actionRequired: string;
  suspiciousCheck: string;
  nextSteps: string;
  riskLevel: RiskLevel;
  summaryForSpeech: string;
}

export interface TravelStep {
  stepNumber: number;
  mode: 'walk' | 'bus' | 'train' | 'auto';
  instruction: string;
  detail: string;
}

export interface TravelRoute {
  id: string;
  origin: string;
  destination: string;
  modeSummary: string;
  durationLabel: string;
  fareLabel: string;
  transfersCount: number;
  departureNote: string;
  easierAlternative: string;
  steps: TravelStep[];
  saved: boolean;
}

export type NotificationPriority = 'urgent' | 'upcoming' | 'informational';

export interface NotificationItem {
  id: string;
  priority: NotificationPriority;
  title: string;
  description: string;
  timeLabel: string;
  targetPage: PageId;
  targetId?: string;
  dismissed: boolean;
}

export interface UserPreferences {
  onboardingComplete: boolean;
  languageId: string;
  largeText: boolean;
  highContrast: boolean;
  voiceAssistance: boolean;
  preferAiVoice: boolean;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  speechSpeed: SpeechSpeed;
  simplifiedMode: boolean;
  screenReaderMode: boolean;
  reducedMotion: boolean;
  darkMode: boolean;
  interests: Array<'bills' | 'messages' | 'travel' | 'reminders'>;
  preferredDestination: string;
  proactiveSuggestions: boolean;
  notificationFrequency: 'calm' | 'regular' | 'minimal';
  billRemindersEnabled: boolean;
  dailyGreetingEnabled: boolean;
}

export type VoiceState =
  | 'ready'
  | 'listening'
  | 'processing'
  | 'responding'
  | 'completed'
  | 'error';

export interface ConversationTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  actionType?: string;
  targetId?: string;
}

export type VoiceInputSource = 'voice' | 'transcribed' | 'live' | 'text';

export interface VoiceInteractionEntry {
  id: string;
  userTranscript: string;
  aiResponse: string;
  timestamp: string;
  languageId: string;
  languageName: string;
  source: VoiceInputSource;
}

