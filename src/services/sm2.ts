import type { SM2CardState } from '../types/curriculum';

/**
 * خوارزمية التكرار المتباعد SM-2 لحساب موعد المراجعة القادم للبطاقة التعليمية.
 * quality:
 *  1 = نسيتها تماماً (إعادة فورية)
 *  3 = صعبة قليلاً (تذكرتها بصعوبة)
 *  4 = جيدة
 *  5 = سهلة جداً
 */
export function calculateSM2(
  prev: SM2CardState | undefined,
  quality: 1 | 3 | 4 | 5
): SM2CardState {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  let repetitions = prev?.repetitions ?? 0;
  let interval = prev?.interval ?? 0;
  let easeFactor = prev?.easeFactor ?? 2.5;

  if (quality < 3) {
    repetitions = 0;
    interval = 1;
  } else {
    if (repetitions === 0) {
      interval = 1;
    } else if (repetitions === 1) {
      interval = 6;
    } else {
      interval = Math.round(interval * easeFactor);
    }
    repetitions += 1;
  }

  easeFactor = easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  if (easeFactor < 1.3) {
    easeFactor = 1.3;
  }

  return {
    repetitions,
    interval,
    easeFactor: Number(easeFactor.toFixed(2)),
    lastReviewedAt: now,
    nextReviewAt: now + interval * dayMs,
  };
}

export function isCardDue(state: SM2CardState | undefined): boolean {
  if (!state) return true;
  return Date.now() >= state.nextReviewAt;
}

export function formatNextReviewLabel(state: SM2CardState | undefined): string {
  if (!state) return 'جاهزة للمراجعة الآن';
  const diffMs = state.nextReviewAt - Date.now();
  if (diffMs <= 0) return 'مستحقة للمراجعة الآن';
  const days = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  if (days === 1) return 'المراجعة القادمة: غداً';
  return `المراجعة القادمة: بعد ${days} أيام`;
}
