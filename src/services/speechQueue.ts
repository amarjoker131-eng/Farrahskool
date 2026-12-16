import { AIOrchestrator } from './AIOrchestrator';
import { fetchFarahCloudTts, type FarahCloudTtsAudio } from './aiService';
import {
  cleanTextForSpeech,
  ensurePlayableAudio,
  getOrUnlockAudioContext,
  voiceService,
} from './voiceService';
import type { AssistantVoiceSource } from '../types/curriculum';

export { cleanTextForSpeech };

export interface SpeechQueueState {
  status: 'idle' | 'playing' | 'paused';
  activeMessageId: string | null;
  sentences: string[];
  currentIndex: number;
  usingCloudTts: boolean;
  fellBackToDevice: boolean;
  missingArabicVoice: boolean;
}

export interface SpeechQueueOptions {
  messageId?: string;
  voiceSource: AssistantVoiceSource;
  rate: number;
  volume: number;
  voiceURI?: string;
  muted?: boolean;
}

type QueueListener = (state: SpeechQueueState) => void;

const listeners = new Set<QueueListener>();
const cloudAudioCache = new Map<string, FarahCloudTtsAudio>();
const MAX_CACHE = 60;

let state: SpeechQueueState = {
  status: 'idle',
  activeMessageId: null,
  sentences: [],
  currentIndex: 0,
  usingCloudTts: false,
  fellBackToDevice: false,
  missingArabicVoice: false,
};

let currentOpts: SpeechQueueOptions | null = null;
let queueToken = 0;
let activeAudio: HTMLAudioElement | null = null;
let activeSourceNode: AudioBufferSourceNode | null = null;
let activeObjectUrl: string | null = null;
let abortCtrl: AbortController | null = null;
let resolveCurrentRun: (() => void) | null = null;

function emit() {
  const snapshot = { ...state, sentences: [...state.sentences] };
  listeners.forEach((fn) => fn(snapshot));
}

export function splitIntoSentences(raw: string): string[] {
  const cleaned = cleanTextForSpeech(raw);
  if (!cleaned) return [];
  const parts = cleaned
    .split(/(?<=[.!؟?\n؛])\s+|(?<=[،])\s+(?=.{24,})/)
    .map((s) => s.trim())
    .filter(Boolean);

  const merged: string[] = [];
  for (const part of parts) {
    if (merged.length > 0 && merged[merged.length - 1].length < 28) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${part}`;
    } else if (part.length > 420) {
      for (let i = 0; i < part.length; i += 360) {
        merged.push(part.slice(i, i + 360).trim());
      }
    } else {
      merged.push(part);
    }
  }
  return merged;
}

function revokeActiveObjectUrl(): void {
  if (activeObjectUrl && typeof URL !== 'undefined') {
    try {
      URL.revokeObjectURL(activeObjectUrl);
    } catch {
      // Ignore
    }
    activeObjectUrl = null;
  }
}

function stopPlaybackHardware(): void {
  if (abortCtrl) {
    try {
      abortCtrl.abort();
    } catch {
      // Ignore
    }
    abortCtrl = null;
  }
  if (activeSourceNode) {
    try {
      activeSourceNode.stop();
    } catch {
      // Ignore
    }
    activeSourceNode = null;
  }
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {
      // Ignore
    }
    activeAudio = null;
  }
  revokeActiveObjectUrl();
  voiceService.cancel();
}

async function getCloudAudio(
  sentence: string,
  signal: AbortSignal
): Promise<FarahCloudTtsAudio | null> {
  const cached = cloudAudioCache.get(sentence);
  if (cached) return cached;
  const fetched = await fetchFarahCloudTts(sentence, signal);
  if (fetched?.audioBase64) {
    if (cloudAudioCache.size >= MAX_CACHE) {
      const oldest = cloudAudioCache.keys().next().value;
      if (oldest) cloudAudioCache.delete(oldest);
    }
    cloudAudioCache.set(sentence, fetched);
    return fetched;
  }
  return null;
}

async function playBytesViaWebAudio(
  bytes: Uint8Array,
  rate: number,
  volume: number,
  myToken: number
): Promise<boolean> {
  const ctx = getOrUnlockAudioContext();
  if (!ctx || bytes.length === 0 || myToken !== queueToken) return false;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const decoded = await ctx.decodeAudioData(copy.buffer);
    if (myToken !== queueToken) return false;

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = decoded;
      src.playbackRate.value = Math.max(0.7, Math.min(1.35, rate / 0.95));
      gain.gain.value = Math.max(0, Math.min(1, volume));
      src.connect(gain);
      gain.connect(ctx.destination);
      activeSourceNode = src;

      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(guard);
        if (activeSourceNode === src) activeSourceNode = null;
        resolve(ok);
      };

      const guard = window.setTimeout(() => done(true), 25000);
      src.onended = () => done(true);
      try {
        src.start(0);
      } catch {
        done(false);
      }
    });
  } catch {
    return false;
  }
}

async function playCloudAudio(
  audioData: FarahCloudTtsAudio,
  rate: number,
  volume: number,
  myToken: number
): Promise<boolean> {
  const playable = ensurePlayableAudio(audioData.audioBase64, audioData.mimeType);
  if (playable.isObjectUrl) {
    activeObjectUrl = playable.url;
  }

  const htmlOk = await new Promise<boolean>((resolve) => {
    try {
      const audio = new Audio(playable.url);
      audio.volume = Math.max(0, Math.min(1, volume));
      audio.playbackRate = Math.max(0.7, Math.min(1.35, rate / 0.95));
      activeAudio = audio;

      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(guard);
        if (activeAudio === audio) activeAudio = null;
        resolve(ok);
      };

      const guard = window.setTimeout(() => done(true), 25000);
      audio.onended = () => done(true);
      audio.onerror = () => done(false);
      if (myToken !== queueToken) {
        done(false);
        return;
      }
      audio.play().catch(() => done(false));
    } catch {
      resolve(false);
    }
  });

  revokeActiveObjectUrl();
  if (htmlOk) return true;
  if (myToken !== queueToken) return false;
  return playBytesViaWebAudio(playable.bytes, rate, volume, myToken);
}

async function runQueueFromIndex(startIdx: number, myToken: number): Promise<void> {
  if (!currentOpts) return;

  for (let i = startIdx; i < state.sentences.length; i++) {
    if (myToken !== queueToken || state.status !== 'playing') return;

    state.currentIndex = i;
    emit();

    const sentence = state.sentences[i];
    const wantsCloud = currentOpts.voiceSource === 'ai' && AIOrchestrator.canUseCloudVoice();
    let spokeViaCloud = false;

    if (wantsCloud) {
      abortCtrl = new AbortController();
      const nextSentence = state.sentences[i + 1];
      if (nextSentence && !cloudAudioCache.has(nextSentence)) {
        void getCloudAudio(nextSentence, abortCtrl.signal).catch(() => null);
      }

      const cloudAudio = await getCloudAudio(sentence, abortCtrl.signal).catch(() => null);
      if (myToken !== queueToken || state.status !== 'playing') return;

      if (cloudAudio) {
        state.usingCloudTts = true;
        emit();
        spokeViaCloud = await playCloudAudio(
          cloudAudio,
          currentOpts.rate,
          currentOpts.volume,
          myToken
        );
      }
    }

    if (myToken !== queueToken || state.status !== 'playing') return;

    if (!spokeViaCloud) {
      if (!AIOrchestrator.canUseDeviceTtsForReply()) {
        break;
      }
      if (wantsCloud) {
        state.fellBackToDevice = true;
      }
      state.usingCloudTts = false;
      emit();

      const spokeDevice = await voiceService.speak(sentence, {
        rate: currentOpts.rate,
        pitch: 1.04,
        volume: currentOpts.volume,
        voiceURI: currentOpts.voiceURI,
        cloudTtsEnabled: false,
        maxWaitMs: Math.max(14000, sentence.length * 140),
        fromQueue: true,
        allowInOnlineMode: true,
      });

      if (myToken !== queueToken || state.status !== 'playing') return;

      if (!spokeDevice && !voiceService.hasArabicVoice()) {
        state.missingArabicVoice = true;
        emit();
        break;
      }
    }
  }

  if (myToken === queueToken && state.status === 'playing') {
    state = {
      status: 'idle',
      activeMessageId: null,
      sentences: [],
      currentIndex: 0,
      usingCloudTts: false,
      fellBackToDevice: state.fellBackToDevice,
      missingArabicVoice: state.missingArabicVoice,
    };
    emit();
    resolveCurrentRun?.();
    resolveCurrentRun = null;
  }
}

export const speechQueue = {
  subscribe(listener: QueueListener): () => void {
    listeners.add(listener);
    listener({ ...state, sentences: [...state.sentences] });
    return () => {
      listeners.delete(listener);
    };
  },

  getState(): SpeechQueueState {
    return { ...state, sentences: [...state.sentences] };
  },

  async speakLongText(text: string, options: SpeechQueueOptions): Promise<void> {
    AIOrchestrator.stopAllSpeech();
    voiceService.unlockSpeechOnGesture();
    if (options.muted || options.volume <= 0) return;

    const wantsCloud = options.voiceSource === 'ai' && AIOrchestrator.canUseCloudVoice();
    if (!wantsCloud && !AIOrchestrator.canUseDeviceTtsForReply()) {
      return;
    }

    const sentences = splitIntoSentences(text);
    if (sentences.length === 0) return;

    queueToken += 1;
    const myToken = queueToken;
    currentOpts = options;
    state = {
      status: 'playing',
      activeMessageId: options.messageId ?? null,
      sentences,
      currentIndex: 0,
      usingCloudTts: wantsCloud,
      fellBackToDevice: false,
      missingArabicVoice: false,
    };
    emit();

    return new Promise<void>((resolve) => {
      resolveCurrentRun = resolve;
      void runQueueFromIndex(0, myToken);
    });
  },

  pause(): void {
    if (state.status !== 'playing') return;
    queueToken += 1;
    stopPlaybackHardware();
    state = { ...state, status: 'paused' };
    emit();
  },

  resume(): void {
    if (state.status !== 'paused' || !currentOpts || state.sentences.length === 0) return;
    voiceService.unlockSpeechOnGesture();
    queueToken += 1;
    const myToken = queueToken;
    state = { ...state, status: 'playing' };
    emit();
    void runQueueFromIndex(state.currentIndex, myToken);
  },

  skipNext(): void {
    if (state.status === 'idle' || state.sentences.length === 0 || !currentOpts) return;
    const nextIdx = state.currentIndex + 1;
    if (nextIdx >= state.sentences.length) {
      this.stop();
      return;
    }
    queueToken += 1;
    const myToken = queueToken;
    stopPlaybackHardware();
    state = { ...state, status: 'playing', currentIndex: nextIdx };
    emit();
    void runQueueFromIndex(nextIdx, myToken);
  },

  repeatCurrent(): void {
    if (state.sentences.length === 0 || !currentOpts) return;
    queueToken += 1;
    const myToken = queueToken;
    stopPlaybackHardware();
    state = { ...state, status: 'playing' };
    emit();
    void runQueueFromIndex(state.currentIndex, myToken);
  },

  updateRate(rate: number): void {
    if (currentOpts) {
      currentOpts = { ...currentOpts, rate };
    }
    if (activeAudio) {
      activeAudio.playbackRate = Math.max(0.7, Math.min(1.35, rate / 0.95));
    }
    if (activeSourceNode) {
      activeSourceNode.playbackRate.value = Math.max(0.7, Math.min(1.35, rate / 0.95));
    }
  },

  stop(): void {
    queueToken += 1;
    stopPlaybackHardware();
    state = {
      status: 'idle',
      activeMessageId: null,
      sentences: [],
      currentIndex: 0,
      usingCloudTts: false,
      fellBackToDevice: false,
      missingArabicVoice: false,
    };
    emit();
    resolveCurrentRun?.();
    resolveCurrentRun = null;
  },
};

AIOrchestrator.registerAudioStopper(() => speechQueue.stop());
