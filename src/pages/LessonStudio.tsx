import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Gamepad2,
  HelpCircle,
  Layers,
  Loader2,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AIOrchestrator, useAiOrchestrator } from '../services/AIOrchestrator';
import { buildLessonCards, type LessonCardData } from '../services/lessonCardBuilder';
import {
  promoteAiLessonToUpdated,
  resolveLessonBySource,
  useLessonRepoRevision,
} from '../services/lessonRepository';
import { isSpeechSupported, speakLessonText, stopSpeaking } from '../services/tts';
import { useVoiceEncouragement } from '../hooks/useVoiceEncouragement';
import { LocalAiToggleControl, OnlineUnavailableNotice } from '../components/LocalAiControls';
import { LessonSourceBadge, LessonSourceControl } from '../components/LessonSourceControl';
import { useActiveProgress, useAppStore, useSubjectLessonSource } from '../store/useAppStore';
import type {
  CurriculumLesson,
  CurriculumSubject,
  KeyTermEntry,
  StudentProfile,
  TimelineEntry,
} from '../types/curriculum';
import {
  ConfettiBurst,
  SubjectDecorativePattern,
  resolveSubjectTheme,
} from '../components/games/GameStageShell';
import { MathText } from '../components/MathText';
import { HighlightedText } from '../components/lesson/HighlightedText';
import { InteractiveMapExercise } from '../components/lesson/InteractiveMapExercise';
import { MindMapView } from '../components/lesson/MindMapView';
import { ReviewTheater, type ReviewModeId } from '../components/lesson/ReviewTheater';
import { TextbookViewerModal } from '../components/lesson/TextbookViewerModal';
import { openFarahAssistant } from '../components/FarahAssistant';
import { VisualDiagrams } from '../components/lesson/VisualDiagrams';

interface LessonStudioProps {
  profile: StudentProfile;
  subject: CurriculumSubject;
  lesson: CurriculumLesson;
  initialCardIndex?: number;
  onBack: () => void;
  onOpenMistakes?: () => void;
  onActiveCardChange?: (cardTitle: string) => void;
  onPlayGamesForLesson?: (subject: CurriculumSubject, lesson: CurriculumLesson) => void;
}

export const LessonStudio: React.FC<LessonStudioProps> = ({
  profile,
  subject,
  lesson,
  initialCardIndex = 0,
  onBack,
  onOpenMistakes,
  onActiveCardChange,
  onPlayGamesForLesson,
}) => {
  const progress = useActiveProgress();
  const repoRev = useLessonRepoRevision();
  const darkMode = useAppStore((s) => s.darkMode);
  const {
    setLessonStatus,
    nightBeforeExamMode,
    addXp,
    updateLessonCardProgress,
  } = useAppStore();
  const [preferredSource, setPreferredSource] = useSubjectLessonSource(
    profile.level,
    profile.grade,
    subject.id
  );
  const { encourageEvent } = useVoiceEncouragement();

  const resolvedResult = useMemo(
    () =>
      resolveLessonBySource({
        lessonId: lesson.id,
        baseLesson: lesson,
        preferredSource,
        ctx: {
          level: profile.level,
          grade: profile.grade,
          stream: profile.stream,
          subjectId: subject.id,
          subjectName: subject.name,
          term: lesson.term,
        },
      }),
    [lesson, preferredSource, profile.level, profile.grade, profile.stream, subject.id, subject.name, repoRev]
  );

  const activeLesson = resolvedResult?.lesson ?? lesson;

  const theme = useMemo(
    () => resolveSubjectTheme(subject.id, subject.name),
    [subject.id, subject.name]
  );

  const cards = useMemo(
    () => buildLessonCards(activeLesson, profile.level),
    [activeLesson, profile.level]
  );

  const [studioMode, setStudioMode] = useState<'lesson' | 'review'>(() =>
    nightBeforeExamMode ? 'review' : 'lesson'
  );
  const [reviewMode, setReviewMode] = useState<ReviewModeId>(() =>
    nightBeforeExamMode ? 'night_before_exam' : 'flashcards'
  );

  const [cardIdx, setCardIdx] = useState(() =>
    Math.max(0, Math.min(initialCardIndex, Math.max(0, cards.length - 1)))
  );
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const [showSourceBar, setShowSourceBar] = useState(false);

  // Sync cardIdx when jumping directly to a card from Review / Games / Mistakes
  useEffect(() => {
    setCardIdx(Math.max(0, Math.min(initialCardIndex, Math.max(0, cards.length - 1))));
  }, [activeLesson.id, initialCardIndex, cards.length]);

  // Interactive card & bottom sheet states
  const [activeTermSheet, setActiveTermSheet] = useState<KeyTermEntry | null>(null);
  const [activeTimelineSheet, setActiveTimelineSheet] = useState<TimelineEntry | null>(null);
  const [hideTimelineDates, setHideTimelineDates] = useState(false);
  const [revealedDates, setRevealedDates] = useState<Record<number, boolean>>({});
  const [revealedDocAnswers, setRevealedDocAnswers] = useState<Record<number, boolean>>({});
  const [revealedExSteps, setRevealedExSteps] = useState<Record<string, number>>({});

  // Simplify AI on explanation cards
  const [simplifiedMap, setSimplifiedMap] = useState<Record<string, string>>({});
  const [simplifyingId, setSimplifyingId] = useState<string | null>(null);
  const [simplifyError, setSimplifyError] = useState<{
    text: string;
    needsSettings?: boolean;
  } | null>(null);

  // Audio TTS & celebration
  const [speaking, setSpeaking] = useState(false);
  const [reviewSpeechText, setReviewSpeechText] = useState('');
  const [showBookModal, setShowBookModal] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);
  const orchestrator = useAiOrchestrator();

  // Scroll fade shadow detection inside current lesson card
  const cardScrollRef = useRef<HTMLDivElement | null>(null);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);

  // Swipe gesture tracking (horizontal swipe triggers RTL slide; vertical scroll works freely)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const status = progress.lessonStatus[activeLesson.id] ?? 'not_started';
  const isPrimary = profile.level === 'primary';
  const isHigh = profile.level === 'high';

  const currentCard: LessonCardData | undefined = cards[cardIdx] ?? cards[0];

  // Auto-save lesson card progress & notify Farah assistant of current card
  useEffect(() => {
    if (cards.length > 0) {
      updateLessonCardProgress(subject.id, activeLesson.id, cardIdx, cards.length);
    }
    onActiveCardChange?.(currentCard?.title ?? '');
  }, [subject.id, activeLesson.id, cardIdx, cards.length, updateLessonCardProgress, currentCard?.title, onActiveCardChange]);

  useEffect(() => {
    const unsubStop = AIOrchestrator.registerAudioStopper(() => {
      setSpeaking(false);
    });
    return () => {
      unsubStop();
      stopSpeaking();
    };
  }, [activeLesson.id]);

  // Recalculate bottom scroll fade indicator when card content changes
  const checkScrollOverflow = useCallback(() => {
    const el = cardScrollRef.current;
    if (!el) {
      setHasMoreBelow(false);
      return;
    }
    const more = el.scrollHeight - el.clientHeight - el.scrollTop > 12;
    setHasMoreBelow(more);
  }, []);

  useEffect(() => {
    const el = cardScrollRef.current;
    if (el) el.scrollTop = 0;
    const t = window.setTimeout(checkScrollOverflow, 60);
    window.addEventListener('resize', checkScrollOverflow);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', checkScrollOverflow);
    };
  }, [cardIdx, studioMode, checkScrollOverflow, simplifiedMap]);

  const goCard = (next: number) => {
    const clamped = Math.max(0, Math.min(next, cards.length - 1));
    if (clamped === cardIdx) return;
    stopSpeaking();
    setSpeaking(false);
    setSlideDir(clamped > cardIdx ? 1 : -1);
    setCardIdx(clamped);
  };

  const handleToggleSpeech = () => {
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    if (!isSpeechSupported() || !AIOrchestrator.canUseLocalVoice()) return;

    const text =
      studioMode === 'lesson'
        ? currentCard?.speechText || activeLesson.title
        : reviewSpeechText || `${activeLesson.title}. ${activeLesson.summary.join('. ')}`;

    setSpeaking(true);
    speakLessonText(
      text,
      subject.language,
      0.95,
      () => setSpeaking(false),
      () => setSpeaking(false)
    );
  };

  const handleSimplifyCard = async (card: LessonCardData) => {
    if (simplifyingId) return;
    setSimplifyError(null);
    setSimplifyingId(card.id);
    try {
      const sourceText = [...(card.paragraphs ?? []), card.exampleBox ?? ''].filter(Boolean).join('\n');
      const res = await AIOrchestrator.simplifyLessonText({
        level: profile.level,
        grade: profile.grade,
        subjectName: subject.name,
        lessonTitle: `${activeLesson.title} — ${card.title}`,
        currentText: sourceText,
        stepDepth: 1,
      });
      setSimplifiedMap((prev) => ({ ...prev, [card.id]: res }));
      addXp(5, subject.id, 1);
    } catch (err) {
      if (!AIOrchestrator.isStaleOrCancelledError(err)) {
        setSimplifyError({
          text: err instanceof Error ? err.message : 'تعذر تبسيط الفقرة حالياً.',
          needsSettings: AIOrchestrator.needsSettingsFromError(err),
        });
      }
    } finally {
      setSimplifyingId(null);
    }
  };

  const handleMarkMastered = () => {
    const next = status === 'mastered' ? 'in_progress' : 'mastered';
    setLessonStatus(activeLesson.id, next);
    if (next === 'mastered') {
      setShowConfetti(true);
      window.setTimeout(() => setShowConfetti(false), 1200);
      void encourageEvent('complete', { fallbackSound: true, maxWaitMs: 3000 });
    }
  };

  // RTL swipe handling
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (studioMode !== 'lesson' || !touchStartRef.current) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    touchStartRef.current = null;

    if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.35) {
      // In RTL, swipe right (dx > 0) pulls next card from left; swipe left (dx < 0) goes previous
      if (dx > 0 && cardIdx < cards.length - 1) {
        goCard(cardIdx + 1);
      } else if (dx < 0 && cardIdx > 0) {
        goCard(cardIdx - 1);
      }
    }
  };

  const cardPct = cards.length > 0 ? Math.round(((cardIdx + 1) / cards.length) * 100) : 0;

  // Smart pagination dots window (max 9 dots visible cleanly on narrow screens)
  const visibleDotIndices = useMemo(() => {
    const total = cards.length;
    if (total <= 9) return cards.map((_, i) => i);
    const half = 4;
    let start = Math.max(0, cardIdx - half);
    const end = Math.min(total - 1, start + 8);
    start = Math.max(0, end - 8);
    const arr: number[] = [];
    for (let i = start; i <= end; i++) arr.push(i);
    return arr;
  }, [cards, cardIdx]);

  const cardTitleClamp = isPrimary
    ? 'text-[clamp(1.1rem,3.6vw,1.5rem)]'
    : 'text-[clamp(1rem,3vw,1.35rem)]';
  const cardBodyClamp = isPrimary
    ? 'text-[clamp(0.98rem,3.2vw,1.18rem)] leading-[1.85]'
    : isHigh
      ? 'text-[clamp(0.9rem,2.6vw,1.04rem)] leading-[1.75]'
      : 'text-[clamp(0.94rem,2.9vw,1.12rem)] leading-[1.8]';

  return (
    <div
      className={`fixed inset-0 z-40 h-[100dvh] w-full overflow-hidden flex flex-col ${
        isHigh ? theme.calmBg : theme.stageBg
      }`}
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <SubjectDecorativePattern themeKey={theme.key} />
      <ConfettiBurst active={showConfetti} />

      {/* =====================================================================
       * ZONE 1: Compact Top Bar (~56px)
       * ===================================================================*/}
      <header className="relative z-10 h-14 shrink-0 px-3 sm:px-5 flex items-center justify-between gap-2 bg-white/88 dark:bg-slate-900/88 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            stopSpeaking();
            onBack();
          }}
          aria-label="العودة إلى قائمة الدروس"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-200 min-h-[38px] shrink-0"
        >
          <ArrowRight className="w-4 h-4" />
          <span className="hidden sm:inline">رجوع</span>
        </button>

        {/* Lesson Title & Colored Progress Track */}
        <div className="flex-1 min-w-0 max-w-md flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
            <span className="truncate">{activeLesson.title}</span>
            {studioMode === 'lesson' && (
              <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">
                بطاقة {cardIdx + 1}/{cards.length}
              </span>
            )}
          </div>
          <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full bg-gradient-to-l ${theme.gradientBar} transition-all duration-300`}
              style={{ width: studioMode === 'lesson' ? `${cardPct}%` : '100%' }}
            />
          </div>
        </div>

        {/* Mode Toggle + Book + TTS Audio */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => {
                stopSpeaking();
                setSpeaking(false);
                setStudioMode('lesson');
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-colors min-h-[32px] ${
                studioMode === 'lesson'
                  ? `bg-gradient-to-l ${theme.gradientBar} text-white shadow-xs`
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              الدرس
            </button>
            <button
              type="button"
              onClick={() => {
                stopSpeaking();
                setSpeaking(false);
                setStudioMode('review');
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-colors min-h-[32px] ${
                studioMode === 'review'
                  ? `bg-gradient-to-l ${theme.gradientBar} text-white shadow-xs`
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              المراجعة
            </button>
          </div>

          {activeLesson.pdfUrl && (
            <button
              type="button"
              onClick={() => setShowBookModal(true)}
              title="اعرض الدرس في الكتاب المدرسي"
              aria-label="اعرض الدرس في الكتاب"
              className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center text-indigo-600 dark:text-indigo-300"
            >
              <BookOpen className="w-4 h-4" />
            </button>
          )}

          <LocalAiToggleControl variant="inline" hideBadgeOnXs />

          <button
            type="button"
            onClick={handleToggleSpeech}
            disabled={!orchestrator.localEnabled && !speaking}
            title={
              !orchestrator.localEnabled
                ? 'صوت الجهاز متوقف (تم إيقاف الذكاء المحلي)'
                : speaking
                  ? 'إيقاف القراءة الصوتية'
                  : 'استماع للبطاقة الحالية'
            }
            aria-label={speaking ? 'إيقاف الصوت' : 'تشغيل الصوت'}
            className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors disabled:opacity-45 ${
              speaking
                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {speaking ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Compact Source Info Strip (Toggles 3-segment switcher cleanly without crowding 100dvh stage) */}
      <div className="relative z-10 shrink-0 max-w-3xl w-full mx-auto px-3 sm:px-5 pt-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <LessonSourceBadge
              source={resolvedResult?.actualSource ?? activeLesson.source}
              version={activeLesson.version}
              updatedAt={activeLesson.updatedAt}
              approved={activeLesson.approved}
              darkMode={darkMode}
            />
            {resolvedResult?.isFallback && (
              <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 truncate">
                · أقرب مصدر متاح
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {resolvedResult?.actualSource === 'ai' && !activeLesson.approved && (
              <button
                type="button"
                onClick={() => {
                  promoteAiLessonToUpdated(activeLesson.id);
                  setPreferredSource('updated');
                }}
                className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700"
              >
                اعتماد كمحدّث
              </button>
            )}
            {resolvedResult?.isFallback && preferredSource === 'ai' && (
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('farah-generator:open', {
                      detail: {
                        level: profile.level,
                        grade: profile.grade,
                        stream: profile.stream,
                        subjectId: subject.id,
                        subjectName: subject.name,
                        term: activeLesson.term,
                        lessonId: activeLesson.id,
                        lessonTitle: activeLesson.title,
                      },
                    })
                  )
                }
                className="px-2 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold hover:bg-indigo-700"
              >
                ولّد هذا الدرس
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSourceBar((v) => !v)}
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200"
            >
              {showSourceBar ? 'إخفاء المصدر' : 'تغيير المصدر'}
            </button>
          </div>
        </div>

        {showSourceBar && (
          <div className="mt-1.5">
            <LessonSourceControl
              compact
              value={preferredSource}
              onChange={(next) => {
                setPreferredSource(next);
                setShowSourceBar(false);
              }}
              darkMode={darkMode}
            />
          </div>
        )}
      </div>

      {/* =====================================================================
       * ZONE 2 + ZONE 3
       * ===================================================================*/}
      {studioMode === 'review' ? (
        <div className="relative z-10 flex-1 min-h-0 w-full max-w-3xl mx-auto px-3 sm:px-5 py-2 flex flex-col overflow-hidden">
          <ReviewTheater
            profile={profile}
            subject={subject}
            lesson={activeLesson}
            theme={theme}
            activeMode={reviewMode}
            onChangeMode={setReviewMode}
            onBackToLesson={() => setStudioMode('lesson')}
            onOpenGlobalMistakes={() => {
              onBack();
              onOpenMistakes?.();
            }}
            onSpeechTextChange={setReviewSpeechText}
            onReviewLessonCard={(targetIdx) => {
              setCardIdx(Math.max(0, Math.min(targetIdx, Math.max(0, cards.length - 1))));
              setStudioMode('lesson');
            }}
            onPlayGamesForLesson={
              onPlayGamesForLesson ? () => onPlayGamesForLesson(subject, activeLesson) : undefined
            }
          />
        </div>
      ) : (
        <>
          {/* High School Calm Stats Strip / Primary Companion Strip */}
          {isHigh && (
            <div className="relative z-10 shrink-0 max-w-3xl w-full mx-auto px-3 sm:px-5 pt-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 bg-white/75 dark:bg-slate-900/75 rounded-xl border border-slate-200/80 dark:border-slate-800 px-3 py-1.5 tabular-nums">
                <span>
                  {subject.name} · الفصل {activeLesson.term} · {activeLesson.estimatedMinutes} دقيقة
                </span>
                <span className={theme.accentText}>
                  إتقان: {status === 'mastered' ? '100%' : `${cardPct}%`}
                </span>
              </div>
            </div>
          )}

          {/* Zone 2: Flexible Single Colored Card Area */}
          <div
            className="relative z-10 flex-1 min-h-0 w-full max-w-3xl mx-auto px-3 sm:px-5 py-2.5 flex flex-col overflow-hidden"
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
          >
            <AnimatePresence mode="wait" initial={false}>
              {currentCard && (
                <motion.div
                  key={currentCard.id}
                  initial={{ opacity: 0, x: slideDir > 0 ? -36 : 36 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: slideDir > 0 ? 36 : -36 }}
                  transition={{ duration: 0.22, ease: 'easeOut' }}
                  className="flex-1 min-h-0 flex flex-col overflow-hidden"
                >
                  <div
                    className={`relative flex-1 min-h-0 rounded-3xl p-[2.5px] bg-gradient-to-br ${theme.borderGradient} shadow-lg flex flex-col overflow-hidden`}
                  >
                    <div className="relative w-full h-full rounded-[22px] bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
                      {/* Card Header Strip */}
                      <div className="shrink-0 px-4 sm:px-6 pt-4 pb-2.5 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs font-extrabold shrink-0 tabular-nums ${theme.badgeBg}`}
                          >
                            {cardIdx + 1}
                          </span>
                          <span className={`text-xs font-extrabold truncate ${theme.accentText}`}>
                            {currentCard.badge}
                          </span>
                        </div>

                        {currentCard.partLabel && (
                          <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500 truncate max-w-[45%]">
                            {currentCard.partLabel}
                          </span>
                        )}
                      </div>

                      {/* Internal Card Scroll Container (NEVER justify-center directly on overflow-y-auto!) */}
                      <div
                        ref={cardScrollRef}
                        onScroll={checkScrollOverflow}
                        className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 sm:px-6 py-3 flex flex-col"
                      >
                        <div className="my-auto space-y-3.5">
                          <h2
                            className={`font-display font-extrabold text-slate-900 dark:text-white text-balance ${cardTitleClamp}`}
                          >
                            <MathText text={currentCard.title} />
                          </h2>

                          {/* Primary Level Companion Character Farah */}
                          {isPrimary && currentCard.farahTip && (
                            <div className="flex items-center gap-2.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 px-3 py-2">
                              <img
                                src={profile.avatar}
                                alt="فرح"
                                referrerPolicy="no-referrer"
                                className="w-8 h-8 rounded-full object-cover border border-amber-300 shrink-0"
                              />
                              <p className="text-xs font-bold text-amber-950 dark:text-amber-100">
                                <span className="text-amber-700 dark:text-amber-300">فرح: </span>
                                {currentCard.farahTip}
                              </p>
                            </div>
                          )}

                          {/* Bullets (Objectives / Summary) */}
                          {currentCard.bullets && currentCard.bullets.length > 0 && (
                            <div className="space-y-2">
                              {currentCard.bullets.map((b, bIdx) => (
                                <div
                                  key={bIdx}
                                  className="flex items-start gap-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 p-3"
                                >
                                  <span
                                    className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-extrabold shrink-0 mt-0.5 tabular-nums ${theme.badgeBg}`}
                                  >
                                    {bIdx + 1}
                                  </span>
                                  <div className={`text-slate-800 dark:text-slate-100 ${cardBodyClamp}`}>
                                    <HighlightedText
                                      text={b}
                                      keyTerms={activeLesson.keyTerms}
                                      onTermClick={setActiveTermSheet}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Explanation Paragraphs + Algerian Example + Simplify Button */}
                          {currentCard.paragraphs && currentCard.paragraphs.length > 0 && (
                            <div className="space-y-3">
                              {currentCard.paragraphs.map((p, pIdx) => (
                                <div
                                  key={pIdx}
                                  className={`text-slate-800 dark:text-slate-100 ${cardBodyClamp}`}
                                >
                                  <HighlightedText
                                    text={p}
                                    keyTerms={activeLesson.keyTerms}
                                    onTermClick={setActiveTermSheet}
                                  />
                                </div>
                              ))}

                              {currentCard.exampleBox && (
                                <div className="rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 p-3.5 text-xs sm:text-sm text-emerald-950 dark:text-emerald-100 leading-relaxed">
                                  <strong className="block text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300 mb-1">
                                    مثال من واقعنا:
                                  </strong>
                                  <HighlightedText
                                    text={currentCard.exampleBox}
                                    keyTerms={activeLesson.keyTerms}
                                    onTermClick={setActiveTermSheet}
                                  />
                                </div>
                              )}

                              {simplifiedMap[currentCard.id] ? (
                                <div className="rounded-2xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 p-3 text-xs sm:text-sm text-slate-800 dark:text-slate-100 whitespace-pre-line">
                                  <strong className="block text-[11px] font-extrabold text-amber-700 dark:text-amber-300 mb-1">
                                    شرح مبسّط أكثر:
                                  </strong>
                                  <MathText text={simplifiedMap[currentCard.id]} />
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={simplifyingId === currentCard.id}
                                    onClick={() => handleSimplifyCard(currentCard)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 text-xs font-extrabold hover:bg-amber-200/80 min-h-[36px]"
                                  >
                                    {simplifyingId === currentCard.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Sparkles className="w-3.5 h-3.5" />
                                    )}
                                    <span>اشرح لي بطريقة أبسط</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      openFarahAssistant({
                                        mode: 'chat',
                                        prompt: `يا فرح، اشرحي لي فقرة «${currentCard.title}» بطريقة أبسط وبمثال من حياتنا اليومية في الجزائر.`,
                                        autoSubmit: true,
                                      })
                                    }
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-xs font-extrabold hover:bg-emerald-100 dark:hover:bg-emerald-950/60 min-h-[36px]"
                                  >
                                    <Sparkles className="w-3.5 h-3.5" />
                                    <span>اسأل فرح بالصوت</span>
                                  </button>
                                </div>
                              )}
                              {simplifyError && (
                                simplifyError.needsSettings ? (
                                  <OnlineUnavailableNotice message={simplifyError.text} />
                                ) : (
                                  <p className="text-xs font-bold text-rose-600 dark:text-rose-300">
                                    {simplifyError.text}
                                  </p>
                                )
                              )}
                            </div>
                          )}

                          {/* Interactive Timeline Card */}
                          {currentCard.kind === 'timeline' && currentCard.timelineEntries && (
                            <div className="space-y-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-slate-500">
                                  المس أي محطة لقراءة تفاصيلها كاملة:
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setHideTimelineDates((v) => !v);
                                    setRevealedDates({});
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-bold min-h-[32px]"
                                >
                                  {hideTimelineDates ? (
                                    <Eye className="w-3.5 h-3.5" />
                                  ) : (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  )}
                                  <span>{hideTimelineDates ? 'أظهر التواريخ' : 'أخفِ التواريخ'}</span>
                                </button>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {currentCard.timelineEntries.map((item, tIdx) => {
                                  const dateVisible = !hideTimelineDates || revealedDates[tIdx];
                                  return (
                                    <button
                                      key={`${item.date}_${tIdx}`}
                                      type="button"
                                      onClick={() => {
                                        if (hideTimelineDates && !revealedDates[tIdx]) {
                                          setRevealedDates((prev) => ({ ...prev, [tIdx]: true }));
                                        }
                                        setActiveTimelineSheet(item);
                                      }}
                                      className="text-right rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 hover:border-amber-400 p-3 flex items-start gap-2.5 transition-colors"
                                    >
                                      <span className="px-2 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 text-[11px] font-extrabold shrink-0 tabular-nums">
                                        {dateVisible ? item.date : '؟؟؟'}
                                      </span>
                                      <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white line-clamp-2">
                                        {item.event}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Interactive Map Card */}
                          {currentCard.kind === 'map' && currentCard.mapData && (
                            <InteractiveMapExercise mapData={currentCard.mapData} />
                          )}

                          {/* Interactive Key Terms (Tap opens Bottom Sheet) */}
                          {currentCard.kind === 'key_terms' && currentCard.terms && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              {currentCard.terms.map((t, idx) => (
                                <button
                                  key={`${t.term}_${idx}`}
                                  type="button"
                                  onClick={() => setActiveTermSheet(t)}
                                  className="text-right rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/60 hover:border-emerald-500 p-3.5 flex items-center justify-between gap-2 transition-colors min-h-[54px]"
                                >
                                  <div className="min-w-0">
                                    <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                                      {t.term}
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                      {t.category} · اضغط للتعريف
                                    </p>
                                  </div>
                                  <ArrowLeft className={`w-4 h-4 shrink-0 ${theme.accentText}`} />
                                </button>
                              ))}
                            </div>
                          )}

                          {/* Document Analysis Card */}
                          {currentCard.kind === 'document' && currentCard.documentData && (
                            <div className="space-y-3">
                              <blockquote className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5 text-xs sm:text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                                {currentCard.documentData.documentText}
                              </blockquote>
                              <div className="space-y-2">
                                {currentCard.documentData.questions.map((q, qIdx) => {
                                  const shown = Boolean(revealedDocAnswers[qIdx]);
                                  return (
                                    <div
                                      key={qIdx}
                                      className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3 space-y-2"
                                    >
                                      <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                                        {qIdx + 1}. {q.question}
                                      </p>
                                      {shown && (
                                        <p className="text-xs sm:text-sm text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl p-2.5 font-semibold">
                                          {q.modelAnswer}
                                        </p>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setRevealedDocAnswers((p) => ({ ...p, [qIdx]: !shown }))
                                        }
                                        className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700 dark:text-emerald-300"
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                        <span>{shown ? 'إخفاء الإجابة' : 'أظهر الإجابة النموذجية'}</span>
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Mind Map Card */}
                          {currentCard.kind === 'mind_map' && currentCard.mindMap && (
                            <MindMapView mindMap={currentCard.mindMap} />
                          )}

                          {/* Mnemonics Card */}
                          {currentCard.kind === 'mnemonics' && currentCard.mnemonics && (
                            <div className="space-y-2.5">
                              {currentCard.mnemonics.map((m, idx) => (
                                <div
                                  key={idx}
                                  className="rounded-2xl bg-amber-50/75 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 p-4 space-y-1.5"
                                >
                                  <span className="text-[11px] font-extrabold text-amber-700 dark:text-amber-300">
                                    {m.type === 'rhyme'
                                      ? 'قافية للحفظ'
                                      : m.type === 'acronym'
                                        ? 'اختصار ذكي'
                                        : m.type === 'memory_palace'
                                          ? 'قصر الذاكرة'
                                          : 'قصة ربط ذهنية'}
                                  </span>
                                  <h3 className="font-display font-extrabold text-base text-slate-900 dark:text-white">
                                    <MathText text={m.title} />
                                  </h3>
                                  <p className={`${cardBodyClamp} text-slate-800 dark:text-slate-100`}>
                                    <MathText text={m.content} />
                                  </p>
                                  {m.tip && (
                                    <p className="text-xs text-slate-600 dark:text-slate-300 pt-1">
                                      نصيحة: <MathText text={m.tip} />
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Visual Diagrams Card */}
                          {currentCard.kind === 'visuals' && currentCard.visualNote && (
                            <VisualDiagrams
                              lessonId={activeLesson.id}
                              visualNotes={[currentCard.visualNote]}
                            />
                          )}

                          {/* Exercise Card */}
                          {currentCard.kind === 'exercises' && currentCard.exerciseItem && (
                            <div className="space-y-3">
                              <p className={`${cardBodyClamp} font-bold text-slate-900 dark:text-white`}>
                                <MathText text={currentCard.exerciseItem.statement} />
                              </p>
                              {(revealedExSteps[currentCard.exerciseItem.id] ?? 0) > 0 && (
                                <div className="space-y-2">
                                  {currentCard.exerciseItem.steps
                                    .slice(0, revealedExSteps[currentCard.exerciseItem.id])
                                    .map((step, sIdx) => (
                                      <div
                                        key={sIdx}
                                        className="rounded-xl bg-slate-50 dark:bg-slate-800 p-2.5 text-xs sm:text-sm"
                                      >
                                        <strong className="text-emerald-600 ml-1">
                                          خطوة {sIdx + 1}:
                                        </strong>
                                        <MathText text={step} />
                                      </div>
                                    ))}
                                  {(revealedExSteps[currentCard.exerciseItem.id] ?? 0) >=
                                    currentCard.exerciseItem.steps.length && (
                                    <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 p-3 text-xs sm:text-sm font-extrabold text-emerald-900 dark:text-emerald-100">
                                      الجواب: <MathText text={currentCard.exerciseItem.finalAnswer} />
                                    </div>
                                  )}
                                </div>
                              )}
                              {(revealedExSteps[currentCard.exerciseItem.id] ?? 0) <
                                currentCard.exerciseItem.steps.length && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRevealedExSteps((prev) => ({
                                      ...prev,
                                      [currentCard.exerciseItem!.id]:
                                        (prev[currentCard.exerciseItem!.id] ?? 0) + 1,
                                    }))
                                  }
                                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-extrabold min-h-[40px]"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>أظهر خطوة الحل التالية</span>
                                </button>
                              )}
                            </div>
                          )}

                          {/* Common Mistakes Card */}
                          {currentCard.kind === 'common_mistakes' && currentCard.mistakes && (
                            <div className="space-y-2">
                              {currentCard.mistakes.map((m, idx) => (
                                <div
                                  key={idx}
                                  className="rounded-2xl bg-rose-50/75 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 p-3.5 text-xs sm:text-sm font-semibold text-rose-950 dark:text-rose-100 leading-relaxed"
                                >
                                  {m}
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Final Takeaways Card ("ما الذي تعلمته؟") */}
                          {currentCard.kind === 'takeaways' && (
                            <div className="space-y-3.5">
                              {currentCard.takeawayPoints && currentCard.takeawayPoints.length > 0 && (
                                <div className="space-y-2">
                                  {currentCard.takeawayPoints.map((pt, i) => (
                                    <div
                                      key={i}
                                      className="flex items-start gap-2 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-800 p-3 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100"
                                    >
                                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                      <MathText text={pt} />
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Direct Jump Actions to Review Modes, Games & Farah */}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReviewMode('flashcards');
                                    setStudioMode('review');
                                  }}
                                  className="inline-flex items-center justify-center gap-2 py-3 px-4 rounded-2xl border-2 border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 font-extrabold text-xs sm:text-sm min-h-[48px]"
                                >
                                  <Layers className="w-4 h-4" />
                                  <span>انتقل للبطاقات التعليمية</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setReviewMode('quiz');
                                    setStudioMode('review');
                                  }}
                                  className={`inline-flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-gradient-to-l ${theme.gradientBar} text-white font-extrabold text-xs sm:text-sm min-h-[48px] shadow-md`}
                                >
                                  <HelpCircle className="w-4 h-4" />
                                  <span>ابدأ الاختبار السريع</span>
                                </button>

                                {onPlayGamesForLesson && (
                                  <button
                                    type="button"
                                    onClick={() => onPlayGamesForLesson(subject, activeLesson)}
                                    className="inline-flex items-center justify-center gap-2 py-3 px-4 rounded-2xl border-2 border-indigo-400 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-200 font-extrabold text-xs sm:text-sm min-h-[48px]"
                                  >
                                    <Gamepad2 className="w-4 h-4" />
                                    <span>ألعاب هذا الدرس</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() =>
                                    openFarahAssistant({
                                      mode: 'chat',
                                      prompt: `يا فرح، راجعي معي أهم نقاط درس «${activeLesson.title}» واطرحي عليّ سؤالاً تطبيقياً.`,
                                      autoSubmit: true,
                                    })
                                  }
                                  className="inline-flex items-center justify-center gap-2 py-3 px-4 rounded-2xl border-2 border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 font-extrabold text-xs sm:text-sm min-h-[48px]"
                                >
                                  <Sparkles className="w-4 h-4" />
                                  <span>اسأل فرح عن الدرس</span>
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={handleMarkMastered}
                                className={`w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-2xl font-extrabold text-xs sm:text-sm min-h-[46px] transition-colors ${
                                  status === 'mastered'
                                    ? 'bg-emerald-600 text-white'
                                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                                }`}
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                <span>
                                  {status === 'mastered'
                                    ? 'تم إتقان الدرس بنجاح'
                                    : 'وضع علامة: متقن (+40 نقطة)'}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Gradient Fade Indicator when card text overflows internally */}
                      {hasMoreBelow && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute bottom-0 left-0 right-0 h-10 bg-gradient-to-t from-white via-white/85 to-transparent dark:from-slate-900 dark:via-slate-900/85 flex items-end justify-center pb-1"
                        >
                          <span className="text-[10px] font-bold text-slate-400">مرّر لقراءة الباقي</span>
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* =====================================================================
           * ZONE 3: Fixed Thumb-Zone Bottom Bar (~64px)
           * ===================================================================*/}
          <footer className="relative z-10 h-16 shrink-0 px-3 sm:px-6 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800">
            <div className="max-w-3xl mx-auto h-full flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={cardIdx === 0}
                onClick={() => goCard(cardIdx - 1)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-2xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-extrabold text-slate-700 dark:text-slate-200 disabled:opacity-35 min-h-[46px] min-w-[96px]"
              >
                <ChevronRight className="w-4 h-4" />
                <span>السابق</span>
              </button>

              {/* Pagination Dots */}
              <div className="flex items-center justify-center gap-1.5 overflow-hidden px-1" aria-label="تقدم البطاقات">
                {visibleDotIndices.map((idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => goCard(idx)}
                    aria-label={`البطاقة ${idx + 1}`}
                    className={`h-2.5 rounded-full transition-all ${
                      idx === cardIdx
                        ? `w-6 bg-gradient-to-l ${theme.gradientBar}`
                        : idx < cardIdx
                          ? 'w-2.5 bg-emerald-400/70'
                          : 'w-2.5 bg-slate-300 dark:bg-slate-700'
                    }`}
                  />
                ))}
              </div>

              {cardIdx < cards.length - 1 ? (
                <button
                  type="button"
                  onClick={() => goCard(cardIdx + 1)}
                  className={`inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-2xl bg-gradient-to-l ${theme.gradientBar} text-white text-xs sm:text-sm font-extrabold min-h-[46px] min-w-[96px] shadow-md active:scale-[0.97] transition-transform`}
                >
                  <span>التالي</span>
                  <ChevronLeft className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setReviewMode('quiz');
                    setStudioMode('review');
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-2xl bg-gradient-to-l ${theme.gradientBar} text-white text-xs sm:text-sm font-extrabold min-h-[46px] shadow-md`}
                >
                  <span>اختبر نفسك</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
            </div>
          </footer>
        </>
      )}

      {/* =====================================================================
       * Bottom Sheet: Key Term Definition
       * ===================================================================*/}
      <AnimatePresence>
        {activeTermSheet && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end justify-center p-3"
            onClick={() => setActiveTermSheet(null)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border-2 border-amber-400 p-5 shadow-2xl space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 text-xs font-extrabold">
                    {activeTermSheet.category}
                  </span>
                  <h4 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                    {activeTermSheet.term}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTermSheet(null)}
                  className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm sm:text-base text-slate-700 dark:text-slate-200 leading-relaxed">
                {activeTermSheet.definition}
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* =====================================================================
       * Bottom Sheet: Timeline Event Details
       * ===================================================================*/}
      <AnimatePresence>
        {activeTimelineSheet && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end justify-center p-3"
            onClick={() => setActiveTimelineSheet(null)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border-2 border-emerald-400 p-5 shadow-2xl space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarClock className="w-5 h-5 text-emerald-600" />
                  <span className="px-3 py-0.5 rounded-lg bg-emerald-600 text-white text-xs font-extrabold tabular-nums">
                    {activeTimelineSheet.date}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTimelineSheet(null)}
                  className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <h4 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                {activeTimelineSheet.event}
              </h4>
              <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                <strong className="text-emerald-700 dark:text-emerald-300">الأهمية: </strong>
                {activeTimelineSheet.significance}
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Textbook PDF Modal */}
      {activeLesson.pdfUrl && (
        <TextbookViewerModal
          isOpen={showBookModal}
          onClose={() => setShowBookModal(false)}
          lessonTitle={activeLesson.title}
          pdfUrl={activeLesson.pdfUrl}
          initialPdfPage={activeLesson.pdfPage ?? 1}
          maxPages={activeLesson.pdfMaxPages}
          downloadFileName={activeLesson.pdfDownloadName}
          sourcePage={activeLesson.sourcePage}
          missingPagesNote={activeLesson.missingPagesNote}
        />
      )}
    </div>
  );
};
