import React, { useState } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, Eye, EyeOff } from 'lucide-react';
import type { TimelineEntry } from '../../types/curriculum';
import { MathText } from '../MathText';

interface InteractiveTimelineProps {
  entries: TimelineEntry[];
}

export const InteractiveTimeline: React.FC<InteractiveTimelineProps> = ({ entries }) => {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [hideDatesQuiz, setHideDatesQuiz] = useState(false);
  const [revealedDates, setRevealedDates] = useState<Record<number, boolean>>({});

  if (!entries.length) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500">
        لا توجد أحداث زمنية مسجلة لهذا الدرس.
      </div>
    );
  }

  const active = entries[selectedIdx] ?? entries[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-emerald-600" />
            <span>الخريطة الزمنية التفاعلية للأحداث</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            اضغط على أي محطة على السلم الزمني لاستكشاف التاريخ والحدث وأهميته من الكتاب المدرسي
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setHideDatesQuiz((v) => !v);
            setRevealedDates({});
          }}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-bold min-h-[40px] transition-colors ${
            hideDatesQuiz
              ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          {hideDatesQuiz ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          <span>{hideDatesQuiz ? 'إظهار جميع التواريخ' : 'اختبر حفظك: إخفاء التواريخ'}</span>
        </button>
      </div>

      {/* Horizontal Scrollable Chronological Track */}
      <div className="overflow-x-auto pb-2 no-scrollbar">
        <div className="flex items-stretch gap-3 min-w-max py-2">
          {entries.map((item, idx) => {
            const isSelected = idx === selectedIdx;
            const isDateShown = !hideDatesQuiz || revealedDates[idx];

            return (
              <button
                key={`${item.date}_${idx}`}
                type="button"
                onClick={() => setSelectedIdx(idx)}
                className={`relative text-right w-48 p-3.5 rounded-2xl border transition-all flex flex-col justify-between min-h-[96px] ${
                  isSelected
                    ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/50 ring-2 ring-emerald-500/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 hover:border-emerald-400'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {isDateShown ? item.date : 'تاريخ مخفي؟'}
                  </span>
                  <span className="w-6 h-6 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold flex items-center justify-center tabular-nums">
                    {idx + 1}
                  </span>
                </div>
                <p className="text-xs font-bold text-slate-900 dark:text-white line-clamp-2 mt-2">
                  <MathText text={item.event} />
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Milestone Spotlight */}
      <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 p-5 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-extrabold tabular-nums">
              {!hideDatesQuiz || revealedDates[selectedIdx] ? active.date : '???'}
            </span>
            {hideDatesQuiz && !revealedDates[selectedIdx] && (
              <button
                type="button"
                onClick={() => setRevealedDates((prev) => ({ ...prev, [selectedIdx]: true }))}
                className="text-xs font-bold text-amber-700 dark:text-amber-300 underline"
              >
                اكشف التاريخ للتحقق
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={selectedIdx === 0}
              onClick={() => setSelectedIdx((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold disabled:opacity-40 min-h-[36px]"
            >
              <ChevronRight className="w-4 h-4" />
              <span>السابق</span>
            </button>
            <button
              type="button"
              disabled={selectedIdx === entries.length - 1}
              onClick={() => setSelectedIdx((i) => Math.min(entries.length - 1, i + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold disabled:opacity-40 min-h-[36px]"
            >
              <span>التالي</span>
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        </div>

        <h4 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
          <MathText text={active.event} />
        </h4>
        <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
          <strong className="text-emerald-800 dark:text-emerald-300">الأهمية التاريخية: </strong>
          <MathText text={active.significance} />
        </p>
      </div>
    </div>
  );
};
