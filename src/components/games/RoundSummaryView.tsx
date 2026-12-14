import React from 'react';
import { Award, BookOpen, CheckCircle2, RotateCcw, Sparkles, Trophy, XCircle } from 'lucide-react';
import type { GameRoundOutcome } from './types';
import { MEMORY_GAME_META } from '../../services/memoryGameGenerator';

interface RoundSummaryViewProps {
  outcome: GameRoundOutcome;
  onPlayAgain: () => void;
  onRetryMistakes: () => void;
  onOpenSmartReview: () => void;
  onBackToMenu: () => void;
  onReviewLesson?: (subjectId: string, lessonId: string, hintText?: string) => void;
  dueReviewCount: number;
}

export const RoundSummaryView: React.FC<RoundSummaryViewProps> = ({
  outcome,
  onPlayAgain,
  onRetryMistakes,
  onOpenSmartReview,
  onBackToMenu,
  onReviewLesson,
  dueReviewCount,
}) => {
  const accuracy =
    outcome.totalCount > 0 ? Math.round((outcome.correctCount / outcome.totalCount) * 100) : 0;
  const meta = MEMORY_GAME_META[outcome.gameType];
  const hasMistakes = outcome.mistakes.length > 0;

  return (
    <div className="space-y-6">
      {/* Header Summary Card */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
              <Trophy className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                انتهت الجولة · {meta.title}
              </p>
              <h2 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">
                {accuracy >= 85
                  ? 'أداء ممتاز! ذاكرة متقدة'
                  : accuracy >= 60
                    ? 'عمل جيد! خطوة رائعة نحو الإتقان'
                    : 'محاولة طيبة! الأخطاء فرصة للحفظ الذكي'}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
            <Sparkles className="w-4 h-4" />
            <span>+{outcome.xpEarned} نقطة خبرة XP</span>
          </div>
        </div>

        {/* 3 Focused Metric Tiles */}
        <div className="grid grid-cols-3 gap-3 sm:gap-4">
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 text-center">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">النتيجة</p>
            <p className="font-mono-data text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-1">
              {outcome.score}
            </p>
          </div>

          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 text-center">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">الدقة</p>
            <p className="font-mono-data text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
              {accuracy}%
            </p>
          </div>

          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 text-center">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">الإجابات الصحيحة</p>
            <p className="font-mono-data text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-1">
              {outcome.correctCount}/{outcome.totalCount}
            </p>
          </div>
        </div>

        {/* Primary Action Buttons */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onPlayAgain}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 min-h-[44px]"
          >
            <RotateCcw className="w-4 h-4" />
            <span>العب جولة جديدة</span>
          </button>

          {hasMistakes && (
            <button
              type="button"
              onClick={onRetryMistakes}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-amber-600 text-white text-sm font-bold hover:bg-amber-700 min-h-[44px]"
            >
              <Award className="w-4 h-4" />
              <span>أعد الأخطاء الآن ({outcome.mistakes.length})</span>
            </button>
          )}

          {dueReviewCount > 0 && (
            <button
              type="button"
              onClick={onOpenSmartReview}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-sm font-bold hover:bg-emerald-50 dark:hover:bg-emerald-950/40 min-h-[44px] tabular-nums"
            >
              <span>المراجعة الذكية للأخطاء ({dueReviewCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={onBackToMenu}
            className="px-5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-bold hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[44px]"
          >
            قائمة الألعاب
          </button>
        </div>
      </section>

      {/* Wrong Answers & Textbook Corrections */}
      {hasMistakes ? (
        <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                تصحيح أخطاء الجولة ({outcome.mistakes.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                تمت جدولة هذه النقاط تلقائياً في «المراجعة الذكية للأخطاء» لتثبيتها بالتكرار المتباعد.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {outcome.mistakes.map((m, idx) => (
              <div
                key={`${m.id}_${idx}`}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 sm:p-5 space-y-2.5"
              >
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {m.subjectName} · {m.lessonTitle}
                  {m.sourcePage ? ` · ص ${m.sourcePage}` : ''}
                </p>
                <p className="font-bold text-sm sm:text-base text-slate-900 dark:text-white">
                  {m.prompt}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs sm:text-sm">
                  <div className="rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900/60 px-3.5 py-2.5 flex items-start gap-2 text-rose-800 dark:text-rose-200">
                    <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold block">إجابتك:</span>
                      <span>{m.userAnswer}</span>
                    </div>
                  </div>
                  <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900/60 px-3.5 py-2.5 flex items-start gap-2 text-emerald-800 dark:text-emerald-200">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold block">التصحيح من الكتاب:</span>
                      <span>{m.correctAnswer}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {m.explanation ? (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed flex-1 min-w-[180px]">
                      {m.explanation}
                    </p>
                  ) : (
                    <span />
                  )}
                  {onReviewLesson && (
                    <button
                      type="button"
                      onClick={() => onReviewLesson(m.subjectId, m.lessonId, m.prompt)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-extrabold text-emerald-700 dark:text-emerald-300 hover:border-emerald-500 min-h-[36px] shrink-0"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>راجع الدرس</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <section className="rounded-3xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 p-6 text-center space-y-2">
          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
          <h3 className="font-display text-base font-bold text-emerald-900 dark:text-emerald-100">
            جولة مثالية بلا أخطاء!
          </h3>
          <p className="text-xs text-emerald-800 dark:text-emerald-200">
            جميع إجاباتك مطابقة لمحتوى الكتاب المدرسي. جرّب مستوى أصعب أو تحدياً جديداً!
          </p>
        </section>
      )}
    </div>
  );
};
