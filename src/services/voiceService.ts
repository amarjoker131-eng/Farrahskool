import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  QueueStrategy,
  TextToSpeech,
  type SpeechSynthesisVoice as CapSpeechVoice,
} from '@capacitor-community/text-to-speech';
import { AIOrchestrator } from './AIOrchestrator';
import { fetchFarahCloudTts } from './aiService';
import { playGameSound } from './gameSound';
import { getEncouragementPhrase, type PhraseCategory } from './phrases';
import type { StudentProfile, VoicePreferences } from '../types/curriculum';

interface TtsSettingsNativePlugin {
  openTtsSettings(): Promise<void>;
}

const TtsSettings = registerPlugin<TtsSettingsNativePlugin>('TtsSettings');

export interface SpeechBubbleEvent {
  id: number;
  text: string;
  category: PhraseCategory;
  mood: 'positive' | 'supportive' | 'celebration' | 'greeting';
  durationMs: number;
}

export interface SpeakOptions {
  rate?: number;
  pitch?: number;
  volume?: number;
  voiceURI?: string;
  lang?: 'ar' | 'fr' | 'en';
  cloudTtsEnabled?: boolean;
  maxWaitMs?: number;
  fromQueue?: boolean;
}

export interface UnifiedVoiceInfo {
  name: string;
  lang: string;
  voiceURI: string;
  localService: boolean;
  default: boolean;
}

type BubbleListener = (event: SpeechBubbleEvent) => void;
type VoiceChangeListener = () => void;
type MissingArabicListener = (missing: boolean) => void;

const bubbleListeners = new Set<BubbleListener>();
const voiceListListeners = new Set<VoiceChangeListener>();
const missingArabicListeners = new Set<MissingArabicListener>();

let speechToken = 0;
let bubbleCounter = 0;
let cachedWebVoices: SpeechSynthesisVoice[] = [];
let webVoicesLoaded = false;
let voicesChangedBound = false;
let speechUnlocked = false;
let unlockListenersAttached = false;
let activeCloudAudio: HTMLAudioElement | null = null;
const cloudAudioCache = new Map<string, string>();
const CLOUD_CACHE_MAX = 40;

// Native Capacitor caches
let nativeVoicesChecked = false;
let cachedNativeAllVoices: CapSpeechVoice[] = [];
let cachedNativeArabicLang: string | null = null;
let nativeMissingArabic = false;
let hasNotifiedMissingArabic = false;

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isSupported(): boolean {
  if (isNativePlatform()) return true;
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

function sortArabicVoices<T extends { lang: string; name: string; localService: boolean }>(
  voices: T[]
): T[] {
  const arabic = voices.filter((v) => v.lang.toLowerCase().startsWith('ar'));
  const scoreVoice = (v: T): number => {
    const lang = v.lang.toLowerCase();
    const name = v.name.toLowerCase();
    let score = 0;
    if (lang === 'ar-dz' || lang.startsWith('ar-dz')) score += 100;
    else if (lang === 'ar-sa' || lang.startsWith('ar-sa')) score += 75;
    else if (lang === 'ar' || lang.startsWith('ar-')) score += 50;
    if (name.includes('google')) score += 20;
    if (name.includes('natural') || name.includes('neural')) score += 15;
    if (v.localService) score += 5;
    return score;
  };
  return [...arabic].sort((a, b) => scoreVoice(b) - scoreVoice(a));
}

function refreshWebVoicesCache(): void {
  if (isNativePlatform() || !isSupported()) return;
  try {
    const list = window.speechSynthesis.getVoices();
    if (list && list.length > 0) {
      cachedWebVoices = list;
      webVoicesLoaded = true;
    }
  } catch {
    // Ignore browser quirks
  }
}

function ensureVoicesListener(): void {
  if (isNativePlatform() || !isSupported() || voicesChangedBound) return;
  voicesChangedBound = true;
  refreshWebVoicesCache();
  try {
    window.speechSynthesis.addEventListener('voiceschanged', () => {
      refreshWebVoicesCache();
      voiceListListeners.forEach((cb) => cb());
    });
  } catch {
    window.speechSynthesis.onvoiceschanged = () => {
      refreshWebVoicesCache();
      voiceListListeners.forEach((cb) => cb());
    };
  }
}

export function subscribeToVoicesChanged(listener: VoiceChangeListener): () => void {
  ensureVoicesListener();
  voiceListListeners.add(listener);
  return () => {
    voiceListListeners.delete(listener);
  };
}

export function subscribeToMissingArabicVoice(listener: MissingArabicListener): () => void {
  missingArabicListeners.add(listener);
  return () => {
    missingArabicListeners.delete(listener);
  };
}

function notifyMissingArabicVoice(missing: boolean): void {
  if (missing && hasNotifiedMissingArabic) return;
  if (missing) hasNotifiedMissingArabic = true;
  missingArabicListeners.forEach((fn) => fn(missing));
}

async function probeNativeArabicOnce(): Promise<{
  supportedLang: string | null;
  allVoices: CapSpeechVoice[];
}> {
  let supportedLang: string | null = null;
  let allVoices: CapSpeechVoice[] = [];
  let supportedLanguages: string[] = [];

  try {
    const langRes = await TextToSpeech.getSupportedLanguages();
    if (Array.isArray(langRes?.languages)) {
      supportedLanguages = langRes.languages;
    }
  } catch {
    // Ignore if unavailable on device or engine still binding
  }

  try {
    const voicesRes = await TextToSpeech.getSupportedVoices();
    if (Array.isArray(voicesRes?.voices)) {
      allVoices = voicesRes.voices;
    }
  } catch {
    // Ignore if unavailable on device or engine still binding
  }

  const candidates = ['ar-DZ', 'ar-SA', 'ar'];
  for (const cand of candidates) {
    try {
      const check = await TextToSpeech.isLanguageSupported({ lang: cand });
      if (check?.supported) {
        supportedLang = cand;
        break;
      }
    } catch {
      // Try next candidate
    }
  }

  if (!supportedLang && supportedLanguages.length > 0) {
    const normalized = supportedLanguages.map((l) => l.toLowerCase());
    const dzIdx = normalized.findIndex((l) => l.startsWith('ar-dz'));
    const saIdx = normalized.findIndex((l) => l.startsWith('ar-sa'));
    const anyArIdx = normalized.findIndex((l) => l === 'ar' || l.startsWith('ar-'));
    const matchIdx = dzIdx >= 0 ? dzIdx : saIdx >= 0 ? saIdx : anyArIdx;
    if (matchIdx >= 0) {
      supportedLang = supportedLanguages[matchIdx];
    }
  }

  if (!supportedLang && allVoices.length > 0) {
    const sorted = sortArabicVoices(allVoices);
    if (sorted[0]) {
      supportedLang = sorted[0].lang;
    }
  }

  return { supportedLang, allVoices };
}

async function resolveNativeArabicSupport(forceRefresh = false): Promise<{
  supportedLang: string | null;
  arabicVoices: UnifiedVoiceInfo[];
}> {
  if (nativeVoicesChecked && !forceRefresh) {
    return {
      supportedLang: cachedNativeArabicLang,
      arabicVoices: sortArabicVoices(cachedNativeAllVoices),
    };
  }

  let probe = await probeNativeArabicOnce();
  // Android TextToSpeech binds asynchronously on cold start; retry briefly if empty
  for (let attempt = 0; attempt < 2 && !probe.supportedLang && probe.allVoices.length === 0; attempt++) {
    await new Promise((r) => window.setTimeout(r, 350));
    probe = await probeNativeArabicOnce();
  }

  const { supportedLang, allVoices } = probe;
  cachedNativeAllVoices = allVoices;
  cachedNativeArabicLang = supportedLang;
  nativeVoicesChecked = true;
  nativeMissingArabic = !supportedLang;
  if (nativeMissingArabic) {
    notifyMissingArabicVoice(true);
  }
  voiceListListeners.forEach((cb) => cb());

  return {
    supportedLang,
    arabicVoices: sortArabicVoices(allVoices),
  };
}

export async function waitForVoices(timeoutMs = 1200): Promise<UnifiedVoiceInfo[]> {
  if (isNativePlatform()) {
    await resolveNativeArabicSupport();
    return getVoices();
  }
  if (!isSupported()) return [];
  ensureVoicesListener();
  refreshWebVoicesCache();
  if (webVoicesLoaded && cachedWebVoices.length > 0) {
    return getVoices();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      refreshWebVoicesCache();
      unsub();
      window.clearTimeout(timer);
      resolve(getVoices());
    };
    const unsub = subscribeToVoicesChanged(finish);
    const timer = window.setTimeout(finish, timeoutMs);
  });
}

export function getVoices(): UnifiedVoiceInfo[] {
  if (isNativePlatform()) {
    return cachedNativeAllVoices.map((v) => ({
      name: v.name,
      lang: v.lang,
      voiceURI: v.voiceURI,
      localService: v.localService,
      default: v.default,
    }));
  }
  if (!isSupported()) return [];
  ensureVoicesListener();
  refreshWebVoicesCache();
  return cachedWebVoices.map((v) => ({
    name: v.name,
    lang: v.lang,
    voiceURI: v.voiceURI,
    localService: v.localService,
    default: v.default,
  }));
}

export function getArabicVoices(): UnifiedVoiceInfo[] {
  return sortArabicVoices(getVoices());
}

export function hasArabicVoice(): boolean {
  if (isNativePlatform()) {
    if (!nativeVoicesChecked) return true; // Optimistic until native probe finishes
    return Boolean(cachedNativeArabicLang) || getArabicVoices().length > 0;
  }
  return getArabicVoices().length > 0;
}

export async function checkArabicVoiceAvailable(forceRefresh = false): Promise<boolean> {
  if (forceRefresh) {
    hasNotifiedMissingArabic = false;
  }

  if (isNativePlatform()) {
    const res = await resolveNativeArabicSupport(forceRefresh);
    const ok = Boolean(res.supportedLang) || res.arabicVoices.length > 0;
    if (!ok) {
      notifyMissingArabicVoice(true);
    } else {
      hasNotifiedMissingArabic = false;
      notifyMissingArabicVoice(false);
    }
    return ok;
  }

  await waitForVoices(1000);
  const ok = !webVoicesLoaded || cachedWebVoices.length === 0 || getArabicVoices().length > 0;
  if (webVoicesLoaded && cachedWebVoices.length > 0 && getArabicVoices().length === 0) {
    notifyMissingArabicVoice(true);
    return false;
  }
  hasNotifiedMissingArabic = false;
  notifyMissingArabicVoice(false);
  return ok;
}

export async function openDeviceTtsSettings(): Promise<boolean> {
  if (!isNativePlatform()) return false;
  try {
    await TtsSettings.openTtsSettings();
    return true;
  } catch {
    try {
      await TextToSpeech.openInstall();
      return true;
    } catch {
      return false;
    }
  }
}

export function pickBestArabicVoice(preferredVoiceURI?: string): UnifiedVoiceInfo | null {
  const arabic = getArabicVoices();
  if (arabic.length === 0) return null;
  if (preferredVoiceURI) {
    const exact = arabic.find((v) => v.voiceURI === preferredVoiceURI);
    if (exact) return exact;
  }
  return arabic[0] ?? null;
}

/**
 * يفك قفل الصوت في متصفحات الهواتف (Chrome Android و Safari iOS) عند أول لمسة من المستخدم
 */
export function unlockSpeechOnGesture(): void {
  if (speechUnlocked || isNativePlatform() || !isSupported()) return;
  speechUnlocked = true;
  ensureVoicesListener();
  try {
    const u = new SpeechSynthesisUtterance('');
    u.volume = 0;
    u.rate = 1;
    window.speechSynthesis.speak(u);
  } catch {
    // Ignore browser audio gate errors
  }
}

export function attachGlobalSpeechUnlock(): void {
  if (typeof window === 'undefined' || unlockListenersAttached) return;
  unlockListenersAttached = true;
  if (isNativePlatform()) {
    void resolveNativeArabicSupport();
    return;
  }
  ensureVoicesListener();

  const onFirstGesture = () => {
    unlockSpeechOnGesture();
    window.removeEventListener('pointerdown', onFirstGesture);
    window.removeEventListener('keydown', onFirstGesture);
    window.removeEventListener('touchstart', onFirstGesture);
  };

  window.addEventListener('pointerdown', onFirstGesture, { passive: true });
  window.addEventListener('keydown', onFirstGesture, { passive: true });
  window.addEventListener('touchstart', onFirstGesture, { passive: true });
}

export function cancel(): void {
  speechToken += 1;
  if (activeCloudAudio) {
    try {
      activeCloudAudio.pause();
      activeCloudAudio.currentTime = 0;
    } catch {
      // Ignore
    }
    activeCloudAudio = null;
  }
  if (isNativePlatform()) {
    try {
      void TextToSpeech.stop().catch(() => {});
    } catch {
      // Ignore
    }
    return;
  }
  if (isSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}

AIOrchestrator.registerAudioStopper(() => cancel());

export function subscribeToSpeechBubble(listener: BubbleListener): () => void {
  bubbleListeners.add(listener);
  return () => {
    bubbleListeners.delete(listener);
  };
}

function emitSpeechBubble(event: Omit<SpeechBubbleEvent, 'id'>): void {
  const payload: SpeechBubbleEvent = {
    ...event,
    id: ++bubbleCounter,
  };
  bubbleListeners.forEach((fn) => fn(payload));
}

async function tryPlayCloudTts(
  text: string,
  volume: number,
  rate: number,
  token: number,
  maxWaitMs: number
): Promise<boolean> {
  if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return false;
  }

  let dataUrl = cloudAudioCache.get(text);
  if (!dataUrl) {
    try {
      const controller = new AbortController();
      const fetchTimer = window.setTimeout(() => controller.abort(), 3500);
      const fetched = await fetchFarahCloudTts(text, controller.signal);
      window.clearTimeout(fetchTimer);

      if (!fetched) return false;
      dataUrl = fetched;

      if (cloudAudioCache.size >= CLOUD_CACHE_MAX) {
        const oldest = cloudAudioCache.keys().next().value;
        if (oldest) cloudAudioCache.delete(oldest);
      }
      cloudAudioCache.set(text, dataUrl);
    } catch {
      return false;
    }
  }

  if (token !== speechToken) return true;

  return new Promise((resolve) => {
    try {
      const audio = new Audio(dataUrl);
      audio.volume = Math.max(0, Math.min(1, volume));
      audio.playbackRate = Math.max(0.7, Math.min(1.3, rate / 0.9));
      activeCloudAudio = audio;

      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(waitTimer);
        if (activeCloudAudio === audio) {
          activeCloudAudio = null;
        }
        resolve(ok);
      };

      const waitTimer = window.setTimeout(() => finish(true), maxWaitMs);
      audio.onended = () => finish(true);
      audio.onerror = () => finish(false);
      audio.play().catch(() => finish(false));
    } catch {
      resolve(false);
    }
  });
}

async function speakNative(
  text: string,
  options: {
    rate: number;
    pitch: number;
    volume: number;
    voiceURI?: string;
    lang?: 'ar' | 'fr' | 'en';
    maxWaitMs: number;
  },
  myToken: number
): Promise<boolean> {
  try {
    try {
      await TextToSpeech.stop();
    } catch {
      // Ignore stop error if nothing was playing or engine still initializing
    }
    if (myToken !== speechToken || !AIOrchestrator.canUseLocalVoice()) return false;

    const targetLang = options.lang ?? 'ar';
    let langToUse = targetLang === 'fr' ? 'fr-FR' : targetLang === 'en' ? 'en-US' : 'ar-SA';
    if (targetLang === 'ar') {
      const { supportedLang } = await resolveNativeArabicSupport();
      if (myToken !== speechToken || !AIOrchestrator.canUseLocalVoice()) return false;

      if (nativeMissingArabic && !supportedLang) {
        notifyMissingArabicVoice(true);
        return false;
      }
      langToUse = supportedLang || 'ar-SA';
    }

    let voiceIndex = -1;
    if (options.voiceURI && cachedNativeAllVoices.length > 0) {
      // Plugin orders getSupportedVoices() alphabetically by native voiceURI/name
      voiceIndex = cachedNativeAllVoices.findIndex((v) => v.voiceURI === options.voiceURI);
    }

    const attemptSpeak = async (retryOnInit: boolean): Promise<boolean> => {
      if (myToken !== speechToken) return true;
      let settled = false;
      return await new Promise<boolean>((resolve) => {
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(guardTimer);
          resolve(ok);
        };

        const guardTimer = window.setTimeout(() => finish(true), options.maxWaitMs);

        TextToSpeech.speak({
          text,
          lang: langToUse,
          rate: Math.max(0.5, Math.min(1.4, options.rate)),
          pitch: Math.max(0.7, Math.min(1.3, options.pitch)),
          volume: Math.max(0, Math.min(1, options.volume)),
          category: 'ambient',
          queueStrategy: QueueStrategy.Flush,
          ...(voiceIndex >= 0 ? { voice: voiceIndex } : {}),
        })
          .then(() => finish(true))
          .catch(async (err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err ?? '');
            if (retryOnInit && msg.toLowerCase().includes('not yet initialized')) {
              window.clearTimeout(guardTimer);
              await new Promise((r) => window.setTimeout(r, 300));
              if (!settled) {
                settled = true;
                resolve(await attemptSpeak(false));
              }
              return;
            }
            if (targetLang === 'ar' && (msg.toLowerCase().includes('not supported') || !langToUse)) {
              nativeMissingArabic = true;
              notifyMissingArabicVoice(true);
            }
            finish(false);
          });
      });
    };

    return await attemptSpeak(true);
  } catch {
    notifyMissingArabicVoice(true);
    return false;
  }
}

/**
 * ينطق النص العربي مباشرة بعد إلغاء أي نطق سابق لمنع التداخل.
 * يعمل في APK (Capacitor TextToSpeech) وفي المتصفح (Web Speech API).
 * يرجع Promise ينتهي عند انتهاء النطق أو بعد `maxWaitMs` (الافتراضي 1500ms).
 */
export async function speak(text: string, options: SpeakOptions = {}): Promise<boolean> {
  const trimmed = text.trim();
  if (!trimmed) return false;

  const {
    rate = 0.9,
    pitch = 1.0,
    volume = 1.0,
    voiceURI,
    lang = 'ar',
    cloudTtsEnabled = false,
    maxWaitMs = 1500,
    fromQueue = false,
  } = options;

  if (fromQueue) {
    cancel();
  } else {
    AIOrchestrator.stopAllSpeech();
  }
  const myToken = speechToken;

  if (cloudTtsEnabled && AIOrchestrator.canUseCloudVoice()) {
    const playedCloud = await tryPlayCloudTts(trimmed, volume, rate, myToken, maxWaitMs);
    if (playedCloud || myToken !== speechToken) {
      return playedCloud;
    }
  }

  // Enforce Single Responder: never start device local TTS if local is disabled or an online AI request is in flight
  if (!AIOrchestrator.canUseLocalVoice()) {
    return false;
  }

  if (isNativePlatform()) {
    return speakNative(trimmed, { rate, pitch, volume, voiceURI, lang, maxWaitMs }, myToken);
  }

  if (!isSupported()) return false;

  await waitForVoices(700);
  if (myToken !== speechToken || !AIOrchestrator.canUseLocalVoice()) return false;

  const nativeVoices = window.speechSynthesis.getVoices();
  let matchedNativeWebVoice: SpeechSynthesisVoice | null = null;

  if (lang === 'ar') {
    const arabicVoice = pickBestArabicVoice(voiceURI);
    if (webVoicesLoaded && cachedWebVoices.length > 0 && !arabicVoice) {
      notifyMissingArabicVoice(true);
      return false;
    }
    matchedNativeWebVoice = arabicVoice
      ? nativeVoices.find((v) => v.voiceURI === arabicVoice.voiceURI) ?? null
      : null;
  } else {
    const prefix = lang === 'fr' ? 'fr' : 'en';
    matchedNativeWebVoice =
      nativeVoices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ?? null;
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(guardTimer);
      resolve(ok);
    };

    const guardTimer = window.setTimeout(() => finish(true), maxWaitMs);

    try {
      const utterance = new SpeechSynthesisUtterance(trimmed);
      utterance.lang =
        matchedNativeWebVoice?.lang ||
        (lang === 'fr' ? 'fr-FR' : lang === 'en' ? 'en-US' : 'ar-DZ');
      if (matchedNativeWebVoice) {
        utterance.voice = matchedNativeWebVoice;
      }
      utterance.rate = Math.max(0.6, Math.min(1.35, rate));
      utterance.pitch = Math.max(0.8, Math.min(1.3, pitch));
      utterance.volume = Math.max(0, Math.min(1, volume));
      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);

      window.speechSynthesis.speak(utterance);
    } catch {
      finish(false);
    }
  });
}

function getCategoryMood(category: PhraseCategory): SpeechBubbleEvent['mood'] {
  switch (category) {
    case 'wrong':
      return 'supportive';
    case 'streak':
    case 'complete':
      return 'celebration';
    case 'welcome':
    case 'return_absent':
    case 'break':
      return 'greeting';
    default:
      return 'positive';
  }
}

export interface EncourageStudentParams {
  category: PhraseCategory;
  profile: StudentProfile | null;
  prefs: VoicePreferences;
  nightBeforeExamMode?: boolean;
  pomodoroFocusRunning?: boolean;
  gameMuted?: boolean;
  streakCount?: number;
  isRapidAnswer?: boolean;
  isSpecialEvent?: boolean;
  maxWaitMs?: number;
  fallbackSound?: boolean;
}

/**
 * المنسق الذكي للتشجيع الصوتي والشخصي (يعمل في APK والمتصفح معاً):
 * - يحترم صمت الاختبار / ليلة الامتحان / مؤقت التركيز / كتم الصوت
 * - يطبق ذكاء الطور الدراسي (الابتدائي والمتوسط: شامل، الثانوي: الإنجازات والسلاسل فقط افتراضياً)
 * - يعرض فقاعة فرح دائماً، ويشغل صوت تأثير محلي خفيف (ding / نجاح / نجمة / فوز) عند غياب الصوت العربي
 */
export async function encourageStudent({
  category,
  profile,
  prefs,
  nightBeforeExamMode = false,
  pomodoroFocusRunning = false,
  gameMuted = false,
  streakCount = 0,
  isRapidAnswer = false,
  isSpecialEvent = false,
  maxWaitMs = 1500,
  fallbackSound = false,
}: EncourageStudentParams): Promise<{ spoken: boolean; phrase: string | null }> {
  // Single Responder guard: when local AI is stopped or an online request is pending, never trigger local encouragement
  if (!AIOrchestrator.canUseLocalEncouragement()) {
    return { spoken: false, phrase: null };
  }

  if (!prefs.enabled || prefs.appMuted || gameMuted) {
    return { spoken: false, phrase: null };
  }

  if ((nightBeforeExamMode || pomodoroFocusRunning) && !prefs.allowInExamMode && category !== 'break') {
    return { spoken: false, phrase: null };
  }

  const effectiveMode =
    prefs.mode === 'auto'
      ? profile?.level === 'high'
        ? 'moderate'
        : 'full'
      : prefs.mode;

  const highImpactCategories: PhraseCategory[] = [
    'streak',
    'complete',
    'welcome',
    'return_absent',
    'break',
  ];
  if (effectiveMode === 'moderate' && !highImpactCategories.includes(category) && !isSpecialEvent) {
    return { spoken: false, phrase: null };
  }

  const resolvedCategory: PhraseCategory =
    category === 'correct' && isRapidAnswer ? 'quickCorrect' : category;

  const phrase = getEncouragementPhrase({
    category: resolvedCategory,
    studentName: profile?.name,
    gender: profile?.gender ?? 'unspecified',
    streakCount: Math.max(3, streakCount),
    darijaEnabled: prefs.darijaEnabled,
  });

  emitSpeechBubble({
    text: phrase,
    category: resolvedCategory,
    mood: getCategoryMood(resolvedCategory),
    durationMs: isRapidAnswer ? 1700 : 2300,
  });

  const levelPitch =
    profile?.level === 'primary' ? 1.05 : profile?.level === 'middle' ? 1.02 : 1.0;

  const didSpeak = await speak(phrase, {
    rate: prefs.rate,
    pitch: levelPitch,
    volume: prefs.volume,
    voiceURI: prefs.voiceURI,
    cloudTtsEnabled: prefs.cloudTtsEnabled,
    maxWaitMs,
  });

  if (!didSpeak && AIOrchestrator.canUseLocalEncouragement()) {
    // Always provide a gentle local MP3 sound effect (ding / star / victory) when Arabic TTS isn't available
    const effect =
      resolvedCategory === 'wrong'
        ? 'ding'
        : resolvedCategory === 'complete'
          ? 'victory'
          : resolvedCategory === 'streak'
            ? 'star'
            : fallbackSound
              ? 'correct'
              : 'ding';
    playGameSound(effect, false, prefs.volume);
  }

  return { spoken: didSpeak, phrase };
}

export const voiceService = {
  speak,
  cancel,
  isSupported,
  isNativePlatform,
  getVoices,
  getArabicVoices,
  hasArabicVoice,
  waitForVoices,
  checkArabicVoiceAvailable,
  openDeviceTtsSettings,
  unlockSpeechOnGesture,
  attachGlobalSpeechUnlock,
  subscribeToVoicesChanged,
  subscribeToMissingArabicVoice,
  subscribeToSpeechBubble,
  encourageStudent,
};
