import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  AiProviderConfig,
  AiResponderMode,
  AssistantPreferences,
  AssistantUsageToday,
  CurriculumLesson,
  EducationLevel,
  FarahChatMessage,
  GameMissedItem,
  LessonSourceType,
  LessonStatus,
  MemoryGameType,
  MistakeRecord,
  QuizQuestion,
  StudentProfile,
  StudentProgress,
  VoicePreferences,
} from '../types/curriculum';
import { calculateSM2 } from '../services/sm2';
import {
  getLessonSourcePreferenceKey,
  saveAiGeneratedLessonToRepo,
} from '../services/lessonRepository';

export const DEFAULT_VOICE_PREFS: VoicePreferences = {
  enabled: true,
  mode: 'auto',
  volume: 0.95,
  rate: 0.9,
  voiceURI: '',
  darijaEnabled: false,
  allowInExamMode: false,
  cloudTtsEnabled: false,
  appMuted: false,
};

export const DEFAULT_ASSISTANT_PREFS: AssistantPreferences = {
  enabled: true,
  micEnabled: true,
  voiceSource: 'device',
  autoSpeakReplies: true,
  speechRate: 0.95,
  shareFirstNameWithAi: true,
  parentalModeEnabled: false,
  parentalDailyMinutesLimit: 20,
};

export const DEFAULT_AI_CONFIG: AiProviderConfig = {
  provider: 'app_server',
  model: '',
  customBaseUrl: '',
  persistKeyOnDevice: true,
};

export type FontScale = 0.95 | 1 | 1.12 | 1.24;

export interface BadgeDef {
  id: string;
  title: string;
  description: string;
}

export const BADGES_CATALOG: BadgeDef[] = [
  { id: 'first_lesson', title: 'خطوة البداية', description: 'أنهيت مراجعة أول درس لك' },
  { id: 'streak_3', title: 'مثابر 3 أيام', description: 'راجعت دروسك لـ 3 أيام متتالية' },
  { id: 'quiz_ace', title: 'بطل الاختبارات', description: 'أجبت بشكل صحيح على 10 أسئلة' },
  { id: 'feynman_pro', title: 'المعلم الصغير', description: 'شرحت درساً بأسلوب فاينمان' },
  { id: 'pomodoro_focus', title: 'ساعة تركيز', description: 'أتممت جلسة بومودورو كاملة (25 دقيقة)' },
  { id: 'master_5', title: 'متقن المنهاج', description: 'أتقنت 5 دروس كاملة' },
  { id: 'memory_champion', title: 'بطل الذاكرة', description: 'أتممت 5 جولات في ألعاب الذاكرة بنجاح' },
  { id: 'map_explorer', title: 'مستكشف الخرائط', description: 'أكملت تحدي خريطة الجغرافيا بدقة' },
  { id: 'timeline_master', title: 'حافظ التواريخ', description: 'أتقنت ترتيب الأحداث في خط الزمن' },
];

function createEmptyProgress(): StudentProgress {
  return {
    lessonStatus: {},
    xp: 0,
    streakDays: 1,
    lastStudyDate: new Date().toISOString().slice(0, 10),
    studyMinutes: 0,
    subjectMinutes: {},
    flashcardsSM2: {},
    mistakes: {},
    badges: [],
    pomodoroCompleted: 0,
    downloadedLessonIds: [],
    gameMissedItems: {},
    gameHighScores: {},
    gamesCompleted: 0,
    lessonCardProgress: {},
    lessonQuizStats: {},
    lessonGameStats: {},
  };
}

function getLevelFromXp(xp: number): number {
  return Math.max(1, Math.floor(xp / 150) + 1);
}

interface AppStoreState {
  profiles: StudentProfile[];
  activeProfileId: string | null;
  progressByProfile: Record<string, StudentProgress>;
  aiGeneratedLessons: Record<string, CurriculumLesson>;
  darkMode: boolean;
  fontScale: FontScale;
  nightBeforeExamMode: boolean;
  reminderEnabled: boolean;
  reminderTime: string;
  splashSoundEnabled: boolean;
  hasOpenedBefore: boolean;
  voicePrefs: VoicePreferences;
  assistantPrefs: AssistantPreferences;
  assistantUsageToday: AssistantUsageToday;
  aiConfig: AiProviderConfig;
  aiMode: AiResponderMode;
  lessonSourceBySubject: Record<string, LessonSourceType>;
  farahChatsByKey: Record<string, FarahChatMessage[]>;
  pomodoroFocusRunning: boolean;

  // Profile actions
  createProfile: (profile: Omit<StudentProfile, 'id' | 'createdAt'>) => void;
  updateProfile: (id: string, patch: Partial<Omit<StudentProfile, 'id' | 'createdAt'>>) => void;
  switchProfile: (id: string) => void;
  deleteProfile: (id: string) => void;

  // UI & Preferences
  toggleDarkMode: () => void;
  setFontScale: (scale: FontScale) => void;
  toggleNightBeforeExamMode: () => void;
  setReminderSettings: (enabled: boolean, time: string) => void;
  toggleSplashSound: () => void;
  markAppOpened: () => void;
  updateVoicePrefs: (patch: Partial<VoicePreferences>) => void;
  updateAssistantPrefs: (patch: Partial<AssistantPreferences>) => void;
  updateAiConfig: (patch: Partial<AiProviderConfig>) => void;
  setAiMode: (mode: AiResponderMode) => void;
  toggleLocalAi: () => AiResponderMode;
  getSubjectLessonSource: (level: EducationLevel, grade: number, subjectId: string) => LessonSourceType;
  setSubjectLessonSource: (
    level: EducationLevel,
    grade: number,
    subjectId: string,
    source: LessonSourceType
  ) => void;
  addAssistantUsageSeconds: (seconds: number) => void;
  appendFarahMessage: (chatKey: string, msg: FarahChatMessage) => void;
  updateFarahMessage: (chatKey: string, msgId: string, patch: Partial<FarahChatMessage>) => void;
  clearFarahChat: (chatKey: string) => void;
  clearAllFarahChats: () => void;
  setPomodoroFocusRunning: (running: boolean) => void;

  // Learning & Gamification actions
  setLessonStatus: (lessonId: string, status: LessonStatus) => void;
  addXp: (amount: number, subjectId?: string, minutes?: number) => void;
  reviewFlashcard: (cardId: string, quality: 1 | 3 | 4 | 5) => void;
  recordQuizAnswer: (
    subjectId: string,
    lessonId: string,
    question: QuizQuestion & { sourcePage?: string; cardHint?: number },
    isCorrect: boolean
  ) => void;
  clearMistake: (questionId: string) => void;
  completePomodoro: (subjectId?: string) => void;
  completeDailyChallenge: () => void;
  toggleDownloadLesson: (lessonId: string) => void;
  saveAiGeneratedLesson: (
    lesson: CurriculumLesson,
    ctx?: { level?: EducationLevel; grade?: number; subjectId?: string; subjectName?: string },
    options?: { promoteToUpdated?: boolean }
  ) => void;
  unlockBadge: (badgeId: string) => void;
  recordGameRound: (params: {
    gameType: MemoryGameType;
    score: number;
    xpEarned: number;
    accuracy: number;
    subjectId?: string;
    lessonIds?: string[];
    missedItems: Array<Omit<GameMissedItem, 'wrongCount' | 'streakCorrect' | 'lastWrongAt' | 'nextReviewAt'>>;
    resolvedIds?: string[];
  }) => void;
  resolveGameMissedItem: (itemId: string, mastered: boolean) => void;
  updateLessonCardProgress: (
    subjectId: string,
    lessonId: string,
    currentCard: number,
    totalCards: number
  ) => void;
}

function updateStreak(prev: StudentProgress): { streakDays: number; lastStudyDate: string } {
  const today = new Date().toISOString().slice(0, 10);
  if (prev.lastStudyDate === today) {
    return { streakDays: prev.streakDays || 1, lastStudyDate: today };
  }
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (prev.lastStudyDate === yesterday) {
    return { streakDays: (prev.streakDays || 0) + 1, lastStudyDate: today };
  }
  return { streakDays: 1, lastStudyDate: today };
}

export const useAppStore = create<AppStoreState>()(
  persist(
    (set, get) => ({
      profiles: [],
      activeProfileId: null,
      progressByProfile: {},
      aiGeneratedLessons: {},
      darkMode: false,
      fontScale: 1,
      nightBeforeExamMode: false,
      reminderEnabled: false,
      reminderTime: '18:00',
      splashSoundEnabled: true,
      hasOpenedBefore: false,
      voicePrefs: { ...DEFAULT_VOICE_PREFS },
      assistantPrefs: { ...DEFAULT_ASSISTANT_PREFS },
      assistantUsageToday: { date: new Date().toISOString().slice(0, 10), seconds: 0 },
      aiConfig: { ...DEFAULT_AI_CONFIG },
      aiMode: 'auto',
      lessonSourceBySubject: {},
      farahChatsByKey: {},
      pomodoroFocusRunning: false,

      createProfile: (input) => {
        const id = `stu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const newProfile: StudentProfile = {
          ...input,
          id,
          createdAt: Date.now(),
        };
        set((state) => ({
          profiles: [...state.profiles, newProfile],
          activeProfileId: id,
          progressByProfile: {
            ...state.progressByProfile,
            [id]: createEmptyProgress(),
          },
        }));
      },

      updateProfile: (id, patch) => {
        set((state) => ({
          profiles: state.profiles.map((p) => (p.id === id ? { ...p, ...patch } : p)),
        }));
      },

      switchProfile: (id) => {
        set({ activeProfileId: id });
      },

      deleteProfile: (id) => {
        set((state) => {
          const remaining = state.profiles.filter((p) => p.id !== id);
          const nextActive =
            state.activeProfileId === id ? (remaining[0]?.id ?? null) : state.activeProfileId;
          const nextProgress = { ...state.progressByProfile };
          delete nextProgress[id];
          return {
            profiles: remaining,
            activeProfileId: nextActive,
            progressByProfile: nextProgress,
          };
        });
      },

      toggleDarkMode: () => set((s) => ({ darkMode: !s.darkMode })),
      setFontScale: (fontScale) => set({ fontScale }),
      toggleNightBeforeExamMode: () => set((s) => ({ nightBeforeExamMode: !s.nightBeforeExamMode })),
      setReminderSettings: (reminderEnabled, reminderTime) => set({ reminderEnabled, reminderTime }),
      toggleSplashSound: () => set((s) => ({ splashSoundEnabled: !s.splashSoundEnabled })),
      markAppOpened: () => set({ hasOpenedBefore: true }),
      updateVoicePrefs: (patch) =>
        set((s) => ({
          voicePrefs: {
            ...DEFAULT_VOICE_PREFS,
            ...(s.voicePrefs ?? {}),
            ...patch,
          },
        })),
      updateAssistantPrefs: (patch) =>
        set((s) => ({
          assistantPrefs: {
            ...DEFAULT_ASSISTANT_PREFS,
            ...(s.assistantPrefs ?? {}),
            ...patch,
          },
        })),
      updateAiConfig: (patch) =>
        set((s) => ({
          aiConfig: {
            ...DEFAULT_AI_CONFIG,
            ...(s.aiConfig ?? {}),
            ...patch,
          },
        })),
      setAiMode: (aiMode) => set({ aiMode }),
      toggleLocalAi: () => {
        const current = get().aiMode ?? 'auto';
        const next: AiResponderMode = current === 'online_only' ? 'auto' : 'online_only';
        set({ aiMode: next });
        return next;
      },
      getSubjectLessonSource: (level, grade, subjectId) => {
        const key = getLessonSourcePreferenceKey(level, grade, subjectId);
        const val = get().lessonSourceBySubject?.[key];
        return val === 'book' || val === 'updated' || val === 'ai' ? val : 'book';
      },
      setSubjectLessonSource: (level, grade, subjectId, source) => {
        const key = getLessonSourcePreferenceKey(level, grade, subjectId);
        set((s) => ({
          lessonSourceBySubject: {
            ...(s.lessonSourceBySubject ?? {}),
            [key]: source,
          },
        }));
      },
      addAssistantUsageSeconds: (seconds) =>
        set((s) => {
          const today = new Date().toISOString().slice(0, 10);
          const cur = s.assistantUsageToday;
          const prevSec = cur?.date === today ? cur.seconds : 0;
          return {
            assistantUsageToday: {
              date: today,
              seconds: prevSec + Math.max(0, Math.round(seconds)),
            },
          };
        }),
      appendFarahMessage: (chatKey, msg) =>
        set((s) => {
          const prev = s.farahChatsByKey?.[chatKey] ?? [];
          const trimmed = [...prev, msg].slice(-40);
          return {
            farahChatsByKey: {
              ...(s.farahChatsByKey ?? {}),
              [chatKey]: trimmed,
            },
          };
        }),
      updateFarahMessage: (chatKey, msgId, patch) =>
        set((s) => {
          const prev = s.farahChatsByKey?.[chatKey] ?? [];
          return {
            farahChatsByKey: {
              ...(s.farahChatsByKey ?? {}),
              [chatKey]: prev.map((m) => (m.id === msgId ? { ...m, ...patch } : m)),
            },
          };
        }),
      clearFarahChat: (chatKey) =>
        set((s) => {
          const next = { ...(s.farahChatsByKey ?? {}) };
          delete next[chatKey];
          return { farahChatsByKey: next };
        }),
      clearAllFarahChats: () => set({ farahChatsByKey: {} }),
      setPomodoroFocusRunning: (pomodoroFocusRunning) => set({ pomodoroFocusRunning }),

      setLessonStatus: (lessonId, status) => {
        const pid = get().activeProfileId;
        if (!pid) return;
        set((state) => {
          const cur = state.progressByProfile[pid] ?? createEmptyProgress();
          const nextStatuses = { ...cur.lessonStatus, [lessonId]: status };
          const masteredCount = Object.values(nextStatuses).filter((s) => s === 'mastered').length;
          const badges = new Set(cur.badges);
          if (status === 'mastered') badges.add('first_lesson');
          if (masteredCount >= 5) badges.add('master_5');
          const streak = updateStreak(cur);
          if (streak.streakDays >= 3) badges.add('streak_3');
          return {
            progressByProfile: {
              ...state.progressByProfile,
              [pid]: {
                ...cur,
                ...streak,
                lessonStatus: nextStatuses,
                xp: cur.xp + (status === 'mastered' ? 40 : 10),
                badges: Array.from(badges),
              },
            },
          };
        });
      },

      addXp: (amount, subjectId, minutes = 0) => {
        const pid = get().activeProfileId;
        if (!pid) return;
        set((state) => {
          const cur = state.progressByProfile[pid] ?? createEmptyProgress();
          const streak = updateStreak(cur);
          const badges = new Set(cur.badges);
          if (streak.streakDays >= 3) badges.add('streak_3');
          const nextSubjectMinutes = { ...cur.subjectMinutes };
          if (subjectId && minutes > 0) {
            nextSubjectMinutes[subjectId] = (nextSubjectMinutes[subjectId] || 0) + minutes;
          }
          return {
            progressByProfile: {
              ...state.progressByProfile,
              [pid]: {
                ...cur,
                ...streak,
                xp: cur.xp + amount,
                studyMinutes: cur.studyMinutes + minutes,
                subjectMinutes: nextSubjectMinutes,
                badges: Array.from(badges),
              },
            },
          };
        });
      },

      reviewFlashcard: (cardId, quality) => {
        const pid = get().activeProfileId;
        if (!pid) return;
        set((state) => {
          const cur = state.progressByProfile[pid] ?? createEmptyProgress();
          const nextCard = calculateSM2(cur.flashcardsSM2[cardId], quality);
          const streak = updateStreak(cur);
          return {
            progressByProfile: {
              ...state.progressByProfile,
              [pid]: {
                ...cur,
                ...streak,
                xp: cur.xp + (quality >= 4 ? 10 : 5),
                flashcardsSM2: {
                  ...cur.flashcardsSM2,
                  [cardId]: nextCard,
                },
              },
            },
          };
        });
      },

      recordQuizAnswer: (subjectId, lessonId, question, isCorrect) => {
        const pid = get().activeProfileId;
        if (!pid) return;
        set((state) => {
          const cur = state.progressByProfile[pid] ?? createEmptyProgress();
          const nextMistakes = { ...cur.mistakes };
          const now = Date.now();
          if (!isCorrect) {
            const existing = nextMistakes[question.id];
            const record: MistakeRecord = {
              lessonId,
              subjectId,
              questionId: question.id,
              question,
              wrongCount: (existing?.wrongCount ?? 0) + 1,
              lastWrongAt: now,
              sourcePage: question.sourcePage ?? existing?.sourcePage,
              cardHint: question.cardHint ?? existing?.cardHint,
            };
            nextMistakes[question.id] = record;
          } else {
            delete nextMistakes[question.id];
          }

          const prevQuizStat = cur.lessonQuizStats?.[lessonId] ?? {
            answered: 0,
            correct: 0,
            lastAnsweredAt: now,
          };
          const nextQuizStats = {
            ...(cur.lessonQuizStats ?? {}),
            [lessonId]: {
              answered: prevQuizStat.answered + 1,
              correct: prevQuizStat.correct + (isCorrect ? 1 : 0),
              lastAnsweredAt: now,
            },
          };

          const streak = updateStreak(cur);
          const badges = new Set(cur.badges);
          if (cur.xp + 15 >= 150) badges.add('quiz_ace');
          return {
            progressByProfile: {
              ...state.progressByProfile,
              [pid]: {
                ...cur,
                ...streak,
                xp: cur.xp + (isCorrect ? 15 : 3),
                mistakes: nextMistakes,
                lessonQuizStats: nextQuizStats,
                badges: Array.from(badges),
              },
            },
          };
        });
      },

      clearMistake: (questionId) => {
        const pid = get().activeProfileId;
        if (!pid) return;
        set((state) => {
          const cur = state.progressByProfile[pid] ?? createEmptyProgress();
          const nextMistakes = { ...cur.mistakes };
          delete nextMistakes[questionId];
          return {
            progressByProfile: {
              ...state.progressByProfile,
              [pid]: {
                ...cur,
                xp: cur.xp + 15,
                mistakes: nextMistakes,
              },
            },
          };
        });
      },

      completePomodoro: (subjectId) => {
        const pid = get().activeProfileId;
        if (!pid) return;
        set((state) => {
          const cur = state.progressByProfile[pid] ?? createEmptyProgress();
          const badges = new Set(cur.badges);
          badges.add('pomodoro_focus');
          const nextSubjectMinutes = { ...cur.subjectMinutes };
          if (subjectId) {
            nextSubjectMinutes[subjectId] = (nextSubjectMinutes[subjectId] || 0) + 25;
          }
          const streak = updateStreak(cur);
          return {
            progressByProfile: {
              ...state.progressByProfile,
              [pid]: {
                ...cur,
                ...streak,
                xp: cur.xp + 50,
                studyMinutes: cur.studyMinutes + 25,
                subjectMinutes: nextSubjectMinutes,
                pomodoroCompleted: cur.pomodoroCompleted + 1,
                badges: Array.from(badges),
              },
            },
          };
        });
      },

      completeDailyChallenge: () => {
        const pid = get().activeProfileId;
        if (!pid) return;
        const today = new Date().toISOString().slice(0, 10);
        set((state) => {
          const cur = state.progressByProfile[pid] ?? createEmptyProgress();
          if (cur.dailyChallengeDate === today && cur.dailyChallengeDone) return state;
          return {
            progressByProfile: {
              ...state.progressByProfile,
              [pid]: {
                ...cur,
                xp: cur.xp + 35,
                dailyChallengeDate: today,
                dailyChallengeDone: true,
              },
            },
          };
        });
      },

      toggleDownloadLesson: (lessonId) => {
        const pid = get().activeProfileId;
        if (!pid) return;
        set((state) => {
          const cur = state.progressByProfile[pid] ?? createEmptyProgress();
          const exists = cur.downloadedLessonIds.includes(lessonId);
          const next = exists
            ? cur.downloadedLessonIds.filter((id) => id !== lessonId)
            : [...cur.downloadedLessonIds, lessonId];
          return {
            progressByProfile: {
              ...state.progressByProfile,
              [pid]: {
                ...cur,
                downloadedLessonIds: next,
              },
            },
          };
        });
      },

      saveAiGeneratedLesson: (lesson, ctx, options) => {
        const activeProfile = get().profiles.find((p) => p.id === get().activeProfileId);
        const saved = saveAiGeneratedLessonToRepo(
          lesson,
          {
            level: ctx?.level ?? activeProfile?.level,
            grade: ctx?.grade ?? activeProfile?.grade,
            stream: activeProfile?.stream,
            subjectId: ctx?.subjectId ?? lesson.subjectId,
            subjectName: ctx?.subjectName,
            term: lesson.term,
          },
          options
        );
        set((state) => ({
          aiGeneratedLessons: {
            ...state.aiGeneratedLessons,
            [saved.id]: saved,
          },
        }));
      },

      unlockBadge: (badgeId) => {
        const pid = get().activeProfileId;
        if (!pid) return;
        set((state) => {
          const cur = state.progressByProfile[pid] ?? createEmptyProgress();
          if (cur.badges.includes(badgeId)) return state;
          return {
            progressByProfile: {
              ...state.progressByProfile,
              [pid]: {
                ...cur,
                badges: [...cur.badges, badgeId],
              },
            },
          };
        });
      },

      recordGameRound: ({ gameType, score, xpEarned, accuracy, subjectId, lessonIds = [], missedItems, resolvedIds = [] }) => {
        const pid = get().activeProfileId;
        if (!pid) return;
        set((state) => {
          const cur = state.progressByProfile[pid] ?? createEmptyProgress();
          const now = Date.now();
          const nextMissed: Record<string, GameMissedItem> = { ...(cur.gameMissedItems ?? {}) };

          // Record newly missed items with short spaced-repetition review interval (2 minutes -> immediately reviewable)
          for (const item of missedItems) {
            const existing = nextMissed[item.id];
            nextMissed[item.id] = {
              ...item,
              wrongCount: (existing?.wrongCount ?? 0) + 1,
              streakCorrect: 0,
              lastWrongAt: now,
              nextReviewAt: now + 2 * 60 * 1000,
            };
          }

          // Advance or clear resolved items
          for (const rid of resolvedIds) {
            const existing = nextMissed[rid];
            if (!existing) continue;
            const nextStreak = existing.streakCorrect + 1;
            if (nextStreak >= 2) {
              delete nextMissed[rid];
            } else {
              nextMissed[rid] = {
                ...existing,
                streakCorrect: nextStreak,
                nextReviewAt: now + 24 * 60 * 60 * 1000,
              };
            }
          }

          const prevHigh = cur.gameHighScores?.[gameType] ?? 0;
          const nextHighScores = {
            ...(cur.gameHighScores ?? {}),
            [gameType]: Math.max(prevHigh, score),
          };
          const nextGamesCompleted = (cur.gamesCompleted ?? 0) + 1;
          const badges = new Set(cur.badges);
          if (nextGamesCompleted >= 5) badges.add('memory_champion');
          if (gameType === 'map_challenge' && accuracy >= 80) badges.add('map_explorer');
          if (gameType === 'timeline_order' && accuracy >= 80) badges.add('timeline_master');

          const streak = updateStreak(cur);
          if (streak.streakDays >= 3) badges.add('streak_3');

          const nextSubjectMinutes = { ...cur.subjectMinutes };
          if (subjectId) {
            nextSubjectMinutes[subjectId] = (nextSubjectMinutes[subjectId] || 0) + 2;
          }

          const involvedLessons = Array.from(
            new Set([
              ...lessonIds,
              ...missedItems.map((m) => m.lessonId).filter(Boolean),
            ])
          );
          const nextGameStats = { ...(cur.lessonGameStats ?? {}) };
          for (const lid of involvedLessons) {
            const prev = nextGameStats[lid] ?? {
              rounds: 0,
              totalAccuracy: 0,
              bestScore: 0,
              lastPlayedAt: now,
            };
            nextGameStats[lid] = {
              rounds: prev.rounds + 1,
              totalAccuracy: prev.totalAccuracy + accuracy,
              bestScore: Math.max(prev.bestScore, score),
              lastPlayedAt: now,
            };
          }

          return {
            progressByProfile: {
              ...state.progressByProfile,
              [pid]: {
                ...cur,
                ...streak,
                xp: cur.xp + xpEarned,
                studyMinutes: cur.studyMinutes + 2,
                subjectMinutes: nextSubjectMinutes,
                badges: Array.from(badges),
                gameMissedItems: nextMissed,
                gameHighScores: nextHighScores,
                gamesCompleted: nextGamesCompleted,
                lessonGameStats: nextGameStats,
              },
            },
          };
        });
      },

      resolveGameMissedItem: (itemId, mastered) => {
        const pid = get().activeProfileId;
        if (!pid) return;
        set((state) => {
          const cur = state.progressByProfile[pid] ?? createEmptyProgress();
          const nextMissed = { ...(cur.gameMissedItems ?? {}) };
          const existing = nextMissed[itemId];
          if (!existing) return state;

          const now = Date.now();
          if (mastered) {
            delete nextMissed[itemId];
          } else {
            nextMissed[itemId] = {
              ...existing,
              wrongCount: existing.wrongCount + 1,
              streakCorrect: 0,
              lastWrongAt: now,
              nextReviewAt: now + 60 * 1000,
            };
          }

          return {
            progressByProfile: {
              ...state.progressByProfile,
              [pid]: {
                ...cur,
                xp: cur.xp + (mastered ? 12 : 2),
                gameMissedItems: nextMissed,
              },
            },
          };
        });
      },

      updateLessonCardProgress: (subjectId, lessonId, currentCard, totalCards) => {
        const pid = get().activeProfileId;
        if (!pid || totalCards <= 0) return;
        set((state) => {
          const cur = state.progressByProfile[pid] ?? createEmptyProgress();
          const prevMap = cur.lessonCardProgress ?? {};
          const prevEntry = prevMap[lessonId];
          const clampedCurrent = Math.max(0, Math.min(currentCard, totalCards - 1));
          const maxCard = Math.max(prevEntry?.maxCard ?? 0, clampedCurrent);
          const now = Date.now();
          const prevStatus = cur.lessonStatus[lessonId];
          const nextStatuses =
            prevStatus === 'mastered'
              ? cur.lessonStatus
              : { ...cur.lessonStatus, [lessonId]: 'in_progress' as LessonStatus };

          return {
            progressByProfile: {
              ...state.progressByProfile,
              [pid]: {
                ...cur,
                lessonStatus: nextStatuses,
                lessonCardProgress: {
                  ...prevMap,
                  [lessonId]: {
                    currentCard: clampedCurrent,
                    maxCard,
                    totalCards,
                    updatedAt: now,
                  },
                },
                lastOpenedLesson: {
                  subjectId,
                  lessonId,
                  updatedAt: now,
                },
              },
            },
          };
        });
      },
    }),
    {
      name: 'smart-revision-farah-v1',
      partialize: (state) => {
        const { pomodoroFocusRunning: _ignored, ...persisted } = state;
        return persisted;
      },
    }
  )
);

export function useVoicePrefs(): VoicePreferences {
  const voicePrefs = useAppStore((s) => s.voicePrefs);
  return { ...DEFAULT_VOICE_PREFS, ...(voicePrefs ?? {}) };
}

export function useAssistantPrefs(): AssistantPreferences {
  const prefs = useAppStore((s) => s.assistantPrefs);
  return { ...DEFAULT_ASSISTANT_PREFS, ...(prefs ?? {}) };
}

export function useAiConfig(): AiProviderConfig {
  const cfg = useAppStore((s) => s.aiConfig);
  return { ...DEFAULT_AI_CONFIG, ...(cfg ?? {}) };
}

export function useAiMode(): AiResponderMode {
  const mode = useAppStore((s) => s.aiMode);
  return mode === 'online_only' || mode === 'local_only' || mode === 'auto' ? mode : 'auto';
}

export function useSubjectLessonSource(
  level: EducationLevel,
  grade: number,
  subjectId: string
): [LessonSourceType, (source: LessonSourceType) => void] {
  const key = getLessonSourcePreferenceKey(level, grade, subjectId);
  const stored = useAppStore((s) => s.lessonSourceBySubject?.[key]);
  const setSubjectLessonSource = useAppStore((s) => s.setSubjectLessonSource);
  const current: LessonSourceType =
    stored === 'book' || stored === 'updated' || stored === 'ai' ? stored : 'book';
  return [
    current,
    (nextSource: LessonSourceType) => setSubjectLessonSource(level, grade, subjectId, nextSource),
  ];
}

export function useActiveProfile(): StudentProfile | null {
  const profiles = useAppStore((s) => s.profiles);
  const activeId = useAppStore((s) => s.activeProfileId);
  return profiles.find((p) => p.id === activeId) ?? null;
}

export function useActiveProgress(): StudentProgress {
  const activeId = useAppStore((s) => s.activeProfileId);
  const map = useAppStore((s) => s.progressByProfile);
  if (!activeId || !map[activeId]) return createEmptyProgress();
  return map[activeId];
}

export { getLevelFromXp };
