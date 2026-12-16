import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Headphones,
  HelpCircle,
  Lightbulb,
  Loader2,
  Maximize2,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Send,
  Settings,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import farahMascotImg from '../assets/images/farah_mascot_guide_1797171061656.jpg';
import {
  AIOrchestrator,
  NO_ONLINE_RESPONDER_MESSAGE,
  useAiOrchestrator,
} from '../services/AIOrchestrator';
import {
  AiProviderError,
  getSafeAiFirstName,
  type OralQuestionResult,
} from '../services/aiService';
import { speechInputService, type SpeechMicState } from '../services/speechInputService';
import { speechQueue, type SpeechQueueState } from '../services/speechQueue';
import { voiceService } from '../services/voiceService';
import { LocalAiToggleControl, OnlineUnavailableNotice } from './LocalAiControls';
import {
  useAppStore,
  useAssistantPrefs,
  useVoicePrefs,
} from '../store/useAppStore';
import type {
  CurriculumLesson,
  CurriculumSubject,
  FarahActionMode,
  FarahChatMessage,
  MistakeRecord,
  StudentProfile,
} from '../types/curriculum';
import { MathText } from './MathText';

export interface FarahOpenEventDetail {
  mode?: FarahActionMode;
  prompt?: string;
  autoSubmit?: boolean;
  voiceMode?: boolean;
}

export function openFarahAssistant(detail?: FarahOpenEventDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<FarahOpenEventDetail>('farah-assistant:open', { detail }));
}

interface FarahAssistantProps {
  profile: StudentProfile;
  subject?: CurriculumSubject | null;
  lesson?: CurriculumLesson | null;
  cardTitle?: string;
  mistakes?: MistakeRecord[];
}

const MODE_TABS: Array<{ id: FarahActionMode; label: string }> = [
  { id: 'chat', label: 'اسأل فرح' },
  { id: 'oral_quiz', label: 'اختبرني شفهياً' },
  { id: 'feynman', label: 'اشرحه بكلماتك' },
  { id: 'mistakes', label: 'تحليل أخطائي' },
  { id: 'rapid_review', label: 'مراجعة دقيقتين' },
  { id: 'study_artifacts', label: 'ملخص وحيل' },
];

function createMsgId(): string {
  return `fm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function formatMicTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const FarahAssistant: React.FC<FarahAssistantProps> = ({
  profile,
  subject,
  lesson,
  cardTitle,
  mistakes = [],
}) => {
  const assistantPrefs = useAssistantPrefs();
  const voicePrefs = useVoicePrefs();
  const {
    farahChatsByKey,
    assistantUsageToday,
    appendFarahMessage,
    updateFarahMessage,
    clearFarahChat,
    addAssistantUsageSeconds,
    updateAssistantPrefs,
    addXp,
  } = useAppStore();

  const [isOpen, setIsOpen] = useState(false);
  const [voiceModeOpen, setVoiceModeOpen] = useState(false);
  const [mode, setMode] = useState<FarahActionMode>('chat');
  const [inputText, setInputText] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [micState, setMicState] = useState<SpeechMicState>('idle');
  const listening = micState === 'listening';
  const transcribing = micState === 'processing';
  const [micSeconds, setMicSeconds] = useState(0);
  const [interimText, setInterimText] = useState('');
  const [expandedReasonIds, setExpandedReasonIds] = useState<Record<string, boolean>>({});
  const [errorBanner, setErrorBanner] = useState<{
    message: string;
    diagnostic?: string;
    isInfo?: boolean;
    needsSettings?: boolean;
    permissionDenied?: boolean;
  } | null>(null);
  const [copiedDiag, setCopiedDiag] = useState(false);
  const orchestrator = useAiOrchestrator();
  const online = orchestrator.online;
  const [showMicConsent, setShowMicConsent] = useState(false);
  const [pendingMicVoiceMode, setPendingMicVoiceMode] = useState(false);
  const prefixBeforeSpeechRef = useRef('');
  const micCancelledRef = useRef(false);
  const autoSpeakReplies = assistantPrefs.autoSpeakReplies ?? true;

  // Floating FAB suppression, CTA avoidance & draggable coordinates
  const [suppressFabCount, setSuppressFabCount] = useState(0);
  const [avoidBottomCta, setAvoidBottomCta] = useState(false);
  const [fabPos, setFabPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  // Oral quiz & interactive exercise states
  const [activeOralQuestion, setActiveOralQuestion] = useState<OralQuestionResult | null>(null);
  const [askedQuestions, setAskedQuestions] = useState<string[]>([]);
  const [revealedExerciseAnswers, setRevealedExerciseAnswers] = useState<Record<string, boolean>>({});

  // Speech playback state
  const [queueState, setQueueState] = useState<SpeechQueueState>(() => speechQueue.getState());

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);

  const chatKey = `${profile.id}:${lesson?.id ?? 'general'}`;
  const messages = useMemo(
    () => farahChatsByKey?.[chatKey] ?? [],
    [farahChatsByKey, chatKey]
  );

  // Parental daily time limit check
  const todayStr = new Date().toISOString().slice(0, 10);
  const usedSecondsToday =
    assistantUsageToday?.date === todayStr ? assistantUsageToday.seconds : 0;
  const limitSeconds = Math.max(5, assistantPrefs.parentalDailyMinutesLimit) * 60;
  const parentalLimitReached =
    assistantPrefs.parentalModeEnabled && usedSecondsToday >= limitSeconds;
  const remainingMinutes = Math.max(0, Math.ceil((limitSeconds - usedSecondsToday) / 60));

  const safeFirstName = getSafeAiFirstName(profile, assistantPrefs.shareFirstNameWithAi);

  const clampFabCoords = useCallback(
    (x: number, y: number) => {
      if (typeof window === 'undefined') return { x, y };
      const size = 48;
      const isMobile = window.innerWidth < 768;
      const minX = 10;
      const maxX = Math.max(minX, window.innerWidth - size - 10);
      const minY = 64;
      const bottomGuard = isMobile
        ? avoidBottomCta
          ? 136
          : 78
        : avoidBottomCta
          ? 76
          : 20;
      const maxY = Math.max(minY, window.innerHeight - size - bottomGuard);
      return {
        x: Math.min(maxX, Math.max(minX, x)),
        y: Math.min(maxY, Math.max(minY, y)),
      };
    },
    [avoidBottomCta]
  );

  // Subscribe to speechQueue, FAB suppression/avoidance & auto-switch toast
  useEffect(() => {
    const onSuppress = (ev: Event) => {
      const flag = Boolean((ev as CustomEvent<boolean>).detail);
      setSuppressFabCount((c) => Math.max(0, c + (flag ? 1 : -1)));
    };
    const onAvoidBottom = (ev: Event) => {
      setAvoidBottomCta(Boolean((ev as CustomEvent<boolean>).detail));
    };
    const onModelSwitched = (ev: Event) => {
      const nextModel = (ev as CustomEvent<{ model?: string }>).detail?.model;
      if (nextModel) {
        setErrorBanner({
          message: `غيّرتُ النموذج تلقائياً إلى ${nextModel}`,
          isInfo: true,
        });
      }
    };

    window.addEventListener('farah-fab:suppress', onSuppress);
    window.addEventListener('farah-fab:avoid-bottom', onAvoidBottom);
    window.addEventListener('farah-ai:model-switched', onModelSwitched);
    const unsubQueue = speechQueue.subscribe(setQueueState);

    return () => {
      window.removeEventListener('farah-fab:suppress', onSuppress);
      window.removeEventListener('farah-fab:avoid-bottom', onAvoidBottom);
      window.removeEventListener('farah-ai:model-switched', onModelSwitched);
      unsubQueue();
    };
  }, []);

  // Re-clamp dragged FAB position whenever window resizes or bottom CTA guard updates
  useEffect(() => {
    if (!fabPos) return;
    setFabPos((prev) => (prev ? clampFabCoords(prev.x, prev.y) : null));
    const onResize = () => {
      setFabPos((prev) => (prev ? clampFabCoords(prev.x, prev.y) : null));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [avoidBottomCta, clampFabCoords, fabPos !== null]);

  // Track assistant usage time every 5s when assistant is open
  useEffect(() => {
    if (!isOpen && !voiceModeOpen) return;
    const id = window.setInterval(() => {
      addAssistantUsageSeconds(5);
    }, 5000);
    return () => window.clearInterval(id);
  }, [isOpen, voiceModeOpen, addAssistantUsageSeconds]);

  // Reset oral question when switching lesson
  useEffect(() => {
    setActiveOralQuestion(null);
    setAskedQuestions([]);
    setErrorBanner(null);
  }, [lesson?.id]);

  // Auto-scroll inside chat container only
  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages.length, streaming, mode]);

  // Live timer while microphone is listening
  useEffect(() => {
    if (micState !== 'listening') {
      setMicSeconds(0);
      return;
    }
    setMicSeconds(0);
    const id = window.setInterval(() => {
      setMicSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [micState]);

  // Stop speech & mic cleanly when assistant disabled, closed, navigated, backgrounded, or unmounted
  useEffect(() => {
    if (!assistantPrefs.enabled) {
      setIsOpen(false);
      setVoiceModeOpen(false);
      micCancelledRef.current = true;
      speechInputService.cancelListening();
      speechQueue.stop();
    }
  }, [assistantPrefs.enabled]);

  useEffect(() => {
    if (!isOpen && !voiceModeOpen) {
      micCancelledRef.current = true;
      speechInputService.cancelListening();
      setMicState('idle');
      setInterimText('');
    }
  }, [isOpen, voiceModeOpen]);

  useEffect(() => {
    const stopAllHardware = () => {
      micCancelledRef.current = true;
      speechInputService.cancelListening();
      speechQueue.stop();
      setMicState('idle');
      setInterimText('');
    };
    const onVisibility = () => {
      if (document.hidden) {
        stopAllHardware();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', stopAllHardware);
    window.addEventListener('farah-app:navigated', stopAllHardware);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', stopAllHardware);
      window.removeEventListener('farah-app:navigated', stopAllHardware);
      stopAllHardware();
    };
  }, []);

  const speakTextWithFarah = useCallback(
    (text: string, messageId?: string, opts?: { force?: boolean }) => {
      voiceService.unlockSpeechOnGesture();
      if (!text.trim() || voicePrefs.appMuted || voicePrefs.volume <= 0) return;
      if (!opts?.force && !autoSpeakReplies) return;
      void speechQueue.speakLongText(text, {
        messageId,
        voiceSource:
          orchestrator.aiMode === 'local_only' ? 'device' : assistantPrefs.voiceSource,
        rate: assistantPrefs.speechRate,
        volume: voicePrefs.volume,
        voiceURI: voicePrefs.voiceURI,
        muted: voicePrefs.appMuted,
      });
    },
    [
      autoSpeakReplies,
      orchestrator.aiMode,
      assistantPrefs.voiceSource,
      assistantPrefs.speechRate,
      voicePrefs.appMuted,
      voicePrefs.volume,
      voicePrefs.voiceURI,
    ]
  );

  const toggleAutoSpeakReplies = useCallback(() => {
    voiceService.unlockSpeechOnGesture();
    const next = !autoSpeakReplies;
    updateAssistantPrefs({ autoSpeakReplies: next });
    if (!next) {
      speechQueue.stop();
    }
  }, [autoSpeakReplies, updateAssistantPrefs]);

  const guardCanCallAi = useCallback((): boolean => {
    setErrorBanner(null);
    setCopiedDiag(false);
    if (parentalLimitReached) {
      setErrorBanner({
        message: 'انتهى وقت المساعدة الذكية لليوم وفق وضع الأهل! واصل مراجعتك في البطاقات والألعاب.',
      });
      return false;
    }
    if (orchestrator.activeSource === 'none') {
      setErrorBanner({
        message: NO_ONLINE_RESPONDER_MESSAGE,
        needsSettings: true,
      });
      return false;
    }
    return true;
  }, [orchestrator.activeSource, parentalLimitReached]);

  const runStreamTask = useCallback(
    async (
      userVisibleText: string,
      taskType: 'chat' | 'simplify' | 'artifacts' | 'rapid_review',
      targetMode: FarahActionMode,
      speakReply = true
    ) => {
      if (streaming || !guardCanCallAi()) return;

      const userMsg: FarahChatMessage = {
        id: createMsgId(),
        role: 'user',
        content: userVisibleText,
        mode: targetMode,
        createdAt: Date.now(),
      };
      const assistantMsgId = createMsgId();
      const placeholderAssistant: FarahChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        mode: targetMode,
        createdAt: Date.now() + 1,
      };

      appendFarahMessage(chatKey, userMsg);
      appendFarahMessage(chatKey, placeholderAssistant);
      setStreaming(true);

      const historyForApi = [...messages.slice(-5), userMsg].map((m) => ({
        role: m.role,
        content: m.content,
      }));

      streamAbortRef.current?.abort();
      const ctrl = new AbortController();
      streamAbortRef.current = ctrl;

      try {
        const res = await AIOrchestrator.streamChat(
          {
            channelKey: `farah_stream:${chatKey}`,
            profile,
            shareFirstNameWithAi: assistantPrefs.shareFirstNameWithAi,
            subject,
            lesson,
            cardTitle,
            taskType,
            messages: historyForApi,
          },
          {
            signal: ctrl.signal,
            onDelta: (fullSoFar) => {
              updateFarahMessage(chatKey, assistantMsgId, { content: fullSoFar });
            },
          }
        );

        updateFarahMessage(chatKey, assistantMsgId, {
          content: res.text,
          source: res.source === 'online' ? 'online' : 'local',
          modelUsed: res.modelUsed,
          localReasonCode: res.localReasonCode,
          localReason: res.localReason,
        });
        addXp(4, subject?.id, 1);
        if (speakReply) {
          speakTextWithFarah(res.text, assistantMsgId);
        }
      } catch (err) {
        if (AIOrchestrator.isStaleOrCancelledError(err)) {
          updateFarahMessage(chatKey, assistantMsgId, {
            content: 'تم إيقاف هذا الرد أو استبداله بطلب أحدث.',
          });
        } else {
          const msg =
            err instanceof Error ? err.message : 'تعذر الاتصال بالمساعدة فرح حالياً.';
          const diag = err instanceof AiProviderError ? err.diagnostic : undefined;
          const needsSettings = AIOrchestrator.needsSettingsFromError(err);
          updateFarahMessage(chatKey, assistantMsgId, {
            content: `عذراً، ${msg}`,
          });
          setErrorBanner({ message: msg, diagnostic: diag, needsSettings });
        }
      } finally {
        setStreaming(false);
        streamAbortRef.current = null;
      }
    },
    [
      streaming,
      guardCanCallAi,
      appendFarahMessage,
      chatKey,
      messages,
      profile,
      assistantPrefs.shareFirstNameWithAi,
      subject,
      lesson,
      cardTitle,
      updateFarahMessage,
      addXp,
      speakTextWithFarah,
    ]
  );

  const handleAskOralQuestion = useCallback(async () => {
    if (streaming || !guardCanCallAi()) return;
    if (!lesson) {
      setErrorBanner({ message: 'افتح درساً أولاً لتتمكن فرح من اختبارك شفهياً في محتواه.' });
      return;
    }

    setStreaming(true);
    try {
      const res = await AIOrchestrator.requestOralQuestion({
        profile,
        shareFirstNameWithAi: assistantPrefs.shareFirstNameWithAi,
        subject,
        lesson,
        askedQuestions,
      });
      const q = res.result;
      setActiveOralQuestion(q);
      setAskedQuestions((prev) => [...prev.slice(-6), q.question]);

      const msgId = createMsgId();
      const displayText = `${q.question}${q.hint ? `\n💡 تلميح: ${q.hint}` : ''}`;
      appendFarahMessage(chatKey, {
        id: msgId,
        role: 'assistant',
        content: displayText,
        mode: 'oral_quiz',
        createdAt: Date.now(),
        source: res.source === 'online' ? 'online' : 'local',
        modelUsed: res.modelUsed,
        localReasonCode: res.localReasonCode,
        localReason: res.localReason,
      });
      speakTextWithFarah(q.question, msgId);
    } catch (err) {
      if (!AIOrchestrator.isStaleOrCancelledError(err)) {
        setErrorBanner({
          message: err instanceof Error ? err.message : 'تعذر تحضير سؤال شفهي الآن.',
          diagnostic: err instanceof AiProviderError ? err.diagnostic : undefined,
          needsSettings: AIOrchestrator.needsSettingsFromError(err),
        });
      }
    } finally {
      setStreaming(false);
    }
  }, [
    streaming,
    guardCanCallAi,
    lesson,
    profile,
    assistantPrefs.shareFirstNameWithAi,
    subject,
    askedQuestions,
    appendFarahMessage,
    chatKey,
    speakTextWithFarah,
  ]);

  const handleAnalyzeMistakes = useCallback(async () => {
    if (streaming || !guardCanCallAi()) return;
    if (mistakes.length === 0) {
      const msgId = createMsgId();
      const emptyMsg = safeFirstName
        ? `رائع يا ${safeFirstName}! سجل أخطائك نظيف تماماً الآن، واصل حل التمارين والألعاب.`
        : 'سجل أخطائك نظيف تماماً الآن! واصل حل التمارين والألعاب.';
      appendFarahMessage(chatKey, {
        id: msgId,
        role: 'assistant',
        content: emptyMsg,
        mode: 'mistakes',
        createdAt: Date.now(),
        source: 'local',
        localReason: 'لا توجد أخطاء مسجلة للتحليل',
      });
      speakTextWithFarah(emptyMsg, msgId);
      return;
    }

    setStreaming(true);
    appendFarahMessage(chatKey, {
      id: createMsgId(),
      role: 'user',
      content: `حلّلي أخطائي (${mistakes.length}) واقترحي خطة مراجعة قصيرة.`,
      mode: 'mistakes',
      createdAt: Date.now(),
    });

    try {
      const res = await AIOrchestrator.analyzeMistakes({
        profile,
        shareFirstNameWithAi: assistantPrefs.shareFirstNameWithAi,
        subjectName: subject?.name,
        lessonTitle: lesson?.title,
        mistakes,
      });
      const plan = res.result;
      const msgId = createMsgId();
      appendFarahMessage(chatKey, {
        id: msgId,
        role: 'assistant',
        content: plan.summary,
        mode: 'mistakes',
        createdAt: Date.now() + 1,
        mistakePlan: plan,
        source: res.source === 'online' ? 'online' : 'local',
        modelUsed: res.modelUsed,
        localReasonCode: res.localReasonCode,
        localReason: res.localReason,
      });
      speakTextWithFarah(`${plan.summary}. ${plan.encouragement}`, msgId);
    } catch (err) {
      if (!AIOrchestrator.isStaleOrCancelledError(err)) {
        setErrorBanner({
          message: err instanceof Error ? err.message : 'تعذر تحليل الأخطاء حالياً.',
          diagnostic: err instanceof AiProviderError ? err.diagnostic : undefined,
          needsSettings: AIOrchestrator.needsSettingsFromError(err),
        });
      }
    } finally {
      setStreaming(false);
    }
  }, [
    streaming,
    guardCanCallAi,
    mistakes,
    safeFirstName,
    appendFarahMessage,
    chatKey,
    speakTextWithFarah,
    profile,
    assistantPrefs.shareFirstNameWithAi,
    subject?.name,
    lesson?.title,
  ]);

  const handleSubmitStudentInput = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || streaming) return;
      voiceService.unlockSpeechOnGesture();
      setInputText('');

      if ((mode === 'oral_quiz' || mode === 'feynman') && lesson) {
        if (!guardCanCallAi()) return;
        const userMsg: FarahChatMessage = {
          id: createMsgId(),
          role: 'user',
          content: text,
          mode,
          createdAt: Date.now(),
        };
        appendFarahMessage(chatKey, userMsg);
        setStreaming(true);
        try {
          const res = await AIOrchestrator.evaluateOralAnswer({
            profile,
            shareFirstNameWithAi: assistantPrefs.shareFirstNameWithAi,
            subject,
            lesson,
            question: activeOralQuestion?.question,
            expectedKeyPoints: activeOralQuestion?.expectedKeyPoints,
            studentAnswer: text,
            mode,
          });
          const evalRes = res.result;

          const msgId = createMsgId();
          appendFarahMessage(chatKey, {
            id: msgId,
            role: 'assistant',
            content: evalRes.encouragement,
            mode,
            createdAt: Date.now() + 1,
            oralEval: evalRes,
            source: res.source === 'online' ? 'online' : 'local',
            modelUsed: res.modelUsed,
            localReasonCode: res.localReasonCode,
            localReason: res.localReason,
          });
          if (evalRes.score >= 6) {
            addXp(8, subject?.id, 1);
          } else {
            addXp(3, subject?.id, 1);
          }

          const spokenSummary = [
            `نتيجتك ${evalRes.score} من 10.`,
            evalRes.whatWasRight[0] ? `أصبت في: ${evalRes.whatWasRight[0]}.` : '',
            evalRes.whatToFix[0] ? `نقطة للتحسين: ${evalRes.whatToFix[0]}.` : '',
            evalRes.encouragement,
          ]
            .filter(Boolean)
            .join(' ');
          speakTextWithFarah(spokenSummary, msgId);
          if (mode === 'oral_quiz') {
            setActiveOralQuestion(null);
          }
        } catch (err) {
          if (!AIOrchestrator.isStaleOrCancelledError(err)) {
            setErrorBanner({
              message: err instanceof Error ? err.message : 'تعذر تقييم إجابتك حالياً.',
              diagnostic: err instanceof AiProviderError ? err.diagnostic : undefined,
              needsSettings: AIOrchestrator.needsSettingsFromError(err),
            });
          }
        } finally {
          setStreaming(false);
        }
        return;
      }

      const taskType =
        mode === 'rapid_review'
          ? 'rapid_review'
          : mode === 'study_artifacts'
            ? 'artifacts'
            : 'chat';
      await runStreamTask(text, taskType, mode, true);
    },
    [
      streaming,
      mode,
      lesson,
      guardCanCallAi,
      appendFarahMessage,
      chatKey,
      profile,
      assistantPrefs.shareFirstNameWithAi,
      subject,
      activeOralQuestion?.question,
      activeOralQuestion?.expectedKeyPoints,
      addXp,
      speakTextWithFarah,
      runStreamTask,
    ]
  );

  // Global custom event listener so LessonStudio & SmartMistakeReviewPage can trigger Farah directly
  useEffect(() => {
    const onOpenEvent = (ev: Event) => {
      if (!assistantPrefs.enabled) return;
      const custom = ev as CustomEvent<FarahOpenEventDetail | undefined>;
      const detail = custom.detail ?? {};
      setIsOpen(true);
      if (detail.voiceMode) setVoiceModeOpen(true);
      if (detail.mode) setMode(detail.mode);
      if (detail.prompt) {
        if (detail.autoSubmit) {
          const targetMode = detail.mode ?? 'chat';
          const task =
            targetMode === 'rapid_review'
              ? 'rapid_review'
              : targetMode === 'study_artifacts'
                ? 'artifacts'
                : detail.prompt.includes('أبسط') || detail.prompt.includes('يومي')
                  ? 'simplify'
                  : 'chat';
          void runStreamTask(detail.prompt, task, targetMode, true);
        } else {
          setInputText(detail.prompt);
        }
      } else if (detail.mode === 'mistakes') {
        void handleAnalyzeMistakes();
      }
    };

    window.addEventListener('farah-assistant:open', onOpenEvent);
    return () => window.removeEventListener('farah-assistant:open', onOpenEvent);
  }, [assistantPrefs.enabled, handleAnalyzeMistakes, runStreamTask]);

  const handleCancelMic = useCallback(() => {
    micCancelledRef.current = true;
    speechInputService.cancelListening();
    setMicState('idle');
    setInterimText('');
    setInputText(prefixBeforeSpeechRef.current);
  }, []);

  const actuallyStartMic = useCallback(
    (autoSubmitVoice: boolean) => {
      if (!assistantPrefs.micEnabled) {
        setErrorBanner({ message: 'تم إيقاف الميكروفون من إعدادات الحساب؛ يمكنك الكتابة مباشرة.' });
        return;
      }
      if (micState === 'listening') {
        speechInputService.stopListening();
        return;
      }
      if (micState === 'processing') {
        return;
      }

      voiceService.unlockSpeechOnGesture();
      speechInputService.stopAllFarahSpeechBeforeMic();
      micCancelledRef.current = false;
      prefixBeforeSpeechRef.current = inputText.trim();
      setErrorBanner(null);
      setInterimText('');
      setMicSeconds(0);
      setMicState('listening');

      void speechInputService.startListening({
        language: subject?.language ?? 'ar',
        silenceTimeoutMs: 3000,
        maxDurationMs: 60000,
        onStateChange: (nextState) => {
          setMicState(nextState);
        },
        onInterim: (partial) => {
          if (micCancelledRef.current) return;
          setInterimText(partial);
          const prefix = prefixBeforeSpeechRef.current;
          setInputText(prefix ? `${prefix} ${partial}` : partial);
        },
        onFinal: (finalText) => {
          if (micCancelledRef.current) return;
          setInterimText('');
          const prefix = prefixBeforeSpeechRef.current;
          const combined = prefix ? `${prefix} ${finalText}`.trim() : finalText.trim();
          if (!combined) return;
          if (autoSubmitVoice || voiceModeOpen) {
            void handleSubmitStudentInput(combined);
          } else {
            // عند الإيقاف من زر الميكروفون في الشات: أرسل النص مباشرة إذا التقطناه
            void handleSubmitStudentInput(combined);
          }
        },
        onError: (msg, permDenied) => {
          if (micCancelledRef.current) return;
          setErrorBanner({ message: msg, permissionDenied: permDenied });
          if (permDenied) {
            setInterimText('');
          }
        },
        onEnd: () => {
          setMicState('idle');
          setInterimText('');
        },
      });
    },
    [
      assistantPrefs.micEnabled,
      micState,
      inputText,
      subject?.language,
      voiceModeOpen,
      handleSubmitStudentInput,
    ]
  );

  const handleMicPress = (autoSubmitVoice: boolean) => {
    voiceService.unlockSpeechOnGesture();
    if (!assistantPrefs.micEnabled) {
      setErrorBanner({ message: 'الميكروفون مغلق في الإعدادات. فعّله من إعدادات الحساب أو اكتب سؤالك.' });
      return;
    }
    if (micState === 'listening') {
      speechInputService.stopListening();
      return;
    }
    if (micState === 'processing') {
      return;
    }
    speechInputService.stopAllFarahSpeechBeforeMic();

    if (!speechInputService.hasMicConsentAccepted()) {
      setPendingMicVoiceMode(autoSubmitVoice);
      setShowMicConsent(true);
      return;
    }
    actuallyStartMic(autoSubmitVoice);
  };

  if (!assistantPrefs.enabled) {
    return null;
  }

  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === 'assistant');
  const voiceState: 'speaking' | 'listening' | 'thinking' | 'idle' = listening || transcribing
    ? 'listening'
    : streaming
      ? 'thinking'
      : queueState.status === 'playing'
        ? 'speaking'
        : 'idle';

  const showFab = !isOpen && !voiceModeOpen && !showMicConsent && suppressFabCount === 0;

  return (
    <>
      {/* =====================================================================
       * Compact 46px Draggable Circular Farah Portrait Button
       * ===================================================================*/}
      {showFab && (
        <button
          type="button"
          onPointerDown={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            dragRef.current = {
              active: true,
              moved: false,
              startX: e.clientX,
              startY: e.clientY,
              origX: fabPos ? fabPos.x : rect.left,
              origY: fabPos ? fabPos.y : rect.top,
            };
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore
            }
          }}
          onPointerMove={(e) => {
            if (!dragRef.current.active) return;
            const dx = e.clientX - dragRef.current.startX;
            const dy = e.clientY - dragRef.current.startY;
            if (!dragRef.current.moved && Math.hypot(dx, dy) > 6) {
              dragRef.current.moved = true;
            }
            if (dragRef.current.moved) {
              setFabPos(clampFabCoords(dragRef.current.origX + dx, dragRef.current.origY + dy));
            }
          }}
          onPointerUp={() => {
            const wasMoved = dragRef.current.moved;
            dragRef.current.active = false;
            if (!wasMoved) {
              setIsOpen(true);
            }
          }}
          onPointerCancel={() => {
            dragRef.current.active = false;
          }}
          aria-label="افتح المساعدة الذكية فرح (اسحب لتحريك الموقع)"
          title="اسأل فرح — يمكنك سحب الزر لأي مكان"
          style={
            fabPos
              ? { left: `${fabPos.x}px`, top: `${fabPos.y}px`, right: 'auto', bottom: 'auto' }
              : undefined
          }
          className={`fixed z-40 touch-none select-none cursor-grab active:cursor-grabbing group flex items-center rounded-full p-[2px] bg-gradient-to-br from-emerald-400 via-sky-500 to-amber-400 shadow-lg hover:scale-105 active:scale-95 transition-transform ${
            fabPos
              ? ''
              : avoidBottomCta
                ? 'left-4 bottom-[132px] md:bottom-20'
                : 'left-4 bottom-20 md:bottom-6'
          }`}
        >
          <div className="relative w-11 h-11 rounded-full overflow-hidden bg-white dark:bg-slate-900 border-[1.5px] border-white dark:border-slate-900">
            <img
              src={farahMascotImg}
              alt="فرح المساعدة الذكية"
              referrerPolicy="no-referrer"
              draggable={false}
              className="w-full h-full object-cover pointer-events-none"
            />
          </div>
          {queueState.status === 'playing' && (
            <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow">
              <Volume2 className="w-3 h-3" />
            </span>
          )}
        </button>
      )}

      {/* =====================================================================
       * 70%-Height Bottom Sheet Drawer with Colorful Gradient Border
       * ===================================================================*/}
      <AnimatePresence>
        {isOpen && !voiceModeOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            dir="rtl"
            className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-end justify-center p-0 sm:p-4"
            onClick={() => {
              handleCancelMic();
              speechQueue.stop();
              setIsOpen(false);
            }}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-xl h-[70dvh] rounded-t-[28px] sm:rounded-[28px] p-[2.5px] bg-gradient-to-br from-emerald-400 via-sky-500 to-amber-400 shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="w-full h-full rounded-t-[26px] sm:rounded-[26px] bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
                {/* Drawer Header */}
                <div className="shrink-0 px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/85 dark:bg-slate-900">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={farahMascotImg}
                      alt="فرح"
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-full object-cover border-2 border-emerald-400 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h2 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                          فرح — معلمتك الذكية
                        </h2>
                        {assistantPrefs.parentalModeEnabled && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 text-[10px] font-extrabold shrink-0 tabular-nums">
                            <Clock className="w-3 h-3" />
                            {remainingMinutes} د
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                        {lesson ? `${subject?.name ? `${subject.name} · ` : ''}${lesson.title}` : 'مراجعة عامة'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <LocalAiToggleControl variant="inline" showBadge hideBadgeOnXs />

                    <button
                      type="button"
                      onClick={toggleAutoSpeakReplies}
                      aria-label={autoSpeakReplies ? 'إيقاف القراءة التلقائية للردود' : 'تفعيل القراءة التلقائية للردود'}
                      title={autoSpeakReplies ? 'السماعة مفعّلة (تقرأ الردود تلقائياً)' : 'السماعة صامتة (اضغط لتشغيل الصوت التلقائي)'}
                      className={`w-8 h-8 rounded-xl border flex items-center justify-center transition-colors ${
                        autoSpeakReplies && !voicePrefs.appMuted
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      {autoSpeakReplies && !voicePrefs.appMuted ? (
                        <Volume2 className="w-4 h-4" />
                      ) : (
                        <VolumeX className="w-4 h-4" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        voiceService.unlockSpeechOnGesture();
                        setVoiceModeOpen(true);
                      }}
                      title="وضع المحادثة الصوتية بملء الشاشة"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold min-h-[34px]"
                    >
                      <Headphones className="w-3.5 h-3.5" />
                      <span className="hidden xs:inline">صوتي</span>
                      <Maximize2 className="w-3 h-3" />
                    </button>

                    {messages.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          AIOrchestrator.stopAllSpeech();
                          clearFarahChat(chatKey);
                          setActiveOralQuestion(null);
                        }}
                        aria-label="مسح محادثة هذا الدرس"
                        title="مسح محادثة هذا الدرس"
                        className="w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        handleCancelMic();
                        speechQueue.stop();
                        setIsOpen(false);
                      }}
                      aria-label="إغلاق نافذة فرح"
                      className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Mode Tabs */}
                <div className="shrink-0 px-3 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {MODE_TABS.map((t) => {
                    const active = mode === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setMode(t.id);
                          setErrorBanner(null);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 min-h-[34px] transition-colors ${
                          active
                            ? 'bg-gradient-to-l from-emerald-600 to-sky-600 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>

                {/* Offline / No-Online-Responder / Parental / Error Banners */}
                {orchestrator.activeSource === 'none' && (
                  <div className="shrink-0 mx-3 mt-2">
                    <OnlineUnavailableNotice
                      onOpenSettings={() => {
                        setVoiceModeOpen(false);
                        setIsOpen(false);
                      }}
                    />
                  </div>
                )}

                {!online && orchestrator.activeSource === 'local' && (
                  <div className="shrink-0 mx-3 mt-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 px-3 py-2 flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                    <WifiOff className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>بدون إنترنت — فرح ترد محلياً من محتوى الدرس والدروس والألعاب شغالة.</span>
                  </div>
                )}

                {parentalLimitReached && (
                  <div className="shrink-0 mx-3 mt-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 px-3 py-2 flex items-center gap-2 text-xs font-bold text-rose-900 dark:text-rose-200">
                    <ShieldAlert className="w-4 h-4 shrink-0 text-rose-600" />
                    <span>انتهى حد الاستخدام اليومي لوضع الأهل ({assistantPrefs.parentalDailyMinutesLimit} دقيقة). واصل في البطاقات والألعاب!</span>
                  </div>
                )}

                {errorBanner && orchestrator.activeSource !== 'none' && !parentalLimitReached && (
                  <div
                    className={`shrink-0 mx-3 mt-2 rounded-xl border px-3 py-2 space-y-1.5 text-xs font-bold ${
                      errorBanner.isInfo
                        ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-100'
                        : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {errorBanner.isInfo ? (
                          <Sparkles className="w-4 h-4 shrink-0 text-sky-600" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                        )}
                        <span className="truncate">{errorBanner.message}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setErrorBanner(null)}
                        className={errorBanner.isInfo ? 'text-sky-600 shrink-0' : 'text-rose-600 shrink-0'}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {(errorBanner.needsSettings || errorBanner.permissionDenied) && (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {errorBanner.needsSettings && (
                          <button
                            type="button"
                            onClick={() => {
                              setVoiceModeOpen(false);
                              setIsOpen(false);
                              AIOrchestrator.openSettingsForApiKey();
                            }}
                            className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-extrabold"
                          >
                            فتح إعدادات API
                          </button>
                        )}
                        {errorBanner.permissionDenied && (
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await speechInputService.requestMicPermissionAgain();
                              if (ok) {
                                setErrorBanner(null);
                                actuallyStartMic(false);
                              } else {
                                setErrorBanner({
                                  message:
                                    'افتح إعدادات الهاتف ← التطبيقات ← تعلّم مع فرح ← الأذونات ← فعّل الميكروفون.',
                                  permissionDenied: true,
                                });
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-extrabold"
                          >
                            <Settings className="w-3 h-3" />
                            <span>طلب إذن الميكروفون</span>
                          </button>
                        )}
                      </div>
                    )}

                    {errorBanner.diagnostic && (
                      <div
                        dir="ltr"
                        className="flex items-center justify-between gap-2 rounded-lg bg-white/80 dark:bg-slate-950/60 border border-rose-200/80 dark:border-rose-900 px-2 py-1 text-[10px] font-mono font-normal text-slate-700 dark:text-slate-300"
                      >
                        <span className="truncate select-all">{errorBanner.diagnostic}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(errorBanner.diagnostic!);
                              setCopiedDiag(true);
                              window.setTimeout(() => setCopiedDiag(false), 1800);
                            } catch {
                              // Ignore
                            }
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-sans text-[10px] font-bold shrink-0"
                        >
                          {copiedDiag ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedDiag ? 'تم' : 'نسخ'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Missing Arabic TTS Notice */}
                {queueState.missingArabicVoice && (
                  <div className="shrink-0 mx-3 mt-2 rounded-xl bg-amber-50 dark:bg-amber-950/45 border border-amber-300 dark:border-amber-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-amber-900 dark:text-amber-100">
                    <span>لتسمع النطق العربي، ثبّت حزمة اللغة العربية في محرك تحويل النص إلى كلام على جهازك.</span>
                    {voiceService.isNativePlatform() && (
                      <button
                        type="button"
                        onClick={() => void voiceService.openDeviceTtsSettings()}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-extrabold shrink-0"
                      >
                        إعدادات النطق
                      </button>
                    )}
                  </div>
                )}

                {/* Speech Queue Playback Bar ("يتكلم الآن" + ■ إيقاف النطق) */}
                {queueState.status !== 'idle' && (
                  <div className="shrink-0 mx-3 mt-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping shrink-0" />
                      <Volume2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="font-extrabold text-emerald-900 dark:text-emerald-100 truncate tabular-nums">
                        {queueState.status === 'playing' ? 'يتكلم الآن' : 'متوقف مؤقتاً'} ({queueState.currentIndex + 1}/{queueState.sentences.length})
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/85 dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shrink-0">
                        {queueState.fellBackToDevice
                          ? 'تم استعمال صوت الجهاز'
                          : queueState.usingCloudTts
                            ? 'صوت فرح الذكي'
                            : 'صوت الجهاز'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          queueState.status === 'playing' ? speechQueue.pause() : speechQueue.resume()
                        }
                        aria-label={queueState.status === 'playing' ? 'إيقاف مؤقت' : 'استئناف'}
                        className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-700 flex items-center justify-center text-emerald-700 dark:text-emerald-300"
                      >
                        {queueState.status === 'playing' ? (
                          <Pause className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => speechQueue.repeatCurrent()}
                        aria-label="إعادة الجملة"
                        title="إعادة الجملة"
                        className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-700 flex items-center justify-center text-emerald-700 dark:text-emerald-300"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => speechQueue.skipNext()}
                        aria-label="الجملة التالية"
                        title="الجملة التالية"
                        className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-700 flex items-center justify-center text-emerald-700 dark:text-emerald-300"
                      >
                        <SkipForward className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const next =
                            assistantPrefs.speechRate >= 1.1
                              ? 0.85
                              : Number((assistantPrefs.speechRate + 0.1).toFixed(2));
                          updateAssistantPrefs({ speechRate: next });
                          speechQueue.updateRate(next);
                        }}
                        className="px-2 h-7 rounded-lg bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-700 text-[11px] font-extrabold tabular-nums text-emerald-800 dark:text-emerald-200"
                      >
                        {assistantPrefs.speechRate.toFixed(2)}x
                      </button>

                      <button
                        type="button"
                        onClick={() => speechQueue.stop()}
                        aria-label="إيقاف النطق"
                        className="inline-flex items-center gap-1 px-2 h-7 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold"
                      >
                        <Square className="w-2.5 h-2.5 fill-current" />
                        <span>إيقاف النطق</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Scrollable Chat Container ONLY */}
                <div
                  ref={chatScrollRef}
                  className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3"
                >
                  {messages.length === 0 && (
                    <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 p-4 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <img
                          src={farahMascotImg}
                          alt="فرح"
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-xl object-cover shrink-0"
                        />
                        <div className="text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                          <p className="font-extrabold text-emerald-700 dark:text-emerald-300 mb-1">
                            {safeFirstName ? `مرحباً يا ${safeFirstName}! أنا فرح.` : 'مرحباً! أنا فرح، معلمتك الذكية.'}
                          </p>
                          <p>
                            {lesson
                              ? `أساعدك الآن في درس «${lesson.title}» اعتماداً على كتابك المدرسي. اسألني أي سؤال أو اختر طريقة مراجعة سريعاً:`
                              : 'افتح أي درس أو اطلب مني تحليل أخطائك أو شرح فكرة في منهاجك.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={streaming || parentalLimitReached || orchestrator.activeSource === 'none'}
                          onClick={() =>
                            void runStreamTask(
                              'اشرح لي هذه الفكرة بطريقة أبسط وبمثال من الحياة اليومية الجزائرية.',
                              'simplify',
                              'chat',
                              true
                            )
                          }
                          className="px-3 py-1.5 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 text-xs font-extrabold disabled:opacity-45"
                        >
                          اشرح أبسط بمثال جزائري
                        </button>
                        <button
                          type="button"
                          disabled={streaming || parentalLimitReached || orchestrator.activeSource === 'none' || !lesson}
                          onClick={() => {
                            setMode('oral_quiz');
                            void handleAskOralQuestion();
                          }}
                          className="px-3 py-1.5 rounded-xl bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 text-xs font-extrabold disabled:opacity-45"
                        >
                          اختبرني شفهياً
                        </button>
                        <button
                          type="button"
                          disabled={streaming || parentalLimitReached || orchestrator.activeSource === 'none'}
                          onClick={() =>
                            void runStreamTask(
                              'أنشئ لي ملخصاً سريعاً مع حيلة حفظ ذكية وبطاقتي مراجعة من هذا الدرس.',
                              'artifacts',
                              'study_artifacts',
                              true
                            )
                          }
                          className="px-3 py-1.5 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 text-xs font-extrabold disabled:opacity-45"
                        >
                          لخّص وحيلة حفظ
                        </button>
                        <button
                          type="button"
                          disabled={streaming || parentalLimitReached || orchestrator.activeSource === 'none'}
                          onClick={() => {
                            setMode('rapid_review');
                            void runStreamTask(
                              'قدّم لي مراجعة صوتية مركزة قبل الامتحان لأهم نقاط هذا الدرس في دقيقتين.',
                              'rapid_review',
                              'rapid_review',
                              true
                            );
                          }}
                          className="px-3 py-1.5 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200 text-xs font-extrabold disabled:opacity-45"
                        >
                          مراجعة دقيقتين للامتحان
                        </button>
                      </div>
                    </div>
                  )}

                  {messages.map((m) => {
                    const isUser = m.role === 'user';
                    const isSpeakingThis =
                      queueState.activeMessageId === m.id && queueState.status !== 'idle';

                    return (
                      <div
                        key={m.id}
                        className={`flex ${isUser ? 'justify-start' : 'justify-end'}`}
                      >
                        <div
                          className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed space-y-2 ${
                            isUser
                              ? 'bg-emerald-600 text-white rounded-tr-sm font-semibold'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-tl-sm border border-slate-200/80 dark:border-slate-700'
                          }`}
                        >
                          {m.content ? (
                            <div className="whitespace-pre-line">
                              <MathText text={m.content} />
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5 text-slate-500">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>فرح تفكر...</span>
                            </div>
                          )}

                          {/* Structured Oral Quiz / Feynman Evaluation */}
                          {m.oralEval && (
                            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-3 space-y-2 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1 font-extrabold text-emerald-700 dark:text-emerald-300">
                                  <Award className="w-4 h-4" />
                                  التقييم
                                </span>
                                <span className="px-2 py-0.5 rounded-lg bg-emerald-600 text-white font-extrabold tabular-nums">
                                  {m.oralEval.score}/10
                                </span>
                              </div>
                              {m.oralEval.whatWasRight.length > 0 && (
                                <div className="space-y-1 text-emerald-800 dark:text-emerald-200">
                                  <p className="font-extrabold">ما أصبت فيه:</p>
                                  {m.oralEval.whatWasRight.map((item, idx) => (
                                    <p key={idx} className="flex items-start gap-1">
                                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                      <span>{item}</span>
                                    </p>
                                  ))}
                                </div>
                              )}
                              {m.oralEval.whatToFix.length > 0 && (
                                <div className="space-y-1 text-amber-800 dark:text-amber-200">
                                  <p className="font-extrabold">نقاط للتحسين:</p>
                                  {m.oralEval.whatToFix.map((item, idx) => (
                                    <p key={idx} className="flex items-start gap-1">
                                      <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                      <span>{item}</span>
                                    </p>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Structured Mistake Analysis & Mini Study Plan */}
                          {m.mistakePlan && (
                            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-3 space-y-2.5 text-xs">
                              {m.mistakePlan.studyPlan.length > 0 && (
                                <div className="space-y-1">
                                  <p className="font-extrabold text-sky-700 dark:text-sky-300">
                                    خطة المراجعة السريعة:
                                  </p>
                                  {m.mistakePlan.studyPlan.map((step, i) => (
                                    <p key={i} className="font-semibold">
                                      {i + 1}. {step}
                                    </p>
                                  ))}
                                </div>
                              )}
                              {m.mistakePlan.focusedExercises.length > 0 && (
                                <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                                  <p className="font-extrabold text-emerald-700 dark:text-emerald-300">
                                    تمارين مركزة:
                                  </p>
                                  {m.mistakePlan.focusedExercises.map((ex, i) => {
                                    const exKey = `${m.id}_${i}`;
                                    const shown = Boolean(revealedExerciseAnswers[exKey]);
                                    return (
                                      <div
                                        key={exKey}
                                        className="rounded-lg bg-slate-50 dark:bg-slate-800 p-2 space-y-1"
                                      >
                                        <p className="font-bold">{ex.question}</p>
                                        {ex.hint && (
                                          <p className="text-[11px] text-slate-500">تلميح: {ex.hint}</p>
                                        )}
                                        {shown && (
                                          <p className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                                            الحل: {ex.answer}
                                          </p>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setRevealedExerciseAnswers((p) => ({
                                              ...p,
                                              [exKey]: !shown,
                                            }))
                                          }
                                          className="text-[11px] font-extrabold text-sky-600 dark:text-sky-400"
                                        >
                                          {shown ? 'إخفاء الحل' : 'أظهر الحل'}
                                        </button>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                              {m.mistakePlan.encouragement && (
                                <p className="font-bold text-emerald-700 dark:text-emerald-300">
                                  {m.mistakePlan.encouragement}
                                </p>
                              )}
                            </div>
                          )}

                          {/* Source Badge + Expandable Fallback Reason + Speaking Indicator on Assistant Message */}
                          {!isUser && m.content && (
                            <div className="pt-1 space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                {/* Source Badge: Online (model) vs Local (clickable reason) */}
                                <div className="flex items-center gap-1.5">
                                  {m.source === 'online' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-[10px] font-extrabold text-sky-800 dark:text-sky-200">
                                      🌐 متصل{m.modelUsed ? ` (${m.modelUsed})` : ''}
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedReasonIds((prev) => ({
                                          ...prev,
                                          [m.id]: !prev[m.id],
                                        }))
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[10px] font-extrabold text-amber-800 dark:text-amber-200"
                                      title="اضغط لمعرفة سبب استخدام الوضع المحلي"
                                    >
                                      <span>📱 محلي</span>
                                      <ChevronDown
                                        className={`w-3 h-3 transition-transform ${
                                          expandedReasonIds[m.id] ? 'rotate-180' : ''
                                        }`}
                                      />
                                    </button>
                                  )}
                                </div>

                                {/* Listen / Speaking Now Stop Button */}
                                <div className="flex items-center gap-1.5">
                                  {isSpeakingThis ? (
                                    <>
                                      <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">
                                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                                        يتكلم الآن
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => speechQueue.stop()}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[11px] font-extrabold"
                                      >
                                        <Square className="w-2.5 h-2.5 fill-current" />
                                        <span>إيقاف النطق</span>
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => speakTextWithFarah(m.content, m.id, { force: true })}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-emerald-700 dark:text-emerald-300"
                                    >
                                      <Volume2 className="w-3 h-3" />
                                      <span>استمع</span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              {m.source !== 'online' && expandedReasonIds[m.id] && (
                                <p className="text-[10px] font-bold text-amber-800 dark:text-amber-200 bg-amber-50/75 dark:bg-amber-950/35 rounded-lg px-2 py-1 border border-amber-200/70 dark:border-amber-800/60">
                                  السبب: {m.localReason || 'لا يوجد مفتاح API مفعّل أو تم اختيار الوضع المحلي'}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Contextual Mode Action Bar */}
                {mode !== 'chat' && (
                  <div className="shrink-0 px-3 py-2 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
                    {mode === 'oral_quiz' && (
                      <button
                        type="button"
                        disabled={streaming || parentalLimitReached || orchestrator.activeSource === 'none' || !lesson}
                        onClick={() => void handleAskOralQuestion()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 text-white text-xs font-extrabold disabled:opacity-45"
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                        <span>{activeOralQuestion ? 'سؤال شفهي آخر' : 'اطرحي سؤالاً شفهياً'}</span>
                      </button>
                    )}

                    {mode === 'feynman' && (
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>اشرح فكرة الدرس بكلماتك بالصوت أو الكتابة وستقيّم فرح فهمك فوراً.</span>
                      </span>
                    )}

                    {mode === 'mistakes' && (
                      <button
                        type="button"
                        disabled={streaming || parentalLimitReached || orchestrator.activeSource === 'none'}
                        onClick={() => void handleAnalyzeMistakes()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-extrabold disabled:opacity-45"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>حلّلي أخطائي ({mistakes.length})</span>
                      </button>
                    )}

                    {mode === 'rapid_review' && (
                      <button
                        type="button"
                        disabled={streaming || parentalLimitReached || orchestrator.activeSource === 'none'}
                        onClick={() =>
                          void runStreamTask(
                            'اقرئي لي مراجعة صوتية مركزة وسريعة لأهم نقاط هذا الدرس قبل الامتحان (خلال دقيقتين).',
                            'rapid_review',
                            'rapid_review',
                            true
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-extrabold disabled:opacity-45"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>ابدأ المراجعة السريعة بالصوت</span>
                      </button>
                    )}

                    {mode === 'study_artifacts' && (
                      <>
                        <button
                          type="button"
                          disabled={streaming || parentalLimitReached || orchestrator.activeSource === 'none'}
                          onClick={() =>
                            void runStreamTask('أنشئ لي ملخصاً مركزاً لهذا الدرس في نقاط واضحة.', 'artifacts', 'study_artifacts', true)
                          }
                          className="px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-extrabold disabled:opacity-45"
                        >
                          أنشئ ملخصاً
                        </button>
                        <button
                          type="button"
                          disabled={streaming || parentalLimitReached || orchestrator.activeSource === 'none'}
                          onClick={() =>
                            void runStreamTask('ابتكري لي حيلة حفظ ذكية وممتعة لهذا الدرس.', 'artifacts', 'study_artifacts', true)
                          }
                          className="px-2.5 py-1.5 rounded-xl bg-amber-600 text-white text-[11px] font-extrabold disabled:opacity-45"
                        >
                          حيلة حفظ
                        </button>
                        <button
                          type="button"
                          disabled={streaming || parentalLimitReached || orchestrator.activeSource === 'none'}
                          onClick={() =>
                            void runStreamTask('أنشئي 3 بطاقات سؤال وجواب قصيرة للمراجعة من هذا الدرس.', 'artifacts', 'study_artifacts', false)
                          }
                          className="px-2.5 py-1.5 rounded-xl bg-sky-600 text-white text-[11px] font-extrabold disabled:opacity-45"
                        >
                          3 بطاقات سريعة
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* Live Listening Wave + Timer + Cancel Control */}
                {(listening || transcribing) && (
                  <div className="shrink-0 mx-3 mb-1.5 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/45 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-900 dark:text-rose-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {listening ? (
                        <span className="flex items-end gap-0.5 h-4 shrink-0" aria-hidden="true">
                          <span className="w-1 h-2 bg-rose-500 rounded-full animate-pulse" />
                          <span className="w-1 h-4 bg-rose-600 rounded-full animate-pulse" />
                          <span className="w-1 h-2.5 bg-rose-500 rounded-full animate-pulse" />
                          <span className="w-1 h-3.5 bg-rose-600 rounded-full animate-pulse" />
                        </span>
                      ) : (
                        <Loader2 className="w-3.5 h-3.5 text-amber-600 animate-spin shrink-0" />
                      )}
                      <span className="truncate">
                        {transcribing ? 'جارٍ معالجة كلامك...' : 'أستمع إليك الآن'}
                      </span>
                      {listening && (
                        <span className="px-1.5 py-0.5 rounded bg-white/85 dark:bg-slate-900/80 text-rose-700 dark:text-rose-200 font-extrabold tabular-nums text-[11px] shrink-0">
                          {formatMicTimer(micSeconds)}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={handleCancelMic}
                      aria-label="إلغاء التسجيل الصوتي"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-700 text-rose-700 dark:text-rose-200 text-[11px] font-extrabold shrink-0 hover:bg-rose-100 dark:hover:bg-rose-950"
                    >
                      <X className="w-3 h-3" />
                      <span>إلغاء</span>
                    </button>
                  </div>
                )}

                {/* Fixed Bottom Input Bar */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (listening) {
                      speechInputService.stopListening();
                      return;
                    }
                    void handleSubmitStudentInput(inputText);
                  }}
                  className="shrink-0 p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2"
                >
                  <button
                    type="button"
                    disabled={!assistantPrefs.micEnabled || parentalLimitReached || orchestrator.activeSource === 'none' || transcribing}
                    onClick={() => handleMicPress(mode === 'oral_quiz' || mode === 'feynman')}
                    aria-label={listening ? 'إيقاف وإرسال الصوت' : 'تحدّث بالميكروفون'}
                    title={listening ? 'اضغط للإيقاف وإرسال ما قلته' : 'تحدّث بالميكروفون'}
                    className={`relative w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 transition-all disabled:opacity-40 ${
                      listening
                        ? 'bg-rose-600 text-white shadow-lg ring-4 ring-rose-300/70 animate-pulse'
                        : transcribing
                          ? 'bg-amber-500 text-white shadow-md'
                          : 'bg-gradient-to-br from-emerald-500 to-sky-600 text-white shadow-md hover:opacity-95'
                    }`}
                  >
                    {!assistantPrefs.micEnabled ? (
                      <MicOff className="w-5 h-5" />
                    ) : listening ? (
                      <Square className="w-4 h-4 fill-current" />
                    ) : transcribing ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Mic className="w-5 h-5" />
                    )}
                  </button>

                  <input
                    type="text"
                    value={inputText}
                    disabled={parentalLimitReached}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (listening) {
                        micCancelledRef.current = true;
                        speechInputService.cancelListening();
                        setMicState('idle');
                        setInterimText('');
                      }
                      setInputText(val);
                    }}
                    placeholder={
                      listening
                        ? 'تحدّث الآن أو عدّل النص بيدك...'
                        : mode === 'oral_quiz'
                          ? 'اكتب أو قل إجابتك الشفهية...'
                          : mode === 'feynman'
                            ? 'اشرح الفكرة بكلماتك...'
                            : 'اسأل فرح عن هذا الدرس...'
                    }
                    className="flex-1 min-w-0 h-12 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />

                  <button
                    type="submit"
                    disabled={!inputText.trim() || streaming || parentalLimitReached || transcribing}
                    aria-label="إرسال"
                    className="w-12 h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shrink-0 disabled:opacity-40 transition-colors"
                  >
                    {streaming ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Send className="w-5 h-5" />
                    )}
                  </button>
                </form>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* =====================================================================
       * Fullscreen Voice Conversation Mode
       * ===================================================================*/}
      <AnimatePresence>
        {voiceModeOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            dir="rtl"
            className="fixed inset-0 z-[55] bg-gradient-to-b from-slate-950 via-emerald-950 to-slate-950 text-white flex flex-col justify-between p-4 sm:p-6"
            style={{
              paddingTop: 'max(1rem, env(safe-area-inset-top))',
              paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))',
            }}
          >
            {/* Top Voice Mode Header */}
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-emerald-300">محادثة صوتية مع فرح</p>
                <p className="text-sm font-bold text-white/90 truncate">
                  {lesson ? lesson.title : 'مراجعة عامة'}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <LocalAiToggleControl variant="dark" showBadge />
                <button
                  type="button"
                  onClick={toggleAutoSpeakReplies}
                  aria-label={autoSpeakReplies ? 'إيقاف الصوت التلقائي' : 'تفعيل الصوت التلقائي'}
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors ${
                    autoSpeakReplies && !voicePrefs.appMuted
                      ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-200'
                      : 'bg-white/10 border-white/20 text-slate-300'
                  }`}
                >
                  {autoSpeakReplies && !voicePrefs.appMuted ? (
                    <Volume2 className="w-4 h-4" />
                  ) : (
                    <VolumeX className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVoiceModeOpen(false);
                    setIsOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold min-h-[38px]"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span className="hidden xs:inline">النافذة النصية</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleCancelMic();
                    AIOrchestrator.stopAllSpeech();
                    setVoiceModeOpen(false);
                    setIsOpen(false);
                  }}
                  aria-label="إغلاق الوضع الصوتي"
                  className="w-10 h-10 rounded-xl bg-white/10 hover:bg-rose-500/30 flex items-center justify-center"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Center Animated Farah Portrait + Live Transcript */}
            <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-5 py-4">
              <div className="relative flex items-center justify-center">
                {voiceState === 'listening' && (
                  <span className="absolute w-44 h-44 rounded-full bg-rose-500/25 animate-ping" />
                )}
                {voiceState === 'speaking' && (
                  <span className="absolute w-44 h-44 rounded-full bg-emerald-400/25 animate-pulse" />
                )}
                <div
                  className={`relative w-36 h-36 rounded-full p-1 bg-gradient-to-br ${
                    voiceState === 'listening'
                      ? 'from-rose-400 via-amber-400 to-rose-500'
                      : voiceState === 'speaking'
                        ? 'from-emerald-400 via-sky-400 to-amber-300'
                        : 'from-emerald-500 to-sky-600'
                  } shadow-2xl`}
                >
                  <img
                    src={farahMascotImg}
                    alt="فرح"
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-cover border-4 border-slate-950"
                  />
                </div>
              </div>

              <div className="text-center space-y-2 max-w-md w-full">
                <p className="text-sm font-extrabold text-emerald-300">
                  {voiceState === 'listening'
                    ? transcribing
                      ? 'جارٍ معالجة كلامك...'
                      : `أستمع إليك الآن (${formatMicTimer(micSeconds)})`
                    : voiceState === 'thinking'
                      ? 'فرح تفكّر في الإجابة...'
                      : voiceState === 'speaking'
                        ? 'فرح تتكلّم الآن'
                        : safeFirstName
                          ? `اضغط الميكروفون وتحدّث يا ${safeFirstName}`
                          : 'اضغط الميكروفون وتحدّث'}
                </p>
                {orchestrator.activeSource === 'none' && (
                  <OnlineUnavailableNotice
                    darkSurface
                    onOpenSettings={() => {
                      setVoiceModeOpen(false);
                      setIsOpen(false);
                    }}
                  />
                )}
                {!online && orchestrator.activeSource === 'local' && (
                  <p className="text-xs text-amber-300 font-bold">
                    أنت بدون إنترنت — فرح ترد محلياً من محتوى الدرس.
                  </p>
                )}
                {parentalLimitReached && (
                  <p className="text-xs text-rose-300 font-bold">
                    انتهى وقت وضع الأهل لليوم.
                  </p>
                )}
              </div>

              {/* Live Transcript & Latest Streamed Text */}
              <div className="w-full max-w-lg max-h-[30dvh] overflow-y-auto rounded-2xl bg-white/10 border border-white/15 p-4 text-sm leading-relaxed text-center space-y-2">
                {interimText && (
                  <p className="text-sky-200 font-bold">«{interimText}»</p>
                )}
                {lastAssistantMsg?.content ? (
                  <div className="text-white/95 whitespace-pre-line">
                    <MathText text={lastAssistantMsg.content} />
                  </div>
                ) : (
                  <p className="text-white/70 text-xs">
                    اسأل فرح عن أي نقطة في الدرس، أو اضغط «اختبرني شفهياً» بالأسفل.
                  </p>
                )}
              </div>

              {/* Voice Playback Controls in Fullscreen */}
              {queueState.status !== 'idle' && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {queueState.fellBackToDevice && (
                    <span className="px-2.5 py-1 rounded-lg bg-amber-500/25 border border-amber-400/40 text-amber-200 text-[11px] font-bold">
                      تم استعمال صوت الجهاز
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      queueState.status === 'playing' ? speechQueue.pause() : speechQueue.resume()
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 text-xs font-extrabold"
                  >
                    {queueState.status === 'playing' ? (
                      <Pause className="w-4 h-4" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                    <span>{queueState.status === 'playing' ? 'إيقاف مؤقت' : 'استئناف'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => speechQueue.skipNext()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 text-xs font-extrabold"
                  >
                    <SkipForward className="w-4 h-4" />
                    <span>تخطي</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => speechQueue.stop()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 text-xs font-extrabold"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>إيقاف النطق</span>
                  </button>
                </div>
              )}
            </div>

            {/* Bottom Controls */}
            <div className="flex items-center justify-center gap-4 pt-2">
              {listening ? (
                <button
                  type="button"
                  onClick={handleCancelMic}
                  className="inline-flex items-center gap-1.5 px-4 py-3 rounded-2xl bg-white/12 hover:bg-rose-500/30 text-xs font-extrabold"
                >
                  <X className="w-4 h-4" />
                  <span>إلغاء</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={streaming || parentalLimitReached || orchestrator.activeSource === 'none' || !lesson}
                  onClick={() => {
                    setMode('oral_quiz');
                    void handleAskOralQuestion();
                  }}
                  className="px-4 py-3 rounded-2xl bg-white/12 hover:bg-white/20 text-xs font-extrabold disabled:opacity-40"
                >
                  اختبرني شفهياً
                </button>
              )}

              <button
                type="button"
                disabled={!assistantPrefs.micEnabled || parentalLimitReached || orchestrator.activeSource === 'none' || transcribing}
                onClick={() => handleMicPress(true)}
                aria-label={listening ? 'إيقاف وإرسال الصوت' : 'ابدأ التحدث'}
                className={`w-20 h-20 rounded-full flex items-center justify-center shadow-2xl transition-transform active:scale-95 disabled:opacity-40 ${
                  listening
                    ? 'bg-rose-600 ring-8 ring-rose-400/40 animate-pulse text-white'
                    : transcribing
                      ? 'bg-amber-500 text-white'
                      : 'bg-gradient-to-br from-emerald-400 to-sky-500 text-slate-950'
                }`}
              >
                {listening ? (
                  <Square className="w-7 h-7 fill-current" />
                ) : transcribing ? (
                  <Loader2 className="w-8 h-8 animate-spin" />
                ) : (
                  <Mic className="w-9 h-9" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setVoiceModeOpen(false);
                  setIsOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-3 rounded-2xl bg-white/12 hover:bg-white/20 text-xs font-extrabold"
              >
                <MessageCircle className="w-4 h-4" />
                <span>الكتابة</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* =====================================================================
       * Pre-Permission Microphone Rationale Dialog (Privacy & Child Friendly)
       * ===================================================================*/}
      <AnimatePresence>
        {showMicConsent && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            dir="rtl"
            className="fixed inset-0 z-[65] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setShowMicConsent(false)}
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <Mic className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                    إذن استخدام الميكروفون
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    للتحدّث مع فرح بالصوت
                  </p>
                </div>
              </div>

              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                تحتاج فرح إلى الميكروفون فقط لسماع سؤالك أو إجابتك الشفهية وتحويلها إلى نص.
                لا يتم حفظ أي تسجيل صوتي على الجهاز أو في الخادم، ويمكنك دائماً التبديل إلى الكتابة.
              </p>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowMicConsent(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200 min-h-[40px]"
                >
                  متابعة بالكتابة فقط
                </button>
                <button
                  type="button"
                  onClick={() => {
                    speechInputService.markMicConsentAccepted();
                    setShowMicConsent(false);
                    actuallyStartMic(pendingMicVoiceMode);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold min-h-[40px]"
                >
                  السماح بالميكروفون
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
