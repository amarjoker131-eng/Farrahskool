import { AIOrchestrator } from './AIOrchestrator';
import { voiceService } from './voiceService';

export function isSpeechSupported(): boolean {
  return voiceService.isSupported();
}

export function stopSpeaking(): void {
  AIOrchestrator.stopAllSpeech();
}

export function speakLessonText(
  text: string,
  lang: 'ar' | 'fr' | 'en' = 'ar',
  rate = 0.95,
  onEnd?: () => void,
  onError?: () => void
): boolean {
  if (!isSpeechSupported()) {
    onError?.();
    return false;
  }

  // Respect Single Responder: local reading is a local voice capability
  if (!AIOrchestrator.canUseLocalVoice()) {
    onError?.();
    return false;
  }

  // Strip LaTeX dollar signs and common commands for cleaner audio reading
  const cleaned = text
    .replace(/\$\$/g, ' ')
    .replace(/\$/g, ' ')
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '$1 على $2')
    .replace(/\\times/g, ' ضرب ')
    .replace(/\\parallel/g, ' يوازي ')
    .replace(/\\implies/g, ' إذن ')
    .replace(/\\rightarrow/g, ' يعطي ')
    .replace(/\\sqrt/g, ' جذر ')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    onEnd?.();
    return false;
  }

  void voiceService
    .speak(cleaned, {
      lang,
      rate,
      pitch: 1.0,
      volume: 1.0,
      cloudTtsEnabled: false,
      maxWaitMs: 35000,
    })
    .then((ok) => {
      if (ok) {
        onEnd?.();
      } else {
        onError?.();
      }
    })
    .catch(() => {
      onError?.();
    });

  return true;
}
