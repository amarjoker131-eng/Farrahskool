import { useCallback, useRef } from 'react';
import type { PhraseCategory } from '../services/phrases';
import { voiceService } from '../services/voiceService';
import { useActiveProfile, useAppStore, useVoicePrefs } from '../store/useAppStore';

interface AnswerEncourageOptions {
  gameMuted?: boolean;
  isSpecialEvent?: boolean;
  maxWaitMs?: number;
  fallbackSound?: boolean;
}

interface EventEncourageOptions {
  gameMuted?: boolean;
  maxWaitMs?: number;
  fallbackSound?: boolean;
  streakCount?: number;
}

/**
 * هوك موحد لتشجيع التلميذ صوتياً وبصرياً في الاختبارات والألعاب والدروس.
 * يتتبع تلقائياً سلسلة الإجابات الصحيحة (3+) وسرعة الإجابات المتلاحقة.
 */
export function useVoiceEncouragement() {
  const profile = useActiveProfile();
  const prefs = useVoicePrefs();
  const nightBeforeExamMode = useAppStore((s) => s.nightBeforeExamMode);
  const pomodoroFocusRunning = useAppStore((s) => s.pomodoroFocusRunning);

  const streakRef = useRef(0);
  const lastAnswerTimeRef = useRef(0);

  const resetStreak = useCallback(() => {
    streakRef.current = 0;
  }, []);

  const encourageAnswer = useCallback(
    async (isCorrect: boolean, options: AnswerEncourageOptions = {}) => {
      const now = Date.now();
      const isRapidAnswer = lastAnswerTimeRef.current > 0 && now - lastAnswerTimeRef.current < 2400;
      lastAnswerTimeRef.current = now;

      let category: PhraseCategory = isCorrect ? 'correct' : 'wrong';
      let currentStreak = 0;

      if (isCorrect) {
        streakRef.current += 1;
        currentStreak = streakRef.current;
        if (currentStreak >= 3 && (currentStreak === 3 || currentStreak % 3 === 0)) {
          category = 'streak';
        }
      } else {
        streakRef.current = 0;
      }

      return voiceService.encourageStudent({
        category,
        profile,
        prefs,
        nightBeforeExamMode,
        pomodoroFocusRunning,
        gameMuted: options.gameMuted ?? false,
        streakCount: currentStreak,
        isRapidAnswer: isRapidAnswer && category === 'correct',
        isSpecialEvent: options.isSpecialEvent ?? category === 'streak',
        maxWaitMs: options.maxWaitMs ?? 1500,
        fallbackSound: options.fallbackSound ?? false,
      });
    },
    [profile, prefs, nightBeforeExamMode, pomodoroFocusRunning]
  );

  const encourageEvent = useCallback(
    async (category: PhraseCategory, options: EventEncourageOptions = {}) => {
      return voiceService.encourageStudent({
        category,
        profile,
        prefs,
        nightBeforeExamMode,
        pomodoroFocusRunning,
        gameMuted: options.gameMuted ?? false,
        streakCount: options.streakCount ?? streakRef.current,
        isSpecialEvent: true,
        maxWaitMs: options.maxWaitMs ?? 1500,
        fallbackSound: options.fallbackSound ?? false,
      });
    },
    [profile, prefs, nightBeforeExamMode, pomodoroFocusRunning]
  );

  return {
    encourageAnswer,
    encourageEvent,
    resetStreak,
  };
}
