import { Capacitor } from '@capacitor/core';
import { useEffect, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import type {
  AiProviderConfig,
  AiResponderMode,
  CurriculumLesson,
  CurriculumSubject,
  EducationLevel,
  HighSchoolStream,
  MistakeAnalysisResult,
  MistakeRecord,
  OralEvaluationResult,
  StudentProfile,
  TermNumber,
} from '../types/curriculum';
import {
  getActiveApiKeySync,
  hasStoredOrMemoryApiKey,
  hydrateUserApiKey,
  subscribeApiKeyVault,
} from './aiKeyVault';
import {
  AiProviderError,
  analyzeMistakesWithFarah,
  askSocraticTutor,
  evaluateFeynmanExplanation,
  evaluateOralAnswer,
  type FarahStreamTask,
  type FeynmanResult,
  generateAiLesson,
  isOnline,
  type OralQuestionResult,
  requestOralQuestion,
  simplifyLessonText,
  streamFarahChat,
  transcribeAudioWithGemini,
  type TutorMessage,
} from './aiService';

export type ActiveAiSource = 'online' | 'local' | 'none';
export type LocalReasonCode = 'no_key' | 'offline' | 'manual_local' | 'online_failed';

export interface OrchestratorSnapshot {
  aiMode: AiResponderMode;
  localEnabled: boolean;
  online: boolean;
  hasOnlineConfig: boolean;
  activeSource: ActiveAiSource;
  localReasonCode?: LocalReasonCode;
  localReason?: string;
  inFlightOnlineCount: number;
  serverAiReady: boolean | null;
}

export interface OrchestratorToastEvent {
  id: number;
  message: string;
  tone: 'info' | 'warning' | 'success';
  durationMs: number;
}

export class AiOrchestratorUnavailableError extends Error {
  needsSettings: boolean;
  canEnableLocal: boolean;
  code: 'NO_ONLINE_RESPONDER' | 'LOCAL_UNAVAILABLE_FOR_TASK' | 'CANCELLED_OR_STALE';

  constructor(params: {
    message: string;
    code: 'NO_ONLINE_RESPONDER' | 'LOCAL_UNAVAILABLE_FOR_TASK' | 'CANCELLED_OR_STALE';
    needsSettings?: boolean;
    canEnableLocal?: boolean;
  }) {
    super(params.message);
    this.name = 'AiOrchestratorUnavailableError';
    this.code = params.code;
    this.needsSettings = Boolean(params.needsSettings);
    this.canEnableLocal = Boolean(params.canEnableLocal);
  }
}

export const NO_ONLINE_RESPONDER_MESSAGE =
  'لا يوجد ذكاء متصل، فعّل المحلي أو أضف مفتاحك';

const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '').replace(/\/+$/, '');

type SnapshotListener = (snapshot: OrchestratorSnapshot) => void;
type ToastListener = (toast: OrchestratorToastEvent) => void;
type AudioStopper = () => void;

const snapshotListeners = new Set<SnapshotListener>();
const toastListeners = new Set<ToastListener>();
const audioStoppers = new Set<AudioStopper>();

let inFlightOnlineCount = 0;
let serverAiReady: boolean | null = null;
let serverProbePromise: Promise<boolean> | null = null;
let lastServerProbeAt = 0;
let requestCounter = 0;
let toastCounter = 0;

interface ChannelState {
  requestId: number;
  abortCtrl: AbortController;
  signature: string;
  startedAt: number;
}

const activeChannels = new Map<string, ChannelState>();
const recentSubmissionByKey = new Map<string, { sig: string; at: number }>();

let currentSnapshot: OrchestratorSnapshot = computeSnapshot();

function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function hasOnlineKeyOrServerSync(cfg: AiProviderConfig): boolean {
  if (cfg.provider === 'app_server') {
    if (isNativeApp() && !API_BASE_URL) {
      return false;
    }
    return serverAiReady === true;
  }
  const hasKey = Boolean(getActiveApiKeySync().trim()) || hasStoredOrMemoryApiKey();
  if (!hasKey) return false;
  if (cfg.provider === 'custom_openai') {
    return Boolean(cfg.customBaseUrl.trim());
  }
  return true;
}

function computeSnapshot(): OrchestratorSnapshot {
  const state = useAppStore.getState();
  const rawMode = state.aiMode;
  const aiMode: AiResponderMode =
    rawMode === 'online_only' || rawMode === 'local_only' || rawMode === 'auto'
      ? rawMode
      : 'auto';
  const localEnabled = aiMode !== 'online_only';
  const online = isOnline();
  const hasOnlineConfig = hasOnlineKeyOrServerSync(state.aiConfig);

  let activeSource: ActiveAiSource;
  let localReasonCode: LocalReasonCode | undefined;
  let localReason: string | undefined;

  if (aiMode === 'local_only') {
    activeSource = 'local';
    localReasonCode = 'manual_local';
    localReason = 'تم اختيار الوضع المحلي يدوياً';
  } else if (aiMode === 'online_only') {
    activeSource = online && hasOnlineConfig ? 'online' : 'none';
  } else {
    if (online && hasOnlineConfig) {
      activeSource = 'online';
    } else {
      activeSource = 'local';
      if (!online) {
        localReasonCode = 'offline';
        localReason = 'لا يوجد اتصال بالإنترنت';
      } else {
        localReasonCode = 'no_key';
        localReason = 'لا يوجد مفتاح API صالح مفعّل';
      }
    }
  }

  return {
    aiMode,
    localEnabled,
    online,
    hasOnlineConfig,
    activeSource,
    localReasonCode,
    localReason,
    inFlightOnlineCount,
    serverAiReady,
  };
}

function notifySnapshotChanged(): void {
  const next = computeSnapshot();
  const changed =
    next.aiMode !== currentSnapshot.aiMode ||
    next.localEnabled !== currentSnapshot.localEnabled ||
    next.online !== currentSnapshot.online ||
    next.hasOnlineConfig !== currentSnapshot.hasOnlineConfig ||
    next.activeSource !== currentSnapshot.activeSource ||
    next.localReasonCode !== currentSnapshot.localReasonCode ||
    next.localReason !== currentSnapshot.localReason ||
    next.inFlightOnlineCount !== currentSnapshot.inFlightOnlineCount ||
    next.serverAiReady !== currentSnapshot.serverAiReady;

  currentSnapshot = next;
  if (changed) {
    snapshotListeners.forEach((fn) => fn(currentSnapshot));
  }
}

function emitToast(
  message: string,
  tone: OrchestratorToastEvent['tone'] = 'info',
  durationMs = 2000
): void {
  const evt: OrchestratorToastEvent = {
    id: ++toastCounter,
    message,
    tone,
    durationMs,
  };
  toastListeners.forEach((fn) => fn(evt));
}

export async function probeServerAiReady(force = false): Promise<boolean> {
  if (!isOnline()) {
    serverAiReady = false;
    notifySnapshotChanged();
    return false;
  }
  if (isNativeApp() && !API_BASE_URL) {
    serverAiReady = false;
    notifySnapshotChanged();
    return false;
  }
  const now = Date.now();
  if (!force && serverAiReady !== null && now - lastServerProbeAt < 30000) {
    return serverAiReady;
  }
  if (serverProbePromise && !force) {
    return serverProbePromise;
  }

  serverProbePromise = (async () => {
    const ctrl = new AbortController();
    const timer =
      typeof window !== 'undefined' ? window.setTimeout(() => ctrl.abort(), 2200) : null;
    try {
      const res = await fetch(`${API_BASE_URL}/api/health`, {
        method: 'GET',
        signal: ctrl.signal,
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; aiReady?: boolean };
      serverAiReady = Boolean(res.ok && data.ok && data.aiReady);
      lastServerProbeAt = Date.now();
    } catch {
      serverAiReady = false;
      lastServerProbeAt = Date.now();
    } finally {
      if (timer !== null && typeof window !== 'undefined') {
        window.clearTimeout(timer);
      }
      serverProbePromise = null;
      notifySnapshotChanged();
    }
    return serverAiReady;
  })();

  return serverProbePromise;
}

// Subscribe once to global store, vault, and network changes
let bindingsInitialized = false;
function ensureGlobalBindings(): void {
  if (bindingsInitialized) return;
  bindingsInitialized = true;

  useAppStore.subscribe(() => {
    notifySnapshotChanged();
  });

  subscribeApiKeyVault(() => {
    notifySnapshotChanged();
  });

  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      notifySnapshotChanged();
      if (useAppStore.getState().aiConfig.provider === 'app_server') {
        void probeServerAiReady(true);
      }
    });
    window.addEventListener('offline', () => {
      notifySnapshotChanged();
    });
  }

  void hydrateUserApiKey().finally(() => {
    notifySnapshotChanged();
  });
  if (useAppStore.getState().aiConfig.provider === 'app_server') {
    void probeServerAiReady(false);
  }
}

ensureGlobalBindings();

function abortAllInFlightRequests(): void {
  activeChannels.forEach((ch) => {
    try {
      ch.abortCtrl.abort();
    } catch {
      // Ignore
    }
  });
  activeChannels.clear();
}

function stopAllRegisteredAudio(): void {
  audioStoppers.forEach((stopper) => {
    try {
      stopper();
    } catch {
      // Ignore
    }
  });
}

function beginChannelRequest(
  channelKey: string,
  signature: string,
  externalSignal?: AbortSignal
): { requestId: number; signal: AbortSignal } | null {
  const now = Date.now();
  const prevSameSig = recentSubmissionByKey.get(channelKey);
  const existingChannel = activeChannels.get(channelKey);

  // Debounce accidental rapid duplicate taps within 450ms for identical signature
  if (
    prevSameSig &&
    prevSameSig.sig === signature &&
    now - prevSameSig.at < 450
  ) {
    return null;
  }
  if (existingChannel && existingChannel.signature === signature && now - existingChannel.startedAt < 1500) {
    return null;
  }

  recentSubmissionByKey.set(channelKey, { sig: signature, at: now });

  // Cancel previous request in this channel so only one responder finishes
  if (existingChannel) {
    try {
      existingChannel.abortCtrl.abort();
    } catch {
      // Ignore
    }
  }

  const requestId = ++requestCounter;
  const abortCtrl = new AbortController();
  if (externalSignal) {
    if (externalSignal.aborted) {
      abortCtrl.abort();
    } else {
      externalSignal.addEventListener('abort', () => abortCtrl.abort(), { once: true });
    }
  }

  activeChannels.set(channelKey, {
    requestId,
    abortCtrl,
    signature,
    startedAt: now,
  });

  return { requestId, signal: abortCtrl.signal };
}

function isRequestStillCurrent(
  channelKey: string,
  requestId: number,
  expectedSource: ActiveAiSource
): boolean {
  const ch = activeChannels.get(channelKey);
  if (!ch || ch.requestId !== requestId || ch.abortCtrl.signal.aborted) {
    return false;
  }
  const latest = computeSnapshot();
  return latest.activeSource === expectedSource;
}

function finishChannelRequest(channelKey: string, requestId: number): void {
  const ch = activeChannels.get(channelKey);
  if (ch && ch.requestId === requestId) {
    activeChannels.delete(channelKey);
  }
}

async function resolveResponderSourceAsync(): Promise<OrchestratorSnapshot> {
  await hydrateUserApiKey();
  const cfg = useAppStore.getState().aiConfig;
  const mode = useAppStore.getState().aiMode ?? 'auto';
  if (mode !== 'local_only' && cfg.provider === 'app_server' && isOnline() && serverAiReady === null) {
    await probeServerAiReady(false);
  }
  notifySnapshotChanged();
  return currentSnapshot;
}

function isAbortLikeError(err: unknown): boolean {
  if (err instanceof AiOrchestratorUnavailableError && err.code === 'CANCELLED_OR_STALE') {
    return true;
  }
  if (err instanceof Error && err.name === 'AbortError') {
    return true;
  }
  return false;
}

function formatOnlineFailureReason(err: unknown): string {
  const raw = err instanceof Error ? err.message.trim() : 'تعذر الاتصال بالنموذج';
  const clean = raw.replace(/\s+/g, ' ').slice(0, 85);
  return `فشل النموذج المتصل (${clean})`;
}

// ============================================================================
// Deterministic Local Intelligence Fallback Builders (Zero Network Calls)
// ============================================================================
function normalizeArabicForSearch(raw: string): string {
  return raw
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
}

function extractTokens(raw: string): string[] {
  return normalizeArabicForSearch(raw)
    .split(/[^a-z0-9\u0621-\u064A]+/)
    .filter((w) => w.length >= 2);
}

function buildLocalChatReply(params: {
  profile: StudentProfile;
  shareFirstNameWithAi: boolean;
  lesson?: CurriculumLesson | null;
  cardTitle?: string;
  taskType?: FarahStreamTask;
  messages: TutorMessage[];
}): string {
  const firstName =
    params.shareFirstNameWithAi && params.profile.name
      ? params.profile.name.trim().split(/\s+/)[0] || ''
      : '';
  const vocative = firstName ? ` يا ${firstName}` : '';
  const lesson = params.lesson;
  const lastQuestion = [...params.messages].reverse().find((m) => m.role === 'user')?.content ?? '';

  if (!lesson) {
    return `أنا الآن في الوضع المحلي${vocative}. افتح أي درس من قائمة المواد لأساعدك من ملخصه ومصطلحاته وبطاقاته مباشرة دون إنترنت.`;
  }

  if (params.taskType === 'rapid_review') {
    const pts = (lesson.summary.length ? lesson.summary : lesson.objectives).slice(0, 4);
    const terms = (lesson.keyTerms ?? []).slice(0, 3).map((k) => `• ${k.term}: ${k.definition}`);
    return [
      `مراجعة سريعة (محلية) لدرس «${lesson.title}»${vocative}:`,
      ...pts.map((p, i) => `${i + 1}. ${p}`),
      terms.length ? `مصطلحات مهمة:\n${terms.join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (params.taskType === 'artifacts') {
    const cards = lesson.flashcards.slice(0, 3);
    const mnemonic = lesson.mnemonics[0];
    return [
      `بطاقات سريعة من درس «${lesson.title}»:`,
      ...(cards.length
        ? cards.map((c, i) => `${i + 1}) س: ${c.front}\n   ج: ${c.back}`)
        : lesson.summary.slice(0, 3).map((s, i) => `${i + 1}) ${s}`)),
      mnemonic ? `\n💡 حيلة حفظ (${mnemonic.title}): ${mnemonic.content}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (params.taskType === 'simplify') {
    const intro = lesson.explanation?.intro || lesson.summary[0] || lesson.title;
    const firstSec = lesson.explanation?.sections?.[0];
    const example = firstSec?.algerianExample ? `\nمثال تطبيقي: ${firstSec.algerianExample}` : '';
    return `تبسيط محلي لدرس «${lesson.title}»${vocative}:\n1. الفكرة الأساسية: ${intro}\n2. الخلاصة: ${lesson.summary.slice(0, 2).join(' — ')}${example}`;
  }

  // Search matching sentences inside lesson content
  const queryTokens = extractTokens(lastQuestion);
  const candidates: Array<{ text: string; score: number }> = [];
  const pushCandidate = (text: string) => {
    if (!text.trim()) return;
    const norm = normalizeArabicForSearch(text);
    let score = 0;
    for (const tok of queryTokens) {
      if (norm.includes(tok)) score += 1;
    }
    candidates.push({ text: text.trim(), score });
  };

  lesson.summary.forEach(pushCandidate);
  lesson.explanation?.sections?.forEach((s) => {
    pushCandidate(`${s.heading}: ${s.body}`);
  });
  lesson.keyTerms?.forEach((k) => {
    pushCandidate(`${k.term}: ${k.definition}`);
  });
  lesson.timeline?.forEach((t) => {
    pushCandidate(`${t.date}: ${t.event} — ${t.significance}`);
  });

  candidates.sort((a, b) => b.score - a.score);
  const bestMatches = candidates.filter((c) => c.score > 0).slice(0, 2);

  if (bestMatches.length > 0) {
    return `من محتوى الكتاب المدرسي لدرس «${lesson.title}»${vocative}:\n• ${bestMatches
      .map((m) => m.text)
      .join('\n• ')}`;
  }

  if (lesson.strictBookOnly) {
    return `لم أجده بشكل صريح في ملخص الدرس المحلي${vocative}، راجع كتابك المدرسي${
      lesson.sourcePage ? ` (${lesson.sourcePage})` : ''
    } أو أستاذك.`;
  }

  const fallbackBullets = lesson.summary.slice(0, 3);
  return fallbackBullets.length > 0
    ? `إليك أهم نقاط درس «${lesson.title}» (الوضع المحلي)${vocative}:\n• ${fallbackBullets.join('\n• ')}`
    : `تصفّح بطاقات درس «${lesson.title}» أو فعّل الذكاء المتصل لإجابة أوسع${vocative}.`;
}

function buildLocalOralQuestion(params: {
  lesson: CurriculumLesson;
  askedQuestions: string[];
}): OralQuestionResult {
  const asked = new Set(params.askedQuestions);

  const quizPick = params.lesson.quiz.find((q) => !asked.has(q.question));
  if (quizPick) {
    return {
      question: quizPick.question,
      hint: quizPick.explanation ? quizPick.explanation.slice(0, 90) : 'تذكر ما قرأته في الدرس.',
      expectedKeyPoints: [quizPick.correctAnswer],
    };
  }

  const cardPick = params.lesson.flashcards.find((c) => !asked.has(c.front));
  if (cardPick) {
    return {
      question: cardPick.front,
      hint: cardPick.hint || 'استرجع المصطلح الأساسي من البطاقة.',
      expectedKeyPoints: [cardPick.back],
    };
  }

  const fallbackQ = `اذكر أهم فكرة تعلمتها من درس «${params.lesson.title}»؟`;
  return {
    question: fallbackQ,
    hint: params.lesson.summary[0] || '',
    expectedKeyPoints: params.lesson.summary.slice(0, 3),
  };
}

function evaluateAnswerLocally(params: {
  lesson: CurriculumLesson;
  studentAnswer: string;
  expectedPoints?: string[];
}): { score: number; strengths: string[]; missing: string[]; feedback: string } {
  const answerTokens = new Set(extractTokens(params.studentAnswer));
  const reference = [
    ...(params.expectedPoints ?? []),
    ...params.lesson.summary,
    ...(params.lesson.keyTerms?.map((k) => `${k.term} ${k.definition}`) ?? []),
  ].filter(Boolean);

  const matched: string[] = [];
  const missed: string[] = [];

  for (const ref of reference.slice(0, 6)) {
    const refTokens = extractTokens(ref);
    const hits = refTokens.filter((t) => answerTokens.has(t)).length;
    if (hits >= Math.min(2, Math.max(1, Math.floor(refTokens.length * 0.25)))) {
      matched.push(ref);
    } else if (missed.length < 2) {
      missed.push(ref);
    }
  }

  const wordCount = params.studentAnswer.trim().split(/\s+/).filter(Boolean).length;
  const coverage = reference.length > 0 ? matched.length / Math.min(4, reference.length) : 0.5;
  const rawPct = Math.round(Math.min(100, Math.max(35, coverage * 75 + Math.min(25, wordCount * 2))));

  return {
    score: rawPct,
    strengths: matched.length ? matched.slice(0, 2) : ['حاولتَ صياغة الفكرة بأسلوبك الخاص'],
    missing: missed.slice(0, 2),
    feedback:
      rawPct >= 75
        ? 'تقييم محلي: شرحك جيد جداً ويغطي نقاطاً أساسية من الدرس!'
        : 'تقييم محلي: محاولة طيبة! أضف بعض المصطلحات الأساسية من ملخص الدرس لتثبت المعلومة.',
  };
}

function buildLocalMistakeAnalysis(mistakes: MistakeRecord[]): MistakeAnalysisResult {
  const top = [...mistakes].sort((a, b) => b.wrongCount - a.wrongCount).slice(0, 3);
  return {
    summary: `تحليل محلي: لديك ${mistakes.length} أخطاء محفوظة، وأكثرها تكراراً تتركز في ${top.length} نقاط.`,
    studyPlan: [
      'اقرأ الإجابة الصحيحة لكل خطأ مع التعليل بهدوء.',
      'أعد حلّ الأسئلة التي تكرر خطؤك فيها أكثر من مرة.',
      'استعمل بطاقات الاسترجاع (SM-2) لتثبيت المعلومات الصعبة.',
    ],
    focusedExercises: top.map((m) => ({
      question: m.question.question,
      hint: m.question.explanation || 'تذكر خلاصة الدرس.',
      answer: m.question.correctAnswer.replace(/\|\|/g, ' ← '),
    })),
    encouragement: 'تقدّمك ممتاز، مراجعة الأخطاء هي أسرع طريق للعلامة الكاملة!',
  };
}

// ============================================================================
// Public Orchestrator API
// ============================================================================
export const AIOrchestrator = {
  getSnapshot(): OrchestratorSnapshot {
    ensureGlobalBindings();
    notifySnapshotChanged();
    return currentSnapshot;
  },

  subscribe(listener: SnapshotListener): () => void {
    ensureGlobalBindings();
    snapshotListeners.add(listener);
    listener(currentSnapshot);
    return () => {
      snapshotListeners.delete(listener);
    };
  },

  subscribeToToasts(listener: ToastListener): () => void {
    toastListeners.add(listener);
    return () => {
      toastListeners.delete(listener);
    };
  },

  registerAudioStopper(stopper: AudioStopper): () => void {
    audioStoppers.add(stopper);
    return () => {
      audioStoppers.delete(stopper);
    };
  },

  stopAllSpeech(): void {
    stopAllRegisteredAudio();
  },

  setAiMode(nextMode: AiResponderMode, options: { showToast?: boolean } = {}): void {
    const prev = useAppStore.getState().aiMode ?? 'auto';
    recentSubmissionByKey.clear();
    useAppStore.getState().setAiMode(nextMode);
    if (nextMode === 'online_only') {
      stopAllRegisteredAudio();
    } else if (nextMode === 'local_only') {
      abortAllInFlightRequests();
      stopAllRegisteredAudio();
    }
    notifySnapshotChanged();

    if (options.showToast !== false && prev !== nextMode) {
      if (nextMode === 'online_only') {
        emitToast('تم إيقاف الذكاء المحلي، سيرد النموذج المتصل فقط', 'info', 2000);
      } else if (nextMode === 'local_only') {
        emitToast('تم تفعيل الوضع المحلي فقط', 'info', 1800);
      } else {
        emitToast('تم تفعيل الذكاء المحلي (الوضع التلقائي)', 'success', 1800);
      }
    }
  },

  toggleLocalAi(options: { showToast?: boolean } = {}): AiResponderMode {
    const current = useAppStore.getState().aiMode ?? 'auto';
    const next: AiResponderMode = current === 'online_only' ? 'auto' : 'online_only';
    this.setAiMode(next, options);
    return next;
  },

  canUseLocalVoice(): boolean {
    const snap = computeSnapshot();
    if (!snap.localEnabled) return false;
    // Never trigger local TTS while an online AI request is pending/in-flight
    if (snap.inFlightOnlineCount > 0) return false;
    return true;
  },

  /**
   * يُستعمل لقراءة ردود المساعد فرح عبر صوت الجهاز (حتى في وضع الإنترنت فقط إذا فشل الصوت السحابي أو كان صوت الجهاز مختاراً)،
   * دون كسر حظر عبارات التشجيع المحلي الجاهزة.
   */
  canUseDeviceTtsForReply(): boolean {
    const snap = computeSnapshot();
    if (snap.inFlightOnlineCount > 0) return false;
    return true;
  },

  canUseLocalEncouragement(): boolean {
    const snap = computeSnapshot();
    if (!snap.localEnabled) return false;
    if (snap.inFlightOnlineCount > 0) return false;
    return true;
  },

  canUseCloudVoice(): boolean {
    const snap = computeSnapshot();
    if (snap.aiMode === 'local_only') return false;
    return snap.online;
  },

  isLocalFallbackAllowedForSpeech(): boolean {
    const snap = computeSnapshot();
    if (!snap.localEnabled) return false;
    if (snap.inFlightOnlineCount > 0) return false;
    return true;
  },

  openSettingsForApiKey(): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('farah-settings:open', { detail: { section: 'ai_api' } })
    );
  },

  refreshCapabilities(): Promise<boolean> {
    notifySnapshotChanged();
    if (useAppStore.getState().aiConfig.provider === 'app_server') {
      return probeServerAiReady(true);
    }
    return Promise.resolve(hasOnlineKeyOrServerSync(useAppStore.getState().aiConfig));
  },

  async streamChat(
    params: {
      channelKey?: string;
      profile: StudentProfile;
      shareFirstNameWithAi: boolean;
      subject?: CurriculumSubject | null;
      lesson?: CurriculumLesson | null;
      cardTitle?: string;
      taskType?: FarahStreamTask;
      messages: TutorMessage[];
    },
    callbacks: {
      onDelta: (fullTextSoFar: string, chunk: string) => void;
      signal?: AbortSignal;
    }
  ): Promise<{
    text: string;
    source: ActiveAiSource;
    modelUsed?: string;
    localReasonCode?: LocalReasonCode;
    localReason?: string;
  }> {
    const channel = params.channelKey ?? 'farah_stream';
    const lastContent = params.messages[params.messages.length - 1]?.content ?? '';
    const sig = `${params.taskType ?? 'chat'}:${params.lesson?.id ?? 'gen'}:${lastContent.trim()}`;
    const req = beginChannelRequest(channel, sig, callbacks.signal);
    if (!req) {
      throw new AiOrchestratorUnavailableError({
        message: 'الطلب قيد المعالجة بالفعل.',
        code: 'CANCELLED_OR_STALE',
      });
    }

    try {
      const snap = await resolveResponderSourceAsync();
      if (!isRequestStillCurrent(channel, req.requestId, snap.activeSource)) {
        throw new AiOrchestratorUnavailableError({
          message: 'تم إلغاء الطلب السابق.',
          code: 'CANCELLED_OR_STALE',
        });
      }

      if (snap.activeSource === 'none') {
        throw new AiOrchestratorUnavailableError({
          message: NO_ONLINE_RESPONDER_MESSAGE,
          code: 'NO_ONLINE_RESPONDER',
          needsSettings: true,
          canEnableLocal: true,
        });
      }

      if (snap.activeSource === 'local') {
        const localText = buildLocalChatReply({
          profile: params.profile,
          shareFirstNameWithAi: params.shareFirstNameWithAi,
          lesson: params.lesson,
          cardTitle: params.cardTitle,
          taskType: params.taskType,
          messages: params.messages,
        });
        callbacks.onDelta(localText, localText);
        return {
          text: localText,
          source: 'local',
          localReasonCode: snap.localReasonCode ?? 'no_key',
          localReason: snap.localReason ?? 'لا يوجد مفتاح API صالح مفعّل',
        };
      }

      // Online responder
      inFlightOnlineCount += 1;
      stopAllRegisteredAudio();
      notifySnapshotChanged();
      let actualModelUsed = useAppStore.getState().aiConfig.model || undefined;
      try {
        const text = await streamFarahChat(
          {
            profile: params.profile,
            shareFirstNameWithAi: params.shareFirstNameWithAi,
            subject: params.subject,
            lesson: params.lesson,
            cardTitle: params.cardTitle,
            taskType: params.taskType,
            messages: params.messages,
          },
          {
            signal: req.signal,
            onDelta: (fullSoFar, chunk) => {
              if (!isRequestStillCurrent(channel, req.requestId, 'online')) return;
              callbacks.onDelta(fullSoFar, chunk);
            },
            onModelUsed: (m) => {
              if (m) actualModelUsed = m;
            },
          }
        );

        if (!isRequestStillCurrent(channel, req.requestId, 'online')) {
          throw new AiOrchestratorUnavailableError({
            message: 'تم تجاهل رد متأخر بعد تبديل الوضع أو إرسال طلب أحدث.',
            code: 'CANCELLED_OR_STALE',
          });
        }
        return { text, source: 'online', modelUsed: actualModelUsed };
      } catch (err) {
        if (!isAbortLikeError(err) && snap.aiMode === 'auto' && !req.signal.aborted) {
          const reason = formatOnlineFailureReason(err);
          const localText = buildLocalChatReply({
            profile: params.profile,
            shareFirstNameWithAi: params.shareFirstNameWithAi,
            lesson: params.lesson,
            cardTitle: params.cardTitle,
            taskType: params.taskType,
            messages: params.messages,
          });
          callbacks.onDelta(localText, localText);
          return {
            text: localText,
            source: 'local',
            localReasonCode: 'online_failed',
            localReason: reason,
          };
        }
        throw err;
      } finally {
        inFlightOnlineCount = Math.max(0, inFlightOnlineCount - 1);
        notifySnapshotChanged();
      }
    } finally {
      finishChannelRequest(channel, req.requestId);
    }
  },

  async requestOralQuestion(params: {
    profile: StudentProfile;
    shareFirstNameWithAi: boolean;
    subject?: CurriculumSubject | null;
    lesson: CurriculumLesson;
    askedQuestions: string[];
  }): Promise<{
    result: OralQuestionResult;
    source: ActiveAiSource;
    modelUsed?: string;
    localReasonCode?: LocalReasonCode;
    localReason?: string;
  }> {
    const channel = 'farah_oral_q';
    const sig = `oral_q:${params.lesson.id}:${params.askedQuestions.length}`;
    const req = beginChannelRequest(channel, sig);
    if (!req) {
      throw new AiOrchestratorUnavailableError({
        message: 'جارٍ تحضير السؤال بالفعل.',
        code: 'CANCELLED_OR_STALE',
      });
    }

    try {
      const snap = await resolveResponderSourceAsync();
      if (snap.activeSource === 'none') {
        throw new AiOrchestratorUnavailableError({
          message: NO_ONLINE_RESPONDER_MESSAGE,
          code: 'NO_ONLINE_RESPONDER',
          needsSettings: true,
          canEnableLocal: true,
        });
      }
      if (snap.activeSource === 'local') {
        return {
          result: buildLocalOralQuestion({
            lesson: params.lesson,
            askedQuestions: params.askedQuestions,
          }),
          source: 'local',
          localReasonCode: snap.localReasonCode ?? 'no_key',
          localReason: snap.localReason ?? 'لا يوجد مفتاح API صالح مفعّل',
        };
      }

      inFlightOnlineCount += 1;
      stopAllRegisteredAudio();
      notifySnapshotChanged();
      let actualModelUsed = useAppStore.getState().aiConfig.model || undefined;
      try {
        const result = await requestOralQuestion({
          ...params,
          onModelUsed: (m) => {
            if (m) actualModelUsed = m;
          },
        });
        if (!isRequestStillCurrent(channel, req.requestId, 'online')) {
          throw new AiOrchestratorUnavailableError({
            message: 'تم تجاهل سؤال قديم.',
            code: 'CANCELLED_OR_STALE',
          });
        }
        return { result, source: 'online', modelUsed: actualModelUsed };
      } catch (err) {
        if (!isAbortLikeError(err) && snap.aiMode === 'auto') {
          return {
            result: buildLocalOralQuestion({
              lesson: params.lesson,
              askedQuestions: params.askedQuestions,
            }),
            source: 'local',
            localReasonCode: 'online_failed',
            localReason: formatOnlineFailureReason(err),
          };
        }
        throw err;
      } finally {
        inFlightOnlineCount = Math.max(0, inFlightOnlineCount - 1);
        notifySnapshotChanged();
      }
    } finally {
      finishChannelRequest(channel, req.requestId);
    }
  },

  async evaluateOralAnswer(params: {
    profile: StudentProfile;
    shareFirstNameWithAi: boolean;
    subject?: CurriculumSubject | null;
    lesson: CurriculumLesson;
    question?: string;
    expectedKeyPoints?: string[];
    studentAnswer: string;
    mode: 'oral_quiz' | 'feynman';
  }): Promise<{
    result: OralEvaluationResult;
    source: ActiveAiSource;
    modelUsed?: string;
    localReasonCode?: LocalReasonCode;
    localReason?: string;
  }> {
    const channel = 'farah_oral_eval';
    const sig = `eval:${params.lesson.id}:${params.mode}:${params.studentAnswer.trim()}`;
    const req = beginChannelRequest(channel, sig);
    if (!req) {
      throw new AiOrchestratorUnavailableError({
        message: 'جارٍ تقييم إجابتك بالفعل.',
        code: 'CANCELLED_OR_STALE',
      });
    }

    const buildLocalEval = () => {
      const ev = evaluateAnswerLocally({
        lesson: params.lesson,
        studentAnswer: params.studentAnswer,
        expectedPoints: params.expectedKeyPoints,
      });
      return {
        score: Math.max(1, Math.min(10, Math.round(ev.score / 10))),
        whatWasRight: ev.strengths,
        whatToFix: ev.missing,
        encouragement: ev.feedback,
      };
    };

    try {
      const snap = await resolveResponderSourceAsync();
      if (snap.activeSource === 'none') {
        throw new AiOrchestratorUnavailableError({
          message: NO_ONLINE_RESPONDER_MESSAGE,
          code: 'NO_ONLINE_RESPONDER',
          needsSettings: true,
          canEnableLocal: true,
        });
      }
      if (snap.activeSource === 'local') {
        return {
          result: buildLocalEval(),
          source: 'local',
          localReasonCode: snap.localReasonCode ?? 'no_key',
          localReason: snap.localReason ?? 'لا يوجد مفتاح API صالح مفعّل',
        };
      }

      inFlightOnlineCount += 1;
      stopAllRegisteredAudio();
      notifySnapshotChanged();
      let actualModelUsed = useAppStore.getState().aiConfig.model || undefined;
      try {
        const result = await evaluateOralAnswer({
          ...params,
          onModelUsed: (m) => {
            if (m) actualModelUsed = m;
          },
        });
        if (!isRequestStillCurrent(channel, req.requestId, 'online')) {
          throw new AiOrchestratorUnavailableError({
            message: 'تم تجاهل تقييم متأخر.',
            code: 'CANCELLED_OR_STALE',
          });
        }
        return { result, source: 'online', modelUsed: actualModelUsed };
      } catch (err) {
        if (!isAbortLikeError(err) && snap.aiMode === 'auto') {
          return {
            result: buildLocalEval(),
            source: 'local',
            localReasonCode: 'online_failed',
            localReason: formatOnlineFailureReason(err),
          };
        }
        throw err;
      } finally {
        inFlightOnlineCount = Math.max(0, inFlightOnlineCount - 1);
        notifySnapshotChanged();
      }
    } finally {
      finishChannelRequest(channel, req.requestId);
    }
  },

  async analyzeMistakes(params: {
    profile: StudentProfile;
    shareFirstNameWithAi: boolean;
    subjectName?: string;
    lessonTitle?: string;
    mistakes: MistakeRecord[];
  }): Promise<{
    result: MistakeAnalysisResult;
    source: ActiveAiSource;
    modelUsed?: string;
    localReasonCode?: LocalReasonCode;
    localReason?: string;
  }> {
    const channel = 'farah_mistakes';
    const sig = `mistakes:${params.mistakes.length}:${params.lessonTitle ?? ''}`;
    const req = beginChannelRequest(channel, sig);
    if (!req) {
      throw new AiOrchestratorUnavailableError({
        message: 'جارٍ تحليل الأخطاء بالفعل.',
        code: 'CANCELLED_OR_STALE',
      });
    }

    try {
      const snap = await resolveResponderSourceAsync();
      if (snap.activeSource === 'none') {
        throw new AiOrchestratorUnavailableError({
          message: NO_ONLINE_RESPONDER_MESSAGE,
          code: 'NO_ONLINE_RESPONDER',
          needsSettings: true,
          canEnableLocal: true,
        });
      }
      if (snap.activeSource === 'local') {
        return {
          result: buildLocalMistakeAnalysis(params.mistakes),
          source: 'local',
          localReasonCode: snap.localReasonCode ?? 'no_key',
          localReason: snap.localReason ?? 'لا يوجد مفتاح API صالح مفعّل',
        };
      }

      inFlightOnlineCount += 1;
      stopAllRegisteredAudio();
      notifySnapshotChanged();
      let actualModelUsed = useAppStore.getState().aiConfig.model || undefined;
      try {
        const result = await analyzeMistakesWithFarah({
          ...params,
          onModelUsed: (m) => {
            if (m) actualModelUsed = m;
          },
        });
        if (!isRequestStillCurrent(channel, req.requestId, 'online')) {
          throw new AiOrchestratorUnavailableError({
            message: 'تم تجاهل تحليل متأخر.',
            code: 'CANCELLED_OR_STALE',
          });
        }
        return { result, source: 'online', modelUsed: actualModelUsed };
      } catch (err) {
        if (!isAbortLikeError(err) && snap.aiMode === 'auto') {
          return {
            result: buildLocalMistakeAnalysis(params.mistakes),
            source: 'local',
            localReasonCode: 'online_failed',
            localReason: formatOnlineFailureReason(err),
          };
        }
        throw err;
      } finally {
        inFlightOnlineCount = Math.max(0, inFlightOnlineCount - 1);
        notifySnapshotChanged();
      }
    } finally {
      finishChannelRequest(channel, req.requestId);
    }
  },

  async askSocraticTutor(params: {
    channelKey?: string;
    studentName: string;
    level: EducationLevel;
    grade: number;
    stream?: HighSchoolStream;
    subjectName: string;
    lessonTitle: string;
    lessonSummary: string[];
    lessonExplanation: string;
    strictBookOnly?: boolean;
    sourcePage?: string;
    lesson?: CurriculumLesson | null;
    messages: TutorMessage[];
  }): Promise<string> {
    const channel = params.channelKey ?? 'socratic_tutor';
    const lastMsg = params.messages[params.messages.length - 1]?.content ?? '';
    const sig = `tutor:${params.lessonTitle}:${lastMsg.trim()}`;
    const req = beginChannelRequest(channel, sig);
    if (!req) {
      throw new AiOrchestratorUnavailableError({
        message: 'جارٍ تجهيز الرد بالفعل.',
        code: 'CANCELLED_OR_STALE',
      });
    }

    try {
      const snap = await resolveResponderSourceAsync();
      if (snap.activeSource === 'none') {
        throw new AiOrchestratorUnavailableError({
          message: NO_ONLINE_RESPONDER_MESSAGE,
          code: 'NO_ONLINE_RESPONDER',
          needsSettings: true,
          canEnableLocal: true,
        });
      }
      if (snap.activeSource === 'local') {
        const fakeLesson: CurriculumLesson = params.lesson ?? {
          id: 'local',
          title: params.lessonTitle,
          term: 1,
          estimatedMinutes: 10,
          strictBookOnly: params.strictBookOnly,
          sourcePage: params.sourcePage,
          objectives: [],
          summary: params.lessonSummary,
          explanation: {
            intro: params.lessonExplanation.slice(0, 600),
            sections: [],
          },
          mindMap: { id: 'root', label: params.lessonTitle, children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        };
        return buildLocalChatReply({
          profile: {
            id: 'local',
            name: params.studentName,
            level: params.level,
            grade: params.grade,
            stream: params.stream,
            avatar: '',
            createdAt: 0,
          },
          shareFirstNameWithAi: true,
          lesson: fakeLesson,
          taskType: 'chat',
          messages: params.messages,
        });
      }

      inFlightOnlineCount += 1;
      stopAllRegisteredAudio();
      notifySnapshotChanged();
      try {
        const reply = await askSocraticTutor(params);
        if (!isRequestStillCurrent(channel, req.requestId, 'online')) {
          throw new AiOrchestratorUnavailableError({
            message: 'تم تجاهل رد متأخر.',
            code: 'CANCELLED_OR_STALE',
          });
        }
        return reply;
      } finally {
        inFlightOnlineCount = Math.max(0, inFlightOnlineCount - 1);
        notifySnapshotChanged();
      }
    } finally {
      finishChannelRequest(channel, req.requestId);
    }
  },

  async simplifyLessonText(params: {
    level: EducationLevel;
    grade: number;
    subjectName: string;
    lessonTitle: string;
    currentText: string;
    stepDepth: number;
  }): Promise<string> {
    const channel = 'lesson_simplify';
    const sig = `simplify:${params.lessonTitle}:${params.stepDepth}`;
    const req = beginChannelRequest(channel, sig);
    if (!req) {
      throw new AiOrchestratorUnavailableError({
        message: 'جارٍ التبسيط بالفعل.',
        code: 'CANCELLED_OR_STALE',
      });
    }

    try {
      const snap = await resolveResponderSourceAsync();
      if (snap.activeSource === 'none') {
        throw new AiOrchestratorUnavailableError({
          message: NO_ONLINE_RESPONDER_MESSAGE,
          code: 'NO_ONLINE_RESPONDER',
          needsSettings: true,
          canEnableLocal: true,
        });
      }
      if (snap.activeSource === 'local') {
        const sentences = params.currentText
          .split(/(?<=[.!؟\n])\s+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 3);
        return sentences.length > 0
          ? `تبسيط محلي في خطوات:\n${sentences.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
          : params.currentText;
      }

      inFlightOnlineCount += 1;
      stopAllRegisteredAudio();
      notifySnapshotChanged();
      try {
        const res = await simplifyLessonText(params);
        if (!isRequestStillCurrent(channel, req.requestId, 'online')) {
          throw new AiOrchestratorUnavailableError({
            message: 'تم تجاهل تبسيط متأخر.',
            code: 'CANCELLED_OR_STALE',
          });
        }
        return res;
      } finally {
        inFlightOnlineCount = Math.max(0, inFlightOnlineCount - 1);
        notifySnapshotChanged();
      }
    } finally {
      finishChannelRequest(channel, req.requestId);
    }
  },

  async evaluateFeynman(params: {
    channelKey?: string;
    studentName: string;
    level: EducationLevel;
    grade: number;
    lessonTitle: string;
    lessonSummary: string[];
    studentExplanation: string;
    lesson?: CurriculumLesson | null;
  }): Promise<FeynmanResult> {
    const channel = params.channelKey ?? 'feynman_eval';
    const sig = `feynman:${params.lessonTitle}:${params.studentExplanation.trim()}`;
    const req = beginChannelRequest(channel, sig);
    if (!req) {
      throw new AiOrchestratorUnavailableError({
        message: 'جارٍ تقييم الشرح بالفعل.',
        code: 'CANCELLED_OR_STALE',
      });
    }

    try {
      const snap = await resolveResponderSourceAsync();
      if (snap.activeSource === 'none') {
        throw new AiOrchestratorUnavailableError({
          message: NO_ONLINE_RESPONDER_MESSAGE,
          code: 'NO_ONLINE_RESPONDER',
          needsSettings: true,
          canEnableLocal: true,
        });
      }
      if (snap.activeSource === 'local') {
        const fakeLesson: CurriculumLesson = params.lesson ?? {
          id: 'local',
          title: params.lessonTitle,
          term: 1,
          estimatedMinutes: 10,
          objectives: [],
          summary: params.lessonSummary,
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: params.lessonTitle, children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        };
        const ev = evaluateAnswerLocally({
          lesson: fakeLesson,
          studentAnswer: params.studentExplanation,
        });
        return {
          score: ev.score,
          strengths: ev.strengths,
          missingPoints: ev.missing,
          feedback: ev.feedback,
        };
      }

      inFlightOnlineCount += 1;
      stopAllRegisteredAudio();
      notifySnapshotChanged();
      try {
        const res = await evaluateFeynmanExplanation(params);
        if (!isRequestStillCurrent(channel, req.requestId, 'online')) {
          throw new AiOrchestratorUnavailableError({
            message: 'تم تجاهل تقييم متأخر.',
            code: 'CANCELLED_OR_STALE',
          });
        }
        return res;
      } finally {
        inFlightOnlineCount = Math.max(0, inFlightOnlineCount - 1);
        notifySnapshotChanged();
      }
    } finally {
      finishChannelRequest(channel, req.requestId);
    }
  },

  async generateLesson(params: {
    level: EducationLevel;
    grade: number;
    stream?: HighSchoolStream;
    subjectId?: string;
    subjectName: string;
    term: TermNumber;
    lessonId: string;
    lessonTitle: string;
    language: 'ar' | 'fr' | 'en';
    textbookText?: string;
    textbookImageBase64?: string;
    textbookImageMimeType?: string;
  }): Promise<CurriculumLesson> {
    const channel = 'lesson_generate';
    const sig = `gen:${params.lessonId}:${params.lessonTitle}:${Boolean(params.textbookText)}:${Boolean(params.textbookImageBase64)}`;
    const req = beginChannelRequest(channel, sig);
    if (!req) {
      throw new AiOrchestratorUnavailableError({
        message: 'جارٍ توليد الدرس بالفعل.',
        code: 'CANCELLED_OR_STALE',
      });
    }

    try {
      const snap = await resolveResponderSourceAsync();
      if (snap.activeSource === 'none') {
        throw new AiOrchestratorUnavailableError({
          message: NO_ONLINE_RESPONDER_MESSAGE,
          code: 'NO_ONLINE_RESPONDER',
          needsSettings: true,
          canEnableLocal: true,
        });
      }
      if (snap.activeSource === 'local') {
        throw new AiOrchestratorUnavailableError({
          message:
            snap.aiMode === 'local_only'
              ? 'توليد درس جديد يتطلب الاتصال بالإنترنت. يمكنك تصفح الدروس الجاهزة في الوضع المحلي أو التبديل إلى الوضع التلقائي.'
              : 'توليد درس جديد يتطلب اتصالاً بالإنترنت ومفتاح API مفعّلاً. الدروس الرسمية الجاهزة تعمل محلياً بلا إنترنت.',
          code: 'LOCAL_UNAVAILABLE_FOR_TASK',
          needsSettings: !snap.hasOnlineConfig,
        });
      }

      inFlightOnlineCount += 1;
      notifySnapshotChanged();
      try {
        const lesson = await generateAiLesson(params);
        if (!isRequestStillCurrent(channel, req.requestId, 'online')) {
          throw new AiOrchestratorUnavailableError({
            message: 'تم إلغاء توليد الدرس.',
            code: 'CANCELLED_OR_STALE',
          });
        }
        return lesson;
      } finally {
        inFlightOnlineCount = Math.max(0, inFlightOnlineCount - 1);
        notifySnapshotChanged();
      }
    } finally {
      finishChannelRequest(channel, req.requestId);
    }
  },

  async transcribeAudio(params: {
    audioBase64: string;
    mimeType: string;
    language?: 'ar' | 'fr' | 'en';
  }): Promise<string> {
    const snap = await resolveResponderSourceAsync();
    if (snap.activeSource === 'local') {
      throw new AiOrchestratorUnavailableError({
        message: 'التفريغ الصوتي السحابي غير متاح في الوضع المحلي فقط.',
        code: 'LOCAL_UNAVAILABLE_FOR_TASK',
      });
    }
    if (snap.activeSource === 'none') {
      throw new AiOrchestratorUnavailableError({
        message: NO_ONLINE_RESPONDER_MESSAGE,
        code: 'NO_ONLINE_RESPONDER',
        needsSettings: true,
        canEnableLocal: true,
      });
    }
    return transcribeAudioWithGemini(params);
  },

  isStaleOrCancelledError(err: unknown): boolean {
    return (
      err instanceof AiOrchestratorUnavailableError &&
      err.code === 'CANCELLED_OR_STALE'
    );
  },

  needsSettingsFromError(err: unknown): boolean {
    if (err instanceof AiOrchestratorUnavailableError) {
      return err.needsSettings;
    }
    if (err instanceof AiProviderError && err.isKeyError) {
      return true;
    }
    return false;
  },
};

export function useAiOrchestrator(): OrchestratorSnapshot {
  const [snapshot, setSnapshot] = useState<OrchestratorSnapshot>(() =>
    AIOrchestrator.getSnapshot()
  );

  useEffect(() => {
    return AIOrchestrator.subscribe(setSnapshot);
  }, []);

  return snapshot;
}
