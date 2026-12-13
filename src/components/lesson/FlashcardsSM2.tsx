import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, HelpCircle, RotateCcw } from 'lucide-react';
import { useVoiceEncouragement } from '../../hooks/useVoiceEncouragement';
import { formatNextReviewLabel, isCardDue } from '../../services/sm2';
import { useActiveProgress, useAppStore } from '../../store/useAppStore';
import type { FlashcardItem } from '../../types/curriculum';
import { MathText } from '../MathText';

interface FlashcardsSM2Props {
  cards: FlashcardItem[];
}

export const FlashcardsSM2: React.FC<FlashcardsSM2Props> = ({ cards }) => {
  const progress = useActiveProgress();
  const reviewFlashcard = useAppStore((s) => s.reviewFlashcard);
  const { encourageAnswer, encourageEvent } = useVoiceEncouragement();

  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);

  if (!cards.length) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500">
        لا توجد بطاقات تعليمية مسجلة لهذا الدرس.
      </div>
    );
  }

  const safeIndex = Math.min(index, cards.length - 1);
  const card = cards[safeIndex];
  const sm2State = progress.flashcardsSM2[card.id];
  const dueCount = cards.filter((c) => isCardDue(progress.flashcardsSM2[c.id])).length;

  const handleGrade = async (quality: 1 | 3 | 4 | 5) => {
    reviewFlashcard(card.id, quality);
    setFlipped(false);
    setShowHint(false);
    if (safeIndex < cards.length - 1) {
      await encourageAnswer(quality >= 3, { maxWaitMs: 1200 });
      setIndex((i) => Math.min(i + 1, cards.length - 1));
    } else {
      await encourageEvent('complete', { maxWaitMs: 2500 });
    }
  };

  const goPrev = () => {
    setFlipped(false);
    setShowHint(false);
    setIndex((i) => Math.max(0, i - 1));
  };

  const goNext = () => {
    setFlipped(false);
    setShowHint(false);
    setIndex((i) => Math.min(cards.length - 1, i + 1));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-slate-600 dark:text-slate-300 tabular-nums">
        <span>
          البطاقة {safeIndex + 1} من {cards.length} · مستحقة الآن: {dueCount}
        </span>
        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
          {formatNextReviewLabel(sm2State)}
        </span>
      </div>

      {/* 3D Flippable Card */}
      <div className="perspective-1000">
        <button
          type="button"
          onClick={() => setFlipped((f) => !f)}
          className="w-full text-center relative min-h-[240px] sm:min-h-[260px] rounded-3xl transition-transform duration-300 preserve-3d cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          style={{ transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)' }}
        >
          {/* Front */}
          <div className="absolute inset-0 backface-hidden rounded-3xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-6 sm:p-8 flex flex-col items-center justify-center gap-4">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              السؤال — اضغط لقلب البطاقة
            </span>
            <div className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-relaxed max-w-xl">
              <MathText text={card.front} />
            </div>
          </div>

          {/* Back */}
          <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-3xl border border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 p-6 sm:p-8 flex flex-col items-center justify-center gap-4">
            <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
              الإجابة النموذجية
            </span>
            <div className="text-lg sm:text-xl font-bold text-emerald-950 dark:text-emerald-50 leading-relaxed max-w-xl whitespace-pre-line">
              <MathText text={card.back} />
            </div>
          </div>
        </button>
      </div>

      {/* Hint & Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goPrev}
            disabled={safeIndex === 0}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-40 min-h-[44px]"
          >
            <ChevronRight className="w-4 h-4" />
            <span>السابقة</span>
          </button>
          <button
            type="button"
            onClick={goNext}
            disabled={safeIndex === cards.length - 1}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-40 min-h-[44px]"
          >
            <span>التالية</span>
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          {card.hint && (
            <button
              type="button"
              onClick={() => setShowHint((h) => !h)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-xs font-semibold min-h-[44px]"
            >
              <HelpCircle className="w-4 h-4" />
              <span>{showHint ? 'إخفاء التلميح' : 'تلميح'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold min-h-[44px]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>اقلب البطاقة</span>
          </button>
        </div>
      </div>

      {showHint && card.hint && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
          <MathText text={card.hint} />
        </div>
      )}

      {/* SM-2 Rating Controls */}
      <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
        <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-3">
          قيّم تذكرك للإجابة لحساب موعد المراجعة الذكي (خوارزمية SM-2):
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={() => handleGrade(1)}
            className="px-3 py-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 text-xs sm:text-sm font-bold hover:bg-rose-100 transition-colors min-h-[48px]"
          >
            نسيتها (غداً)
          </button>
          <button
            type="button"
            onClick={() => handleGrade(3)}
            className="px-3 py-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 text-xs sm:text-sm font-bold hover:bg-amber-100 transition-colors min-h-[48px]"
          >
            صعبة
          </button>
          <button
            type="button"
            onClick={() => handleGrade(4)}
            className="px-3 py-3 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-200 text-xs sm:text-sm font-bold hover:bg-sky-100 transition-colors min-h-[48px]"
          >
            جيدة (+10 ن)
          </button>
          <button
            type="button"
            onClick={() => handleGrade(5)}
            className="px-3 py-3 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm font-bold hover:bg-emerald-100 transition-colors min-h-[48px]"
          >
            سهلة جداً (+10 ن)
          </button>
        </div>
      </div>
    </div>
  );
};
