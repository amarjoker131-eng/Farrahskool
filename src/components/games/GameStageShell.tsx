import React from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Heart,
  Sparkles,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { LocalAiToggleControl } from '../LocalAiControls';

export type SubjectThemeKey =
  | 'history'
  | 'geography'
  | 'civic'
  | 'science'
  | 'math'
  | 'arabic'
  | 'french'
  | 'english';

export interface SubjectThemeConfig {
  key: SubjectThemeKey;
  label: string;
  stageBg: string;
  calmBg: string;
  gradientBar: string;
  borderGradient: string;
  badgeBg: string;
  accentText: string;
  chipActive: string;
  ringColor: string;
}

export function resolveSubjectTheme(subjectId?: string, subjectName?: string): SubjectThemeConfig {
  const id = (subjectId ?? '').toLowerCase();
  const name = subjectName ?? '';

  if (id.includes('civic') || name.includes('المدنية')) {
    return {
      key: 'civic',
      label: 'التربية المدنية',
      stageBg:
        'bg-gradient-to-b from-teal-50/90 via-violet-50/60 to-slate-50 dark:from-slate-950 dark:via-violet-950/25 dark:to-slate-950',
      calmBg:
        'bg-gradient-to-b from-slate-50 via-teal-50/40 to-slate-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950',
      gradientBar: 'from-teal-500 to-violet-600',
      borderGradient: 'from-teal-400 via-cyan-500 to-violet-500',
      badgeBg: 'bg-gradient-to-br from-teal-500 to-violet-600 text-white',
      accentText: 'text-teal-700 dark:text-teal-300',
      chipActive: 'bg-teal-600 text-white border-teal-600',
      ringColor: '#0d9488',
    };
  }

  if (id.includes('geo') || name.includes('الجغرافيا')) {
    return {
      key: 'geography',
      label: 'الجغرافيا',
      stageBg:
        'bg-gradient-to-b from-emerald-50/90 via-sky-50/70 to-slate-50 dark:from-slate-950 dark:via-emerald-950/25 dark:to-slate-950',
      calmBg:
        'bg-gradient-to-b from-slate-50 via-emerald-50/40 to-slate-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950',
      gradientBar: 'from-emerald-500 to-sky-500',
      borderGradient: 'from-emerald-400 via-teal-500 to-sky-500',
      badgeBg: 'bg-gradient-to-br from-emerald-500 to-sky-600 text-white',
      accentText: 'text-emerald-700 dark:text-emerald-300',
      chipActive: 'bg-emerald-600 text-white border-emerald-600',
      ringColor: '#059669',
    };
  }

  if (id.includes('sci') || name.includes('العلوم') || name.includes('العلمية') || name.includes('طبيعة')) {
    return {
      key: 'science',
      label: subjectName || 'العلوم',
      stageBg:
        'bg-gradient-to-b from-cyan-50/90 via-emerald-50/60 to-slate-50 dark:from-slate-950 dark:via-cyan-950/25 dark:to-slate-950',
      calmBg:
        'bg-gradient-to-b from-slate-50 via-cyan-50/35 to-slate-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950',
      gradientBar: 'from-cyan-500 to-emerald-600',
      borderGradient: 'from-cyan-400 via-teal-500 to-emerald-500',
      badgeBg: 'bg-gradient-to-br from-cyan-500 to-emerald-600 text-white',
      accentText: 'text-cyan-700 dark:text-cyan-300',
      chipActive: 'bg-cyan-600 text-white border-cyan-600',
      ringColor: '#0891b2',
    };
  }

  if (id.includes('math') || id.includes('ge_') || name.includes('رياضيات') || name.includes('المحاسبي')) {
    return {
      key: 'math',
      label: subjectName || 'الرياضيات',
      stageBg:
        'bg-gradient-to-b from-indigo-50/90 via-sky-50/60 to-slate-50 dark:from-slate-950 dark:via-indigo-950/25 dark:to-slate-950',
      calmBg:
        'bg-gradient-to-b from-slate-50 via-indigo-50/35 to-slate-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950',
      gradientBar: 'from-indigo-500 to-sky-600',
      borderGradient: 'from-indigo-400 via-blue-500 to-sky-500',
      badgeBg: 'bg-gradient-to-br from-indigo-500 to-sky-600 text-white',
      accentText: 'text-indigo-700 dark:text-indigo-300',
      chipActive: 'bg-indigo-600 text-white border-indigo-600',
      ringColor: '#4f46e5',
    };
  }

  if (id.includes('french') || id.includes('_fr') || name.includes('الفرنسية')) {
    return {
      key: 'french',
      label: 'الفرنسية',
      stageBg:
        'bg-gradient-to-b from-sky-50/90 via-indigo-50/60 to-slate-50 dark:from-slate-950 dark:via-sky-950/25 dark:to-slate-950',
      calmBg:
        'bg-gradient-to-b from-slate-50 via-sky-50/35 to-slate-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950',
      gradientBar: 'from-sky-500 to-indigo-600',
      borderGradient: 'from-sky-400 via-blue-500 to-indigo-500',
      badgeBg: 'bg-gradient-to-br from-sky-500 to-indigo-600 text-white',
      accentText: 'text-sky-700 dark:text-sky-300',
      chipActive: 'bg-sky-600 text-white border-sky-600',
      ringColor: '#0284c7',
    };
  }

  if (id.includes('english') || id.includes('_en') || name.includes('الإنجليزية')) {
    return {
      key: 'english',
      label: 'الإنجليزية',
      stageBg:
        'bg-gradient-to-b from-rose-50/90 via-amber-50/55 to-slate-50 dark:from-slate-950 dark:via-rose-950/25 dark:to-slate-950',
      calmBg:
        'bg-gradient-to-b from-slate-50 via-rose-50/35 to-slate-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950',
      gradientBar: 'from-rose-500 to-amber-500',
      borderGradient: 'from-rose-400 via-pink-500 to-amber-500',
      badgeBg: 'bg-gradient-to-br from-rose-500 to-amber-600 text-white',
      accentText: 'text-rose-700 dark:text-rose-300',
      chipActive: 'bg-rose-600 text-white border-rose-600',
      ringColor: '#e11d48',
    };
  }

  if (id.includes('arabic') || id.includes('_ar') || name.includes('العربية')) {
    return {
      key: 'arabic',
      label: 'اللغة العربية',
      stageBg:
        'bg-gradient-to-b from-amber-50/90 via-emerald-50/55 to-slate-50 dark:from-slate-950 dark:via-amber-950/20 dark:to-slate-950',
      calmBg:
        'bg-gradient-to-b from-slate-50 via-amber-50/35 to-slate-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950',
      gradientBar: 'from-amber-500 to-emerald-600',
      borderGradient: 'from-amber-400 via-orange-400 to-emerald-500',
      badgeBg: 'bg-gradient-to-br from-amber-500 to-emerald-600 text-white',
      accentText: 'text-amber-700 dark:text-amber-300',
      chipActive: 'bg-amber-600 text-white border-amber-600',
      ringColor: '#d97706',
    };
  }

  // Default: History (gold -> orange)
  return {
    key: 'history',
    label: 'التاريخ',
    stageBg:
      'bg-gradient-to-b from-amber-50/95 via-orange-50/65 to-slate-50 dark:from-slate-950 dark:via-amber-950/20 dark:to-slate-950',
    calmBg:
      'bg-gradient-to-b from-slate-50 via-amber-50/35 to-slate-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950',
    gradientBar: 'from-amber-400 to-orange-500',
    borderGradient: 'from-amber-400 via-orange-400 to-amber-500',
    badgeBg: 'bg-gradient-to-br from-amber-500 to-orange-600 text-white',
    accentText: 'text-amber-700 dark:text-amber-300',
    chipActive: 'bg-amber-600 text-white border-amber-600',
    ringColor: '#ea580c',
  };
}

/**
 * Computes comfortable font sizing so short prompts feel bold and longer textbook texts stay readable without overflowing.
 */
export function getAdaptiveTextClass(text: string): string {
  const len = text.trim().length;
  if (len <= 38) return 'text-base sm:text-2xl font-extrabold leading-relaxed';
  if (len <= 75) return 'text-sm sm:text-xl font-bold leading-[1.8]';
  if (len <= 135) return 'text-xs sm:text-lg font-bold leading-[1.8]';
  return 'text-xs sm:text-base font-bold leading-[1.75]';
}

export const OPTION_PALETTES = [
  {
    letter: 'أ',
    idle: 'bg-sky-50/95 dark:bg-sky-950/40 border-sky-300 dark:border-sky-700/80 text-sky-950 dark:text-sky-100 hover:border-sky-500',
    badge: 'bg-sky-600 text-white',
  },
  {
    letter: 'ب',
    idle: 'bg-amber-50/95 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/80 text-amber-950 dark:text-amber-100 hover:border-amber-500',
    badge: 'bg-amber-600 text-white',
  },
  {
    letter: 'ج',
    idle: 'bg-violet-50/95 dark:bg-violet-950/40 border-violet-300 dark:border-violet-700/80 text-violet-950 dark:text-violet-100 hover:border-violet-500',
    badge: 'bg-violet-600 text-white',
  },
  {
    letter: 'د',
    idle: 'bg-teal-50/95 dark:bg-teal-950/40 border-teal-300 dark:border-teal-700/80 text-teal-950 dark:text-teal-100 hover:border-teal-500',
    badge: 'bg-teal-600 text-white',
  },
];

/** Subtle low-opacity decorative SVG background motif per subject */
export const SubjectDecorativePattern: React.FC<{ themeKey: SubjectThemeKey }> = ({ themeKey }) => {
  const patternId =
    themeKey === 'geography' || themeKey === 'science'
      ? 'pat-geo'
      : themeKey === 'civic' || themeKey === 'math' || themeKey === 'french'
        ? 'pat-civic'
        : 'pat-history';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden opacity-[0.05] dark:opacity-[0.045]"
    >
      <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
        <defs>
          {patternId === 'pat-history' && (
            <pattern id="pat-history" width="64" height="64" patternUnits="userSpaceOnUse">
              <path
                d="M32 6 L39 25 L58 32 L39 39 L32 58 L25 39 L6 32 L25 25 Z"
                fill="none"
                stroke="#d97706"
                strokeWidth="1.4"
              />
              <circle cx="32" cy="32" r="10" fill="none" stroke="#ea580c" strokeWidth="1" />
            </pattern>
          )}
          {patternId === 'pat-geo' && (
            <pattern id="pat-geo" width="72" height="72" patternUnits="userSpaceOnUse">
              <circle cx="36" cy="36" r="24" fill="none" stroke="#059669" strokeWidth="1.2" strokeDasharray="4 3" />
              <circle cx="36" cy="36" r="12" fill="none" stroke="#0284c7" strokeWidth="1" />
              <path d="M36 4 L36 68 M4 36 L68 36" stroke="#059669" strokeWidth="0.9" strokeOpacity="0.6" />
            </pattern>
          )}
          {patternId === 'pat-civic' && (
            <pattern id="pat-civic" width="68" height="68" patternUnits="userSpaceOnUse">
              <polygon
                points="34,8 58,22 58,46 34,60 10,46 10,22"
                fill="none"
                stroke="#0d9488"
                strokeWidth="1.3"
              />
              <circle cx="34" cy="34" r="7" fill="none" stroke="#7c3aed" strokeWidth="1.2" />
            </pattern>
          )}
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      </svg>
    </div>
  );
};

/** Lightweight celebratory burst of stars/confetti on correct answer */
export const ConfettiBurst: React.FC<{ active: boolean }> = ({ active }) => {
  if (!active) return null;
  const particles = [
    { x: -65, y: -45, color: '#10b981', delay: 0 },
    { x: 65, y: -40, color: '#f59e0b', delay: 0.03 },
    { x: -45, y: 38, color: '#0ea5e9', delay: 0.05 },
    { x: 52, y: 42, color: '#8b5cf6', delay: 0.04 },
    { x: 0, y: -58, color: '#f97316', delay: 0.02 },
    { x: -82, y: 4, color: '#14b8a6', delay: 0.06 },
    { x: 82, y: -4, color: '#eab308', delay: 0.05 },
  ];

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center">
      {particles.map((p, i) => (
        <motion.span
          key={i}
          initial={{ opacity: 1, x: 0, y: 0, scale: 0.6 }}
          animate={{ opacity: 0, x: p.x, y: p.y, scale: 1.35, rotate: 140 }}
          transition={{ duration: 0.65, delay: p.delay, ease: 'easeOut' }}
          className="absolute w-3 h-3 rounded-sm"
          style={{ backgroundColor: p.color }}
        />
      ))}
    </div>
  );
};

interface GameStageShellProps {
  theme: SubjectThemeConfig;
  currentStep: number;
  totalSteps: number;
  progressLabel?: string;
  score: number;
  hearts?: number;
  maxHearts?: number;
  timerSeconds?: number;
  muted: boolean;
  onToggleMute: () => void;
  onExit: () => void;
  extraHudSlot?: React.ReactNode;
  children: React.ReactNode;
}

export const GameStageShell: React.FC<GameStageShellProps> = ({
  theme,
  currentStep,
  totalSteps,
  progressLabel,
  score,
  hearts = 3,
  maxHearts = 3,
  timerSeconds,
  muted,
  onToggleMute,
  onExit,
  extraHudSlot,
  children,
}) => {
  const pct = totalSteps > 0 ? Math.min(100, Math.round((currentStep / totalSteps) * 100)) : 0;

  return (
    <div
      className={`fixed inset-0 z-40 h-[100dvh] w-full overflow-hidden flex flex-col ${theme.stageBg}`}
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <SubjectDecorativePattern themeKey={theme.key} />

      {/* Zone 1: Compact Top HUD (~56px) */}
      <header className="relative z-10 h-14 shrink-0 px-3 sm:px-6 flex items-center justify-between gap-2.5 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <button
          type="button"
          onClick={onExit}
          aria-label="العودة لقائمة الألعاب"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 min-h-[38px] shrink-0"
        >
          <ArrowRight className="w-4 h-4" />
          <span className="hidden sm:inline">خروج</span>
        </button>

        {/* Colored Progress Track */}
        <div className="flex-1 max-w-md flex flex-col gap-1 min-w-0">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
            <span className="truncate">{progressLabel ?? `${currentStep}/${totalSteps}`}</span>
            {typeof timerSeconds === 'number' && (
              <span
                className={`font-mono-data font-extrabold ${
                  timerSeconds <= 10 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                {timerSeconds} ث
              </span>
            )}
          </div>
          <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full bg-gradient-to-l ${theme.gradientBar} transition-all duration-300`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {/* Score, Hearts, Optional Extra & Mute */}
        <div className="flex items-center gap-2 shrink-0">
          {extraHudSlot}

          {/* Hearts: compact count on small mobile, 3 heart icons on sm+ */}
          <div
            className="flex sm:hidden items-center gap-0.5 px-2 py-1 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-extrabold text-rose-600 dark:text-rose-300 tabular-nums"
            aria-label={`القلوب المتبقية ${hearts}`}
          >
            <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500" />
            <span>{hearts}</span>
          </div>
          <div className="hidden sm:flex items-center gap-0.5" aria-label={`القلوب المتبقية ${hearts}`}>
            {Array.from({ length: maxHearts }).map((_, i) => (
              <Heart
                key={i}
                className={`w-4 h-4 transition-colors ${
                  i < hearts
                    ? 'fill-rose-500 text-rose-500'
                    : 'fill-slate-200 text-slate-300 dark:fill-slate-800 dark:text-slate-700'
                }`}
              />
            ))}
          </div>

          <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs font-extrabold text-amber-800 dark:text-amber-200 tabular-nums">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>{score}</span>
          </div>

          <LocalAiToggleControl variant="inline" showBadge={false} />

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Non-Scrolling Theater Arena */}
      <div className="relative z-10 flex-1 min-h-0 w-full max-w-3xl mx-auto px-3 sm:px-5 py-2.5 sm:py-3.5 flex flex-col overflow-hidden">
        {children}
      </div>
    </div>
  );
};

interface FeedbackBottomSheetProps {
  open: boolean;
  isCorrect: boolean;
  correctAnswer: string;
  explanation: string;
  nextLabel: string;
  onNext: () => void;
  onReviewLesson?: () => void;
  reviewLessonLabel?: string;
}

export const FeedbackBottomSheet: React.FC<FeedbackBottomSheetProps> = ({
  open,
  isCorrect,
  correctAnswer,
  explanation,
  nextLabel,
  onNext,
  onReviewLesson,
  reviewLessonLabel = 'راجع الدرس',
}) => {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ y: '100%', opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '100%', opacity: 0 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          className="fixed inset-x-0 bottom-0 z-50 px-3 sm:px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          <div
            className={`max-w-3xl mx-auto rounded-3xl border-2 p-4 sm:p-5 shadow-2xl backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              isCorrect
                ? 'bg-emerald-50/95 dark:bg-emerald-950/95 border-emerald-500 text-emerald-950 dark:text-emerald-50'
                : 'bg-rose-50/95 dark:bg-rose-950/95 border-rose-400 text-rose-950 dark:text-rose-50'
            }`}
          >
            <div className="flex items-start gap-3 min-w-0">
              {isCorrect ? (
                <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-extrabold">
                  {isCorrect ? 'إجابة صحيحة! أحسنت' : `الصحيح: «${correctAnswer}»`}
                </p>
                <p className="text-xs opacity-90 line-clamp-2 leading-relaxed">{explanation}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!isCorrect && onReviewLesson && (
                <button
                  type="button"
                  onClick={onReviewLesson}
                  className="px-4 py-3 rounded-2xl border-2 border-rose-300 dark:border-rose-700 bg-white/90 dark:bg-slate-900/90 text-rose-700 dark:text-rose-200 text-xs sm:text-sm font-extrabold min-h-[46px] hover:bg-white transition-colors"
                >
                  {reviewLessonLabel}
                </button>
              )}
              <button
                type="button"
                onClick={onNext}
                className={`px-6 py-3 rounded-2xl text-sm font-extrabold text-white shrink-0 min-h-[46px] transition-transform active:scale-[0.97] ${
                  isCorrect ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {nextLabel}
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
