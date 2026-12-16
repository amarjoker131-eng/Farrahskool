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
  /** يسمح باستعمال صوت الجهاز لقراءة ردود المساعد حتى في وضع الإنترنت فقط */
  allowInOnlineMode?: boolean;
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
let sharedAudioContext: AudioContext | null = null;
let activeCloudAudio: HTMLAudioElement | null = null;
let activeCloudSourceNode: AudioBufferSourceNode | null = null;
let activeCloudObjectUrl: string | null = null;
const cloudAudioCache = new Map<string, { audioBase64: string; mimeType: string }>();
const CLOUD_CACHE_MAX = 40;

export function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|www\.)[^)]+\)/gi, '$1')
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
    .replace(/\$\$/g, ' ')
    .replace(/\$/g, ' ')
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '$1 على $2')
    .replace(/\\times/g, ' ضرب ')
    .replace(/\\sqrt/g, ' جذر ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/^\s*[-*•]+\s+/gm, ' ')
    .replace(/[*_`#>~]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu, ' ')
    .replace(/[(){}[\]«»"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  const bufCtor = (globalThis as unknown as { Buffer?: { from: (s: string, enc: string) => Uint8Array } }).Buffer;
  if (bufCtor) {
    return new Uint8Array(bufCtor.from(clean, 'base64'));
  }
  return new Uint8Array(0);
}

function encodeBytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }
  const bufCtor = (globalThis as unknown as { Buffer?: { from: (b: Uint8Array) => { toString: (e: string) => string } } }).Buffer;
  if (bufCtor) {
    return bufCtor.from(bytes).toString('base64');
  }
  return '';
}

function hasRiffWaveHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x41 && // A
    bytes[10] === 0x56 && // V
    bytes[11] === 0x45 // E
  );
}

export function buildWavBytesFromPcm(
  pcmBytes: Uint8Array,
  sampleRate = 24000,
  channels = 1,
  bitsPerSample = 16
): Uint8Array {
  if (hasRiffWaveHeader(pcmBytes)) return pcmBytes;
  const header = new Uint8Array(44);
  const view = new DataView(header.buffer);
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;

  // RIFF chunk descriptor
  header[0] = 0x52; header[1] = 0x49; header[2] = 0x46; header[3] = 0x46; // RIFF
  view.setUint32(4, 36 + pcmBytes.length, true);
  header[8] = 0x57; header[9] = 0x41; header[10] = 0x56; header[11] = 0x45; // WAVE
  // fmt sub-chunk
  header[12] = 0x66; header[13] = 0x6d; header[14] = 0x74; header[15] = 0x20; // fmt
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  // data sub-chunk
  header[36] = 0x64; header[37] = 0x61; header[38] = 0x74; header[39] = 0x61; // data
  view.setUint32(40, pcmBytes.length, true);

  const out = new Uint8Array(44 + pcmBytes.length);
  out.set(header, 0);
  out.set(pcmBytes, 44);
  return out;
}

export function ensurePlayableAudio(
  audioBase64: string,
  mimeType: string
): {
  url: string;
  bytes: Uint8Array;
  mimeType: string;
  isObjectUrl: boolean;
} {
  const rawBytes = decodeBase64ToBytes(audioBase64);
  const lower = (mimeType || '').toLowerCase();
  const isCompressedKnown =
    lower.includes('mpeg') ||
    lower.includes('mp3') ||
    lower.includes('ogg') ||
    lower.includes('webm') ||
    lower.includes('mp4') ||
    lower.includes('aac') ||
    lower.includes('flac');

  const needsWavWrap =
    !isCompressedKnown &&
    (!hasRiffWaveHeader(rawBytes) || lower.includes('pcm') || lower.includes('l16') || lower.includes('raw'));

  let finalBytes = rawBytes;
  let finalMime = mimeType || 'audio/wav';
  if (needsWavWrap && !hasRiffWaveHeader(rawBytes)) {
    const rateMatch = lower.match(/rate=(\d+)/);
    const sampleRate = rateMatch ? Math.max(8000, Number(rateMatch[1]) || 24000) : 24000;
    finalBytes = buildWavBytesFromPcm(rawBytes, sampleRate, 1, 16);
    finalMime = 'audio/wav';
  } else if (hasRiffWaveHeader(rawBytes)) {
    finalMime = 'audio/wav';
  }

  if (
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function' &&
    typeof Blob !== 'undefined'
  ) {
    const copy = new Uint8Array(finalBytes.length);
    copy.set(finalBytes);
    const blob = new Blob([copy.buffer], { type: finalMime });
    return {
      url: URL.createObjectURL(blob),
      bytes: finalBytes,
      mimeType: finalMime,
      isObjectUrl: true,
    };
  }

  const reEncoded = needsWavWrap ? encodeBytesToBase64(finalBytes) : audioBase64;
  return {
    url: `data:${finalMime};base64,${reEncoded}`,
    bytes: finalBytes,
    mimeType: finalMime,
    isObjectUrl: false,
  };
}

export function getOrUnlockAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
      sharedAudioContext = new Ctx();
    }
    if (sharedAudioContext.state === 'suspended') {
      void sharedAudioContext.resume().catch(() => {});
    }
    return sharedAudioContext;
  } catch {
    return null;
  }
}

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
  const ctx = getOrUnlockAudioContext();
  if (ctx) {
    try {
      const buffer = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore silent unlock error
    }
  }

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
  } else {
    ensureVoicesListener();
  }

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
  if (activeCloudSourceNode) {
    try {
      activeCloudSourceNode.stop();
    } catch {
      // Ignore
    }
    activeCloudSourceNode = null;
  }
  if (activeCloudAudio) {
    try {
      activeCloudAudio.pause();
      activeCloudAudio.currentTime = 0;
    } catch {
      // Ignore
    }
    activeCloudAudio = null;
  }
  if (activeCloudObjectUrl && typeof URL !== 'undefined') {
    try {
      URL.revokeObjectURL(activeCloudObjectUrl);
    } catch {
      // Ignore
    }
    activeCloudObjectUrl = null;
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

async function playCloudBytesViaWebAudio(
  bytes: Uint8Array,
  rate: number,
  volume: number,
  token: number,
  maxWaitMs: number
): Promise<boolean> {
  const ctx = getOrUnlockAudioContext();
  if (!ctx || bytes.length === 0 || token !== speechToken) return false;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const bufCopy = new Uint8Array(bytes.length);
    bufCopy.set(bytes);
    const decoded = await ctx.decodeAudioData(bufCopy.buffer);
    if (token !== speechToken) return true;

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = decoded;
      src.playbackRate.value = Math.max(0.7, Math.min(1.35, rate / 0.95));
      gain.gain.value = Math.max(0, Math.min(1, volume));
      src.connect(gain);
      gain.connect(ctx.destination);
      activeCloudSourceNode = src;

      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(guard);
        if (activeCloudSourceNode === src) activeCloudSourceNode = null;
        resolve(ok);
      };

      const guard = window.setTimeout(() => finish(true), maxWaitMs);
      src.onended = () => finish(true);
      try {
        src.start(0);
      } catch {
        finish(false);
      }
    });
  } catch {
    return false;
  }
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

  let cached = cloudAudioCache.get(text);
  if (!cached) {
    try {
      const controller = new AbortController();
      const fetchTimer = window.setTimeout(() => controller.abort(), 5000);
      const fetched = await fetchFarahCloudTts(text, controller.signal);
      window.clearTimeout(fetchTimer);

      if (!fetched?.audioBase64) return false;
      cached = { audioBase64: fetched.audioBase64, mimeType: fetched.mimeType };

      if (cloudAudioCache.size >= CLOUD_CACHE_MAX) {
        const oldest = cloudAudioCache.keys().next().value;
        if (oldest) cloudAudioCache.delete(oldest);
      }
      cloudAudioCache.set(text, cached);
    } catch {
      return false;
    }
  }

  if (token !== speechToken) return true;

  const playable = ensurePlayableAudio(cached.audioBase64, cached.mimeType);
  if (playable.isObjectUrl) {
    activeCloudObjectUrl = playable.url;
  }

  const htmlOk = await new Promise<boolean>((resolve) => {
    try {
      const audio = new Audio(playable.url);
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

  if (htmlOk) {
    if (playable.isObjectUrl && typeof URL !== 'undefined') {
      try {
        URL.revokeObjectURL(playable.url);
      } catch {
        // Ignore
      }
      if (activeCloudObjectUrl === playable.url) activeCloudObjectUrl = null;
    }
    return true;
  }

  if (playable.isObjectUrl && typeof URL !== 'undefined') {
    try {
      URL.revokeObjectURL(playable.url);
    } catch {
      // Ignore
    }
    if (activeCloudObjectUrl === playable.url) activeCloudObjectUrl = null;
  }

  if (token !== speechToken) return true;
  return playCloudBytesViaWebAudio(playable.bytes, rate, volume, token, maxWaitMs);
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
    allowInOnlineMode: boolean;
  },
  myToken: number
): Promise<boolean> {
  const canSpeak = () =>
    options.allowInOnlineMode
      ? AIOrchestrator.canUseDeviceTtsForReply()
      : AIOrchestrator.canUseLocalVoice();

  try {
    try {
      await TextToSpeech.stop();
    } catch {
      // Ignore stop error if nothing was playing or engine still initializing
    }
    if (myToken !== speechToken || !canSpeak()) return false;

    const targetLang = options.lang ?? 'ar';
    let langToUse = targetLang === 'fr' ? 'fr-FR' : targetLang === 'en' ? 'en-US' : 'ar-SA';
    if (targetLang === 'ar') {
      const { supportedLang } = await resolveNativeArabicSupport();
      if (myToken !== speechToken || !canSpeak()) return false;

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
 * ينظف النص تلقائياً من Markdown والرموز والروابط قبل النطق.
 * يعمل في APK (Capacitor TextToSpeech) وفي المتصفح (Web Speech API).
 */
export async function speak(text: string, options: SpeakOptions = {}): Promise<boolean> {
  const cleaned = cleanTextForSpeech(text);
  if (!cleaned) return false;

  const {
    rate = 0.9,
    pitch = 1.0,
    volume = 1.0,
    voiceURI,
    lang = 'ar',
    cloudTtsEnabled = false,
    maxWaitMs = 1500,
    fromQueue = false,
    allowInOnlineMode = false,
  } = options;

  if (fromQueue) {
    cancel();
  } else {
    AIOrchestrator.stopAllSpeech();
  }
  const myToken = speechToken;

  if (cloudTtsEnabled && AIOrchestrator.canUseCloudVoice()) {
    const playedCloud = await tryPlayCloudTts(cleaned, volume, rate, myToken, maxWaitMs);
    if (playedCloud || myToken !== speechToken) {
      return playedCloud;
    }
  }

  const canSpeakDevice = allowInOnlineMode
    ? AIOrchestrator.canUseDeviceTtsForReply()
    : AIOrchestrator.canUseLocalVoice();

  if (!canSpeakDevice) {
    return false;
  }

  if (isNativePlatform()) {
    return speakNative(
      cleaned,
      { rate, pitch, volume, voiceURI, lang, maxWaitMs, allowInOnlineMode },
      myToken
    );
  }

  if (!isSupported()) return false;

  await waitForVoices(700);
  const canStillSpeak = allowInOnlineMode
    ? AIOrchestrator.canUseDeviceTtsForReply()
    : AIOrchestrator.canUseLocalVoice();
  if (myToken !== speechToken || !canStillSpeak) return false;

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
      const utterance = new SpeechSynthesisUtterance(cleaned);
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
  cleanTextForSpeech,
  ensurePlayableAudio,
  buildWavBytesFromPcm,
  getOrUnlockAudioContext,
};
