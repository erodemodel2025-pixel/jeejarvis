import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  Command,
  ImagePlus,
  LayoutGrid,
  Mail,
  MessageSquare,
  Mic,
  Monitor,
  Moon,
  OctagonX,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { SpaceHudBackground } from './components/SpaceHudBackground';
import { JarvisOrb } from './components/JarvisOrb';
import { PWAInstallBanner } from './components/PWAInstallBanner';
import { ResponsePanel, type TranscriptCorrectionMeta } from './components/ResponsePanel';
import { inspectResponseCompleteness } from './intelligence/mathResponseGuard';
import { JarvisBrandLogo } from './components/JarvisBrandLogo';
import { speechRecognitionService, type TranscriptMetadata } from './services/speechRecognitionService';
import { speechSynthesisService } from './services/speechSynthesisService';
import { audioAnalyzer } from './services/audioAnalyzer';
import { memoryService } from './services/memoryService';
import { voiceEngine } from './services/voiceEngine';
import { voiceController } from './services/voiceController';
import {
  connectGmail,
  disconnectGmail,
  getGmailAuthState,
  getScopedAuthHeaders,
  markGmailTokenExpired,
  subscribeGmailAuth,
  type GmailAuthState,
} from './services/gmailAuthService';
import { companionClientService, type CompanionBridgeState } from './services/companionClientService';
import { hybridSyncClient, type HybridSyncState } from './services/hybridSyncClient';
import { sendCrossPlatformNotification } from './services/platformBridge';
import {
  handTrackingService,
  type HandCalibrationConfig,
  type HandTrackingFrame,
} from './services/handTrackingService';
import { readClipboardOnCommand, scanSensitiveClipboardContent, writeClipboardOnCommand } from './services/clipboardService';
import { VisionManager } from './managers/visionManager';
import { VoiceManager } from './managers/voiceManager';
import { detectQueryLanguage } from './intelligence/queryNormalizer';
import { correctTamilTranscript } from './intelligence/tamilTextCorrector';
import { buildDailyJeeMission, detectJeeCommand, DailyMissionPlan } from './jee/jeeIntelligenceEngine';
import {
  clearIntroPlayedThisSession,
  hasCompletedFirstRunOnboarding,
  hasIntroPlayedThisSession,
  markIntroPlayedThisSession,
  readDisplayIntroPreference,
  writeDisplayIntroPreference,
} from './intro/displayIntroPreference';
import { StartupDisplayIntro } from './intro/StartupDisplayIntro';
import { REMOVED_LEGACY_FISH_VOICE_IDS, normalizeFishVoiceId } from './config/voiceConfig';
import { checkForNewGmailMessages, readGmailNotificationSettings } from './services/gmailNotificationService';
import {
  AnswerCardData,
  ApiProviderId,
  ApiRoutingMetadata,
  ApiRoutingMode,
  AssistantState,
  BackendConnectionState,
  ChatMessage,
  CodeArtifactPayload,
  ConversationSummaryRecord,
  ConversationThreadMeta,
  DocumentAnalysisResult,
  DocumentAttachment,
  EducationBoard,
  EmailComposePreview,
  FishTtsDiagnostics,
  FishVoiceOption,
  HudIntensity,
  ImageAttachmentInput,
  IntelligenceMode,
  JeeAnalyticsSummary,
  JeeOverlaySection,
  JeeProfile,
  JeeSubject,
  LanguageMode,
  PcControlActionType,
  PendingConfirmationRecord,
  PersonalityStyle,
  ProactiveSuggestionRecord,
  ResearchReport,
  ResponseLengthPreference,
  RevisionQueueItem,
  RevisionStage,
  ThemePreference,
  UserPreferences,
  VerifiedSourceRef,
  VisionAnalysisResult,
  VoiceInputMode,
  VoiceMode,
  VoiceState,
  WidgetId,
} from './types';
import { INTELLIGENCE_MODES, PERSONALITY_STYLE_CATALOG } from './config/modelConfig';
import { parseEmailWorkspaceCommand } from './services/gmailNlu';
import { useWidgetManager } from './components/widgets/useWidgetManager';
import type { EmailWorkspaceTab } from './components/widgets/FloatingEmailWidget';
import { JARVIS_WIDGET_CATALOG, JARVIS_WIDGET_DEFINITIONS } from './components/widgets/JarvisWidgetsHub';
import type { WidgetDefinition } from './components/widgets/widgetTypes';

const FloatingEmailWidget = lazy(() =>
  import('./components/widgets/FloatingEmailWidget').then((m) => ({ default: m.FloatingEmailWidget }))
);
const JarvisWidgetsHub = lazy(() =>
  import('./components/widgets/JarvisWidgetsHub').then((m) => ({ default: m.JarvisWidgetsHub }))
);
const EverywhereFloatingAssistant = lazy(() =>
  import('./components/EverywhereFloatingAssistant').then((m) => ({ default: m.EverywhereFloatingAssistant }))
);
const AnswerCard = lazy(() =>
  import('./components/AnswerCard').then((m) => ({ default: m.AnswerCard }))
);
const CompressedHubDrawer = lazy(() =>
  import('./components/CompressedHubDrawer').then((m) => ({ default: m.CompressedHubDrawer }))
);
const DeveloperTestDrawer = lazy(() =>
  import('./components/DeveloperTestDrawer').then((m) => ({ default: m.DeveloperTestDrawer }))
);
const JeePracticeOverlay = lazy(() =>
  import('./components/JeePracticeOverlay').then((m) => ({ default: m.JeePracticeOverlay }))
);
const JeePyqExplorer = lazy(() =>
  import('./components/JeePyqExplorer').then((m) => ({ default: m.JeePyqExplorer }))
);
const JeeMockSimulator = lazy(() =>
  import('./components/JeeMockSimulator').then((m) => ({ default: m.JeeMockSimulator }))
);
const FormulaAndTricksView = lazy(() =>
  import('./components/FormulaAndTricksView').then((m) => ({ default: m.FormulaAndTricksView }))
);
const JeeAnalyticsProfileView = lazy(() =>
  import('./components/JeeAnalyticsProfileView').then((m) => ({ default: m.JeeAnalyticsProfileView }))
);
const FocusTimerView = lazy(() =>
  import('./components/FocusTimerView').then((m) => ({ default: m.FocusTimerView }))
);
const FirstRunOnboardingModal = lazy(() =>
  import('./components/FirstRunOnboardingModal').then((m) => ({ default: m.FirstRunOnboardingModal }))
);

const EMAIL_WORKSPACE_WIDGET_DEFS: WidgetDefinition[] = [
  {
    id: 'email_workspace',
    title: 'Email Workspace',
    defaultBounds: (vw, vh) => {
      const width = Math.min(760, Math.max(360, vw - 48));
      const height = Math.min(620, Math.max(420, vh - 110));
      return {
        x: Math.max(16, Math.round((vw - width) / 2)),
        y: Math.max(56, Math.round((vh - height) / 2)),
        width,
        height,
      };
    },
  },
];

const ALL_WIDGET_DEFS: WidgetDefinition[] = [
  ...EMAIL_WORKSPACE_WIDGET_DEFS,
  ...JARVIS_WIDGET_DEFINITIONS,
];

function getSessionId(): string {
  try {
    let sid = localStorage.getItem('jarvis_session_id');
    if (!sid) {
      sid = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem('jarvis_session_id', sid);
    }
    return sid;
  } catch {
    return 'default';
  }
}

function isWhyFollowUp(text: string): boolean {
  const lower = text.trim().toLowerCase().replace(/[?!.]+$/g, '');
  return (
    lower === 'why' ||
    lower === 'yen' ||
    lower === 'edhuku' ||
    /^(?:why|reason|how come|explain why|why is that|why does that happen|why so|go deeper|deeper)$/i.test(lower)
  );
}

function isTopicContinuation(text: string): boolean {
  const lower = text.trim().toLowerCase().replace(/[?!.]+$/g, '');
  return (
    lower.split(/\s+/).length <= 5 &&
    /^(?:example|give (?:an )?example|formula|formula\?|trick|shortcut|proof|derivation|one more|again|repeat|summarize|more|next|test me on this|question on this|what jobs|which jobs|what about nit|what about iit|which is better|in detail|short ah sollu)\b/i.test(
      lower
    )
  );
}

function extractTopicLabel(text: string): string {
  const cleaned = text
    .replace(/\b(explain|pannu|sollu|what is|define|teach me|help me with|about|formula for|derivations? of|how does|work|tell me)\b/gi, '')
    .replace(/[?!.,]+/g, '')
    .trim();
  if (!cleaned) return text.trim().slice(0, 48);
  const words = cleaned.split(/\s+/).slice(0, 6).join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export default function App() {
  const [voiceState, setVoiceState] = useState<VoiceState>(() => voiceController.getState());
  const [voiceMode, setVoiceMode] = useState<VoiceMode>('study');
  const [intelligenceMode, setIntelligenceMode] = useState<IntelligenceMode>('fast');
  const [personalityStyle, setPersonalityStyle] = useState<PersonalityStyle>('professional');
  const [hybridSyncState, setHybridSyncState] = useState<HybridSyncState>(() => hybridSyncClient.getState());
  const [jaceSuggestions, setJaceSuggestions] = useState<ProactiveSuggestionRecord[]>([]);
  const [showCommandPalette, setShowCommandPalette] = useState<boolean>(false);
  const [commandPaletteQuery, setCommandPaletteQuery] = useState<string>('');
  const [isVoicePaused, setIsVoicePaused] = useState<boolean>(() => voiceEngine.getIsPaused());
  const [voiceInputMode, setVoiceInputMode] = useState<VoiceInputMode>(() => voiceController.getInputMode());
  const [classroomMode, setClassroomMode] = useState<boolean>(() => voiceController.getClassroomMode());
  const [handsFreeMode, setHandsFreeMode] = useState<boolean>(() => VoiceManager.getHandsFree());
  const [silenceThresholdMs, setSilenceThresholdMs] = useState<number>(() => voiceController.getSilenceThresholdMs());
  const [responseLength, setResponseLength] = useState<ResponseLengthPreference>('normal');
  const [careerFairMode, setCareerFairMode] = useState<boolean>(false);
  const [smartBoardMode, setSmartBoardMode] = useState<boolean>(false);
  const [theme, setTheme] = useState<ThemePreference>(() => {
    try {
      return localStorage.getItem('jeejarvis_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [hudIntensity, setHudIntensity] = useState<HudIntensity>(() => {
    try {
      const saved = localStorage.getItem('jeejarvis_hud_intensity');
      return saved === 'minimal' || saved === 'full' ? saved : 'standard';
    } catch {
      return 'standard';
    }
  });
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    try {
      return localStorage.getItem('jeejarvis_reduced_motion') === 'true';
    } catch {
      return false;
    }
  });
  const [displayIntro, setDisplayIntro] = useState<boolean>(() => readDisplayIntroPreference());
  const [showStartupIntro, setShowStartupIntro] = useState<boolean>(
    () => readDisplayIntroPreference() && !hasIntroPlayedThisSession()
  );
  const [showOnboardingModal, setShowOnboardingModal] = useState<boolean>(
    () => !readDisplayIntroPreference() && !hasCompletedFirstRunOnboarding()
  );

  const [lastUserPrompt, setLastUserPrompt] = useState<string>('');
  const [lastTranscriptCorrection, setLastTranscriptCorrection] = useState<TranscriptCorrectionMeta | null>(null);
  const [lastAssistantReply, setLastAssistantReply] = useState<string>('');
  const [lastAnswerCard, setLastAnswerCard] = useState<AnswerCardData | null>(null);
  const [lastReplySources, setLastReplySources] = useState<VerifiedSourceRef[]>([]);
  const [lastRouting, setLastRouting] = useState<ApiRoutingMetadata | null>(null);
  const [lastReplyLang, setLastReplyLang] = useState<string>('en');
  const [suggestedFollowUps, setSuggestedFollowUps] = useState<string[]>([]);
  const [conversationSummary, setConversationSummary] = useState<ConversationSummaryRecord | null>(null);
  const [liveInterimSpeech, setLiveInterimSpeech] = useState<string>('');
  const [speakerLockStatus, setSpeakerLockStatus] = useState<{ speakerLocked: boolean; distantNoiseRejected: boolean } | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isResponseCollapsed, setIsResponseCollapsed] = useState<boolean>(false);
  const [hasInteracted, setHasInteracted] = useState<boolean>(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  const [isOnline, setIsOnline] = useState<boolean>(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [backendState, setBackendState] = useState<BackendConnectionState>('connecting');
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [lastTtftMs, setLastTtftMs] = useState<number | null>(null);
  const [activeCapability, setActiveCapability] = useState<{ id: string; name: string; group: string } | null>(null);
  const [isResponseIncomplete, setIsResponseIncomplete] = useState<boolean>(false);
  const [incompleteReason, setIncompleteReason] = useState<string | null>(null);
  const [connectionProblem, setConnectionProblem] = useState<boolean>(false);
  const [dismissedOfflineBanner, setDismissedOfflineBanner] = useState<boolean>(false);

  const [isMuted, setIsMuted] = useState<boolean>(() => voiceEngine.getIsMuted());
  const [speechSpeed, setSpeechSpeed] = useState<number>(() => voiceEngine.getSpeechSpeed());
  const [speechVolume, setSpeechVolume] = useState<number>(() => voiceEngine.getSpeechVolume());
  const [languageMode, setLanguageMode] = useState<LanguageMode>('auto');
  const [educationBoard, setEducationBoard] = useState<EducationBoard>('NCERT');
  const [apiRoutingMode, setApiRoutingMode] = useState<ApiRoutingMode>('auto');
  const [selectedApiProvider, setSelectedApiProvider] = useState<ApiProviderId | null>(null);
  const [offlineOllamaEnabled, setOfflineOllamaEnabled] = useState<boolean>(false);
  const [ollamaModel, setOllamaModel] = useState<string>('llama3.2');
  const [handTrackingState, setHandTrackingState] = useState<HandTrackingFrame>(() => handTrackingService.getState());
  const [handCalibration, setHandCalibration] = useState<HandCalibrationConfig>(() => handTrackingService.getCalibration());
  const [textInput, setTextInput] = useState<string>('');
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [attachedImages, setAttachedImages] = useState<ImageAttachmentInput[]>([]);
  const lastVisualContextRef = useRef<ImageAttachmentInput[]>([]);
  const [attachedDocument, setAttachedDocument] = useState<DocumentAttachment | null>(null);
  const [educationalMode, setEducationalMode] = useState<'standard' | 'fast' | 'socratic' | 'mcq'>('standard');
  const [isCapturingScreen, setIsCapturingScreen] = useState<boolean>(false);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmationRecord | null>(null);
  const [emailPreview, setEmailPreview] = useState<EmailComposePreview | null>(null);
  const [emailWorkspaceTab, setEmailWorkspaceTab] = useState<EmailWorkspaceTab>('compose');
  const {
    widgets,
    openWidget,
    closeWidget,
    minimizeWidget,
    restoreWidget,
    toggleMaximizeWidget,
    focusWidget,
    resetWidget,
    updateWidgetBounds,
    applyWorkspaceCommand,
  } = useWidgetManager(ALL_WIDGET_DEFS);
  const [lastResearchReport, setLastResearchReport] = useState<ResearchReport | null>(null);
  const [lastVisionAnalysis, setLastVisionAnalysis] = useState<VisionAnalysisResult | null>(null);
  const [lastDocumentAnalysis, setLastDocumentAnalysis] = useState<DocumentAnalysisResult | null>(null);
  const [codeArtifacts, setCodeArtifacts] = useState<CodeArtifactPayload[]>([]);
  const [activeCodeArtifact, setActiveCodeArtifact] = useState<CodeArtifactPayload | null>(null);
  const [suggestedWidgets, setSuggestedWidgets] = useState<WidgetId[]>([]);
  const [showWidgetMenu, setShowWidgetMenu] = useState<boolean>(false);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [everywhereVisible, setEverywhereVisible] = useState<boolean>(() => {
    try {
      return localStorage.getItem('jee_jarvis_everywhere_visible_v1') !== '0';
    } catch {
      return true;
    }
  });
  const [liveClock, setLiveClock] = useState<string>(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );
  const [locationContext, setLocationContext] = useState<{ lat?: number; lon?: number; city?: string } | null>(null);
  const [awaitingLocationConfirm, setAwaitingLocationConfirm] = useState<string | null>(null);
  const [keyboardOffsetPx, setKeyboardOffsetPx] = useState<number>(0);

  const [memoryEnabled, setMemoryEnabled] = useState<boolean>(true);
  const [needsGmailAuth, setNeedsGmailAuth] = useState<boolean>(false);
  const [gmailState, setGmailState] = useState<GmailAuthState>(() => getGmailAuthState());
  const [companionState, setCompanionState] = useState<CompanionBridgeState>(() => companionClientService.getState());
  const pendingGmailRetryPromptRef = useRef<string | null>(null);

  const [showHub, setShowHub] = useState<boolean>(false);
  const [activeOverlay, setActiveOverlay] = useState<JeeOverlaySection>('none');
  const [practiceConfig, setPracticeConfig] = useState<{ subject?: JeeSubject; chapter?: string; difficulty?: number }>({});
  const [mockMinutes, setMockMinutes] = useState<number>(30);
  const [focusMinutes, setFocusMinutes] = useState<number>(25);

  const [jeeProfile, setJeeProfile] = useState<JeeProfile | null>(null);
  const [jeeAnalytics, setJeeAnalytics] = useState<JeeAnalyticsSummary | null>(null);
  const [revisionQueue, setRevisionQueue] = useState<RevisionQueueItem[]>([]);
  const [dailyMission, setDailyMission] = useState<DailyMissionPlan | null>(null);

  const [lastRequestSummary, setLastRequestSummary] = useState<string>('');
  const [lastResponseStatus, setLastResponseStatus] = useState<string>('');
  const [clientErrors, setClientErrors] = useState<string[]>([]);

  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [conversationTurns, setConversationTurns] = useState<ChatMessage[]>([]);
  const [conversationThreads, setConversationThreads] = useState<ConversationThreadMeta[]>([]);
  const [threadsTotal, setThreadsTotal] = useState<number>(0);
  const [threadsHasMore, setThreadsHasMore] = useState<boolean>(false);
  const [loadingMoreThreads, setLoadingMoreThreads] = useState<boolean>(false);
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingThreadTitle, setEditingThreadTitle] = useState<string>('');
  const [historySearchQuery, setHistorySearchQuery] = useState<string>('');
  const [historySearchResults, setHistorySearchResults] = useState<Array<{ sessionId: string; role: string; content: string; createdAt: string }>>([]);
  const [showDevDrawer, setShowDevDrawer] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('dev') === '1';
  });

  const [availableVoices, setAvailableVoices] = useState<FishVoiceOption[]>([]);
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(() => voiceEngine.getSelectedVoiceId());
  const [ttsDiagnostics, setTtsDiagnostics] = useState<FishTtsDiagnostics>(() => voiceEngine.getDiagnostics());

  const inputFormRef = useRef<HTMLFormElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const handVideoRef = useRef<HTMLVideoElement | null>(null);
  const conversationHistoryRef = useRef<ChatMessage[]>([]);
  const lastSubmittedQueryRef = useRef<{ key: string; timestamp: number } | null>(null);
  const inFlightQueryKeyRef = useRef<string | null>(null);
  const lastQueryForRetryRef = useRef<string>('');
  const activeChatAbortRef = useRef<AbortController | null>(null);
  const healthTimerRef = useRef<number | null>(null);
  const sessionIdRef = useRef<string>(getSessionId());
  const activeTopicRef = useRef<string>('');
  const whyDepthRef = useRef<number>(0);
  const pendingClipboardSendRef = useRef<{ text: string; operation: string; targetLanguage?: string; reasons: string[] } | null>(null);
  const hasIdlePromptedRef = useRef<boolean>(false);

  const logClientIssue = useCallback((msg: string) => {
    const ts = new Date().toLocaleTimeString('en-US', { hour12: false });
    setClientErrors((prev) => [`[${ts}] ${msg}`, ...prev].slice(0, 12));
    if (!/network|offline|unreachable/i.test(msg)) {
      const cat = /mic|speech recognition|stt/i.test(msg)
        ? 'voice_stt'
        : /tts|voice|audio|speech synthesis/i.test(msg)
        ? 'voice_tts'
        : 'client';
      void fetch('/api/diagnostics/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: cat, source: 'client_ui', severity: 'warn', message: msg }),
      }).catch(() => {});
    }
  }, []);

  // Theme, Dynamic Day/Night Favicon & Reduced Motion application
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    if (reducedMotion) root.classList.add('reduced-motion');
    else root.classList.remove('reduced-motion');
    try {
      localStorage.setItem('jeejarvis_theme', theme);
      localStorage.setItem('jeejarvis_reduced_motion', String(reducedMotion));
      localStorage.setItem('jeejarvis_hud_intensity', hudIntensity);
    } catch {
      // ignore
    }
    try {
      const iconHref = theme === 'light' ? '/logo-light.png' : '/logo-dark.png';
      const primaryIcon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (primaryIcon) {
        primaryIcon.type = 'image/png';
        primaryIcon.href = iconHref;
      }
      const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (themeMeta) {
        themeMeta.content = theme === 'light' ? '#f8fafc' : '#05070e';
      }
    } catch {
      // ignore DOM icon sync errors
    }
  }, [theme, reducedMotion, hudIntensity]);

  // Mobile/tablet soft keyboard visualViewport positioning
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const updateViewportOffset = () => {
      const diff = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setKeyboardOffsetPx(diff > 40 ? diff : 0);
    };
    vv.addEventListener('resize', updateViewportOffset);
    vv.addEventListener('scroll', updateViewportOffset);
    return () => {
      vv.removeEventListener('resize', updateViewportOffset);
      vv.removeEventListener('scroll', updateViewportOffset);
    };
  }, []);

  // Sync unified VoiceController, Gmail Auth & Local Companion Bridge states
  useEffect(() => {
    const unsubVoice = voiceController.subscribeState((state) => {
      setVoiceState(state);
    });
    const unsubPause = voiceEngine.subscribePause((paused) => {
      setIsVoicePaused(paused);
    });
    const unsubGmail = subscribeGmailAuth((st) => {
      setGmailState(st);
      if (st.connected) {
        setNeedsGmailAuth(false);
      } else if (st.error) {
        setNoticeMessage(st.error);
      }
    });
    const unsubComp = companionClientService.subscribe((st) => {
      setCompanionState(st);
    });
    const unsubHand = handTrackingService.subscribe((frame) => {
      setHandTrackingState(frame);
    });
    void hybridSyncClient.initialize();
    const unsubHybrid = hybridSyncClient.subscribe((st) => {
      setHybridSyncState(st);
      const nextUid = st.account?.id || getGmailAuthState().user?.email?.toLowerCase() || 'default';
      memoryService.setActiveUserId(nextUid);
    });
    const unsubSyncEvents = hybridSyncClient.onSyncEvent((ev) => {
      if (ev.entityType === 'preferences') {
        void memoryService.loadPreferences().then((prefs) => {
          if (prefs.preferredLanguage) setLanguageMode(prefs.preferredLanguage);
          if (prefs.voiceMode && prefs.voiceMode !== 'mock') setVoiceMode(prefs.voiceMode);
          if (prefs.intelligenceMode && prefs.intelligenceMode in INTELLIGENCE_MODES) {
            setIntelligenceMode(prefs.intelligenceMode);
          }
          if (prefs.personalityStyle && prefs.personalityStyle in PERSONALITY_STYLE_CATALOG) {
            setPersonalityStyle(prefs.personalityStyle);
          }
          if (prefs.responseLength) setResponseLength(prefs.responseLength);
          if (typeof prefs.memoryEnabled === 'boolean') setMemoryEnabled(prefs.memoryEnabled);
        });
      } else if (ev.entityType === 'memory') {
        void memoryService.syncFromServer();
      } else if (ev.entityType === 'conversation' && ev.entityId === sessionIdRef.current) {
        fetch(`/api/history?sessionId=${encodeURIComponent(sessionIdRef.current)}`, {
          credentials: 'include',
          headers: getScopedAuthHeaders(),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (Array.isArray(data?.messages)) {
              const mapped: ChatMessage[] = data.messages.map((m: any) => ({
                role: m.role === 'user' ? 'user' : 'assistant',
                content: String(m.content || ''),
                language: m.language || 'en',
                timestamp: Date.parse(m.createdAt) || Date.now(),
                sources: Array.isArray(m.sources) ? m.sources : [],
              }));
              conversationHistoryRef.current = mapped;
              setConversationTurns(mapped);
            }
          })
          .catch(() => {});
      }

      if (hybridSyncClient.getState().notificationPreferences?.syncAlertsEnabled && typeof document !== 'undefined' && document.hidden) {
        void sendCrossPlatformNotification(
          'JEE JARVIS Synced',
          `Updated ${ev.entityType} from another device.`
        );
      }
    });
    return () => {
      unsubVoice();
      unsubPause();
      unsubGmail();
      unsubComp();
      unsubHand();
      unsubHybrid();
      unsubSyncEvents();
      handTrackingService.stop();
    };
  }, []);

  // Execute safe HUD interactions when MediaPipe hand gestures fire
  useEffect(() => {
    if (!handTrackingState.active) return;

    if (handTrackingState.openPalmTriggered) {
      if (voiceState === 'speaking') {
        voiceEngine.togglePauseSpeaking();
        setNoticeMessage('Open-palm gesture toggled speech playback.');
      } else {
        const nextMuted = !isMuted;
        setIsMuted(nextMuted);
        voiceEngine.setMuted(nextMuted);
        setNoticeMessage(nextMuted ? 'Open-palm gesture muted voice.' : 'Open-palm gesture unmuted voice.');
      }
    }

    if (handTrackingState.pinchClicked && handTrackingState.cursor && typeof document !== 'undefined') {
      const px = Math.max(0, Math.min(window.innerWidth - 1, Math.round(handTrackingState.cursor.x * window.innerWidth)));
      const py = Math.max(0, Math.min(window.innerHeight - 1, Math.round(handTrackingState.cursor.y * window.innerHeight)));
      const el = document.elementFromPoint(px, py) as HTMLElement | null;
      const target = el?.closest('button, a, input, select, textarea, [role="button"]') as HTMLElement | null;
      if (target && !target.hasAttribute('disabled')) {
        target.click();
      }
    }

    if (handTrackingState.zoomDelta !== 0 && typeof document !== 'undefined') {
      const mainEl = document.querySelector('main');
      if (mainEl) {
        mainEl.scrollBy({ top: -handTrackingState.zoomDelta, behavior: 'auto' });
      }
    }
  }, [handTrackingState, isMuted, voiceState]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveClock(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowWidgetMenu(false);
        setCommandPaletteQuery('');
        setShowCommandPalette((prev) => !prev);
      } else if (e.key === 'Escape') {
        if (showCommandPalette) setShowCommandPalette(false);
        if (showWidgetMenu) setShowWidgetMenu(false);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [showCommandPalette, showWidgetMenu]);

  useEffect(() => {
    voiceController.setOverlayLocked(activeOverlay === 'mock' || showStartupIntro);
  }, [activeOverlay, showStartupIntro]);

  useEffect(() => {
    return voiceEngine.subscribeDiagnostics(setTtsDiagnostics);
  }, []);

  const refreshJeeData = useCallback(async () => {
    try {
      const [profRes, anaRes, revRes] = await Promise.all([
        fetch('/api/jee/profile'),
        fetch('/api/jee/analytics'),
        fetch('/api/jee/revision'),
      ]);
      let nextProf: JeeProfile | null = null;
      let nextAna: JeeAnalyticsSummary | null = null;
      let nextRev: RevisionQueueItem[] = [];

      if (profRes.ok) {
        const d = await profRes.json();
        nextProf = d.profile || null;
        if (nextProf) {
          setJeeProfile(nextProf);
          if (nextProf.preferredMode && nextProf.preferredMode !== 'mock') {
            setVoiceMode(nextProf.preferredMode);
          }
        }
      }
      if (anaRes.ok) {
        const d = await anaRes.json();
        nextAna = d.analytics || null;
        if (nextAna) setJeeAnalytics(nextAna);
      }
      if (revRes.ok) {
        const d = await revRes.json();
        nextRev = Array.isArray(d.items) ? d.items : [];
        setRevisionQueue(nextRev);
      }
      if (nextProf && nextAna) {
        setDailyMission(buildDailyJeeMission(nextProf, nextAna, nextRev));
      }
      setConnectionProblem(false);
    } catch (err: any) {
      logClientIssue(`JEE sync error: ${err?.message || 'network unreachable'}`);
    }
  }, [logClientIssue]);

  // Immediate history + idle-deferred secondary boot fetches for faster initial paint
  useEffect(() => {
    let cancelled = false;

    fetch(`/api/history?sessionId=${encodeURIComponent(sessionIdRef.current)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (Array.isArray(data?.messages) && data.messages.length > 0) {
          const mapped: ChatMessage[] = data.messages.map((m: any) => ({
            role: m.role === 'user' ? 'user' : 'assistant',
            content: String(m.content || ''),
            language: m.language || 'en',
            timestamp: Date.parse(m.createdAt) || Date.now(),
            sources: Array.isArray(m.sources) ? m.sources : [],
          }));
          conversationHistoryRef.current = mapped;
          setConversationTurns(mapped);
          setHasInteracted(true);
          const lastUser = [...mapped].reverse().find((m) => m.role === 'user');
          const lastAsst = [...mapped].reverse().find((m) => m.role === 'assistant');
          if (lastUser) setLastUserPrompt(lastUser.content);
          if (lastAsst) {
            setLastAssistantReply(lastAsst.content);
            setLastReplySources(lastAsst.sources || []);
          }
        }
        if (data?.summary) {
          setConversationSummary(data.summary);
        }
      })
      .catch(() => {});

    const runDeferredBoot = () => {
      if (cancelled) return;
      voiceEngine
        .getAvailableVoices()
        .then((list) => {
          if (!cancelled && Array.isArray(list) && list.length > 0) {
            setAvailableVoices(list);
            setSelectedVoiceId(voiceEngine.getSelectedVoiceId());
          }
        })
        .catch(() => {});
      memoryService.syncFromServer().catch(() => {});
      memoryService
        .loadPreferences()
        .then((prefs) => {
          if (cancelled) return;
          if (prefs.preferredLanguage) setLanguageMode(prefs.preferredLanguage);
          if (prefs.voiceMode && prefs.voiceMode !== 'mock') setVoiceMode(prefs.voiceMode);
          if (prefs.selectedVoiceId) {
            const hasLocalVoice = (() => {
              try {
                return Boolean(localStorage.getItem('jeejarvis_fish_voice_id'));
              } catch {
                return false;
              }
            })();
            const normPrefVoice = normalizeFishVoiceId(prefs.selectedVoiceId);
            if (!hasLocalVoice && normPrefVoice && !REMOVED_LEGACY_FISH_VOICE_IDS.has(normPrefVoice)) {
              const applied = voiceEngine.setSelectedVoiceId(normPrefVoice);
              setSelectedVoiceId(applied);
            }
          }
          if (prefs.intelligenceMode && prefs.intelligenceMode in INTELLIGENCE_MODES) {
            setIntelligenceMode(prefs.intelligenceMode);
          }
          if (prefs.personalityStyle && prefs.personalityStyle in PERSONALITY_STYLE_CATALOG) {
            setPersonalityStyle(prefs.personalityStyle);
          }
          if (prefs.responseLength) setResponseLength(prefs.responseLength);
          if (typeof prefs.classroomMode === 'boolean') {
            setClassroomMode(prefs.classroomMode);
            voiceController.setClassroomMode(prefs.classroomMode);
          }
          if (typeof prefs.silenceThresholdMs === 'number') {
            setSilenceThresholdMs(prefs.silenceThresholdMs);
            voiceController.setSilenceThresholdMs(prefs.silenceThresholdMs);
          }
          if (typeof prefs.memoryEnabled === 'boolean') {
            setMemoryEnabled(prefs.memoryEnabled);
          }
          if (prefs.educationBoard) setEducationBoard(prefs.educationBoard);
          if (prefs.apiRoutingMode) setApiRoutingMode(prefs.apiRoutingMode);
          if (prefs.selectedApiProvider !== undefined) setSelectedApiProvider(prefs.selectedApiProvider ?? null);
          if (typeof prefs.offlineOllamaEnabled === 'boolean') setOfflineOllamaEnabled(prefs.offlineOllamaEnabled);
          if (prefs.ollamaModel) setOllamaModel(prefs.ollamaModel);
        })
        .catch(() => {});
      fetch(
        `/api/jace/suggestions?sessionId=${encodeURIComponent(sessionIdRef.current)}`,
        { credentials: 'include', headers: getScopedAuthHeaders() }
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!cancelled && Array.isArray(d?.suggestions)) {
            setJaceSuggestions(d.suggestions);
          }
        })
        .catch(() => {});
      void refreshJeeData();
    };

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const idleId = (window as any).requestIdleCallback(runDeferredBoot, { timeout: 600 });
      return () => {
        cancelled = true;
        (window as any).cancelIdleCallback?.(idleId);
      };
    }

    const timerId = globalThis.setTimeout(runDeferredBoot, 150);
    return () => {
      cancelled = true;
      globalThis.clearTimeout(timerId);
    };
  }, [refreshJeeData]);

  // Health monitor with exponential backoff
  const checkBackendHealth = useCallback(async (attempt: number = 0) => {
    if (healthTimerRef.current) {
      clearTimeout(healthTimerRef.current);
      healthTimerRef.current = null;
    }
    if (attempt === 0) setBackendState((prev) => (prev === 'online' ? 'online' : 'connecting'));

    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await res.json();
      setBackendState('online');
      setConnectionProblem(false);
    } catch {
      setBackendState('offline');
      setConnectionProblem(true);
      const delays = [1000, 2000, 4000, 8000];
      if (attempt < delays.length) {
        healthTimerRef.current = window.setTimeout(() => {
          void checkBackendHealth(attempt + 1);
        }, delays[attempt]);
      }
    }
  }, []);

  useEffect(() => {
    void checkBackendHealth(0);
    return () => {
      if (healthTimerRef.current) clearTimeout(healthTimerRef.current);
    };
  }, [checkBackendHealth]);

  // Ref-driven input border glow while listening/speaking (zero React state re-renders)
  useEffect(() => {
    const formEl = inputFormRef.current;
    const isActiveAudio =
      voiceState === 'listening' ||
      voiceState === 'speechDetected' ||
      voiceState === 'endpointPending' ||
      voiceState === 'speaking';

    if (!isActiveAudio || reducedMotion) {
      if (formEl) formEl.style.boxShadow = '';
      return;
    }

    let animId = 0;
    const updateGlow = () => {
      const level = audioAnalyzer.getAmplitude();
      if (inputFormRef.current) {
        inputFormRef.current.style.boxShadow = `0 0 ${Math.round(10 + level * 18)}px rgba(6, 182, 212, ${(0.14 + level * 0.24).toFixed(2)})`;
      }
      animId = requestAnimationFrame(updateGlow);
    };
    animId = requestAnimationFrame(updateGlow);
    return () => {
      cancelAnimationFrame(animId);
      if (inputFormRef.current) inputFormRef.current.style.boxShadow = '';
    };
  }, [voiceState, reducedMotion]);

  useEffect(() => {
    const unlock = () => {
      voiceEngine.unlockAudio();
      window.removeEventListener('click', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('pointerdown', unlock);
    };
    window.addEventListener('click', unlock);
    window.addEventListener('keydown', unlock);
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('pointerdown', unlock, { passive: true });
    return () => {
      window.removeEventListener('click', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('pointerdown', unlock);
    };
  }, []);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      setDismissedOfflineBanner(false);
      void checkBackendHealth(0);
      void refreshJeeData();
    };
    const onOffline = () => {
      setIsOnline(false);
      setBackendState('offline');
      setDismissedOfflineBanner(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [checkBackendHealth, refreshJeeData]);

  useEffect(() => {
    speechRecognitionService.setLanguage(languageMode);
  }, [languageMode]);

  const speakResponse = useCallback(
    (text: string, lang = 'en') => {
      if (activeOverlay === 'mock' || showStartupIntro) return;
      voiceEngine.unlockAudio();
      voiceEngine.speakAIResponse(text, lang);
    },
    [activeOverlay, showStartupIntro]
  );

  const stopInteraction = useCallback(() => {
    if (activeChatAbortRef.current) {
      try {
        activeChatAbortRef.current.abort();
      } catch {
        // ignore
      }
      activeChatAbortRef.current = null;
    }
    inFlightQueryKeyRef.current = null;
    voiceController.forceReset('user_stop');
    setIsProcessing(false);
    setLiveInterimSpeech('');
    setSpeakerLockStatus(null);
  }, []);

  const handleEmergencyStop = useCallback(async () => {
    stopInteraction();
    voiceEngine.stopSpeaking();
    handTrackingService.stop('Emergency stop deactivated camera tracking.');
    setPendingConfirmation(null);
    setEmailPreview(null);
    try {
      await fetch('/api/emergency-stop', {
        method: 'POST',
        headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ sessionId: sessionIdRef.current }),
      });
    } catch {
      // ignore offline
    }
    setNoticeMessage('Emergency stop activated. Speech, camera tracking, active requests, and pending confirmations cancelled.');
  }, [stopInteraction]);

  const handleToggleMemoryEnabled = useCallback(async (nextEnabled?: boolean) => {
    const target = typeof nextEnabled === 'boolean' ? nextEnabled : !memoryEnabled;
    setMemoryEnabled(target);
    await memoryService.savePreferences({ memoryEnabled: target });
    setNoticeMessage(target ? 'Personal memory enabled.' : 'Personal memory paused.');
  }, [memoryEnabled]);

  const handleModeChange = useCallback(async (nextMode: VoiceMode) => {
    if (nextMode === 'mock') {
      setShowHub(false);
      setActiveOverlay('mock');
      return;
    }
    setVoiceMode(nextMode);
    setNoticeMessage(`Mode: ${nextMode.replace('_', ' ')}`);
    void memoryService.savePreferences({ voiceMode: nextMode });
    try {
      const res = await fetch('/api/jee/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferredMode: nextMode }),
      });
      if (res.ok) {
        const d = await res.json();
        if (d.profile) setJeeProfile(d.profile);
      }
    } catch {
      // ignore offline
    }
  }, []);

  const handleSaveProfile = useCallback(
    async (patch: Partial<JeeProfile>) => {
      const res = await fetch('/api/jee/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const d = await res.json();
        if (d.profile) {
          setJeeProfile(d.profile);
          if (d.profile.preferredMode && d.profile.preferredMode !== 'mock') {
            setVoiceMode(d.profile.preferredMode);
          }
        }
        await refreshJeeData();
      }
    },
    [refreshJeeData]
  );

  const handleUpdateRevisionStage = useCallback(
    async (topicKey: string, stage: RevisionStage) => {
      await fetch('/api/jee/revision', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topicKey, stage }),
      });
      await refreshJeeData();
    },
    [refreshJeeData]
  );

  const handleClearConversation = useCallback(() => {
    stopInteraction();
    conversationHistoryRef.current = [];
    setConversationTurns([]);
    activeTopicRef.current = '';
    whyDepthRef.current = 0;
    setLastUserPrompt('');
    setLastTranscriptCorrection(null);
    setLastAnswerCard(null);
    setLastReplySources([]);
    setLastRouting(null);
    setSuggestedFollowUps([]);
    setConversationSummary(null);
    setPendingConfirmation(null);
    setEmailPreview(null);
    setAttachedImages([]);
    lastVisualContextRef.current = [];
    setLastResearchReport(null);
    setLastVisionAnalysis(null);
    setLastDocumentAnalysis(null);
    setSuggestedWidgets([]);
    setAwaitingLocationConfirm(null);
    setLastAssistantReply('Session cleared. Ask anything whenever you are ready.');
    void memoryService.clearLocalConversation(sessionIdRef.current);
    fetch(`/api/history?sessionId=${encodeURIComponent(sessionIdRef.current)}`, { method: 'DELETE' }).catch(() => {});
  }, [stopInteraction]);

  const handleStartNewSession = useCallback(() => {
    stopInteraction();
    const newId = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    sessionIdRef.current = newId;
    try {
      localStorage.setItem('jarvis_session_id', newId);
    } catch {
      // ignore
    }
    conversationHistoryRef.current = [];
    setConversationTurns([]);
    activeTopicRef.current = '';
    whyDepthRef.current = 0;
    setLastUserPrompt('');
    setLastTranscriptCorrection(null);
    setLastAnswerCard(null);
    setLastReplySources([]);
    setLastRouting(null);
    setSuggestedFollowUps([]);
    setConversationSummary(null);
    setAttachedImages([]);
    lastVisualContextRef.current = [];
    setLastDocumentAnalysis(null);
    setSuggestedWidgets([]);
    setAwaitingLocationConfirm(null);
    setLastAssistantReply('');
    setNoticeMessage('Started a new conversation session.');
    setShowHistory(false);
  }, [stopInteraction]);

  const handleSwitchSession = useCallback(
    async (targetSessionId: string) => {
      stopInteraction();
      sessionIdRef.current = targetSessionId;
      try {
        localStorage.setItem('jarvis_session_id', targetSessionId);
      } catch {
        // ignore
      }
      activeTopicRef.current = '';
      whyDepthRef.current = 0;
      setLastTranscriptCorrection(null);
      setSuggestedFollowUps([]);
      setLastAnswerCard(null);
      try {
        const res = await fetch(`/api/history?sessionId=${encodeURIComponent(targetSessionId)}`);
        if (res.ok) {
          const data = await res.json();
          const mapped: ChatMessage[] = Array.isArray(data?.messages)
            ? data.messages.map((m: any) => ({
                role: m.role === 'user' ? 'user' : 'assistant',
                content: String(m.content || ''),
                language: m.language || 'en',
                timestamp: Date.parse(m.createdAt) || Date.now(),
                sources: Array.isArray(m.sources) ? m.sources : [],
              }))
            : [];
          conversationHistoryRef.current = mapped;
          setConversationTurns(mapped);
          setHasInteracted(mapped.length > 0);
          setConversationSummary(data?.summary || null);
          const lastUser = [...mapped].reverse().find((m) => m.role === 'user');
          const lastAsst = [...mapped].reverse().find((m) => m.role === 'assistant');
          setLastUserPrompt(lastUser?.content || '');
          setLastAssistantReply(lastAsst?.content || '');
          setLastReplySources(lastAsst?.sources || []);
        }
      } catch {
        setNoticeMessage('Unable to load selected session.');
      }
      setShowHistory(false);
    },
    [stopInteraction]
  );

  // Sync threads & history search when History overlay opens
  const refreshConversationThreads = useCallback(async (offset = 0, append = false) => {
    const paged = await memoryService.listConversationsPaged({ limit: 20, offset });
    setConversationThreads((prev) => (append ? [...prev, ...paged.conversations] : paged.conversations));
    setThreadsTotal(paged.total);
    setThreadsHasMore(paged.hasMore);
  }, []);

  useEffect(() => {
    if (!showHistory) return;
    let cancelled = false;
    memoryService
      .listConversationsPaged({ limit: 20, offset: 0 })
      .then((paged) => {
        if (!cancelled) {
          setConversationThreads(paged.conversations);
          setThreadsTotal(paged.total);
          setThreadsHasMore(paged.hasMore);
        }
      })
      .catch(() => {});

    const cleanQ = historySearchQuery.trim();
    if (!cleanQ) {
      setHistorySearchResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/history/search?q=${encodeURIComponent(cleanQ)}`, {
          credentials: 'include',
          headers: getScopedAuthHeaders(),
        });
        if (res.ok && !cancelled) {
          const data = await res.json();
          setHistorySearchResults(Array.isArray(data?.results) ? data.results : []);
        }
      } catch {
        // ignore
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showHistory, historySearchQuery]);

  const tryHandleCommand = useCallback(
    async (raw: string): Promise<boolean> => {
      const trimmed = raw.trim();
      const lower = trimmed.toLowerCase();

      if (/^(?:hey\s+jarvis,?\s+|jarvis,?\s+)?(?:emergency\s+stop|abort\s+(?:everything|all)|cancel\s+all\s+pending)$/i.test(lower)) {
        await handleEmergencyStop();
        return true;
      }

      if (lower === '/email' || lower === '/mail' || lower === 'open composer') {
        setEmailWorkspaceTab('compose');
        openWidget('email_workspace');
        setNoticeMessage('Email Workspace opened.');
        return true;
      }
      const emailWsCmd = parseEmailWorkspaceCommand(trimmed);
      if (emailWsCmd) {
        if (emailWsCmd.type === 'open' && emailWsCmd.tab) {
          setEmailWorkspaceTab(emailWsCmd.tab);
        }
        const statusMsg = applyWorkspaceCommand('email_workspace', emailWsCmd);
        setNoticeMessage(statusMsg);
        return true;
      }
      if (lower === '/dev' || lower === '/test' || lower === 'open developer mode' || lower === 'open dev options') {
        setShowHub(false);
        setShowDevDrawer(true);
        return true;
      }
      if (lower === '/voice' || lower === '/voices' || lower === '/menu' || /^(?:switch|change|open)\s+(?:ai\s+)?voice$/i.test(lower)) {
        setShowHub(true);
        return true;
      }
      if (lower === '/history' || /^(show|hide|toggle)\s+(?:conversation\s+)?history$/i.test(lower)) {
        setShowHistory((prev) => !prev);
        return true;
      }
      if (lower === '/clear' || /^(clear conversation|clear chat|reset conversation|start fresh)$/i.test(lower)) {
        handleClearConversation();
        return true;
      }
      if (lower === '/mute' || /^(mute voice|mute audio|be quiet)$/i.test(lower)) {
        setIsMuted(true);
        voiceEngine.setMuted(true);
        setNoticeMessage('Voice muted.');
        return true;
      }
      if (lower === '/unmute' || /^(unmute voice|unmute audio|turn on voice)$/i.test(lower)) {
        setIsMuted(false);
        voiceEngine.setMuted(false);
        setNoticeMessage('Voice active.');
        return true;
      }
      if (lower === '/repeat' || /^(repeat that|say that again|repeat answer)$/i.test(lower)) {
        if (lastAssistantReply) speakResponse(lastAssistantReply, lastReplyLang);
        return true;
      }
      if (lower === '/tamil' || /^switch to tamil$/i.test(lower)) {
        setLanguageMode('ta');
        void memoryService.savePreferences({ preferredLanguage: 'ta' });
        setLastAssistantReply('தமிழ் மொழிக்கு மாற்றப்பட்டது. கேள்விகளைக் கேளுங்கள்.');
        return true;
      }
      if (lower === '/english' || /^switch to english$/i.test(lower)) {
        setLanguageMode('en');
        void memoryService.savePreferences({ preferredLanguage: 'en' });
        setLastAssistantReply('Switched to English.');
        return true;
      }
      if (lower === '/tanglish' || /^switch to tanglish$/i.test(lower)) {
        setLanguageMode('tanglish');
        void memoryService.savePreferences({ preferredLanguage: 'tanglish' });
        setLastAssistantReply('Tanglish mode ready. Kelunga.');
        return true;
      }
      if (lower === '/auto' || /^switch to auto$/i.test(lower)) {
        setLanguageMode('auto');
        void memoryService.savePreferences({ preferredLanguage: 'auto' });
        setLastAssistantReply('Language detection set to automatic.');
        return true;
      }
      if (lower === '/indian' || /^(?:switch to )?indian english$/i.test(lower)) {
        setLanguageMode('en-IN');
        void memoryService.savePreferences({ preferredLanguage: 'en-IN' });
        setLastAssistantReply('Indian English (en-IN) voice and recognition active.');
        return true;
      }
      if (lower === '/fast' || /^(?:switch to |enable |enter )?fast\s*mode$/i.test(lower)) {
        setEducationalMode('fast');
        const msg = 'Fast Mode active — concise, high-speed answers with direct formulas.';
        setLastAssistantReply(msg);
        if (!isMuted) speakResponse(msg, 'en');
        return true;
      }
      if (lower === '/socratic' || /^(?:switch to |enable |enter )?socratic\s*mode$/i.test(lower)) {
        setEducationalMode('socratic');
        const msg = 'Socratic Mode active — I will guide your reasoning step-by-step with targeted questions.';
        setLastAssistantReply(msg);
        if (!isMuted) speakResponse(msg, 'en');
        return true;
      }
      if (lower === '/mcq' || /^(?:switch to |enable |enter )?mcq\s*mode$/i.test(lower)) {
        setEducationalMode('mcq');
        const msg = 'MCQ Mode active — ready with competitive multiple-choice questions and explanations.';
        setLastAssistantReply(msg);
        if (!isMuted) speakResponse(msg, 'en');
        return true;
      }
      if (lower === '/standard' || /^(?:switch to |enable |enter )?(?:standard|normal)\s*mode$/i.test(lower)) {
        setEducationalMode('standard');
        const msg = 'Standard Mode restored.';
        setLastAssistantReply(msg);
        if (!isMuted) speakResponse(msg, 'en');
        return true;
      }
      if (lower.startsWith('/speed ')) {
        const rate = parseFloat(lower.slice(7));
        if (!isNaN(rate) && rate >= 0.7 && rate <= 1.5) {
          setSpeechSpeed(rate);
          voiceEngine.setSpeechSpeed(rate);
          speechSynthesisService.setRate(rate);
          setNoticeMessage(`Speech speed: ${rate.toFixed(1)}x`);
        }
        return true;
      }
      if (lower === '/help') {
        setLastUserPrompt('/help');
        setLastReplySources([]);
        setLastAssistantReply(
          'Use Menu for Microphone Mode, Classroom Mode, Practice, PYQ, Mock, Revision, Formulas, Analytics, Focus Timer, and Voice Switcher—or ask naturally by voice.'
        );
        return true;
      }
      if (lower === '/memories') {
        const items = await memoryService.syncFromServer();
        setLastUserPrompt(trimmed);
        setLastReplySources([]);
        const summary =
          items.length > 0
            ? 'Saved notes: ' + items.map((m) => `${m.factKey.replace(/_/g, ' ')}=${m.factValue}`).join('; ')
            : 'No saved notes yet.';
        setLastAssistantReply(summary);
        if (!isMuted) speakResponse(summary, 'en');
        return true;
      }

      const rememberMatch = trimmed.match(/^\/remember\s+(.+)$/i);
      if (rememberMatch?.[1]) {
        const fact = rememberMatch[1].trim();
        await memoryService.approveAndSaveFact(fact);
        setLastUserPrompt(trimmed);
        setLastReplySources([]);
        const msg = `Saved: "${fact}".`;
        setLastAssistantReply(msg);
        if (!isMuted) speakResponse(msg, 'en');
        return true;
      }

      const forgetMatch = trimmed.match(/^\/forget\s+(.+)$/i);
      if (forgetMatch?.[1]) {
        const target = forgetMatch[1].trim();
        const removed = await memoryService.removeFact(target);
        setLastUserPrompt(trimmed);
        setLastReplySources([]);
        const msg = removed ? `Removed "${target}".` : `No note matched "${target}".`;
        setLastAssistantReply(msg);
        if (!isMuted) speakResponse(msg, 'en');
        return true;
      }

      if (lower === '/practice') {
        setPracticeConfig({});
        setActiveOverlay('practice');
        return true;
      }
      const jeeCmd = detectJeeCommand(trimmed);
      if (jeeCmd) {
        setLastUserPrompt(trimmed);
        setLastReplySources([]);

        switch (jeeCmd.type) {
          case 'switch_mode': {
            if (jeeCmd.voiceMode === 'mock') {
              setActiveOverlay('mock');
              return true;
            }
            if (jeeCmd.voiceMode) {
              await handleModeChange(jeeCmd.voiceMode);
              const msg = `${jeeCmd.voiceMode.replace('_', ' ')} mode active.`;
              setLastAssistantReply(msg);
              if (!isMuted) speakResponse(msg, 'en');
            }
            return true;
          }
          case 'open_mock': {
            setMockMinutes(jeeCmd.durationMinutes || 30);
            setActiveOverlay('mock');
            return true;
          }
          case 'open_focus': {
            setFocusMinutes(jeeCmd.durationMinutes || 25);
            setActiveOverlay('focus');
            return true;
          }
          case 'open_practice': {
            const nextDiff =
              jeeCmd.difficultyDelta && jeeProfile
                ? Math.min(5, Math.max(1, (jeeProfile.adaptiveDifficulty[jeeCmd.subject || 'Physics'] || 2) + jeeCmd.difficultyDelta))
                : undefined;
            setPracticeConfig({
              subject: jeeCmd.subject,
              chapter: jeeCmd.chapter,
              difficulty: nextDiff,
            });
            setActiveOverlay('practice');
            const label = [jeeCmd.subject, jeeCmd.chapter].filter(Boolean).join(' · ') || 'adaptive JEE';
            const msg = `Opening ${label} practice.`;
            setLastAssistantReply(msg);
            if (!isMuted) speakResponse(msg, 'en');
            return true;
          }
          case 'open_pyq':
            setActiveOverlay('pyq');
            return true;
          case 'open_revision':
            setActiveOverlay('revision');
            return true;
          case 'open_formulas':
            setActiveOverlay('formulas');
            return true;
          case 'open_analytics':
            setActiveOverlay('analytics');
            return true;
          case 'report_weak_chapters': {
            const ana = jeeAnalytics;
            let msg = 'No practice attempts recorded yet. Run a short Practice drill to measure your real weak chapters.';
            if (ana && ana.totalAttempted > 0) {
              const weakList = ana.chapterStats
                .filter((c) => c.accuracyPct < 75)
                .slice(0, 3)
                .map((c) => `${c.chapter} (${c.accuracyPct}%)`);
              msg =
                weakList.length > 0
                  ? `Focus on: ${weakList.join('; ')}.`
                  : `All attempted chapters are above 75% accuracy across ${ana.totalAttempted} logged questions.`;
            }
            setLastAssistantReply(msg);
            if (!isMuted) speakResponse(msg, 'en');
            return true;
          }
          case 'explain_last_mistake': {
            const lastErr = jeeAnalytics?.recentMistakes?.[0];
            const msg = lastErr
              ? `Last mistake: ${lastErr.mistakeType.replace(/_/g, ' ')} in ${lastErr.chapter}. ${lastErr.whyWrong} Tip: ${lastErr.howToAvoid}`
              : 'No mistakes logged yet.';
            setLastAssistantReply(msg);
            if (!isMuted) speakResponse(msg, 'en');
            return true;
          }
          case 'daily_mission': {
            const m = dailyMission;
            const msg = m && m.steps.length > 0 ? `${m.headline}. First: ${m.steps[0].label}.` : 'Opening daily mission.';
            setLastAssistantReply(msg);
            setActiveOverlay('analytics');
            if (!isMuted) speakResponse(msg, 'en');
            return true;
          }
        }
      }

      if (pendingClipboardSendRef.current) {
        const pendingClip = pendingClipboardSendRef.current;
        if (/^(?:cancel|no|reject|stop|never\s*mind)$/i.test(trimmed)) {
          pendingClipboardSendRef.current = null;
          const msg = 'Cancelled. Sensitive clipboard content was not transmitted to AI.';
          setLastAssistantReply(msg);
          if (!isMuted) speakResponse(msg, 'en');
          return true;
        }
        if (/^(?:confirm|yes|proceed|allow|send|go\s+ahead)$/i.test(trimmed)) {
          pendingClipboardSendRef.current = null;
          try {
            const res = await fetch('/api/clipboard/analyze', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: pendingClip.text,
                operation: pendingClip.operation,
                targetLanguage: pendingClip.targetLanguage || 'English',
                allowSensitiveConfirmed: true,
              }),
            });
            const data = await res.json().catch(() => ({}));
            const msg = String(data?.result || data?.message || data?.error || 'Processed clipboard content.');
            setLastAssistantReply(msg);
            if (!isMuted) speakResponse(msg, 'en');
          } catch {
            setLastAssistantReply('Unable to analyze clipboard right now.');
          }
          return true;
        }
      }

      if (/^(?:please\s+)?copy\s+(?:that|this|the\s+last\s+(?:answer|reply|response)|it)\s+to\s+(?:the\s+)?clipboard\b/i.test(lower)) {
        setLastUserPrompt(trimmed);
        setLastReplySources([]);
        if (!lastAssistantReply) {
          setLastAssistantReply('There is no recent assistant reply to copy.');
          return true;
        }
        const wr = await writeClipboardOnCommand(lastAssistantReply);
        const msg = wr.ok ? 'Copied the response to your clipboard.' : wr.error || 'Could not copy to clipboard.';
        setLastAssistantReply(msg);
        if (!isMuted) speakResponse(msg, 'en');
        return true;
      }

      if (/\bclipboard\b/i.test(lower)) {
        setLastUserPrompt(trimmed);
        setLastReplySources([]);
        const rd = await readClipboardOnCommand();
        if (!rd.ok || !rd.text) {
          const msg = rd.error || 'Unable to access clipboard.';
          setLastAssistantReply(msg);
          logClientIssue(`Clipboard read blocked: ${msg}`);
          if (!isMuted) speakResponse(msg, 'en');
          return true;
        }
        const op = /\bsummarize|summary\b/i.test(lower)
          ? 'summarize'
          : /\btranslate\b/i.test(lower)
          ? 'translate'
          : /\bfix\s+(?:the\s+)?grammar|grammar\s+check\b/i.test(lower)
          ? 'fix_grammar'
          : /\brewrite|polish|rephrase\b/i.test(lower)
          ? 'rewrite'
          : /\bexplain|what\s+does\b/i.test(lower)
          ? 'explain'
          : /\bread|show|check|what(?:'s|\s+is)\s+in\b/i.test(lower)
          ? 'read'
          : 'summarize';
        const langM = trimmed.match(/\b(?:to|into)\s+([A-Za-z]+)\b/i);
        const targetLanguage = langM?.[1]?.trim() || 'English';

        const scan = scanSensitiveClipboardContent(rd.text);
        if (scan.isSensitive && op !== 'read') {
          pendingClipboardSendRef.current = {
            text: rd.text,
            operation: op,
            targetLanguage,
            reasons: scan.reasons,
          };
          const warnMsg = `Warning: Sensitive content detected in your clipboard (${scan.reasons.join(', ')}). To protect your privacy, I have NOT sent it to AI. Reply "confirm" to send it anyway, or "cancel" to abort.`;
          setLastAssistantReply(warnMsg);
          if (!isMuted) speakResponse('Sensitive clipboard content detected. Confirm before sending to AI, or cancel.', 'en');
          return true;
        }

        try {
          const res = await fetch('/api/clipboard/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: rd.text,
              operation: op,
              targetLanguage,
              allowSensitiveConfirmed: false,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (data?.requiresSensitiveConfirmation) {
            pendingClipboardSendRef.current = {
              text: rd.text,
              operation: op,
              targetLanguage,
              reasons: Array.isArray(data.reasons) ? data.reasons : ['sensitive data'],
            };
          }
          const msg = String(data?.result || data?.message || data?.error || 'Processed clipboard.');
          setLastAssistantReply(msg);
          if (!isMuted) speakResponse(msg, 'en');
        } catch {
          setLastAssistantReply('Unable to process clipboard right now.');
        }
        return true;
      }

      return false;
    },
    [
      applyWorkspaceCommand,
      dailyMission,
      handleClearConversation,
      handleEmergencyStop,
      handleModeChange,
      isMuted,
      jeeAnalytics,
      jeeProfile,
      lastAssistantReply,
      lastReplyLang,
      openWidget,
      speakResponse,
    ]
  );

  const processQuery = useCallback(
    async (
      query: string,
      opts?: {
        isVoiceQuery?: boolean;
        transcriptMeta?: TranscriptMetadata;
        overrideImage?: ImageAttachmentInput | null;
        overrideImages?: ImageAttachmentInput[] | null;
        overrideDocument?: DocumentAttachment | null;
        overrideLocation?: { lat?: number; lon?: number; city?: string } | null;
      }
    ) => {
      const cleanQuery = query.trim();
      let imagesToProcess: ImageAttachmentInput[] =
        opts?.overrideImages !== undefined
          ? opts.overrideImages || []
          : opts?.overrideImage !== undefined
          ? opts.overrideImage
            ? [opts.overrideImage]
            : []
          : attachedImages;
      const docToProcess = opts?.overrideDocument !== undefined ? opts.overrideDocument : attachedDocument;
      let activeLoc = opts?.overrideLocation !== undefined ? opts.overrideLocation : locationContext;
      const isVoiceQuery = opts?.isVoiceQuery ?? true;

      if (
        imagesToProcess.length === 0 &&
        !docToProcess &&
        cleanQuery &&
        lastVisualContextRef.current.length > 0 &&
        /\b(zoom|read|text|error|diagram|image|screenshot|picture|photo|it|this|that|above|inspect|what\s+does|solve\s+this|solve\s+it|crop|label|caption|describe\s+again)\b/i.test(cleanQuery)
      ) {
        imagesToProcess = lastVisualContextRef.current.slice(0, 2);
      }

      const primaryImage = imagesToProcess[0] || null;
      if (!cleanQuery && imagesToProcess.length === 0 && !docToProcess) return;

      if (imagesToProcess.length === 0 && !docToProcess && cleanQuery) {
        const handled = await tryHandleCommand(cleanQuery);
        if (handled) {
          setLiveInterimSpeech('');
          return;
        }
      }

      const tamilCorrection = cleanQuery ? correctTamilTranscript(cleanQuery) : null;
      const correctionMeta: TranscriptCorrectionMeta | null =
        opts?.transcriptMeta?.correctionApplied
          ? {
              originalText: opts.transcriptMeta.originalTranscript,
              correctedText: opts.transcriptMeta.correctedTranscript,
              correctionApplied: true,
              reason: opts.transcriptMeta.correctionReason,
            }
          : tamilCorrection?.correctionApplied
          ? {
              originalText: tamilCorrection.originalText,
              correctedText: tamilCorrection.correctedText,
              correctionApplied: true,
              reason: tamilCorrection.corrections.map((c) => c.reason).join('; '),
            }
          : null;

      let queryToSend = correctionMeta ? correctionMeta.correctedText : cleanQuery;
      if (awaitingLocationConfirm && !opts?.overrideLocation) {
        if (/^(yes|allow|use my location|use location)$/i.test(cleanQuery) && navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const loc = { lat: pos.coords.latitude, lon: pos.coords.longitude };
              setLocationContext(loc);
              const q = awaitingLocationConfirm;
              setAwaitingLocationConfirm(null);
              void processQuery(q, { overrideImage: null, overrideLocation: loc, isVoiceQuery });
            },
            () => {
              setAwaitingLocationConfirm(null);
              setLastAssistantReply('Location denied. Try asking with a city name, such as weather in Chennai.');
            },
            { timeout: 6000 }
          );
          return;
        } else if (cleanQuery.split(/\s+/).length <= 3 && !/\b(weather|who|what|why|when|where|how)\b/i.test(cleanQuery)) {
          const loc = { city: cleanQuery };
          setLocationContext(loc);
          activeLoc = loc;
          queryToSend = `${awaitingLocationConfirm} in ${cleanQuery}`;
          setAwaitingLocationConfirm(null);
        } else {
          setAwaitingLocationConfirm(null);
        }
      }

      const dedupeKey = `${queryToSend.toLowerCase()}|${imagesToProcess.map((i) => i.name).join(',')}|${docToProcess?.name || ''}`;
      if (!opts?.overrideLocation) {
        if (inFlightQueryKeyRef.current === dedupeKey) return;
        if (
          lastSubmittedQueryRef.current &&
          lastSubmittedQueryRef.current.key === dedupeKey &&
          Date.now() - lastSubmittedQueryRef.current.timestamp < 1300
        ) {
          return;
        }
      }
      lastSubmittedQueryRef.current = { key: dedupeKey, timestamp: Date.now() };
      inFlightQueryKeyRef.current = dedupeKey;
      lastQueryForRetryRef.current = queryToSend;

      let nextTopic = activeTopicRef.current;
      let nextWhyDepth = whyDepthRef.current;
      if (queryToSend) {
        if (isWhyFollowUp(queryToSend) && nextTopic) {
          nextWhyDepth = Math.min(5, nextWhyDepth + 1);
        } else if (isTopicContinuation(queryToSend) && nextTopic) {
          // maintain topic continuity
        } else if (
          /\b(kiss|girl|boy|joke|funny|capital of|weather|time|date|python|javascript|hello|hi|hey)\b/i.test(queryToSend) &&
          !/\b(jee|iit|nit|tnea|physics|chemistry|calculus)\b/i.test(queryToSend)
        ) {
          nextTopic = '';
          nextWhyDepth = 0;
        } else {
          nextTopic = extractTopicLabel(queryToSend);
          nextWhyDepth = 0;
        }
        activeTopicRef.current = nextTopic;
        whyDepthRef.current = nextWhyDepth;
      }

      if (imagesToProcess.length > 0) {
        lastVisualContextRef.current = imagesToProcess.slice(0, 2);
      }

      setNoticeMessage(null);
      setRequestError(null);
      setConnectionProblem(false);
      setHasInteracted(true);
      setIsResponseCollapsed(false);
      setLastTranscriptCorrection(correctionMeta);
      setLastUserPrompt(
        queryToSend ||
          (docToProcess
            ? `Document: ${docToProcess.name}`
            : primaryImage
            ? imagesToProcess.length > 1
              ? `${imagesToProcess.length} Images: ${imagesToProcess.map((i) => i.name).join(', ')}`
              : `Image: ${primaryImage.name}`
            : '')
      );
      setLiveInterimSpeech('');
      setLastReplySources([]);
      setLastAnswerCard(null);
      setSuggestedFollowUps([]);
      setPendingConfirmation(null);
      setEmailPreview(null);
      setNeedsGmailAuth(false);
      setLastResearchReport(null);
      setLastVisionAnalysis(null);
      setLastDocumentAnalysis(null);
      setSuggestedWidgets([]);
      setActiveCapability(null);
      setLastTtftMs(null);
      setIsResponseIncomplete(false);
      setIncompleteReason(null);
      setLastAssistantReply('');
      if (attachedImages.length > 0) setAttachedImages([]);
      if (attachedDocument) setAttachedDocument(null);

      if (activeChatAbortRef.current) {
        try {
          activeChatAbortRef.current.abort();
        } catch {
          // ignore
        }
      }
      const abortController = new AbortController();
      activeChatAbortRef.current = abortController;

      voiceEngine.setState('thinking');
      setIsProcessing(true);

      const userTurn: ChatMessage = {
        role: 'user',
        content:
          queryToSend ||
          (docToProcess
            ? `Document: ${docToProcess.name}`
            : primaryImage
            ? `Image: ${primaryImage.name}`
            : ''),
        timestamp: Date.now(),
      };
      const priorHistory = [...conversationHistoryRef.current];
      conversationHistoryRef.current = [...priorHistory, userTurn];
      setConversationTurns([...conversationHistoryRef.current]);
      void memoryService.saveConversationTurnLocally(sessionIdRef.current, userTurn);

      const userMemoryContext = memoryService.getRelevantContextForQuery(queryToSend, nextTopic);
      let streamUtteranceId: number | null = null;
      let streamedAnyChunk = false;
      let chunkFlushRafId: number | null = null;

      const ensureStreamingVoiceStarted = () => {
        if (!isMuted && activeOverlay !== 'mock' && streamUtteranceId === null) {
          const inferredLang = languageMode !== 'auto' ? languageMode : detectQueryLanguage(queryToSend);
          streamUtteranceId = voiceEngine.startStreamingSession(inferredLang);
        }
      };

      setLastRequestSummary(`${voiceMode.toUpperCase()} · ${queryToSend.slice(0, 48)}`);
      const reqStartMs = performance.now();

      let clientTz = 'UTC';
      try {
        clientTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      } catch {
        clientTz = 'UTC';
      }

      try {
        const useDirectOllama =
          (offlineOllamaEnabled || (apiRoutingMode === 'manual' && selectedApiProvider === 'ollama')) &&
          imagesToProcess.length === 0 &&
          !docToProcess;

        if (useDirectOllama) {
          const ollamaMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
            {
              role: 'system',
              content: `You are JEE JARVIS running offline via local Ollama (${ollamaModel}). Creator: SHARAN V | 11-A1. Education Board: ${educationBoard}. Be accurate, concise, and never invent citations or live web facts when offline.`,
            },
            ...priorHistory.slice(-6).map((m) => ({
              role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
              content: m.content,
            })),
            { role: 'user', content: queryToSend },
          ];
          const ollamaRes = await companionClientService.chatWithOllama({
            model: ollamaModel,
            messages: ollamaMessages,
          });
          const measuredLatency = Math.round(performance.now() - reqStartMs);
          setLastLatencyMs(measuredLatency);
          setIsProcessing(false);
          inFlightQueryKeyRef.current = null;
          if (activeChatAbortRef.current === abortController) activeChatAbortRef.current = null;

          if (!ollamaRes.ok || !ollamaRes.reply) {
            const errText = ollamaRes.error || 'Local Ollama is not reachable on 127.0.0.1:11434.';
            setRequestError(errText);
            setLastAssistantReply(errText);
            setLastResponseStatus(`Error · Ollama`);
            voiceEngine.setState('error');
            return;
          }

          const finalReply = ollamaRes.reply;
          const ollamaRouting: ApiRoutingMetadata = {
            routingMode: 'manual',
            activeProvider: 'ollama',
            activeProviderName: `Local Ollama (${ollamaRes.model || ollamaModel})`,
            answerDepth: 'basic',
            fallbackUsed: false,
            intent: 'offline_ollama',
          };
          setLastAssistantReply(finalReply);
          setLastRouting(ollamaRouting);
          setLastReplySources([]);
          setLastReplyLang(languageMode !== 'auto' ? languageMode : detectQueryLanguage(finalReply));
          setLastResponseStatus(`OK · Ollama (${ollamaModel})`);

          const assistantTurn: ChatMessage = {
            role: 'assistant',
            content: finalReply,
            timestamp: Date.now(),
            language: languageMode !== 'auto' ? languageMode : 'en',
            routing: ollamaRouting,
          };
          conversationHistoryRef.current = [...conversationHistoryRef.current, assistantTurn];
          setConversationTurns([...conversationHistoryRef.current]);
          void memoryService.saveConversationTurnLocally(sessionIdRef.current, assistantTurn);
          if (!isMuted && activeOverlay !== 'mock') {
            speakResponse(finalReply, assistantTurn.language || 'en');
          } else {
            voiceEngine.setState('idle');
          }
          return;
        }

        const response = await fetch('/api/chat/stream', {
          method: 'POST',
          credentials: 'include',
          headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
          signal: abortController.signal,
          body: JSON.stringify({
            message: queryToSend,
            sessionId: sessionIdRef.current,
            languageMode,
            educationBoard,
            apiMode: apiRoutingMode,
            selectedApiProvider,
            educationalMode,
            voiceMode,
            intelligenceMode,
            personalityStyle,
            openWidgets: Object.entries(widgets)
              .filter(([, w]) => w.open && !w.minimized)
              .map(([id]) => id),
            responseLength,
            isVoiceQuery,
            timezone: clientTz,
            activeTopic: nextTopic || undefined,
            whyDepth: nextWhyDepth,
            conversationHistory: priorHistory.slice(-6),
            userMemoryContext,
            imageAttachment: primaryImage,
            images: imagesToProcess,
            documentAttachment: docToProcess,
            locationContext: activeLoc,
          }),
        });

        setLastResponseStatus(`HTTP ${response.status}`);
        if (!response.ok || !response.body) {
          throw new Error('Assistant service unreachable');
        }

        setBackendState('online');

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let accumulatedReply = '';
        let detectedLang = languageMode !== 'auto' ? languageMode : 'en';
        let sources: VerifiedSourceRef[] = [];
        let answerCard: AnswerCardData | null = null;
        let routingInfo: ApiRoutingMetadata | null = null;
        let serverLatencyMs: number | null = null;
        let needsLoc = false;
        let followUps: string[] = [];
        let nextSummary: ConversationSummaryRecord | null = null;
        let nextPendingConf: PendingConfirmationRecord | null = null;
        let nextEmailPreview: EmailComposePreview | null = null;
        let nextResearchRep: ResearchReport | null = null;
        let nextVisionRes: VisionAnalysisResult | null = null;
        let nextDocAnalysis: DocumentAnalysisResult | null = null;
        let nextCodeArtifacts: CodeArtifactPayload[] = [];
        let nextSuggestedWidgets: WidgetId[] = [];
        let nextToolTraces: any[] = [];
        let needsScreenAuth = false;
        let receivedDoneEvent = false;
        let serverIncomplete = false;
        let serverIncompleteReason: string | null = null;
        let buffer = '';

        const scheduleChunkRender = (isFirstChunk: boolean) => {
          if (isFirstChunk) {
            setLastAssistantReply(accumulatedReply);
            return;
          }
          if (chunkFlushRafId === null) {
            chunkFlushRafId = requestAnimationFrame(() => {
              chunkFlushRafId = null;
              setLastAssistantReply(accumulatedReply);
            });
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            try {
              const data = JSON.parse(line.slice(6));
              if (data.meta?.activeCapability) {
                setActiveCapability(data.meta.activeCapability);
              }
              if (data.chunk) {
                const isFirst = !streamedAnyChunk;
                accumulatedReply += data.chunk;
                streamedAnyChunk = true;
                scheduleChunkRender(isFirst);
                if (!isMuted && activeOverlay !== 'mock') {
                  ensureStreamingVoiceStarted();
                  if (streamUtteranceId !== null) {
                    voiceEngine.pushStreamingText(data.chunk, streamUtteranceId);
                  }
                }
              }
              if (data.done) {
                receivedDoneEvent = true;
                if (data.incomplete) serverIncomplete = true;
                if (typeof data.incompleteReason === 'string' && data.incompleteReason) {
                  serverIncompleteReason = data.incompleteReason;
                }
                if (Array.isArray(data.sources)) sources = data.sources;
                if (data.answerCard) answerCard = data.answerCard;
                if (data.fullText) accumulatedReply = data.fullText;
                if (data.detectedLanguage) {
                  detectedLang = data.detectedLanguage;
                  if (streamUtteranceId !== null) {
                    voiceEngine.updateStreamingLanguage(streamUtteranceId, data.detectedLanguage);
                  }
                }
                if (data.routing) {
                  routingInfo = data.routing;
                  if (data.routing.capabilityId && data.routing.capabilityName) {
                    setActiveCapability({
                      id: data.routing.capabilityId,
                      name: data.routing.capabilityName,
                      group: data.routing.capabilityGroup || '',
                    });
                  }
                }
                const ttftCandidate = data.telemetry?.ttftMs ?? data.routing?.ttftMs;
                if (typeof ttftCandidate === 'number') {
                  setLastTtftMs(Math.round(ttftCandidate));
                }
                if (typeof data.latencyMs === 'number') serverLatencyMs = Math.round(data.latencyMs);
                if (data.needsLocationPermission) needsLoc = true;
                if (data.needsScreenCaptureAuthorization) needsScreenAuth = true;
                if (Array.isArray(data.suggestedFollowUps)) followUps = data.suggestedFollowUps;
                if (data.summary) nextSummary = data.summary;
                if (data.pendingConfirmation) nextPendingConf = data.pendingConfirmation;
                if (data.emailPreview) nextEmailPreview = data.emailPreview;
                if (data.researchReport) nextResearchRep = data.researchReport;
                if (data.visionAnalysis) nextVisionRes = data.visionAnalysis;
                if (data.documentAnalysis) nextDocAnalysis = data.documentAnalysis;
                if (Array.isArray(data.codeArtifacts)) nextCodeArtifacts = data.codeArtifacts;
                if (Array.isArray(data.suggestedWidgets)) nextSuggestedWidgets = data.suggestedWidgets;
                if (Array.isArray(data.toolTraces)) nextToolTraces = data.toolTraces;
              }
            } catch {
              // ignore malformed chunk
            }
          }
        }

        if (chunkFlushRafId !== null) {
          cancelAnimationFrame(chunkFlushRafId);
          chunkFlushRafId = null;
        }

        const measuredLatency = serverLatencyMs ?? Math.round(performance.now() - reqStartMs);
        setLastLatencyMs(measuredLatency);
        setIsProcessing(false);
        inFlightQueryKeyRef.current = null;
        if (activeChatAbortRef.current === abortController) activeChatAbortRef.current = null;

        const trimmedReply = accumulatedReply.trim();
        const clientCompleteness = trimmedReply ? inspectResponseCompleteness(trimmedReply) : { isComplete: false, reasons: ['No response received.'] };
        const finalIncomplete = !receivedDoneEvent || serverIncomplete || !clientCompleteness.isComplete;
        const resolvedIncompleteReason =
          serverIncompleteReason ||
          (!receivedDoneEvent ? 'Response stream ended unexpectedly before completion.' : clientCompleteness.reasons[0] || null);
        setIsResponseIncomplete(finalIncomplete);
        setIncompleteReason(finalIncomplete ? resolvedIncompleteReason : null);

        const finalReply = trimmedReply || 'Ready.';
        setLastAssistantReply(finalReply);
        setLastAnswerCard(answerCard);
        setLastReplySources(sources);
        setLastReplyLang(detectedLang);
        setLastRouting(routingInfo);
        setSuggestedFollowUps(followUps);
        setPendingConfirmation(nextPendingConf);
        setEmailPreview(nextEmailPreview);
        setLastResearchReport(nextResearchRep);
        setLastVisionAnalysis(nextVisionRes);
        setLastDocumentAnalysis(nextDocAnalysis);
        setSuggestedWidgets(nextSuggestedWidgets);
        nextSuggestedWidgets.forEach((wid) => {
          if (wid === 'image_studio' || wid === 'calendar' || wid === 'hand_control') {
            openWidget(wid);
          }
        });
        if (nextCodeArtifacts.length > 0) {
          setCodeArtifacts((prev) => [
            ...nextCodeArtifacts,
            ...prev.filter((p) => !nextCodeArtifacts.some((n) => n.id === p.id)),
          ].slice(0, 12));
          setActiveCodeArtifact(nextCodeArtifacts[0]);
        }

        const requiresGmailSignIn =
          routingInfo?.intent === 'email_auth_required' ||
          nextToolTraces.some(
            (t) => t?.module === 'email' && t?.status === 'failed' && /authentication required/i.test(String(t?.summary || ''))
          );
        if (requiresGmailSignIn && gmailState.connected) {
          markGmailTokenExpired('Your Gmail session expired. Please click Connect Gmail to reconnect.');
        }
        setNeedsGmailAuth(requiresGmailSignIn);
        if (requiresGmailSignIn && queryToSend && !/\b(connect|sign\s*in|login|link)\b.*\b(gmail|e-?mail)\b/i.test(queryToSend)) {
          pendingGmailRetryPromptRef.current = queryToSend;
        } else if (!requiresGmailSignIn) {
          pendingGmailRetryPromptRef.current = null;
        }

        if (
          companionClientService.getState().online &&
          routingInfo?.activeProviderName !== 'PC Control (Local Companion)'
        ) {
          const executedPcTrace = nextToolTraces.find(
            (t) => t?.module === 'pc_control' && t?.status === 'executed' && t?.action
          );
          if (executedPcTrace && /^(open_app|close_app|switch_app|minimize_app|maximize_app|open_website|open_file|open_folder|create_folder|create_file|rename_file|copy_file|move_file|open_project|run_project|volume_set|volume_mute|volume_unmute|brightness_set|keyboard_type|keyboard_shortcut|mouse_move|mouse_scroll|mouse_click|mouse_double_click|mouse_right_click)$/.test(executedPcTrace.action)) {
            const bridgeExec = await companionClientService.executeApprovedAction(
              executedPcTrace.action as PcControlActionType,
              executedPcTrace.data || {}
            );
            if (bridgeExec.ok && bridgeExec.message) {
              setLastAssistantReply(bridgeExec.message);
            }
          }
        }

        if (nextToolTraces.some((t) => t?.module === 'memory')) {
          void memoryService.syncFromServer();
          void memoryService.loadPreferences().then((prefs) => {
            if (prefs.preferredLanguage) setLanguageMode(prefs.preferredLanguage);
          });
        }
        if (needsScreenAuth) {
          setNoticeMessage('Screen capture requires your explicit authorization via the Monitor button.');
        }
        if (nextSummary) setConversationSummary(nextSummary);
        setLastResponseStatus(`OK · ${routingInfo?.activeProviderName || routingInfo?.activeProvider || 'router'}`);
        if (needsLoc) setAwaitingLocationConfirm(queryToSend);
        hasIdlePromptedRef.current = false;
        fetch(
          `/api/jace/suggestions?sessionId=${encodeURIComponent(sessionIdRef.current)}`,
          { credentials: 'include', headers: getScopedAuthHeaders() }
        )
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (Array.isArray(d?.suggestions)) {
              setJaceSuggestions(d.suggestions);
            }
          })
          .catch(() => {});

        const assistantTurn: ChatMessage = {
          role: 'assistant',
          content: finalReply,
          timestamp: Date.now(),
          language: detectedLang,
          sources,
          routing: routingInfo || undefined,
        };
        conversationHistoryRef.current = [...conversationHistoryRef.current, assistantTurn];
        setConversationTurns([...conversationHistoryRef.current]);
        void memoryService.saveConversationTurnLocally(
          sessionIdRef.current,
          assistantTurn,
          undefined,
          nextSummary?.summary
        );

        if (!isMuted && activeOverlay !== 'mock') {
          if (streamedAnyChunk && streamUtteranceId !== null) {
            void voiceEngine.endStreamingSession(detectedLang, streamUtteranceId);
          } else {
            speakResponse(finalReply, detectedLang);
          }
        } else {
          voiceEngine.setState('idle');
        }
      } catch (err: any) {
        if (chunkFlushRafId !== null) {
          cancelAnimationFrame(chunkFlushRafId);
          chunkFlushRafId = null;
        }
        if (activeChatAbortRef.current === abortController) activeChatAbortRef.current = null;
        setIsProcessing(false);
        inFlightQueryKeyRef.current = null;

        if (err?.name === 'AbortError') {
          voiceEngine.stopSpeaking();
          voiceEngine.setState('idle');
          setIsResponseIncomplete(true);
          setIncompleteReason('Response generation was stopped before completion.');
          setNoticeMessage('Request cancelled.');
          return;
        }

        voiceEngine.stopSpeaking();
        setConnectionProblem(true);
        setDismissedOfflineBanner(false);
        const errMsg = err?.message || 'Network failure';
        setLastResponseStatus(`Error: ${errMsg}`);
        logClientIssue(`Chat error: ${errMsg}`);

        const friendlyError = isOnline
          ? 'Unable to reach JEE JARVIS right now. Please retry or open Learning Tools.'
          : 'Currently offline. Open Menu to use Practice, PYQs, Formulas, and Focus Timer locally.';
        setRequestError(friendlyError);
        setLastAssistantReply(friendlyError);
        setLastReplySources([]);
        voiceEngine.setState('error');
        if (!isMuted && activeOverlay !== 'mock') speakResponse(friendlyError, 'en');
      }
    },
    [
      activeOverlay,
      apiRoutingMode,
      attachedDocument,
      attachedImages,
      awaitingLocationConfirm,
      educationBoard,
      educationalMode,
      intelligenceMode,
      isMuted,
      isOnline,
      languageMode,
      locationContext,
      logClientIssue,
      offlineOllamaEnabled,
      ollamaModel,
      openWidget,
      responseLength,
      selectedApiProvider,
      speakResponse,
      tryHandleCommand,
      voiceMode,
    ]
  );

  // Register unified callbacks with central VoiceController
  useEffect(() => {
    voiceController.registerCallbacks({
      onInterimTranscript: (transcript, meta) => {
        setLiveInterimSpeech(transcript);
        if (meta) setSpeakerLockStatus(meta);
      },
      onFinalTranscript: async (transcript, meta) => {
        setSpeakerLockStatus(null);
        setLiveInterimSpeech(meta?.correctedTranscript || transcript);
        await processQuery(transcript, { isVoiceQuery: true, transcriptMeta: meta });
      },
      onNotice: (msg) => {
        setNoticeMessage(msg);
      },
      onStateChange: (next) => {
        if (next === 'idle' || next === 'error') {
          setSpeakerLockStatus(null);
          setLiveInterimSpeech('');
        }
      },
    });
  }, [processQuery]);

  // Global keyboard shortcuts (never hijack text input fields)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setShowDevDrawer((prev) => !prev);
        return;
      }
      if (e.code === 'Escape') {
        if (handTrackingService.getState().active) {
          handTrackingService.stop('Hand control stopped via Escape key.');
          setNoticeMessage('Hand tracking camera turned off.');
          return;
        }
        if (showHub) {
          setShowHub(false);
          return;
        }
        if (showDevDrawer) {
          setShowDevDrawer(false);
          return;
        }
        if (showHistory) {
          setShowHistory(false);
          return;
        }
        if (activeOverlay !== 'none' && activeOverlay !== 'mock') {
          setActiveOverlay('none');
          return;
        }
        stopInteraction();
        return;
      }
      if (activeOverlay !== 'none' || showHub) return;
      if (
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA' ||
        document.activeElement?.tagName === 'SELECT'
      ) {
        return;
      }
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        voiceController.handleOrbOrTapMic();
      } else if ((e.key === 'm' || e.key === 'M') && !e.repeat) {
        e.preventDefault();
        const next = !isMuted;
        setIsMuted(next);
        voiceEngine.setMuted(next);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeOverlay, isMuted, showDevDrawer, showHistory, showHub, stopInteraction]);

  const handleSelectVoice = (voiceId: string, voiceName?: string) => {
    voiceEngine.stopSpeaking();
    voiceEngine.unlockAudio();
    const applied = voiceEngine.setSelectedVoiceId(voiceId);
    setSelectedVoiceId(applied);
    void memoryService.savePreferences({ selectedVoiceId: applied });
    const label = voiceName || availableVoices.find((v) => v.id === applied)?.name || `${applied.slice(0, 8)}...`;
    setNoticeMessage(`Voice selected: ${label}`);
    if (!isMuted && activeOverlay !== 'mock') {
      void voiceEngine.speakAIResponse(`Voice switched to ${label}.`, 'en');
    }
  };

  const handleTestVoice = async (voiceId: string, voiceName?: string, sampleText?: string) => {
    const label = voiceName || availableVoices.find((v) => v.id === voiceId)?.name || `${voiceId.slice(0, 8)}...`;
    const result = await voiceEngine.testVoiceSample(voiceId, label, sampleText);
    if (!result.ok) {
      setNoticeMessage(result.error || `Could not play Fish Audio sample for ${label}.`);
    } else {
      setNoticeMessage(`Tested Fish Audio voice: ${label} (${voiceId.slice(0, 8)}...)`);
    }
  };

  const handleAddCustomVoice = async (raw: string) => {
    const added = voiceEngine.addCustomVoice(raw);
    if (!added) {
      setNoticeMessage('Enter a valid Fish Audio voice ID or fish.audio link.');
      return;
    }
    const refreshed = await voiceEngine.getAvailableVoices();
    setAvailableVoices(refreshed);
    handleSelectVoice(added.id, added.name);
  };

  const handleRetryConnection = () => {
    setConnectionProblem(false);
    setRequestError(null);
    void checkBackendHealth(0);
    if (lastQueryForRetryRef.current) {
      void processQuery(lastQueryForRetryRef.current, { isVoiceQuery: false });
    }
  };

  const handleSelectedFile = (file: File, source: 'upload' | 'paste' = 'upload') => {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const isDocExt = [
      'pdf', 'docx', 'xlsx', 'txt', 'md', 'markdown', 'csv', 'json',
      'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'java', 'cpp', 'c', 'h', 'hpp',
      'cs', 'go', 'rs', 'rb', 'php', 'html', 'htm', 'css', 'scss', 'sql', 'yaml', 'yml', 'xml', 'sh', 'bash',
    ].includes(ext);

    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const base64 = dataUrl.split(',')[1] || '';
        const check = VisionManager.validateAndPrepareAttachment({
          data: base64,
          mimeType: file.type,
          name: file.name,
          captureSource: source,
        });
        if (check.ok === false) {
          setNoticeMessage(check.error || 'Unsupported or oversized image attachment.');
          return;
        }
        setAttachedDocument(null);
        const preparedItem: ImageAttachmentInput = {
          data: check.prepared.data,
          mimeType: check.prepared.mimeType,
          name: check.prepared.name || file.name,
          captureSource: source,
        };
        setAttachedImages((prev) => [...prev, preparedItem].slice(0, 4));
        setNoticeMessage(`Image attached: ${file.name}`);
      };
      reader.readAsDataURL(file);
      return;
    }

    if (
      isDocExt ||
      file.type === 'application/pdf' ||
      file.type.includes('wordprocessingml') ||
      file.type.includes('spreadsheetml') ||
      file.type.startsWith('text/')
    ) {
      if (file.size === 0) {
        setNoticeMessage(`Document "${file.name}" is empty.`);
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        setNoticeMessage(`Document "${file.name}" exceeds the 8 MB limit.`);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const base64 = dataUrl.split(',')[1] || '';
        setAttachedImages([]);
        setAttachedDocument({
          name: file.name,
          mimeType:
            file.type ||
            (ext === 'pdf'
              ? 'application/pdf'
              : ext === 'xlsx'
              ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
              : 'text/plain'),
          data: base64,
          sizeBytes: file.size,
        });
        setNoticeMessage(`File attached: ${file.name}`);
      };
      reader.readAsDataURL(file);
      return;
    }

    setNoticeMessage('Please select a supported image (PNG/JPEG/WEBP/GIF), document (PDF/DOCX/XLSX/TXT/MD/CSV/JSON), or code file.');
  };

  const handleAuthorizedScreenCapture = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setNoticeMessage('Screen capture is not supported in this browser; please upload a screenshot instead.');
      return;
    }
    setIsCapturingScreen(true);
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((resolve) => setTimeout(resolve, 180));

      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to capture screen frame canvas.');
      ctx.drawImage(video, 0, 0, width, height);

      const dataUrl = canvas.toDataURL('image/png');
      const base64 = dataUrl.split(',')[1] || '';
      const check = VisionManager.validateAndPrepareAttachment({
        data: base64,
        mimeType: 'image/png',
        name: `screen-capture-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.png`,
        captureSource: 'screen_capture',
      });
      if (!check.ok) {
        setNoticeMessage(check.error);
        return;
      }
      const captured: ImageAttachmentInput = {
        data: check.prepared.data,
        mimeType: check.prepared.mimeType,
        name: check.prepared.name || 'screen-capture.png',
        captureSource: 'screen_capture',
      };
      setAttachedImages((prev) => [...prev, captured].slice(0, 4));
      setNoticeMessage('Authorized screen frame attached. Ask your question or click Send.');
    } catch (err: any) {
      const cancelled = err?.name === 'NotAllowedError' || err?.name === 'AbortError';
      setNoticeMessage(cancelled ? 'Screen capture authorization was cancelled.' : 'Unable to capture screen frame in this environment.');
    } finally {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      setIsCapturingScreen(false);
    }
  }, []);

  const handleResolveConfirmation = useCallback(
    async (token: string, decision: 'approve' | 'reject') => {
      const currentConf = pendingConfirmation;
      try {
        const res = await fetch(`/api/confirmations/${encodeURIComponent(token)}/resolve`, {
          method: 'POST',
          credentials: 'include',
          headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ decision, sessionId: sessionIdRef.current }),
        });
        const data = await res.json().catch(() => ({}));
        setPendingConfirmation(data?.pendingConfirmation || null);
        setEmailPreview(data?.emailPreview || null);
        if (data?.routing?.intent === 'email_auth_required') {
          if (gmailState.connected) {
            markGmailTokenExpired('Your Gmail session expired. Please click Connect Gmail to reconnect.');
          }
          setNeedsGmailAuth(true);
        }

        let replyText = String(data?.reply || (decision === 'approve' ? 'Action executed.' : 'Action cancelled.'));
        if (
          decision === 'approve' &&
          currentConf?.module === 'pc_control' &&
          companionClientService.getState().online
        ) {
          const bridgeExec = await companionClientService.executeApprovedAction(
            currentConf.action as PcControlActionType,
            currentConf.params || {}
          );
          if (bridgeExec.ok) {
            replyText = bridgeExec.message;
          }
        }

        setLastAssistantReply(replyText);
        if (data?.routing) setLastRouting(data.routing);
        if (!isMuted && activeOverlay !== 'mock') speakResponse(replyText, 'en');
      } catch {
        setNoticeMessage('Failed to resolve confirmation request.');
      }
    },
    [activeOverlay, isMuted, pendingConfirmation, speakResponse]
  );

  // Poll SQLite automation notification queue every 20s when tab is active
  useEffect(() => {
    if (!isOnline || showStartupIntro) return;
    const pollNotifications = async () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      try {
        const res = await fetch('/api/automation/notifications?markDelivered=true');
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data?.notifications) && data.notifications.length > 0) {
          const latest = data.notifications[data.notifications.length - 1];
          setNoticeMessage(`${latest.title}: ${latest.message}`);
          if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
            try {
              new Notification(latest.title, { body: latest.message });
            } catch {
              // ignore browser notification error
            }
          }
          if (!isMuted && activeOverlay !== 'mock') {
            speakResponse(`${latest.title}. ${latest.message}`, 'en');
          }
        }
      } catch {
        // ignore offline polling failure
      }
    };
    const id = window.setInterval(() => {
      void pollNotifications();
    }, 20_000);
    return () => window.clearInterval(id);
  }, [activeOverlay, isMuted, isOnline, showStartupIntro, speakResponse]);

  // Opt-in Gmail unread email notification polling (silent baseline first, never auto-prompts OS notification)
  useEffect(() => {
    if (!isOnline || showStartupIntro || !gmailState.connected) return;
    const notifSettings = readGmailNotificationSettings();
    if (!notifSettings.enabled) return;

    const runCheck = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (!readGmailNotificationSettings().enabled) return;
      void checkForNewGmailMessages({
        gmailConnected: gmailState.connected,
        onAlert: (info) => {
          setNoticeMessage(`${info.title}: ${info.body}`);
        },
      });
    };

    void checkForNewGmailMessages({
      gmailConnected: gmailState.connected,
      forceSeedOnly: true,
    });
    const timer = window.setInterval(runCheck, Math.max(15_000, notifSettings.pollIntervalMs || 45_000));
    return () => window.clearInterval(timer);
  }, [gmailState.connected, isOnline, showStartupIntro]);

  const handlePaste = (e: React.ClipboardEvent) => {
    const fileItems = Array.from(e.clipboardData.items).filter((it) => it.kind === 'file');
    fileItems.slice(0, 4).forEach((item) => {
      const file = item.getAsFile();
      if (file) handleSelectedFile(file, 'paste');
    });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files || []).slice(0, 4);
    files.forEach((file) => handleSelectedFile(file, 'upload'));
  };

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    voiceEngine.unlockAudio();
    if (!textInput.trim() && attachedImages.length === 0 && !attachedDocument) return;
    const query =
      textInput.trim() ||
      (attachedDocument ? `Analyze this attached document (${attachedDocument.name}).` : 'Inspect this attached image.');
    setTextInput('');
    voiceController.forceReset('text_submit');
    void processQuery(query, { isVoiceQuery: false });
  };

  const isListeningVisual =
    voiceState === 'starting' ||
    voiceState === 'listening' ||
    voiceState === 'speechDetected' ||
    voiceState === 'endpointPending';
  const isBusyVisual =
    voiceState === 'processing' ||
    voiceState === 'thinking' ||
    voiceState === 'searching' ||
    voiceState === 'generating_voice' ||
    voiceState === 'speaking' ||
    isProcessing;

  const hasDraft = Boolean(textInput.trim() || attachedImages.length > 0 || attachedDocument);
  const showOfflineBar = (!isOnline || backendState === 'offline') && !dismissedOfflineBanner;
  const effectiveConnectionState: BackendConnectionState = !isOnline ? 'offline' : backendState;
  const hasConversationCard = Boolean(lastAssistantReply || isProcessing || lastUserPrompt);

  const assistantState: AssistantState = !isOnline || effectiveConnectionState === 'offline'
    ? 'offline'
    : voiceState === 'error' || Boolean(requestError)
    ? 'error'
    : voiceState === 'interrupted'
    ? 'interrupted'
    : pendingConfirmation?.status === 'pending'
    ? 'waiting_for_approval'
    : isListeningVisual
    ? 'listening'
    : voiceState === 'generating_voice' || voiceState === 'speaking'
    ? 'speaking'
    : isProcessing || voiceState === 'thinking' || voiceState === 'processing' || voiceState === 'searching'
    ? 'processing'
    : 'idle';

  const statusKeyword = !isOnline
    ? 'OFFLINE'
    : voiceState === 'error'
    ? 'MIC ISSUE'
    : speakerLockStatus?.distantNoiseRejected
    ? 'FILTERING'
    : pendingConfirmation?.status === 'pending'
    ? 'AWAITING APPROVAL'
    : voiceState === 'starting'
    ? 'STARTING'
    : voiceState === 'speechDetected' || voiceState === 'endpointPending'
    ? 'CAPTURED'
    : voiceState === 'listening'
    ? 'LISTENING'
    : voiceState === 'thinking' || voiceState === 'processing' || voiceState === 'searching' || isProcessing
    ? 'THINKING'
    : voiceState === 'generating_voice' || voiceState === 'speaking'
    ? 'SPEAKING'
    : isMuted
    ? 'MUTED'
    : 'ONLINE';

  const statusKeywordTone = !isOnline || voiceState === 'error'
    ? 'text-rose-600 dark:text-rose-400'
    : speakerLockStatus?.distantNoiseRejected || pendingConfirmation?.status === 'pending'
    ? 'text-amber-600 dark:text-amber-300'
    : voiceState === 'speechDetected' || voiceState === 'endpointPending'
    ? 'text-emerald-600 dark:text-emerald-300'
    : isProcessing || voiceState === 'thinking' || voiceState === 'processing' || voiceState === 'searching'
    ? 'text-sky-600 dark:text-sky-300'
    : isMuted
    ? 'text-amber-600 dark:text-amber-300'
    : 'text-sky-600 dark:text-[#2dd4ff]';

  const handleRespondJaceSuggestion = useCallback(
    async (
      sugg: ProactiveSuggestionRecord,
      action: 'accept' | 'dismiss' | 'snooze' | 'disable_category'
    ) => {
      setJaceSuggestions((prev) => prev.filter((item) => item.id !== sugg.id));
      try {
        await fetch(`/api/jace/suggestions/${encodeURIComponent(sugg.id)}/respond`, {
          method: 'POST',
          credentials: 'include',
          headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ action, snoozeMinutes: 60 }),
        });
      } catch {
        // ignore offline dismissal error
      }
      if (action === 'accept') {
        if (sugg.actionType === 'open_widget' && sugg.actionPayload?.widgetId) {
          openWidget(sugg.actionPayload.widgetId as WidgetId);
        } else if (sugg.actionType === 'open_jee') {
          setActiveOverlay((sugg.actionPayload?.section as Exclude<JeeOverlaySection, 'none'>) || 'practice');
        } else if (sugg.actionType === 'run_self_heal') {
          openWidget('system_center');
        } else if (sugg.actionType === 'create_workflow') {
          openWidget('flow_automation');
        } else if (sugg.actionType === 'chat_prompt') {
          const prompt = String(sugg.actionPayload?.prompt || sugg.title || '').trim();
          if (prompt) void processQuery(prompt, { isVoiceQuery: false });
        }
      }
    },
    [openWidget, processQuery]
  );

  // Subtle once-per-idle J.A.C.E. opportunity refresh (never loops or nags twice in one idle window)
  useEffect(() => {
    if (isProcessing || isListeningVisual || !isOnline || effectiveConnectionState === 'offline') {
      return;
    }
    if (hasIdlePromptedRef.current || jaceSuggestions.length > 0) return;

    const timer = window.setTimeout(() => {
      if (hasIdlePromptedRef.current) return;
      hasIdlePromptedRef.current = true;
      const openList = Object.entries(widgets)
        .filter(([, w]) => w.open && !w.minimized)
        .map(([id]) => id)
        .join(',');
      fetch(
        `/api/jace/suggestions?sessionId=${encodeURIComponent(sessionIdRef.current)}&refresh=1${
          openList ? `&openWidgets=${encodeURIComponent(openList)}` : ''
        }`,
        { credentials: 'include', headers: getScopedAuthHeaders() }
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (Array.isArray(d?.suggestions) && d.suggestions.length > 0) {
            setJaceSuggestions(d.suggestions);
          }
        })
        .catch(() => {});
    }, 45000);

    return () => window.clearTimeout(timer);
  }, [effectiveConnectionState, isListeningVisual, isOnline, isProcessing, jaceSuggestions.length, widgets]);

  const handleConnectGmailInline = useCallback(async (includeSend: boolean = false, includeCalendar: boolean = false) => {
    try {
      const res = await connectGmail(includeSend, includeCalendar);
      if (res.connected) {
        setNeedsGmailAuth(false);
        setNoticeMessage(
          `Google connected${res.user?.email ? `: ${res.user.email}` : ''}${includeCalendar ? ' (Gmail + Calendar)' : ''}.`
        );
        const queuedPrompt = pendingGmailRetryPromptRef.current;
        pendingGmailRetryPromptRef.current = null;
        if (queuedPrompt) {
          void processQuery(queuedPrompt, { isVoiceQuery: false });
        }
      } else if (res.error) {
        setNoticeMessage(res.error);
      }
    } catch (err: any) {
      setNoticeMessage(err?.message || 'Google sign-in was cancelled or failed.');
    }
  }, [processQuery]);

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      className="relative w-full h-[100dvh] overflow-hidden bg-slate-50 dark:bg-[#05070c] text-slate-900 dark:text-slate-100 flex flex-col justify-between font-sans antialiased"
    >
      <SpaceHudBackground
        voiceState={voiceState}
        theme={theme}
        isOffline={effectiveConnectionState === 'offline'}
        reducedMotion={reducedMotion}
      />

      {showStartupIntro && (
        <StartupDisplayIntro
          isMuted={isMuted}
          onToggleMute={() => {
            const next = !isMuted;
            setIsMuted(next);
            voiceEngine.setMuted(next);
          }}
          reducedMotion={reducedMotion}
          onComplete={() => {
            markIntroPlayedThisSession();
            setShowStartupIntro(false);
            if (!hasCompletedFirstRunOnboarding()) {
              setShowOnboardingModal(true);
            }
          }}
        />
      )}

      {/* Minimal Top Bar */}
      <header className="relative z-20 w-full px-4 sm:px-6 pt-3 pb-1 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <JarvisBrandLogo
            alt="JEE JARVIS Logo"
            className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl object-contain p-0.5 border-2 border-sky-400/50 dark:border-cyan-400/50 shadow-md dark:shadow-[0_0_18px_rgba(34,211,238,0.34)] shrink-0 transition-transform hover:scale-105"
          />
          <span className="font-brand text-[15px] sm:text-[18px] tracking-[0.16em] text-slate-900 dark:text-white select-none whitespace-nowrap">
            JEE JARVIS
          </span>
          <span className="hidden md:inline font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
            {liveClock}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0 relative">
          <select
            value={intelligenceMode}
            onChange={(e) => {
              const next = e.target.value as IntelligenceMode;
              setIntelligenceMode(next);
              void memoryService.savePreferences({ intelligenceMode: next });
            }}
            aria-label="Intelligence Mode"
            title="Select JEE JARVIS Intelligence Mode"
            className="hidden sm:inline-block h-8 px-2.5 rounded-full bg-white/85 dark:bg-white/[0.05] border border-slate-200 dark:border-white/10 text-[11px] font-medium text-slate-700 dark:text-cyan-200 focus:outline-none focus:ring-2 focus:ring-cyan-400 cursor-pointer"
          >
            {Object.values(INTELLIGENCE_MODES).map((m) => (
              <option key={m.id} value={m.id} className="bg-white dark:bg-[#090d17] text-slate-900 dark:text-slate-100">
                {m.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void handleEmergencyStop()}
            title="Emergency Stop — halt speech, active requests, and pending confirmations"
            aria-label="Emergency Stop"
            className="h-9 px-2.5 rounded-full bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-xs font-medium inline-flex items-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
          >
            <OctagonX className="w-[15px] h-[15px]" />
            <span className="hidden sm:inline">Stop</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !isMuted;
              setIsMuted(next);
              voiceEngine.setMuted(next);
            }}
            aria-label={isMuted ? 'Unmute voice' : 'Mute voice'}
            title={isMuted ? 'Unmute voice' : 'Mute voice'}
            className="w-9 h-9 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08] transition-colors"
          >
            {isMuted ? <VolumeX className="w-[17px] h-[17px]" /> : <Volume2 className="w-[17px] h-[17px]" />}
          </button>

          <button
            type="button"
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            aria-label="Toggle theme"
            title="Toggle light/dark mode"
            className="w-9 h-9 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08] transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-[17px] h-[17px]" /> : <Moon className="w-[17px] h-[17px]" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setCommandPaletteQuery('');
              setShowCommandPalette(true);
            }}
            aria-label="Open Command Palette (Ctrl+K)"
            title="Command Palette (Ctrl+K)"
            className="hidden sm:inline-flex h-8 px-2.5 rounded-full bg-white/85 dark:bg-white/[0.05] border border-slate-200 dark:border-white/10 text-[11px] font-mono text-slate-600 dark:text-slate-300 items-center gap-1 hover:border-cyan-400/60 transition-colors"
          >
            <Command className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-300" />
            <span>Ctrl+K</span>
          </button>

          <button
            type="button"
            onClick={() => setShowWidgetMenu((prev) => !prev)}
            aria-label="HUD Widgets"
            aria-expanded={showWidgetMenu}
            title="HUD Widgets"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
              showWidgetMenu || Object.values(widgets).some((w) => w.open)
                ? 'bg-sky-500/15 text-sky-700 dark:text-cyan-300'
                : 'text-slate-600 dark:text-slate-300 hover:text-sky-700 dark:hover:text-cyan-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08]'
            }`}
          >
            <LayoutGrid className="w-[17px] h-[17px]" />
          </button>

          {showWidgetMenu && (
            <div className="absolute right-0 top-11 w-64 rounded-2xl bg-white/95 dark:bg-[#090e1c]/95 border border-slate-200 dark:border-white/15 shadow-2xl p-2 z-50 backdrop-blur-md space-y-1">
              <div className="px-2 py-1 flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <span>HUD Widgets</span>
                <button
                  type="button"
                  onClick={() => setShowWidgetMenu(false)}
                  className="hover:text-slate-900 dark:hover:text-white"
                  aria-label="Close widgets menu"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (widgets.email_workspace?.open && !widgets.email_workspace?.minimized) {
                    minimizeWidget('email_workspace');
                  } else {
                    setEmailWorkspaceTab(emailPreview ? 'compose' : gmailState.connected ? 'inbox' : 'compose');
                    openWidget('email_workspace');
                  }
                  setShowWidgetMenu(false);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs flex items-center justify-between hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-800 dark:text-slate-100"
              >
                <span className="inline-flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-sky-500" />
                  Email Workspace
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  {widgets.email_workspace?.open ? (widgets.email_workspace?.minimized ? 'MIN' : 'OPEN') : 'OFF'}
                </span>
              </button>
              <div className="max-h-72 overflow-y-auto space-y-0.5 pt-0.5 border-t border-slate-100 dark:border-white/[0.06]">
                {JARVIS_WIDGET_CATALOG.map((item) => {
                  const win = widgets[item.id];
                  const isSuggested = suggestedWidgets.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (win?.open && !win?.minimized) minimizeWidget(item.id);
                        else openWidget(item.id);
                        setShowWidgetMenu(false);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs flex items-center justify-between gap-2 hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-800 dark:text-slate-100"
                    >
                      <span className="truncate">
                        {item.label}
                        {isSuggested && (
                          <span className="ml-1.5 text-[9.5px] font-mono text-sky-600 dark:text-cyan-300">●</span>
                        )}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {win?.open ? (win?.minimized ? 'MIN' : 'OPEN') : 'OFF'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              if (widgets.email_workspace?.open && !widgets.email_workspace?.minimized) {
                minimizeWidget('email_workspace');
              } else {
                setEmailWorkspaceTab(emailPreview ? 'compose' : gmailState.connected ? 'inbox' : 'compose');
                openWidget('email_workspace');
              }
            }}
            aria-label="Open Email Workspace"
            title="Email Workspace"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
              widgets.email_workspace?.open
                ? 'bg-sky-500/15 text-sky-700 dark:text-cyan-300'
                : 'text-slate-600 dark:text-slate-300 hover:text-sky-700 dark:hover:text-cyan-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08]'
            }`}
          >
            <Mail className="w-[17px] h-[17px]" />
          </button>

          <button
            type="button"
            onClick={() => setShowHub(true)}
            aria-label="Open Settings"
            title="Settings"
            className="w-9 h-9 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-sky-700 dark:hover:text-cyan-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <Settings className="w-[18px] h-[18px]" />
          </button>
        </div>
      </header>

      {/* Connection Recovery Bar (shown only when offline / unreachable) */}
      {showOfflineBar && (
        <div role="status" className="relative z-20 w-full max-w-xl mx-auto px-3 sm:px-4 pt-1 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-500/35 text-xs">
            <span className="flex items-center gap-1.5 text-amber-800 dark:text-amber-200 font-medium">
              <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              Service offline. Local study &amp; workspace tools remain available.
            </span>
            <button
              type="button"
              onClick={handleRetryConnection}
              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-900 dark:text-amber-100 flex items-center gap-1 text-[11px] whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Center Stage: Original Holographic Orb, Greeting + 2 Primary Actions, and Chat Response */}
      <main
        className={`relative z-10 flex-1 w-full max-w-4xl mx-auto px-3 sm:px-6 min-h-0 overflow-y-auto flex flex-col items-center gap-2 sm:gap-2.5 ${
          hasConversationCard ? 'justify-start sm:justify-center py-2' : 'justify-center py-2'
        }`}
        style={{ paddingBottom: keyboardOffsetPx > 0 ? '12px' : undefined }}
      >
        <div className="shrink-0 flex flex-col items-center bg-transparent">
          <JarvisOrb
            state={voiceState}
            assistantState={assistantState}
            smartBoardMode={smartBoardMode}
            theme={theme}
            hudIntensity={hudIntensity}
            reducedMotion={reducedMotion}
            isOffline={effectiveConnectionState === 'offline'}
            onOrbClick={() => voiceController.handleOrbOrTapMic()}
          />
          <span className="sr-only" aria-live="polite">
            Assistant state: {assistantState}
          </span>
        </div>

        {/* Greeting & Primary Actions */}
        <div className="flex flex-col items-center gap-1.5 text-center shrink-0 px-2">
          <h1 className="font-display font-semibold tracking-[0.04em] text-[clamp(1.25rem,2.3vw,1.75rem)] leading-tight text-slate-900 dark:text-white select-none">
            JEE JARVIS{' '}
            <span className={`transition-colors ${statusKeywordTone}`}>
              {statusKeyword}
            </span>
          </h1>

          {!hasConversationCard && !isListeningVisual && (
            <>
              <p className="font-display font-light tracking-[0.015em] text-[clamp(0.875rem,1.2vw,1.05rem)] text-slate-600 dark:text-slate-400">
                THE INTELLIGENT PERSONAL AI ASSISTANT — How can I help you today?
              </p>

              <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setVoiceMode('study');
                    setRequestError(null);
                    setNoticeMessage(null);
                    textInputRef.current?.focus();
                  }}
                  className="min-h-[42px] px-5 rounded-xl bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 font-sans font-semibold text-sm transition-colors whitespace-nowrap shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                >
                  Ask JEE JARVIS
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVoiceMode('jee');
                    setPracticeConfig({});
                    setActiveOverlay('practice');
                  }}
                  className="min-h-[42px] px-5 rounded-xl bg-white/90 hover:bg-slate-100 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border border-slate-300 dark:border-white/15 text-slate-800 dark:text-slate-100 font-sans font-semibold text-sm transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                >
                  Study JEE
                </button>
              </div>

              <p className="max-w-lg pt-1.5 text-[11.5px] sm:text-xs leading-relaxed text-slate-500 dark:text-slate-400/90">
                JEE JARVIS (JEE Jarvis AI Assistant) helps students understand Physics, Chemistry, and Mathematics concepts, practice JEE Main &amp; Advanced PYQs, run timed mock tests, and prepare smarter with voice and AI study tools.
              </p>
            </>
          )}

          {isListeningVisual && (
            <p className="font-mono text-[11px] tracking-[0.1em] uppercase text-sky-700 dark:text-cyan-300 pt-0.5">
              {voiceInputMode === 'push_to_talk' ? 'Release Mic When Done' : 'Listening · Tap Core or Mic When Done'}
            </p>
          )}

          {liveInterimSpeech && (
            <p className="text-xs sm:text-sm text-sky-700 dark:text-cyan-200 max-w-xl truncate pt-0.5">
              “{liveInterimSpeech}”
            </p>
          )}

          {noticeMessage && (
            <div role="status" className="flex items-center justify-center gap-2 text-xs text-slate-600 dark:text-slate-300 max-w-lg pt-0.5">
              <span>{noticeMessage}</span>
              {voiceState === 'error' && (
                <button
                  type="button"
                  onClick={() => voiceController.handleOrbOrTapMic()}
                  className="min-h-[32px] px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-700 dark:text-cyan-300 font-medium whitespace-nowrap"
                >
                  Retry Mic
                </button>
              )}
            </div>
          )}

          {jaceSuggestions.length > 0 && (
            <div
              role="region"
              aria-label="Proactive suggestion"
              className="mt-1 w-full max-w-lg rounded-xl bg-white/90 dark:bg-[#0b1325]/90 border border-sky-400/35 dark:border-cyan-400/30 px-3 py-2 text-left shadow-sm backdrop-blur-md space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-300 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {jaceSuggestions[0].title}
                    </div>
                    <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-snug">
                      {jaceSuggestions[0].message}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRespondJaceSuggestion(jaceSuggestions[0], 'dismiss')}
                  aria-label="Dismiss suggestion"
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                  {jaceSuggestions[0].whySuggested}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleRespondJaceSuggestion(jaceSuggestions[0], 'snooze')}
                    className="px-2 py-1 rounded-md border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                  >
                    Snooze
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRespondJaceSuggestion(jaceSuggestions[0], 'accept')}
                    className="px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 font-medium"
                  >
                    {jaceSuggestions[0].actionLabel || 'Run'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Clean Centered Conversation Response Panel */}
        {hasConversationCard && (
          <ResponsePanel
            lastUserPrompt={lastUserPrompt}
            lastAssistantReply={lastAssistantReply}
            isProcessing={isProcessing}
            isResponseCollapsed={isResponseCollapsed}
            onToggleCollapse={() => setIsResponseCollapsed((prev) => !prev)}
            onSpeakReply={() => {
              voiceEngine.unlockAudio();
              speakResponse(lastAssistantReply, lastReplyLang);
            }}
            requestError={requestError}
            onRetryConnection={handleRetryConnection}
            lastReplySources={lastReplySources}
            lastRouting={lastRouting}
            lastLatencyMs={lastLatencyMs}
            lastTtftMs={lastTtftMs}
            activeCapability={activeCapability}
            isIncomplete={isResponseIncomplete}
            incompleteReason={incompleteReason}
            onRegenerate={() => {
              if (!isProcessing && lastUserPrompt.trim()) {
                void processQuery(lastUserPrompt, { isVoiceQuery: false });
              }
            }}
            onEditPrompt={() => {
              if (!isProcessing && lastUserPrompt.trim()) {
                setTextInput(lastUserPrompt);
                window.setTimeout(() => textInputRef.current?.focus(), 20);
              }
            }}
            smartBoardMode={smartBoardMode}
            suggestedFollowUps={suggestedFollowUps}
            onSelectFollowUp={(q) => void processQuery(q, { isVoiceQuery: false })}
            pendingConfirmation={pendingConfirmation}
            onResolveConfirmation={(token, decision) => void handleResolveConfirmation(token, decision)}
            emailPreview={emailPreview}
            needsGmailAuth={needsGmailAuth}
            isSigningInGmail={gmailState.isSigningIn}
            onConnectGmail={(includeSend) => void handleConnectGmailInline(includeSend)}
            onOpenEmailWorkspace={() => {
              setEmailWorkspaceTab('compose');
              openWidget('email_workspace');
            }}
            researchReport={lastResearchReport}
            visionAnalysis={lastVisionAnalysis}
            transcriptCorrection={lastTranscriptCorrection}
            isSpeaking={voiceState === 'speaking'}
            isVoicePaused={isVoicePaused}
            onTogglePauseVoice={() => voiceEngine.togglePauseSpeaking()}
            onOpenCodePreview={(artifact) => {
              setActiveCodeArtifact(artifact);
              setCodeArtifacts((prev) => [artifact, ...prev.filter((a) => a.id !== artifact.id)].slice(0, 12));
              openWidget('code_preview');
            }}
          />
        )}

        {/* Lazy Rich Concept / Exam Card */}
        {lastAnswerCard && !isResponseCollapsed && (
          <div className="w-full max-w-[min(46rem,100%)]">
            <Suspense fallback={null}>
              <AnswerCard
                card={lastAnswerCard}
                smartBoardMode={smartBoardMode}
                onSelectTopic={(q) => void processQuery(q, { isVoiceQuery: false })}
                onRequestDepth={(cmd) => void processQuery(cmd, { isVoiceQuery: false })}
              />
            </Suspense>
          </div>
        )}
      </main>

      {/* Bottom Voice/Text Input Dock + Permanent Website Developer Credit */}
      <footer
        className="relative z-20 w-full max-w-2xl mx-auto px-3 sm:px-6 pt-1.5 shrink-0 transition-transform duration-150 space-y-2"
        style={{
          paddingBottom: 'max(0.85rem, env(safe-area-inset-bottom))',
          transform: keyboardOffsetPx > 0 ? `translateY(-${keyboardOffsetPx}px)` : undefined,
        }}
      >
        {attachedImages.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {attachedImages.map((img, idx) => (
              <div
                key={`${img.name}-${idx}`}
                className="flex items-center gap-2 text-xs text-sky-700 dark:text-cyan-300 px-3 py-1 rounded-full bg-white/95 dark:bg-[#0b1220]/95 border border-slate-200 dark:border-white/10 max-w-full"
              >
                <span className="truncate max-w-[200px]">
                  {img.captureSource === 'screen_capture' ? 'Screen: ' : 'Image: '}
                  {img.name}
                </span>
                <button
                  type="button"
                  onClick={() => setAttachedImages((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label={`Remove ${img.name}`}
                  className="text-slate-500 hover:text-slate-900 dark:hover:text-white shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {attachedDocument && (
          <div className="flex items-center justify-between gap-2 text-xs text-sky-700 dark:text-cyan-300 px-3.5 py-1.5 rounded-full bg-white/95 dark:bg-[#0b1220]/95 border border-slate-200 dark:border-white/10">
            <span className="truncate">
              Document: {attachedDocument.name}
              {attachedDocument.sizeBytes ? ` (${Math.max(1, Math.round(attachedDocument.sizeBytes / 1024))} KB)` : ''}
            </span>
            <button
              type="button"
              onClick={() => setAttachedDocument(null)}
              aria-label="Remove attached document"
              className="text-slate-500 hover:text-slate-900 dark:hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Premium Elongated Voice-Command Input Bar */}
        <form
          ref={inputFormRef}
          onSubmit={handleTextSubmit}
          className={`flex items-center gap-2 bg-white/95 dark:bg-[#0a101d]/95 border rounded-full px-2 py-1.5 shadow-2xl transition-colors ${
            isListeningVisual
              ? 'border-cyan-400/75'
              : 'border-slate-200 dark:border-white/[0.13] focus-within:border-sky-500 dark:focus-within:border-cyan-400/55'
          }`}
        >
          {/* Single Left Microphone Control */}
          {voiceInputMode === 'push_to_talk' ? (
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                voiceController.handlePushToTalkDown();
              }}
              onPointerUp={() => voiceController.handlePushToTalkUp()}
              onPointerCancel={() => voiceController.handlePushToTalkUp()}
              onContextMenu={(e) => e.preventDefault()}
              aria-label={
                isListeningVisual
                  ? 'Release to transcribe voice'
                  : isBusyVisual
                  ? 'Stop active voice or request'
                  : 'Hold Mic to speak'
              }
              className={`min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center gap-1.5 transition-colors shrink-0 touch-none select-none whitespace-nowrap font-sans font-medium text-xs ${
                isListeningVisual
                  ? 'px-3.5 bg-emerald-600 text-white'
                  : isBusyVisual
                  ? 'px-3 bg-rose-600 text-white'
                  : 'w-10 h-10 text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-cyan-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
              }`}
            >
              {isListeningVisual ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Release</span>
                </>
              ) : isBusyVisual ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop</span>
                </>
              ) : (
                <Mic className="w-[18px] h-[18px]" />
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => voiceController.handleOrbOrTapMic()}
              aria-label={
                isListeningVisual
                  ? 'Stop listening and transcribe'
                  : isBusyVisual
                  ? 'Stop active voice or request'
                  : 'Tap Mic to speak'
              }
              className={`min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center gap-1.5 transition-colors shrink-0 whitespace-nowrap font-sans font-medium text-xs ${
                isListeningVisual
                  ? 'px-3.5 bg-emerald-600 text-white'
                  : isBusyVisual
                  ? 'px-3 bg-rose-600 text-white'
                  : 'w-10 h-10 text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-cyan-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
              }`}
            >
              {isListeningVisual ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Done</span>
                </>
              ) : isBusyVisual ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop</span>
                </>
              ) : (
                <Mic className="w-[18px] h-[18px]" />
              )}
            </button>
          )}

          <input
            ref={imageInputRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,image/gif,.pdf,.docx,.xlsx,.txt,.md,.csv,.json,.ts,.tsx,.js,.jsx,.py,.java,.cpp,.c,.h,.cs,.go,.rs,.rb,.php,.html,.css,.sql,.yaml,.yml,.xml,.sh,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/plain,text/markdown,text/csv,application/json"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []).slice(0, 4);
              files.forEach((file) => handleSelectedFile(file));
              e.currentTarget.value = '';
            }}
          />
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => imageInputRef.current?.click()}
            aria-label="Attach image, document, or code file"
            title="Attach image, document (.pdf, .docx, .xlsx, .csv, .json), or code file"
            className="min-h-[40px] w-10 rounded-full flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-cyan-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-40 transition-colors shrink-0"
          >
            <ImagePlus className="w-[18px] h-[18px]" />
          </button>

          <button
            type="button"
            disabled={isProcessing || isCapturingScreen}
            onClick={() => void handleAuthorizedScreenCapture()}
            aria-label="Authorize screen capture"
            title="Capture screen frame (requires your explicit permission)"
            className={`hidden sm:flex min-h-[40px] w-10 rounded-full items-center justify-center transition-colors shrink-0 disabled:opacity-40 ${
              isCapturingScreen
                ? 'text-cyan-400 bg-cyan-500/15'
                : 'text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-cyan-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
            }`}
          >
            <Monitor className="w-[17px] h-[17px]" />
          </button>

          <input
            ref={textInputRef}
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            onPaste={handlePaste}
            aria-label="Ask JEE JARVIS anything"
            placeholder={
              isListeningVisual
                ? voiceInputMode === 'push_to_talk'
                  ? 'Listening while held...'
                  : 'Listening...'
                : 'Ask JEE JARVIS anything...'
            }
            className="flex-1 min-w-0 min-h-[40px] bg-transparent px-1.5 py-1.5 font-sans font-normal text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-400/75 focus:outline-none"
          />

          {/* Right Send / Stop Action */}
          {isProcessing ? (
            <button
              type="button"
              onClick={stopInteraction}
              aria-label="Cancel active request"
              className="min-h-[40px] px-4 rounded-full bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/40 text-rose-700 dark:text-rose-200 font-sans font-medium text-xs flex items-center justify-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!hasDraft}
              aria-label="Send query"
              className="min-h-[40px] px-4 rounded-full bg-slate-100 hover:bg-sky-50 dark:bg-white/[0.07] dark:hover:bg-cyan-500/20 border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 disabled:opacity-45 disabled:cursor-not-allowed font-sans font-medium text-xs flex items-center justify-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
            >
              <span>Send</span>
              <Send className="w-3.5 h-3.5" />
            </button>
          )}
        </form>

        {/* Mobile Quick-Access Navigation Bar (compact, thumb-friendly 44px touch targets) */}
        <nav
          aria-label="Mobile quick actions"
          className="sm:hidden grid grid-cols-5 gap-1 pt-0.5"
        >
          <button
            type="button"
            onClick={() => voiceController.handleOrbOrTapMic()}
            className="min-h-[44px] rounded-xl bg-white/85 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-700 dark:text-slate-200"
          >
            <Mic className="w-4 h-4 text-sky-600 dark:text-cyan-300" />
            <span>Voice</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setCommandPaletteQuery('');
              setShowCommandPalette(true);
            }}
            className="min-h-[44px] rounded-xl bg-white/85 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-700 dark:text-slate-200"
          >
            <LayoutGrid className="w-4 h-4 text-sky-600 dark:text-cyan-300" />
            <span>HUD</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPracticeConfig({});
              setActiveOverlay('practice');
            }}
            className="min-h-[44px] rounded-xl bg-white/85 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-700 dark:text-slate-200"
          >
            <BookOpen className="w-4 h-4 text-sky-600 dark:text-cyan-300" />
            <span>JEE</span>
          </button>
          <button
            type="button"
            onClick={() => setShowHistory(true)}
            className="min-h-[44px] rounded-xl bg-white/85 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-700 dark:text-slate-200"
          >
            <MessageSquare className="w-4 h-4 text-sky-600 dark:text-cyan-300" />
            <span>History</span>
          </button>
          <button
            type="button"
            onClick={() => setShowHub(true)}
            className="min-h-[44px] rounded-xl bg-white/85 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-700 dark:text-slate-200"
          >
            <Settings className="w-4 h-4 text-sky-600 dark:text-cyan-300" />
            <span>Settings</span>
          </button>
        </nav>

        {/* Permanent Subtle Website Developer Credit */}
        <p className="text-center font-mono text-[10px] sm:text-[10.5px] tracking-[0.04em] text-slate-500 dark:text-slate-400/80 select-none leading-tight px-2">
          <span className="font-semibold text-slate-700 dark:text-slate-200">JEEJARVIS</span> · Created and Developed by{' '}
          <span className="font-medium text-sky-700 dark:text-cyan-300/95">SHARAN V</span> · Student Developer, Government Model School, Erode District, Tamil Nadu, India · Independent student-built AI learning project
        </p>
      </footer>

      {/* Lazy Compressed Hub Drawer */}
      <Suspense fallback={null}>
        {showHub && (
          <CompressedHubDrawer
            isOpen={showHub}
            onClose={() => setShowHub(false)}
            voiceMode={voiceMode}
            onChangeVoiceMode={handleModeChange}
            intelligenceMode={intelligenceMode}
            onChangeIntelligenceMode={(mode) => {
              setIntelligenceMode(mode);
              void memoryService.savePreferences({ intelligenceMode: mode });
              setNoticeMessage(`Intelligence Mode: ${INTELLIGENCE_MODES[mode]?.label || mode}`);
            }}
            personalityStyle={personalityStyle}
            onChangePersonalityStyle={(style) => {
              setPersonalityStyle(style);
              void memoryService.savePreferences({ personalityStyle: style });
              setNoticeMessage(`Personality Style: ${PERSONALITY_STYLE_CATALOG[style]?.label || style}`);
            }}
            hybridSyncState={hybridSyncState}
            educationBoard={educationBoard}
            onChangeEducationBoard={(board) => {
              setEducationBoard(board);
              void memoryService.savePreferences({ educationBoard: board });
              setNoticeMessage(`Curriculum Board: ${board}`);
            }}
            apiRoutingMode={apiRoutingMode}
            selectedApiProvider={selectedApiProvider}
            onChangeApiRouting={(mode, provider) => {
              setApiRoutingMode(mode);
              setSelectedApiProvider(provider);
              void memoryService.savePreferences({ apiRoutingMode: mode, selectedApiProvider: provider });
              setNoticeMessage(
                mode === 'manual' && provider ? `Provider locked to ${provider}` : 'AI routing set to Auto'
              );
            }}
            offlineOllamaEnabled={offlineOllamaEnabled}
            ollamaModel={ollamaModel}
            onChangeOllamaSettings={(enabled, model) => {
              setOfflineOllamaEnabled(enabled);
              setOllamaModel(model);
              void memoryService.savePreferences({ offlineOllamaEnabled: enabled, ollamaModel: model });
              setNoticeMessage(enabled ? `Offline AI enabled (${model})` : 'Offline Ollama disabled');
            }}
            widgets={widgets}
            onToggleWidget={(id) => {
              const win = widgets[id];
              if (win?.open && !win?.minimized) minimizeWidget(id);
              else openWidget(id);
            }}
            languageMode={languageMode}
            onChangeLanguageMode={(lang) => {
              setLanguageMode(lang);
              void memoryService.savePreferences({ preferredLanguage: lang });
            }}
            voiceInputMode={voiceInputMode}
            onChangeVoiceInputMode={(mode) => {
              voiceController.setInputMode(mode);
              setVoiceInputMode(mode);
            }}
            classroomMode={classroomMode}
            onToggleClassroomMode={() => {
              const next = !classroomMode;
              voiceController.setClassroomMode(next);
              setClassroomMode(next);
              void memoryService.savePreferences({ classroomMode: next });
            }}
            handsFreeMode={handsFreeMode}
            onToggleHandsFreeMode={() => {
              const next = !handsFreeMode;
              VoiceManager.setHandsFree(next);
              setHandsFreeMode(next);
              setNoticeMessage(next ? 'Hands-Free Follow-Up ON' : 'Hands-Free Follow-Up OFF');
            }}
            silenceThresholdMs={silenceThresholdMs}
            onChangeSilenceThresholdMs={(ms) => {
              voiceController.setSilenceThresholdMs(ms);
              setSilenceThresholdMs(ms);
              void memoryService.savePreferences({ silenceThresholdMs: ms });
            }}
            responseLength={responseLength}
            onChangeResponseLength={(len) => {
              setResponseLength(len);
              void memoryService.savePreferences({ responseLength: len });
            }}
            careerFairMode={careerFairMode}
            onToggleCareerFairMode={() => setCareerFairMode((prev) => !prev)}
            smartBoardMode={smartBoardMode}
            onToggleSmartBoardMode={() => setSmartBoardMode((prev) => !prev)}
            theme={theme}
            onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            availableVoices={availableVoices}
            selectedVoiceId={selectedVoiceId}
            onSelectVoice={handleSelectVoice}
            onTestVoice={handleTestVoice}
            ttsDiagnostics={ttsDiagnostics}
            onAddCustomVoice={handleAddCustomVoice}
            isMuted={isMuted}
            onToggleMute={() => {
              const next = !isMuted;
              setIsMuted(next);
              voiceEngine.setMuted(next);
            }}
            speechSpeed={speechSpeed}
            onChangeSpeechSpeed={(spd) => {
              setSpeechSpeed(spd);
              voiceEngine.setSpeechSpeed(spd);
              speechSynthesisService.setRate(spd);
            }}
            speechVolume={speechVolume}
            onChangeSpeechVolume={(vol) => {
              setSpeechVolume(vol);
              voiceEngine.setSpeechVolume(vol);
              speechSynthesisService.setVolume(vol);
            }}
            hudIntensity={hudIntensity}
            onChangeHudIntensity={setHudIntensity}
            reducedMotion={reducedMotion}
            onToggleReducedMotion={() => setReducedMotion((prev) => !prev)}
            displayIntro={displayIntro}
            onToggleDisplayIntro={() => {
              const next = !displayIntro;
              setDisplayIntro(next);
              writeDisplayIntroPreference(next);
            }}
            onReplayIntro={() => {
              clearIntroPlayedThisSession();
              setShowStartupIntro(true);
            }}
            onOpenOnboarding={() => {
              setShowOnboardingModal(true);
            }}
            analytics={jeeAnalytics}
            mission={dailyMission}
            onOpenOverlay={(section) => {
              if (section === 'practice') setPracticeConfig({});
              setActiveOverlay(section);
            }}
            onOpenHistory={() => setShowHistory(true)}
            onClearConversation={handleClearConversation}
            onOpenDevDrawer={() => setShowDevDrawer(true)}
            sessionId={sessionIdRef.current}
            conversationSummary={conversationSummary}
            onSummaryUpdated={setConversationSummary}
            educationalMode={educationalMode}
            onChangeEducationalMode={(mode) => {
              setEducationalMode(mode);
              setNoticeMessage(`Teaching mode: ${mode.toUpperCase()}`);
            }}
            memoryEnabled={memoryEnabled}
            onToggleMemoryEnabled={() => void handleToggleMemoryEnabled()}
            gmailState={gmailState}
            onConnectGmail={(includeSend, includeCalendar) => void handleConnectGmailInline(includeSend, includeCalendar)}
            onOpenEmailWorkspace={() => {
              setEmailWorkspaceTab(emailPreview ? 'compose' : gmailState.connected ? 'inbox' : 'compose');
              openWidget('email_workspace');
            }}
            onDisconnectGmail={async () => {
              await disconnectGmail();
              setNeedsGmailAuth(false);
              setNoticeMessage('Gmail disconnected.');
            }}
            companionState={companionState}
            onConnectCompanion={async (url, token) => companionClientService.connect(url, token)}
            onDisconnectCompanion={() => {
              companionClientService.disconnect();
              setNoticeMessage('Windows companion unpaired.');
            }}
            onNotice={setNoticeMessage}
            onPreferencesSynced={(prefs: UserPreferences) => {
              if (prefs.preferredLanguage) setLanguageMode(prefs.preferredLanguage);
              if (prefs.voiceMode && prefs.voiceMode !== 'mock') setVoiceMode(prefs.voiceMode);
              if (prefs.selectedVoiceId) {
                const normPrefVoice = normalizeFishVoiceId(prefs.selectedVoiceId);
                if (normPrefVoice && !REMOVED_LEGACY_FISH_VOICE_IDS.has(normPrefVoice)) {
                  const applied = voiceEngine.setSelectedVoiceId(normPrefVoice);
                  setSelectedVoiceId(applied);
                }
              }
              if (prefs.intelligenceMode && prefs.intelligenceMode in INTELLIGENCE_MODES) {
                setIntelligenceMode(prefs.intelligenceMode);
              }
              if (prefs.personalityStyle && prefs.personalityStyle in PERSONALITY_STYLE_CATALOG) {
                setPersonalityStyle(prefs.personalityStyle);
              }
              if (prefs.responseLength) setResponseLength(prefs.responseLength);
              if (typeof prefs.memoryEnabled === 'boolean') setMemoryEnabled(prefs.memoryEnabled);
              if (prefs.educationBoard) setEducationBoard(prefs.educationBoard);
              if (prefs.apiRoutingMode) setApiRoutingMode(prefs.apiRoutingMode);
              if (prefs.selectedApiProvider !== undefined) setSelectedApiProvider(prefs.selectedApiProvider ?? null);
              if (typeof prefs.offlineOllamaEnabled === 'boolean') setOfflineOllamaEnabled(prefs.offlineOllamaEnabled);
              if (prefs.ollamaModel) setOllamaModel(prefs.ollamaModel);
            }}
          />
        )}
        {showOnboardingModal && !showStartupIntro && (
          <FirstRunOnboardingModal
            isOpen
            onClose={() => setShowOnboardingModal(false)}
            onConnectGmail={(includeSend, includeCalendar) => void handleConnectGmailInline(includeSend, includeCalendar)}
            onNotice={setNoticeMessage}
          />
        )}
      </Suspense>

      {/* Conversation History Overlay */}
      {showHistory && (
        <div
          onClick={() => setShowHistory(false)}
          className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[82vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#090d17] border border-slate-200 dark:border-white/10 p-5 space-y-3 text-slate-900 dark:text-slate-100"
          >
            <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-white/10 pb-2.5">
              <span className="font-semibold">Conversation History ({conversationTurns.length})</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleStartNewSession}
                  className="text-sky-600 dark:text-cyan-300 hover:underline font-medium inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Chat
                </button>
                {conversationTurns.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearConversation}
                    className="text-rose-600 dark:text-rose-300 hover:underline font-medium"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowHistory(false)}
                  className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                >
                  Close (Esc)
                </button>
              </div>
            </div>

            {/* Search across all sessions */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={historySearchQuery}
                onChange={(e) => setHistorySearchQuery(e.target.value)}
                placeholder="Search across all past conversations..."
                className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-500 dark:focus:border-cyan-400"
              />
            </div>

            {/* Session Thread Manager (Switch, Rename, Delete, Paginate) */}
            {conversationThreads.length > 0 && !historySearchQuery.trim() && (
              <div className="space-y-1.5 border border-slate-200 dark:border-white/10 rounded-xl p-2.5 bg-slate-50/80 dark:bg-white/[0.02]">
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-medium">
                    Saved Conversations ({threadsTotal || conversationThreads.length})
                  </span>
                </div>
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {conversationThreads.map((th) => {
                    const isCurrent = th.id === sessionIdRef.current;
                    const isEditing = editingThreadId === th.id;
                    return (
                      <div
                        key={th.id}
                        className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                          isCurrent
                            ? 'bg-sky-500/12 border-sky-500/40 text-sky-900 dark:text-cyan-100'
                            : 'bg-white dark:bg-black/25 border-slate-200/80 dark:border-white/10 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {isEditing ? (
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const trimmedTitle = editingThreadTitle.trim();
                              if (trimmedTitle) {
                                const ok = await memoryService.renameConversation(th.id, trimmedTitle);
                                if (ok) {
                                  setConversationThreads((prev) =>
                                    prev.map((item) => (item.id === th.id ? { ...item, title: trimmedTitle } : item))
                                  );
                                }
                              }
                              setEditingThreadId(null);
                            }}
                            className="flex-1 min-w-0 flex items-center gap-1.5"
                          >
                            <input
                              type="text"
                              value={editingThreadTitle}
                              onChange={(e) => setEditingThreadTitle(e.target.value)}
                              autoFocus
                              className="flex-1 min-w-0 px-2 py-0.5 rounded bg-white dark:bg-black/50 border border-sky-500/50 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                            />
                            <button
                              type="submit"
                              aria-label="Save thread title"
                              className="p-1 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 rounded"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Cancel rename"
                              onClick={() => setEditingThreadId(null)}
                              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleSwitchSession(th.id)}
                              className="flex-1 min-w-0 text-left truncate font-medium"
                            >
                              {th.title}{' '}
                              <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                                ({th.messageCount})
                              </span>
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-label="Rename conversation"
                                title="Rename conversation"
                                onClick={() => {
                                  setEditingThreadId(th.id);
                                  setEditingThreadTitle(th.title);
                                }}
                                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                aria-label="Delete conversation"
                                title="Delete conversation"
                                onClick={async () => {
                                  const ok = await memoryService.deleteConversation(th.id);
                                  if (ok) {
                                    setConversationThreads((prev) => prev.filter((item) => item.id !== th.id));
                                    setThreadsTotal((prev) => Math.max(0, prev - 1));
                                    if (isCurrent) handleStartNewSession();
                                  }
                                }}
                                className="p-1 rounded text-slate-400 hover:text-rose-500"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
                {threadsHasMore && (
                  <button
                    type="button"
                    disabled={loadingMoreThreads}
                    onClick={async () => {
                      setLoadingMoreThreads(true);
                      try {
                        await refreshConversationThreads(conversationThreads.length, true);
                      } finally {
                        setLoadingMoreThreads(false);
                      }
                    }}
                    className="w-full py-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-[11px] text-sky-700 dark:text-cyan-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors disabled:opacity-50"
                  >
                    {loadingMoreThreads ? 'Loading...' : 'Load More Conversations'}
                  </button>
                )}
              </div>
            )}

            {/* Active Session Summary */}
            {conversationSummary?.summary && !historySearchQuery.trim() && (
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-sky-700 dark:text-cyan-300">Summary: </span>
                {conversationSummary.summary}
              </div>
            )}

            {historySearchQuery.trim() ? (
              historySearchResults.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">No saved messages matched "{historySearchQuery}".</p>
              ) : (
                historySearchResults.map((resItem, idx) => (
                  <div key={idx} className="text-xs space-y-1 border-b border-slate-100 dark:border-white/5 pb-2.5">
                    <div className="flex items-center justify-between text-[10px] font-medium text-slate-500">
                      <span>{resItem.role === 'user' ? 'You' : 'JEE JARVIS'}</span>
                      <button
                        type="button"
                        onClick={() => void handleSwitchSession(resItem.sessionId)}
                        className="text-sky-600 dark:text-cyan-300 hover:underline"
                      >
                        Open Thread
                      </button>
                    </div>
                    <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">{resItem.content}</p>
                  </div>
                ))
              )
            ) : conversationTurns.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">No messages recorded in this session yet.</p>
            ) : (
              conversationTurns.map((t, i) => (
                <div key={i} className="text-xs space-y-1 border-b border-slate-100 dark:border-white/5 pb-2.5">
                  <div className="flex items-center justify-between text-[10px] font-medium text-slate-500">
                    <span>
                      {t.role === 'user' ? 'You' : `JEE JARVIS${t.routing?.activeProviderName ? ` · ${t.routing.activeProviderName}` : ''}`}
                    </span>
                    <div className="flex items-center gap-2">
                      {t.role === 'user' && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowHistory(false);
                            void processQuery(t.content, { isVoiceQuery: false });
                          }}
                          className="text-sky-600 dark:text-cyan-300 hover:underline"
                        >
                          Ask again
                        </button>
                      )}
                      <span className="tabular-nums">
                        {t.timestamp ? new Date(t.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                      </span>
                    </div>
                  </div>
                  <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">{t.content}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Lazy-Loaded JEE Study Overlays & Developer Diagnostics */}
      <Suspense fallback={null}>
        {activeOverlay === 'practice' && (
          <JeePracticeOverlay
            isOpen
            onClose={() => setActiveOverlay('none')}
            initialSubject={practiceConfig.subject}
            initialChapter={practiceConfig.chapter}
            initialDifficulty={practiceConfig.difficulty}
            profile={jeeProfile}
            onAttemptRecorded={() => refreshJeeData()}
            onSpeakText={(txt) => speakResponse(txt, lastReplyLang || 'en')}
            onSwitchSection={(section) => {
              if (section === 'practice') setPracticeConfig({});
              setActiveOverlay(section);
            }}
          />
        )}

        {activeOverlay === 'pyq' && (
          <JeePyqExplorer
            isOpen
            onClose={() => setActiveOverlay('none')}
            onAttemptRecorded={() => refreshJeeData()}
          />
        )}

        {activeOverlay === 'mock' && (
          <JeeMockSimulator
            isOpen
            initialDurationMinutes={mockMinutes}
            onExitMock={() => setActiveOverlay('none')}
            onSubmitted={() => refreshJeeData()}
          />
        )}

        {activeOverlay === 'formulas' && (
          <FormulaAndTricksView
            isOpen
            onClose={() => setActiveOverlay('none')}
          />
        )}

        {(activeOverlay === 'analytics' || activeOverlay === 'revision') && (
          <JeeAnalyticsProfileView
            isOpen
            initialView={activeOverlay === 'revision' ? 'revision' : 'analytics'}
            onClose={() => setActiveOverlay('none')}
            profile={jeeProfile}
            analytics={jeeAnalytics}
            revisionQueue={revisionQueue}
            mission={dailyMission}
            onSaveProfile={handleSaveProfile}
            onUpdateRevisionStage={handleUpdateRevisionStage}
            onNavigateSection={(section, opts) => {
              if (section === 'practice') {
                setPracticeConfig({ subject: opts?.subject, chapter: opts?.chapter });
              }
              setActiveOverlay(section);
            }}
          />
        )}

        {activeOverlay === 'focus' && (
          <FocusTimerView
            isOpen
            initialMinutes={focusMinutes}
            onClose={() => setActiveOverlay('none')}
            onSessionComplete={(spoken) => {
              void refreshJeeData();
              setLastAssistantReply(spoken);
              if (!isMuted) speakResponse(spoken, 'en');
            }}
          />
        )}

        {showDevDrawer && (
          <DeveloperTestDrawer
            isOpen={showDevDrawer}
            onClose={() => setShowDevDrawer(false)}
            diagnostics={{
              voiceState,
              voiceId: selectedVoiceId,
              isMuted,
              lastRequest: lastRequestSummary,
              lastResponseStatus,
              backendStatus: !isOnline ? 'offline' : connectionProblem ? 'degraded' : 'online',
              clientErrors,
            }}
          />
        )}

        {widgets.email_workspace?.open && (
          <FloatingEmailWidget
            windowState={widgets.email_workspace}
            activeTab={emailWorkspaceTab}
            onChangeTab={setEmailWorkspaceTab}
            sessionId={sessionIdRef.current}
            gmailState={gmailState}
            onConnectGmail={(includeSend) => void handleConnectGmailInline(includeSend)}
            emailPreview={emailPreview}
            onFocus={() => focusWidget('email_workspace')}
            onClose={() => closeWidget('email_workspace')}
            onMinimize={() => minimizeWidget('email_workspace')}
            onToggleMaximize={() => toggleMaximizeWidget('email_workspace')}
            onResetLayout={() => resetWidget('email_workspace')}
            onUpdateBounds={(bounds) => updateWidgetBounds('email_workspace', bounds)}
            onEmailSent={(detail) => {
              setNoticeMessage(`Email sent to ${detail.to}`);
            }}
          />
        )}

        {Object.entries(widgets).some(([id, w]) => id !== 'email_workspace' && w.open) && (
          <JarvisWidgetsHub
            widgets={widgets}
            onFocus={focusWidget}
            onClose={closeWidget}
            onMinimize={minimizeWidget}
            onToggleMaximize={toggleMaximizeWidget}
            onResetLayout={resetWidget}
            onUpdateBounds={updateWidgetBounds}
            sessionId={sessionIdRef.current}
            activeCodeArtifact={activeCodeArtifact}
            codeArtifacts={codeArtifacts}
            onSelectCodeArtifact={setActiveCodeArtifact}
            researchReport={lastResearchReport}
            lastDocumentAnalysis={lastDocumentAnalysis}
            conversationSummary={conversationSummary}
            onRefreshSummary={() => setShowHistory(true)}
            activeProviderName={lastRouting?.activeProviderName || null}
            lastLatencyMs={lastLatencyMs}
            turnCount={conversationTurns.length}
            connectionState={effectiveConnectionState}
            intelligenceMode={intelligenceMode}
            gmailConnected={gmailState.connected}
            canReadCalendar={gmailState.canReadCalendar}
            canWriteCalendar={gmailState.canWriteCalendar}
            onConnectCalendar={() => void handleConnectGmailInline(true, true)}
            handTrackingState={handTrackingState}
            handCalibration={handCalibration}
            onUpdateHandCalibration={(patch) => {
              const updated = handTrackingService.updateCalibration(patch);
              setHandCalibration(updated);
            }}
            onStartHandControl={async () => {
              if (handVideoRef.current) {
                const res = await handTrackingService.start(handVideoRef.current);
                if (!res.ok && res.error) setNoticeMessage(res.error);
              }
            }}
            onStopHandControl={() => {
              handTrackingService.stop();
              setNoticeMessage('Hand tracking camera turned off.');
            }}
            onBindHandCanvas={(canvas) => handTrackingService.bindPreviewCanvas(canvas)}
            activeProjectId={activeProjectId}
            onChangeActiveProject={setActiveProjectId}
          />
        )}
      </Suspense>

      <video ref={handVideoRef} playsInline muted className="hidden" />

      {handTrackingState.active && handTrackingState.cursor && (
        <div
          aria-hidden="true"
          className={`pointer-events-none fixed z-[9999] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-transform duration-75 ${
            handTrackingState.pinchPressed
              ? 'w-5 h-5 border-amber-400 bg-amber-400/50 scale-75'
              : 'w-6 h-6 border-cyan-400 bg-cyan-400/25 scale-100'
          }`}
          style={{
            left: `${Math.max(2, Math.min(98, handTrackingState.cursor.x * 100))}%`,
            top: `${Math.max(2, Math.min(98, handTrackingState.cursor.y * 100))}%`,
          }}
        />
      )}

      {Object.values(widgets).some((w) => w.open && w.minimized) && (
        <div className="fixed bottom-4 left-4 z-40 flex flex-wrap items-center gap-2 max-w-[calc(100vw-2rem)]">
          {Object.values(widgets)
            .filter((w) => w.open && w.minimized)
            .map((win) => (
              <button
                key={win.id}
                type="button"
                onClick={() => restoreWidget(win.id)}
                className="h-9 px-3.5 rounded-full bg-white/95 dark:bg-[#0c1424]/95 border border-sky-500/40 dark:border-cyan-400/40 shadow-lg text-xs font-medium text-sky-700 dark:text-cyan-200 inline-flex items-center gap-2 hover:bg-sky-50 dark:hover:bg-cyan-500/15 transition-colors"
              >
                {win.id === 'email_workspace' ? (
                  <Mail className="w-3.5 h-3.5" />
                ) : (
                  <LayoutGrid className="w-3.5 h-3.5" />
                )}
                <span>{win.title}</span>
              </button>
            ))}
        </div>
      )}
      {/* Ctrl+K / Cmd+K Quick Command Palette */}
      {showCommandPalette && (
        <div
          onClick={() => setShowCommandPalette(false)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center pt-[10vh] px-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="JEE JARVIS Command Palette"
            className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#090f1d] border border-slate-200 dark:border-white/15 shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100"
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 dark:border-white/10">
              <Command className="w-4 h-4 text-sky-600 dark:text-cyan-400 shrink-0" />
              <input
                type="text"
                autoFocus
                value={commandPaletteQuery}
                onChange={(e) => setCommandPaletteQuery(e.target.value)}
                placeholder="Search 18 HUD widgets, Intelligence Modes, Personality Styles, or JEE tools..."
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowCommandPalette(false)}
                aria-label="Close command palette"
                className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-white/[0.08] text-slate-500 dark:text-slate-300"
              >
                ESC
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto p-2 space-y-1">
              {[
                {
                  id: 'widget:email_workspace',
                  group: 'HUD Widget',
                  label: 'Email Workspace',
                  hint: 'Compose & inspect Gmail',
                  run: () => {
                    setEmailWorkspaceTab(emailPreview ? 'compose' : gmailState.connected ? 'inbox' : 'compose');
                    openWidget('email_workspace');
                  },
                },
                ...JARVIS_WIDGET_CATALOG.map((w) => ({
                  id: `widget:${w.id}`,
                  group: 'HUD Widget',
                  label: w.label,
                  hint: w.description,
                  run: () => openWidget(w.id),
                })),
                ...Object.values(INTELLIGENCE_MODES).map((m) => ({
                  id: `mode:${m.id}`,
                  group: 'Intelligence Mode',
                  label: m.label,
                  hint: m.description,
                  run: () => {
                    setIntelligenceMode(m.id);
                    void memoryService.savePreferences({ intelligenceMode: m.id });
                    setNoticeMessage(`Intelligence Mode: ${m.label}`);
                  },
                })),
                ...Object.values(PERSONALITY_STYLE_CATALOG).map((p) => ({
                  id: `style:${p.id}`,
                  group: 'Personality Style',
                  label: p.label,
                  hint: p.description,
                  run: () => {
                    setPersonalityStyle(p.id);
                    void memoryService.savePreferences({ personalityStyle: p.id });
                    setNoticeMessage(`Personality Style: ${p.label}`);
                  },
                })),
                {
                  id: 'jee:practice',
                  group: 'JEE Study',
                  label: 'JEE Adaptive Practice',
                  hint: 'Launch Physics/Chemistry/Math practice overlay',
                  run: () => {
                    setPracticeConfig({});
                    setActiveOverlay('practice');
                  },
                },
                {
                  id: 'jee:pyq',
                  group: 'JEE Study',
                  label: 'JEE PYQ Explorer',
                  hint: 'Browse past year questions',
                  run: () => setActiveOverlay('pyq'),
                },
                {
                  id: 'jee:mock',
                  group: 'JEE Study',
                  label: 'JEE Timed Mock Test',
                  hint: 'Full simulated exam session',
                  run: () => setActiveOverlay('mock'),
                },
                {
                  id: 'action:settings',
                  group: 'System',
                  label: 'Account, Sync & Settings',
                  hint: 'Sign in, synced devices, voice & API routing',
                  run: () => setShowHub(true),
                },
                {
                  id: 'action:everywhere',
                  group: 'System',
                  label: everywhereVisible ? 'Hide Everywhere Floating Orb' : 'Show Everywhere Floating Orb',
                  hint: 'Toggle persistent floating Universal Command & Screen Assistant orb (Alt+J)',
                  run: () => {
                    const next = !everywhereVisible;
                    setEverywhereVisible(next);
                    try {
                      localStorage.setItem('jee_jarvis_everywhere_visible_v1', next ? '1' : '0');
                    } catch {
                      // ignore
                    }
                  },
                },
                {
                  id: 'action:history',
                  group: 'System',
                  label: 'Conversation History',
                  hint: 'Search & resume past sessions',
                  run: () => setShowHistory(true),
                },
              ]
                .filter((item) => {
                  const q = commandPaletteQuery.trim().toLowerCase();
                  if (!q) return true;
                  return `${item.label} ${item.hint} ${item.group}`.toLowerCase().includes(q);
                })
                .map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      item.run();
                      setShowCommandPalette(false);
                    }}
                    className="w-full px-3 py-2 rounded-xl text-left flex items-center justify-between gap-3 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-900 dark:text-white truncate">
                        {item.label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {item.hint}
                      </div>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-white/[0.06] text-slate-500 dark:text-cyan-200 shrink-0">
                      {item.group}
                    </span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        <EverywhereFloatingAssistant
          visible={everywhereVisible}
          onToggleVisible={(next) => {
            setEverywhereVisible(next);
            try {
              localStorage.setItem('jee_jarvis_everywhere_visible_v1', next ? '1' : '0');
            } catch {
              // ignore
            }
          }}
          sessionId={sessionIdRef.current}
          orbState={
            !isOnline || effectiveConnectionState === 'offline'
              ? 'offline'
              : voiceState === 'listening'
              ? 'listening'
              : voiceState === 'speaking'
              ? 'speaking'
              : isProcessing
              ? 'working'
              : 'idle'
          }
          activeProjectId={activeProjectId}
          onChangeActiveProject={setActiveProjectId}
          onOpenWidget={(wid) => openWidget(wid)}
          onTriggerMic={() => voiceController.handleOrbOrTapMic()}
        />
      </Suspense>

      <PWAInstallBanner isOffline={!isOnline || effectiveConnectionState === 'offline'} />
    </div>
  );
}
