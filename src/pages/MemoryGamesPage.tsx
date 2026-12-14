import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Gamepad2,
  HelpCircle,
  Info,
  Layers,
  MapPin,
  PenLine,
  Search,
  Shuffle,
  Star,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { getAllSubjects, getSubjectsForStudent } from '../data/curriculumCatalog';
import { LocalAiToggleControl } from '../components/LocalAiControls';
import { LessonSourceControl, MissingSourceBanner } from '../components/LessonSourceControl';
import { getEnrichedSubjectsForStudent, useLessonRepoRevision } from '../services/lessonRepository';
import { useActiveProgress, useAppStore, useSubjectLessonSource } from '../store/useAppStore';
import {
  classifyHgcSubject,
  collectHgcLessons,
  generateFillBlankQuestions,
  generateMapChallengeRounds,
  generateMemoryMatchDeck,
  generateSpeedTfQuestions,
  generateTimelineOrderRound,
  generateWhoAmIQuestions,
  MEMORY_GAME_META,
  type FillBlankQuestion,
  type HgcSubjectCategory,
  type MapChallengeRound,
  type MemoryMatchPair,
  type SpeedTfQuestion,
  type TimelineOrderRound,
  type WhoAmIQuestion,
} from '../services/memoryGameGenerator';
import type {
  GameDifficulty,
  GameMissedItem,
  MemoryGameType,
  StudentProfile,
  TermNumber,
} from '../types/curriculum';
import { TimelineOrderGame } from '../components/games/TimelineOrderGame';
import { WhoAmIGame } from '../components/games/WhoAmIGame';
import { MapChallengeGame } from '../components/games/MapChallengeGame';
import { MemoryMatchGame } from '../components/games/MemoryMatchGame';
import { FillBlankGame } from '../components/games/FillBlankGame';
import { SpeedTfGame } from '../components/games/SpeedTfGame';
import { RoundSummaryView } from '../components/games/RoundSummaryView';
import { SmartReviewGame } from '../components/games/SmartReviewGame';
import type { GameRoundOutcome } from '../components/games/types';
import { voiceService } from '../services/voiceService';

interface MemoryGamesPageProps {
  profile: StudentProfile;
  onPlayingChange?: (playing: boolean) => void;
  initialLessonFocus?: { subjectId: string; lessonId: string; nonce: number } | null;
  onReviewLesson?: (subjectId: string, lessonId: string, hintText?: string) => void;
}

type ScreenState =
  | { view: 'MENU' }
  | {
      view: 'PLAYING';
      gameType: MemoryGameType;
      seed: number;
      payload:
        | { kind: 'timeline_order'; data: TimelineOrderRound }
        | { kind: 'who_am_i'; data: WhoAmIQuestion[] }
        | { kind: 'map_challenge'; data: MapChallengeRound[] }
        | { kind: 'memory_match'; data: MemoryMatchPair[] }
        | { kind: 'fill_blank'; data: FillBlankQuestion[] }
        | { kind: 'speed_tf'; data: SpeedTfQuestion[] };
    }
  | { view: 'SUMMARY'; outcome: GameRoundOutcome }
  | { view: 'SMART_REVIEW'; items: GameMissedItem[] };

const GAME_ORDER: MemoryGameType[] = [
  'timeline_order',
  'who_am_i',
  'map_challenge',
  'memory_match',
  'fill_blank',
  'speed_tf',
];

const FILTER_COLLAPSE_STORAGE_KEY = 'farah-games-filter-collapsed-v1';

const SUBJECT_CHIPS: Array<{ id: HgcSubjectCategory; label: string }> = [
  { id: 'all', label: 'الكل' },
  { id: 'history', label: 'تاريخ' },
  { id: 'geography', label: 'جغرافيا' },
  { id: 'civic', label: 'مدنية' },
  { id: 'other', label: 'مواد أخرى' },
];

const TERM_CHIPS: Array<{ id: TermNumber | 'all'; label: string }> = [
  { id: 'all', label: 'الكل' },
  { id: 1, label: '1' },
  { id: 2, label: '2' },
  { id: 3, label: '3' },
];

const DIFFICULTY_CHIPS: Array<{ id: GameDifficulty; label: string }> = [
  { id: 'easy', label: 'سهل' },
  { id: 'medium', label: 'متوسط' },
  { id: 'hard', label: 'صعب' },
];

function getGameIcon(gameType: MemoryGameType) {
  switch (gameType) {
    case 'timeline_order':
      return Clock;
    case 'who_am_i':
      return HelpCircle;
    case 'map_challenge':
      return MapPin;
    case 'memory_match':
      return Layers;
    case 'fill_blank':
      return PenLine;
    case 'speed_tf':
      return CheckSquare;
  }
}

interface GameColorTheme {
  card: string;
  iconBox: string;
  subjectText: string;
}

function getGameTheme(gameType: MemoryGameType, categoryFilter: HgcSubjectCategory): GameColorTheme {
  // History = gold/amber, Geography = emerald/sky, Civic = teal
  let subjectKind: 'history' | 'geography' | 'civic' | 'mixed' = 'mixed';
  if (gameType === 'timeline_order') {
    subjectKind = 'history';
  } else if (gameType === 'map_challenge') {
    subjectKind = 'geography';
  } else if (gameType === 'who_am_i') {
    subjectKind = categoryFilter === 'history' ? 'history' : 'civic';
  } else if (categoryFilter === 'other') {
    subjectKind = 'mixed';
  } else if (categoryFilter !== 'all') {
    subjectKind = categoryFilter;
  }

  if (subjectKind === 'history') {
    return {
      card: 'border-amber-200/90 dark:border-amber-800/70 bg-gradient-to-br from-amber-50/80 to-white dark:from-amber-950/30 dark:to-slate-900',
      iconBox: 'bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300',
      subjectText: 'text-amber-700 dark:text-amber-400',
    };
  }
  if (subjectKind === 'geography') {
    return {
      card: 'border-emerald-200/90 dark:border-emerald-800/70 bg-gradient-to-br from-emerald-50/80 to-white dark:from-emerald-950/30 dark:to-slate-900',
      iconBox: 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300',
      subjectText: 'text-emerald-700 dark:text-emerald-400',
    };
  }
  if (subjectKind === 'civic') {
    return {
      card: 'border-teal-200/90 dark:border-teal-800/70 bg-gradient-to-br from-teal-50/80 to-white dark:from-teal-950/30 dark:to-slate-900',
      iconBox: 'bg-teal-100 dark:bg-teal-900/60 text-teal-700 dark:text-teal-300',
      subjectText: 'text-teal-700 dark:text-teal-400',
    };
  }

  // Distinct calm educational accents for general cross-subject games when filter = 'all'
  if (gameType === 'memory_match') {
    return {
      card: 'border-sky-200/90 dark:border-sky-800/70 bg-gradient-to-br from-sky-50/80 to-white dark:from-sky-950/30 dark:to-slate-900',
      iconBox: 'bg-sky-100 dark:bg-sky-900/60 text-sky-700 dark:text-sky-300',
      subjectText: 'text-sky-700 dark:text-sky-400',
    };
  }
  if (gameType === 'fill_blank') {
    return {
      card: 'border-amber-200/80 dark:border-amber-800/70 bg-gradient-to-br from-amber-50/60 to-white dark:from-amber-950/25 dark:to-slate-900',
      iconBox: 'bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300',
      subjectText: 'text-amber-700 dark:text-amber-400',
    };
  }
  return {
    card: 'border-teal-200/80 dark:border-teal-800/70 bg-gradient-to-br from-teal-50/70 to-white dark:from-teal-950/25 dark:to-slate-900',
    iconBox: 'bg-teal-100 dark:bg-teal-900/60 text-teal-700 dark:text-teal-300',
    subjectText: 'text-teal-700 dark:text-teal-400',
  };
}

export const MemoryGamesPage: React.FC<MemoryGamesPageProps> = ({
  profile,
  onPlayingChange,
  initialLessonFocus = null,
  onReviewLesson,
}) => {
  const progress = useActiveProgress();
  const repoRev = useLessonRepoRevision();
  const darkMode = useAppStore((s) => s.darkMode);
  const aiGeneratedLessons = useAppStore((s) => s.aiGeneratedLessons);
  const recordGameRound = useAppStore((s) => s.recordGameRound);
  const resolveGameMissedItem = useAppStore((s) => s.resolveGameMissedItem);

  const studentSubjects = useMemo(
    () =>
      getEnrichedSubjectsForStudent(
        getSubjectsForStudent(profile.level, profile.grade, profile.stream),
        profile.level,
        profile.grade,
        profile.stream
      ),
    [profile.level, profile.grade, profile.stream, repoRev]
  );

  const studentHasRichHgc = useMemo(
    () =>
      collectHgcLessons({
        subjects: studentSubjects,
        aiCache: aiGeneratedLessons,
      }).length > 0,
    [studentSubjects, aiGeneratedLessons, repoRev]
  );

  const [scope, setScope] = useState<'student' | 'all_documented'>(
    studentHasRichHgc ? 'student' : 'all_documented'
  );
  const [category, setCategory] = useState<HgcSubjectCategory>('all');
  const [term, setTerm] = useState<TermNumber | 'all'>('all');
  const [selectedLessonIds, setSelectedLessonIds] = useState<string[]>([]);
  const [difficulty, setDifficulty] = useState<GameDifficulty>('medium');
  const [muted, setMuted] = useState(false);
  const [screen, setScreen] = useState<ScreenState>({ view: 'MENU' });
  const [notice, setNotice] = useState<string | null>(null);
  const [gameLessonSource, setGameLessonSource] = useSubjectLessonSource(
    profile.level,
    profile.grade,
    `games_${category}`
  );

  // Sync when launched directly from LessonStudio or ReviewTheater ("ألعاب هذا الدرس")
  useEffect(() => {
    if (!initialLessonFocus) return;
    const subj = studentSubjects.find((s) => s.id === initialLessonFocus.subjectId);
    const cat = subj ? classifyHgcSubject(subj) ?? 'other' : 'all';
    setScope('student');
    setCategory(cat);
    setTerm('all');
    setSelectedLessonIds([initialLessonFocus.lessonId]);
    setScreen({ view: 'MENU' });
    setNotice(null);
  }, [initialLessonFocus, studentSubjects]);

  // Filter collapse (persisted) + scroll auto-fold sticky chip
  const [filterCollapsed, setFilterCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(FILTER_COLLAPSE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [scrolledPastFilter, setScrolledPastFilter] = useState(false);

  // Bottom sheets
  const [lessonSheetOpen, setLessonSheetOpen] = useState(false);
  const [lessonSearchQuery, setLessonSearchQuery] = useState('');
  const [draftLessonIds, setDraftLessonIds] = useState<string[]>([]);
  const [sourceSheetOpen, setSourceSheetOpen] = useState(false);
  const [goalSheetGameId, setGoalSheetGameId] = useState<MemoryGameType | null>(null);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  const isFullscreenStage =
    screen.view === 'PLAYING' || (screen.view === 'SMART_REVIEW' && screen.items.length > 0);

  useEffect(() => {
    onPlayingChange?.(isFullscreenStage);
    return () => {
      onPlayingChange?.(false);
    };
  }, [isFullscreenStage, onPlayingChange]);

  // Persist manual collapse preference
  useEffect(() => {
    try {
      localStorage.setItem(FILTER_COLLAPSE_STORAGE_KEY, filterCollapsed ? '1' : '0');
    } catch {
      // Ignore
    }
  }, [filterCollapsed]);

  // Track scroll position to pin the compact sticky summary chip once scrolled past filter panel
  useEffect(() => {
    if (screen.view !== 'MENU') {
      setScrolledPastFilter(false);
      return;
    }
    const handleScroll = () => {
      setScrolledPastFilter(window.scrollY > 145);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [screen.view]);

  // Suppress floating Farah FAB while any bottom sheet is open, and shift FAB slightly above bottom CTA bar
  const anySheetOpen = lessonSheetOpen || sourceSheetOpen || goalSheetGameId !== null;
  useEffect(() => {
    if (!anySheetOpen) return;
    window.dispatchEvent(new CustomEvent('farah-fab:suppress', { detail: true }));
    return () => {
      window.dispatchEvent(new CustomEvent('farah-fab:suppress', { detail: false }));
    };
  }, [anySheetOpen]);

  useEffect(() => {
    if (screen.view !== 'MENU') return;
    window.dispatchEvent(new CustomEvent('farah-fab:avoid-bottom', { detail: true }));
    return () => {
      window.dispatchEvent(new CustomEvent('farah-fab:avoid-bottom', { detail: false }));
    };
  }, [screen.view]);

  const includeOtherSubjects =
    category === 'other' || selectedLessonIds.length > 0 || gameLessonSource !== 'book';

  const activeSubjects = useMemo(() => {
    const base = scope === 'student' ? studentSubjects : getAllSubjects();
    return includeOtherSubjects
      ? base
      : base.filter((s) => classifyHgcSubject(s) !== null);
  }, [scope, studentSubjects, includeOtherSubjects]);

  // Total documented count for Scope sheet subtitle
  const allDocumentedCount = useMemo(
    () =>
      collectHgcLessons({
        subjects: getAllSubjects().filter((s) => classifyHgcSubject(s) !== null),
        aiCache: aiGeneratedLessons,
        preferredSource: gameLessonSource,
      }).length,
    [aiGeneratedLessons, gameLessonSource, repoRev]
  );

  // All lessons in the active scope (for plausible distractors / word bank pools)
  const poolLessons = useMemo(
    () =>
      collectHgcLessons({
        subjects: activeSubjects,
        aiCache: aiGeneratedLessons,
        preferredSource: gameLessonSource,
        level: scope === 'student' ? profile.level : undefined,
        grade: scope === 'student' ? profile.grade : undefined,
        stream: scope === 'student' ? profile.stream : undefined,
        includeAllSubjects: includeOtherSubjects,
      }),
    [
      activeSubjects,
      aiGeneratedLessons,
      gameLessonSource,
      scope,
      profile.level,
      profile.grade,
      profile.stream,
      includeOtherSubjects,
      repoRev,
    ]
  );

  // Filtered lessons according to category + term (used to populate the lesson selector)
  const termCategoryLessons = useMemo(
    () =>
      collectHgcLessons({
        subjects: activeSubjects,
        aiCache: aiGeneratedLessons,
        preferredSource: gameLessonSource,
        level: scope === 'student' ? profile.level : undefined,
        grade: scope === 'student' ? profile.grade : undefined,
        stream: scope === 'student' ? profile.stream : undefined,
        category,
        term,
        includeAllSubjects: includeOtherSubjects,
      }),
    [
      activeSubjects,
      aiGeneratedLessons,
      gameLessonSource,
      scope,
      profile.level,
      profile.grade,
      profile.stream,
      category,
      term,
      includeOtherSubjects,
      repoRev,
    ]
  );

  // Final filtered lessons (supporting empty = all, or multi-select lesson IDs)
  const filteredLessons = useMemo(() => {
    if (selectedLessonIds.length === 0) return termCategoryLessons;
    const picked = new Set(selectedLessonIds);
    const matching = termCategoryLessons.filter((e) => picked.has(e.lesson.id));
    return matching.length > 0 ? matching : termCategoryLessons;
  }, [termCategoryLessons, selectedLessonIds]);

  const anySourceFallback = useMemo(
    () => filteredLessons.some((e) => e.isFallback),
    [filteredLessons]
  );

  const civicStatusNote = useMemo(() => {
    const civicSubj = activeSubjects.find((s) => classifyHgcSubject(s) === 'civic');
    return civicSubj?.descriptionNote;
  }, [activeSubjects]);

  const allMissedItems = useMemo(
    () =>
      Object.values(progress.gameMissedItems ?? {}).sort(
        (a, b) => b.wrongCount - a.wrongCount || a.nextReviewAt - b.nextReviewAt
      ),
    [progress.gameMissedItems]
  );

  const availability = useMemo(() => {
    const timelineCount = filteredLessons.reduce(
      (sum, e) => sum + (e.lesson.timeline?.length ?? 0),
      0
    );
    const orderQuizCount = filteredLessons.reduce(
      (sum, e) => sum + (e.lesson.quiz ?? []).filter((q) => q.type === 'order').length,
      0
    );
    const whoCount = filteredLessons.reduce(
      (sum, e) => sum + (e.lesson.keyTerms?.length ?? 0) + (e.lesson.timeline?.length ?? 0),
      0
    );
    const mapCount = filteredLessons.filter(
      (e) => (e.lesson.mapExercise?.regions?.length ?? 0) > 0
    ).length;
    const matchCount = filteredLessons.reduce(
      (sum, e) =>
        sum +
        (e.lesson.timeline?.length ?? 0) +
        (e.lesson.keyTerms?.length ?? 0) +
        (e.lesson.flashcards?.length ?? 0) +
        (e.lesson.quiz ?? []).filter((q) => q.type === 'match').length,
      0
    );
    const fillCount = filteredLessons.reduce(
      (sum, e) =>
        sum +
        (e.lesson.quiz ?? []).filter((q) => q.type === 'fill').length +
        (e.lesson.keyTerms?.length ?? 0) +
        (e.lesson.timeline?.length ?? 0),
      0
    );
    const tfCount = filteredLessons.reduce(
      (sum, e) =>
        sum +
        (e.lesson.quiz ?? []).filter((q) => q.type === 'tf').length +
        (e.lesson.timeline?.length ?? 0) +
        (e.lesson.keyTerms?.length ?? 0),
      0
    );

    return {
      timeline_order: timelineCount >= 3 || orderQuizCount >= 1,
      who_am_i: whoCount >= 1 && poolLessons.length >= 1,
      map_challenge: mapCount >= 1,
      memory_match: matchCount >= 3,
      fill_blank: fillCount >= 1,
      speed_tf: tfCount >= 1,
    } satisfies Record<MemoryGameType, boolean>;
  }, [filteredLessons, poolLessons.length]);

  const orderedGames = useMemo(() => {
    const ready: MemoryGameType[] = [];
    const notReady: MemoryGameType[] = [];
    for (const id of GAME_ORDER) {
      if (availability[id]) ready.push(id);
      else notReady.push(id);
    }
    return [...ready, ...notReady];
  }, [availability]);

  const readyGames = useMemo(
    () => GAME_ORDER.filter((id) => availability[id]),
    [availability]
  );

  const launchGame = (gameType: MemoryGameType) => {
    setNotice(null);
    const seed = Date.now();

    if (gameType === 'timeline_order') {
      const round = generateTimelineOrderRound(filteredLessons, difficulty);
      if (!round) {
        setNotice(
          category === 'geography'
            ? 'لعبة «رتّب الزمن» مخصصة للأحداث التاريخية ذات التسلسل الزمني. اختر مادة التاريخ أو الكل للعب.'
            : category === 'civic'
              ? civicStatusNote ?? 'لا تتوفر دروس تربية مدنية مضافة في ملف JSON حالياً (يحتاج مراجعة).'
              : 'لا تتوفر أحداث زمنية كافية في الدرس المختار حالياً لتكوين خط زمني.'
        );
        return;
      }
      setScreen({
        view: 'PLAYING',
        gameType,
        seed,
        payload: { kind: 'timeline_order', data: round },
      });
      return;
    }

    if (gameType === 'who_am_i') {
      const qs = generateWhoAmIQuestions(filteredLessons, poolLessons, difficulty, progress);
      if (qs.length === 0) {
        setNotice(
          category === 'civic'
            ? civicStatusNote ?? 'لا تتوفر دروس تربية مدنية مضافة في ملف JSON حالياً (يحتاج مراجعة).'
            : 'لا تتوفر مصطلحات أو شخصيات كافية في هذا الفلتر.'
        );
        return;
      }
      setScreen({
        view: 'PLAYING',
        gameType,
        seed,
        payload: { kind: 'who_am_i', data: qs },
      });
      return;
    }

    if (gameType === 'map_challenge') {
      const rounds = generateMapChallengeRounds(filteredLessons);
      if (rounds.length === 0) {
        setNotice(
          category !== 'geography' && category !== 'all'
            ? 'لعبة «خريطة التحدي» تعتمد على الخرائط الجغرافية التفاعلية. اختر مادة الجغرافيا أو الكل.'
            : 'هذا الدرس لا يتضمن خريطة تفاعلية في الكتاب المدرسي؛ اختر «جميع الدروس» أو درساً جغرافياً آخر.'
        );
        return;
      }
      setScreen({
        view: 'PLAYING',
        gameType,
        seed,
        payload: { kind: 'map_challenge', data: rounds },
      });
      return;
    }

    if (gameType === 'memory_match') {
      const pairs = generateMemoryMatchDeck(filteredLessons, difficulty, progress);
      if (pairs.length < 3) {
        setNotice(
          category === 'civic'
            ? civicStatusNote ?? 'لا تتوفر دروس تربية مدنية مضافة في ملف JSON حالياً (يحتاج مراجعة).'
            : 'الدرس المختار لا يحتوي على أزواج كافية؛ جرّب اختيار الفصل كاملاً أو «جميع الدروس».'
        );
        return;
      }
      setScreen({
        view: 'PLAYING',
        gameType,
        seed,
        payload: { kind: 'memory_match', data: pairs },
      });
      return;
    }

    if (gameType === 'fill_blank') {
      const qs = generateFillBlankQuestions(filteredLessons, poolLessons, difficulty, progress);
      if (qs.length === 0) {
        setNotice(
          category === 'civic'
            ? civicStatusNote ?? 'لا تتوفر دروس تربية مدنية مضافة في ملف JSON حالياً (يحتاج مراجعة).'
            : 'لا تتوفر جمل كافية لإكمال الفراغ في هذا الفلتر.'
        );
        return;
      }
      setScreen({
        view: 'PLAYING',
        gameType,
        seed,
        payload: { kind: 'fill_blank', data: qs },
      });
      return;
    }

    if (gameType === 'speed_tf') {
      const qs = generateSpeedTfQuestions(filteredLessons, poolLessons, difficulty, progress);
      if (qs.length === 0) {
        setNotice(
          category === 'civic'
            ? civicStatusNote ?? 'لا تتوفر دروس تربية مدنية مضافة في ملف JSON حالياً (يحتاج مراجعة).'
            : 'لا تتوفر عبارات صح أم خطأ كافية في هذا الفلتر.'
        );
        return;
      }
      setScreen({
        view: 'PLAYING',
        gameType,
        seed,
        payload: { kind: 'speed_tf', data: qs },
      });
    }
  };

  const handleLaunchRandomGame = () => {
    if (readyGames.length === 0) {
      setNotice('لا توجد لعبة جاهزة في هذا الفلتر. جرّب اختيار «الكل» للمادة أو الفصل.');
      return;
    }
    const randomPick = readyGames[Math.floor(Math.random() * readyGames.length)];
    launchGame(randomPick);
  };

  const handleGameFinish = (outcome: GameRoundOutcome) => {
    const accuracy =
      outcome.totalCount > 0 ? Math.round((outcome.correctCount / outcome.totalCount) * 100) : 0;

    recordGameRound({
      gameType: outcome.gameType,
      score: outcome.score,
      xpEarned: outcome.xpEarned,
      accuracy,
      subjectId: outcome.subjectId,
      lessonIds: outcome.lessonIds,
      missedItems: outcome.mistakes.map((m) => ({
        id: m.id,
        gameType: m.gameType,
        subjectId: m.subjectId,
        subjectName: m.subjectName,
        lessonId: m.lessonId,
        lessonTitle: m.lessonTitle,
        sourcePage: m.sourcePage,
        prompt: m.prompt,
        correctAnswer: m.correctAnswer,
        explanation: m.explanation,
      })),
    });

    setScreen({ view: 'SUMMARY', outcome });
  };

  const openSmartReviewFromOutcome = (outcome: GameRoundOutcome) => {
    const now = Date.now();
    const retryItems: GameMissedItem[] = outcome.mistakes.map((m) => ({
      id: m.id,
      gameType: m.gameType,
      subjectId: m.subjectId,
      subjectName: m.subjectName,
      lessonId: m.lessonId,
      lessonTitle: m.lessonTitle,
      sourcePage: m.sourcePage,
      prompt: m.prompt,
      correctAnswer: m.correctAnswer,
      explanation: m.explanation,
      wrongCount: 1,
      streakCorrect: 0,
      lastWrongAt: now,
      nextReviewAt: now,
    }));
    setScreen({ view: 'SMART_REVIEW', items: retryItems });
  };

  // ============================================================
  // Active Game / Summary / Smart Review Screens
  // ============================================================
  const handleJumpToLesson = onReviewLesson
    ? (subjectId: string, lessonId: string, hintText?: string) => {
        voiceService.cancel();
        onReviewLesson(subjectId, lessonId, hintText);
      }
    : undefined;

  if (screen.view === 'PLAYING') {
    const exitToMenu = () => {
      voiceService.cancel();
      setScreen({ view: 'MENU' });
    };
    const toggleMute = () =>
      setMuted((m) => {
        const next = !m;
        if (next) voiceService.cancel();
        return next;
      });

    return (
      <>
        {screen.payload.kind === 'timeline_order' && (
          <TimelineOrderGame
            key={screen.seed}
            round={screen.payload.data}
            difficulty={difficulty}
            muted={muted}
            onToggleMute={toggleMute}
            onExit={exitToMenu}
            onFinish={handleGameFinish}
            onReviewLesson={handleJumpToLesson}
          />
        )}
        {screen.payload.kind === 'who_am_i' && (
          <WhoAmIGame
            key={screen.seed}
            questions={screen.payload.data}
            difficulty={difficulty}
            muted={muted}
            onToggleMute={toggleMute}
            onExit={exitToMenu}
            onFinish={handleGameFinish}
            onReviewLesson={handleJumpToLesson}
          />
        )}
        {screen.payload.kind === 'map_challenge' && (
          <MapChallengeGame
            key={screen.seed}
            rounds={screen.payload.data}
            difficulty={difficulty}
            muted={muted}
            onToggleMute={toggleMute}
            onExit={exitToMenu}
            onFinish={handleGameFinish}
            onReviewLesson={handleJumpToLesson}
          />
        )}
        {screen.payload.kind === 'memory_match' && (
          <MemoryMatchGame
            key={screen.seed}
            pairs={screen.payload.data}
            difficulty={difficulty}
            muted={muted}
            onToggleMute={toggleMute}
            onExit={exitToMenu}
            onFinish={handleGameFinish}
          />
        )}
        {screen.payload.kind === 'fill_blank' && (
          <FillBlankGame
            key={screen.seed}
            questions={screen.payload.data}
            difficulty={difficulty}
            muted={muted}
            onToggleMute={toggleMute}
            onExit={exitToMenu}
            onFinish={handleGameFinish}
            onReviewLesson={handleJumpToLesson}
          />
        )}
        {screen.payload.kind === 'speed_tf' && (
          <SpeedTfGame
            key={screen.seed}
            questions={screen.payload.data}
            difficulty={difficulty}
            muted={muted}
            onToggleMute={toggleMute}
            onExit={exitToMenu}
            onFinish={handleGameFinish}
            onReviewLesson={handleJumpToLesson}
          />
        )}
      </>
    );
  }

  if (screen.view === 'SUMMARY') {
    return (
      <RoundSummaryView
        outcome={screen.outcome}
        onPlayAgain={() => launchGame(screen.outcome.gameType)}
        onRetryMistakes={() => openSmartReviewFromOutcome(screen.outcome)}
        onOpenSmartReview={() => setScreen({ view: 'SMART_REVIEW', items: allMissedItems })}
        onBackToMenu={() => setScreen({ view: 'MENU' })}
        onReviewLesson={handleJumpToLesson}
        dueReviewCount={allMissedItems.length}
      />
    );
  }

  if (screen.view === 'SMART_REVIEW') {
    return (
      <SmartReviewGame
        items={screen.items}
        muted={muted}
        onToggleMute={() =>
          setMuted((m) => {
            const next = !m;
            if (next) voiceService.cancel();
            return next;
          })
        }
        onResolveItem={resolveGameMissedItem}
        onBack={() => {
          voiceService.cancel();
          setScreen({ view: 'MENU' });
        }}
        onReviewLesson={handleJumpToLesson}
      />
    );
  }

  // Derived labels for compact buttons & sticky summary chip
  const subjectLabel = SUBJECT_CHIPS.find((s) => s.id === category)?.label ?? 'الكل';
  const termLabel = term === 'all' ? 'الكل' : `ف${term}`;
  const difficultyLabel = DIFFICULTY_CHIPS.find((d) => d.id === difficulty)?.label ?? 'متوسط';
  const summaryChipText = `${subjectLabel} · ${termLabel} · ${difficultyLabel}`;

  const lessonButtonLabel =
    selectedLessonIds.length === 0
      ? `الدرس: جميع الدروس (${termCategoryLessons.length})`
      : selectedLessonIds.length === 1
        ? `الدرس: ${
            termCategoryLessons.find((l) => l.lesson.id === selectedLessonIds[0])?.lesson.title ??
            'درس محدد'
          }`
        : `الدرس: ${selectedLessonIds.length} دروس محددة`;

  const sourceButtonLabel = scope === 'student' ? 'النطاق: مستواي' : 'النطاق: الموثقة';

  const openLessonPicker = () => {
    setDraftLessonIds(selectedLessonIds);
    setLessonSearchQuery('');
    setLessonSheetOpen(true);
  };

  const searchedLessons = termCategoryLessons.filter((entry) => {
    const q = lessonSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.lesson.title.toLowerCase().includes(q) ||
      entry.subject.name.toLowerCase().includes(q)
    );
  });

  const handleCardPointerDown = (gameId: MemoryGameType) => {
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
    }
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setGoalSheetGameId(gameId);
    }, 520);
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  // ============================================================
  // COMPACT MOBILE-FIRST MENU HUB VIEW
  // ============================================================
  return (
    <div className="space-y-3 pb-16">
      {/* Pinned Sticky Summary Chip Bar when Filter Panel is collapsed or scrolled out of view */}
      {(filterCollapsed || scrolledPastFilter) && (
        <div className="sticky top-14 z-20 -mx-3 sm:mx-0 px-3 sm:px-0 py-1.5 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 shadow-xs">
            <button
              type="button"
              onClick={() => {
                setFilterCollapsed(false);
                if (scrolledPastFilter) {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              className="flex items-center gap-2 min-w-0 flex-1 text-right min-h-[34px]"
            >
              <Gamepad2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                {summaryChipText}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                {filteredLessons.length} درس
              </span>
              <LocalAiToggleControl variant="inline" showBadge={false} />
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300"
              >
                {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compact Top Filter Panel (<= 200px height when expanded, all rows visible together) */}
      {!filterCollapsed && (
        <section
          aria-label="خيارات الألعاب"
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 space-y-2 shadow-xs"
        >
          {/* Compact Top Strip: Title + Quick Review + Mute + Fold Arrow */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Gamepad2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <h1 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                ألعاب الذاكرة
              </h1>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setScreen({ view: 'SMART_REVIEW', items: allMissedItems })}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-extrabold min-h-[30px] tabular-nums ${
                  allMissedItems.length > 0
                    ? 'bg-amber-600 text-white hover:bg-amber-700'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Brain className="w-3.5 h-3.5" />
                <span>أخطاء ({allMissedItems.length})</span>
              </button>

              <LocalAiToggleControl variant="inline" hideBadgeOnXs />

              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => setFilterCollapsed(true)}
                aria-label="طي لوحة الاختيارات"
                title="طي لوحة الاختيارات"
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                <ChevronUp className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Row 1: Subject horizontal scrollable chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {SUBJECT_CHIPS.map((item) => {
              const active = category === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setCategory(item.id);
                    setSelectedLessonIds([]);
                    setNotice(null);
                  }}
                  className={`px-3 h-8 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Row 2: Term chips + Row 3: Difficulty segmented inline on wider screens, stacked tightly on mobile */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {/* Row 2: Term chips */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
                الفصل:
              </span>
              <div className="flex items-center gap-1 flex-1">
                {TERM_CHIPS.map((tChip) => {
                  const active = term === tChip.id;
                  return (
                    <button
                      key={String(tChip.id)}
                      type="button"
                      onClick={() => {
                        setTerm(tChip.id);
                        setSelectedLessonIds([]);
                        setNotice(null);
                      }}
                      className={`flex-1 h-7 rounded-lg text-xs font-extrabold transition-colors tabular-nums ${
                        active
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {tChip.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Row 3: Difficulty segmented bar */}
            <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 h-8">
              {DIFFICULTY_CHIPS.map((lvl) => (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => setDifficulty(lvl.id)}
                  className={`rounded-lg text-xs font-extrabold transition-colors ${
                    difficulty === lvl.id
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {lvl.label}
                </button>
              ))}
            </div>
          </div>

          {/* Row 4: Lesson Bottom Sheet trigger + Source Bottom Sheet trigger on a single line */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={openLessonPicker}
              className="flex-[1.35] min-w-0 h-8 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between gap-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-100 hover:border-emerald-400"
            >
              <span className="truncate">{lessonButtonLabel}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => setSourceSheetOpen(true)}
              className="flex-1 min-w-0 h-8 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-emerald-400"
            >
              <span className="truncate">{sourceButtonLabel}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>
          </div>

          {/* Row 4b: Unified Lesson Source Selector (Book / Updated / AI) */}
          <LessonSourceControl
            compact
            value={gameLessonSource}
            onChange={(next) => {
              setGameLessonSource(next);
              setNotice(null);
            }}
            darkMode={darkMode}
          />

          {/* Compact 12px summary line */}
          <p className="text-[12px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums leading-none pt-0.5">
            {filteredLessons.length} درساً جاهزاً · {progress.gamesCompleted ?? 0} جولات منجزة
          </p>
        </section>
      )}

      {(anySourceFallback || (filteredLessons.length === 0 && gameLessonSource !== 'book')) && (
        <MissingSourceBanner
          requestedSource={gameLessonSource}
          actualSource={filteredLessons[0]?.actualSource}
          onGenerateLesson={() =>
            window.dispatchEvent(
              new CustomEvent('farah-generator:open', {
                detail: {
                  level: profile.level,
                  grade: profile.grade,
                  stream: profile.stream,
                  term: term === 'all' ? 1 : term,
                },
              })
            )
          }
          darkMode={darkMode}
        />
      )}

      {/* Honest Status Note for Civic Education or Empty Filter */}
      {category === 'civic' && filteredLessons.length === 0 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 px-3 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">
            {civicStatusNote ??
              'مادة التربية المدنية لهذا المستوى: يحتاج مراجعة (لم يُضف محتوى دروسها بعد).'}
          </span>
          <button
            type="button"
            onClick={() => setCategory('all')}
            className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-[11px] font-bold hover:bg-amber-700"
          >
            عرض التاريخ والجغرافيا
          </button>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 px-3 py-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span>{notice}</span>
          <div className="flex items-center gap-1.5">
            {category !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  setCategory('all');
                  setSelectedLessonIds([]);
                  setNotice(null);
                }}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700"
              >
                كل المواد
              </button>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="إغلاق التنبيه"
              className="p-1 text-amber-700 dark:text-amber-300"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Compact 2-Column Games Grid (Compatible first, direct tap-to-play) */}
      <section className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        {orderedGames.map((gameId) => {
          const meta = MEMORY_GAME_META[gameId];
          const Icon = getGameIcon(gameId);
          const isReady = availability[gameId];
          const highScore = progress.gameHighScores?.[gameId] ?? 0;
          const theme = getGameTheme(gameId, category);

          return (
            <article
              key={gameId}
              role="button"
              tabIndex={0}
              onClick={() => {
                if (longPressTriggeredRef.current) {
                  longPressTriggeredRef.current = false;
                  return;
                }
                launchGame(gameId);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  launchGame(gameId);
                }
              }}
              onPointerDown={() => handleCardPointerDown(gameId)}
              onPointerUp={clearLongPress}
              onPointerLeave={clearLongPress}
              onPointerCancel={clearLongPress}
              className={`group relative rounded-2xl border p-3.5 min-h-[156px] flex flex-col justify-between gap-2.5 text-right cursor-pointer select-none transition-all active:scale-[0.98] ${
                theme.card
              } ${
                isReady
                  ? 'hover:shadow-md hover:-translate-y-0.5'
                  : 'opacity-55 saturate-50'
              }`}
            >
              {/* Top Row: Large Colored Icon + High Score/New + (i) Goal Button */}
              <div className="flex items-start justify-between gap-1.5">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${theme.iconBox}`}
                >
                  <Icon className="w-5 h-5" />
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {highScore > 0 ? (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100/90 dark:bg-amber-950/70 text-[10px] font-extrabold text-amber-800 dark:text-amber-300 tabular-nums">
                      <Star className="w-2.5 h-2.5 fill-current" />
                      {highScore}
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded-md bg-white/80 dark:bg-slate-800 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60">
                      جديدة
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      clearLongPress();
                      setGoalSheetGameId(gameId);
                    }}
                    aria-label={`الهدف التربوي للعبة ${meta.title}`}
                    title="الهدف التربوي"
                    className="w-7 h-7 rounded-lg bg-white/75 dark:bg-slate-800/80 text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center border border-slate-200/70 dark:border-slate-700"
                  >
                    <Info className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Card Title + Subject + 1-Line Subtitle */}
              <div className="space-y-1 min-w-0">
                <h2 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug line-clamp-2">
                  {meta.title}
                </h2>
                <p className={`text-[11px] font-bold truncate ${theme.subjectText}`}>
                  {meta.recommendedSubject}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-1">
                  {isReady ? meta.subtitle : 'اختر مادة أو درساً متوافقاً'}
                </p>
              </div>
            </article>
          );
        })}
      </section>

      {/* Floating Sticky Quick Action Bar (Above Mobile Bottom Tab Bar) */}
      <div className="fixed bottom-[70px] md:bottom-5 inset-x-3 md:inset-x-auto md:left-6 z-30 pointer-events-none flex justify-center md:justify-start">
        <div className="pointer-events-auto inline-flex items-center gap-2 rounded-2xl p-1.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 shadow-lg">
          <button
            type="button"
            onClick={handleLaunchRandomGame}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold min-h-[40px] shadow-xs"
          >
            <Shuffle className="w-4 h-4" />
            <span>لعبة عشوائية</span>
          </button>

          {allMissedItems.length > 0 && (
            <button
              type="button"
              onClick={() => setScreen({ view: 'SMART_REVIEW', items: allMissedItems })}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 text-xs font-extrabold min-h-[40px] tabular-nums"
            >
              <Brain className="w-3.5 h-3.5" />
              <span>مراجعة الأخطاء ({allMissedItems.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* =====================================================================
       * Bottom Sheet 1: Multi-Select Lesson Picker with Search
       * ===================================================================*/}
      {lessonSheetOpen && (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="اختيار الدروس المستهدفة"
          onClick={() => setLessonSheetOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[82dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div>
                <h2 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  اختيار الدروس المستهدفة
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {draftLessonIds.length === 0
                    ? `جميع دروس الفلتر (${termCategoryLessons.length})`
                    : `محدد: ${draftLessonIds.length} من ${termCategoryLessons.length}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLessonSheetOpen(false)}
                aria-label="إغلاق"
                className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 pt-3 pb-2 space-y-2 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={lessonSearchQuery}
                  onChange={(e) => setLessonSearchQuery(e.target.value)}
                  placeholder="ابحث باسم الدرس أو المادة..."
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-9 pl-3 text-xs font-semibold focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold">
                <button
                  type="button"
                  onClick={() => setDraftLessonIds([])}
                  className={`px-2.5 py-1 rounded-lg ${
                    draftLessonIds.length === 0
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  جميع الدروس ({termCategoryLessons.length})
                </button>
                {draftLessonIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDraftLessonIds([])}
                    className="text-rose-600 dark:text-rose-400"
                  >
                    إلغاء التحديد
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {searchedLessons.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-8">
                  لا توجد دروس مطابقة لبحثك.
                </p>
              ) : (
                searchedLessons.map((entry) => {
                  const checked = draftLessonIds.includes(entry.lesson.id);
                  return (
                    <button
                      key={entry.lesson.id}
                      type="button"
                      onClick={() => {
                        setDraftLessonIds((prev) =>
                          prev.includes(entry.lesson.id)
                            ? prev.filter((id) => id !== entry.lesson.id)
                            : [...prev, entry.lesson.id]
                        );
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-right min-h-[46px] transition-colors ${
                        checked
                          ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {entry.lesson.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {entry.subject.name} · الفصل {entry.term}
                        </p>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                          checked
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="p-3 border-t border-slate-100 dark:border-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedLessonIds(draftLessonIds);
                  setNotice(null);
                  setLessonSheetOpen(false);
                }}
                className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold"
              >
                تطبيق الاختيار (
                {draftLessonIds.length === 0
                  ? `جميع الدروس: ${termCategoryLessons.length}`
                  : `${draftLessonIds.length} درس`}
                )
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
       * Bottom Sheet 2: Lesson Source Picker
       * ===================================================================*/}
      {sourceSheetOpen && (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="اختيار مصدر الدروس"
          onClick={() => setSourceSheetOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                نطاق الدروس للألعاب
              </h2>
              <button
                type="button"
                onClick={() => setSourceSheetOpen(false)}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              {studentHasRichHgc && (
                <button
                  type="button"
                  onClick={() => {
                    setScope('student');
                    setSelectedLessonIds([]);
                    setNotice(null);
                    setSourceSheetOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-3 p-3.5 rounded-2xl border text-right min-h-[58px] ${
                    scope === 'student'
                      ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div>
                    <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                      دروس مستواي الدراسي
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      محتوى السنة الدراسية الحالية فقط
                    </p>
                  </div>
                  {scope === 'student' && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setScope('all_documented');
                  setSelectedLessonIds([]);
                  setNotice(null);
                  setSourceSheetOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-3 p-3.5 rounded-2xl border text-right min-h-[58px] ${
                  scope === 'all_documented'
                    ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div>
                  <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                    جميع الدروس الموثقة المتوفرة ({allDocumentedCount})
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    كل الدروس الموثقة من الكتاب المدرسي عبر المستويات
                  </p>
                </div>
                {scope === 'all_documented' && (
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
       * Bottom Sheet 3: Educational Goal Details (via (i) icon or Long Press)
       * ===================================================================*/}
      {goalSheetGameId && (() => {
        const meta = MEMORY_GAME_META[goalSheetGameId];
        const Icon = getGameIcon(goalSheetGameId);
        const theme = getGameTheme(goalSheetGameId, category);
        const highScore = progress.gameHighScores?.[goalSheetGameId] ?? 0;

        return (
          <div
            dir="rtl"
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`معلومات لعبة ${meta.title}`}
            onClick={() => setGoalSheetGameId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${theme.iconBox}`}
                  >
                    <Icon className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white truncate">
                      {meta.title}
                    </h2>
                    <p className={`text-xs font-bold ${theme.subjectText}`}>
                      {meta.recommendedSubject}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setGoalSheetGameId(null)}
                  aria-label="إغلاق"
                  className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                <p>{meta.subtitle}</p>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 p-3">
                  <p className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400 mb-1">
                    الهدف التربوي
                  </p>
                  <p className="font-bold text-slate-900 dark:text-white">
                    {meta.pedagogicalGoal}
                  </p>
                </div>
                {highScore > 0 && (
                  <p className="text-xs font-extrabold text-amber-700 dark:text-amber-400 flex items-center gap-1 tabular-nums">
                    <Star className="w-3.5 h-3.5 fill-current" />
                    <span>أعلى نتيجة حققتها: {highScore} نقطة</span>
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  const target = goalSheetGameId;
                  setGoalSheetGameId(null);
                  launchGame(target);
                }}
                className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold"
              >
                ابدأ اللعب الآن
              </button>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
