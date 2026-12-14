import type {
  CurriculumLesson,
  CurriculumSubject,
  EducationLevel,
  GameDifficulty,
  HighSchoolStream,
  LessonSourceType,
  MapExerciseData,
  MemoryGameType,
  StudentProgress,
  TermNumber,
} from '../types/curriculum';
import { resolveLessonWithCache } from '../data/curriculumCatalog';
import {
  getEnrichedSubjectsForStudent,
  hasMeaningfulContent,
  resolveLessonBySource,
} from './lessonRepository';
import { prioritizeMissedItems } from './questionGenerator';

export type HgcSubjectCategory = 'all' | 'history' | 'geography' | 'civic' | 'other';

export interface LessonEntryWithContext {
  subject: CurriculumSubject;
  category: Exclude<HgcSubjectCategory, 'all'>;
  lesson: CurriculumLesson;
  term: TermNumber;
  requestedSource?: LessonSourceType;
  actualSource?: LessonSourceType;
  isFallback?: boolean;
}

export interface TimelineOrderCard {
  id: string;
  event: string;
  date: string;
  significance: string;
  lessonId: string;
  lessonTitle: string;
  subjectId: string;
  subjectName: string;
  sourcePage?: string;
  sortKey: number;
}

export interface TimelineOrderRound {
  roundTitle: string;
  lessonId: string;
  lessonTitle: string;
  subjectId: string;
  subjectName: string;
  sourcePage?: string;
  /** Correct chronological order from earliest to latest */
  correctItems: TimelineOrderCard[];
}

export interface WhoAmIQuestion {
  id: string;
  answer: string;
  categoryLabel: string;
  hints: [string, string, string];
  options: string[];
  explanation: string;
  lessonId: string;
  lessonTitle: string;
  subjectId: string;
  subjectName: string;
  sourcePage?: string;
}

export interface MapChallengeRound {
  id: string;
  lessonId: string;
  lessonTitle: string;
  subjectId: string;
  subjectName: string;
  sourcePage?: string;
  mapData: MapExerciseData;
}

export interface MemoryMatchPair {
  id: string;
  leftText: string;
  rightText: string;
  pairTypeLabel: string;
  lessonId: string;
  lessonTitle: string;
  subjectId: string;
  subjectName: string;
  sourcePage?: string;
}

export interface FillBlankQuestion {
  id: string;
  sentence: string;
  correctAnswer: string;
  wordBank: string[];
  explanation: string;
  lessonId: string;
  lessonTitle: string;
  subjectId: string;
  subjectName: string;
  sourcePage?: string;
}

export interface SpeedTfQuestion {
  id: string;
  statement: string;
  isTrue: boolean;
  explanation: string;
  lessonId: string;
  lessonTitle: string;
  subjectId: string;
  subjectName: string;
  sourcePage?: string;
}

export function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Classifies any curriculum subject into history / geography / civic, or null if unrelated.
 */
export function classifyHgcSubject(subject: CurriculumSubject): Exclude<HgcSubjectCategory, 'all'> | null {
  const id = subject.id.toLowerCase();
  const name = subject.name;
  if (id.includes('civic') || name.includes('المدنية')) return 'civic';
  if (id.includes('geography') || (name.includes('الجغرافيا') && !name.includes('التاريخ'))) return 'geography';
  if (id.includes('history') || id.includes('hist_geo') || name.includes('التاريخ')) return 'history';
  return null;
}

export function collectHgcLessons(params: {
  subjects: CurriculumSubject[];
  aiCache?: Record<string, CurriculumLesson>;
  preferredSource?: LessonSourceType;
  level?: EducationLevel;
  grade?: number;
  stream?: HighSchoolStream;
  category?: HgcSubjectCategory;
  term?: TermNumber | 'all';
  lessonId?: string | 'all';
  includeAllSubjects?: boolean;
}): LessonEntryWithContext[] {
  const {
    subjects,
    aiCache = {},
    preferredSource = 'book',
    level,
    grade,
    stream,
    category = 'all',
    term = 'all',
    lessonId = 'all',
    includeAllSubjects = false,
  } = params;

  const workingSubjects =
    level && grade
      ? getEnrichedSubjectsForStudent(subjects, level, grade, stream)
      : subjects;

  const entries: LessonEntryWithContext[] = [];
  const seenIds = new Set<string>();

  for (const subject of workingSubjects) {
    const hgcCat = classifyHgcSubject(subject);
    if (!hgcCat && !includeAllSubjects) continue;
    const subjCat: Exclude<HgcSubjectCategory, 'all'> = hgcCat ?? 'other';
    if (category !== 'all' && subjCat !== category) continue;

    ([1, 2, 3] as TermNumber[]).forEach((t) => {
      if (term !== 'all' && t !== term) return;
      for (const rawLesson of subject.lessonsByTerm?.[t] ?? []) {
        if (!rawLesson || seenIds.has(rawLesson.id)) continue;
        if (lessonId !== 'all' && rawLesson.id !== lessonId) continue;

        const resolved = resolveLessonBySource({
          lessonId: rawLesson.id,
          baseLesson: resolveLessonWithCache(rawLesson, aiCache),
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
        const lesson = resolved?.lesson ?? resolveLessonWithCache(rawLesson, aiCache);
        if (!lesson) continue;
        if (!hasMeaningfulContent(lesson)) continue;

        seenIds.add(lesson.id);
        entries.push({
          subject,
          category: subjCat,
          lesson,
          term: t,
          requestedSource: preferredSource,
          actualSource: resolved?.actualSource ?? lesson.source ?? 'book',
          isFallback: resolved?.isFallback ?? false,
        });
      }
    });
  }

  return entries;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function maskAnswerInClue(clue: string, answer: string): string {
  const cleanAns = answer.trim();
  if (!cleanAns) return clue;
  let masked = clue;
  const fullRegex = new RegExp(escapeRegExp(cleanAns), 'gi');
  masked = masked.replace(fullRegex, '«.....»');

  // Also mask multi-word core surname/noun if still present
  const parts = cleanAns.split(/\s+/).filter((w) => w.length >= 4);
  for (const part of parts) {
    const pRegex = new RegExp(escapeRegExp(part), 'gi');
    masked = masked.replace(pRegex, '«...»');
  }
  return masked;
}

const ARABIC_MONTHS: Record<string, number> = {
  جانفي: 0.05,
  يناير: 0.05,
  فيفري: 0.13,
  فبراير: 0.13,
  مارس: 0.21,
  أفريل: 0.29,
  إبريل: 0.29,
  ماي: 0.37,
  مايو: 0.37,
  جوان: 0.45,
  يونيو: 0.45,
  جويلية: 0.54,
  يوليو: 0.54,
  أوت: 0.62,
  غشت: 0.62,
  أغسطس: 0.62,
  سبتمبر: 0.71,
  أكتوبر: 0.79,
  نوفمبر: 0.87,
  ديسمبر: 0.95,
};

/**
 * Converts textbook Arabic date expressions (e.g. "8 آلاف ق.م", "62 هـ / 682 م", "1 نوفمبر 1954")
 * into a sortable numeric year value.
 */
export function parseHistoricalSortKey(dateStr: string): number | null {
  const s = dateStr.trim();
  if (!s) return null;

  // Handle "8 آلاف ق.م" / "4 آلاف ق.م"
  const thousandMatch = s.match(/(\d+)\s*آلاف\s*ق\.?\s*م/);
  if (thousandMatch) {
    return -Number(thousandMatch[1]) * 1000;
  }

  // Prefer Gregorian year if paired with Hijri "62 هـ / 682 م"
  const gregorianAfterSlash = s.match(/\/\s*(\d{3,4})\s*م?/);
  if (gregorianAfterSlash) {
    return Number(gregorianAfterSlash[1]);
  }

  const bcMatch = s.match(/(\d{1,5})\s*ق\.?\s*م/);
  if (bcMatch) {
    return -Number(bcMatch[1]);
  }

  const yearMatches = s.match(/\d{3,4}/g);
  if (yearMatches && yearMatches.length > 0) {
    let baseYear = Number(yearMatches[0]);
    for (const [mName, frac] of Object.entries(ARABIC_MONTHS)) {
      if (s.includes(mName)) {
        baseYear += frac;
        break;
      }
    }
    const dayMatch = s.match(/^(\d{1,2})\s+/);
    if (dayMatch) {
      baseYear += Number(dayMatch[1]) / 1000;
    }
    return baseYear;
  }

  const hijriOnly = s.match(/(\d{1,4})\s*هـ/);
  if (hijriOnly) {
    return Math.round(Number(hijriOnly[1]) * 0.97 + 622);
  }

  return null;
}

// ============================================================
// 1. رتّب الزمن (Timeline Order)
// ============================================================
export function generateTimelineOrderRound(
  entries: LessonEntryWithContext[],
  difficulty: GameDifficulty
): TimelineOrderRound | null {
  const targetCount = difficulty === 'easy' ? 4 : difficulty === 'medium' ? 5 : 6;

  // 1) Try a single lesson that already has enough timeline events (preserves exact textbook sequence)
  const richLessons = shuffleArray(
    entries.filter((e) => e.lesson.timeline && e.lesson.timeline.length >= Math.min(3, targetCount))
  );

  const chosenRich = richLessons.find((e) => (e.lesson.timeline?.length ?? 0) >= targetCount);
  if (chosenRich && chosenRich.lesson.timeline) {
    const indexed = chosenRich.lesson.timeline.map((item, idx) => ({
      id: `${chosenRich.lesson.id}_tl_${idx}`,
      event: item.event,
      date: item.date,
      significance: item.significance,
      lessonId: chosenRich.lesson.id,
      lessonTitle: chosenRich.lesson.title,
      subjectId: chosenRich.subject.id,
      subjectName: chosenRich.subject.name,
      sourcePage: chosenRich.lesson.sourcePage,
      sortKey: parseHistoricalSortKey(item.date) ?? idx,
      origIdx: idx,
    }));

    // Pick a subset while preserving original chronological textbook index
    const picked = shuffleArray(indexed)
      .slice(0, targetCount)
      .sort((a, b) => a.origIdx - b.origIdx);

    return {
      roundTitle: chosenRich.lesson.title,
      lessonId: chosenRich.lesson.id,
      lessonTitle: chosenRich.lesson.title,
      subjectId: chosenRich.subject.id,
      subjectName: chosenRich.subject.name,
      sourcePage: chosenRich.lesson.sourcePage,
      correctItems: picked,
    };
  }

  // 2) Combine dated timeline events across filtered lessons if each has a distinct sortable year
  const allDated: TimelineOrderCard[] = [];
  const seenKeys = new Set<number>();
  const seenEvents = new Set<string>();

  for (const e of entries) {
    (e.lesson.timeline || []).forEach((t, idx) => {
      const sk = parseHistoricalSortKey(t.date);
      if (sk === null) return;
      if (seenKeys.has(sk) || seenEvents.has(t.event)) return;
      seenKeys.add(sk);
      seenEvents.add(t.event);
      allDated.push({
        id: `${e.lesson.id}_tl_${idx}`,
        event: t.event,
        date: t.date,
        significance: t.significance,
        lessonId: e.lesson.id,
        lessonTitle: e.lesson.title,
        subjectId: e.subject.id,
        subjectName: e.subject.name,
        sourcePage: e.lesson.sourcePage,
        sortKey: sk,
      });
    });
  }

  if (allDated.length >= 3) {
    const subset = shuffleArray(allDated)
      .slice(0, Math.min(targetCount, allDated.length))
      .sort((a, b) => a.sortKey - b.sortKey);

    return {
      roundTitle: entries.length === 1 ? entries[0].lesson.title : 'تسلسل الأحداث التاريخية من الكتاب المدرسي',
      lessonId: subset[0].lessonId,
      lessonTitle: subset[0].lessonTitle,
      subjectId: subset[0].subjectId,
      subjectName: subset[0].subjectName,
      sourcePage: subset[0].sourcePage,
      correctItems: subset,
    };
  }

  // 3) Fallback to 'order' quiz items (supports Civic / Geography / History sequence questions from JSON)
  for (const e of shuffleArray(entries)) {
    const orderQuiz = (e.lesson.quiz || []).find((q) => q.type === 'order' && q.correctAnswer.includes('||'));
    if (orderQuiz) {
      const parts = orderQuiz.correctAnswer.split('||').map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 3) {
        return {
          roundTitle: orderQuiz.question,
          lessonId: e.lesson.id,
          lessonTitle: e.lesson.title,
          subjectId: e.subject.id,
          subjectName: e.subject.name,
          sourcePage: e.lesson.sourcePage,
          correctItems: parts.map((text, idx) => ({
            id: `${orderQuiz.id}_ord_${idx}`,
            event: text,
            date: `الخطوة ${idx + 1}`,
            significance: orderQuiz.explanation,
            lessonId: e.lesson.id,
            lessonTitle: e.lesson.title,
            subjectId: e.subject.id,
            subjectName: e.subject.name,
            sourcePage: e.lesson.sourcePage,
            sortKey: idx,
          })),
        };
      }
    }
  }

  return null;
}

// ============================================================
// 2. من أنا؟ (Who Am I? — التاريخ، الجغرافيا، التربية المدنية)
// ============================================================
export function generateWhoAmIQuestions(
  entries: LessonEntryWithContext[],
  allPoolEntries: LessonEntryWithContext[],
  difficulty: GameDifficulty,
  progress?: StudentProgress
): WhoAmIQuestion[] {
  const questionCount = difficulty === 'easy' ? 5 : difficulty === 'medium' ? 6 : 8;
  const optionCount = difficulty === 'easy' ? 4 : difficulty === 'medium' ? 5 : 6;

  interface RawMystery {
    id: string;
    answer: string;
    categoryLabel: string;
    hints: [string, string, string];
    explanation: string;
    lessonId: string;
    lessonTitle: string;
    subjectId: string;
    subjectName: string;
    sourcePage?: string;
    poolGroup: string;
  }

  const poolNamesByGroup: Record<string, string[]> = { all: [] };
  const addPoolName = (group: string, name: string) => {
    const clean = name.trim();
    if (!clean || clean.length < 2 || clean.length > 55) return;
    if (!poolNamesByGroup[group]) poolNamesByGroup[group] = [];
    if (!poolNamesByGroup[group].includes(clean)) poolNamesByGroup[group].push(clean);
    if (!poolNamesByGroup.all.includes(clean)) poolNamesByGroup.all.push(clean);
  };

  for (const e of allPoolEntries) {
    for (const kt of e.lesson.keyTerms || []) {
      addPoolName(`${e.category}:${kt.category}`, kt.term);
      addPoolName(e.category, kt.term);
    }
    for (const tl of e.lesson.timeline || []) {
      addPoolName(`${e.category}:حدث`, tl.event);
    }
  }

  const candidates: RawMystery[] = [];
  const seenAnswers = new Set<string>();

  for (const e of entries) {
    // From key_terms (شخصية، مكان، مصطلح، مؤسسة...)
    (e.lesson.keyTerms || []).forEach((kt, idx) => {
      const answer = kt.term.trim();
      if (!answer || answer.length > 55 || seenAnswers.has(answer)) return;
      seenAnswers.add(answer);

      const maskedDef = maskAnswerInClue(kt.definition, answer);
      const firstChar = answer.charAt(0);
      const wordCount = answer.split(/\s+/).length;

      const hint1 = `الفئة: ${kt.category} · وردت في درس «${e.lesson.title}» (${e.subject.name}).`;
      const hint2 = `من الكتاب المدرسي: ${maskedDef}`;
      const hint3 = `تلميح إضافي: يتكون الجواب من ${wordCount === 1 ? 'كلمة واحدة' : `${wordCount} كلمات`} ويبدأ بحرف «${firstChar}»${e.lesson.sourcePage ? ` (ص ${e.lesson.sourcePage})` : ''}.`;

      candidates.push({
        id: `${e.lesson.id}_who_kt_${idx}`,
        answer,
        categoryLabel: kt.category || 'مفهوم',
        hints: [hint1, hint2, hint3],
        explanation: `${kt.term}: ${kt.definition}`,
        lessonId: e.lesson.id,
        lessonTitle: e.lesson.title,
        subjectId: e.subject.id,
        subjectName: e.subject.name,
        sourcePage: e.lesson.sourcePage,
        poolGroup: `${e.category}:${kt.category}`,
      });
    });

    // From timeline events when key_terms are fewer
    (e.lesson.timeline || []).forEach((tl, idx) => {
      const answer = tl.event.trim();
      if (!answer || answer.length > 60 || seenAnswers.has(answer)) return;
      seenAnswers.add(answer);

      const maskedSig = maskAnswerInClue(tl.significance, answer);
      const hint1 = `حدث تاريخي من درس «${e.lesson.title}» مرتبط بتاريخ ${tl.date}.`;
      const hint2 = `أهميته في الكتاب المدرسي: ${maskedSig}`;
      const hint3 = `يبدأ عنوان الحدث بحرف «${answer.charAt(0)}»${e.lesson.sourcePage ? ` (صفحة ${e.lesson.sourcePage})` : ''}.`;

      candidates.push({
        id: `${e.lesson.id}_who_tl_${idx}`,
        answer,
        categoryLabel: 'حدث تاريخي',
        hints: [hint1, hint2, hint3],
        explanation: `${tl.event} (${tl.date}): ${tl.significance}`,
        lessonId: e.lesson.id,
        lessonTitle: e.lesson.title,
        subjectId: e.subject.id,
        subjectName: e.subject.name,
        sourcePage: e.lesson.sourcePage,
        poolGroup: `${e.category}:حدث`,
      });
    });
  }

  const prioritized = prioritizeMissedItems(shuffleArray(candidates), progress);
  const chosen = prioritized.slice(0, questionCount);
  const questions: WhoAmIQuestion[] = [];

  for (const item of chosen) {
    const sameGroup = (poolNamesByGroup[item.poolGroup] || []).filter((n) => n !== item.answer);
    const sameCat = (poolNamesByGroup[item.poolGroup.split(':')[0]] || []).filter(
      (n) => n !== item.answer && !sameGroup.includes(n)
    );
    const anyOther = poolNamesByGroup.all.filter(
      (n) => n !== item.answer && !sameGroup.includes(n) && !sameCat.includes(n)
    );

    const distractors = [
      ...shuffleArray(sameGroup),
      ...shuffleArray(sameCat),
      ...shuffleArray(anyOther),
    ].slice(0, optionCount - 1);

    if (distractors.length < 2) continue;

    questions.push({
      id: item.id,
      answer: item.answer,
      categoryLabel: item.categoryLabel,
      hints: item.hints,
      options: shuffleArray([item.answer, ...distractors]),
      explanation: item.explanation,
      lessonId: item.lessonId,
      lessonTitle: item.lessonTitle,
      subjectId: item.subjectId,
      subjectName: item.subjectName,
      sourcePage: item.sourcePage,
    });
  }

  return questions;
}

// ============================================================
// 3. خريطة التحدي (Map Challenge — الجغرافيا)
// ============================================================
export function generateMapChallengeRounds(
  entries: LessonEntryWithContext[]
): MapChallengeRound[] {
  const withMaps = entries.filter(
    (e) => e.lesson.mapExercise && e.lesson.mapExercise.regions && e.lesson.mapExercise.regions.length > 0
  );

  return withMaps.map((e) => ({
    id: `map_${e.lesson.id}`,
    lessonId: e.lesson.id,
    lessonTitle: e.lesson.title,
    subjectId: e.subject.id,
    subjectName: e.subject.name,
    sourcePage: e.lesson.sourcePage,
    mapData: e.lesson.mapExercise!,
  }));
}

// ============================================================
// 4. زوّج البطاقات (Memory Match)
// ============================================================
export function generateMemoryMatchDeck(
  entries: LessonEntryWithContext[],
  difficulty: GameDifficulty,
  progress?: StudentProgress
): MemoryMatchPair[] {
  const targetPairs = difficulty === 'easy' ? 4 : difficulty === 'medium' ? 6 : 8;
  const candidates: MemoryMatchPair[] = [];
  const usedLeft = new Set<string>();
  const usedRight = new Set<string>();

  const pushUnique = (pair: MemoryMatchPair) => {
    const l = pair.leftText.trim();
    const r = pair.rightText.trim();
    if (!l || !r || l === r) return;
    if (l.length > 72 || r.length > 96) return;
    if (usedLeft.has(l) || usedRight.has(r) || usedLeft.has(r) || usedRight.has(l)) return;
    usedLeft.add(l);
    usedRight.add(r);
    candidates.push({ ...pair, leftText: l, rightText: r });
  };

  for (const e of shuffleArray(entries)) {
    // 1) Match quiz pairs explicitly authored (e.g., حق ↔ واجب, مدينة ↔ ولاية, مصطلح ↔ تعريف)
    for (const q of e.lesson.quiz || []) {
      if (q.type === 'match' && q.matchPairs) {
        q.matchPairs.forEach((mp, idx) => {
          pushUnique({
            id: `${q.id}_mp_${idx}`,
            leftText: mp.left,
            rightText: mp.right,
            pairTypeLabel: 'مطابقة',
            lessonId: e.lesson.id,
            lessonTitle: e.lesson.title,
            subjectId: e.subject.id,
            subjectName: e.subject.name,
            sourcePage: e.lesson.sourcePage,
          });
        });
      }
    }

    // 2) Timeline pairs (حدث ↔ تاريخ)
    (e.lesson.timeline || []).forEach((tl, idx) => {
      pushUnique({
        id: `${e.lesson.id}_mm_tl_${idx}`,
        leftText: tl.event,
        rightText: tl.date,
        pairTypeLabel: 'حدث ↔ تاريخ',
        lessonId: e.lesson.id,
        lessonTitle: e.lesson.title,
        subjectId: e.subject.id,
        subjectName: e.subject.name,
        sourcePage: e.lesson.sourcePage,
      });
    });

    // 3) Key terms pairs (مصطلح / شخصية / مكان / مؤسسة ↔ تعريف)
    (e.lesson.keyTerms || []).forEach((kt, idx) => {
      const shortDef = kt.definition.split(/[،.؛]/)[0]?.trim() || kt.definition;
      pushUnique({
        id: `${e.lesson.id}_mm_kt_${idx}`,
        leftText: kt.term,
        rightText: shortDef,
        pairTypeLabel: `${kt.category || 'مصطلح'} ↔ تعريف`,
        lessonId: e.lesson.id,
        lessonTitle: e.lesson.title,
        subjectId: e.subject.id,
        subjectName: e.subject.name,
        sourcePage: e.lesson.sourcePage,
      });
    });

    // 4) Concise flashcards
    (e.lesson.flashcards || []).forEach((fc) => {
      const cleanBack = fc.back.replace(/\.$/, '').trim();
      if (fc.front.length <= 68 && cleanBack.length <= 68) {
        pushUnique({
          id: `${e.lesson.id}_mm_fc_${fc.id}`,
          leftText: fc.front,
          rightText: cleanBack,
          pairTypeLabel: 'سؤال ↔ جواب',
          lessonId: e.lesson.id,
          lessonTitle: e.lesson.title,
          subjectId: e.subject.id,
          subjectName: e.subject.name,
          sourcePage: e.lesson.sourcePage,
        });
      }
    });
    // 5) Unified gameData.matchingPairs (from AI / updated imports)
    (e.lesson.gameData?.matchingPairs || []).forEach((mp, idx) => {
      pushUnique({
        id: `${e.lesson.id}_mm_gd_${idx}`,
        leftText: mp.left,
        rightText: mp.right,
        pairTypeLabel: mp.label || 'مطابقة',
        lessonId: e.lesson.id,
        lessonTitle: e.lesson.title,
        subjectId: e.subject.id,
        subjectName: e.subject.name,
        sourcePage: e.lesson.sourcePage,
      });
    });
  }

  return prioritizeMissedItems(shuffleArray(candidates), progress).slice(
    0,
    Math.min(targetPairs, candidates.length)
  );
}

// ============================================================
// 5. أكمل الفراغ (Fill in the Blank)
// ============================================================
export function generateFillBlankQuestions(
  entries: LessonEntryWithContext[],
  allPoolEntries: LessonEntryWithContext[],
  difficulty: GameDifficulty,
  progress?: StudentProgress
): FillBlankQuestion[] {
  const questionCount = difficulty === 'easy' ? 5 : difficulty === 'medium' ? 7 : 9;
  const bankSize = difficulty === 'easy' ? 4 : difficulty === 'medium' ? 5 : 6;

  // Collect real textbook terms & dates per subject category for plausible word banks
  const termBankByCat: Record<string, string[]> = { all: [] };
  const dateBank: string[] = [];

  const pushTerm = (cat: string, val: string) => {
    const clean = val.trim();
    if (!clean || clean.length > 48) return;
    if (!termBankByCat[cat]) termBankByCat[cat] = [];
    if (!termBankByCat[cat].includes(clean)) termBankByCat[cat].push(clean);
    if (!termBankByCat.all.includes(clean)) termBankByCat.all.push(clean);
  };

  for (const e of allPoolEntries) {
    for (const kt of e.lesson.keyTerms || []) pushTerm(e.category, kt.term);
    for (const tl of e.lesson.timeline || []) {
      const d = tl.date.trim();
      if (d && d.length <= 32 && !dateBank.includes(d)) dateBank.push(d);
    }
    for (const q of e.lesson.quiz || []) {
      if (q.type === 'fill' && q.correctAnswer.trim().length <= 48) {
        pushTerm(e.category, q.correctAnswer);
      }
    }
  }

  const questions: FillBlankQuestion[] = [];
  const seenSentences = new Set<string>();

  for (const e of shuffleArray(entries)) {
    // A. Direct authored 'fill' quiz items from JSON
    for (const q of e.lesson.quiz || []) {
      if (q.type !== 'fill') continue;
      if (seenSentences.has(q.question)) continue;
      seenSentences.add(q.question);

      const existingOpts = (q.options || []).filter((o) => o.trim().length > 0);
      const extraDistractors = shuffleArray(
        (termBankByCat[e.category] || []).concat(termBankByCat.all)
      ).filter((t) => t !== q.correctAnswer && !existingOpts.includes(t));

      const wordBank =
        existingOpts.length >= bankSize
          ? shuffleArray([q.correctAnswer, ...shuffleArray(existingOpts.filter((o) => o !== q.correctAnswer)).slice(0, bankSize - 1)])
          : shuffleArray([
              q.correctAnswer,
              ...existingOpts.filter((o) => o !== q.correctAnswer),
              ...extraDistractors,
            ].slice(0, bankSize));

      if (wordBank.length < 2) continue;

      questions.push({
        id: `${q.id}_fill`,
        sentence: q.question,
        correctAnswer: q.correctAnswer,
        wordBank,
        explanation: q.explanation,
        lessonId: e.lesson.id,
        lessonTitle: e.lesson.title,
        subjectId: e.subject.id,
        subjectName: e.subject.name,
        sourcePage: e.lesson.sourcePage,
      });
    }

    // B. Auto-generated cloze sentences from key_terms
    (e.lesson.keyTerms || []).forEach((kt, idx) => {
      const answer = kt.term.trim();
      if (!answer || answer.length > 48) return;
      const maskedDef = maskAnswerInClue(kt.definition, answer);
      const sentence = `يُقصد بـ [________] في درس «${e.lesson.title}»: ${maskedDef}`;
      if (seenSentences.has(sentence)) return;
      seenSentences.add(sentence);

      const distractors = shuffleArray(
        (termBankByCat[e.category] || []).concat(termBankByCat.all)
      )
        .filter((w) => w !== answer)
        .slice(0, bankSize - 1);

      if (distractors.length < 2) return;

      questions.push({
        id: `${e.lesson.id}_fill_kt_${idx}`,
        sentence,
        correctAnswer: answer,
        wordBank: shuffleArray([answer, ...distractors]),
        explanation: `${kt.term}: ${kt.definition}`,
        lessonId: e.lesson.id,
        lessonTitle: e.lesson.title,
        subjectId: e.subject.id,
        subjectName: e.subject.name,
        sourcePage: e.lesson.sourcePage,
      });
    });

    // C. Auto-generated date cloze from timeline
    (e.lesson.timeline || []).forEach((tl, idx) => {
      const answer = tl.date.trim();
      if (!answer || answer.length > 32) return;
      const sentence = `وقع «${tl.event}» في التاريخ التالي: [________].`;
      if (seenSentences.has(sentence)) return;
      seenSentences.add(sentence);

      const distractors = shuffleArray(dateBank)
        .filter((d) => d !== answer)
        .slice(0, bankSize - 1);

      if (distractors.length < 2) return;

      questions.push({
        id: `${e.lesson.id}_fill_tl_${idx}`,
        sentence,
        correctAnswer: answer,
        wordBank: shuffleArray([answer, ...distractors]),
        explanation: `${tl.event} (${tl.date}): ${tl.significance}`,
        lessonId: e.lesson.id,
        lessonTitle: e.lesson.title,
        subjectId: e.subject.id,
        subjectName: e.subject.name,
        sourcePage: e.lesson.sourcePage,
      });
    });

    // D. Unified gameData.fillSentences
    (e.lesson.gameData?.fillSentences || []).forEach((fs, idx) => {
      const answer = fs.answer.trim();
      if (!answer || answer.length > 48 || seenSentences.has(fs.sentence)) return;
      seenSentences.add(fs.sentence);
      const distractors = shuffleArray(
        (termBankByCat[e.category] || []).concat(termBankByCat.all)
      )
        .filter((w) => w !== answer)
        .slice(0, bankSize - 1);
      if (distractors.length < 2) return;
      questions.push({
        id: `${e.lesson.id}_fill_gd_${idx}`,
        sentence: fs.sentence,
        correctAnswer: answer,
        wordBank: shuffleArray([answer, ...distractors]),
        explanation: fs.explanation || `${answer}`,
        lessonId: e.lesson.id,
        lessonTitle: e.lesson.title,
        subjectId: e.subject.id,
        subjectName: e.subject.name,
        sourcePage: e.lesson.sourcePage,
      });
    });
  }

  return prioritizeMissedItems(shuffleArray(questions), progress).slice(0, questionCount);
}

// ============================================================
// 6. صح أم خطأ بسرعة (Speed True / False)
// ============================================================
export function generateSpeedTfQuestions(
  entries: LessonEntryWithContext[],
  allPoolEntries: LessonEntryWithContext[],
  difficulty: GameDifficulty,
  progress?: StudentProgress
): SpeedTfQuestion[] {
  const questionCount = difficulty === 'easy' ? 8 : difficulty === 'medium' ? 12 : 15;
  const questions: SpeedTfQuestion[] = [];
  const seenStatements = new Set<string>();

  const pushUnique = (q: SpeedTfQuestion) => {
    if (seenStatements.has(q.statement)) return;
    seenStatements.add(q.statement);
    questions.push(q);
  };

  for (const e of shuffleArray(entries)) {
    // 1) Native TF questions from JSON
    for (const q of e.lesson.quiz || []) {
      if (q.type !== 'tf') continue;
      const isTrue = q.correctAnswer.trim() === 'صحيح';
      pushUnique({
        id: `${q.id}_tf`,
        statement: q.question,
        isTrue,
        explanation: q.explanation,
        lessonId: e.lesson.id,
        lessonTitle: e.lesson.title,
        subjectId: e.subject.id,
        subjectName: e.subject.name,
        sourcePage: e.lesson.sourcePage,
      });
    }

    // 2) Synthesized verified TF from timeline (pairing true dates or swapping a real different date from the dataset)
    const allDates = allPoolEntries
      .flatMap((pe) => pe.lesson.timeline || [])
      .map((t) => t.date.trim())
      .filter(Boolean);

    (e.lesson.timeline || []).forEach((tl, idx) => {
      const makeTrue = idx % 2 === 0;
      if (makeTrue) {
        pushUnique({
          id: `${e.lesson.id}_tf_tl_t_${idx}`,
          statement: `وقع «${tl.event}» في تاريخ ${tl.date}.`,
          isTrue: true,
          explanation: `صحيح: ${tl.event} (${tl.date}) — ${tl.significance}`,
          lessonId: e.lesson.id,
          lessonTitle: e.lesson.title,
          subjectId: e.subject.id,
          subjectName: e.subject.name,
          sourcePage: e.lesson.sourcePage,
        });
      } else {
        const wrongDate = shuffleArray(allDates).find((d) => d !== tl.date.trim());
        if (wrongDate) {
          pushUnique({
            id: `${e.lesson.id}_tf_tl_f_${idx}`,
            statement: `وقع «${tl.event}» في تاريخ ${wrongDate}.`,
            isTrue: false,
            explanation: `التصحيح: وقع «${tl.event}» في ${tl.date} وليس ${wrongDate}.`,
            lessonId: e.lesson.id,
            lessonTitle: e.lesson.title,
            subjectId: e.subject.id,
            subjectName: e.subject.name,
            sourcePage: e.lesson.sourcePage,
          });
        }
      }
    });

    // 3) Synthesized verified TF from key_terms
    const sameCatTerms = allPoolEntries
      .filter((pe) => pe.category === e.category)
      .flatMap((pe) => pe.lesson.keyTerms || []);

    (e.lesson.keyTerms || []).forEach((kt, idx) => {
      const makeTrue = idx % 2 === 0;
      const shortDef = kt.definition.split('.')[0]?.trim() || kt.definition;
      if (makeTrue) {
        pushUnique({
          id: `${e.lesson.id}_tf_kt_t_${idx}`,
          statement: `${kt.term}: ${shortDef}.`,
          isTrue: true,
          explanation: `صحيح: ${kt.term} — ${kt.definition}`,
          lessonId: e.lesson.id,
          lessonTitle: e.lesson.title,
          subjectId: e.subject.id,
          subjectName: e.subject.name,
          sourcePage: e.lesson.sourcePage,
        });
      } else {
        const swapped = shuffleArray(sameCatTerms).find(
          (other) => other.term !== kt.term && other.definition !== kt.definition
        );
        if (swapped) {
          const swappedDef = swapped.definition.split('.')[0]?.trim() || swapped.definition;
          pushUnique({
            id: `${e.lesson.id}_tf_kt_f_${idx}`,
            statement: `${kt.term}: ${swappedDef}.`,
            isTrue: false,
            explanation: `التصحيح من الكتاب: ${kt.term} هو (${kt.definition})، أما العبارة المذكورة فتخص «${swapped.term}».`,
            lessonId: e.lesson.id,
            lessonTitle: e.lesson.title,
            subjectId: e.subject.id,
            subjectName: e.subject.name,
            sourcePage: e.lesson.sourcePage,
          });
        }
      }
    });

    // 4) Unified gameData.tfStatements + commonMistakes
    (e.lesson.gameData?.tfStatements || []).forEach((tf, idx) => {
      pushUnique({
        id: `${e.lesson.id}_tf_gd_${idx}`,
        statement: tf.statement,
        isTrue: tf.isTrue,
        explanation: tf.explanation || tf.statement,
        lessonId: e.lesson.id,
        lessonTitle: e.lesson.title,
        subjectId: e.subject.id,
        subjectName: e.subject.name,
        sourcePage: e.lesson.sourcePage,
      });
    });

    (e.lesson.commonMistakes || []).forEach((cm, idx) => {
      if (cm.length > 130) return;
      pushUnique({
        id: `${e.lesson.id}_tf_cm_${idx}`,
        statement: `ملاحظة درسية: من الأخطاء الشائعة التي يجب تجنبها «${cm}».`,
        isTrue: true,
        explanation: `صحيح: احذر من هذا الخطأ الشائع (${cm}).`,
        lessonId: e.lesson.id,
        lessonTitle: e.lesson.title,
        subjectId: e.subject.id,
        subjectName: e.subject.name,
        sourcePage: e.lesson.sourcePage,
      });
    });
  }

  return prioritizeMissedItems(shuffleArray(questions), progress).slice(0, questionCount);
}

export const MEMORY_GAME_META: Record<
  MemoryGameType,
  {
    id: MemoryGameType;
    title: string;
    subtitle: string;
    recommendedSubject: string;
    pedagogicalGoal: string;
  }
> = {
  timeline_order: {
    id: 'timeline_order',
    title: 'رتّب الزمن',
    subtitle: 'رتّب الأحداث التاريخية بالسحب والإفلات على الخط الزمني',
    recommendedSubject: 'التاريخ',
    pedagogicalGoal: 'ترسيخ التسلسل الزمني وربط السبب بالنتيجة',
  },
  who_am_i: {
    id: 'who_am_i',
    title: 'من أنا؟',
    subtitle: 'خمّن الشخصية أو الحدث أو المؤسسة من تلميحات متدرجة',
    recommendedSubject: 'التاريخ والتربية المدنية',
    pedagogicalGoal: 'استرجاع نشط للمفاهيم والشخصيات بأقل تلميح ممكن',
  },
  map_challenge: {
    id: 'map_challenge',
    title: 'خريطة التحدي',
    subtitle: 'حدد الموقع الجغرافي باللمس مع وضع «بدون أسماء» للمتقدمين',
    recommendedSubject: 'الجغرافيا',
    pedagogicalGoal: 'تقوية الذاكرة المكانية والتموقع على الخريطة',
  },
  memory_match: {
    id: 'memory_match',
    title: 'زوّج البطاقات',
    subtitle: 'طابق (حدث ↔ تاريخ) أو (مصطلح ↔ تعريف) من بطاقات الذاكرة',
    recommendedSubject: 'التاريخ والجغرافيا والمدنية',
    pedagogicalGoal: 'الربط السريع بين المفهوم ودلالته أو تاريخه',
  },
  fill_blank: {
    id: 'fill_blank',
    title: 'أكمل الفراغ',
    subtitle: 'أكمل جمل الكتاب المدرسي بالكلمة المفتاحية المناسبة',
    recommendedSubject: 'التاريخ والجغرافيا والمدنية',
    pedagogicalGoal: 'تثبيت المصطلحات الدقيقة والتواريخ في سياقها',
  },
  speed_tf: {
    id: 'speed_tf',
    title: 'صح أم خطأ بسرعة',
    subtitle: 'سباق مع الزمن لاختبار دقة المعلومات وتصحيح الأخطاء',
    recommendedSubject: 'التاريخ والجغرافيا والمدنية',
    pedagogicalGoal: 'رفع سرعة التمييز وكسر الأخطاء الشائعة',
  },
};
