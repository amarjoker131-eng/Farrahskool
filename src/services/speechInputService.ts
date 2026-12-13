import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { isOnline, transcribeAudioWithGemini } from './aiService';
import { speechQueue } from './speechQueue';
import { voiceService } from './voiceService';

export interface SpeechInputCallbacks {
  language?: 'ar' | 'fr' | 'en';
  silenceTimeoutMs?: number;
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

let activeCleanup: (() => void) | null = null;
let isListeningNow = false;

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
  speechQueue.stop();
  voiceService.cancel();
}

export function stopListening(): void {
  if (activeCleanup) {
    const fn = activeCleanup;
    activeCleanup = null;
    fn();
  }
  isListeningNow = false;
}

export function getIsListening(): boolean {
  return isListeningNow;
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

/**
 * تسجيل صوتي احتياطي عبر MediaRecorder ثم التفريغ عبر Gemini وحذف التسجيل فوراً
 */
async function startMediaRecorderFallback(callbacks: SpeechInputCallbacks): Promise<void> {
  if (!canRecordAudioBlob()) {
    callbacks.onError?.('الميكروفون غير مدعوم على هذا الجهاز، يمكنك الكتابة مباشرة.');
    callbacks.onEnd?.();
    return;
  }
  if (!isOnline()) {
    callbacks.onError?.('التعرّف الصوتي غير متوفر بدون إنترنت على هذا الجهاز؛ يمكنك الكتابة مباشرة.');
    callbacks.onEnd?.();
    return;
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    callbacks.onError?.('لم يتم منح إذن الميكروفون. يمكنك الكتابة في مربع النص بالأسفل.', true);
    callbacks.onEnd?.();
    return;
  }

  const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((m) =>
    MediaRecorder.isTypeSupported(m)
  );
  const recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
  const chunks: BlobPart[] = [];
  let cancelled = false;
  let finished = false;

  const stopTracks = () => {
    stream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // Ignore
      }
    });
  };

  const timeoutMs = callbacks.silenceTimeoutMs ?? 7500;
  const maxTimer = window.setTimeout(() => {
    if (recorder.state === 'recording') {
      recorder.stop();
    }
  }, timeoutMs);

  activeCleanup = () => {
    window.clearTimeout(maxTimer);
    if (recorder.state === 'recording') {
      try {
        recorder.stop();
      } catch {
        cancelled = true;
        stopTracks();
      }
    } else {
      cancelled = true;
      stopTracks();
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
    isListeningNow = false;
    activeCleanup = null;

    if (cancelled || chunks.length === 0) {
      callbacks.onEnd?.();
      return;
    }

    const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
    chunks.length = 0; // Discard raw chunk references promptly

    if (blob.size < 800) {
      callbacks.onError?.('لم يُسمع صوت واضح. حاول التحدث قرب الميكروفون أو اكتب سؤالك.');
      callbacks.onEnd?.();
      return;
    }

    try {
      callbacks.onTranscribing?.(true);
      const base64 = await blobToBase64(blob);
      const text = await transcribeAudioWithGemini({
        audioBase64: base64,
        mimeType: blob.type || 'audio/webm',
        language: callbacks.language ?? 'ar',
      });
      if (text) {
        callbacks.onFinal?.(text);
      } else {
        callbacks.onError?.('لم أتمكن من سماع كلام واضح، جرّب التحدث مجدداً أو اكتب سؤالك.');
      }
    } catch (err) {
      callbacks.onError?.(
        err instanceof Error ? err.message : 'تعذر تحويل الصوت إلى نص حالياً.'
      );
    } finally {
      callbacks.onTranscribing?.(false);
      callbacks.onEnd?.();
    }
  };

  isListeningNow = true;
  recorder.start();
}

async function startNativeCapacitorListening(callbacks: SpeechInputCallbacks): Promise<void> {
  try {
    const avail = await SpeechRecognition.available();
    if (!avail?.available) {
      await startMediaRecorderFallback(callbacks);
      return;
    }

    let perm = await SpeechRecognition.checkPermissions();
    if (perm.speechRecognition !== 'granted') {
      perm = await SpeechRecognition.requestPermissions();
    }
    if (perm.speechRecognition !== 'granted') {
      callbacks.onError?.('تم رفض إذن الميكروفون؛ يمكنك متابعة المحادثة بالكتابة في أي وقت.', true);
      callbacks.onEnd?.();
      return;
    }
  } catch {
    await startMediaRecorderFallback(callbacks);
    return;
  }

  const candidates = getLangCandidates(callbacks.language ?? 'ar');
  const silenceMs = callbacks.silenceTimeoutMs ?? 7500;
  let lastHeard = '';
  let closed = false;
  let partialHandle: PluginListenerHandle | null = null;
  let stateHandle: PluginListenerHandle | null = null;
  let silenceTimer: number | null = null;

  const finish = async (emitFinal: boolean) => {
    if (closed) return;
    closed = true;
    isListeningNow = false;
    activeCleanup = null;
    if (silenceTimer !== null) window.clearTimeout(silenceTimer);
    try {
      await partialHandle?.remove();
      await stateHandle?.remove();
    } catch {
      // Ignore
    }
    try {
      await SpeechRecognition.stop();
    } catch {
      // Ignore
    }
    if (emitFinal && lastHeard.trim()) {
      callbacks.onFinal?.(lastHeard.trim());
    } else if (emitFinal) {
      callbacks.onError?.('لم يُسمع صوت واضح خلال المهلة. اضغط الميكروفون وجرّب مجدداً أو اكتب.');
    }
    callbacks.onEnd?.();
  };

  const resetSilenceTimer = () => {
    if (silenceTimer !== null) window.clearTimeout(silenceTimer);
    silenceTimer = window.setTimeout(() => {
      void finish(true);
    }, silenceMs);
  };

  activeCleanup = () => {
    void finish(true);
  };

  try {
    partialHandle = await SpeechRecognition.addListener('partialResults', (data) => {
      const top = data?.matches?.[0]?.trim();
      if (top) {
        lastHeard = top;
        callbacks.onInterim?.(top);
        resetSilenceTimer();
      }
    });

    stateHandle = await SpeechRecognition.addListener('listeningState', (data) => {
      if (data?.status === 'stopped' && !closed) {
        void finish(true);
      }
    });

    isListeningNow = true;
    resetSilenceTimer();

    let started = false;
    for (const langCode of candidates) {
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

    if (!started) {
      closed = true;
      isListeningNow = false;
      activeCleanup = null;
      if (silenceTimer !== null) window.clearTimeout(silenceTimer);
      await partialHandle?.remove().catch(() => {});
      await stateHandle?.remove().catch(() => {});
      // Fallback gracefully to MediaRecorder + Gemini transcription
      await startMediaRecorderFallback(callbacks);
    }
  } catch {
    closed = true;
    isListeningNow = false;
    activeCleanup = null;
    await startMediaRecorderFallback(callbacks);
  }
}

function startWebSpeechListening(callbacks: SpeechInputCallbacks): void {
  const Ctor = getWebSpeechCtor();
  if (!Ctor) {
    void startMediaRecorderFallback(callbacks);
    return;
  }

  const candidates = getLangCandidates(callbacks.language ?? 'ar');
  const silenceMs = callbacks.silenceTimeoutMs ?? 7500;
  let langIdx = 0;
  let activeRec: WebSpeechRecognitionInstance | null = null;
  let latestTranscript = '';
  let closed = false;
  let silenceTimer: number | null = null;

  const cleanupOnly = () => {
    if (silenceTimer !== null) window.clearTimeout(silenceTimer);
    if (activeRec) {
      activeRec.onresult = null;
      activeRec.onerror = null;
      activeRec.onend = null;
      try {
        activeRec.stop();
      } catch {
        // Ignore
      }
    }
  };

  const finish = (emitResult: boolean) => {
    if (closed) return;
    closed = true;
    isListeningNow = false;
    activeCleanup = null;
    cleanupOnly();
    if (emitResult && latestTranscript.trim()) {
      callbacks.onFinal?.(latestTranscript.trim());
    }
    callbacks.onEnd?.();
  };

  const resetSilenceTimer = () => {
    if (silenceTimer !== null) window.clearTimeout(silenceTimer);
    silenceTimer = window.setTimeout(() => {
      if (!latestTranscript.trim()) {
        callbacks.onError?.('انتهت مهلة الاستماع (7 ثوانٍ) دون سماع صوت واضح.');
      }
      finish(true);
    }, silenceMs);
  };

  activeCleanup = () => {
    finish(true);
  };

  const tryStart = () => {
    if (closed) return;
    const rec = new Ctor();
    activeRec = rec;
    rec.lang = candidates[langIdx] || 'ar';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    rec.onresult = (ev) => {
      let combined = '';
      for (let i = 0; i < ev.results.length; i++) {
        combined += ev.results[i]?.[0]?.transcript || '';
      }
      combined = combined.trim();
      if (combined) {
        latestTranscript = combined;
        callbacks.onInterim?.(combined);
        resetSilenceTimer();
      }
    };

    rec.onerror = (ev) => {
      const code = ev?.error || '';
      if ((code === 'language-not-supported' || code === 'service-not-allowed') && langIdx < candidates.length - 1) {
        langIdx += 1;
        cleanupOnly();
        tryStart();
        return;
      }
      if (code === 'not-allowed' || code === 'permission-denied') {
        callbacks.onError?.('تم رفض إذن الميكروفون؛ يمكنك الكتابة مباشرة في الأسفل.', true);
        finish(false);
        return;
      }
      if (code === 'no-speech') {
        callbacks.onError?.('لم يُسمع صوت واضح. تحدّث قرب الميكروفون أو اكتب سؤالك.');
        finish(false);
        return;
      }
      // Fallback to MediaRecorder + Gemini transcription on unsupported/network errors if possible
      if (!latestTranscript && canRecordAudioBlob() && isOnline()) {
        closed = true;
        isListeningNow = false;
        cleanupOnly();
        void startMediaRecorderFallback(callbacks);
        return;
      }
      callbacks.onError?.('تعذر التقاط الصوت حالياً، يمكنك الكتابة مباشرة.');
      finish(false);
    };

    rec.onend = () => {
      if (!closed) {
        finish(Boolean(latestTranscript.trim()));
      }
    };

    try {
      isListeningNow = true;
      resetSilenceTimer();
      rec.start();
    } catch {
      finish(false);
    }
  };

  tryStart();
}

export async function startSpeechInput(callbacks: SpeechInputCallbacks): Promise<void> {
  // ممنوع تداخل الأصوات: أوقف كلام فرح فوراً عند بدء التلميذ بالكلام
  stopAllFarahSpeechBeforeMic();
  stopListening();

  let native = false;
  try {
    native = Capacitor.isNativePlatform();
  } catch {
    native = false;
  }

  if (native) {
    await startNativeCapacitorListening(callbacks);
  } else {
    startWebSpeechListening(callbacks);
  }
}

export const speechInputService = {
  isSupported: isSpeechInputSupported,
  hasMicConsentAccepted,
  markMicConsentAccepted,
  startListening: startSpeechInput,
  stopListening,
  getIsListening,
  stopAllFarahSpeechBeforeMic,
};
