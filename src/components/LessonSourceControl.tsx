import { AlertCircle, BookOpen, RefreshCw, Sparkles } from 'lucide-react';
import type { LessonSourceType } from '../types/curriculum';

export const LESSON_SOURCE_META: Record<
  LessonSourceType,
  {
    id: LessonSourceType;
    shortLabel: string;
    label: string;
    badgeLabel: string;
    description: string;
  }
> = {
  book: {
    id: 'book',
    shortLabel: 'الكتاب والدليل',
    label: 'الكتاب والدليل (الرسمي)',
    badgeLabel: 'كتاب',
    description: 'المحتوى المستخرج من كتاب التلميذ ودليل الأستاذ',
  },
  updated: {
    id: 'updated',
    shortLabel: 'آخر تحديث',
    label: 'آخر تحديث',
    badgeLabel: 'محدّث',
    description: 'النسخة الأحدث بعد تعديلك أو استيراد محتوى جديد',
  },
  ai: {
    id: 'ai',
    shortLabel: 'ذكاء اصطناعي',
    label: 'توليد بالذكاء الاصطناعي',
    badgeLabel: 'مولَّد',
    description: 'دروس وأسئلة مولَّدة بالذكاء الاصطناعي وتخضع لمراجعتك',
  },
};

export function formatShortDateAr(ts?: number): string {
  if (!ts) return '';
  try {
    return new Intl.DateTimeFormat('ar-DZ', {
      month: 'short',
      day: 'numeric',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toISOString().slice(0, 10);
  }
}

interface LessonSourceControlProps {
  value: LessonSourceType;
  onChange: (next: LessonSourceType) => void;
  compact?: boolean;
  darkMode?: boolean;
  label?: string;
}

export function LessonSourceControl({
  value,
  onChange,
  compact = false,
  darkMode = false,
  label = 'مصدر الدروس',
}: LessonSourceControlProps) {
  const options: LessonSourceType[] = ['book', 'updated', 'ai'];

  const renderIcon = (id: LessonSourceType) => {
    if (id === 'book') return <BookOpen className="w-3.5 h-3.5 shrink-0" />;
    if (id === 'updated') return <RefreshCw className="w-3.5 h-3.5 shrink-0" />;
    return <Sparkles className="w-3.5 h-3.5 shrink-0" />;
  };

  return (
    <div className="w-full" dir="rtl">
      {!compact && label && (
        <div className="flex items-center justify-between mb-1.5 px-0.5">
          <span
            className={`text-xs font-extrabold ${
              darkMode ? 'text-slate-300' : 'text-slate-600'
            }`}
          >
            {label}
          </span>
          <span
            className={`text-[11px] ${
              darkMode ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            {LESSON_SOURCE_META[value].shortLabel}
          </span>
        </div>
      )}

      <div
        role="radiogroup"
        aria-label={label}
        className={`grid grid-cols-3 gap-1 p-1 rounded-2xl border ${
          darkMode
            ? 'bg-slate-900/90 border-slate-700'
            : 'bg-slate-100/90 border-slate-200'
        }`}
      >
        {options.map((opt) => {
          const active = value === opt;
          const meta = LESSON_SOURCE_META[opt];
          const activeClass =
            opt === 'book'
              ? 'bg-emerald-600 text-white shadow-sm'
              : opt === 'updated'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'bg-indigo-600 text-white shadow-sm';

          return (
            <button
              key={opt}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(opt)}
              className={`flex items-center justify-center gap-1 rounded-xl font-bold transition-all ${
                compact ? 'px-2 py-1.5 text-[11px]' : 'px-2.5 py-2 text-xs'
              } ${
                active
                  ? activeClass
                  : darkMode
                    ? 'text-slate-300 hover:bg-slate-800'
                    : 'text-slate-600 hover:bg-white/70'
              }`}
            >
              {renderIcon(opt)}
              <span className="truncate">{meta.shortLabel}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface LessonSourceBadgeProps {
  source?: LessonSourceType;
  version?: number;
  updatedAt?: number;
  approved?: boolean;
  compact?: boolean;
  darkMode?: boolean;
}

export function LessonSourceBadge({
  source = 'book',
  version,
  updatedAt,
  approved = true,
  compact = false,
  darkMode = false,
}: LessonSourceBadgeProps) {
  if (source === 'book') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold border ${
          darkMode
            ? 'bg-emerald-950/60 border-emerald-800/70 text-emerald-300'
            : 'bg-emerald-50 border-emerald-200 text-emerald-700'
        }`}
      >
        <BookOpen className="w-3 h-3 shrink-0" />
        <span>كتاب</span>
      </span>
    );
  }

  if (source === 'updated') {
    const dateStr = formatShortDateAr(updatedAt);
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold border ${
          darkMode
            ? 'bg-sky-950/60 border-sky-800/70 text-sky-300'
            : 'bg-sky-50 border-sky-200 text-sky-700'
        }`}
      >
        <RefreshCw className="w-3 h-3 shrink-0" />
        <span>
          محدّث{version ? ` v${version}` : ''}
          {!compact && dateStr ? ` · ${dateStr}` : ''}
        </span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold border ${
        darkMode
          ? 'bg-indigo-950/70 border-indigo-700/80 text-indigo-300'
          : 'bg-indigo-50 border-indigo-200 text-indigo-700'
      }`}
    >
      <Sparkles className="w-3 h-3 shrink-0" />
      <span>
        {approved ? 'مولَّد (معتمد)' : compact ? 'مولَّد، راجعه' : 'مولَّد، راجعه على الكتاب'}
      </span>
    </span>
  );
}

interface MissingSourceBannerProps {
  requestedSource: LessonSourceType;
  actualSource?: LessonSourceType;
  message?: string;
  onGenerateLesson?: () => void;
  generateLabel?: string;
  darkMode?: boolean;
}

export function MissingSourceBanner({
  requestedSource,
  actualSource,
  message,
  onGenerateLesson,
  generateLabel = 'ولّد هذا الدرس',
  darkMode = false,
}: MissingSourceBannerProps) {
  const defaultMsg =
    requestedSource === 'ai'
      ? `لم يُولَّد هذا الدرس بالذكاء الاصطناعي بعد.${actualSource === 'book' ? ' يُعرض حالياً محتوى الكتاب الرسمي.' : ''}`
      : requestedSource === 'updated'
        ? `لا توجد نسخة محدّثة لهذا الدرس بعد.${actualSource ? ' يُعرض أقرب مصدر متاح حالياً.' : ''}`
        : 'محتوى الكتاب الرسمي لهذا الدرس غير مكتمل بعد.';

  return (
    <div
      dir="rtl"
      className={`flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl border text-xs ${
        darkMode
          ? 'bg-amber-950/40 border-amber-800/60 text-amber-200'
          : 'bg-amber-50 border-amber-200 text-amber-900'
      }`}
    >
      <div className="flex items-start gap-2 min-w-0 flex-1">
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
        <p className="leading-relaxed font-semibold">{message || defaultMsg}</p>
      </div>
      {onGenerateLesson && (
        <button
          type="button"
          onClick={onGenerateLesson}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-sm transition-colors shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{generateLabel}</span>
        </button>
      )}
    </div>
  );
}
