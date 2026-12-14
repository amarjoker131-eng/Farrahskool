import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bot,
  Clock,
  Gamepad2,
  HelpCircle,
  Layers,
  Loader2,
  MessageSquareHeart,
  Mic,
  MicOff,
  MoonStar,
  Pause,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  Star,
  ThumbsUp,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { type FeynmanResult, type TutorMessage } from '../../services/aiClient';
import { AIOrchestrator, useAiOrchestrator } from '../../services/AIOrchestrator';
import { findRelevantCardIndex } from '../../services/lessonRepository';
import { generateUnifiedQuizQuestions } from '../../services/questionGenerator';
import { useVoiceEncouragement } from '../../hooks/useVoiceEncouragement';
import { formatNextReviewLabel, isCardDue } from '../../services/sm2';
import { OnlineUnavailableNotice } from '../LocalAiControls';
import { useActiveProgress, useAppStore } from '../../store/useAppStore';
import type {
  CurriculumLesson,
  CurriculumSubject,
  QuizQuestion,
  StudentProfile,
} from '../../types/curriculum';
import { MathText } from '../MathText';
import {
  ConfettiBurst,
  FeedbackBottomSheet,
  OPTION_PALETTES,
  getAdaptiveTextClass,
  type SubjectThemeConfig,
} from '../games/GameStageShell';
import { HighlightedText } from './HighlightedText';

export type ReviewModeId =
  | 'flashcards'
  | 'quiz'
  | 'feynman'
  | 'mistakes'
  | 'tutor'
  | 'night_before_exam';

export const REVIEW_MODES: Array<{
  id: ReviewModeId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'flashcards', label: 'البطاقات التعليمية', icon: Layers },
  { id: 'quiz', label: 'الاختبار السريع', icon: HelpCircle },
  { id: 'feynman', label: 'اشرحه بكلماتك', icon: MessageSquareHeart },
  { id: 'mistakes', label: 'مراجعة الأخطاء', icon: AlertTriangle },
  { id: 'tutor', label: 'المعلم الذكي', icon: Bot },
  { id: 'night_before_exam', label: 'ليلة الامتحان', icon: MoonStar },
];

interface ReviewTheaterProps {
  profile: StudentProfile;
  subject: CurriculumSubject;
  lesson: CurriculumLesson;
  theme: SubjectThemeConfig;
  activeMode: ReviewModeId;
  onChangeMode: (mode: ReviewModeId) => void;
  onBackToLesson: () => void;
  onOpenGlobalMistakes: () => void;
  onSpeechTextChange?: (text: string) => void;
  onReviewLessonCard?: (cardIndex: number) => void;
  onPlayGamesForLesson?: () => void;
}

/* ============================================================================
 * 1. Flashcards Mode (3D Card + 3 Fixed Colored Rating Buttons)
 * ==========================================================================*/
const FlashcardsTheater: React.FC<{
  lesson: CurriculumLesson;
  theme: SubjectThemeConfig;
  onSpeechTextChange?: (text: string) => void;
}> = ({ lesson, theme, onSpeechTextChange }) => {
  const cards = lesson.flashcards;
  const progress = useActiveProgress();
  const reviewFlashcard = useAppStore((s) => s.reviewFlashcard);
  const { encourageAnswer, encourageEvent, resetStreak } = useVoiceEncouragement();

  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [easyCount, setEasyCount] = useState(0);
  const [hardCount, setHardCount] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [burst, setBurst] = useState(false);

  const safeIdx = Math.min(index, Math.max(0, cards.length - 1));
  const card = cards[safeIdx];

  useEffect(() => {
    if (!card) return;
    onSpeechTextChange?.(flipped ? card.back : card.front);
  }, [card, flipped, onSpeechTextChange]);

  if (!cards.length) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-4">
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-sm font-bold text-slate-500">
          لا توجد بطاقات تعليمية مسجلة لهذا الدرس حالياً.
        </div>
      </div>
    );
  }

  if (completed) {
    const total = Math.max(1, easyCount + hardCount);
    const pct = Math.round((easyCount / total) * 100);
    const stars = pct >= 80 ? 3 : pct >= 50 ? 2 : 1;
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-2">
        <ConfettiBurst active={burst} />
        <div className={`w-full max-w-lg rounded-3xl p-[2.5px] bg-gradient-to-br ${theme.borderGradient} shadow-xl`}>
          <div className="rounded-[22px] bg-white dark:bg-slate-900 p-6 text-center space-y-4">
            <div className="flex items-center justify-center gap-1.5">
              {[1, 2, 3].map((s) => (
                <Star
                  key={s}
                  className={`w-8 h-8 ${
                    s <= stars ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-700'
                  }`}
                />
              ))}
            </div>
            <h3 className="font-display text-xl font-extrabold text-slate-900 dark:text-white">
              أنهيت جميع البطاقات التعليمية!
            </h3>
            <div className="grid grid-cols-2 gap-3 text-xs font-bold">
              <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 p-3 text-emerald-800 dark:text-emerald-200">
                <p className="opacity-75">بطاقات سهلة/متوسطة</p>
                <p className="text-xl font-extrabold tabular-nums mt-0.5">{easyCount}</p>
              </div>
              <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 p-3 text-rose-800 dark:text-rose-200">
                <p className="opacity-75">تحتاج تكراراً</p>
                <p className="text-xl font-extrabold tabular-nums mt-0.5">{hardCount}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                resetStreak();
                setIndex(0);
                setFlipped(false);
                setShowHint(false);
                setEasyCount(0);
                setHardCount(0);
                setCompleted(false);
              }}
              className={`w-full py-3.5 rounded-2xl bg-gradient-to-l ${theme.gradientBar} text-white font-extrabold text-sm min-h-[48px]`}
            >
              إعادة مراجعة البطاقات
            </button>
          </div>
        </div>
      </div>
    );
  }

  const dueCount = cards.filter((c) => isCardDue(progress.flashcardsSM2[c.id])).length;
  const sm2State = progress.flashcardsSM2[card.id];

  const handleRate = async (quality: 1 | 3 | 5) => {
    reviewFlashcard(card.id, quality);
    if (quality === 1) setHardCount((c) => c + 1);
    else setEasyCount((c) => c + 1);

    setFlipped(false);
    setShowHint(false);

    if (safeIdx < cards.length - 1) {
      await encourageAnswer(quality >= 3, { maxWaitMs: 1150 });
      setIndex((i) => Math.min(cards.length - 1, i + 1));
    } else {
      setBurst(true);
      setCompleted(true);
      void encourageEvent('complete', { fallbackSound: true, maxWaitMs: 2800 });
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col justify-between gap-2.5 overflow-hidden">
      {/* Mini Status Row */}
      <div className="shrink-0 flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums px-1">
        <span>
          بطاقة {safeIdx + 1} / {cards.length} · مستحقة: {dueCount}
        </span>
        <span className={theme.accentText}>{formatNextReviewLabel(sm2State)}</span>
      </div>

      {/* Center 3D Flippable Card */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 perspective-1000 flex flex-col">
          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            className="w-full flex-1 min-h-[200px] relative rounded-3xl transition-transform duration-300 preserve-3d cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            style={{ transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)' }}
          >
            {/* Front */}
            <div
              className={`absolute inset-0 backface-hidden rounded-3xl p-[2.5px] bg-gradient-to-br ${theme.borderGradient} shadow-lg`}
            >
              <div className="w-full h-full rounded-[22px] bg-white dark:bg-slate-900 p-5 sm:p-7 flex flex-col overflow-y-auto no-scrollbar">
                <div className="my-auto flex flex-col items-center text-center gap-3">
                  <span className={`px-3 py-1 rounded-xl text-[11px] font-extrabold ${theme.badgeBg}`}>
                    السؤال — المس للقلب
                  </span>
                  <div className={`${getAdaptiveTextClass(card.front)} text-slate-900 dark:text-white`}>
                    <MathText text={card.front} />
                  </div>
                </div>
              </div>
            </div>

            {/* Back */}
            <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-3xl p-[2.5px] bg-gradient-to-br from-emerald-400 via-teal-500 to-sky-500 shadow-lg">
              <div className="w-full h-full rounded-[22px] bg-emerald-50/95 dark:bg-emerald-950/90 p-5 sm:p-7 flex flex-col overflow-y-auto no-scrollbar">
                <div className="my-auto flex flex-col items-center text-center gap-3">
                  <span className="px-3 py-1 rounded-xl text-[11px] font-extrabold bg-emerald-600 text-white">
                    الإجابة النموذجية
                  </span>
                  <div
                    className={`${getAdaptiveTextClass(card.back)} text-emerald-950 dark:text-emerald-50 whitespace-pre-line`}
                  >
                    <MathText text={card.back} />
                  </div>
                </div>
              </div>
            </div>
          </button>
        </div>

        {/* Hint Strip */}
        <div className="shrink-0 pt-2 flex items-center justify-between gap-2">
          {card.hint ? (
            <button
              type="button"
              onClick={() => setShowHint((h) => !h)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 text-xs font-bold min-h-[36px]"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{showHint ? card.hint : 'اعرض تلميحاً'}</span>
            </button>
          ) : (
            <span className="text-[11px] text-slate-400 font-semibold">اضغط على البطاقة لقلبها</span>
          )}

          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold min-h-[36px]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>اقلب</span>
          </button>
        </div>
      </div>

      {/* Zone 3: 3 Fixed Colored Rating Buttons */}
      <div className="shrink-0 grid grid-cols-3 gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => handleRate(1)}
          className="py-3 px-2 rounded-2xl border-2 border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 font-extrabold text-xs sm:text-sm min-h-[54px] active:scale-[0.97] transition-transform"
        >
          صعب (+5 ن)
        </button>
        <button
          type="button"
          onClick={() => handleRate(3)}
          className="py-3 px-2 rounded-2xl border-2 border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 font-extrabold text-xs sm:text-sm min-h-[54px] active:scale-[0.97] transition-transform"
        >
          متوسط (+5 ن)
        </button>
        <button
          type="button"
          onClick={() => handleRate(5)}
          className="py-3 px-2 rounded-2xl border-2 border-emerald-400 dark:border-emerald-700 bg-emerald-500 text-white font-extrabold text-xs sm:text-sm min-h-[54px] shadow-md active:scale-[0.97] transition-transform"
        >
          سهل (+10 ن)
        </button>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. Quick Quiz Theater (GameShell 3-Zone Style + Result Summary)
 * ==========================================================================*/
const QuizTheater: React.FC<{
  profile: StudentProfile;
  subjectId: string;
  lesson: CurriculumLesson;
  theme: SubjectThemeConfig;
  onReviewMistakes: () => void;
  onSpeechTextChange?: (text: string) => void;
  onReviewLessonCard?: (cardIndex: number) => void;
}> = ({
  profile,
  subjectId,
  lesson,
  theme,
  onReviewMistakes,
  onSpeechTextChange,
  onReviewLessonCard,
}) => {
  const progress = useActiveProgress();
  const questions = useMemo(
    () =>
      generateUnifiedQuizQuestions(lesson, progress, {
        level: profile.level,
        limit: 12,
      }),
    // Only rebuild deck when lesson/source changes so answering doesn't reorder mid-quiz
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lesson, profile.level]
  );
  const recordQuizAnswer = useAppStore((s) => s.recordQuizAnswer);
  const { encourageAnswer, encourageEvent, resetStreak } = useVoiceEncouragement();

  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState('');
  const [fillValue, setFillValue] = useState('');
  const [orderList, setOrderList] = useState<string[]>(() =>
    questions[0]?.type === 'order' ? [...(questions[0].options ?? [])] : []
  );
  const [matchLeftPicked, setMatchLeftPicked] = useState<string | null>(null);
  const [matchedMap, setMatchedMap] = useState<Record<string, string>>({});

  const [submitted, setSubmitted] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);
  const [score, setScore] = useState(0);
  const [xpEarned, setXpEarned] = useState(0);
  const [missedIds, setMissedIds] = useState<string[]>([]);
  const [finished, setFinished] = useState(false);
  const [burst, setBurst] = useState(false);

  const question = questions[currentIdx];

  useEffect(() => {
    if (question) onSpeechTextChange?.(question.question);
  }, [question, onSpeechTextChange]);

  const shuffledMatchRights = useMemo(() => {
    if (!question?.matchPairs) return [];
    return [...question.matchPairs.map((p) => p.right)].sort((a, b) => a.localeCompare(b));
  }, [question]);

  if (!questions.length) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-4">
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-sm font-bold text-slate-500">
          لا توجد أسئلة اختبار مسجلة لهذا الدرس حالياً.
        </div>
      </div>
    );
  }

  const loadQuestionState = (nextIdx: number) => {
    const q = questions[nextIdx];
    setCurrentIdx(nextIdx);
    setSelectedOption('');
    setFillValue('');
    setOrderList(q?.type === 'order' ? [...(q.options ?? [])] : []);
    setMatchLeftPicked(null);
    setMatchedMap({});
    setSubmitted(false);
    setIsCorrect(false);
    setBurst(false);
  };

  const evaluateAnswer = (forcedOption?: string) => {
    if (!question || submitted) return;
    let ok = false;
    const chosenOpt = forcedOption ?? selectedOption;

    if (question.type === 'mcq' || question.type === 'tf') {
      ok = chosenOpt.trim() === question.correctAnswer.trim();
    } else if (question.type === 'fill') {
      const normalizedUser = fillValue.trim().replace(',', '.').toLowerCase();
      const normalizedCorrect = question.correctAnswer.trim().replace(',', '.').toLowerCase();
      ok = normalizedUser === normalizedCorrect;
    } else if (question.type === 'order') {
      ok = orderList.join('||') === question.correctAnswer;
    } else if (question.type === 'match' && question.matchPairs) {
      ok = question.matchPairs.every((pair) => matchedMap[pair.left] === pair.right);
    }

    setIsCorrect(ok);
    setSubmitted(true);
    if (ok) {
      setScore((s) => s + 1);
      setXpEarned((x) => x + 15);
      setBurst(true);
    } else {
      setXpEarned((x) => x + 3);
      setMissedIds((prev) => (prev.includes(question.id) ? prev : [...prev, question.id]));
    }
    recordQuizAnswer(subjectId, lesson.id, question, ok);
    void encourageAnswer(ok, { fallbackSound: true });
  };

  const handleNext = () => {
    if (currentIdx < questions.length - 1) {
      loadQuestionState(currentIdx + 1);
    } else {
      setFinished(true);
      setBurst(true);
      void encourageEvent('complete', { fallbackSound: true, maxWaitMs: 2800 });
    }
  };

  const handleRestart = () => {
    resetStreak();
    setScore(0);
    setXpEarned(0);
    setMissedIds([]);
    setFinished(false);
    loadQuestionState(0);
  };

  if (finished) {
    const pct = Math.round((score / questions.length) * 100);
    const stars = pct >= 85 ? 3 : pct >= 55 ? 2 : 1;
    const missedQuestions = questions.filter((q) => missedIds.includes(q.id));

    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-y-auto no-scrollbar p-1">
        <ConfettiBurst active={burst} />
        <div className={`my-auto mx-auto w-full max-w-lg rounded-3xl p-[2.5px] bg-gradient-to-br ${theme.borderGradient} shadow-xl`}>
          <div className="rounded-[22px] bg-white dark:bg-slate-900 p-5 sm:p-6 text-center space-y-4">
            <div className="flex items-center justify-center gap-1.5">
              {[1, 2, 3].map((s) => (
                <Star
                  key={s}
                  className={`w-8 h-8 ${
                    s <= stars ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-700'
                  }`}
                />
              ))}
            </div>

            <div>
              <h3 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
                {pct >= 75 ? 'أداء رائع يا بطل!' : 'محاولة طيبة! واصل التقدم'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                الإجابات الصحيحة: {score} من {questions.length} ({pct}%) · +{xpEarned} نقطة خبرة
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-right text-xs">
              <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3">
                <p className="font-extrabold text-emerald-700 dark:text-emerald-300 mb-1">نقاط القوة</p>
                <p className="text-slate-700 dark:text-slate-200">
                  {score > 0
                    ? `أتقنت ${score} ${score === 1 ? 'سؤالاً' : 'أسئلة'} من محاور الدرس.`
                    : 'تعرّفت على نمط الأسئلة المطلوبة.'}
                </p>
              </div>
              <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3">
                <p className="font-extrabold text-amber-700 dark:text-amber-300 mb-1">تحتاج تقوية</p>
                <p className="text-slate-700 dark:text-slate-200">
                  {missedQuestions.length > 0
                    ? `${missedQuestions.length} أسئلة حُفظت للمراجعة الفورية.`
                    : 'لا توجد أخطاء! استيعابك ممتاز.'}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              {missedQuestions.length > 0 && (
                <button
                  type="button"
                  onClick={onReviewMistakes}
                  className="flex-1 py-3 px-4 rounded-2xl bg-amber-500 text-white font-extrabold text-sm hover:bg-amber-600 min-h-[48px]"
                >
                  راجع أخطائي ({missedQuestions.length})
                </button>
              )}
              <button
                type="button"
                onClick={handleRestart}
                className={`flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-gradient-to-l ${theme.gradientBar} text-white font-extrabold text-sm min-h-[48px]`}
              >
                <RotateCcw className="w-4 h-4" />
                <span>إعادة الاختبار</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const moveOrderItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= orderList.length) return;
    const copy = [...orderList];
    const tmp = copy[idx];
    copy[idx] = copy[target];
    copy[target] = tmp;
    setOrderList(copy);
  };

  const typeLabel: Record<QuizQuestion['type'], string> = {
    mcq: 'اختيار من متعدد',
    tf: 'صحيح أم خطأ',
    fill: 'ملء الفراغ',
    order: 'رتّب العناصر',
    match: 'المطابقة',
  };

  const canSubmit =
    question.type === 'fill'
      ? fillValue.trim().length > 0
      : question.type === 'order'
        ? orderList.length > 0
        : question.type === 'match'
          ? Object.keys(matchedMap).length === (question.matchPairs?.length ?? 0)
          : false;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
      <ConfettiBurst active={burst} />

      {/* Upper Zone: Question Card (35–42%) */}
      <div className={`flex-[40] min-h-0 rounded-3xl p-[2.5px] bg-gradient-to-br ${theme.borderGradient} shadow-md flex flex-col`}>
        <div className="w-full h-full rounded-[22px] bg-white dark:bg-slate-900 p-4 sm:p-6 flex flex-col overflow-y-auto no-scrollbar">
          <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold text-slate-500 dark:text-slate-400 shrink-0 mb-2 tabular-nums">
            <span className={`px-2.5 py-0.5 rounded-lg ${theme.badgeBg}`}>
              سؤال {currentIdx + 1}/{questions.length} · {typeLabel[question.type]}
            </span>
            <span className="text-emerald-600 dark:text-emerald-400">+{xpEarned} ن</span>
          </div>

          <div className="my-auto text-center">
            <h3 className={`${getAdaptiveTextClass(question.question)} text-slate-900 dark:text-white`}>
              <MathText text={question.question} />
            </h3>
          </div>
        </div>
      </div>

      {/* Lower Zone: Options / Interaction Arena (58–60%, fixed in thumb reach) */}
      <div className="flex-[60] min-h-0 flex flex-col justify-end overflow-y-auto no-scrollbar pb-1">
        {(question.type === 'mcq' || question.type === 'tf') && (
          <div
            className={`grid gap-2.5 my-auto ${
              question.type === 'tf' ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'
            }`}
          >
            {(question.options ?? ['صحيح', 'خطأ']).map((opt, i) => {
              const palette = OPTION_PALETTES[i % OPTION_PALETTES.length];
              const isChosen = selectedOption === opt;
              let cardClass = palette.idle;
              if (submitted) {
                if (opt.trim() === question.correctAnswer.trim()) {
                  cardClass =
                    'bg-emerald-500 border-emerald-600 text-white shadow-md';
                } else if (isChosen && !isCorrect) {
                  cardClass = 'bg-rose-500 border-rose-600 text-white';
                } else {
                  cardClass = 'opacity-50 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800';
                }
              }

              return (
                <button
                  key={opt}
                  type="button"
                  disabled={submitted}
                  onClick={() => {
                    setSelectedOption(opt);
                    evaluateAnswer(opt);
                  }}
                  className={`flex items-center gap-2.5 p-3 sm:p-4 rounded-2xl border-2 text-right font-bold text-xs sm:text-sm min-h-[54px] transition-all active:scale-[0.98] ${cardClass}`}
                >
                  <span
                    className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs font-extrabold shrink-0 ${
                      submitted ? 'bg-black/15 text-white' : palette.badge
                    }`}
                  >
                    {palette.letter}
                  </span>
                  <span className="flex-1 leading-snug">
                    <MathText text={opt} />
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {question.type === 'fill' && (
          <div className="my-auto space-y-3">
            <input
              type="text"
              disabled={submitted}
              value={fillValue}
              onChange={(e) => setFillValue(e.target.value)}
              placeholder="اكتب إجابتك هنا..."
              className="w-full rounded-2xl border-2 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3.5 text-base font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            {!submitted && (
              <button
                type="button"
                disabled={!canSubmit}
                onClick={() => evaluateAnswer()}
                className={`w-full py-3.5 rounded-2xl bg-gradient-to-l ${theme.gradientBar} text-white font-extrabold text-sm disabled:opacity-40 min-h-[50px]`}
              >
                تحقق من الإجابة
              </button>
            )}
          </div>
        )}

        {question.type === 'order' && (
          <div className="my-auto space-y-2">
            {orderList.map((item, idx) => (
              <div
                key={item}
                className="flex items-center justify-between gap-2 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-extrabold shrink-0 ${theme.badgeBg}`}>
                    {idx + 1}
                  </span>
                  <span className="text-xs sm:text-sm font-bold truncate">
                    <MathText text={item} />
                  </span>
                </div>
                {!submitted && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => moveOrderItem(idx, -1)}
                      disabled={idx === 0}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-30 min-h-[34px] min-w-[34px] flex items-center justify-center"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveOrderItem(idx, 1)}
                      disabled={idx === orderList.length - 1}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-30 min-h-[34px] min-w-[34px] flex items-center justify-center"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
            {!submitted && (
              <button
                type="button"
                onClick={() => evaluateAnswer()}
                className={`w-full py-3 rounded-2xl bg-gradient-to-l ${theme.gradientBar} text-white font-extrabold text-sm min-h-[48px]`}
              >
                تحقق من الترتيب
              </button>
            )}
          </div>
        )}

        {question.type === 'match' && question.matchPairs && (
          <div className="my-auto space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1.5">
                {question.matchPairs.map((pair) => {
                  const picked = matchLeftPicked === pair.left;
                  const paired = matchedMap[pair.left];
                  return (
                    <button
                      key={pair.left}
                      type="button"
                      disabled={submitted}
                      onClick={() => setMatchLeftPicked(pair.left)}
                      className={`w-full p-2.5 rounded-xl border text-right text-xs font-bold min-h-[44px] ${
                        picked
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                      }`}
                    >
                      <p className="truncate"><MathText text={pair.left} /></p>
                      {paired && (
                        <p className="text-[10px] text-emerald-600 dark:text-emerald-300 truncate">
                          ← {paired}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="space-y-1.5">
                {shuffledMatchRights.map((rightVal) => (
                  <button
                    key={rightVal}
                    type="button"
                    disabled={submitted || !matchLeftPicked}
                    onClick={() => {
                      if (!matchLeftPicked) return;
                      setMatchedMap((prev) => ({ ...prev, [matchLeftPicked]: rightVal }));
                      setMatchLeftPicked(null);
                    }}
                    className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500 disabled:opacity-60 text-xs font-bold min-h-[44px]"
                  >
                    <MathText text={rightVal} />
                  </button>
                ))}
              </div>
            </div>
            {!submitted && (
              <button
                type="button"
                disabled={!canSubmit}
                onClick={() => evaluateAnswer()}
                className={`w-full py-3 rounded-2xl bg-gradient-to-l ${theme.gradientBar} text-white font-extrabold text-sm disabled:opacity-40 min-h-[48px]`}
              >
                تحقق من المطابقة
              </button>
            )}
          </div>
        )}
      </div>

      <FeedbackBottomSheet
        open={submitted}
        isCorrect={isCorrect}
        correctAnswer={question.correctAnswer.replace(/\|\|/g, ' ← ')}
        explanation={question.explanation}
        nextLabel={currentIdx < questions.length - 1 ? 'السؤال التالي' : 'عرض النتيجة'}
        onNext={handleNext}
        onReviewLesson={
          !isCorrect && onReviewLessonCard
            ? () => {
                const idx =
                  typeof question.cardHint === 'number'
                    ? question.cardHint
                    : findRelevantCardIndex(lesson, profile.level, question.question);
                onReviewLessonCard(idx);
              }
            : undefined
        }
        reviewLessonLabel="راجع الدرس"
      />
    </div>
  );
};

/* ============================================================================
 * 3. Feynman ("اشرحه بكلماتك" + Bottom Sheet Evaluation)
 * ==========================================================================*/
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const FeynmanTheater: React.FC<{
  profile: StudentProfile;
  subject: CurriculumSubject;
  lesson: CurriculumLesson;
  theme: SubjectThemeConfig;
}> = ({ profile, subject, lesson, theme }) => {
  const { addXp, unlockBadge } = useAppStore();
  const orchestrator = useAiOrchestrator();
  const [explanation, setExplanation] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<FeynmanResult | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [error, setError] = useState('');
  const [needsSettings, setNeedsSettings] = useState(false);
  const [listening, setListening] = useState(false);

  const speechCtor =
    typeof window !== 'undefined'
      ? ((window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike })
          .SpeechRecognition ||
          (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike })
            .webkitSpeechRecognition)
      : undefined;

  const toggleVoice = () => {
    if (!speechCtor) {
      setError('التسجيل الصوتي غير مدعوم في هذا المتصفح، يمكنك الكتابة مباشرة.');
      return;
    }
    if (listening) {
      setListening(false);
      return;
    }
    AIOrchestrator.stopAllSpeech();
    setError('');
    setNeedsSettings(false);
    const rec = new speechCtor();
    rec.lang = subject.language === 'fr' ? 'fr-FR' : subject.language === 'en' ? 'en-US' : 'ar-DZ';
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const t = ev.results?.[0]?.[0]?.transcript || '';
      if (t) setExplanation((prev) => (prev ? `${prev} ${t}` : t));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (explanation.trim().length < 8 || loading) {
      setError('اكتب شرحك في جملتين واضحتين على الأقل ليتمكن المعلم من تقييمه.');
      return;
    }
    setError('');
    setNeedsSettings(false);
    setLoading(true);
    try {
      const res = await AIOrchestrator.evaluateFeynman({
        channelKey: 'theater_feynman',
        studentName: profile.name,
        level: profile.level,
        grade: profile.grade,
        lessonTitle: lesson.title,
        lessonSummary: lesson.summary,
        studentExplanation: explanation,
        lesson,
      });
      setResult(res);
      setSheetOpen(true);
      addXp(25, subject.id, 3);
      unlockBadge('feynman_pro');
    } catch (err) {
      if (!AIOrchestrator.isStaleOrCancelledError(err)) {
        setError(err instanceof Error ? err.message : 'تعذر تقييم الشرح حالياً.');
        setNeedsSettings(AIOrchestrator.needsSettingsFromError(err));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden">
      {/* Top Prompt */}
      <div className="shrink-0 rounded-2xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
        <strong className={theme.accentText}>اشرحه بكلماتك: </strong>
        تخيّل أنك تشرح «{lesson.title}» لصديقك بأسلوبك الخاص دون النظر للملخص.
      </div>

      {/* Middle Flexible Textarea */}
      <div className="flex-1 min-h-0 flex flex-col">
        <textarea
          value={explanation}
          onChange={(e) => setExplanation(e.target.value)}
          placeholder="اكتب شرحك هنا بكلمات بسيطة وواضحة..."
          className="flex-1 w-full rounded-3xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 text-sm sm:text-base leading-relaxed resize-none focus:outline-none focus:border-emerald-500"
        />
        {orchestrator.activeSource === 'none' && !error && (
          <div className="shrink-0 mt-1.5">
            <OnlineUnavailableNotice />
          </div>
        )}
        {error && (
          needsSettings ? (
            <div className="shrink-0 mt-1.5">
              <OnlineUnavailableNotice message={error} />
            </div>
          ) : (
            <p className="shrink-0 mt-1.5 text-xs font-bold text-rose-600 dark:text-rose-400 px-1">
              {error}
            </p>
          )
        )}
      </div>

      {/* Pinned Bottom Controls */}
      <div className="shrink-0 flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={toggleVoice}
          className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-3 rounded-2xl border-2 text-xs font-extrabold min-h-[50px] shrink-0 ${
            listening
              ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
          }`}
        >
          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          <span>{listening ? 'إيقاف' : 'صوت'}</span>
        </button>

        {result && !sheetOpen && (
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="px-3.5 py-3 rounded-2xl border border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-200 text-xs font-extrabold min-h-[50px] shrink-0 tabular-nums"
          >
            النتيجة ({result.score}%)
          </button>
        )}

        <button
          type="submit"
          disabled={loading || explanation.trim().length < 8}
          className={`flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-gradient-to-l ${theme.gradientBar} text-white font-extrabold text-sm disabled:opacity-40 min-h-[50px] shadow-md`}
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <span>{loading ? 'جاري التقييم...' : 'قيّم شرحي الآن'}</span>
        </button>
      </div>

      {/* Evaluation Bottom Sheet */}
      <AnimatePresence>
        {sheetOpen && result && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end justify-center p-2 sm:p-4"
            onClick={() => setSheetOpen(false)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl max-h-[78dvh] rounded-3xl bg-white dark:bg-slate-900 border-2 border-emerald-400 p-5 shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
                <div className="flex items-center gap-2">
                  <span className="px-3 py-1 rounded-xl bg-emerald-600 text-white text-sm font-extrabold tabular-nums">
                    {result.score}%
                  </span>
                  <h4 className="font-display font-extrabold text-base text-slate-900 dark:text-white">
                    تقييم فهمك للدرس
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto py-3 space-y-3 text-sm">
                <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                  <MathText text={result.feedback} />
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 p-3.5">
                    <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 mb-1.5">
                      نقاط أتقنتها
                    </p>
                    <ul className="list-disc list-inside space-y-1 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                      {result.strengths.map((s, idx) => (
                        <li key={idx}><MathText text={s} /></li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 p-3.5">
                    <p className="text-xs font-extrabold text-amber-700 dark:text-amber-300 mb-1.5">
                      نقاط تحتاج تعزيزاً
                    </p>
                    <ul className="list-disc list-inside space-y-1 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                      {result.missingPoints.length ? (
                        result.missingPoints.map((m, idx) => (
                          <li key={idx}><MathText text={m} /></li>
                        ))
                      ) : (
                        <li>شرحك شامل لجميع الأفكار الرئيسية!</li>
                      )}
                    </ul>
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </form>
  );
};

/* ============================================================================
 * 4. Lesson Mistakes Theater ("مراجعة الأخطاء")
 * ==========================================================================*/
const LessonMistakesTheater: React.FC<{
  profile: StudentProfile;
  subjectId: string;
  lesson: CurriculumLesson;
  theme: SubjectThemeConfig;
  onGoToQuiz: () => void;
  onReviewLessonCard?: (cardIndex: number) => void;
}> = ({ profile, subjectId, lesson, theme, onGoToQuiz, onReviewLessonCard }) => {
  const lessonId = lesson.id;
  const progress = useActiveProgress();
  const clearMistake = useAppStore((s) => s.clearMistake);

  const items = useMemo(() => {
    const all = Object.values(progress.mistakes);
    const forLesson = all.filter((m) => m.lessonId === lessonId);
    return forLesson.length ? forLesson : all.filter((m) => m.subjectId === subjectId);
  }, [progress.mistakes, lessonId, subjectId]);

  const [idx, setIdx] = useState(0);
  const [selected, setSelected] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [ok, setOk] = useState(false);

  if (!items.length) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-3">
        <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-center space-y-3">
          <ThumbsUp className="w-10 h-10 text-emerald-500 mx-auto" />
          <h3 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
            سجلّك نظيف من الأخطاء!
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            لا توجد أسئلة خاطئة محفوظة لهذا الدرس. جرّب الاختبار السريع لاختبار جاهزيتك.
          </p>
          <button
            type="button"
            onClick={onGoToQuiz}
            className={`px-5 py-3 rounded-2xl bg-gradient-to-l ${theme.gradientBar} text-white text-xs sm:text-sm font-extrabold min-h-[44px]`}
          >
            ابدأ الاختبار السريع
          </button>
        </div>
      </div>
    );
  }

  const safeIdx = Math.min(idx, items.length - 1);
  const rec = items[safeIdx];
  const q = rec.question;

  const handleAnswer = (ans: string) => {
    if (submitted) return;
    setSelected(ans);
    const correct = ans.trim() === q.correctAnswer.trim();
    setOk(correct);
    setSubmitted(true);
  };

  const handleNext = () => {
    if (ok) {
      clearMistake(rec.questionId);
      setIdx(0);
    } else {
      setIdx((i) => (i + 1 < items.length ? i + 1 : 0));
    }
    setSelected('');
    setSubmitted(false);
    setOk(false);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
      <div className={`flex-[40] min-h-0 rounded-3xl p-[2.5px] bg-gradient-to-br ${theme.borderGradient} shadow-md`}>
        <div className="w-full h-full rounded-[22px] bg-white dark:bg-slate-900 p-4 sm:p-6 flex flex-col overflow-y-auto no-scrollbar">
          <div className="flex items-center justify-between text-[11px] font-extrabold text-amber-600 dark:text-amber-300 shrink-0 mb-2 tabular-nums">
            <span>خطأ متبقي ({safeIdx + 1}/{items.length})</span>
            <span>أخطأت فيه {rec.wrongCount}×</span>
          </div>
          <div className="my-auto text-center">
            <h3 className={`${getAdaptiveTextClass(q.question)} text-slate-900 dark:text-white`}>
              <MathText text={q.question} />
            </h3>
          </div>
        </div>
      </div>

      <div className="flex-[60] min-h-0 flex flex-col justify-end overflow-y-auto no-scrollbar pb-1">
        {(q.options?.length || q.type === 'tf') ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 my-auto">
            {(q.options ?? ['صحيح', 'خطأ']).map((opt, i) => {
              const palette = OPTION_PALETTES[i % OPTION_PALETTES.length];
              const isChosen = selected === opt;
              let cls = palette.idle;
              if (submitted) {
                if (opt.trim() === q.correctAnswer.trim()) cls = 'bg-emerald-500 border-emerald-600 text-white';
                else if (isChosen) cls = 'bg-rose-500 border-rose-600 text-white';
              }
              return (
                <button
                  key={opt}
                  type="button"
                  disabled={submitted}
                  onClick={() => handleAnswer(opt)}
                  className={`flex items-center gap-2.5 p-3 rounded-2xl border-2 text-right font-bold text-xs sm:text-sm min-h-[52px] ${cls}`}
                >
                  <span className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs font-extrabold shrink-0 ${submitted ? 'bg-black/15 text-white' : palette.badge}`}>
                    {palette.letter}
                  </span>
                  <span className="flex-1"><MathText text={opt} /></span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="my-auto space-y-3 text-center">
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-4">
              <p className="text-xs font-bold text-slate-400 mb-1">الإجابة الصحيحة:</p>
              <p className="text-base font-extrabold text-emerald-700 dark:text-emerald-300">
                <MathText text={q.correctAnswer.replace(/\|\|/g, ' ← ')} />
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-2">{q.explanation}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                clearMistake(rec.questionId);
                setIdx(0);
              }}
              className="w-full py-3 rounded-2xl bg-emerald-600 text-white font-extrabold text-sm min-h-[48px]"
            >
              أتقنتها! أزلها من قائمة الأخطاء (+15 ن)
            </button>
          </div>
        )}
      </div>

      <FeedbackBottomSheet
        open={submitted}
        isCorrect={ok}
        correctAnswer={q.correctAnswer.replace(/\|\|/g, ' ← ')}
        explanation={q.explanation}
        nextLabel={ok ? 'إزالة من الأخطاء والمتابعة' : 'فهمت، التالي'}
        onNext={handleNext}
        onReviewLesson={
          !ok && onReviewLessonCard
            ? () => {
                const targetIdx =
                  typeof rec.cardHint === 'number'
                    ? rec.cardHint
                    : findRelevantCardIndex(lesson, profile.level, q.question);
                onReviewLessonCard(targetIdx);
              }
            : undefined
        }
        reviewLessonLabel="راجع الدرس"
      />
    </div>
  );
};

/* ============================================================================
 * 5. Socratic Tutor Theater (Pinned Chat Bar + Internal Scroll Only)
 * ==========================================================================*/
const TutorTheater: React.FC<{
  profile: StudentProfile;
  subject: CurriculumSubject;
  lesson: CurriculumLesson;
  theme: SubjectThemeConfig;
}> = ({ profile, subject, lesson, theme }) => {
  const addXp = useAppStore((s) => s.addXp);
  const orchestrator = useAiOrchestrator();
  const [messages, setMessages] = useState<TutorMessage[]>([
    {
      role: 'assistant',
      content: `أهلاً ${profile.name}! أنا معلمك الذكي لدرس «${lesson.title}». اسألني عن أي فكرة وسأساعدك خطوة بخطوة.`,
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [needsSettings, setNeedsSettings] = useState(false);

  const lessonText = [
    lesson.explanation.intro,
    ...lesson.explanation.sections.map((s) => `${s.heading}: ${s.body}`),
    lesson.timeline?.length
      ? `التواريخ والأحداث:\n${lesson.timeline.map((t) => `- ${t.date}: ${t.event} (${t.significance})`).join('\n')}`
      : '',
    lesson.keyTerms?.length
      ? `المصطلحات:\n${lesson.keyTerms.map((k) => `- ${k.term}: ${k.definition}`).join('\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const nextMessages: TutorMessage[] = [...messages, { role: 'user', content: trimmed }];
    setMessages(nextMessages);
    setInput('');
    setError('');
    setNeedsSettings(false);
    setLoading(true);
    try {
      const reply = await AIOrchestrator.askSocraticTutor({
        channelKey: 'theater_tutor',
        studentName: profile.name,
        level: profile.level,
        grade: profile.grade,
        stream: profile.stream,
        subjectName: subject.name,
        lessonTitle: lesson.title,
        lessonSummary: lesson.summary,
        lessonExplanation: lessonText,
        strictBookOnly: lesson.strictBookOnly,
        sourcePage: lesson.sourcePage,
        lesson,
        messages: nextMessages,
      });
      setMessages([...nextMessages, { role: 'assistant', content: reply }]);
      addXp(10, subject.id, 1);
    } catch (err) {
      if (!AIOrchestrator.isStaleOrCancelledError(err)) {
        setError(err instanceof Error ? err.message : 'تعذر الاتصال بالمعلم الذكي.');
        setNeedsSettings(AIOrchestrator.needsSettingsFromError(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const quickPrompts = [
    'لخّص لي الفكرة الأهم',
    'أعطني سؤالاً تدريبياً',
    'ما الخطأ الشائع في هذا الدرس؟',
  ];

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
      {/* Compact Quick Prompts */}
      <div className="shrink-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5 min-w-max">
          {quickPrompts.map((p) => (
            <button
              key={p}
              type="button"
              disabled={loading}
              onClick={() => sendMessage(p)}
              className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-emerald-500 min-h-[34px] whitespace-nowrap"
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Chat History ONLY */}
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar rounded-3xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
        {orchestrator.activeSource === 'none' && !error && <OnlineUnavailableNotice />}
        {messages.map((m, idx) => (
          <div key={idx} className={`flex ${m.role === 'user' ? 'justify-start' : 'justify-end'}`}>
            <div
              className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-line ${
                m.role === 'user'
                  ? `bg-gradient-to-l ${theme.gradientBar} text-white font-semibold`
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
              }`}
            >
              <MathText text={m.content} />
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-end">
            <div className="inline-flex items-center gap-2 rounded-2xl bg-slate-100 dark:bg-slate-800 px-3.5 py-2.5 text-xs text-slate-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
              <span>المعلم يكتب...</span>
            </div>
          </div>
        )}
        {error && (
          needsSettings ? (
            <OnlineUnavailableNotice message={error} />
          ) : (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-600">
              {error}
            </div>
          )
        )}
      </div>

      {/* Pinned Input Bar at Bottom */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="shrink-0 flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="اكتب سؤالك للمعلم الذكي..."
          className="flex-1 rounded-2xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm focus:outline-none focus:border-emerald-500 min-h-[48px]"
        />
        <button
          type="submit"
          disabled={!input.trim() || loading}
          aria-label="إرسال"
          className={`w-12 h-12 rounded-2xl bg-gradient-to-l ${theme.gradientBar} text-white flex items-center justify-center disabled:opacity-40 shrink-0 shadow-md`}
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};

/* ============================================================================
 * 6. Night Before Exam Rapid Cards ("ليلة الامتحان" with 30s Timer per Card)
 * ==========================================================================*/
interface RapidCard {
  badge: string;
  title: string;
  content: string;
  tip?: string;
}

const NightBeforeExamTheater: React.FC<{
  lesson: CurriculumLesson;
  theme: SubjectThemeConfig;
  onSpeechTextChange?: (text: string) => void;
}> = ({ lesson, theme, onSpeechTextChange }) => {
  const rapidCards = useMemo<RapidCard[]>(() => {
    const list: RapidCard[] = [];
    lesson.summary.forEach((point, i) => {
      list.push({
        badge: 'نقطة ذهبية للامتحان',
        title: `فكرة مركّزة ${i + 1}`,
        content: point,
      });
    });
    lesson.mnemonics.forEach((m) => {
      list.push({
        badge: 'حيلة حفظ سريعة',
        title: m.title,
        content: m.content,
        tip: m.tip,
      });
    });
    lesson.timeline?.slice(0, 4).forEach((t) => {
      list.push({
        badge: 'تاريخ مهم',
        title: t.date,
        content: `${t.event} — ${t.significance}`,
      });
    });
    if (!list.length && lesson.objectives.length) {
      lesson.objectives.forEach((o, i) => {
        list.push({
          badge: 'هدف أساسي',
          title: `هدف ${i + 1}`,
          content: o,
        });
      });
    }
    return list;
  }, [lesson]);

  const [idx, setIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [paused, setPaused] = useState(false);

  const safeIdx = Math.min(idx, Math.max(0, rapidCards.length - 1));
  const current = rapidCards[safeIdx];

  useEffect(() => {
    if (current) onSpeechTextChange?.(`${current.title}. ${current.content}`);
  }, [current, onSpeechTextChange]);

  useEffect(() => {
    setSecondsLeft(30);
  }, [safeIdx]);

  useEffect(() => {
    if (paused || !rapidCards.length) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          if (safeIdx < rapidCards.length - 1) {
            setIdx((i) => i + 1);
            return 30;
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [paused, safeIdx, rapidCards.length]);

  if (!current) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-4">
        <p className="text-sm font-bold text-slate-500">لا تتوفر نقاط مراجعة سريعة لهذا الدرس.</p>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col justify-between gap-2.5 overflow-hidden">
      {/* Countdown Strip */}
      <div className="shrink-0 flex items-center justify-between gap-2 bg-indigo-950 text-white rounded-2xl px-3.5 py-2">
        <div className="flex items-center gap-2 text-xs font-extrabold tabular-nums">
          <Clock className={`w-4 h-4 ${secondsLeft <= 7 ? 'text-rose-400 animate-pulse' : 'text-amber-300'}`} />
          <span>مؤقت البطاقة: {secondsLeft} ث</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold text-indigo-200 tabular-nums">
            {safeIdx + 1} / {rapidCards.length}
          </span>
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center hover:bg-white/25"
            aria-label={paused ? 'استئناف' : 'إيقاف مؤقت'}
          >
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Main Rapid Card */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className={`flex-1 min-h-0 rounded-3xl p-[2.5px] bg-gradient-to-br ${theme.borderGradient} shadow-lg flex flex-col`}>
          <div className="w-full h-full rounded-[22px] bg-white dark:bg-slate-900 p-5 sm:p-7 flex flex-col overflow-y-auto no-scrollbar">
            <div className="my-auto text-center space-y-3">
              <span className="inline-block px-3 py-1 rounded-xl bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-200 text-xs font-extrabold">
                {current.badge}
              </span>
              <h3 className="font-display text-lg sm:text-2xl font-extrabold text-slate-900 dark:text-white">
                <MathText text={current.title} />
              </h3>
              <div className={`${getAdaptiveTextClass(current.content)} text-slate-800 dark:text-slate-100`}>
                <HighlightedText text={current.content} keyTerms={lesson.keyTerms} />
              </div>
              {current.tip && (
                <p className="text-xs font-bold text-amber-700 dark:text-amber-300 pt-2">
                  تلميح: <MathText text={current.tip} />
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Prev/Next Controls */}
      <div className="shrink-0 flex items-center justify-between gap-3 pt-1">
        <button
          type="button"
          disabled={safeIdx === 0}
          onClick={() => setIdx((i) => Math.max(0, i - 1))}
          className="px-5 py-3 rounded-2xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-extrabold disabled:opacity-35 min-h-[50px]"
        >
          السابق
        </button>

        <div className="flex items-center gap-1 overflow-hidden">
          {rapidCards.slice(0, 8).map((_, i) => (
            <span
              key={i}
              className={`h-2 rounded-full transition-all ${
                i === safeIdx ? 'w-5 bg-indigo-600' : 'w-2 bg-slate-300 dark:bg-slate-700'
              }`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() =>
            safeIdx < rapidCards.length - 1 ? setIdx((i) => i + 1) : setIdx(0)
          }
          className={`px-5 py-3 rounded-2xl bg-gradient-to-l ${theme.gradientBar} text-white text-xs sm:text-sm font-extrabold min-h-[50px] shadow-md`}
        >
          {safeIdx < rapidCards.length - 1 ? 'التالي' : 'إعادة'}
        </button>
      </div>
    </div>
  );
};

/* ============================================================================
 * Unified ReviewTheater Shell Export
 * ==========================================================================*/
export const ReviewTheater: React.FC<ReviewTheaterProps> = ({
  profile,
  subject,
  lesson,
  theme,
  activeMode,
  onChangeMode,
  onOpenGlobalMistakes,
  onSpeechTextChange,
  onReviewLessonCard,
  onPlayGamesForLesson,
}) => {
  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden">
      {/* Horizontal Review Mode Switcher Bar */}
      <div className="shrink-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5 min-w-max py-0.5">
          {REVIEW_MODES.map((m) => {
            const Icon = m.icon;
            const active = activeMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeMode(m.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl border text-xs font-extrabold whitespace-nowrap shrink-0 transition-all min-h-[40px] ${
                  active
                    ? `bg-gradient-to-l ${theme.gradientBar} text-white border-transparent shadow-sm`
                    : 'bg-white/90 dark:bg-slate-900/90 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{m.label}</span>
              </button>
            );
          })}
          {onPlayGamesForLesson && (
            <button
              type="button"
              onClick={onPlayGamesForLesson}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-200 text-xs font-extrabold whitespace-nowrap shrink-0 min-h-[40px] hover:bg-indigo-100"
            >
              <Gamepad2 className="w-3.5 h-3.5 shrink-0" />
              <span>ألعاب هذا الدرس</span>
            </button>
          )}
        </div>
      </div>

      {/* Active Review Arena */}
      {activeMode === 'flashcards' && (
        <FlashcardsTheater
          lesson={lesson}
          theme={theme}
          onSpeechTextChange={onSpeechTextChange}
        />
      )}

      {activeMode === 'quiz' && (
        <QuizTheater
          profile={profile}
          subjectId={subject.id}
          lesson={lesson}
          theme={theme}
          onReviewMistakes={() => {
            const hasLessonMistakes = Object.values(
              useAppStore.getState().progressByProfile[profile.id]?.mistakes ?? {}
            ).some((m) => m.lessonId === lesson.id || m.subjectId === subject.id);
            if (hasLessonMistakes) {
              onChangeMode('mistakes');
            } else {
              onOpenGlobalMistakes();
            }
          }}
          onSpeechTextChange={onSpeechTextChange}
          onReviewLessonCard={onReviewLessonCard}
        />
      )}

      {activeMode === 'feynman' && (
        <FeynmanTheater
          profile={profile}
          subject={subject}
          lesson={lesson}
          theme={theme}
        />
      )}

      {activeMode === 'mistakes' && (
        <LessonMistakesTheater
          profile={profile}
          subjectId={subject.id}
          lesson={lesson}
          theme={theme}
          onGoToQuiz={() => onChangeMode('quiz')}
          onReviewLessonCard={onReviewLessonCard}
        />
      )}

      {activeMode === 'tutor' && (
        <TutorTheater
          profile={profile}
          subject={subject}
          lesson={lesson}
          theme={theme}
        />
      )}

      {activeMode === 'night_before_exam' && (
        <NightBeforeExamTheater
          lesson={lesson}
          theme={theme}
          onSpeechTextChange={onSpeechTextChange}
        />
      )}
    </div>
  );
};
