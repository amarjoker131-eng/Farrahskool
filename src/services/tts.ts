import { Capacitor } from '@capacitor/core';
import { QueueStrategy, TextToSpeech } from '@capacitor-community/text-to-speech';
import { voiceService } from './voiceService';

export function isSpeechSupported(): boolean {
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    // Ignore
  }
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function stopSpeaking(): void {
  voiceService.cancel();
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

  voiceService.cancel();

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

  const langMap = {
    ar: 'ar-SA',
    fr: 'fr-FR',
    en: 'en-US',
  };

  try {
    if (Capacitor.isNativePlatform()) {
      void (async () => {
        try {
          await TextToSpeech.stop().catch(() => {});
          let targetLang = langMap[lang];
          if (lang === 'ar') {
            const dz = await TextToSpeech.isLanguageSupported({ lang: 'ar-DZ' }).catch(() => ({
              supported: false,
            }));
            const sa = await TextToSpeech.isLanguageSupported({ lang: 'ar-SA' }).catch(() => ({
              supported: false,
            }));
            targetLang = dz.supported ? 'ar-DZ' : sa.supported ? 'ar-SA' : 'ar';
          }
          await TextToSpeech.speak({
            text: cleaned,
            lang: targetLang,
            rate,
            pitch: 1.0,
            volume: 1.0,
            category: 'ambient',
            queueStrategy: QueueStrategy.Flush,
          });
          onEnd?.();
        } catch {
          onError?.();
        }
      })();
      return true;
    }
  } catch {
    // Fall back to Web Speech API
  }

  try {
    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.lang = lang === 'ar' ? 'ar-DZ' : langMap[lang];
    utterance.rate = rate;

    const voices = window.speechSynthesis.getVoices();
    const prefix = lang === 'ar' ? 'ar' : lang === 'fr' ? 'fr' : 'en';
    const matchedVoice = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    utterance.onend = () => onEnd?.();
    utterance.onerror = () => onError?.();

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    onError?.();
    return false;
  }
}
