import React, { useEffect, useRef, useState } from 'react';
import { Check, CheckSquare, Flame, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { SpeedTfQuestion } from '../../services/memoryGameGenerator';
import { playGameSound } from '../../services/gameSound';
import { useVoiceEncouragement } from '../../hooks/useVoiceEncouragement';
import type { GameDifficulty } from '../../types/curriculum';
import type { GameRoundOutcome, RoundMistakeDetail } from './types';
import {
  ConfettiBurst,
  GameStageShell,
  getAdaptiveTextClass,
  resolveSubjectTheme,
} from './GameStageShell';

interface SpeedTfGameProps {
  questions: SpeedTfQuestion[];
  difficulty: GameDifficulty;
  muted: boolean;
  onToggleMute: () => void;
  onExit: () => void;
  onFinish: (outcome: GameRoundOutcome) => void;
  onReviewLesson?: (subjectId: string, lessonId: string, hintText?: string) => void;
}

export const SpeedTfGame: React.FC<SpeedTfGameProps> = ({
  questions,
  difficulty,
  muted,
  onToggleMute,
  onExit,
  onFinish,
  onReviewLesson,
}) => {
  const initialTime = difficulty === 'easy' ? 60 : difficulty === 'medium' ? 45 : 35;

  const [idx, setIdx] = useState(0);
  const [timeLeft, setTimeLeft] = useState(initialTime);
  const [score, setScore] = useState(0);
  const [hearts, setHearts] = useState(3);
  const [combo, setCombo] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [celebrate, setCelebrate] = useState(false);
  const [shakeCard, setShakeCard] = useState(false);
  const [lastFlash, setLastFlash] = useState<{ ok: boolean; msg: string } | null>(null);
  const [lastWrongItem, setLastWrongItem] = useState<{
    subjectId: string;
    lessonId: string;
    statement: string;
  } | null>(null);
  const [mistakes, setMistakes] = useState<RoundMistakeDetail[]>([]);
  const finishedRef = useRef(false);
  const { encourageAnswer, encourageEvent } = useVoiceEncouragement();

  const finalize = async (
    finalScore: number,
    finalCorrect: number,
    finalAnswered: number,
    finalMistakes: RoundMistakeDetail[]
  ) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    playGameSound('victory', muted);
    await encourageEvent('complete', { gameMuted: muted, maxWaitMs: 1450 });
    onFinish({
      gameType: 'speed_tf',
      difficulty,
      score: finalScore,
      maxScore: questions.length * 20,
      correctCount: finalCorrect,
      totalCount: Math.max(1, finalAnswered),
      xpEarned: Math.max(10, finalCorrect * 6 + 5),
      subjectId: questions[0]?.subjectId,
      lessonIds: Array.from(new Set(questions.map((q) => q.lessonId))),
      mistakes: finalMistakes,
    });
  };

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (finishedRef.current) {
        window.clearInterval(timer);
        return;
      }
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (timeLeft === 0 && !finishedRef.current) {
      void finalize(score, correctCount, Math.max(answeredCount, 1), mistakes);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft]);

  const current = questions[idx];
  if (!current) return null;

  const theme = resolveSubjectTheme(current.subjectId, current.subjectName);

  const handleAnswer = (pickedTrue: boolean) => {
    if (finishedRef.current) return;
    const isOk = pickedTrue === current.isTrue;
    const nextCombo = isOk ? combo + 1 : 0;
    const gained = isOk ? 15 + Math.min(3, nextCombo - 1) * 5 : 0;
    const nextScore = score + gained;
    const nextCorrect = correctCount + (isOk ? 1 : 0);
    const nextAnswered = answeredCount + 1;

    let nextMistakes = mistakes;
    if (isOk) {
      playGameSound('correct', muted);
      setCelebrate(true);
      window.setTimeout(() => setCelebrate(false), 550);
      setLastFlash({ ok: true, msg: `صحيح! +${gained} نقطة` });
      setLastWrongItem(null);
    } else {
      playGameSound('wrong', muted);
      setHearts((h) => Math.max(0, h - 1));
      setShakeCard(true);
      window.setTimeout(() => setShakeCard(false), 280);
      setLastFlash({ ok: false, msg: current.explanation });
      setLastWrongItem({
        subjectId: current.subjectId,
        lessonId: current.lessonId,
        statement: current.statement,
      });
      nextMistakes = [
        ...mistakes,
        {
          id: current.id,
          gameType: 'speed_tf',
          subjectId: current.subjectId,
          subjectName: current.subjectName,
          lessonId: current.lessonId,
          lessonTitle: current.lessonTitle,
          sourcePage: current.sourcePage,
          prompt: current.statement,
          userAnswer: pickedTrue ? 'صحيح' : 'خطأ',
          correctAnswer: current.isTrue ? 'صحيح' : 'خطأ',
          explanation: current.explanation,
        },
      ];
      setMistakes(nextMistakes);
    }

    setCombo(nextCombo);
    setScore(nextScore);
    setCorrectCount(nextCorrect);
    setAnsweredCount(nextAnswered);

    if (idx < questions.length - 1) {
      void encourageAnswer(isOk, { gameMuted: muted, maxWaitMs: 1100 });
      setIdx((i) => i + 1);
    } else {
      void finalize(nextScore, nextCorrect, nextAnswered, nextMistakes);
    }
  };

  return (
    <GameStageShell
      theme={theme}
      currentStep={idx + 1}
      totalSteps={questions.length}
      progressLabel={`عبارة ${idx + 1}/${questions.length} · ${current.subjectName}`}
      score={score}
      hearts={hearts}
      timerSeconds={timeLeft}
      muted={muted}
      onToggleMute={onToggleMute}
      onExit={onExit}
      extraHudSlot={
        combo >= 2 ? (
          <span className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 text-xs font-extrabold tabular-nums">
            <Flame className="w-3.5 h-3.5" />
            x{combo}
          </span>
        ) : undefined
      }
    >
      <ConfettiBurst active={celebrate} />

      <div className="flex-1 min-h-0 flex flex-col gap-2.5">
        {/* Zone 2: Statement Card (~46% height) */}
        <div className="flex-[46] min-h-[120px] flex flex-col overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.div
              key={current.id}
              initial={{ opacity: 0, x: -24 }}
              animate={shakeCard ? { opacity: 1, x: [0, -8, 8, -5, 5, 0] } : { opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className={`h-full rounded-3xl p-[2.5px] bg-gradient-to-br ${theme.borderGradient} shadow-lg flex flex-col overflow-hidden`}
            >
              <div className="h-full rounded-[21px] bg-white dark:bg-slate-900 px-3.5 py-2.5 sm:p-5 flex flex-col overflow-hidden">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800 shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center shrink-0 ${theme.badgeBg}`}>
                      <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </span>
                    <span className="text-[11px] sm:text-xs font-bold text-slate-500 dark:text-slate-400 truncate">
                      {current.lessonTitle}
                      {current.sourcePage ? ` · ص ${current.sourcePage}` : ''}
                    </span>
                  </div>
                  <span
                    className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center text-xs font-extrabold tabular-nums shrink-0 ${theme.badgeBg}`}
                  >
                    {idx + 1}
                  </span>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto py-2 px-1 flex flex-col">
                  <p className={`my-auto text-center text-slate-900 dark:text-white ${getAdaptiveTextClass(current.statement)}`}>
                    {current.statement}
                  </p>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Zone 3: Big 2-Button Thumb Arena + Pinned Instant Feedback Strip */}
        <div className="flex-[54] min-h-0 flex flex-col justify-between gap-2 pt-1">
          <div className="flex-1 min-h-0 grid grid-cols-2 gap-3 max-h-[240px]">
            <button
              type="button"
              onClick={() => handleAnswer(true)}
              className="h-full min-h-[88px] rounded-3xl border-2 border-emerald-500 bg-emerald-500 hover:bg-emerald-600 text-white font-display text-xl sm:text-2xl font-extrabold flex flex-col items-center justify-center gap-2 shadow-lg transition-transform active:scale-[0.97]"
            >
              <span className="w-11 h-11 rounded-2xl bg-white/20 flex items-center justify-center">
                <Check className="w-7 h-7" />
              </span>
              <span>صحيح</span>
            </button>

            <button
              type="button"
              onClick={() => handleAnswer(false)}
              className="h-full min-h-[88px] rounded-3xl border-2 border-rose-500 bg-rose-500 hover:bg-rose-600 text-white font-display text-xl sm:text-2xl font-extrabold flex flex-col items-center justify-center gap-2 shadow-lg transition-transform active:scale-[0.97]"
            >
              <span className="w-11 h-11 rounded-2xl bg-white/20 flex items-center justify-center">
                <X className="w-7 h-7" />
              </span>
              <span>خطأ</span>
            </button>
          </div>

          <div
            className={`shrink-0 rounded-2xl border px-3.5 py-2 text-xs sm:text-sm font-bold min-h-[44px] flex items-center justify-between gap-2 ${
              lastFlash
                ? lastFlash.ok
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-white/80 dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            <span className="truncate flex-1">
              {lastFlash?.msg ?? 'اختر صحيح أو خطأ بأقصى سرعة قبل انتهاء الوقت'}
            </span>
            {lastFlash && !lastFlash.ok && lastWrongItem && onReviewLesson && (
              <button
                type="button"
                onClick={() =>
                  onReviewLesson(
                    lastWrongItem.subjectId,
                    lastWrongItem.lessonId,
                    lastWrongItem.statement
                  )
                }
                className="shrink-0 px-2.5 py-1 rounded-lg bg-white/90 dark:bg-slate-800 text-rose-700 dark:text-rose-200 border border-rose-300 dark:border-rose-700 text-[11px] font-extrabold hover:bg-white"
              >
                راجع الدرس
              </button>
            )}
          </div>
        </div>
      </div>
    </GameStageShell>
  );
};
