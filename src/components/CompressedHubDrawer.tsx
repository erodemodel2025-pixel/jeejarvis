import React, { useState } from 'react';
import {
  X,
  Volume2,
  VolumeX,
  Check,
  Plus,
  BookOpen,
  FileSearch,
  ClipboardCheck,
  Repeat,
  Sigma,
  BarChart3,
  Timer,
  Terminal,
  MessageSquare,
  Trash2,
  Cpu,
  RefreshCw,
  Database,
  Search,
  Pencil,
  ShieldCheck,
  Sparkles,
  Bell,
  FolderSearch,
  Play,
  ShieldAlert,
  Activity,
  ChevronDown,
  Download,
  Laptop,
  Mail,
  Cloud,
  RotateCcw,
  Smartphone,
  LogIn,
  LogOut,
  Wifi,
  WifiOff,
  Sliders,
} from 'lucide-react';
import type { DailyMissionPlan } from '../jee/jeeIntelligenceEngine';
import { INTELLIGENCE_MODES, PERSONALITY_STYLE_CATALOG } from '../config/modelConfig';
import { JARVIS_WIDGET_CATALOG } from './widgets/JarvisWidgetsHub';
import { CREATOR_IDENTITY } from '../intelligence/creatorIdentity';
import { JarvisBrandLogo } from './JarvisBrandLogo';
import { memoryService, type ServerMemoryRecord } from '../services/memoryService';
import { companionClientService, type CompanionBridgeState } from '../services/companionClientService';
import { hybridSyncClient, type HybridSyncState } from '../services/hybridSyncClient';
import {
  getPersistentDeviceId,
  getPlatformBadgeLabel,
  requestNotificationPermissionSafely,
  sendCrossPlatformNotification,
} from '../services/platformBridge';
import {
  checkForNewGmailMessages,
  readGmailNotificationSettings,
  saveGmailNotificationSettings,
  triggerSampleGmailAlert,
} from '../services/gmailNotificationService';
import { PermissionCentrePanel } from './PermissionCentrePanel';
import type { GmailAuthState } from '../services/gmailAuthService';
import type {
  AdaptiveProfile,
  ApiProviderId,
  ApiProviderInfo,
  ApiRoutingMode,
  AutomationLogRecord,
  ConversationSummaryRecord,
  EducationBoard,
  FileSearchResultItem,
  FishTtsDiagnostics,
  FishVoiceOption,
  GeminiModelCatalogEntry,
  GmailNotificationSettings,
  HudIntensity,
  IntelligenceMode,
  JeeAnalyticsSummary,
  JeeOverlaySection,
  LanguageMode,
  ModelRouterConfig,
  PendingConfirmationRecord,
  PersonalityStyle,
  ReminderRecord,
  ResponseLengthPreference,
  SystemMetricsSnapshot,
  SystemPerformanceSnapshot,
  ThemePreference,
  UserPreferences,
  VoiceInputMode,
  VoiceMode,
  WidgetId,
} from '../types';

interface CompressedHubDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  voiceMode: VoiceMode;
  onChangeVoiceMode: (mode: VoiceMode) => void;
  intelligenceMode?: IntelligenceMode;
  onChangeIntelligenceMode?: (mode: IntelligenceMode) => void;
  personalityStyle?: PersonalityStyle;
  onChangePersonalityStyle?: (style: PersonalityStyle) => void;
  hybridSyncState?: HybridSyncState;
  educationBoard?: EducationBoard;
  onChangeEducationBoard?: (board: EducationBoard) => void;
  apiRoutingMode?: ApiRoutingMode;
  selectedApiProvider?: ApiProviderId | null;
  onChangeApiRouting?: (mode: ApiRoutingMode, provider: ApiProviderId | null) => void;
  offlineOllamaEnabled?: boolean;
  ollamaModel?: string;
  onChangeOllamaSettings?: (enabled: boolean, model: string) => void;
  widgets?: Record<string, { open: boolean; minimized: boolean }>;
  onToggleWidget?: (id: WidgetId) => void;
  languageMode: LanguageMode;
  onChangeLanguageMode: (lang: LanguageMode) => void;
  voiceInputMode: VoiceInputMode;
  onChangeVoiceInputMode: (mode: VoiceInputMode) => void;
  classroomMode: boolean;
  onToggleClassroomMode: () => void;
  handsFreeMode: boolean;
  onToggleHandsFreeMode: () => void;
  silenceThresholdMs: number;
  onChangeSilenceThresholdMs: (ms: number) => void;
  responseLength: ResponseLengthPreference;
  onChangeResponseLength: (len: ResponseLengthPreference) => void;
  careerFairMode: boolean;
  onToggleCareerFairMode: () => void;
  smartBoardMode: boolean;
  onToggleSmartBoardMode: () => void;
  theme: ThemePreference;
  onToggleTheme: () => void;
  availableVoices: FishVoiceOption[];
  selectedVoiceId: string;
  onSelectVoice: (voiceId: string, voiceName?: string) => void;
  onTestVoice?: (voiceId: string, voiceName?: string, sampleText?: string) => Promise<void>;
  ttsDiagnostics?: FishTtsDiagnostics;
  onAddCustomVoice: (raw: string) => Promise<void>;
  isMuted: boolean;
  onToggleMute: () => void;
  speechSpeed: number;
  onChangeSpeechSpeed: (speed: number) => void;
  speechVolume: number;
  onChangeSpeechVolume: (volume: number) => void;
  hudIntensity: HudIntensity;
  onChangeHudIntensity: (intensity: HudIntensity) => void;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  displayIntro: boolean;
  onToggleDisplayIntro: () => void;
  onReplayIntro?: () => void;
  onOpenOnboarding?: () => void;
  analytics: JeeAnalyticsSummary | null;
  mission: DailyMissionPlan | null;
  onOpenOverlay: (section: Exclude<JeeOverlaySection, 'none'>) => void;
  onOpenHistory: () => void;
  onClearConversation: () => void;
  onOpenDevDrawer: () => void;
  sessionId: string;
  conversationSummary: ConversationSummaryRecord | null;
  onSummaryUpdated: (summary: ConversationSummaryRecord | null) => void;
  onPreferencesSynced?: (prefs: UserPreferences) => void;
  educationalMode?: 'standard' | 'fast' | 'socratic' | 'mcq';
  onChangeEducationalMode?: (mode: 'standard' | 'fast' | 'socratic' | 'mcq') => void;
  memoryEnabled?: boolean;
  onToggleMemoryEnabled?: () => void;
  companionState?: CompanionBridgeState;
  onConnectCompanion?: (url: string, token: string) => Promise<{ ok: boolean; error?: string }>;
  onDisconnectCompanion?: () => void;
  gmailState?: GmailAuthState;
  onConnectGmail?: (includeSend?: boolean, includeCalendar?: boolean) => void;
  onDisconnectGmail?: () => Promise<void> | void;
  onOpenEmailWorkspace?: () => void;
  onNotice?: (message: string) => void;
}

const VOICE_MODES: Array<{ id: VoiceMode; label: string }> = [
  { id: 'study', label: 'Normal AI' },
  { id: 'jee', label: 'JEE Tutor' },
  { id: 'rapid_fire', label: 'Rapid Fire' },
  { id: 'doubt', label: 'Doubt Solver' },
  { id: 'revision', label: 'Revision' },
];

const EDUCATIONAL_MODES: Array<{ id: 'standard' | 'fast' | 'socratic' | 'mcq'; label: string }> = [
  { id: 'standard', label: 'Standard' },
  { id: 'fast', label: 'Fast' },
  { id: 'socratic', label: 'Socratic' },
  { id: 'mcq', label: 'MCQ' },
];

const EDUCATION_BOARDS: EducationBoard[] = ['NCERT', 'Tamil Nadu State Board', 'CBSE', 'JEE/NEET'];

const ROUTABLE_PROVIDERS: Array<{ id: ApiProviderId; label: string }> = [
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'groq', label: 'Groq LPU' },
  { id: 'cerebras', label: 'Cerebras' },
  { id: 'openrouter', label: 'OpenRouter' },
  { id: 'workers_ai', label: 'Cloudflare Workers AI' },
  { id: 'openai', label: 'OpenAI GPT' },
  { id: 'claude', label: 'Anthropic Claude' },
  { id: 'grok', label: 'xAI Grok' },
  { id: 'ollama', label: 'Local Ollama (Offline)' },
];

const LANGUAGES: Array<{ id: LanguageMode; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'en', label: 'English' },
  { id: 'en-IN', label: 'English (IN)' },
  { id: 'tanglish', label: 'Tanglish' },
  { id: 'ta', label: 'Tamil' },
  { id: 'hi', label: 'Hindi' },
];

const INPUT_MODES: Array<{ id: VoiceInputMode; label: string }> = [
  { id: 'push_to_talk', label: 'Hold Mic' },
  { id: 'tap_to_talk', label: 'Tap Mic' },
  { id: 'wake_word', label: 'Hey JEE JARVIS' },
];

const LENGTH_OPTIONS: Array<{ id: ResponseLengthPreference; label: string }> = [
  { id: 'short', label: 'Short' },
  { id: 'normal', label: 'Normal' },
  { id: 'detailed', label: 'Detailed' },
];

export const CompressedHubDrawer: React.FC<CompressedHubDrawerProps> = ({
  isOpen,
  onClose,
  voiceMode,
  onChangeVoiceMode,
  intelligenceMode = 'fast',
  onChangeIntelligenceMode,
  personalityStyle = 'professional',
  onChangePersonalityStyle,
  hybridSyncState,
  educationBoard = 'NCERT',
  onChangeEducationBoard,
  apiRoutingMode = 'auto',
  selectedApiProvider = null,
  onChangeApiRouting,
  offlineOllamaEnabled = false,
  ollamaModel = 'llama3.2',
  onChangeOllamaSettings,
  widgets,
  onToggleWidget,
  languageMode,
  onChangeLanguageMode,
  voiceInputMode,
  onChangeVoiceInputMode,
  classroomMode,
  onToggleClassroomMode,
  handsFreeMode,
  onToggleHandsFreeMode,
  silenceThresholdMs,
  onChangeSilenceThresholdMs,
  responseLength,
  onChangeResponseLength,
  smartBoardMode,
  onToggleSmartBoardMode,
  theme,
  onToggleTheme,
  availableVoices,
  selectedVoiceId,
  onSelectVoice,
  onTestVoice,
  ttsDiagnostics,
  onAddCustomVoice,
  isMuted,
  onToggleMute,
  speechSpeed,
  onChangeSpeechSpeed,
  speechVolume,
  onChangeSpeechVolume,
  reducedMotion,
  onToggleReducedMotion,
  displayIntro,
  onToggleDisplayIntro,
  onReplayIntro,
  onOpenOnboarding,
  analytics,
  onOpenOverlay,
  onOpenHistory,
  onClearConversation,
  onOpenDevDrawer,
  sessionId,
  conversationSummary,
  onSummaryUpdated,
  onPreferencesSynced,
  educationalMode = 'standard',
  onChangeEducationalMode,
  memoryEnabled = true,
  onToggleMemoryEnabled,
  companionState,
  onConnectCompanion,
  onDisconnectCompanion,
  gmailState,
  onConnectGmail,
  onDisconnectGmail,
  onOpenEmailWorkspace,
  onNotice,
}) => {
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authEmail, setAuthEmail] = useState<string>('');
  const [authPassword, setAuthPassword] = useState<string>('');
  const [authDisplayName, setAuthDisplayName] = useState<string>('');
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncingNow, setSyncingNow] = useState<boolean>(false);
  const [gmailAllowSendOptIn, setGmailAllowSendOptIn] = useState<boolean>(false);
  const [gmailAllowCalendarOptIn, setGmailAllowCalendarOptIn] = useState<boolean>(false);
  const [voiceSampleText, setVoiceSampleText] = useState<string>(
    'Hello, I am JEE JARVIS speaking with this exact Fish Audio voice.'
  );
  const [testingVoiceId, setTestingVoiceId] = useState<string | null>(null);
  const [gmailNotifSettings, setGmailNotifSettings] = useState<GmailNotificationSettings>(() =>
    readGmailNotificationSettings()
  );
  const [checkingGmailNotif, setCheckingGmailNotif] = useState<boolean>(false);
  const [gmailNotifNotice, setGmailNotifNotice] = useState<string | null>(null);
  const [ollamaCheckStatus, setOllamaCheckStatus] = useState<{ checking: boolean; running: boolean | null; models: string[]; error?: string }>({
    checking: false,
    running: null,
    models: [],
  });
  const [disconnectingGmail, setDisconnectingGmail] = useState<boolean>(false);
  const [companionUrlInput, setCompanionUrlInput] = useState<string>(companionState?.url || 'http://127.0.0.1:8765');
  const [companionTokenInput, setCompanionTokenInput] = useState<string>('');
  const [companionConnectStatus, setCompanionConnectStatus] = useState<string | null>(null);
  const [connectingCompanion, setConnectingCompanion] = useState<boolean>(false);
  const [customVoiceInput, setCustomVoiceInput] = useState<string>('');
  const [providerList, setProviderList] = useState<ApiProviderInfo[]>([]);
  const [loadingProviders, setLoadingProviders] = useState<boolean>(false);

  const [remindersList, setRemindersList] = useState<ReminderRecord[]>([]);
  const [newReminderInput, setNewReminderInput] = useState<string>('');
  const [workflowsList, setWorkflowsList] = useState<Array<{ id: string; name: string; description: string; requiresConfirmation: boolean }>>([]);
  const [automationLogs, setAutomationLogs] = useState<AutomationLogRecord[]>([]);
  const [systemMetrics, setSystemMetrics] = useState<SystemMetricsSnapshot | null>(null);
  const [fileSearchQuery, setFileSearchQuery] = useState<string>('');
  const [fileSearchResults, setFileSearchResults] = useState<FileSearchResultItem[]>([]);
  const [searchingFiles, setSearchingFiles] = useState<boolean>(false);
  const [hubToolNotice, setHubToolNotice] = useState<string | null>(null);
  const [hubPendingConfirm, setHubPendingConfirm] = useState<PendingConfirmationRecord | null>(null);

  const [memoryQuery, setMemoryQuery] = useState<string>('');
  const [memories, setMemories] = useState<ServerMemoryRecord[]>([]);
  const [loadingMemories, setLoadingMemories] = useState<boolean>(false);
  const [newNoteText, setNewNoteText] = useState<string>('');
  const [editingMemoryId, setEditingMemoryId] = useState<number | null>(null);
  const [editingMemoryValue, setEditingMemoryValue] = useState<string>('');
  const [summarizing, setSummarizing] = useState<boolean>(false);

  const [freeModelsCatalog, setFreeModelsCatalog] = useState<GeminiModelCatalogEntry[]>([]);
  const [routerConfig, setRouterConfig] = useState<ModelRouterConfig | null>(null);
  const [budgetUsage, setBudgetUsage] = useState<{
    geminiRequestsToday: number;
    geminiTokensToday: number;
    dailyRequestBudget: number;
    dailyTokenBudget: number;
    budgetExceeded: boolean;
  } | null>(null);
  const [savingPrefs, setSavingPrefs] = useState<boolean>(false);
  const [adaptiveProfile, setAdaptiveProfile] = useState<AdaptiveProfile | null>(null);
  const [resettingAdaptive, setResettingAdaptive] = useState<boolean>(false);
  const [exportingData, setExportingData] = useState<boolean>(false);
  const [performanceSnap, setPerformanceSnap] = useState<SystemPerformanceSnapshot | null>(null);
  const [capabilitySummary, setCapabilitySummary] = useState<{
    total: number;
    availableCount: number;
    groupsCount: number;
  } | null>(null);
  const [runningRecovery, setRunningRecovery] = useState<boolean>(false);
  const [recoveryStatus, setRecoveryStatus] = useState<string | null>(null);

  const loadProviders = React.useCallback(async (forceHealth = false) => {
    setLoadingProviders(true);
    try {
      const res = forceHealth
        ? await fetch('/api/providers/health-check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ force: true }),
          })
        : await fetch('/api/providers');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.providers)) {
          setProviderList(data.providers);
        }
      }
    } catch {
      // ignore offline
    } finally {
      setLoadingProviders(false);
    }
  }, []);

  const loadMemories = React.useCallback(async (q = memoryQuery) => {
    setLoadingMemories(true);
    try {
      const items = await memoryService.searchMemories(q);
      setMemories(items);
    } finally {
      setLoadingMemories(false);
    }
  }, [memoryQuery]);

  const loadModelsAndBudget = React.useCallback(async () => {
    try {
      const res = await fetch('/api/models');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.models)) setFreeModelsCatalog(data.models);
        if (data?.config) setRouterConfig(data.config);
        if (data?.usageSummary?.budget) setBudgetUsage(data.usageSummary.budget);
      }
    } catch {
      // ignore offline
    }
  }, []);

  const loadToolsPanelData = React.useCallback(async () => {
    try {
      const [remRes, wfRes, logRes, pcRes] = await Promise.all([
        fetch('/api/automation/reminders'),
        fetch('/api/automation/workflows'),
        fetch('/api/automation/logs'),
        fetch('/api/pc/status'),
      ]);
      if (remRes.ok) {
        const d = await remRes.json();
        if (Array.isArray(d?.reminders)) setRemindersList(d.reminders);
      }
      if (wfRes.ok) {
        const d = await wfRes.json();
        if (Array.isArray(d?.workflows)) setWorkflowsList(d.workflows);
      }
      if (logRes.ok) {
        const d = await logRes.json();
        if (Array.isArray(d?.logs)) setAutomationLogs(d.logs);
      }
      if (pcRes.ok) {
        const d = await pcRes.json();
        if (d?.metrics) setSystemMetrics(d.metrics);
      }
    } catch {
      // ignore offline
    }
  }, []);

  const loadAdaptiveAndDiagnostics = React.useCallback(async () => {
    try {
      const hdrs = hybridSyncClient.getAuthHeaders();
      const [prof, perfRes, capRes] = await Promise.all([
        memoryService.getAdaptiveProfile(),
        fetch('/api/system/performance', { credentials: 'include', headers: hdrs }),
        fetch('/api/capabilities?limit=1', { credentials: 'include', headers: hdrs }),
      ]);
      if (prof) setAdaptiveProfile(prof);
      if (perfRes.ok) {
        const d = await perfRes.json();
        if (d?.performance) setPerformanceSnap(d.performance);
      }
      if (capRes.ok) {
        const d = await capRes.json();
        if (d?.stats) {
          setCapabilitySummary({
            total: Number(d.stats.total || 0),
            availableCount: Number(d.stats.availableCount || 0),
            groupsCount: Number(d.stats.groupsCount || 0),
          });
        }
      }
    } catch {
      // ignore offline
    }
  }, []);

  React.useEffect(() => {
    if (isOpen && showAdvanced) {
      void loadProviders(false);
      void loadMemories(memoryQuery);
      void loadModelsAndBudget();
      void loadToolsPanelData();
      void loadAdaptiveAndDiagnostics();
    }
  }, [
    isOpen,
    showAdvanced,
    loadProviders,
    loadMemories,
    loadModelsAndBudget,
    loadToolsPanelData,
    loadAdaptiveAndDiagnostics,
    memoryQuery,
  ]);

  if (!isOpen) return null;

  const studyTools: Array<{
    id: Exclude<JeeOverlaySection, 'none'>;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'practice', label: 'Practice', icon: <BookOpen className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400" /> },
    { id: 'pyq', label: 'PYQs', icon: <FileSearch className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400" /> },
    { id: 'mock', label: 'Mock Test', icon: <ClipboardCheck className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400" /> },
    {
      id: 'revision',
      label: analytics && analytics.dueRevisionsCount > 0 ? `Revision (${analytics.dueRevisionsCount})` : 'Revision',
      icon: <Repeat className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400" />,
    },
    { id: 'formulas', label: 'Formulas', icon: <Sigma className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400" /> },
    { id: 'analytics', label: 'Progress', icon: <BarChart3 className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400" /> },
    { id: 'focus', label: 'Focus Timer', icon: <Timer className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400" /> },
  ];

  const handleVoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = customVoiceInput.trim();
    if (!val) return;
    await onAddCustomVoice(val);
    setCustomVoiceInput('');
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] flex items-center justify-center sm:items-start sm:justify-end p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-2xl bg-white dark:bg-[#090e1a] border border-slate-200 dark:border-white/10 shadow-2xl p-5 space-y-6 text-slate-900 dark:text-slate-100"
      >
        {/* Clean Header */}
        <div className="flex items-center justify-between border-b border-slate-200/80 dark:border-white/[0.08] pb-3.5">
          <div>
            <h2 className="font-display text-base font-semibold tracking-tight text-slate-900 dark:text-white">
              Settings
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Saved automatically
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="h-10 w-10 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/[0.06] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Section 1: Appearance */}
        <section aria-label="Appearance" className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Appearance
          </h3>
          <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] divide-y divide-slate-200/80 dark:divide-white/[0.06]">
            {/* Theme */}
            <div className="px-4 py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">Theme</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Choose light or dark mode</div>
              </div>
              <div className="inline-flex rounded-lg p-0.5 bg-slate-200/80 dark:bg-black/40 border border-slate-200 dark:border-white/10 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (theme !== 'dark') onToggleTheme();
                  }}
                  className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    theme === 'dark'
                      ? 'bg-white dark:bg-sky-500/25 text-slate-900 dark:text-cyan-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Dark
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (theme !== 'light') onToggleTheme();
                  }}
                  className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    theme === 'light'
                      ? 'bg-white dark:bg-sky-500/25 text-slate-900 dark:text-cyan-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Light
                </button>
              </div>
            </div>

            {/* Orb Animation */}
            <div className="px-4 py-3 flex items-center justify-between gap-4">
              <label htmlFor="setting-orb-animation" className="min-w-0 flex-1 cursor-pointer">
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">Orb Animation</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {reducedMotion ? 'Minimal static orb' : 'Smooth holographic motion'}
                </div>
              </label>
              <button
                id="setting-orb-animation"
                type="button"
                role="switch"
                aria-checked={!reducedMotion}
                aria-label="Orb Animation"
                onClick={onToggleReducedMotion}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                  !reducedMotion
                    ? 'bg-sky-600 dark:bg-cyan-500 border-sky-600 dark:border-cyan-500'
                    : 'bg-slate-300 dark:bg-white/15 border-slate-300 dark:border-white/15'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                    !reducedMotion ? 'translate-x-5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Startup Intro */}
            <div className="px-4 py-3 space-y-2.5">
              <div className="flex items-center justify-between gap-4">
                <label htmlFor="setting-display-intro" className="min-w-0 flex-1 cursor-pointer">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">Startup Intro</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Play classic dot-matrix & music reveal on startup
                  </div>
                </label>
                <button
                  id="setting-display-intro"
                  type="button"
                  role="switch"
                  aria-checked={displayIntro}
                  aria-label="Startup Intro"
                  onClick={onToggleDisplayIntro}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                    displayIntro
                      ? 'bg-sky-600 dark:bg-cyan-500 border-sky-600 dark:border-cyan-500'
                      : 'bg-slate-300 dark:bg-white/15 border-slate-300 dark:border-white/15'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                      displayIntro ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {(onReplayIntro || onOpenOnboarding) && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {onReplayIntro && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onReplayIntro();
                      }}
                      className="h-8 px-3 rounded-lg border border-sky-500/35 bg-sky-500/10 dark:bg-cyan-500/10 text-sky-800 dark:text-cyan-200 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-sky-500/20 transition-colors"
                    >
                      <Play className="w-3 h-3" />
                      Replay Intro
                    </button>
                  )}
                  {onOpenOnboarding && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenOnboarding();
                      }}
                      className="h-8 px-3 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-white/[0.03] text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                    >
                      <ShieldCheck className="w-3 h-3" />
                      Setup Wizard
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Section 2: Voice */}
        <section aria-label="Voice" className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Voice
          </h3>
          <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] divide-y divide-slate-200/80 dark:divide-white/[0.06]">
            {/* Voice Output */}
            <div className="px-4 py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">Voice Output</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {isMuted ? 'Responses are silent' : 'Speak responses aloud'}
                </div>
              </div>
              <button
                type="button"
                onClick={onToggleMute}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors shrink-0 ${
                  isMuted
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : 'border-sky-500/35 bg-sky-500/10 dark:bg-cyan-500/15 text-sky-800 dark:text-cyan-200'
                }`}
              >
                {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span>{isMuted ? 'Muted' : 'On'}</span>
              </button>
            </div>

            {/* Voice Interaction Mode */}
            <div className="px-4 py-3 space-y-2">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">Voice Interaction</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">How microphone listening works</div>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {INPUT_MODES.map((im) => (
                  <button
                    key={im.id}
                    type="button"
                    onClick={() => onChangeVoiceInputMode(im.id)}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                      voiceInputMode === im.id
                        ? 'bg-sky-600 dark:bg-cyan-500/20 border-sky-600 dark:border-cyan-400/60 text-white dark:text-cyan-100'
                        : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/20'
                    }`}
                  >
                    {im.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Language */}
            <div className="px-4 py-3 space-y-2">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">Language</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Preferred voice and reply language</div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {LANGUAGES.map((lang) => (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => onChangeLanguageMode(lang.id)}
                    className={`min-h-[36px] px-3 py-1 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                      languageMode === lang.id
                        ? 'bg-sky-600 dark:bg-cyan-500/20 border-sky-600 dark:border-cyan-400/60 text-white dark:text-cyan-100'
                        : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/20'
                    }`}
                  >
                    {lang.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Fish Audio Voice Profiles + Individual Voice Tests */}
            <div className="px-4 py-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">Fish Audio Voice</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Active: <span className="font-semibold text-sky-700 dark:text-cyan-300">
                      {availableVoices.find((v) => v.id === selectedVoiceId)?.name || ttsDiagnostics?.selectedVoiceName || selectedVoiceId.slice(0, 8)}
                    </span>
                  </div>
                </div>
                {onTestVoice && (
                  <button
                    type="button"
                    disabled={testingVoiceId !== null}
                    onClick={async () => {
                      const active = availableVoices.find((v) => v.id === selectedVoiceId);
                      setTestingVoiceId(selectedVoiceId);
                      try {
                        await onTestVoice(selectedVoiceId, active?.name, voiceSampleText);
                      } finally {
                        setTestingVoiceId(null);
                      }
                    }}
                    className="h-8 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Play className="w-3 h-3" />
                    {testingVoiceId === selectedVoiceId ? 'Testing...' : 'Test Selected'}
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                {availableVoices.map((v) => {
                  const isActive = v.id === selectedVoiceId;
                  const isTestingThis = testingVoiceId === v.id;
                  return (
                    <div
                      key={v.id}
                      className={`p-2 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
                        isActive
                          ? 'bg-sky-500/10 dark:bg-cyan-500/12 border-sky-500/50 dark:border-cyan-400/50'
                          : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/10'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectVoice(v.id, v.name)}
                        className="flex-1 min-w-0 text-left flex items-start gap-2"
                      >
                        <span
                          className={`mt-1 w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'border-sky-600 dark:border-cyan-400 bg-sky-600 dark:bg-cyan-400 text-white dark:text-slate-950'
                              : 'border-slate-300 dark:border-white/25'
                          }`}
                        >
                          {isActive && <Check className="w-2.5 h-2.5" />}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {v.name}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 truncate">{v.id}</div>
                        </div>
                      </button>

                      {onTestVoice && (
                        <button
                          type="button"
                          disabled={testingVoiceId !== null}
                          onClick={async () => {
                            setTestingVoiceId(v.id);
                            try {
                              await onTestVoice(v.id, v.name, voiceSampleText);
                            } finally {
                              setTestingVoiceId(null);
                            }
                          }}
                          className="h-7 px-2.5 rounded-md border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-white/[0.04] hover:border-sky-500 dark:hover:border-cyan-400 text-[11px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                        >
                          <Play className="w-2.5 h-2.5" />
                          {isTestingThis ? 'Playing...' : 'Test'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Test Phrase Input & Add Custom Fish Audio Voice */}
              <div className="space-y-1.5 pt-1">
                <input
                  type="text"
                  value={voiceSampleText}
                  onChange={(e) => setVoiceSampleText(e.target.value)}
                  placeholder="Sample phrase for voice testing..."
                  aria-label="Sample phrase for voice testing"
                  className="w-full bg-white dark:bg-[#060a13] border border-slate-200 dark:border-white/12 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 dark:focus:border-cyan-400"
                />
                <form onSubmit={handleVoiceSubmit} className="flex gap-1.5">
                  <input
                    type="text"
                    value={customVoiceInput}
                    onChange={(e) => setCustomVoiceInput(e.target.value)}
                    placeholder="Add custom Fish Audio voice ID or link..."
                    aria-label="Add custom Fish Audio voice ID or link"
                    className="flex-1 min-w-0 bg-white dark:bg-[#060a13] border border-slate-200 dark:border-white/12 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 dark:focus:border-cyan-400"
                  />
                  <button
                    type="submit"
                    aria-label="Add custom voice"
                    className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-700 dark:text-cyan-200 text-[11px] font-medium inline-flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </form>
              </div>

              {/* Live Fish Audio Diagnostics Panel */}
              {ttsDiagnostics && (
                <div className="p-2.5 rounded-lg bg-white/90 dark:bg-black/40 border border-slate-200 dark:border-white/10 space-y-1 text-[10.5px] font-mono">
                  <div className="text-[10px] font-sans font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Fish Audio Diagnostics
                  </div>
                  <div className="grid grid-cols-1 gap-0.5 text-slate-700 dark:text-slate-300">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Selected Voice:</span>
                      <span className="truncate font-semibold">{ttsDiagnostics.selectedVoiceName}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Selected ID:</span>
                      <span className="truncate">{ttsDiagnostics.selectedVoiceId}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Sent to Backend:</span>
                      <span className="truncate">{ttsDiagnostics.lastVoiceIdSentToBackend || '—'}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">API Request:</span>
                      <span>
                        {ttsDiagnostics.apiRequestStatus}
                        {ttsDiagnostics.lastHttpStatus ? ` (${ttsDiagnostics.lastHttpStatus})` : ''}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Generation:</span>
                      <span>
                        {ttsDiagnostics.generationStatus}
                        {ttsDiagnostics.cacheHit ? ' (cache)' : ''}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Playback:</span>
                      <span>{ttsDiagnostics.playbackStatus}</span>
                    </div>
                  </div>
                  {ttsDiagnostics.lastError && (
                    <div className="text-[10px] text-amber-700 dark:text-amber-300 break-words pt-0.5">
                      {ttsDiagnostics.lastError}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Intelligence Core & Floating Widgets */}
        {(onChangeIntelligenceMode || onToggleWidget) && (
          <section aria-label="Intelligence Core" className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Intelligence Core & HUD Widgets
            </h3>
            <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] p-3.5 space-y-3">
              {onChangeIntelligenceMode && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Intelligence Mode
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {Object.values(INTELLIGENCE_MODES).map((modeDef) => (
                      <button
                        key={modeDef.id}
                        type="button"
                        onClick={() => onChangeIntelligenceMode(modeDef.id)}
                        title={modeDef.description}
                        className={`px-2.5 py-1.5 rounded-lg border text-left text-xs font-medium transition-colors ${
                          intelligenceMode === modeDef.id
                            ? 'bg-sky-600 dark:bg-cyan-500/20 border-sky-600 dark:border-cyan-400/60 text-white dark:text-cyan-100'
                            : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/20'
                        }`}
                      >
                        {modeDef.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {onChangePersonalityStyle && (
                <div className="space-y-1.5 pt-2 border-t border-slate-200/80 dark:border-white/[0.06]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-sky-500 dark:text-cyan-400" />
                      Personality Style
                    </span>
                    <span className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                      {PERSONALITY_STYLE_CATALOG[personalityStyle]?.label || personalityStyle}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {Object.values(PERSONALITY_STYLE_CATALOG).map((styleDef) => (
                      <button
                        key={styleDef.id}
                        type="button"
                        onClick={() => onChangePersonalityStyle(styleDef.id)}
                        title={styleDef.description}
                        className={`px-2.5 py-1.5 rounded-lg border text-left text-[11px] font-medium transition-colors truncate ${
                          personalityStyle === styleDef.id
                            ? 'bg-sky-600 dark:bg-cyan-500/20 border-sky-600 dark:border-cyan-400/60 text-white dark:text-cyan-100'
                            : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/20'
                        }`}
                      >
                        {styleDef.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {onChangeEducationBoard && (
                <div className="space-y-1.5 pt-2 border-t border-slate-200/80 dark:border-white/[0.06]">
                  <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Education Board / Curriculum
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {EDUCATION_BOARDS.map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => onChangeEducationBoard(b)}
                        className={`px-2.5 py-1.5 rounded-lg border text-left text-[11px] font-medium transition-colors truncate ${
                          educationBoard === b
                            ? 'bg-sky-600 dark:bg-cyan-500/20 border-sky-600 dark:border-cyan-400/60 text-white dark:text-cyan-100'
                            : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {onToggleWidget && (
                <div className="space-y-1.5 pt-2 border-t border-slate-200/80 dark:border-white/[0.06]">
                  <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Floating HUD Widgets
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {JARVIS_WIDGET_CATALOG.map((w) => {
                      const isOpenWidget = Boolean(widgets?.[w.id]?.open && !widgets?.[w.id]?.minimized);
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => {
                            onToggleWidget(w.id);
                            onClose();
                          }}
                          title={w.description}
                          className={`px-2.5 py-1.5 rounded-lg border text-left text-[11.5px] font-medium transition-colors truncate ${
                            isOpenWidget
                              ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-800 dark:text-emerald-200'
                              : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:border-sky-400/50'
                          }`}
                        >
                          {w.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Section 3: About */}
        <section aria-label="About" className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            About
          </h3>
          <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <JarvisBrandLogo
                  alt="JEEJARVIS Logo"
                  className="w-11 h-11 rounded-xl object-contain p-0.5 border-2 border-sky-400/45 dark:border-cyan-400/45 shadow-sm dark:shadow-[0_0_14px_rgba(34,211,238,0.25)] shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
                    {CREATOR_IDENTITY.primaryBrandName}
                  </div>
                  <div className="text-[11px] text-sky-700 dark:text-cyan-300/90 truncate">
                    {CREATOR_IDENTITY.projectSubtitle}
                  </div>
                </div>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                2.0 Core
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {CREATOR_IDENTITY.aboutDescription}
            </p>
            <div className="pt-2.5 border-t border-slate-200/80 dark:border-white/[0.07] space-y-1 text-xs">
              <div className="font-medium text-slate-800 dark:text-slate-100">
                {CREATOR_IDENTITY.developerCredit}
              </div>
              <div className="text-slate-600 dark:text-slate-300">
                <span className="font-mono text-sky-700 dark:text-cyan-300">{CREATOR_IDENTITY.designation}</span>
                {' · '}
                <span>{CREATOR_IDENTITY.institution}</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {CREATOR_IDENTITY.independentProjectNote}
              </p>
            </div>
          </div>
        </section>

        {/* Cross-Device Account, Sync, Registered Devices & Notifications */}
        <section aria-label="Account and Cross-Device Sync" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Account &amp; Cross-Device Sync
            </h3>
            <span className="inline-flex items-center gap-1 text-[10.5px] font-mono px-2 py-0.5 rounded-md border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.04] text-slate-600 dark:text-cyan-200">
              {getPlatformBadgeLabel()}
            </span>
          </div>

          <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] p-4 space-y-3">
            {/* Transport & Queue Status */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                {hybridSyncState?.connectedTransport === 'offline' ? (
                  <WifiOff className="w-3.5 h-3.5 text-amber-500" />
                ) : (
                  <Cloud className="w-3.5 h-3.5 text-sky-500 dark:text-cyan-400" />
                )}
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {hybridSyncState?.account
                    ? hybridSyncState.connectedTransport === 'websocket'
                      ? 'Live Sync (WebSocket)'
                      : hybridSyncState.connectedTransport === 'sse'
                      ? 'Live Sync (Stream)'
                      : hybridSyncState.connectedTransport === 'offline'
                      ? 'Offline Queue Active'
                      : 'Cloud Sync Connected'
                    : 'Local Device Mode'}
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {(hybridSyncState?.pendingMutationsCount ?? 0) > 0 && (
                  <span className="text-amber-600 dark:text-amber-300">
                    {hybridSyncState?.pendingMutationsCount} queued
                  </span>
                )}
                {hybridSyncState?.account && (
                  <button
                    type="button"
                    disabled={syncingNow}
                    onClick={async () => {
                      setSyncingNow(true);
                      setSyncNotice(null);
                      try {
                        await hybridSyncClient.flushOfflineQueue();
                        await hybridSyncClient.pullMissedEvents();
                        const prefs = await memoryService.loadPreferences();
                        onPreferencesSynced?.(prefs);
                        await memoryService.syncFromServer();
                        setSyncNotice('Memory, preferences, and devices synced.');
                      } finally {
                        setSyncingNow(false);
                      }
                    }}
                    className="min-h-[30px] px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-700 dark:text-cyan-200 inline-flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingNow ? 'animate-spin' : ''}`} />
                    Sync Now
                  </button>
                )}
              </div>
            </div>

            {/* Account Auth Card */}
            {hybridSyncState?.account ? (
              <div className="p-3 rounded-lg bg-white dark:bg-[#060a13] border border-slate-200 dark:border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {hybridSyncState.account.displayName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {hybridSyncState.account.email}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await hybridSyncClient.logout();
                      memoryService.setActiveUserId('default');
                      setSyncNotice('Signed out of synced cloud account.');
                    }}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/[0.06] text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>

                {/* Registered Devices */}
                <div className="pt-2 border-t border-slate-200/80 dark:border-white/[0.07] space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-sky-500" />
                      Synced Devices ({hybridSyncState.devices.length})
                    </span>
                  </div>
                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {hybridSyncState.devices.map((dev) => {
                      const isThisDevice = dev.id === getPersistentDeviceId();
                      return (
                        <div
                          key={dev.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06] text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-800 dark:text-slate-100 truncate">
                              {dev.deviceName} {isThisDevice ? '· This device' : ''}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {dev.platform.replace('_', ' ')} · Seen {new Date(dev.lastSyncAt).toLocaleDateString()}
                            </div>
                          </div>
                          {!isThisDevice && (
                            <button
                              type="button"
                              onClick={() => void hybridSyncClient.removeDevice(dev.id)}
                              aria-label={`Remove ${dev.deviceName}`}
                              className="p-1.5 rounded text-slate-400 hover:text-rose-500"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Notification Preferences */}
                <div className="pt-2 border-t border-slate-200/80 dark:border-white/[0.07] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
                      <Bell className="w-3.5 h-3.5 text-sky-500" />
                      Notification Preferences
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          const perm = await requestNotificationPermissionSafely();
                          setSyncNotice(
                            perm === 'granted'
                              ? 'Native/browser notifications enabled.'
                              : 'Notification permission not granted yet.'
                          );
                        }}
                        className="px-2 py-1 rounded bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/[0.1] text-[10.5px] font-medium text-slate-700 dark:text-slate-200"
                      >
                        Enable Alerts
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const sent = await sendCrossPlatformNotification(
                            'JEE JARVIS Sync Active',
                            'Cross-device reminders and alerts are operational.'
                          );
                          setSyncNotice(
                            sent
                              ? 'Test notification delivered.'
                              : 'Grant notification permission first to preview alerts.'
                          );
                        }}
                        className="px-2 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 text-[10.5px] font-medium text-sky-700 dark:text-cyan-200"
                      >
                        Test
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    {(
                      [
                        ['enabled', 'All Alerts'],
                        ['desktopNative', 'Desktop / OS'],
                        ['remindersEnabled', 'Reminders'],
                        ['syncAlertsEnabled', 'Sync Events'],
                      ] as const
                    ).map(([key, label]) => {
                      const prefsObj = hybridSyncState.notificationPreferences;
                      const active = prefsObj ? Boolean(prefsObj[key]) : true;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => void hybridSyncClient.updateNotificationPreferences({ [key]: !active })}
                          className={`min-h-[34px] px-2.5 py-1 rounded-lg border flex items-center justify-between transition-colors ${
                            active
                              ? 'bg-sky-600/10 dark:bg-cyan-500/15 border-sky-500/40 text-sky-800 dark:text-cyan-100'
                              : 'bg-slate-50 dark:bg-white/[0.02] border-slate-200 dark:border-white/10 text-slate-500'
                          }`}
                        >
                          <span>{label}</span>
                          <span className="font-mono text-[10px]">{active ? 'ON' : 'OFF'}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSyncNotice(null);
                  const res =
                    authMode === 'register'
                      ? await hybridSyncClient.register({
                          email: authEmail.trim(),
                          password: authPassword,
                          displayName: authDisplayName.trim() || undefined,
                        })
                      : await hybridSyncClient.login({
                          email: authEmail.trim(),
                          password: authPassword,
                        });
                  if (res.ok) {
                    setAuthPassword('');
                    setSyncNotice('Signed in. Syncing memory and workspace...');
                    const prefs = await memoryService.loadPreferences();
                    onPreferencesSynced?.(prefs);
                    await memoryService.syncFromServer();
                  } else if (res.error) {
                    setSyncNotice(res.error);
                  }
                }}
                className="space-y-2.5"
              >
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Sign in once to synchronize memory, conversations, reminders, tasks, and preferences across Browser, PWA, and Windows Desktop.
                </p>
                <div className="inline-flex rounded-lg p-0.5 bg-slate-200/70 dark:bg-black/40 border border-slate-200 dark:border-white/10 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setAuthMode('login')}
                    className={`px-3 py-1 rounded-md font-medium ${
                      authMode === 'login'
                        ? 'bg-white dark:bg-sky-500/25 text-slate-900 dark:text-cyan-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode('register')}
                    className={`px-3 py-1 rounded-md font-medium ${
                      authMode === 'register'
                        ? 'bg-white dark:bg-sky-500/25 text-slate-900 dark:text-cyan-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                {authMode === 'register' && (
                  <input
                    type="text"
                    value={authDisplayName}
                    onChange={(e) => setAuthDisplayName(e.target.value)}
                    placeholder="Display name (e.g., Sharan)"
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#060a13] border border-slate-200 dark:border-white/12 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 dark:focus:border-cyan-400"
                  />
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="email"
                    required
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="Email address"
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#060a13] border border-slate-200 dark:border-white/12 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 dark:focus:border-cyan-400"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder="Password (min 8 chars)"
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#060a13] border border-slate-200 dark:border-white/12 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 dark:focus:border-cyan-400"
                  />
                </div>
                <button
                  type="submit"
                  disabled={Boolean(hybridSyncState?.authLoading)}
                  className="w-full min-h-[40px] px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  {hybridSyncState?.authLoading
                    ? 'Connecting...'
                    : authMode === 'register'
                    ? 'Create Synced Account'
                    : 'Sign In & Sync Devices'}
                </button>
              </form>
            )}

            {(hybridSyncState?.authError || syncNotice) && (
              <div className="text-[11px] text-sky-700 dark:text-cyan-200 bg-sky-500/10 border border-sky-500/25 rounded-lg px-2.5 py-1.5">
                {syncNotice || hybridSyncState?.authError}
              </div>
            )}
          </div>
        </section>

        {/* Gmail Integration (Official Google OAuth 2.0) */}
        {onConnectGmail && (
          <section aria-label="Gmail Integration" className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Gmail Integration
            </h3>
            <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Mail className="w-4 h-4 text-sky-600 dark:text-cyan-400 shrink-0" />
                    <span>{gmailState?.connected ? 'Gmail Connected ✓' : 'Gmail Assistant'}</span>
                  </div>
                  {gmailState?.connected ? (
                    <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                      <p className="font-mono truncate">{gmailState.user?.email || 'Google account verified'}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Permissions: {gmailState.canSend ? 'Read & Send (with confirmation)' : 'Read-only (search & summarize)'}
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      Connect with Google OAuth 2.0 so JEE JARVIS can read, search, and summarize your emails. Read-only access is requested by default.
                    </p>
                  )}
                </div>
              </div>

              {gmailState?.error && (
                <div className="text-xs text-amber-800 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-2 space-y-1">
                  <p>{gmailState.error}</p>
                  {gmailState.redirectUri && (
                    <p className="text-[11px] font-mono break-all opacity-90">
                      Callback URI: {gmailState.redirectUri}
                    </p>
                  )}
                </div>
              )}

              {!gmailState?.connected && gmailState?.configured === false && !gmailState?.error && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Google OAuth requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server. Click Connect Gmail to view the exact callback URL setup.
                </p>
              )}

              {!gmailState?.connected ? (
                <div className="space-y-2.5">
                  <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={gmailAllowSendOptIn}
                      onChange={(e) => setGmailAllowSendOptIn(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 dark:border-white/20 text-sky-600 focus:ring-sky-500"
                    />
                    <span>Allow sending & drafting emails + contacts lookup (always confirms with you before sending)</span>
                  </label>
                  <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={gmailAllowCalendarOptIn}
                      onChange={(e) => setGmailAllowCalendarOptIn(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 dark:border-white/20 text-sky-600 focus:ring-sky-500"
                    />
                    <span>Also allow Google Calendar (agenda, availability & confirmed event scheduling)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => onConnectGmail(gmailAllowSendOptIn, gmailAllowCalendarOptIn)}
                    className="w-full min-h-[38px] px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 font-medium text-xs transition-colors"
                  >
                    {gmailState?.isSigningIn ? 'Connect Google (Retry Sign-In)' : 'Connect Google Account'}
                  </button>
                  {gmailState?.pendingAuthUrl && (
                    <a
                      href={gmailState.pendingAuthUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block w-full text-center min-h-[34px] px-3 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-cyan-200 text-xs font-medium hover:bg-sky-500/20 transition-colors"
                    >
                      Continue Google Sign-In in New Tab
                    </a>
                  )}
                  {onOpenEmailWorkspace && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenEmailWorkspace();
                        onClose();
                      }}
                      className="w-full min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/[0.08] text-xs font-medium transition-colors"
                    >
                      Open Email Workspace
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Google Calendar: {gmailState.canWriteCalendar ? 'Read & Write enabled' : gmailState.canReadCalendar ? 'Read-only enabled' : 'Not yet authorized'}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onOpenEmailWorkspace && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenEmailWorkspace();
                          onClose();
                        }}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 text-xs font-medium transition-colors"
                      >
                        Open Email Workspace
                      </button>
                    )}
                    {(!gmailState.canSend || !gmailState.canWriteCalendar) && (
                      <button
                        type="button"
                        onClick={() => onConnectGmail(true, true)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 dark:bg-cyan-500/15 text-sky-800 dark:text-cyan-200 text-xs font-medium hover:bg-sky-500/20 transition-colors"
                      >
                        Enable Send & Calendar
                      </button>
                    )}
                    {onDisconnectGmail && (
                      <button
                        type="button"
                        disabled={disconnectingGmail}
                        onClick={async () => {
                          setDisconnectingGmail(true);
                          try {
                            await onDisconnectGmail();
                          } finally {
                            setDisconnectingGmail(false);
                          }
                        }}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs font-medium hover:bg-rose-500/20 transition-colors disabled:opacity-50"
                      >
                        {disconnectingGmail ? 'Disconnecting...' : 'Disconnect Google'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Opt-In Gmail Notification Preferences */}
              <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.06] space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <Bell className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400" />
                      Gmail Unread Notifications
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Notify when new matching unread mail arrives while open
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={gmailNotifSettings.enabled}
                    aria-label="Enable Gmail Unread Notifications"
                    onClick={() => {
                      const next = saveGmailNotificationSettings({ enabled: !gmailNotifSettings.enabled });
                      setGmailNotifSettings(next);
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                      gmailNotifSettings.enabled
                        ? 'bg-sky-600 dark:bg-cyan-500 border-sky-600 dark:border-cyan-500'
                        : 'bg-slate-300 dark:bg-white/15 border-slate-300 dark:border-white/15'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                        gmailNotifSettings.enabled ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {gmailNotifSettings.enabled && (
                  <div className="space-y-2 text-[11px]">
                    <input
                      type="text"
                      value={gmailNotifSettings.senderFilter}
                      onChange={(e) => {
                        const next = saveGmailNotificationSettings({ senderFilter: e.target.value });
                        setGmailNotifSettings(next);
                      }}
                      placeholder="Optional sender/subject filter (comma-separated)..."
                      className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-[#060a13] border border-slate-200 dark:border-white/12 text-xs"
                    />
                    <div className="flex flex-wrap gap-3 text-slate-600 dark:text-slate-300">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={gmailNotifSettings.unreadOnly}
                          onChange={(e) => setGmailNotifSettings(saveGmailNotificationSettings({ unreadOnly: e.target.checked }))}
                          className="rounded border-slate-300 dark:border-white/20 text-sky-600"
                        />
                        <span>Unread only</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={gmailNotifSettings.soundEnabled}
                          onChange={(e) => setGmailNotifSettings(saveGmailNotificationSettings({ soundEnabled: e.target.checked }))}
                          className="rounded border-slate-300 dark:border-white/20 text-sky-600"
                        />
                        <span>Sound chime</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={gmailNotifSettings.hidePreview}
                          onChange={(e) => setGmailNotifSettings(saveGmailNotificationSettings({ hidePreview: e.target.checked }))}
                          className="rounded border-slate-300 dark:border-white/20 text-sky-600"
                        />
                        <span>Hide email preview</span>
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={checkingGmailNotif || !gmailState?.connected}
                        onClick={async () => {
                          setCheckingGmailNotif(true);
                          setGmailNotifNotice(null);
                          try {
                            const res = await checkForNewGmailMessages({
                              gmailConnected: Boolean(gmailState?.connected),
                              onAlert: (info) => setGmailNotifNotice(`${info.title}: ${info.body}`),
                            });
                            if (!res.ok) {
                              setGmailNotifNotice(res.error || 'Could not check inbox.');
                            } else if (res.newCount === 0) {
                              setGmailNotifNotice('Checked Gmail inbox — no new matching unread emails.');
                            }
                          } finally {
                            setCheckingGmailNotif(false);
                          }
                        }}
                        className="h-7 px-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-white/[0.04] font-medium disabled:opacity-50"
                      >
                        {checkingGmailNotif ? 'Checking...' : 'Check Inbox Now'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await triggerSampleGmailAlert();
                          setGmailNotifNotice(
                            r.deliveredNative
                              ? 'Sample alert sent to desktop/browser notifications.'
                              : 'Sample alert triggered (enable Notifications in Permissions Centre for OS toast).'
                          );
                        }}
                        className="h-7 px-2.5 rounded-lg border border-sky-500/35 bg-sky-500/10 text-sky-800 dark:text-cyan-200 font-medium"
                      >
                        Test Alert
                      </button>
                    </div>
                    {gmailNotifNotice && (
                      <p className="text-[11px] text-sky-700 dark:text-cyan-300">{gmailNotifNotice}</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Unified Permissions & Access Centre */}
        <PermissionCentrePanel onConnectGmail={onConnectGmail} onNotice={onNotice} />

        {/* Optional Collapsed Advanced Settings */}
        <div className="pt-1 border-t border-slate-200/80 dark:border-white/[0.08]">
          <button
            type="button"
            onClick={() => setShowAdvanced((prev) => !prev)}
            aria-expanded={showAdvanced}
            className="w-full py-2 flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
          >
            <span>Advanced Settings</span>
            <ChevronDown className={`w-4 h-4 transition-transform ${showAdvanced ? 'rotate-180' : ''}`} />
          </button>

          {showAdvanced && (
            <div className="pt-3 space-y-4">
              {/* Session & Quick Actions */}
              <div className="rounded-xl border border-slate-200 dark:border-white/10 divide-y divide-slate-200/80 dark:divide-white/[0.07]">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenHistory();
                  }}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-white/[0.04] flex items-center justify-between gap-3 transition-colors"
                >
                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100">Conversation History</span>
                  <MessageSquare className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearConversation();
                    onClose();
                  }}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-white/[0.04] flex items-center justify-between gap-3 transition-colors"
                >
                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100">Clear Current Session</span>
                  <Trash2 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDevDrawer();
                  }}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-white/[0.04] flex items-center justify-between gap-3 transition-colors"
                >
                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100">System Diagnostics</span>
                  <Terminal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              </div>

              {/* Voice Tuning & Modes */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-white/10 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-700 dark:text-slate-300">Hands-Free Follow-Up</span>
                  <button
                    type="button"
                    onClick={onToggleHandsFreeMode}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium ${
                      handsFreeMode
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500'
                    }`}
                  >
                    {handsFreeMode ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-700 dark:text-slate-300">Classroom Noise Filter</span>
                  <button
                    type="button"
                    onClick={onToggleClassroomMode}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium ${
                      classroomMode
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500'
                    }`}
                  >
                    {classroomMode ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-700 dark:text-slate-300">Smart-Board Scale</span>
                  <button
                    type="button"
                    onClick={onToggleSmartBoardMode}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium ${
                      smartBoardMode
                        ? 'bg-sky-500/15 border-sky-500/40 text-sky-700 dark:text-cyan-300'
                        : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500'
                    }`}
                  >
                    {smartBoardMode ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-700 dark:text-slate-300">Silence Delay</span>
                  <div className="flex gap-1">
                    {[1500, 1800, 2500].map((ms) => (
                      <button
                        key={ms}
                        type="button"
                        onClick={() => onChangeSilenceThresholdMs(ms)}
                        className={`px-2 py-1 rounded-md border text-[11px] ${
                          silenceThresholdMs === ms
                            ? 'bg-sky-500/15 border-sky-500/50 text-sky-800 dark:text-cyan-200'
                            : 'border-slate-200 dark:border-white/10 text-slate-500'
                        }`}
                      >
                        {(ms / 1000).toFixed(1)}s
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-700 dark:text-slate-300">Speech Speed</span>
                  <div className="flex gap-1">
                    {[0.85, 1.0, 1.2].map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => onChangeSpeechSpeed(spd)}
                        className={`px-2 py-1 rounded-md border text-[11px] ${
                          Math.abs(speechSpeed - spd) < 0.06
                            ? 'bg-sky-500/15 border-sky-500/50 text-sky-800 dark:text-cyan-200'
                            : 'border-slate-200 dark:border-white/10 text-slate-500'
                        }`}
                      >
                        {spd.toFixed(spd === 1.0 ? 1 : 2)}x
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-700 dark:text-slate-300">Voice Volume</span>
                  <div className="flex gap-1">
                    {[0.5, 0.8, 1.0].map((vol) => (
                      <button
                        key={vol}
                        type="button"
                        onClick={() => onChangeSpeechVolume(vol)}
                        className={`px-2 py-1 rounded-md border text-[11px] ${
                          Math.abs(speechVolume - vol) < 0.08
                            ? 'bg-sky-500/15 border-sky-500/50 text-sky-800 dark:text-cyan-200'
                            : 'border-slate-200 dark:border-white/10 text-slate-500'
                        }`}
                      >
                        {Math.round(vol * 100)}%
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 pt-1">
                  <span className="block text-slate-700 dark:text-slate-300">Answer Length</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {LENGTH_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeResponseLength(opt.id)}
                        className={`py-1.5 rounded-lg border text-[11px] font-medium ${
                          responseLength === opt.id
                            ? 'bg-sky-500/15 border-sky-500/50 text-sky-800 dark:text-cyan-200'
                            : 'border-slate-200 dark:border-white/10 text-slate-500'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 pt-1">
                  <span className="block text-slate-700 dark:text-slate-300">Assistant Mode</span>
                  <div className="flex flex-wrap gap-1.5">
                    {VOICE_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onChangeVoiceMode(m.id)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                          voiceMode === m.id
                            ? 'bg-sky-500/15 border-sky-500/50 text-sky-800 dark:text-cyan-200'
                            : 'border-slate-200 dark:border-white/10 text-slate-500'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {onChangeEducationalMode && (
                  <div className="space-y-1.5 pt-1">
                    <span className="block text-slate-700 dark:text-slate-300">Teaching Style</span>
                    <div className="grid grid-cols-4 gap-1">
                      {EDUCATIONAL_MODES.map((em) => (
                        <button
                          key={em.id}
                          type="button"
                          onClick={() => onChangeEducationalMode(em.id)}
                          className={`py-1 rounded-lg border text-[11px] font-medium ${
                            educationalMode === em.id
                              ? 'bg-sky-500/15 border-sky-500/50 text-sky-800 dark:text-cyan-200'
                              : 'border-slate-200 dark:border-white/10 text-slate-500'
                          }`}
                        >
                          {em.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <form onSubmit={handleVoiceSubmit} className="flex gap-1.5 pt-1">
                  <input
                    type="text"
                    value={customVoiceInput}
                    onChange={(e) => setCustomVoiceInput(e.target.value)}
                    placeholder="Add custom Fish Audio voice ID or URL..."
                    className="flex-1 min-w-0 bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Add custom voice"
                    className="px-3 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-700 dark:text-cyan-200 flex items-center justify-center"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>

              {/* Learning Mode Study Tools */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-white/10 space-y-2">
                <div className="text-xs font-medium text-slate-800 dark:text-slate-200">Learning Mode & Study Tools</div>
                <div className="flex flex-wrap gap-1.5">
                  {studyTools.map((tool) => (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenOverlay(tool.id);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-white/[0.03] dark:hover:bg-white/[0.08] border border-slate-200 dark:border-white/10 text-[11px] font-medium text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5"
                    >
                      {tool.icon}
                      <span>{tool.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Saved Memory & Summary */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-white/10 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400" />
                    Memory ({memories.length})
                  </span>
                  <div className="flex items-center gap-2.5">
                    {onToggleMemoryEnabled && (
                      <button
                        type="button"
                        onClick={onToggleMemoryEnabled}
                        className={`px-2 py-0.5 rounded border text-[10.5px] font-medium ${
                          memoryEnabled
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'border-slate-300 dark:border-white/15 text-slate-500'
                        }`}
                      >
                        {memoryEnabled ? 'Active' : 'Paused'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={summarizing}
                      onClick={async () => {
                        setSummarizing(true);
                        try {
                          const updated = await memoryService.regenerateSummary(sessionId, true);
                          if (updated) onSummaryUpdated(updated);
                        } finally {
                          setSummarizing(false);
                        }
                      }}
                      className="text-[11px] text-sky-700 dark:text-cyan-300 hover:underline flex items-center gap-1 disabled:opacity-50"
                    >
                      <Sparkles className="w-3 h-3" />
                      {summarizing ? 'Summarizing...' : 'Summarize Chat'}
                    </button>
                  </div>
                </div>

                {conversationSummary?.summary && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    {conversationSummary.summary}
                  </p>
                )}

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={memoryQuery}
                    onChange={(e) => setMemoryQuery(e.target.value)}
                    placeholder="Search saved notes..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 text-xs focus:outline-none"
                  />
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const clean = newNoteText.trim();
                    if (!clean) return;
                    await memoryService.approveAndSaveFact(clean, 'general');
                    setNewNoteText('');
                    await loadMemories(memoryQuery);
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    type="text"
                    value={newNoteText}
                    onChange={(e) => setNewNoteText(e.target.value)}
                    placeholder="Add a note for JEE JARVIS to remember..."
                    className="flex-1 min-w-0 bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Save memory note"
                    className="px-3 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-700 dark:text-cyan-200"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </form>

                <div className="max-h-36 overflow-y-auto space-y-1.5">
                  {loadingMemories ? (
                    <p className="text-[11px] text-slate-400 text-center py-1">Loading...</p>
                  ) : memories.length === 0 ? (
                    <p className="text-[11px] text-slate-400 text-center py-1">No saved notes.</p>
                  ) : (
                    memories.map((mem) => (
                      <div key={mem.id} className="p-2 rounded-lg bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/10 flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {editingMemoryId === mem.id ? (
                            <div className="flex gap-1">
                              <input
                                type="text"
                                value={editingMemoryValue}
                                onChange={(e) => setEditingMemoryValue(e.target.value)}
                                className="flex-1 min-w-0 bg-white dark:bg-black/40 border border-sky-500/40 rounded px-2 py-0.5 text-xs"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  if (editingMemoryValue.trim()) {
                                    await memoryService.editMemory(mem.id, { factValue: editingMemoryValue.trim() });
                                    await loadMemories(memoryQuery);
                                  }
                                  setEditingMemoryId(null);
                                }}
                                className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px]"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-700 dark:text-slate-200 break-words">{mem.factValue}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            aria-label="Edit memory"
                            onClick={() => {
                              setEditingMemoryId(mem.id);
                              setEditingMemoryValue(mem.factValue);
                            }}
                            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            aria-label="Delete memory"
                            onClick={async () => {
                              await memoryService.removeFact(String(mem.id));
                              await loadMemories(memoryQuery);
                            }}
                            className="p-1 text-slate-400 hover:text-rose-500"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Adaptive AI Profile & Data Export */}
                <div className="pt-2 border-t border-slate-200/80 dark:border-white/[0.06] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                      Adaptive Personalization
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={exportingData}
                        onClick={async () => {
                          setExportingData(true);
                          try {
                            const exported = await memoryService.exportWorkspaceData();
                            if (exported) {
                              const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = 'jee-jarvis-export.json';
                              a.click();
                              URL.revokeObjectURL(url);
                            }
                          } finally {
                            setExportingData(false);
                          }
                        }}
                        className="text-[11px] text-sky-700 dark:text-cyan-300 hover:underline inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <Download className="w-3 h-3" />
                        {exportingData ? 'Exporting...' : 'Export JSON'}
                      </button>
                      <button
                        type="button"
                        disabled={resettingAdaptive}
                        onClick={async () => {
                          setResettingAdaptive(true);
                          try {
                            const reset = await memoryService.resetAdaptiveProfile();
                            if (reset) setAdaptiveProfile(reset);
                          } finally {
                            setResettingAdaptive(false);
                          }
                        }}
                        className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reset
                      </button>
                    </div>
                  </div>
                  {adaptiveProfile && (
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px] text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                      <span>Level: {adaptiveProfile.technicalLevel}</span>
                      <span>Length: {adaptiveProfile.preferredLength}</span>
                      <span>Style: {adaptiveProfile.explanationStyle.replace(/_/g, ' ')}</span>
                      <span>Signals: {adaptiveProfile.signalCount}</span>
                      {adaptiveProfile.commonSubjects.length > 0 && (
                        <span className="col-span-2 truncate text-slate-500 dark:text-slate-400">
                          Focus: {adaptiveProfile.commonSubjects.slice(0, 4).join(', ')}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Windows Local Companion (Session-Only Credentials) */}
              {onConnectCompanion && (
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-white/10 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <Laptop className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400" />
                      Windows Companion
                    </span>
                    <span className={companionState?.online ? 'text-emerald-600 dark:text-emerald-400 text-[11px]' : 'text-slate-400 text-[11px]'}>
                      {companionState?.online ? 'Connected' : 'Offline'}
                    </span>
                  </div>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setConnectingCompanion(true);
                      setCompanionConnectStatus(null);
                      try {
                        const res = await onConnectCompanion(companionUrlInput, companionTokenInput);
                        setCompanionConnectStatus(res.ok ? 'Connected to local Windows companion.' : res.error || 'Unable to connect.');
                        if (res.ok) setCompanionTokenInput('');
                      } finally {
                        setConnectingCompanion(false);
                      }
                    }}
                    className="space-y-1.5"
                  >
                    <input
                      type="text"
                      value={companionUrlInput}
                      onChange={(e) => setCompanionUrlInput(e.target.value)}
                      placeholder="http://127.0.0.1:8765"
                      className="w-full bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1 text-[11px] font-mono focus:outline-none"
                    />
                    <div className="flex gap-1.5">
                      <input
                        type="password"
                        value={companionTokenInput}
                        onChange={(e) => setCompanionTokenInput(e.target.value)}
                        placeholder="Session pairing token..."
                        className="flex-1 min-w-0 bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1 text-[11px] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={connectingCompanion || !companionTokenInput.trim()}
                        className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-700 dark:text-cyan-200 text-[11px] font-medium disabled:opacity-50"
                      >
                        {connectingCompanion ? '...' : 'Pair'}
                      </button>
                      {companionState?.paired && onDisconnectCompanion && (
                        <button
                          type="button"
                          onClick={onDisconnectCompanion}
                          className="px-2 py-1 rounded-lg border border-slate-300 dark:border-white/15 text-slate-600 dark:text-slate-300 text-[11px]"
                        >
                          Unpair
                        </button>
                      )}
                    </div>
                    {companionConnectStatus && (
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400">{companionConnectStatus}</p>
                    )}
                  </form>
                </div>
              )}

              {/* Reminders, Files & Workflows */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-white/10 space-y-3 text-xs">
                <div className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400" />
                  Reminders & Tools
                </div>

                {hubToolNotice && (
                  <div className="p-2 rounded-lg bg-sky-500/10 border border-sky-500/25 text-[11px] text-sky-800 dark:text-cyan-200">
                    {hubToolNotice}
                  </div>
                )}

                {hubPendingConfirm && hubPendingConfirm.status === 'pending' && (
                  <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-400/50 space-y-2">
                    <div className="flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                      <div className="text-[11px] text-amber-900 dark:text-amber-100">{hubPendingConfirm.title}</div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await fetch(`/api/confirmations/${encodeURIComponent(hubPendingConfirm.token)}/resolve`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ decision: 'approve', sessionId }),
                          });
                          const data = await res.json().catch(() => ({}));
                          setHubPendingConfirm(null);
                          setHubToolNotice(data?.reply || 'Workflow executed.');
                          await loadToolsPanelData();
                        }}
                        className="px-2.5 py-1 rounded bg-emerald-600 text-white text-[11px]"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(`/api/confirmations/${encodeURIComponent(hubPendingConfirm.token)}/resolve`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ decision: 'reject', sessionId }),
                          });
                          setHubPendingConfirm(null);
                          setHubToolNotice('Cancelled.');
                        }}
                        className="px-2.5 py-1 rounded bg-slate-200 dark:bg-white/10 text-[11px]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const phrase = newReminderInput.trim();
                    if (!phrase) return;
                    const res = await fetch('/api/automation/reminders', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        naturalText: /\b(?:remind|schedule|set)\b/i.test(phrase) ? phrase : `Remind me to ${phrase}`,
                      }),
                    });
                    if (res.ok) {
                      setNewReminderInput('');
                      setHubToolNotice('Reminder scheduled.');
                      await loadToolsPanelData();
                    }
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    type="text"
                    value={newReminderInput}
                    onChange={(e) => setNewReminderInput(e.target.value)}
                    placeholder="Add reminder (e.g. Revise Optics at 5 PM)"
                    className="flex-1 min-w-0 bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Add reminder"
                    className="px-3 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-700 dark:text-cyan-200"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </form>

                {remindersList.slice(0, 5).map((rem) => (
                  <div key={rem.id} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className={`truncate ${rem.status === 'completed' ? 'line-through text-slate-400' : 'text-slate-700 dark:text-slate-200'}`}>
                      {rem.title}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {rem.status === 'pending' && (
                        <button
                          type="button"
                          aria-label="Complete reminder"
                          onClick={async () => {
                            await fetch(`/api/automation/reminders/${encodeURIComponent(rem.id)}`, {
                              method: 'PATCH',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ status: 'completed' }),
                            });
                            await loadToolsPanelData();
                          }}
                          className="p-1 text-emerald-600"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="Delete reminder"
                        onClick={async () => {
                          await fetch(`/api/automation/reminders/${encodeURIComponent(rem.id)}`, { method: 'DELETE' });
                          await loadToolsPanelData();
                        }}
                        className="p-1 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setSearchingFiles(true);
                    try {
                      const res = await fetch(`/api/pc/files?q=${encodeURIComponent(fileSearchQuery.trim())}&limit=8`);
                      if (res.ok) {
                        const d = await res.json();
                        setFileSearchResults(Array.isArray(d?.results) ? d.results : []);
                      }
                    } finally {
                      setSearchingFiles(false);
                    }
                  }}
                  className="flex gap-1.5 pt-1"
                >
                  <FolderSearch className="w-4 h-4 text-slate-400 self-center shrink-0" />
                  <input
                    type="text"
                    value={fileSearchQuery}
                    onChange={(e) => setFileSearchQuery(e.target.value)}
                    placeholder="Search workspace files..."
                    className="flex-1 min-w-0 bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={searchingFiles}
                    className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 text-[11px] font-medium text-sky-700 dark:text-cyan-200"
                  >
                    Find
                  </button>
                </form>

                {fileSearchResults.length > 0 && (
                  <div className="max-h-24 overflow-y-auto space-y-1 text-[11px] font-mono text-sky-700 dark:text-cyan-300">
                    {fileSearchResults.map((f) => (
                      <div key={f.path} className="truncate">{f.relativePath}</div>
                    ))}
                  </div>
                )}

                {workflowsList.slice(0, 3).map((wf) => (
                  <div key={wf.id} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate text-slate-700 dark:text-slate-300">{wf.name}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await fetch('/api/automation/workflows/run', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ workflowId: wf.id, sessionId }),
                        });
                        const data = await res.json().catch(() => ({}));
                        if (data?.pendingConfirmation) setHubPendingConfirm(data.pendingConfirmation);
                        else {
                          setHubToolNotice(data?.message || 'Done.');
                          await loadToolsPanelData();
                        }
                      }}
                      className="px-2 py-1 rounded bg-sky-500/15 text-sky-700 dark:text-cyan-200 inline-flex items-center gap-1 shrink-0"
                    >
                      <Play className="w-3 h-3" />
                      Run
                    </button>
                  </div>
                ))}

                {systemMetrics && (
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/80 dark:border-white/[0.06]">
                    Host: {systemMetrics.platform} · CPU {systemMetrics.cpuCores} cores · RAM {systemMetrics.memoryUsedPct}%
                    {automationLogs[0] ? ` · Last: ${automationLogs[0].taskName}` : ''}
                  </div>
                )}
              </div>

              {/* AI Model Router & Providers */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-white/10 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                    Model Preferences
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadProviders(true)}
                    disabled={loadingProviders}
                    className="text-[11px] text-sky-600 dark:text-cyan-300 hover:underline flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingProviders ? 'animate-spin' : ''}`} />
                    Check
                  </button>
                </div>

                {freeModelsCatalog.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="block text-[10.5px] text-slate-500">Primary Model</span>
                      <select
                        disabled={savingPrefs}
                        value={routerConfig?.primaryGeminiModel || 'gemini-4-hydrogen'}
                        onChange={async (e) => {
                          setSavingPrefs(true);
                          try {
                            const prefs = await memoryService.savePreferences({ primaryGeminiModel: e.target.value });
                            onPreferencesSynced?.(prefs);
                            await loadModelsAndBudget();
                          } finally {
                            setSavingPrefs(false);
                          }
                        }}
                        className="w-full bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-2 py-1 text-[11px]"
                      >
                        {freeModelsCatalog.map((m) => (
                          <option key={m.id} value={m.id}>{m.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[10.5px] text-slate-500">Fallback Model</span>
                      <select
                        disabled={savingPrefs}
                        value={routerConfig?.fallbackGeminiModel || 'gemini-3.1-flash-lite'}
                        onChange={async (e) => {
                          setSavingPrefs(true);
                          try {
                            const prefs = await memoryService.savePreferences({ fallbackGeminiModel: e.target.value });
                            onPreferencesSynced?.(prefs);
                            await loadModelsAndBudget();
                          } finally {
                            setSavingPrefs(false);
                          }
                        }}
                        className="w-full bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-2 py-1 text-[11px]"
                      >
                        {freeModelsCatalog.map((m) => (
                          <option key={m.id} value={m.id}>{m.label}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}

                {onChangeApiRouting && (
                  <div className="space-y-2 pt-1 border-t border-slate-200/80 dark:border-white/[0.06]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-600 dark:text-slate-300 font-medium">API Routing Mode</span>
                      <div className="inline-flex rounded-lg p-0.5 bg-slate-200/70 dark:bg-black/40 border border-slate-200 dark:border-white/10">
                        {(['auto', 'manual'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => onChangeApiRouting(m, m === 'auto' ? null : (selectedApiProvider || 'gemini'))}
                            className={`px-2.5 py-0.5 rounded text-[10.5px] font-medium capitalize ${
                              apiRoutingMode === m
                                ? 'bg-white dark:bg-sky-500/25 text-slate-900 dark:text-cyan-100 shadow-sm'
                                : 'text-slate-500'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                    {apiRoutingMode === 'manual' && (
                      <label className="block space-y-1">
                        <span className="block text-[10.5px] text-slate-500">Preferred Provider</span>
                        <select
                          value={selectedApiProvider || 'gemini'}
                          onChange={(e) => onChangeApiRouting('manual', e.target.value as ApiProviderId)}
                          className="w-full bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-2 py-1 text-[11px]"
                        >
                          {ROUTABLE_PROVIDERS.map((rp) => (
                            <option key={rp.id} value={rp.id}>{rp.label}</option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                )}

                {onChangeOllamaSettings && (
                  <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-white/[0.06]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-700 dark:text-slate-200 font-medium">
                        Offline Local AI (Ollama)
                      </span>
                      <button
                        type="button"
                        onClick={() => onChangeOllamaSettings(!offlineOllamaEnabled, ollamaModel)}
                        className={`px-2.5 py-0.5 rounded border text-[10.5px] font-medium ${
                          offlineOllamaEnabled
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500'
                        }`}
                      >
                        {offlineOllamaEnabled ? 'ON' : 'OFF'}
                      </button>
                    </div>
                    <div className="flex gap-1.5">
                      <select
                        value={ollamaModel}
                        onChange={(e) => onChangeOllamaSettings(offlineOllamaEnabled, e.target.value)}
                        aria-label="Ollama model"
                        className="flex-1 bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-2 py-1 text-[11px]"
                      >
                        {Array.from(new Set([ollamaModel, 'llama3.2', 'qwen2.5:7b', 'mistral', ...ollamaCheckStatus.models])).map((m) => (
                          <option key={m} value={m}>{m}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={ollamaCheckStatus.checking}
                        onClick={async () => {
                          setOllamaCheckStatus((p) => ({ ...p, checking: true }));
                          const st = await companionClientService.checkOllamaStatus();
                          setOllamaCheckStatus({
                            checking: false,
                            running: st.running,
                            models: st.models,
                            error: st.error,
                          });
                          if (st.running && st.models.length > 0 && !st.models.includes(ollamaModel)) {
                            onChangeOllamaSettings(offlineOllamaEnabled, st.models[0]);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-700 dark:text-cyan-200 text-[10.5px] font-medium shrink-0"
                      >
                        {ollamaCheckStatus.checking ? '...' : 'Check Ollama'}
                      </button>
                    </div>
                    {ollamaCheckStatus.running !== null && (
                      <div className={`text-[10.5px] ${ollamaCheckStatus.running ? 'text-emerald-600 dark:text-emerald-300' : 'text-amber-600 dark:text-amber-300'}`}>
                        {ollamaCheckStatus.running
                          ? `Ollama running (${ollamaCheckStatus.models.length} local model${ollamaCheckStatus.models.length === 1 ? '' : 's'})`
                          : ollamaCheckStatus.error || 'Ollama not detected on 127.0.0.1:11434.'}
                      </div>
                    )}
                  </div>
                )}

                {budgetUsage && (
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
                    <span>Daily Usage</span>
                    <span className="font-mono tabular-nums">
                      {budgetUsage.geminiRequestsToday} / {budgetUsage.dailyRequestBudget} requests
                    </span>
                  </div>
                )}

                {providerList.length > 0 && (
                  <div className="space-y-1.5 pt-1.5 border-t border-slate-200/80 dark:border-white/[0.06]">
                    {providerList
                      .filter((p) => ['gemini', 'groq', 'cerebras', 'openrouter', 'workers_ai', 'ollama', 'openai', 'claude', 'grok'].includes(p.id))
                      .map((p) => {
                        const badge =
                          p.healthStatus ||
                          (!p.keyConfigured
                            ? 'NOT CONFIGURED'
                            : p.status === 'online'
                            ? 'ONLINE'
                            : p.status === 'degraded'
                            ? 'DEGRADED'
                            : 'OFFLINE');
                        const badgeTone =
                          badge === 'ONLINE'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : badge === 'DEGRADED'
                            ? 'text-amber-600 dark:text-amber-300'
                            : badge === 'OFFLINE'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-400';
                        return (
                          <div key={p.id} className="space-y-0.5 text-[11px]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-700 dark:text-slate-200 flex items-center gap-1 truncate">
                                <Cpu className="w-3 h-3 text-slate-400 shrink-0" />
                                <span className="truncate">{p.name}</span>
                              </span>
                              <span className={`font-mono text-[10px] shrink-0 ${badgeTone}`}>
                                {badge}
                                {p.lastLatencyMs !== null && p.lastLatencyMs !== undefined ? ` · ${p.lastLatencyMs}ms` : ''}
                              </span>
                            </div>
                            {p.lastError && badge !== 'ONLINE' && (
                              <div className="text-[10px] text-rose-500/90 dark:text-rose-300/80 pl-4 truncate">
                                {p.lastError}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
                {/* Performance, Capability Registry & Safe Recovery */}
                <div className="pt-2 border-t border-slate-200/80 dark:border-white/[0.06] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400" />
                      Performance & Capabilities
                    </span>
                    <button
                      type="button"
                      disabled={runningRecovery}
                      onClick={async () => {
                        setRunningRecovery(true);
                        setRecoveryStatus(null);
                        try {
                          const res = await fetch('/api/diagnostics/recover', {
                            method: 'POST',
                            credentials: 'include',
                            headers: hybridSyncClient.getAuthHeaders({ 'Content-Type': 'application/json' }),
                          });
                          const d = await res.json().catch(() => ({}));
                          if (d?.performance) setPerformanceSnap(d.performance);
                          setRecoveryStatus(
                            d?.ok
                              ? `Recovered (${d.clearedCooldowns ?? 0} cooldowns, ${d.clearedCacheEntries ?? 0} cache cleared)`
                              : 'Recovery completed with warnings.'
                          );
                          await loadProviders(true);
                        } catch {
                          setRecoveryStatus('Unable to reach recovery endpoint.');
                        } finally {
                          setRunningRecovery(false);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-700 dark:text-cyan-200 text-[10.5px] font-medium disabled:opacity-50"
                    >
                      {runningRecovery ? 'Recovering...' : 'Run Safe Recovery'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px] text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                    <span>
                      Capabilities:{' '}
                      {capabilitySummary
                        ? `${capabilitySummary.availableCount}/${capabilitySummary.total}`
                        : '1,050+'}
                    </span>
                    <span>
                      Domains: {capabilitySummary ? capabilitySummary.groupsCount : '35+'}
                    </span>
                    <span>
                      Avg TTFT: {performanceSnap?.avgTtftMs ? `${performanceSnap.avgTtftMs}ms` : '—'}
                    </span>
                    <span>
                      Avg Total: {performanceSnap?.avgLatencyMs ? `${performanceSnap.avgLatencyMs}ms` : '—'}
                    </span>
                    <span>
                      Cache Hits: {performanceSnap ? performanceSnap.cacheHits : 0}
                    </span>
                    <span>
                      Requests: {performanceSnap ? performanceSnap.totalRequests : 0}
                    </span>
                    {performanceSnap?.apiRegistryHealth && (
                      <span className="col-span-2 text-emerald-700 dark:text-emerald-300">
                        Keyless APIs:{' '}
                        {performanceSnap.apiRegistryHealth.apis.filter((a) => a.status === 'ready').length}/
                        {performanceSnap.apiRegistryHealth.registryCount} ready ({performanceSnap.apiRegistryHealth.cacheEntries} cached)
                      </span>
                    )}
                  </div>
                  {performanceSnap?.apiRegistryHealth && (
                    <div className="mt-1 grid grid-cols-2 gap-1 text-[9.5px] font-mono text-slate-500 dark:text-slate-400">
                      {performanceSnap.apiRegistryHealth.apis.slice(0, 6).map((api) => (
                        <div key={api.id} className="flex items-center justify-between gap-1 truncate rounded bg-slate-100/70 dark:bg-slate-800/60 px-1.5 py-0.5">
                          <span className="truncate">{api.name.replace(/ API.*$/i, '')}</span>
                          <span className={api.status === 'ready' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                            {api.avgLatencyMs !== null ? `${api.avgLatencyMs}ms` : api.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {recoveryStatus && (
                    <div className="text-[10.5px] text-emerald-700 dark:text-emerald-300">
                      {recoveryStatus}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
