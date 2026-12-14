import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Calendar, CheckCircle2, Clock, GripVertical, X, XCircle } from 'lucide-react';
import { motion } from 'motion/react';
import { shuffleArray, type TimelineOrderCard, type TimelineOrderRound } from '../../services/memoryGameGenerator';
import { playGameSound } from '../../services/gameSound';
import { useVoiceEncouragement } from '../../hooks/useVoiceEncouragement';
import type { GameDifficulty } from '../../types/curriculum';
import type { GameRoundOutcome, RoundMistakeDetail } from './types';
import {
  ConfettiBurst,
  FeedbackBottomSheet,
  GameStageShell,
  resolveSubjectTheme,
} from './GameStageShell';

interface TimelineOrderGameProps {
  round: TimelineOrderRound;
  difficulty: GameDifficulty;
  muted: boolean;
  onToggleMute: () => void;
  onExit: () => void;
  onFinish: (outcome: GameRoundOutcome) => void;
  onReviewLesson?: (subjectId: string, lessonId: string, hintText?: string) => void;
}

export const TimelineOrderGame: React.FC<TimelineOrderGameProps> = ({
  round,
  difficulty,
  muted,
  onToggleMute,
  onExit,
  onFinish,
  onReviewLesson,
}) => {
  const initialTray = useMemo(() => {
    let arr = shuffleArray(round.correctItems);
    if (arr.length >= 2 && arr.every((item, idx) => item.id === round.correctItems[idx].id)) {
      arr = [...arr.slice(1), arr[0]];
    }
    return arr;
  }, [round]);

  const slotCount = round.correctItems.length;
  const [slots, setSlots] = useState<Array<TimelineOrderCard | null>>(() =>
    Array.from({ length: slotCount }, () => null)
  );
  const [tray, setTray] = useState<TimelineOrderCard[]>(initialTray);
  const [draggingCardId, setDraggingCardId] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [score, setScore] = useState(0);
  const [hearts, setHearts] = useState(3);
  const [celebrate, setCelebrate] = useState(false);
  const [pendingOutcome, setPendingOutcome] = useState<GameRoundOutcome | null>(null);
  const { encourageAnswer, encourageEvent } = useVoiceEncouragement();

  const theme = resolveSubjectTheme(round.subjectId, round.subjectName);
  const placedCount = slots.filter(Boolean).length;
  const allPlaced = placedCount === slotCount;

  const placeFromTrayToSlot = (cardId: string, targetSlotIdx?: number) => {
    if (checked) return;
    const card = tray.find((c) => c.id === cardId);
    if (!card) return;

    const slotIdx =
      typeof targetSlotIdx === 'number' ? targetSlotIdx : slots.findIndex((s) => s === null);
    if (slotIdx < 0 || slotIdx >= slotCount) return;

    const displaced = slots[slotIdx];
    const nextSlots = [...slots];
    nextSlots[slotIdx] = card;

    let nextTray = tray.filter((c) => c.id !== cardId);
    if (displaced) {
      nextTray = [...nextTray, displaced];
    }

    setSlots(nextSlots);
    setTray(nextTray);
    playGameSound('flip', muted);
  };

  const returnSlotToTray = (slotIdx: number) => {
    if (checked) return;
    const card = slots[slotIdx];
    if (!card) return;
    const nextSlots = [...slots];
    nextSlots[slotIdx] = null;
    setSlots(nextSlots);
    setTray((prev) => [...prev, card]);
    playGameSound('flip', muted);
  };

  const moveBetweenSlots = (fromSlotIdx: number, toSlotIdx: number) => {
    if (checked || fromSlotIdx === toSlotIdx || toSlotIdx < 0 || toSlotIdx >= slotCount) return;
    const nextSlots = [...slots];
    const temp = nextSlots[toSlotIdx];
    nextSlots[toSlotIdx] = nextSlots[fromSlotIdx];
    nextSlots[fromSlotIdx] = temp;
    setSlots(nextSlots);
    playGameSound('flip', muted);
  };

  const handleDropOnSlot = (slotIdx: number) => {
    if (!draggingCardId || checked) return;
    const inTray = tray.some((c) => c.id === draggingCardId);
    if (inTray) {
      placeFromTrayToSlot(draggingCardId, slotIdx);
    } else {
      const fromSlotIdx = slots.findIndex((c) => c?.id === draggingCardId);
      if (fromSlotIdx !== -1) {
        moveBetweenSlots(fromSlotIdx, slotIdx);
      }
    }
    setDraggingCardId(null);
  };

  const handleVerify = () => {
    if (!allPlaced || checked) return;
    setChecked(true);

    let correctPositions = 0;
    const mistakes: RoundMistakeDetail[] = [];

    slots.forEach((card, idx) => {
      const expected = round.correctItems[idx];
      if (card && card.id === expected.id) {
        correctPositions += 1;
      } else if (card) {
        mistakes.push({
          id: card.id,
          gameType: 'timeline_order',
          subjectId: card.subjectId,
          subjectName: card.subjectName,
          lessonId: card.lessonId,
          lessonTitle: card.lessonTitle,
          sourcePage: card.sourcePage,
          prompt: `الترتيب الزمني للحدث: «${card.event}»`,
          userAnswer: `المرتبة ${idx + 1} (الصواب للمرتبة ${idx + 1}: ${expected.event} — ${expected.date})`,
          correctAnswer: `المرتبة ${round.correctItems.findIndex((c) => c.id === card.id) + 1}: ${card.date}`,
          explanation: `${card.event} (${card.date}): ${card.significance}`,
        });
      }
    });

    const roundScore = correctPositions * 20;
    setScore(roundScore);

    if (mistakes.length === 0) {
      playGameSound('victory', muted);
      setCelebrate(true);
      window.setTimeout(() => setCelebrate(false), 750);
      void encourageEvent('complete', { gameMuted: muted, maxWaitMs: 2500 });
    } else {
      playGameSound('wrong', muted);
      setHearts((h) => Math.max(0, h - Math.min(2, mistakes.length)));
      void encourageAnswer(false, { gameMuted: muted, isSpecialEvent: true });
    }

    setPendingOutcome({
      gameType: 'timeline_order',
      difficulty,
      score: roundScore,
      maxScore: slotCount * 20,
      correctCount: correctPositions,
      totalCount: slotCount,
      xpEarned: Math.max(10, correctPositions * 8 + (mistakes.length === 0 ? 15 : 0)),
      subjectId: round.subjectId,
      lessonIds: Array.from(new Set(round.correctItems.map((c) => c.lessonId))),
      mistakes,
    });
  };

  return (
    <GameStageShell
      theme={theme}
      currentStep={placedCount}
      totalSteps={slotCount}
      progressLabel={`رتّب الزمن (${placedCount}/${slotCount}) · ${round.roundTitle}`}
      score={score}
      hearts={hearts}
      muted={muted}
      onToggleMute={onToggleMute}
      onExit={onExit}
    >
      <ConfettiBurst active={celebrate} />

      <div className="flex-1 min-h-0 flex flex-col gap-2.5">
        {/* Center Zone: Chronological Timeline Slots */}
        <div
          className={`flex-1 min-h-0 rounded-3xl p-[2.5px] bg-gradient-to-br ${theme.borderGradient} shadow-lg flex flex-col`}
        >
          <div className="flex-1 min-h-0 rounded-[21px] bg-white dark:bg-slate-900 p-3 sm:p-4 flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${theme.badgeBg}`}>
                  <Clock className="w-4 h-4" />
                </span>
                <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200 truncate">
                  الخط الزمني (الأقدم في الأعلى ← الأحدث في الأسفل)
                </span>
              </div>
              {round.sourcePage && (
                <span className="text-[11px] font-bold text-slate-400 shrink-0">ص {round.sourcePage}</span>
              )}
            </div>

            {/* Slots grid/stack fitting cleanly inside center area */}
            <div className="flex-1 min-h-0 overflow-y-auto pt-1.5 space-y-1.5 relative">
              {slots.map((card, idx) => {
                const expected = round.correctItems[idx];
                const isSlotCorrect = checked && card?.id === expected.id;
                const isSlotWrong = checked && card?.id !== expected.id;

                return (
                  <motion.div
                    key={idx}
                    animate={isSlotWrong ? { x: [0, -6, 6, -4, 4, 0] } : { x: 0 }}
                    transition={{ duration: 0.25 }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => handleDropOnSlot(idx)}
                    className={`rounded-2xl border-2 px-2.5 py-1.5 flex items-center gap-2 min-h-[42px] transition-all ${
                      card
                        ? checked
                          ? isSlotCorrect
                            ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40'
                            : 'border-rose-400 bg-rose-50 dark:bg-rose-950/40'
                          : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70'
                        : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-900/40'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 tabular-nums ${
                        checked
                          ? isSlotCorrect
                            ? 'bg-emerald-600 text-white'
                            : 'bg-rose-600 text-white'
                          : theme.badgeBg
                      }`}
                    >
                      {idx + 1}
                    </span>

                    {card ? (
                      <div
                        draggable={!checked}
                        onDragStart={() => setDraggingCardId(card.id)}
                        onDragEnd={() => setDraggingCardId(null)}
                        className={`flex-1 min-w-0 flex items-center justify-between gap-2 transition-transform ${
                          draggingCardId === card.id ? 'scale-[1.03] opacity-75' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white line-clamp-2 leading-snug">
                            {card.event}
                          </p>
                          {checked && (
                            <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1 mt-0.5">
                              <Calendar className="w-3 h-3" />
                              <span>{card.date}</span>
                              {!isSlotCorrect && (
                                <span className="text-rose-600 dark:text-rose-400">
                                  · الصحيح #{round.correctItems.findIndex((c) => c.id === card.id) + 1}
                                </span>
                              )}
                            </p>
                          )}
                        </div>

                        {!checked ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveBetweenSlots(idx, idx - 1)}
                              aria-label="أعلى"
                              className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === slotCount - 1}
                              onClick={() => moveBetweenSlots(idx, idx + 1)}
                              aria-label="أسفل"
                              className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => returnSlotToTray(idx)}
                              aria-label="إرجاع للشريط"
                              className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-500 hover:text-rose-600"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : isSlotCorrect ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                        ) : (
                          <XCircle className="w-5 h-5 text-rose-600 shrink-0" />
                        )}
                      </div>
                    ) : (
                      <span className="text-[11px] sm:text-xs font-semibold text-slate-400 dark:text-slate-500">
                        اسحب بطاقة هنا أو المسها من الشريط بالأسفل
                      </span>
                    )}
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom Horizontal Strip of Unplaced Event Cards */}
        {!checked && (
          <div className="shrink-0 space-y-2">
            {tray.length > 0 && (
              <div className="flex items-stretch gap-2 overflow-x-auto no-scrollbar py-0.5 px-0.5">
                {tray.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    draggable
                    onDragStart={() => setDraggingCardId(card.id)}
                    onDragEnd={() => setDraggingCardId(null)}
                    onClick={() => placeFromTrayToSlot(card.id)}
                    className={`shrink-0 w-[168px] sm:w-[205px] rounded-2xl border-2 border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-right shadow-sm transition-transform cursor-grab active:cursor-grabbing active:scale-105 flex items-start gap-1.5 ${
                      draggingCardId === card.id ? 'scale-105 shadow-xl border-amber-500' : ''
                    }`}
                  >
                    <GripVertical className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                    <span className="text-[11px] sm:text-xs font-bold text-slate-800 dark:text-slate-100 line-clamp-2 leading-snug">
                      {card.event}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={!allPlaced}
              onClick={handleVerify}
              className={`w-full py-3 rounded-2xl font-extrabold text-sm sm:text-base text-white shadow-md transition-transform active:scale-[0.98] disabled:opacity-40 min-h-[46px] bg-gradient-to-l ${theme.gradientBar}`}
            >
              {allPlaced ? 'تحقق من الترتيب الزمني' : `أكمل وضع البطاقات في الخط الزمني (${placedCount}/${slotCount})`}
            </button>
          </div>
        )}
      </div>

      <FeedbackBottomSheet
        open={Boolean(pendingOutcome)}
        isCorrect={(pendingOutcome?.mistakes.length ?? 0) === 0}
        correctAnswer={round.correctItems.map((c) => `${c.event} (${c.date})`).join(' ← ')}
        explanation={
          (pendingOutcome?.mistakes.length ?? 0) === 0
            ? 'رتّبت جميع الأحداث التاريخية في تسلسلها الصحيح!'
            : `أصبت في ${pendingOutcome?.correctCount} من ${pendingOutcome?.totalCount} مواضع.`
        }
        nextLabel="عرض النتيجة والتصحيح"
        onNext={() => pendingOutcome && onFinish(pendingOutcome)}
        onReviewLesson={
          onReviewLesson
            ? () => {
                const target = pendingOutcome?.mistakes[0];
                onReviewLesson(
                  target?.subjectId ?? round.subjectId,
                  target?.lessonId ?? round.lessonId,
                  target?.prompt ?? round.roundTitle
                );
              }
            : undefined
        }
      />
    </GameStageShell>
  );
};
