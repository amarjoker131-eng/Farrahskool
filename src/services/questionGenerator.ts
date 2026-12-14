import { findRelevantCardIndex, getEnrichedSubjectsForStudent, hasMeaningfulContent, resolveLessonBySource } from './lessonRepository';
import type {
  CurriculumLesson,
  CurriculumSubject,
  EducationLevel,
  GameDifficulty,
  HighSchoolStream,
  LessonSourceType,
  StudentProgress,
  TermNumber,
  UnifiedQuestionItem,
} from '../types/curriculum';

export type GameSubjectFilter = 'all' | 'history' | 'geography' | 'civic' | 'other';

export interface UnifiedLessonCollectionEntry {
  subject: CurriculumSubject;
  category: Exclude<GameSubjectFilter, 'all'>;
  lesson: CurriculumLesson;
  term: TermNumber;
  requestedSource: LessonSourceType;
  actualSource: LessonSourceType;
  isFallback: boolean;
}

export function classifySubjectCategory(subject: CurriculumSubject): Exclude<GameSubjectFilter, 'all'> {
  const id = subject.id.toLowerCase();
  const name = subject.name;
  if (id.includes('civic') || name.includes('المدنية')) return 'civic';
  if (id.includes('geography') || (name.includes('الجغرافيا') && !name.includes('التاريخ'))) {
    return 'geography';
  }
  if (id.includes('history') || id.includes('hist_geo') || name.includes('التاريخ')) {
    return 'history';
  }
  return 'other';
}

export function collectUnifiedLessons(params: {
  subjects: CurriculumSubject[];
  preferredSource?: LessonSourceType;
  level?: EducationLevel;
  grade?: number;
  stream?: HighSchoolStream;
  category?: GameSubjectFilter | 'all';
  term?: TermNumber | 'all';
  lessonId?: string | 'all';
  includeNonHgc?: boolean;
}): {
  entries: UnifiedLessonCollectionEntry[];
  fallbackCount: number;
  missingRequestedCount: number;
} {
  const {
    subjects,
    preferredSource = 'book',
    level,
    grade,
    stream,
    category = 'all',
    term = 'all',
    lessonId = 'all',
    includeNonHgc = true,
  } = params;

  const enrichedSubjects =
    level && grade
      ? getEnrichedSubjectsForStudent(subjects, level, grade, stream)
      : subjects;

  const entries: UnifiedLessonCollectionEntry[] = [];
  const seenLessonIds = new Set<string>();
  let fallbackCount = 0;
  let missingRequestedCount = 0;

  for (const subject of enrichedSubjects) {
    const subjCat = classifySubjectCategory(subject);
    if (!includeNonHgc && subjCat === 'other') continue;
    if (category !== 'all' && subjCat !== category) continue;

    ([1, 2, 3] as TermNumber[]).forEach((t) => {
      if (term !== 'all' && t !== term) return;
      for (const rawLesson of subject.lessonsByTerm?.[t] ?? []) {
        if (!rawLesson || seenLessonIds.has(rawLesson.id)) continue;
        if (lessonId !== 'all' && rawLesson.id !== lessonId) continue;

        const resolved = resolveLessonBySource({
          lessonId: rawLesson.id,
          baseLesson: rawLesson,
          preferredSource,
          ctx: {
            level: level ?? subject.levels[0],
            grade: grade ?? subject.grades?.[0] ?? 1,
            stream,
            subjectId: subject.id,
            subjectName: subject.name,
            term: t,
          },
        });
        if (!resolved) continue;

        const lesson = resolved.lesson;
        if (!hasMeaningfulContent(lesson)) continue;

        seenLessonIds.add(lesson.id);
        if (resolved.isFallback) fallbackCount += 1;
        if (!resolved.availableSources.includes(preferredSource)) missingRequestedCount += 1;

        entries.push({
          subject,
          category: subjCat,
          lesson,
          term: t,
          requestedSource: preferredSource,
          actualSource: resolved.actualSource,
          isFallback: resolved.isFallback,
        });
      }
    });
  }

  return { entries, fallbackCount, missingRequestedCount };
}

function normalizePromptKey(text: string): string {
  return text
    .trim()
    .replace(/[«»""()[\]؟?!.,:؛\s]+/g, ' ')
    .toLowerCase();
}

/**
 * Generates unified quiz questions from any CurriculumLesson (book / updated / ai),
 * deduplicating entries, tagging `lessonId`, `sourcePage`, and `cardHint`, and
 * prioritizing items the student previously missed.
 */
export function generateUnifiedQuizQuestions(
  lesson: CurriculumLesson,
  progress?: StudentProgress,
  options: {
    level?: EducationLevel;
    limit?: number;
    difficultyFilter?: GameDifficulty | 'all';
  } = {}
): UnifiedQuestionItem[] {
  const { level = lesson.level ?? 'middle', limit = 12, difficultyFilter = 'all' } = options;
  const pool: UnifiedQuestionItem[] = [];
  const seenPrompts = new Set<string>();
  const seenIds = new Set<string>();

  const pushUnique = (item: UnifiedQuestionItem) => {
    const key = normalizePromptKey(item.question);
    if (!key || seenPrompts.has(key) || seenIds.has(item.id)) return;
    seenPrompts.add(key);
    seenIds.add(item.id);
    const cardHint =
      item.cardHint ?? findRelevantCardIndex(lesson, level, item.question);
    pool.push({
      ...item,
      lessonId: lesson.id,
      sourcePage: item.sourcePage ?? lesson.sourcePage,
      cardHint,
    });
  };

  for (const qb of lesson.questionBank ?? []) {
    pushUnique(qb);
  }

  for (const q of lesson.quiz ?? []) {
    pushUnique({
      ...q,
      questionId: q.id,
      lessonId: lesson.id,
      difficulty: q.type === 'tf' ? 'easy' : q.type === 'order' || q.type === 'match' ? 'hard' : 'medium',
      sourcePage: lesson.sourcePage,
    });
  }

  // Synthesize from keyTerms if quiz bank is short
  const keyTerms = lesson.keyTerms ?? [];
  if (pool.length < 6 && keyTerms.length >= 2) {
    keyTerms.forEach((kt, idx) => {
      if (pool.length >= limit) return;
      const distractors = keyTerms
        .filter((other) => other.term !== kt.term)
        .map((other) => other.term)
        .slice(0, 3);
      if (distractors.length < 2) return;
      const opts = [kt.term, ...distractors].sort((a, b) => a.localeCompare(b));
      pushUnique({
        id: `${lesson.id}_syn_kt_${idx}`,
        questionId: `${lesson.id}_syn_kt_${idx}`,
        lessonId: lesson.id,
        difficulty: 'medium',
        type: 'mcq',
        question: `ما المصطلح أو الشخصية التي يشير إليها التعريف التالي: «${kt.definition}»؟`,
        options: opts,
        correctAnswer: kt.term,
        explanation: `${kt.term}: ${kt.definition}`,
        sourcePage: lesson.sourcePage,
      });
    });
  }

  // Synthesize from timeline if still short
  const timeline = lesson.timeline ?? [];
  if (pool.length < 6 && timeline.length >= 2) {
    timeline.forEach((tl, idx) => {
      if (pool.length >= limit) return;
      const distractors = timeline
        .filter((other) => other.date !== tl.date)
        .map((other) => other.date)
        .slice(0, 3);
      if (distractors.length < 2) return;
      const opts = [tl.date, ...distractors].sort((a, b) => a.localeCompare(b));
      pushUnique({
        id: `${lesson.id}_syn_tl_${idx}`,
        questionId: `${lesson.id}_syn_tl_${idx}`,
        lessonId: lesson.id,
        difficulty: 'easy',
        type: 'mcq',
        question: `في أي تاريخ وقع الحدث التالي: «${tl.event}»؟`,
        options: opts,
        correctAnswer: tl.date,
        explanation: `${tl.event} (${tl.date}): ${tl.significance}`,
        sourcePage: lesson.sourcePage,
      });
    });
  }

  // Synthesize from flashcards if still short
  const flashcards = lesson.flashcards ?? [];
  if (pool.length < 5 && flashcards.length >= 3) {
    flashcards.forEach((fc, idx) => {
      if (pool.length >= limit) return;
      if (fc.back.length > 90) return;
      const distractors = flashcards
        .filter((other) => other.id !== fc.id && other.back !== fc.back && other.back.length <= 90)
        .map((other) => other.back)
        .slice(0, 3);
      if (distractors.length < 2) return;
      const opts = [fc.back, ...distractors].sort((a, b) => a.localeCompare(b));
      pushUnique({
        id: `${lesson.id}_syn_fc_${idx}`,
        questionId: `${lesson.id}_syn_fc_${idx}`,
        lessonId: lesson.id,
        difficulty: 'medium',
        type: 'mcq',
        question: fc.front,
        options: opts,
        correctAnswer: fc.back,
        explanation: `${fc.front} ← ${fc.back}`,
        sourcePage: lesson.sourcePage,
      });
    });
  }

  // Synthesize true/false from commonMistakes if available
  (lesson.commonMistakes ?? []).forEach((cm, idx) => {
    if (pool.length >= limit) return;
    if (cm.length > 140) return;
    pushUnique({
      id: `${lesson.id}_syn_cm_${idx}`,
      questionId: `${lesson.id}_syn_cm_${idx}`,
      lessonId: lesson.id,
      difficulty: 'easy',
      type: 'tf',
      question: `تنبيه مهم حول الدرس — صحيح أم خطأ: من الأخطاء الشائعة التي يجب تجنبها (${cm})؟`,
      options: ['صحيح', 'خطأ'],
      correctAnswer: 'صحيح',
      explanation: `تذكّر دائماً تجنب هذا الخطأ: ${cm}`,
      sourcePage: lesson.sourcePage,
    });
  });

  const filtered =
    difficultyFilter === 'all'
      ? pool
      : pool.filter((q) => q.difficulty === difficultyFilter);

  const sourceList = filtered.length > 0 ? filtered : pool;

  // Prioritize previously missed questions from quiz mistakes or gameMissedItems
  const mistakeIds = new Set(Object.keys(progress?.mistakes ?? {}));
  const gameMissedPrompts = Object.values(progress?.gameMissedItems ?? {})
    .filter((m) => m.lessonId === lesson.id)
    .map((m) => normalizePromptKey(m.prompt));

  const scored = sourceList.map((q, index) => {
    const isDirectMistake = mistakeIds.has(q.id) || mistakeIds.has(q.questionId);
    const normQ = normalizePromptKey(q.question);
    const matchesGameMistake = gameMissedPrompts.some(
      (mp) => mp && (normQ.includes(mp.slice(0, 18)) || mp.includes(normQ.slice(0, 18)))
    );
    const priority = isDirectMistake ? 3 : matchesGameMistake ? 2 : 0;
    return { q, priority, index };
  });

  scored.sort((a, b) => b.priority - a.priority || a.index - b.index);
  return scored.slice(0, limit).map((x) => x.q);
}

/**
 * Helper to boost previously missed game items to the top of generated decks.
 */
export function prioritizeMissedItems<T extends { id: string; lessonId: string }>(
  items: T[],
  progress?: StudentProgress
): T[] {
  if (!progress?.gameMissedItems || Object.keys(progress.gameMissedItems).length === 0) {
    return items;
  }
  const missedMap = progress.gameMissedItems;
  const missedLessons = new Set(Object.values(missedMap).map((m) => m.lessonId));

  return [...items].sort((a, b) => {
    const aDirect = missedMap[a.id] ? 2 : missedLessons.has(a.lessonId) ? 1 : 0;
    const bDirect = missedMap[b.id] ? 2 : missedLessons.has(b.lessonId) ? 1 : 0;
    return bDirect - aDirect;
  });
}
