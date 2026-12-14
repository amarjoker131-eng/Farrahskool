import React, { useMemo, useState } from 'react';
import { CheckCircle2, Eye, HelpCircle, Sparkles, XCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { WhoAmIQuestion } from '../../services/memoryGameGenerator';
import { playGameSound } from '../../services/gameSound';
import { useVoiceEncouragement } from '../../hooks/useVoiceEncouragement';
import type { GameDifficulty } from '../../types/curriculum';
import type { GameRoundOutcome, RoundMistakeDetail } from './types';
import {
  ConfettiBurst,
  FeedbackBottomSheet,
  GameStageShell,
  OPTION_PALETTES,
  resolveSubjectTheme,
} from './GameStageShell';

interface WhoAmIGameProps {
  questions: WhoAmIQuestion[];
  difficulty: GameDifficulty;
  muted: boolean;
  onToggleMute: () => void;
  onExit: () => void;
  onFinish: (outcome: GameRoundOutcome) => void;
  onReviewLesson?: (subjectId: string, lessonId: string, hintText?: string) => void;
}

export const WhoAmIGame: React.FC<WhoAmIGameProps> = ({
  questions,
  difficulty,
  muted,
  onToggleMute,
  onExit,
  onFinish,
  onReviewLesson,
}) => {
  const [qIdx, setQIdx] = useState(0);
  const [revealedHints, setRevealedHints] = useState(1);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const [hearts, setHearts] = useState(3);
  const [correctCount, setCorrectCount] = useState(0);
  const [celebrate, setCelebrate] = useState(false);
  const [mistakes, setMistakes] = useState<RoundMistakeDetail[]>([]);
  const { encourageAnswer, encourageEvent } = useVoiceEncouragement();

  const current = questions[qIdx];

  const visibleOptions = useMemo(() => {
    if (!current) return [];
    if (current.options.length <= 4) return current.options;
    const distractors = current.options.filter((o) => o !== current.answer).slice(0, 3);
    const ansIdx = (qIdx + current.answer.length) % 4;
    const merged = [...distractors];
    merged.splice(ansIdx, 0, current.answer);
    return merged;
  }, [current, qIdx]);

  if (!current) return null;

  const theme = resolveSubjectTheme(current.subjectId, current.subjectName);
  const pointsIfSolvedNow = revealedHints === 1 ? 30 : revealedHints === 2 ? 20 : 10;
  const isAnswered = selectedOption !== null;
  const isCorrect = isAnswered && selectedOption === current.answer;
  const isWrong = isAnswered && selectedOption !== current.answer;

  const handleRevealNextHint = () => {
    if (isAnswered || revealedHints >= 3) return;
    setRevealedHints((h) => Math.min(3, h + 1));
    playGameSound('flip', muted);
  };

  const handleSelect = (opt: string) => {
    if (isAnswered) return;
    setSelectedOption(opt);

    if (opt === current.answer) {
      playGameSound('correct', muted);
      setScore((s) => s + pointsIfSolvedNow);
      setCorrectCount((c) => c + 1);
      setCelebrate(true);
      window.setTimeout(() => setCelebrate(false), 700);
      void encourageAnswer(true, { gameMuted: muted });
    } else {
      playGameSound('wrong', muted);
      setHearts((h) => Math.max(0, h - 1));
      setMistakes((prev) => [
        ...prev,
        {
          id: current.id,
          gameType: 'who_am_i',
          subjectId: current.subjectId,
          subjectName: current.subjectName,
          lessonId: current.lessonId,
          lessonTitle: current.lessonTitle,
          sourcePage: current.sourcePage,
          prompt: `من أنا؟ (${current.hints[1]})`,
          userAnswer: opt,
          correctAnswer: current.answer,
          explanation: current.explanation,
        },
      ]);
      void encourageAnswer(false, { gameMuted: muted });
    }
  };

  const handleNext = async () => {
    if (qIdx < questions.length - 1) {
      setQIdx((i) => i + 1);
      setRevealedHints(1);
      setSelectedOption(null);
      return;
    }

    playGameSound('victory', muted);
    await encourageEvent('complete', { gameMuted: muted, maxWaitMs: 1450 });
    onFinish({
      gameType: 'who_am_i',
      difficulty,
      score,
      maxScore: questions.length * 30,
      correctCount,
      totalCount: questions.length,
      xpEarned: Math.max(12, Math.round(score / 2) + correctCount * 4),
      subjectId: questions[0]?.subjectId,
      lessonIds: Array.from(new Set(questions.map((q) => q.lessonId))),
      mistakes,
    });
  };

  return (
    <GameStageShell
      theme={theme}
      currentStep={qIdx + 1}
      totalSteps={questions.length}
      progressLabel={`لغز ${qIdx + 1}/${questions.length} · ${current.categoryLabel}`}
      score={score}
      hearts={hearts}
      muted={muted}
      onToggleMute={onToggleMute}
      onExit={onExit}
    >
      <ConfettiBurst active={celebrate} />

      <AnimatePresence mode="wait">
        <motion.div
          key={current.id}
          initial={{ opacity: 0, x: -24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 24 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="flex-1 min-h-0 flex flex-col gap-2.5"
        >
          {/* Zone 2: Clues Card */}
          <div className="flex-[48] min-h-[130px] flex flex-col overflow-hidden">
            <motion.div
              animate={isWrong ? { x: [0, -8, 8, -5, 5, 0] } : { x: 0 }}
              transition={{ duration: 0.28 }}
              className={`h-full rounded-3xl p-[2.5px] bg-gradient-to-br ${theme.borderGradient} shadow-lg flex flex-col overflow-hidden`}
            >
              <div className="h-full rounded-[21px] bg-white dark:bg-slate-900 px-3.5 py-2.5 sm:p-4 flex flex-col overflow-hidden gap-2">
                <div className="flex items-center justify-between gap-2 shrink-0 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center shrink-0 ${theme.badgeBg}`}>
                      <HelpCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </span>
                    <span className="text-[11px] sm:text-xs font-bold text-slate-600 dark:text-slate-300 truncate">
                      من أنا؟ · {current.categoryLabel}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-extrabold text-amber-600 dark:text-amber-400 flex items-center gap-1 tabular-nums">
                      <Sparkles className="w-3.5 h-3.5" />
                      +{pointsIfSolvedNow}
                    </span>
                    <span
                      className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center text-xs font-extrabold tabular-nums ${theme.badgeBg}`}
                    >
                      {qIdx + 1}
                    </span>
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto space-y-2 py-0.5">
                  {current.hints.slice(0, revealedHints).map((hint, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 px-3 py-2 flex items-start gap-2"
                    >
                      <span
                        className={`w-5 h-5 rounded-md text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5 tabular-nums ${theme.badgeBg}`}
                      >
                        {idx + 1}
                      </span>
                      <p className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 leading-relaxed">
                        {hint}
                      </p>
                    </div>
                  ))}
                </div>

                {!isAnswered && revealedHints < 3 && (
                  <button
                    type="button"
                    onClick={handleRevealNextHint}
                    className="shrink-0 w-full py-1.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-amber-100 dark:hover:bg-amber-950/50 min-h-[36px]"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>تلميح {revealedHints + 1} (الجائزة {revealedHints === 1 ? 20 : 10})</span>
                  </button>
                )}
              </div>
            </motion.div>
          </div>

          {/* Zone 3: 2x2 Colored Answer Grid */}
          <div className="flex-[52] min-h-0 flex flex-col justify-center">
            <div className="grid grid-cols-2 grid-rows-2 gap-2.5 sm:gap-3 h-full max-h-[260px]">
              {visibleOptions.map((opt, optIdx) => {
                const palette = OPTION_PALETTES[optIdx % OPTION_PALETTES.length];
                const isPicked = selectedOption === opt;
                const isAnswer = opt === current.answer;

                let cardCls = palette.idle;
                if (isAnswered) {
                  if (isAnswer) {
                    cardCls = 'bg-emerald-500 border-emerald-600 text-white shadow-md';
                  } else if (isPicked) {
                    cardCls = 'bg-rose-100 dark:bg-rose-950/60 border-rose-500 text-rose-900 dark:text-rose-100';
                  } else {
                    cardCls = 'bg-white/60 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-45';
                  }
                }

                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={isAnswered}
                    onClick={() => handleSelect(opt)}
                    className={`rounded-2xl border-2 p-2.5 sm:p-4 text-right font-bold text-xs sm:text-base transition-transform active:scale-[0.97] flex items-center justify-between gap-2 min-h-[46px] h-full ${cardCls}`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-6 h-6 sm:w-7 sm:h-7 rounded-xl text-xs font-extrabold flex items-center justify-center shrink-0 ${
                          isAnswered && isAnswer ? 'bg-white/25 text-white' : palette.badge
                        }`}
                      >
                        {palette.letter}
                      </span>
                      <span className="line-clamp-3 leading-snug">{opt}</span>
                    </div>

                    {isAnswered && isAnswer && <CheckCircle2 className="w-5 h-5 shrink-0 text-white" />}
                    {isAnswered && isPicked && !isAnswer && (
                      <XCircle className="w-5 h-5 shrink-0 text-rose-600" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </motion.div>
      </AnimatePresence>

      <FeedbackBottomSheet
        open={isAnswered}
        isCorrect={isCorrect}
        correctAnswer={current.answer}
        explanation={`${current.explanation}${current.sourcePage ? ` (ص ${current.sourcePage})` : ''}`}
        nextLabel={qIdx < questions.length - 1 ? 'اللغز التالي' : 'عرض النتيجة'}
        onNext={handleNext}
        onReviewLesson={
          onReviewLesson
            ? () => onReviewLesson(current.subjectId, current.lessonId, current.answer)
            : undefined
        }
      />
    </GameStageShell>
  );
};
