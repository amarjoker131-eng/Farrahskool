import { AIOrchestrator } from './AIOrchestrator';
import { fetchFarahCloudTts } from './aiService';
import { voiceService } from './voiceService';
import type { AssistantVoiceSource } from '../types/curriculum';

export interface SpeechQueueState {
  status: 'idle' | 'playing' | 'paused';
  activeMessageId: string | null;
  sentences: string[];
  currentIndex: number;
  usingCloudTts: boolean;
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
const cloudAudioCache = new Map<string, string>();
const MAX_CACHE = 60;

let state: SpeechQueueState = {
  status: 'idle',
  activeMessageId: null,
  sentences: [],
  currentIndex: 0,
  usingCloudTts: false,
};

let currentOpts: SpeechQueueOptions | null = null;
let queueToken = 0;
let activeAudio: HTMLAudioElement | null = null;
let abortCtrl: AbortController | null = null;
let resolveCurrentRun: (() => void) | null = null;

function emit() {
  const snapshot = { ...state, sentences: [...state.sentences] };
  listeners.forEach((fn) => fn(snapshot));
}

export function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/\$\$/g, ' ')
    .replace(/\$/g, ' ')
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '$1 على $2')
    .replace(/\\times/g, ' ضرب ')
    .replace(/\\sqrt/g, ' جذر ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[*_`#>~]/g, ' ')
    .replace(/[{}[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitIntoSentences(raw: string): string[] {
  const cleaned = cleanTextForSpeech(raw);
  if (!cleaned) return [];
  const parts = cleaned
    .split(/(?<=[.!؟?\n؛])\s+|(?<=[،])\s+(?=.{24,})/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Merge very short fragments so speech flows naturally
  const merged: string[] = [];
  for (const part of parts) {
    if (merged.length > 0 && merged[merged.length - 1].length < 28) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${part}`;
    } else if (part.length > 420) {
      // Split overly long runs safely under TTS chunk limit
      for (let i = 0; i < part.length; i += 360) {
        merged.push(part.slice(i, i + 360).trim());
      }
    } else {
      merged.push(part);
    }
  }
  return merged;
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
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {
      // Ignore
    }
    activeAudio = null;
  }
  voiceService.cancel();
}

async function getCloudAudioUrl(sentence: string, signal: AbortSignal): Promise<string | null> {
  const cached = cloudAudioCache.get(sentence);
  if (cached) return cached;
  const dataUrl = await fetchFarahCloudTts(sentence, signal);
  if (dataUrl) {
    if (cloudAudioCache.size >= MAX_CACHE) {
      const oldest = cloudAudioCache.keys().next().value;
      if (oldest) cloudAudioCache.delete(oldest);
    }
    cloudAudioCache.set(sentence, dataUrl);
  }
  return dataUrl;
}

function playDataUrl(
  dataUrl: string,
  rate: number,
  volume: number,
  myToken: number
): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const audio = new Audio(dataUrl);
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

      const guard = window.setTimeout(() => done(true), 20000);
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
      // Pre-fetch next sentence quietly to reduce pause between sentences
      const nextSentence = state.sentences[i + 1];
      if (nextSentence && !cloudAudioCache.has(nextSentence)) {
        void getCloudAudioUrl(nextSentence, abortCtrl.signal).catch(() => null);
      }

      const dataUrl = await getCloudAudioUrl(sentence, abortCtrl.signal);
      if (myToken !== queueToken || state.status !== 'playing') return;

      if (dataUrl) {
        state.usingCloudTts = true;
        emit();
        spokeViaCloud = await playDataUrl(
          dataUrl,
          currentOpts.rate,
          currentOpts.volume,
          myToken
        );
      }
    }

    if (myToken !== queueToken || state.status !== 'playing') return;

    if (!spokeViaCloud) {
      // In online_only mode (local stopped) or while online request is pending, never fall back to local device TTS
      if (!AIOrchestrator.isLocalFallbackAllowedForSpeech()) {
        break;
      }
      state.usingCloudTts = false;
      emit();
      await voiceService.speak(sentence, {
        rate: currentOpts.rate,
        pitch: 1.04,
        volume: currentOpts.volume,
        voiceURI: currentOpts.voiceURI,
        cloudTtsEnabled: false,
        maxWaitMs: 14000,
        fromQueue: true,
      });
    }
  }

  if (myToken === queueToken && state.status === 'playing') {
    state = {
      status: 'idle',
      activeMessageId: null,
      sentences: [],
      currentIndex: 0,
      usingCloudTts: false,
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
    if (options.muted || options.volume <= 0) return;

    const wantsCloud = options.voiceSource === 'ai' && AIOrchestrator.canUseCloudVoice();
    if (!wantsCloud && !AIOrchestrator.isLocalFallbackAllowedForSpeech()) {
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
    };
    emit();
    resolveCurrentRun?.();
    resolveCurrentRun = null;
  },
};

AIOrchestrator.registerAudioStopper(() => speechQueue.stop());

