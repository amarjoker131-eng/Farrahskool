import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { AIOrchestrator } from './AIOrchestrator';
import { isOnline } from './aiService';

export type SpeechMicState = 'idle' | 'listening' | 'processing';

export interface SpeechInputCallbacks {
  language?: 'ar' | 'fr' | 'en';
  /** مهلة الإيقاف التلقائي بعد الصمت (الافتراضي 3000 مللي ثانية) */
  silenceTimeoutMs?: number;
  /** الحد الأقصى لمدة التسجيل (الافتراضي 60000 مللي ثانية) */
  maxDurationMs?: number;
  onStateChange?: (state: SpeechMicState) => void;
  onInterim?: (text: string) => void;
  onFinal?: (text: string) => void;
  onTranscribing?: (busy: boolean) => void;
  onError?: (message: string, permissionDenied?: boolean) => void;
  onEnd?: () => void;
}

interface WebSpeechRecognitionEvent {
  results: ArrayLike<
    ArrayLike<{ transcript: string }> & {
      isFinal?: boolean;
    }
  >;
}

interface WebSpeechRecognitionError {
  error?: string;
}

interface WebSpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((ev: WebSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: WebSpeechRecognitionError) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

const CONSENT_KEY = 'farah-mic-rationale-accepted';
const DEFAULT_SILENCE_MS = 3000;
const DEFAULT_MAX_DURATION_MS = 60000;
export const NO_SPEECH_HEARD_MESSAGE = 'لم أسمعك، حاول مجدداً';

let activeStopHandler: ((mode: 'submit' | 'cancel') => void) | null = null;
let currentMicState: SpeechMicState = 'idle';
let sessionCounter = 0;

export function hasMicConsentAccepted(): boolean {
  try {
    return localStorage.getItem(CONSENT_KEY) === '1';
  } catch {
    return false;
  }
}

export function markMicConsentAccepted(): void {
  try {
    localStorage.setItem(CONSENT_KEY, '1');
  } catch {
    // Ignore
  }
}

function getWebSpeechCtor(): (new () => WebSpeechRecognitionInstance) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => WebSpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => WebSpeechRecognitionInstance;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function canRecordAudioBlob(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'
  );
}

export function isSpeechInputSupported(): boolean {
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    // Ignore
  }
  return Boolean(getWebSpeechCtor() || canRecordAudioBlob());
}

export function getLangCandidates(lang: 'ar' | 'fr' | 'en' = 'ar'): string[] {
  if (lang === 'fr') return ['fr-FR', 'fr'];
  if (lang === 'en') return ['en-US', 'en'];
  return ['ar-DZ', 'ar-SA', 'ar'];
}

export function stopAllFarahSpeechBeforeMic(): void {
  AIOrchestrator.stopAllSpeech();
}

export function getMicState(): SpeechMicState {
  return currentMicState;
}

export function getIsListening(): boolean {
  return currentMicState === 'listening';
}

export function stopListening(): void {
  if (activeStopHandler) {
    const fn = activeStopHandler;
    activeStopHandler = null;
    fn('submit');
  } else {
    currentMicState = 'idle';
  }
}

export function cancelListening(): void {
  if (activeStopHandler) {
    const fn = activeStopHandler;
    activeStopHandler = null;
    fn('cancel');
  } else {
    currentMicState = 'idle';
  }
}

export async function requestMicPermissionAgain(): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform()) {
      const perm = await SpeechRecognition.requestPermissions();
      return perm.speechRecognition === 'granted';
    }
  } catch {
    // Fall through to web check
  }

  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore
        }
      });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة التسجيل الصوتي.'));
    reader.readAsDataURL(blob);
  });
}

function updateState(
  sessionId: number,
  next: SpeechMicState,
  cb?: (state: SpeechMicState) => void
): void {
  if (sessionId !== sessionCounter) return;
  currentMicState = next;
  cb?.(next);
}

/**
 * تسجيل صوتي احتياطي عبر MediaRecorder مع كشف صمت 3 ثوانٍ وحد أقصى 60 ثانية
 */
async function startMediaRecorderFallback(
  callbacks: SpeechInputCallbacks,
  sessionId: number
): Promise<void> {
  if (!canRecordAudioBlob()) {
    callbacks.onError?.('الميكروفون غير مدعوم على هذا الجهاز، يمكنك الكتابة مباشرة.');
    updateState(sessionId, 'idle', callbacks.onStateChange);
    callbacks.onEnd?.();
    return;
  }
  if (!isOnline() || AIOrchestrator.getSnapshot().aiMode === 'local_only') {
    callbacks.onError?.('التعرّف الصوتي عبر الإنترنت غير متاح في الوضع الحالي؛ يمكنك الكتابة مباشرة.');
    updateState(sessionId, 'idle', callbacks.onStateChange);
    callbacks.onEnd?.();
    return;
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    callbacks.onError?.('تم رفض إذن الميكروفون؛ فعّله من إعدادات المتصفح أو التطبيق.', true);
    updateState(sessionId, 'idle', callbacks.onStateChange);
    callbacks.onEnd?.();
    return;
  }

  if (sessionId !== sessionCounter) {
    stream.getTracks().forEach((t) => t.stop());
    return;
  }

  const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((m) =>
    MediaRecorder.isTypeSupported(m)
  );
  const recorder = preferredMime
    ? new MediaRecorder(stream, { mimeType: preferredMime })
    : new MediaRecorder(stream);
  const chunks: BlobPart[] = [];
  let cancelled = false;
  let finished = false;
  let silenceMonitorTimer: number | null = null;
  let audioCtx: AudioContext | null = null;

  const silenceMs = callbacks.silenceTimeoutMs ?? DEFAULT_SILENCE_MS;
  const maxDurationMs = callbacks.maxDurationMs ?? DEFAULT_MAX_DURATION_MS;

  const stopTracks = () => {
    if (silenceMonitorTimer !== null) {
      window.clearInterval(silenceMonitorTimer);
      silenceMonitorTimer = null;
    }
    if (audioCtx) {
      try {
        void audioCtx.close();
      } catch {
        // Ignore
      }
      audioCtx = null;
    }
    stream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // Ignore
      }
    });
  };

  const maxTimer = window.setTimeout(() => {
    if (recorder.state === 'recording') {
      recorder.stop();
    }
  }, maxDurationMs);

  // Silence monitor via WebAudio AnalyserNode
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      audioCtx = new Ctx();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const startedAt = Date.now();
      let lastSoundAt = Date.now();
      let heardAnySound = false;

      silenceMonitorTimer = window.setInterval(() => {
        if (recorder.state !== 'recording' || finished) return;
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (let i = 0; i < data.length; i++) {
          const v = Math.abs(data[i] - 128);
          if (v > peak) peak = v;
        }
        const now = Date.now();
        if (peak > 5) {
          heardAnySound = true;
          lastSoundAt = now;
        } else if (heardAnySound && now - lastSoundAt >= silenceMs) {
          recorder.stop();
        } else if (!heardAnySound && now - startedAt >= Math.max(silenceMs + 1500, 4500)) {
          recorder.stop();
        }
      }, 200);
    }
  } catch {
    // Ignore analyser unavailability; maxDuration timer still caps recording
  }

  activeStopHandler = (mode) => {
    window.clearTimeout(maxTimer);
    if (mode === 'cancel') {
      cancelled = true;
    }
    if (recorder.state === 'recording') {
      try {
        recorder.stop();
      } catch {
        stopTracks();
        updateState(sessionId, 'idle', callbacks.onStateChange);
        callbacks.onEnd?.();
      }
    } else {
      stopTracks();
      updateState(sessionId, 'idle', callbacks.onStateChange);
      callbacks.onEnd?.();
    }
  };

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  recorder.onstop = async () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(maxTimer);
    stopTracks();
    activeStopHandler = null;

    if (cancelled || sessionId !== sessionCounter || chunks.length === 0) {
      updateState(sessionId, 'idle', callbacks.onStateChange);
      callbacks.onEnd?.();
      return;
    }

    const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
    chunks.length = 0;

    if (blob.size < 800) {
      callbacks.onError?.(NO_SPEECH_HEARD_MESSAGE);
      updateState(sessionId, 'idle', callbacks.onStateChange);
      callbacks.onEnd?.();
      return;
    }

    try {
      updateState(sessionId, 'processing', callbacks.onStateChange);
      callbacks.onTranscribing?.(true);
      const base64 = await blobToBase64(blob);
      if (cancelled || sessionId !== sessionCounter) return;
      const text = await AIOrchestrator.transcribeAudio({
        audioBase64: base64,
        mimeType: blob.type || 'audio/webm',
        language: callbacks.language ?? 'ar',
      });
      if (cancelled || sessionId !== sessionCounter) return;
      if (text.trim()) {
        callbacks.onFinal?.(text.trim());
      } else {
        callbacks.onError?.(NO_SPEECH_HEARD_MESSAGE);
      }
    } catch (err) {
      if (!cancelled && sessionId === sessionCounter) {
        callbacks.onError?.(
          err instanceof Error ? err.message : 'تعذر تحويل الصوت إلى نص حالياً.'
        );
      }
    } finally {
      callbacks.onTranscribing?.(false);
      updateState(sessionId, 'idle', callbacks.onStateChange);
      callbacks.onEnd?.();
    }
  };

  updateState(sessionId, 'listening', callbacks.onStateChange);
  recorder.start();
}

async function startNativeCapacitorListening(
  callbacks: SpeechInputCallbacks,
  sessionId: number
): Promise<void> {
  try {
    const avail = await SpeechRecognition.available();
    if (!avail?.available) {
      await startMediaRecorderFallback(callbacks, sessionId);
      return;
    }

    let perm = await SpeechRecognition.checkPermissions();
    if (perm.speechRecognition !== 'granted') {
      perm = await SpeechRecognition.requestPermissions();
    }
    if (perm.speechRecognition !== 'granted') {
      callbacks.onError?.('تم رفض إذن الميكروفون؛ فعّله من إعدادات التطبيق للمتابعة بالصوت.', true);
      updateState(sessionId, 'idle', callbacks.onStateChange);
      callbacks.onEnd?.();
      return;
    }
  } catch {
    await startMediaRecorderFallback(callbacks, sessionId);
    return;
  }

  if (sessionId !== sessionCounter) return;

  const candidates = getLangCandidates(callbacks.language ?? 'ar');
  const silenceMs = callbacks.silenceTimeoutMs ?? DEFAULT_SILENCE_MS;
  const maxDurationMs = callbacks.maxDurationMs ?? DEFAULT_MAX_DURATION_MS;
  let lastHeard = '';
  let closed = false;
  let partialHandle: PluginListenerHandle | null = null;
  let stateHandle: PluginListenerHandle | null = null;
  let silenceTimer: number | null = null;
  let maxTimer: number | null = null;

  const clearTimers = () => {
    if (silenceTimer !== null) {
      window.clearTimeout(silenceTimer);
      silenceTimer = null;
    }
    if (maxTimer !== null) {
      window.clearTimeout(maxTimer);
      maxTimer = null;
    }
  };

  const finish = async (mode: 'submit' | 'cancel') => {
    if (closed) return;
    closed = true;
    activeStopHandler = null;
    clearTimers();

    try {
      await partialHandle?.remove();
      await stateHandle?.remove();
      await SpeechRecognition.removeAllListeners();
    } catch {
      // Ignore cleanup errors
    }

    try {
      await SpeechRecognition.stop();
    } catch {
      // Ignore stop errors
    }

    updateState(sessionId, 'idle', callbacks.onStateChange);

    if (mode === 'submit' && sessionId === sessionCounter) {
      if (lastHeard.trim()) {
        callbacks.onFinal?.(lastHeard.trim());
      } else {
        callbacks.onError?.(NO_SPEECH_HEARD_MESSAGE);
      }
    }
    callbacks.onEnd?.();
  };

  const resetSilenceTimer = () => {
    if (silenceTimer !== null) window.clearTimeout(silenceTimer);
    silenceTimer = window.setTimeout(() => {
      void finish('submit');
    }, silenceMs);
  };

  activeStopHandler = (mode) => {
    void finish(mode);
  };

  try {
    await SpeechRecognition.removeAllListeners().catch(() => {});

    partialHandle = await SpeechRecognition.addListener('partialResults', (data) => {
      if (closed || sessionId !== sessionCounter) return;
      const top = data?.matches?.[0]?.trim();
      if (top) {
        lastHeard = top;
        callbacks.onInterim?.(top);
        resetSilenceTimer();
      }
    });

    stateHandle = await SpeechRecognition.addListener('listeningState', (data) => {
      if (data?.status === 'stopped' && !closed) {
        void finish('submit');
      }
    });

    updateState(sessionId, 'listening', callbacks.onStateChange);
    resetSilenceTimer();
    maxTimer = window.setTimeout(() => {
      void finish('submit');
    }, maxDurationMs);

    let started = false;
    for (const langCode of candidates) {
      if (closed) break;
      try {
        const res = await SpeechRecognition.start({
          language: langCode,
          maxResults: 1,
          partialResults: true,
          popup: false,
        });
        if (res?.matches?.[0]) {
          lastHeard = res.matches[0];
        }
        started = true;
        break;
      } catch {
        // Try next Arabic dialect fallback (ar-DZ -> ar-SA -> ar)
      }
    }

    if (!started && !closed) {
      closed = true;
      activeStopHandler = null;
      clearTimers();
      await partialHandle?.remove().catch(() => {});
      await stateHandle?.remove().catch(() => {});
      await SpeechRecognition.removeAllListeners().catch(() => {});
      await startMediaRecorderFallback(callbacks, sessionId);
    }
  } catch {
    if (!closed) {
      closed = true;
      activeStopHandler = null;
      clearTimers();
      await SpeechRecognition.removeAllListeners().catch(() => {});
      await startMediaRecorderFallback(callbacks, sessionId);
    }
  }
}

function startWebSpeechListening(callbacks: SpeechInputCallbacks, sessionId: number): void {
  const Ctor = getWebSpeechCtor();
  if (!Ctor) {
    void startMediaRecorderFallback(callbacks, sessionId);
    return;
  }

  const candidates = getLangCandidates(callbacks.language ?? 'ar');
  const silenceMs = callbacks.silenceTimeoutMs ?? DEFAULT_SILENCE_MS;
  const maxDurationMs = callbacks.maxDurationMs ?? DEFAULT_MAX_DURATION_MS;
  let langIdx = 0;
  let activeRec: WebSpeechRecognitionInstance | null = null;
  let latestTranscript = '';
  let closed = false;
  let silenceTimer: number | null = null;
  let maxTimer: number | null = null;
  let stopWatchdog: number | null = null;

  const clearAllTimers = () => {
    if (silenceTimer !== null) {
      window.clearTimeout(silenceTimer);
      silenceTimer = null;
    }
    if (maxTimer !== null) {
      window.clearTimeout(maxTimer);
      maxTimer = null;
    }
    if (stopWatchdog !== null) {
      window.clearTimeout(stopWatchdog);
      stopWatchdog = null;
    }
  };

  const cleanupRec = (abortMode = false) => {
    clearAllTimers();
    if (activeRec) {
      activeRec.onresult = null;
      activeRec.onerror = null;
      activeRec.onend = null;
      try {
        if (abortMode && activeRec.abort) {
          activeRec.abort();
        } else {
          activeRec.stop();
        }
      } catch {
        // Ignore
      }
      activeRec = null;
    }
  };

  const finish = (mode: 'submit' | 'cancel', suppressEmptyError = false) => {
    if (closed) return;
    closed = true;
    activeStopHandler = null;
    cleanupRec(mode === 'cancel');
    updateState(sessionId, 'idle', callbacks.onStateChange);

    if (mode === 'submit' && sessionId === sessionCounter) {
      const cleaned = latestTranscript.trim();
      if (cleaned) {
        callbacks.onFinal?.(cleaned);
      } else if (!suppressEmptyError) {
        callbacks.onError?.(NO_SPEECH_HEARD_MESSAGE);
      }
    }
    callbacks.onEnd?.();
  };

  const resetSilenceTimer = () => {
    if (silenceTimer !== null) window.clearTimeout(silenceTimer);
    silenceTimer = window.setTimeout(() => {
      finish('submit');
    }, silenceMs);
  };

  activeStopHandler = (mode) => {
    if (closed) return;
    // Always guarantee UI settles even if SpeechRecognition fails to emit onend
    stopWatchdog = window.setTimeout(() => {
      finish(mode);
    }, 350);
    finish(mode);
  };

  const tryStart = () => {
    if (closed || sessionId !== sessionCounter) return;
    const rec = new Ctor();
    activeRec = rec;
    rec.lang = candidates[langIdx] || 'ar';
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;

    rec.onresult = (ev) => {
      if (closed || sessionId !== sessionCounter) return;
      const parts: string[] = [];
      for (let i = 0; i < ev.results.length; i++) {
        const seg = ev.results[i]?.[0]?.transcript?.trim();
        if (seg) parts.push(seg);
      }
      const combined = parts.join(' ').replace(/\s+/g, ' ').trim();
      if (combined) {
        latestTranscript = combined;
        callbacks.onInterim?.(combined);
        resetSilenceTimer();
      }
    };

    rec.onerror = (ev) => {
      const code = ev?.error || '';
      if (
        (code === 'language-not-supported' || code === 'service-not-allowed') &&
        langIdx < candidates.length - 1
      ) {
        langIdx += 1;
        cleanupRec(true);
        tryStart();
        return;
      }
      if (code === 'not-allowed' || code === 'permission-denied') {
        callbacks.onError?.('تم رفض إذن الميكروفون؛ فعّله من إعدادات المتصفح أو التطبيق.', true);
        finish('cancel', true);
        return;
      }
      if (code === 'no-speech') {
        finish('submit');
        return;
      }
      if (code === 'aborted') {
        finish('cancel', true);
        return;
      }
      if (!latestTranscript && canRecordAudioBlob() && isOnline()) {
        closed = true;
        activeStopHandler = null;
        cleanupRec(true);
        void startMediaRecorderFallback(callbacks, sessionId);
        return;
      }
      callbacks.onError?.('تعذر التقاط الصوت حالياً، يمكنك الكتابة مباشرة.');
      finish('cancel', true);
    };

    rec.onend = () => {
      if (!closed) {
        finish('submit');
      }
    };

    try {
      updateState(sessionId, 'listening', callbacks.onStateChange);
      resetSilenceTimer();
      maxTimer = window.setTimeout(() => {
        finish('submit');
      }, maxDurationMs);
      rec.start();
    } catch {
      callbacks.onError?.('تعذر تشغيل الميكروفون حالياً، جرّب مجدداً أو اكتب سؤالك.');
      finish('cancel', true);
    }
  };

  tryStart();
}

export async function startSpeechInput(callbacks: SpeechInputCallbacks): Promise<void> {
  // ممنوع تداخل الأصوات: أوقف كلام فرح فوراً عند بدء التلميذ بالكلام
  stopAllFarahSpeechBeforeMic();
  cancelListening();

  const mySession = ++sessionCounter;

  let native = false;
  try {
    native = Capacitor.isNativePlatform();
  } catch {
    native = false;
  }

  if (native) {
    await startNativeCapacitorListening(callbacks, mySession);
  } else {
    startWebSpeechListening(callbacks, mySession);
  }
}

export const speechInputService = {
  isSupported: isSpeechInputSupported,
  hasMicConsentAccepted,
  markMicConsentAccepted,
  requestMicPermissionAgain,
  startListening: startSpeechInput,
  stopListening,
  cancelListening,
  getMicState,
  getIsListening,
  stopAllFarahSpeechBeforeMic,
};
