import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  CheckSquare,
  Clock,
  Gamepad2,
  HelpCircle,
  Layers,
  MapPin,
  PenLine,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getAllSubjects, getSubjectsForStudent } from '../data/curriculumCatalog';
import { useActiveProgress, useAppStore } from '../store/useAppStore';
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

export const MemoryGamesPage: React.FC<MemoryGamesPageProps> = ({
  profile,
  onPlayingChange,
}) => {
  const progress = useActiveProgress();
  const aiGeneratedLessons = useAppStore((s) => s.aiGeneratedLessons);
  const recordGameRound = useAppStore((s) => s.recordGameRound);
  const resolveGameMissedItem = useAppStore((s) => s.resolveGameMissedItem);

  // Determine whether the student's current grade already has rich H/G/C textbook JSON lessons
  const studentSubjects = useMemo(
    () => getSubjectsForStudent(profile.level, profile.grade, profile.stream),
    [profile.level, profile.grade, profile.stream]
  );

  const studentHasRichHgc = useMemo(
    () =>
      collectHgcLessons({
        subjects: studentSubjects,
        aiCache: aiGeneratedLessons,
      }).length > 0,
    [studentSubjects, aiGeneratedLessons]
  );

  const [scope, setScope] = useState<'student' | 'all_documented'>(
    studentHasRichHgc ? 'student' : 'all_documented'
  );
  const [category, setCategory] = useState<HgcSubjectCategory>('all');
  const [term, setTerm] = useState<TermNumber | 'all'>('all');
  const [selectedLessonId, setSelectedLessonId] = useState<string>('all');
  const [difficulty, setDifficulty] = useState<GameDifficulty>('medium');
  const [muted, setMuted] = useState(false);
  const [screen, setScreen] = useState<ScreenState>({ view: 'MENU' });
  const [notice, setNotice] = useState<string | null>(null);

  const isFullscreenStage =
    screen.view === 'PLAYING' || (screen.view === 'SMART_REVIEW' && screen.items.length > 0);

  useEffect(() => {
    onPlayingChange?.(isFullscreenStage);
    return () => {
      onPlayingChange?.(false);
    };
  }, [isFullscreenStage, onPlayingChange]);

  const activeSubjects = useMemo(() => {
    const base = scope === 'student' ? studentSubjects : getAllSubjects();
    return base.filter((s) => classifyHgcSubject(s) !== null);
  }, [scope, studentSubjects]);

  // All lessons in the active scope (for plausible distractors / word bank pools)
  const poolLessons = useMemo(
    () =>
      collectHgcLessons({
        subjects: activeSubjects,
        aiCache: aiGeneratedLessons,
      }),
    [activeSubjects, aiGeneratedLessons]
  );

  // Filtered lessons according to category + term (used to populate the lesson selector)
  const termCategoryLessons = useMemo(
    () =>
      collectHgcLessons({
        subjects: activeSubjects,
        aiCache: aiGeneratedLessons,
        category,
        term,
      }),
    [activeSubjects, aiGeneratedLessons, category, term]
  );

  // Final filtered lessons (including optional single lesson selection)
  const filteredLessons = useMemo(
    () =>
      collectHgcLessons({
        subjects: activeSubjects,
        aiCache: aiGeneratedLessons,
        category,
        term,
        lessonId: selectedLessonId,
      }),
    [activeSubjects, aiGeneratedLessons, category, term, selectedLessonId]
  );

  // Status note if Civic education or another subject is empty / "يحتاج مراجعة"
  const civicStatusNote = useMemo(() => {
    const civicSubj = activeSubjects.find((s) => classifyHgcSubject(s) === 'civic');
    return civicSubj?.descriptionNote;
  }, [activeSubjects]);

  // Missed items for Smart Review
  const allMissedItems = useMemo(
    () =>
      Object.values(progress.gameMissedItems ?? {}).sort(
        (a, b) => b.wrongCount - a.wrongCount || a.nextReviewAt - b.nextReviewAt
      ),
    [progress.gameMissedItems]
  );

  // Check availability count per game for the current filters
  const availability = useMemo(() => {
    const timelineCount = filteredLessons.reduce(
      (sum, e) => sum + (e.lesson.timeline?.length ?? 0),
      0
    );
    const orderQuizCount = filteredLessons.reduce(
      (sum, e) => sum + e.lesson.quiz.filter((q) => q.type === 'order').length,
      0
    );
    const whoCount = filteredLessons.reduce(
      (sum, e) => sum + (e.lesson.keyTerms?.length ?? 0) + (e.lesson.timeline?.length ?? 0),
      0
    );
    const mapCount = filteredLessons.filter(
      (e) => e.lesson.mapExercise && e.lesson.mapExercise.regions.length > 0
    ).length;
    const matchCount = filteredLessons.reduce(
      (sum, e) =>
        sum +
        (e.lesson.timeline?.length ?? 0) +
        (e.lesson.keyTerms?.length ?? 0) +
        e.lesson.flashcards.length +
        e.lesson.quiz.filter((q) => q.type === 'match').length,
      0
    );
    const fillCount = filteredLessons.reduce(
      (sum, e) =>
        sum +
        e.lesson.quiz.filter((q) => q.type === 'fill').length +
        (e.lesson.keyTerms?.length ?? 0) +
        (e.lesson.timeline?.length ?? 0),
      0
    );
    const tfCount = filteredLessons.reduce(
      (sum, e) =>
        sum +
        e.lesson.quiz.filter((q) => q.type === 'tf').length +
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
      const qs = generateWhoAmIQuestions(filteredLessons, poolLessons, difficulty);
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
            : 'هذا الدرس لا يتضمن خريطة تفاعلية في الكتاب المدرسي؛ اختر «جميع دروس الفلتر» أو درساً جغرافياً آخر.'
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
      const pairs = generateMemoryMatchDeck(filteredLessons, difficulty);
      if (pairs.length < 3) {
        setNotice(
          category === 'civic'
            ? civicStatusNote ?? 'لا تتوفر دروس تربية مدنية مضافة في ملف JSON حالياً (يحتاج مراجعة).'
            : 'الدرس المختار لا يحتوي على أزواج كافية؛ جرّب اختيار الفصل كاملاً أو «جميع دروس الفلتر».'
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
      const qs = generateFillBlankQuestions(filteredLessons, poolLessons, difficulty);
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
      const qs = generateSpeedTfQuestions(filteredLessons, poolLessons, difficulty);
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

  const handleGameFinish = (outcome: GameRoundOutcome) => {
    const accuracy =
      outcome.totalCount > 0 ? Math.round((outcome.correctCount / outcome.totalCount) * 100) : 0;

    recordGameRound({
      gameType: outcome.gameType,
      score: outcome.score,
      xpEarned: outcome.xpEarned,
      accuracy,
      subjectId: outcome.subjectId,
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
  // Render Active Game / Summary / Smart Review
  // ============================================================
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
      />
    );
  }

  // ============================================================
  // MENU HUB VIEW
  // ============================================================
  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <Gamepad2 className="w-6 h-6 text-emerald-600" />
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
              ألعاب الذاكرة
            </h1>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
            استرجاع نشط وتكرار متباعد يُولّد تلقائياً من محتوى دروس الكتاب المدرسي (التاريخ، الجغرافيا، والتربية المدنية) دون أي معلومات خارجية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setScreen({ view: 'SMART_REVIEW', items: allMissedItems })}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold min-h-[44px] tabular-nums ${
              allMissedItems.length > 0
                ? 'bg-amber-600 hover:bg-amber-700 text-white'
                : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Brain className="w-4 h-4" />
            <span>المراجعة الذكية للأخطاء ({allMissedItems.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
            className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </section>

      {/* Filters & Difficulty Control Panel */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Subject Filter */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-500 dark:text-slate-400">
              المادة الدراسية
            </label>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value as HgcSubjectCategory);
                setSelectedLessonId('all');
                setNotice(null);
              }}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-semibold min-h-[44px]"
            >
              <option value="all">كل المواد (التاريخ + الجغرافيا + المدنية)</option>
              <option value="history">التاريخ</option>
              <option value="geography">الجغرافيا</option>
              <option value="civic">التربية المدنية</option>
            </select>
          </div>

          {/* Term Filter */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-500 dark:text-slate-400">
              الفصل الدراسي
            </label>
            <select
              value={term}
              onChange={(e) => {
                const v = e.target.value;
                setTerm(v === 'all' ? 'all' : (Number(v) as TermNumber));
                setSelectedLessonId('all');
                setNotice(null);
              }}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-semibold min-h-[44px]"
            >
              <option value="all">كل الفصول (1 + 2 + 3)</option>
              <option value="1">الفصل الأول</option>
              <option value="2">الفصل الثاني</option>
              <option value="3">الفصل الثالث</option>
            </select>
          </div>

          {/* Lesson Filter */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-500 dark:text-slate-400">
              الدرس المستهدف
            </label>
            <select
              value={selectedLessonId}
              onChange={(e) => {
                setSelectedLessonId(e.target.value);
                setNotice(null);
              }}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-semibold min-h-[44px]"
            >
              <option value="all">جميع دروس الفلتر ({termCategoryLessons.length} درس)</option>
              {termCategoryLessons.map((entry) => (
                <option key={entry.lesson.id} value={entry.lesson.id}>
                  {entry.lesson.title}
                </option>
              ))}
            </select>
          </div>

          {/* Difficulty Selector */}
          <div className="space-y-1.5">
            <span className="block text-xs font-bold text-slate-500 dark:text-slate-400">
              مستوى الصعوبة
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 min-h-[44px]">
              {(
                [
                  { id: 'easy', label: 'سهل' },
                  { id: 'medium', label: 'متوسط' },
                  { id: 'hard', label: 'صعب' },
                ] as const
              ).map((lvl) => (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => setDifficulty(lvl.id)}
                  className={`rounded-lg text-xs font-bold transition-colors ${
                    difficulty === lvl.id
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {lvl.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Scope toggle if student is in a grade without full H/G/C textbook JSON yet */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-slate-500 dark:text-slate-400">مصدر الدروس:</span>
            {studentHasRichHgc && (
              <button
                type="button"
                onClick={() => {
                  setScope('student');
                  setSelectedLessonId('all');
                }}
                className={`px-3 py-1.5 rounded-lg font-bold min-h-[34px] ${
                  scope === 'student'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                دروس مستواي
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setScope('all_documented');
                setSelectedLessonId('all');
              }}
              className={`px-3 py-1.5 rounded-lg font-bold min-h-[34px] ${
                scope === 'all_documented'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              جميع الدروس الموثقة المتوفرة ({poolLessons.length})
            </button>
          </div>

          <p className="text-slate-500 dark:text-slate-400 tabular-nums">
            جولات منجزة: <strong>{progress.gamesCompleted ?? 0}</strong> · دروس جاهزة في الفلتر:{' '}
            <strong>{filteredLessons.length}</strong>
          </p>
        </div>

        {/* Honest Status Note for Civic Education or Empty Filter */}
        {category === 'civic' && filteredLessons.length === 0 && (
          <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-4 text-xs sm:text-sm text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-3">
            <span>
              {civicStatusNote ??
                'مادة التربية المدنية لهذا المستوى: يحتاج مراجعة (لم يُضف محتوى دروسها في ملف JSON بعد، وبمجرد إضافتها ستعمل جميع الألعاب عليها تلقائياً).'}
            </span>
            <button
              type="button"
              onClick={() => setCategory('all')}
              className="px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 min-h-[38px]"
            >
              عرض التاريخ والجغرافيا
            </button>
          </div>
        )}

        {notice && (
          <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-4 text-xs sm:text-sm font-semibold text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-3">
            <span>{notice}</span>
            {category !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  setCategory('all');
                  setSelectedLessonId('all');
                  setNotice(null);
                }}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 min-h-[38px]"
              >
                التبديل إلى كل المواد
              </button>
            )}
          </div>
        )}
      </section>

      {/* 6 Memory Games Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {GAME_ORDER.map((gameId) => {
          const meta = MEMORY_GAME_META[gameId];
          const Icon = getGameIcon(gameId);
          const isReady = availability[gameId];
          const highScore = progress.gameHighScores?.[gameId] ?? 0;

          return (
            <article
              key={gameId}
              className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between gap-5"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  {highScore > 0 && (
                    <span className="text-xs font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1 tabular-nums">
                      <Sparkles className="w-3.5 h-3.5" />
                      أعلى نتيجة: {highScore}
                    </span>
                  )}
                </div>

                <div>
                  <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                    {meta.title}
                  </h2>
                  <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {meta.recommendedSubject}
                  </p>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
                    {meta.subtitle}
                  </p>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  الهدف: {meta.pedagogicalGoal}
                </p>
              </div>

              <button
                type="button"
                onClick={() => launchGame(gameId)}
                className={`w-full py-3 px-4 rounded-xl text-sm font-bold transition-colors min-h-[46px] ${
                  isReady
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {isReady ? 'ابدأ اللعب الآن' : 'تتطلب مادة أو درساً متوافقاً'}
              </button>
            </article>
          );
        })}
      </section>
    </div>
  );
};
