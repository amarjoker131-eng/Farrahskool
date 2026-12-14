import React, { useState } from 'react';
import { PenLine } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { FillBlankQuestion } from '../../services/memoryGameGenerator';
import { playGameSound } from '../../services/gameSound';
import { useVoiceEncouragement } from '../../hooks/useVoiceEncouragement';
import type { GameDifficulty } from '../../types/curriculum';
import type { GameRoundOutcome, RoundMistakeDetail } from './types';
import {
  ConfettiBurst,
  FeedbackBottomSheet,
  GameStageShell,
  getAdaptiveTextClass,
  OPTION_PALETTES,
  resolveSubjectTheme,
} from './GameStageShell';

interface FillBlankGameProps {
  questions: FillBlankQuestion[];
  difficulty: GameDifficulty;
  muted: boolean;
  onToggleMute: () => void;
  onExit: () => void;
  onFinish: (outcome: GameRoundOutcome) => void;
  onReviewLesson?: (subjectId: string, lessonId: string, hintText?: string) => void;
}

export const FillBlankGame: React.FC<FillBlankGameProps> = ({
  questions,
  difficulty,
  muted,
  onToggleMute,
  onExit,
  onFinish,
  onReviewLesson,
}) => {
  const [idx, setIdx] = useState(0);
  const [draftWord, setDraftWord] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [score, setScore] = useState(0);
  const [hearts, setHearts] = useState(3);
  const [correctCount, setCorrectCount] = useState(0);
  const [celebrate, setCelebrate] = useState(false);
  const [mistakes, setMistakes] = useState<RoundMistakeDetail[]>([]);
  const { encourageAnswer, encourageEvent } = useVoiceEncouragement();

  const current = questions[idx];
  if (!current) return null;

  const theme = resolveSubjectTheme(current.subjectId, current.subjectName);
  const isCorrect = submitted && draftWord === current.correctAnswer;
  const isWrong = submitted && draftWord !== current.correctAnswer;
  const sentenceParts = current.sentence.split(/\[_+\]|_{3,}/);

  const handleSelectChip = (word: string) => {
    if (submitted) return;
    playGameSound('flip', muted);
    setDraftWord((prev) => (prev === word ? null : word));
  };

  const handleVerify = () => {
    if (!draftWord || submitted) return;
    setSubmitted(true);

    if (draftWord === current.correctAnswer) {
      playGameSound('correct', muted);
      setScore((s) => s + 20);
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
          gameType: 'fill_blank',
          subjectId: current.subjectId,
          subjectName: current.subjectName,
          lessonId: current.lessonId,
          lessonTitle: current.lessonTitle,
          sourcePage: current.sourcePage,
          prompt: current.sentence,
          userAnswer: draftWord,
          correctAnswer: current.correctAnswer,
          explanation: current.explanation,
        },
      ]);
      void encourageAnswer(false, { gameMuted: muted });
    }
  };

  const handleNext = async () => {
    if (idx < questions.length - 1) {
      setIdx((i) => i + 1);
      setDraftWord(null);
      setSubmitted(false);
      return;
    }

    playGameSound('victory', muted);
    await encourageEvent('complete', { gameMuted: muted, maxWaitMs: 1450 });
    onFinish({
      gameType: 'fill_blank',
      difficulty,
      score,
      maxScore: questions.length * 20,
      correctCount,
      totalCount: questions.length,
      xpEarned: Math.max(10, correctCount * 7 + 5),
      subjectId: questions[0]?.subjectId,
      lessonIds: Array.from(new Set(questions.map((q) => q.lessonId))),
      mistakes,
    });
  };

  return (
    <GameStageShell
      theme={theme}
      currentStep={idx + 1}
      totalSteps={questions.length}
      progressLabel={`جملة ${idx + 1}/${questions.length} · ${current.subjectName}`}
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
          className="flex-1 min-h-0 flex flex-col justify-between gap-2.5"
        >
          {/* Zone 2: Question Zone — uses my-auto inside overflow-y-auto so top & bottom NEVER clip */}
          <div className="flex-[44] min-h-[120px] flex flex-col overflow-hidden">
            <motion.div
              animate={isWrong ? { x: [0, -8, 8, -5, 5, 0] } : { x: 0 }}
              transition={{ duration: 0.28 }}
              className={`h-full rounded-3xl p-[2.5px] bg-gradient-to-br ${theme.borderGradient} shadow-lg flex flex-col overflow-hidden`}
            >
              <div className="h-full rounded-[21px] bg-white dark:bg-slate-900 px-3.5 py-2.5 sm:p-4 flex flex-col overflow-hidden">
                <div className="flex items-center justify-between gap-2 shrink-0 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center shrink-0 ${theme.badgeBg}`}>
                      <PenLine className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </span>
                    <span className="text-[11px] sm:text-xs font-bold text-slate-500 dark:text-slate-400 truncate">
                      أكمل الفراغ · {current.lessonTitle}
                    </span>
                  </div>
                  <span
                    className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center text-xs font-extrabold tabular-nums shrink-0 ${theme.badgeBg}`}
                  >
                    {idx + 1}
                  </span>
                </div>

                {/* Safe scrollable body: flex-col with my-auto prevents top/bottom clipping when text wraps */}
                <div className="flex-1 min-h-0 overflow-y-auto py-2 px-1 flex flex-col">
                  <p className={`my-auto text-center text-slate-900 dark:text-white leading-[1.9] ${getAdaptiveTextClass(current.sentence)}`}>
                    {sentenceParts.length > 1 ? (
                      <>
                        {sentenceParts[0]}
                        <button
                          type="button"
                          disabled={submitted || !draftWord}
                          onClick={() => setDraftWord(null)}
                          title={draftWord ? 'اضغط لإفراغ الخانة' : undefined}
                          className={`inline-flex items-center justify-center mx-1 px-2.5 py-0.5 rounded-xl border-2 font-extrabold transition-all align-baseline text-xs sm:text-base ${
                            submitted
                              ? isCorrect
                                ? 'border-emerald-500 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200'
                                : 'border-rose-500 bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200'
                              : draftWord
                                ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-100'
                                : 'border-dashed border-amber-500 bg-amber-50/70 dark:bg-slate-800 text-amber-700 dark:text-amber-300 min-w-[70px]'
                          }`}
                        >
                          {draftWord ?? '......'}
                        </button>
                        {sentenceParts.slice(1).join(' ')}
                      </>
                    ) : (
                      current.sentence
                    )}
                  </p>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Zone 3: Word Bank in a tidy 2-column compact chip grid + Pinned Verify button */}
          <div className="flex-[56] min-h-0 flex flex-col justify-between gap-2">
            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar flex flex-col">
              <div className="my-auto grid grid-cols-2 gap-2 sm:gap-2.5 w-full">
                {current.wordBank.map((word, optIdx) => {
                  const palette = OPTION_PALETTES[optIdx % OPTION_PALETTES.length];
                  const isPicked = draftWord === word;
                  const isAnswer = word === current.correctAnswer;
                  const isLastOdd =
                    current.wordBank.length % 2 === 1 && optIdx === current.wordBank.length - 1;

                  let cardCls = palette.idle;
                  if (submitted) {
                    if (isAnswer) {
                      cardCls = 'bg-emerald-500 border-emerald-600 text-white shadow-md';
                    } else if (isPicked) {
                      cardCls = 'bg-rose-100 dark:bg-rose-950/60 border-rose-500 text-rose-900 dark:text-rose-100';
                    } else {
                      cardCls = 'bg-white/60 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-45';
                    }
                  } else if (isPicked) {
                    cardCls = `${theme.chipActive} ring-2 ring-emerald-400/50 shadow-md`;
                  }

                  return (
                    <button
                      key={word}
                      type="button"
                      disabled={submitted}
                      onClick={() => handleSelectChip(word)}
                      className={`rounded-2xl border-2 px-2.5 py-2 sm:p-3 text-right font-bold text-xs sm:text-sm transition-transform active:scale-[0.97] flex items-center gap-2 min-h-[44px] ${
                        isLastOdd ? 'col-span-2 justify-center' : ''
                      } ${cardCls}`}
                    >
                      <span
                        className={`w-6 h-6 rounded-lg text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                          (isPicked && !submitted) || (submitted && isAnswer)
                            ? 'bg-white/25 text-white'
                            : palette.badge
                        }`}
                      >
                        {optIdx < 4 ? palette.letter : optIdx + 1}
                      </span>
                      <span className="line-clamp-2 leading-snug">{word}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {!submitted && (
              <div className="shrink-0">
                <button
                  type="button"
                  disabled={!draftWord}
                  onClick={handleVerify}
                  className={`w-full py-3 rounded-2xl font-extrabold text-sm sm:text-base text-white shadow-md transition-transform active:scale-[0.98] disabled:opacity-40 min-h-[46px] bg-gradient-to-l ${theme.gradientBar}`}
                >
                  {draftWord ? 'تحقق من الإجابة' : 'المس الكلمة المناسبة لملء الفراغ'}
                </button>
              </div>
            )}
          </div>
        </motion.div>
      </AnimatePresence>

      <FeedbackBottomSheet
        open={submitted}
        isCorrect={isCorrect}
        correctAnswer={current.correctAnswer}
        explanation={`${current.explanation}${current.sourcePage ? ` (ص ${current.sourcePage})` : ''}`}
        nextLabel={idx < questions.length - 1 ? 'التالي' : 'عرض النتيجة'}
        onNext={handleNext}
        onReviewLesson={
          onReviewLesson
            ? () => onReviewLesson(current.subjectId, current.lessonId, current.correctAnswer)
            : undefined
        }
      />
    </GameStageShell>
  );
};
