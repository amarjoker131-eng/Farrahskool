import React, { useState } from 'react';
import { BookOpen, Brain, CheckCircle2, Eye, RotateCcw, Sparkles, XCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { MEMORY_GAME_META } from '../../services/memoryGameGenerator';
import { playGameSound } from '../../services/gameSound';
import { useVoiceEncouragement } from '../../hooks/useVoiceEncouragement';
import type { GameMissedItem } from '../../types/curriculum';
import {
  ConfettiBurst,
  GameStageShell,
  getAdaptiveTextClass,
  resolveSubjectTheme,
} from './GameStageShell';

interface SmartReviewGameProps {
  items: GameMissedItem[];
  muted: boolean;
  onToggleMute: () => void;
  onResolveItem: (itemId: string, mastered: boolean) => void;
  onBack: () => void;
  onReviewLesson?: (subjectId: string, lessonId: string, hintText?: string) => void;
}

export const SmartReviewGame: React.FC<SmartReviewGameProps> = ({
  items,
  muted,
  onToggleMute,
  onResolveItem,
  onBack,
  onReviewLesson,
}) => {
  const [queue] = useState<GameMissedItem[]>(items);
  const [idx, setIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [masteredCount, setMasteredCount] = useState(0);
  const [score, setScore] = useState(0);
  const [celebrate, setCelebrate] = useState(false);
  const [done, setDone] = useState(false);
  const { encourageAnswer, encourageEvent } = useVoiceEncouragement();

  const current = queue[idx];

  if (queue.length === 0 || done) {
    return (
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
        <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
        <h2 className="font-display text-xl font-extrabold text-slate-900 dark:text-white">
          {queue.length === 0
            ? 'لا توجد أخطاء مستحقة للمراجعة الآن!'
            : `أتممت جلسة المراجعة الذكية (${masteredCount}/${queue.length} متقنة)`}
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          {queue.length === 0
            ? 'عندما تخطئ في أي لعبة من ألعاب الذاكرة ستُضاف النقطة هنا تلقائياً لتثبيتها بالتكرار المتباعد.'
            : 'النقاط التي أتقنتها أُزيلت من قائمة الأخطاء، والنقاط المتبقية ستعود لك تلقائياً في الجلسة القادمة.'}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 min-h-[44px]"
        >
          <RotateCcw className="w-4 h-4" />
          <span>العودة إلى ألعاب الذاكرة</span>
        </button>
      </div>
    );
  }

  const theme = resolveSubjectTheme(current.subjectId, current.subjectName);
  const gameMeta = MEMORY_GAME_META[current.gameType];

  const handleSelfAssess = async (knewIt: boolean) => {
    onResolveItem(current.id, knewIt);
    if (knewIt) {
      playGameSound('correct', muted);
      setMasteredCount((c) => c + 1);
      setScore((s) => s + 12);
      setCelebrate(true);
      window.setTimeout(() => setCelebrate(false), 600);
    } else {
      playGameSound('wrong', muted);
    }

    if (idx < queue.length - 1) {
      await encourageAnswer(knewIt, { gameMuted: muted, maxWaitMs: 1150 });
      setIdx((i) => i + 1);
      setRevealed(false);
    } else {
      playGameSound('victory', muted);
      setDone(true);
      void encourageEvent('complete', { gameMuted: muted, maxWaitMs: 2500 });
    }
  };

  return (
    <GameStageShell
      theme={theme}
      currentStep={idx + 1}
      totalSteps={queue.length}
      progressLabel={`مراجعة ذكية ${idx + 1}/${queue.length} · ${gameMeta.title}`}
      score={score}
      hearts={3}
      muted={muted}
      onToggleMute={onToggleMute}
      onExit={onBack}
    >
      <ConfettiBurst active={celebrate} />

      <AnimatePresence mode="wait">
        <motion.div
          key={current.id}
          initial={{ opacity: 0, x: -24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 24 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="flex-1 min-h-0 flex flex-col gap-3"
        >
          {/* Question Card */}
          <div className="flex-[44] min-h-[120px] flex flex-col overflow-hidden">
            <div className={`h-full rounded-3xl p-[2.5px] bg-gradient-to-br ${theme.borderGradient} shadow-lg flex flex-col overflow-hidden`}>
              <div className="h-full rounded-[21px] bg-white dark:bg-slate-900 px-3.5 py-2.5 sm:p-5 flex flex-col overflow-hidden">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800 shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center shrink-0 ${theme.badgeBg}`}>
                      <Brain className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </span>
                    <span className="text-[11px] sm:text-xs font-bold text-slate-500 dark:text-slate-400 truncate">
                      {current.subjectName} · {current.lessonTitle}
                    </span>
                  </div>
                  <span
                    className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center text-xs font-extrabold tabular-nums shrink-0 ${theme.badgeBg}`}
                  >
                    {idx + 1}
                  </span>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto py-2 px-1 flex flex-col">
                  <p className={`my-auto text-center text-slate-900 dark:text-white ${getAdaptiveTextClass(current.prompt)}`}>
                    {current.prompt}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Reveal / Self-Assessment Zone */}
          <div className="flex-[56] min-h-0 flex flex-col justify-end gap-3 pb-1">
            {!revealed ? (
              <div className="space-y-3">
                <p className="text-center text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
                  حاول تذكر الإجابة ذهنياً أولاً (تكرر الخطأ {current.wrongCount} مرات)
                </p>
                <button
                  type="button"
                  onClick={() => {
                    playGameSound('flip', muted);
                    setRevealed(true);
                  }}
                  className={`w-full py-4 rounded-2xl text-white font-extrabold text-base shadow-lg flex items-center justify-center gap-2 transition-transform active:scale-[0.98] min-h-[54px] bg-gradient-to-l ${theme.gradientBar}`}
                >
                  <Eye className="w-5 h-5" />
                  <span>اكشف الإجابة الصحيحة</span>
                </button>
              </div>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col justify-between gap-2.5">
                <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar rounded-2xl border-2 border-emerald-400 dark:border-emerald-700 bg-emerald-50/90 dark:bg-emerald-950/40 p-4 space-y-1">
                  <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4" />
                    <span>التصحيح من الكتاب المدرسي:</span>
                  </p>
                  <p className="font-display text-base sm:text-lg font-extrabold text-emerald-950 dark:text-white">
                    {current.correctAnswer}
                  </p>
                  {current.explanation && (
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      {current.explanation}
                    </p>
                  )}
                  {onReviewLesson && (
                    <div className="pt-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onReviewLesson(current.subjectId, current.lessonId, current.prompt)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-xs font-extrabold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>راجع الدرس</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleSelfAssess(false)}
                    className="min-h-[52px] px-3 py-3 rounded-2xl border-2 border-rose-400 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-transform active:scale-[0.97]"
                  >
                    <XCircle className="w-4 h-4 shrink-0" />
                    <span>أعد جدولتها</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelfAssess(true)}
                    className="min-h-[52px] px-3 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md transition-transform active:scale-[0.97]"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>تذكرتها (+12 XP)</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </AnimatePresence>
    </GameStageShell>
  );
};
