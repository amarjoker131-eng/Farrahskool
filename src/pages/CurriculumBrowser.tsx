import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Calculator,
  CheckCircle2,
  CloudDownload,
  Flame,
  FlaskConical,
  Globe,
  Landmark,
  Languages,
  Loader2,
  MoonStar,
  Play,
  Plus,
  Scale,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import {
  getAllLessonsForStudent,
  getLevelLabel,
  getStreamLabel,
  getSubjectsForStudent,
  resolveLessonWithCache,
} from '../data/curriculumCatalog';
import { generateAiLesson } from '../services/aiClient';
import { getLevelFromXp, useActiveProgress, useAppStore } from '../store/useAppStore';
import type {
  CurriculumLesson,
  CurriculumSubject,
  LessonStatus,
  StudentProfile,
  TermNumber,
} from '../types/curriculum';
import { resolveSubjectTheme } from '../components/games/GameStageShell';

interface CurriculumBrowserProps {
  profile: StudentProfile;
  onOpenLesson: (subject: CurriculumSubject, lesson: CurriculumLesson, initialCard?: number) => void;
  onOpenSmartMistakes: () => void;
}

const STATUS_LABEL: Record<LessonStatus, string> = {
  not_started: 'جديد',
  in_progress: 'قيد المراجعة',
  mastered: 'متقن',
};

const STATUS_BADGE_CLASS: Record<LessonStatus, string> = {
  not_started: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
  in_progress: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
  mastered: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
};

function getSubjectIcon(subject: CurriculumSubject) {
  const id = subject.id.toLowerCase();
  if (id.includes('history')) return Landmark;
  if (id.includes('geo')) return Globe;
  if (id.includes('civic')) return Scale;
  if (id.includes('sci')) return FlaskConical;
  if (id.includes('math') || id.includes('ge_')) return Calculator;
  if (subject.language !== 'ar') return Languages;
  return BookOpen;
}

export const CurriculumBrowser: React.FC<CurriculumBrowserProps> = ({
  profile,
  onOpenLesson,
  onOpenSmartMistakes,
}) => {
  const progress = useActiveProgress();
  const {
    aiGeneratedLessons,
    saveAiGeneratedLesson,
    toggleDownloadLesson,
    nightBeforeExamMode,
    toggleNightBeforeExamMode,
    completeDailyChallenge,
  } = useAppStore();

  const subjects = useMemo(
    () => getSubjectsForStudent(profile.level, profile.grade, profile.stream),
    [profile.level, profile.grade, profile.stream]
  );

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(
    () => progress.lastOpenedLesson?.subjectId || subjects[0]?.id || ''
  );
  const [selectedTerm, setSelectedTerm] = useState<TermNumber>(1);
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [aiError, setAiError] = useState('');

  const activeSubject = subjects.find((s) => s.id === selectedSubjectId) ?? subjects[0];
  const activeTheme = resolveSubjectTheme(activeSubject?.id, activeSubject?.name);
  const isPrimary = profile.level === 'primary';
  const mistakeCount = Object.keys(progress.mistakes).length;
  const studentLevel = getLevelFromXp(progress.xp);

  const today = new Date().toISOString().slice(0, 10);
  const challengeDone = progress.dailyChallengeDate === today && progress.dailyChallengeDone;

  const getLessonsForTerm = (subject: CurriculumSubject | undefined, term: TermNumber) => {
    if (!subject) return [];
    const base = subject.lessonsByTerm?.[term] ?? [];
    const customForSubject = Object.values(aiGeneratedLessons).filter(
      (l) =>
        l.id.startsWith(`custom_${subject.id}_${term}_`) &&
        !base.some((b) => b.id === l.id)
    );
    return [...base, ...customForSubject].map((l) => resolveLessonWithCache(l, aiGeneratedLessons));
  };

  const termCounts = useMemo(
    () => ({
      1: getLessonsForTerm(activeSubject, 1).length,
      2: getLessonsForTerm(activeSubject, 2).length,
      3: getLessonsForTerm(activeSubject, 3).length,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeSubject, aiGeneratedLessons]
  );

  const termLessons = useMemo(
    () => getLessonsForTerm(activeSubject, selectedTerm),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeSubject, selectedTerm, aiGeneratedLessons]
  );

  // Resolve "تابع من حيث توقفت" lesson target
  const resumeTarget = useMemo(() => {
    const all = getAllLessonsForStudent(
      profile.level,
      profile.grade,
      profile.stream,
      aiGeneratedLessons
    );
    const saved = progress.lastOpenedLesson;
    if (saved) {
      const found = all.find(
        (entry) => entry.subject.id === saved.subjectId && entry.lesson.id === saved.lessonId
      );
      if (found && (found.lesson.hasFullContent || found.lesson.summary.length > 0)) {
        const cardState = progress.lessonCardProgress?.[found.lesson.id];
        return {
          ...found,
          cardIndex: cardState?.currentCard ?? 0,
          isSaved: true,
        };
      }
    }
    const firstReady = all.find((e) => e.lesson.hasFullContent || e.lesson.summary.length > 0);
    if (firstReady) {
      return {
        ...firstReady,
        cardIndex: progress.lessonCardProgress?.[firstReady.lesson.id]?.currentCard ?? 0,
        isSaved: false,
      };
    }
    return null;
  }, [
    profile.level,
    profile.grade,
    profile.stream,
    aiGeneratedLessons,
    progress.lastOpenedLesson,
    progress.lessonCardProgress,
  ]);

  const handleGenerateAndOpen = async (subject: CurriculumSubject, lesson: CurriculumLesson) => {
    setAiError('');
    setGeneratingId(lesson.id);
    try {
      const generated = await generateAiLesson({
        level: profile.level,
        grade: profile.grade,
        stream: profile.stream,
        subjectName: subject.name,
        term: selectedTerm,
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        language: subject.language,
      });
      saveAiGeneratedLesson(generated);
      onOpenLesson(subject, generated, 0);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'تعذر توليد الدرس حالياً.');
    } finally {
      setGeneratingId(null);
    }
  };

  const handleCreateCustomLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSubject || !customTitle.trim()) return;
    const id = `custom_${activeSubject.id}_${selectedTerm}_${Date.now()}`;
    const stub: CurriculumLesson = {
      id,
      title: customTitle.trim(),
      term: selectedTerm,
      estimatedMinutes: 15,
      objectives: [],
      summary: [],
      explanation: { intro: '', sections: [] },
      mindMap: { id: 'root', label: customTitle.trim(), children: [] },
      flashcards: [],
      mnemonics: [],
      quiz: [],
      exercises: [],
    };
    setCustomTitle('');
    setShowCustomModal(false);
    await handleGenerateAndOpen(activeSubject, stub);
  };

  const getLessonProgressPct = (lesson: CurriculumLesson): number => {
    const status = progress.lessonStatus[lesson.id] ?? 'not_started';
    if (status === 'mastered') return 100;
    const cardProg = progress.lessonCardProgress?.[lesson.id];
    if (cardProg && cardProg.totalCards > 0) {
      return Math.min(99, Math.round(((cardProg.maxCard + 1) / cardProg.totalCards) * 100));
    }
    return status === 'in_progress' ? 15 : 0;
  };

  return (
    <div className="w-full space-y-3 pb-4">
      {/* 2. Compact Student Card (~72px, scrolls smoothly away with page) */}
      <section className="min-h-[72px] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2.5 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={profile.avatar}
            alt={profile.name}
            referrerPolicy="no-referrer"
            className="w-11 h-11 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
          />
          <div className="min-w-0">
            <p className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
              {isPrimary ? `أهلاً ${profile.name}` : `أهلاً ${profile.name}`}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              <span className="truncate font-semibold">
                {getLevelLabel(profile.level, profile.grade)}
                {profile.stream ? ` · ${getStreamLabel(profile.stream)}` : ''}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-0.5 font-bold text-amber-600 dark:text-amber-400 shrink-0">
                <Flame className="w-3 h-3" />
                {progress.streakDays} {progress.streakDays === 1 ? 'يوم' : 'أيام'}
              </span>
              <span className="inline-flex items-center gap-0.5 font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                <Trophy className="w-3 h-3" />
                {progress.xp} ن · م{studentLevel}
              </span>
            </div>
          </div>
        </div>

        {/* Compact quick tools */}
        <div className="flex items-center gap-1.5 shrink-0">
          {!challengeDone && (
            <button
              type="button"
              onClick={completeDailyChallenge}
              title="تأكيد إتمام التحدي اليومي (+35 نقطة)"
              aria-label="تحدي اليوم +35 نقطة"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 min-h-[36px]"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">تحدي اليوم</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleNightBeforeExamMode}
            title="وضع ليلة الامتحان السريع"
            aria-label="وضع ليلة الامتحان السريع"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-colors min-h-[36px] ${
              nightBeforeExamMode
                ? 'bg-indigo-600 border-indigo-600 text-white'
                : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            <MoonStar className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">ليلة الامتحان</span>
          </button>

          {mistakeCount > 0 && (
            <button
              type="button"
              onClick={onOpenSmartMistakes}
              title="مراجعة أخطائي"
              aria-label={`مراجعة الأخطاء (${mistakeCount})`}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 text-[11px] font-extrabold min-h-[36px] tabular-nums"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{mistakeCount}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowCustomModal(true)}
            title="توليد درس مخصص من الكتاب"
            aria-label="إضافة درس مخصص"
            className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-bold min-h-[36px]"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden md:inline">درس مخصص</span>
          </button>
        </div>
      </section>

      {/* 3. Wide Inline "تابع من حيث توقفت" Card (64px height inside scrollable content) */}
      {resumeTarget && (
        <button
          type="button"
          onClick={() =>
            onOpenLesson(resumeTarget.subject, resumeTarget.lesson, resumeTarget.cardIndex)
          }
          className={`w-full min-h-[64px] px-4 py-2.5 rounded-2xl bg-gradient-to-l ${
            resolveSubjectTheme(resumeTarget.subject.id, resumeTarget.subject.name).gradientBar
          } text-white shadow-sm hover:opacity-95 active:scale-[0.99] transition-transform flex items-center justify-between gap-3 text-right`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <Play className="w-4 h-4 fill-white" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-white/90">
                {resumeTarget.isSaved ? 'تابع من حيث توقفت' : 'ابدأ المراجعة الذكية'} · {resumeTarget.subject.name}
              </p>
              <p className="text-sm font-extrabold truncate">
                {resumeTarget.lesson.title}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/20 text-xs font-extrabold shrink-0">
            <span>{resumeTarget.isSaved ? 'متابعة' : 'ابدأ'}</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </span>
        </button>
      )}

      {/* 4. Swipeable Horizontal Subject Chips with embedded progress counter (0/12) */}
      <section aria-label="اختيار المادة" className="-mx-3 px-3 sm:mx-0 sm:px-0">
        <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar snap-x snap-mandatory py-1">
          {subjects.map((subj) => {
            const isSelected = activeSubject?.id === subj.id;
            const subjTheme = resolveSubjectTheme(subj.id, subj.name);
            const Icon = getSubjectIcon(subj);
            const t1 = subj.lessonsByTerm?.[1] ?? [];
            const t2 = subj.lessonsByTerm?.[2] ?? [];
            const t3 = subj.lessonsByTerm?.[3] ?? [];
            const totalLessons = t1.length + t2.length + t3.length;
            const mastered = [...t1, ...t2, ...t3].filter(
              (l) => progress.lessonStatus[l.id] === 'mastered'
            ).length;

            return (
              <button
                key={subj.id}
                type="button"
                onClick={() => setSelectedSubjectId(subj.id)}
                className={`snap-start inline-flex items-center gap-2 px-3.5 py-2.5 rounded-2xl border text-xs sm:text-sm font-extrabold transition-all whitespace-nowrap shrink-0 min-h-[46px] ${
                  isSelected
                    ? `bg-gradient-to-l ${subjTheme.gradientBar} text-white border-transparent shadow-sm`
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-300'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{subj.name}</span>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold tabular-nums ${
                    isSelected
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {mastered}/{totalLessons}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 5. Sticky Term Tabs (height 44px) right below the 56px header */}
      {activeSubject && (
        <div className="sticky top-14 z-20 -mx-3 px-3 sm:-mx-6 sm:px-6 py-1.5 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/70">
          <div className="h-11 p-1 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-1">
            {([1, 2, 3] as TermNumber[]).map((t) => {
              const count = termCounts[t];
              const active = selectedTerm === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setSelectedTerm(t)}
                  className={`h-full rounded-xl text-xs sm:text-sm font-extrabold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    active
                      ? `bg-gradient-to-l ${activeTheme.gradientBar} text-white shadow-xs`
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>{t === 1 ? 'الفصل 1' : t === 2 ? 'الفصل 2' : 'الفصل 3'}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {aiError && (
        <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {aiError}
        </div>
      )}

      {activeSubject?.descriptionNote && (
        <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
          {activeSubject.descriptionNote}
        </div>
      )}

      {/* 6. Full-Height Single-Flow Lessons Grid (1 col <400px, 2 cols >=400px, 3 cols desktop) */}
      {termLessons.length === 0 ? (
        <div className="min-h-[240px] flex flex-col items-center justify-center text-center p-6 rounded-3xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 space-y-3">
          <BookOpen className="w-10 h-10 text-slate-400" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200 max-w-md">
            {activeSubject?.descriptionNote
              ? activeSubject.descriptionNote
              : 'لا توجد دروس مسجلة مسبقاً في هذا الفصل حالياً.'}
          </p>
          <button
            type="button"
            onClick={() => setShowCustomModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-600 text-white text-xs font-extrabold min-h-[42px]"
          >
            <Plus className="w-4 h-4" />
            <span>أضف درساً من الكتاب المدرسي</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 min-[400px]:grid-cols-2 lg:grid-cols-3 gap-3 items-stretch">
          {termLessons.map((lesson, idx) => {
            const status = progress.lessonStatus[lesson.id] ?? 'not_started';
            const isReady = lesson.hasFullContent || lesson.summary.length > 0;
            const isDownloaded = progress.downloadedLessonIds.includes(lesson.id);
            const isGenerating = generatingId === lesson.id;
            const pct = getLessonProgressPct(lesson);
            const cardProg = progress.lessonCardProgress?.[lesson.id];

            const ctaLabel = !isReady
              ? 'توليد'
              : nightBeforeExamMode
                ? 'سريع'
                : cardProg && cardProg.currentCard > 0
                  ? 'تابع'
                  : 'ابدأ';

            return (
              <div
                key={lesson.id}
                onClick={() => {
                  if (!activeSubject || isGenerating) return;
                  if (isReady) {
                    onOpenLesson(activeSubject, lesson, cardProg?.currentCard ?? 0);
                  } else {
                    handleGenerateAndOpen(activeSubject, lesson);
                  }
                }}
                role="button"
                tabIndex={0}
                title={lesson.title}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (!activeSubject || isGenerating) return;
                    if (isReady) {
                      onOpenLesson(activeSubject, lesson, cardProg?.currentCard ?? 0);
                    } else {
                      handleGenerateAndOpen(activeSubject, lesson);
                    }
                  }
                }}
                className={`h-full text-right rounded-2xl p-[2px] bg-gradient-to-br transition-transform active:scale-[0.985] cursor-pointer shadow-xs hover:shadow-md ${
                  isReady
                    ? activeTheme.borderGradient
                    : 'from-slate-200 to-slate-300 dark:from-slate-800 dark:to-slate-700'
                }`}
              >
                <div className="h-full rounded-[14px] bg-white dark:bg-slate-900 p-3.5 flex flex-col justify-between gap-3">
                  {/* Top Row: Colored Circular Lesson Number Badge + Secondary Tools */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-extrabold tabular-nums shrink-0 shadow-xs ${
                          isReady
                            ? activeTheme.badgeBg
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {isGenerating ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          idx + 1
                        )}
                      </span>
                      {lesson.unitTitle && (
                        <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500 truncate">
                          {lesson.unitTitle}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {isReady ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleDownloadLesson(lesson.id);
                          }}
                          title={
                            isDownloaded ? 'محفوظ للمراجعة بدون إنترنت' : 'حفظ للعمل بدون إنترنت'
                          }
                          aria-label="حفظ بدون إنترنت"
                          className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
                            isDownloaded
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-300'
                              : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <CloudDownload className="w-4 h-4" />
                        </button>
                      ) : (
                        <span className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center">
                          <Sparkles className="w-4 h-4" />
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Middle: Clear Title (Full in 1-col <400px, max 2 lines on wider) */}
                  <h3 className="font-display font-extrabold text-sm sm:text-base text-slate-900 dark:text-white leading-snug min-[400px]:line-clamp-2 flex-1">
                    {lesson.title}
                  </h3>

                  {/* Thin Progress Bar */}
                  <div className="space-y-1">
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: status === 'mastered' ? '#059669' : activeTheme.ringColor,
                        }}
                      />
                    </div>
                  </div>

                  {/* Bottom Row: Distinct Status Badge + Prominent Start CTA */}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${STATUS_BADGE_CLASS[status]}`}
                    >
                      {isGenerating ? 'جاري التحضير...' : STATUS_LABEL[status]}
                    </span>

                    <span
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-extrabold shadow-xs ${
                        isReady
                          ? `bg-gradient-to-l ${activeTheme.gradientBar} text-white`
                          : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      }`}
                    >
                      <span>{ctaLabel}</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Custom Lesson Generation Modal */}
      {showCustomModal && activeSubject && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-3">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                توليد درس من كتاب {activeSubject.name}
              </h3>
              <button
                type="button"
                onClick={() => setShowCustomModal(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateCustomLesson} className="space-y-3">
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="اكتب عنوان الدرس من الكتاب المدرسي..."
                className="w-full rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 min-h-[48px]"
                autoFocus
              />
              <button
                type="submit"
                disabled={!customTitle.trim() || Boolean(generatingId)}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-emerald-600 text-white font-extrabold text-sm hover:bg-emerald-700 disabled:opacity-50 min-h-[48px]"
              >
                {generatingId ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>توليد وفتح الدرس</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
