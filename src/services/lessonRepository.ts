import { useEffect, useState } from 'react';
import { getAllSubjects } from '../data/curriculumCatalog';
import type {
  CurriculumLesson,
  CurriculumSubject,
  EducationLevel,
  GameDifficulty,
  HighSchoolStream,
  LessonGameData,
  LessonSourceType,
  LessonVersionEntry,
  TermNumber,
  UnifiedQuestionItem,
} from '../types/curriculum';
import { buildLessonCards } from './lessonCardBuilder';

export interface LessonContextMeta {
  level?: EducationLevel;
  grade?: number;
  stream?: HighSchoolStream;
  subjectId?: string;
  subjectName?: string;
  term?: TermNumber;
}

export interface LessonRepoRecord {
  lessonId: string;
  meta: LessonContextMeta;
  book?: CurriculumLesson;
  updated?: CurriculumLesson;
  ai?: CurriculumLesson;
  versions: LessonVersionEntry[];
}

export interface ResolvedLessonResult {
  lesson: CurriculumLesson;
  requestedSource: LessonSourceType;
  actualSource: LessonSourceType;
  isFallback: boolean;
  fallbackReason?: string;
  availableSources: LessonSourceType[];
  meta: LessonContextMeta;
}

export interface ManagedLessonSummary {
  lessonId: string;
  title: string;
  subjectId: string;
  subjectName: string;
  level: EducationLevel;
  grade: number;
  term: TermNumber;
  availableSources: LessonSourceType[];
  latestUpdatedAt?: number;
  latestVersion: number;
  hasBook: boolean;
  hasUpdated: boolean;
  hasAi: boolean;
  needsReview: boolean;
  activeLesson: CurriculumLesson;
}

const IDB_NAME = 'farah-lesson-repo-db';
const IDB_VERSION = 1;
const IDB_STORE = 'lesson_records';
const LS_FALLBACK_KEY = 'farah-lesson-repo-overrides-v1';
const LEGACY_ZUSTAND_KEY = 'smart-revision-farah-v1';

const userRecordsMap = new Map<string, LessonRepoRecord>();
const catalogIndexMap = new Map<string, { subject: CurriculumSubject; lesson: CurriculumLesson; term: TermNumber }>();
const listeners = new Set<() => void>();
let repoRevision = 0;
let initialized = false;

function notifyListeners() {
  repoRevision += 1;
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore subscriber errors
    }
  });
}

export function subscribeLessonRepository(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getLessonRepoRevision(): number {
  return repoRevision;
}

export function useLessonRepoRevision(): number {
  const [rev, setRev] = useState<number>(() => repoRevision);
  useEffect(() => {
    setRev(repoRevision);
    return subscribeLessonRepository(() => setRev(repoRevision));
  }, []);
  return rev;
}

export function getLessonSourcePreferenceKey(
  level: EducationLevel,
  grade: number,
  subjectId: string
): string {
  return `${level}:${grade}:${subjectId}`;
}

function buildUnifiedQuestionBank(lesson: CurriculumLesson): UnifiedQuestionItem[] {
  const existingMap = new Map<string, UnifiedQuestionItem>();
  if (Array.isArray(lesson.questionBank)) {
    for (const q of lesson.questionBank) {
      if (q && q.question) {
        const qid = q.questionId || q.id;
        existingMap.set(qid, {
          ...q,
          id: q.id || qid,
          questionId: qid,
          lessonId: q.lessonId || lesson.id,
          difficulty: q.difficulty || 'medium',
          sourcePage: q.sourcePage ?? lesson.sourcePage,
        });
      }
    }
  }

  for (const q of lesson.quiz ?? []) {
    if (!q || !q.question) continue;
    const qid = q.id || `${lesson.id}_q_${existingMap.size + 1}`;
    if (!existingMap.has(qid)) {
      const difficulty: GameDifficulty =
        q.type === 'tf' ? 'easy' : q.type === 'order' || q.type === 'match' ? 'hard' : 'medium';
      existingMap.set(qid, {
        ...q,
        id: qid,
        questionId: qid,
        lessonId: lesson.id,
        difficulty,
        sourcePage: lesson.sourcePage,
      });
    }
  }

  return Array.from(existingMap.values());
}

function buildUnifiedGameData(lesson: CurriculumLesson): LessonGameData {
  const existing = lesson.gameData ?? {};
  const timelineEvents =
    existing.timelineEvents && existing.timelineEvents.length > 0
      ? existing.timelineEvents
      : lesson.timeline ?? [];

  const matchingPairs =
    existing.matchingPairs && existing.matchingPairs.length > 0
      ? existing.matchingPairs
      : [
          ...(lesson.quiz ?? [])
            .filter((q) => q.type === 'match' && Array.isArray(q.matchPairs))
            .flatMap((q) =>
              (q.matchPairs ?? []).map((p) => ({
                left: p.left,
                right: p.right,
                label: 'مطابقة',
              }))
            ),
          ...(lesson.keyTerms ?? []).map((kt) => ({
            left: kt.term,
            right: kt.definition.split(/[،.؛]/)[0]?.trim() || kt.definition,
            label: kt.category || 'مصطلح',
          })),
        ];

  const mapRegions =
    existing.mapRegions && existing.mapRegions.length > 0
      ? existing.mapRegions
      : lesson.mapExercise?.regions ?? [];

  const fillSentences =
    existing.fillSentences && existing.fillSentences.length > 0
      ? existing.fillSentences
      : (lesson.quiz ?? [])
          .filter((q) => q.type === 'fill')
          .map((q) => ({
            sentence: q.question,
            answer: q.correctAnswer,
            explanation: q.explanation,
          }));

  const tfStatements =
    existing.tfStatements && existing.tfStatements.length > 0
      ? existing.tfStatements
      : (lesson.quiz ?? [])
          .filter((q) => q.type === 'tf')
          .map((q) => ({
            statement: q.question,
            isTrue: q.correctAnswer.trim() === 'صحيح' || q.correctAnswer.trim() === 'true',
            explanation: q.explanation,
          }));

  return {
    timelineEvents,
    matchingPairs,
    mapRegions,
    fillSentences,
    tfStatements,
  };
}

export function normalizeLessonToUnified(
  lesson: CurriculumLesson,
  ctx: LessonContextMeta = {},
  sourceOverride?: LessonSourceType
): CurriculumLesson {
  const inferredSource: LessonSourceType =
    sourceOverride ??
    lesson.source ??
    (lesson.isAiGenerated ? 'ai' : 'book');

  const safeLesson: CurriculumLesson = {
    ...lesson,
    id: lesson.id,
    title: lesson.title || 'درس بدون عنوان',
    term: lesson.term || ctx.term || 1,
    estimatedMinutes: lesson.estimatedMinutes || 15,
    source: inferredSource,
    isAiGenerated: inferredSource === 'ai' ? true : Boolean(lesson.isAiGenerated && inferredSource !== 'book'),
    version: typeof lesson.version === 'number' && lesson.version > 0 ? lesson.version : 1,
    updatedAt: lesson.updatedAt ?? Date.now(),
    approved:
      lesson.approved !== undefined
        ? lesson.approved
        : inferredSource === 'book' || inferredSource === 'updated',
    needsReview:
      lesson.needsReview !== undefined
        ? lesson.needsReview
        : inferredSource === 'ai' && !lesson.approved,
    level: lesson.level ?? ctx.level,
    grade: lesson.grade ?? ctx.grade,
    stream: lesson.stream ?? ctx.stream,
    subjectId: lesson.subjectId ?? ctx.subjectId,
    objectives: Array.isArray(lesson.objectives) ? lesson.objectives : [],
    summary: Array.isArray(lesson.summary) ? lesson.summary : [],
    explanation: {
      intro: lesson.explanation?.intro ?? '',
      sections: Array.isArray(lesson.explanation?.sections) ? lesson.explanation.sections : [],
    },
    timeline: Array.isArray(lesson.timeline) ? lesson.timeline : [],
    keyTerms: Array.isArray(lesson.keyTerms) ? lesson.keyTerms : [],
    mindMap: lesson.mindMap?.children
      ? lesson.mindMap
      : { id: lesson.mindMap?.id || 'root', label: lesson.mindMap?.label || lesson.title || 'الدرس', children: [] },
    flashcards: Array.isArray(lesson.flashcards) ? lesson.flashcards : [],
    mnemonics: Array.isArray(lesson.mnemonics) ? lesson.mnemonics : [],
    quiz: Array.isArray(lesson.quiz) ? lesson.quiz : [],
    exercises: Array.isArray(lesson.exercises) ? lesson.exercises : [],
    commonMistakes: Array.isArray(lesson.commonMistakes) ? lesson.commonMistakes : [],
    visualNotes: Array.isArray(lesson.visualNotes) ? lesson.visualNotes : [],
    mapExercise: lesson.mapExercise
      ? {
          ...lesson.mapExercise,
          regions: Array.isArray(lesson.mapExercise.regions) ? lesson.mapExercise.regions : [],
        }
      : null,
  };

  safeLesson.questionBank = buildUnifiedQuestionBank(safeLesson);
  safeLesson.gameData = buildUnifiedGameData(safeLesson);
  return safeLesson;
}

function stripVersionsForSnapshot(lesson: CurriculumLesson): Omit<CurriculumLesson, 'versions'> {
  const { versions: _ignored, ...rest } = lesson;
  return JSON.parse(JSON.stringify(rest)) as Omit<CurriculumLesson, 'versions'>;
}

function ensureCatalogIndexed() {
  if (catalogIndexMap.size > 0) return;
  for (const subject of getAllSubjects()) {
    ([1, 2, 3] as TermNumber[]).forEach((term) => {
      for (const rawLesson of subject.lessonsByTerm[term] ?? []) {
        const ctx: LessonContextMeta = {
          level: subject.levels[0],
          grade: subject.grades?.[0] ?? (subject.levels[0] === 'primary' ? 5 : subject.levels[0] === 'middle' ? 1 : 1),
          stream: subject.streams?.[0],
          subjectId: subject.id,
          subjectName: subject.name,
          term,
        };
        const unified = normalizeLessonToUnified(rawLesson, ctx, 'book');
        catalogIndexMap.set(rawLesson.id, { subject, lesson: unified, term });
      }
    });
  }
}

function isBrowserStorageAvailable(): boolean {
  return typeof window !== 'undefined';
}

function persistFallbackToLocalStorage() {
  if (!isBrowserStorageAvailable()) return;
  try {
    const serialized: Record<string, LessonRepoRecord> = {};
    userRecordsMap.forEach((rec, key) => {
      serialized[key] = rec;
    });
    window.localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(serialized));
  } catch {
    // ignore quota issues in localStorage fallback; IDB remains primary
  }
}

function openRepoIdb(): Promise<IDBDatabase | null> {
  if (!isBrowserStorageAvailable() || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'lessonId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeRecordToIdb(record: LessonRepoRecord): Promise<void> {
  const db = await openRepoIdb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    db.close();
  }
}

async function deleteRecordFromIdb(lessonId: string): Promise<void> {
  const db = await openRepoIdb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(lessonId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    db.close();
  }
}

function hydrateSyncFromLocalStorage() {
  if (!isBrowserStorageAvailable()) return;
  try {
    const raw = window.localStorage.getItem(LS_FALLBACK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, LessonRepoRecord>;
      for (const [id, rec] of Object.entries(parsed)) {
        if (rec && rec.lessonId) {
          userRecordsMap.set(id, rec);
        }
      }
    }

    // One-time migration from legacy zustand aiGeneratedLessons
    const legacyRaw = window.localStorage.getItem(LEGACY_ZUSTAND_KEY);
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw) as {
        state?: { aiGeneratedLessons?: Record<string, CurriculumLesson> };
      };
      const legacyLessons = legacyParsed?.state?.aiGeneratedLessons ?? {};
      let migratedCount = 0;
      for (const [lessonId, l] of Object.entries(legacyLessons)) {
        if (!l || !l.id) continue;
        const existing = userRecordsMap.get(lessonId);
        if (!existing?.ai) {
          const catalogMatch = catalogIndexMap.get(lessonId);
          const ctx: LessonContextMeta = {
            level: l.level ?? catalogMatch?.subject.levels[0] ?? 'middle',
            grade: l.grade ?? catalogMatch?.subject.grades?.[0] ?? 1,
            stream: l.stream ?? catalogMatch?.subject.streams?.[0],
            subjectId: l.subjectId ?? catalogMatch?.subject.id ?? 'general',
            subjectName: catalogMatch?.subject.name ?? 'مادة دراسية',
            term: l.term ?? catalogMatch?.term ?? 1,
          };
          const normalizedAi = normalizeLessonToUnified(l, ctx, 'ai');
          const nextRec: LessonRepoRecord = {
            lessonId,
            meta: existing?.meta ?? ctx,
            book: existing?.book ?? catalogMatch?.lesson,
            updated: existing?.updated,
            ai: normalizedAi,
            versions: existing?.versions ?? [
              {
                version: normalizedAi.version ?? 1,
                source: 'ai',
                updatedAt: normalizedAi.updatedAt ?? Date.now(),
                summaryNote: 'نسخة مولّدة بالذكاء الاصطناعي',
                lessonSnapshot: stripVersionsForSnapshot(normalizedAi),
              },
            ],
          };
          userRecordsMap.set(lessonId, nextRec);
          void writeRecordToIdb(nextRec);
          migratedCount += 1;
        }
      }
      if (migratedCount > 0) {
        persistFallbackToLocalStorage();
      }
    }
  } catch {
    // ignore storage parse error
  }
}

async function hydrateAsyncFromIdb() {
  const db = await openRepoIdb();
  if (!db) return;
  try {
    const rows = await new Promise<LessonRepoRecord[]>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => resolve((req.result as LessonRepoRecord[]) ?? []);
      req.onerror = () => resolve([]);
    });
    db.close();

    let changed = false;
    for (const row of rows) {
      if (!row?.lessonId) continue;
      const current = userRecordsMap.get(row.lessonId);
      const rowTime = Math.max(row.updated?.updatedAt ?? 0, row.ai?.updatedAt ?? 0);
      const curTime = Math.max(current?.updated?.updatedAt ?? 0, current?.ai?.updatedAt ?? 0);
      if (!current || rowTime > curTime) {
        userRecordsMap.set(row.lessonId, row);
        changed = true;
      }
    }
    if (changed) {
      persistFallbackToLocalStorage();
      notifyListeners();
    }
  } catch {
    db.close();
  }
}

export function initLessonRepository() {
  if (initialized) return;
  initialized = true;
  ensureCatalogIndexed();
  hydrateSyncFromLocalStorage();
  void hydrateAsyncFromIdb();
}

// Auto-initialize on module load cleanly
initLessonRepository();

export function hasMeaningfulContent(lesson: CurriculumLesson): boolean {
  return Boolean(
    lesson.hasFullContent ||
      (lesson.summary && lesson.summary.length > 0) ||
      (lesson.explanation?.sections && lesson.explanation.sections.length > 0) ||
      (lesson.flashcards && lesson.flashcards.length > 0) ||
      (lesson.quiz && lesson.quiz.length > 0) ||
      (lesson.keyTerms && lesson.keyTerms.length > 0) ||
      (lesson.timeline && lesson.timeline.length > 0) ||
      (lesson.mapExercise?.regions && lesson.mapExercise.regions.length > 0)
  );
}

export function resolveLessonBySource(params: {
  lessonId: string;
  baseLesson?: CurriculumLesson;
  preferredSource: LessonSourceType;
  ctx?: LessonContextMeta;
}): ResolvedLessonResult | null {
  ensureCatalogIndexed();
  const { lessonId, baseLesson, preferredSource, ctx = {} } = params;

  const catalogEntry = catalogIndexMap.get(lessonId);
  const repoRec = userRecordsMap.get(lessonId);

  const mergedMeta: LessonContextMeta = {
    level: ctx.level ?? repoRec?.meta?.level ?? catalogEntry?.subject.levels[0] ?? 'middle',
    grade: ctx.grade ?? repoRec?.meta?.grade ?? catalogEntry?.subject.grades?.[0] ?? 1,
    stream: ctx.stream ?? repoRec?.meta?.stream ?? catalogEntry?.subject.streams?.[0],
    subjectId: ctx.subjectId ?? repoRec?.meta?.subjectId ?? catalogEntry?.subject.id ?? 'general',
    subjectName: ctx.subjectName ?? repoRec?.meta?.subjectName ?? catalogEntry?.subject.name ?? 'مادة دراسية',
    term: ctx.term ?? repoRec?.meta?.term ?? catalogEntry?.term ?? 1,
  };

  const bookLesson =
    repoRec?.book
      ? normalizeLessonToUnified(repoRec.book, mergedMeta, 'book')
      : baseLesson
        ? normalizeLessonToUnified(baseLesson, mergedMeta, 'book')
        : catalogEntry?.lesson
          ? normalizeLessonToUnified(catalogEntry.lesson, mergedMeta, 'book')
          : undefined;

  const updatedLesson = repoRec?.updated
    ? normalizeLessonToUnified(repoRec.updated, mergedMeta, 'updated')
    : undefined;

  const aiLesson = repoRec?.ai
    ? normalizeLessonToUnified(repoRec.ai, mergedMeta, 'ai')
    : undefined;

  const availableSources: LessonSourceType[] = [];
  if (bookLesson) availableSources.push('book');
  if (updatedLesson) availableSources.push('updated');
  if (aiLesson) availableSources.push('ai');

  if (availableSources.length === 0) return null;

  let chosen: CurriculumLesson;
  let actualSource: LessonSourceType;
  let isFallback = false;
  let fallbackReason: string | undefined;

  if (preferredSource === 'book') {
    if (bookLesson) {
      chosen = bookLesson;
      actualSource = 'book';
    } else if (updatedLesson) {
      chosen = updatedLesson;
      actualSource = 'updated';
      isFallback = true;
      fallbackReason = 'هذا الدرس غير مدرج في ملف الكتاب المرفق؛ تم عرض آخر نسخة محدّثة.';
    } else {
      chosen = aiLesson!;
      actualSource = 'ai';
      isFallback = true;
      fallbackReason = 'هذا الدرس مولّد بالذكاء الاصطناعي ولا يملك نسخة رسمية في الكتاب بعد.';
    }
  } else if (preferredSource === 'updated') {
    if (updatedLesson) {
      chosen = updatedLesson;
      actualSource = 'updated';
    } else if (aiLesson) {
      chosen = aiLesson;
      actualSource = 'ai';
      isFallback = true;
      fallbackReason = 'لا توجد نسخة محدّثة لهذا الدرس بعد؛ تم عرض النسخة المولّدة مؤقتاً.';
    } else {
      chosen = bookLesson!;
      actualSource = 'book';
      isFallback = true;
      fallbackReason = 'لا توجد نسخة محدّثة لهذا الدرس بعد؛ تم عرض نسخة الكتاب الرسمي.';
    }
  } else {
    // preferredSource === 'ai'
    if (aiLesson) {
      chosen = aiLesson;
      actualSource = 'ai';
    } else if (updatedLesson) {
      chosen = updatedLesson;
      actualSource = 'updated';
      isFallback = true;
      fallbackReason = 'لا توجد نسخة مولّدة بالذكاء الاصطناعي لهذا الدرس بعد؛ تم عرض آخر تحديث.';
    } else {
      chosen = bookLesson!;
      actualSource = 'book';
      isFallback = true;
      fallbackReason = 'لم يُولَّد هذا الدرس بالذكاء الاصطناعي بعد؛ تم عرض نسخة الكتاب الرسمي.';
    }
  }

  return {
    lesson: chosen,
    requestedSource: preferredSource,
    actualSource,
    isFallback,
    fallbackReason,
    availableSources,
    meta: mergedMeta,
  };
}

/**
 * Merges official catalog subjects with user-created/imported/AI lessons matching student level/grade/stream.
 */
export function getEnrichedSubjectsForStudent(
  baseSubjects: CurriculumSubject[],
  level: EducationLevel,
  grade: number,
  stream?: HighSchoolStream
): CurriculumSubject[] {
  ensureCatalogIndexed();
  const cloned = baseSubjects.map((subj) => ({
    ...subj,
    lessonsByTerm: {
      1: [...(subj.lessonsByTerm[1] ?? [])],
      2: [...(subj.lessonsByTerm[2] ?? [])],
      3: [...(subj.lessonsByTerm[3] ?? [])],
    },
  }));

  const byId = new Map<string, CurriculumSubject>();
  cloned.forEach((s) => byId.set(s.id, s));

  userRecordsMap.forEach((rec) => {
    const sample = rec.updated ?? rec.ai ?? rec.book;
    if (!sample) return;
    const rLevel = rec.meta.level ?? sample.level;
    const rGrade = rec.meta.grade ?? sample.grade;
    const rSubjectId = rec.meta.subjectId ?? sample.subjectId;
    if (!rSubjectId) return;
    if (rLevel && rLevel !== level) return;
    if (rGrade && rGrade !== grade) return;
    if (level === 'high' && stream && rec.meta.stream && rec.meta.stream !== stream) return;

    const targetSubject = byId.get(rSubjectId);
    if (!targetSubject) return;
    const term = (rec.meta.term ?? sample.term ?? 1) as TermNumber;
    const alreadyExists = targetSubject.lessonsByTerm[term].some((l) => l.id === rec.lessonId);
    if (!alreadyExists) {
      targetSubject.lessonsByTerm[term].push(sample);
    }
  });

  return cloned;
}

export function getLessonsForSubjectTerm(params: {
  subject: CurriculumSubject;
  term: TermNumber;
  level: EducationLevel;
  grade: number;
  stream?: HighSchoolStream;
  preferredSource: LessonSourceType;
}): {
  items: ResolvedLessonResult[];
  anyFallback: boolean;
  missingRequestedCount: number;
} {
  const { subject, term, level, grade, stream, preferredSource } = params;
  const enriched = getEnrichedSubjectsForStudent([subject], level, grade, stream)[0];
  const rawList = enriched?.lessonsByTerm?.[term] ?? [];
  const seen = new Set<string>();
  const items: ResolvedLessonResult[] = [];
  let anyFallback = false;
  let missingRequestedCount = 0;

  for (const raw of rawList) {
    if (!raw || seen.has(raw.id)) continue;
    seen.add(raw.id);
    const resolved = resolveLessonBySource({
      lessonId: raw.id,
      baseLesson: catalogIndexMap.has(raw.id) ? raw : undefined,
      preferredSource,
      ctx: {
        level,
        grade,
        stream,
        subjectId: subject.id,
        subjectName: subject.name,
        term,
      },
    });
    if (resolved) {
      if (resolved.isFallback) anyFallback = true;
      if (!resolved.availableSources.includes(preferredSource)) missingRequestedCount += 1;
      items.push(resolved);
    }
  }

  return { items, anyFallback, missingRequestedCount };
}

function saveRepoRecord(record: LessonRepoRecord) {
  userRecordsMap.set(record.lessonId, record);
  persistFallbackToLocalStorage();
  void writeRecordToIdb(record);
  notifyListeners();
}

export function saveUpdatedLesson(
  lesson: CurriculumLesson,
  ctx: LessonContextMeta = {},
  summaryNote = 'تحديث يدوي للمحتوى'
): CurriculumLesson {
  ensureCatalogIndexed();
  const existing = userRecordsMap.get(lesson.id);
  const catalogEntry = catalogIndexMap.get(lesson.id);

  const mergedMeta: LessonContextMeta = {
    level: ctx.level ?? lesson.level ?? existing?.meta.level ?? catalogEntry?.subject.levels[0] ?? 'middle',
    grade: ctx.grade ?? lesson.grade ?? existing?.meta.grade ?? catalogEntry?.subject.grades?.[0] ?? 1,
    stream: ctx.stream ?? lesson.stream ?? existing?.meta.stream ?? catalogEntry?.subject.streams?.[0],
    subjectId: ctx.subjectId ?? lesson.subjectId ?? existing?.meta.subjectId ?? catalogEntry?.subject.id ?? 'general',
    subjectName: ctx.subjectName ?? existing?.meta.subjectName ?? catalogEntry?.subject.name ?? 'مادة دراسية',
    term: ctx.term ?? lesson.term ?? existing?.meta.term ?? catalogEntry?.term ?? 1,
  };

  const prevVersions = existing?.versions ?? [];
  const maxVersion = Math.max(
    existing?.updated?.version ?? 0,
    ...prevVersions.map((v) => v.version),
    0
  );
  const nextVersion = maxVersion + 1;
  const now = Date.now();

  const normalized = normalizeLessonToUnified(
    {
      ...lesson,
      hasFullContent: true,
      version: nextVersion,
      updatedAt: now,
      approved: true,
      needsReview: false,
      isAiGenerated: false,
    },
    mergedMeta,
    'updated'
  );

  const nextEntry: LessonVersionEntry = {
    version: nextVersion,
    source: 'updated',
    updatedAt: now,
    summaryNote,
    lessonSnapshot: stripVersionsForSnapshot(normalized),
  };

  const updatedVersions = [nextEntry, ...prevVersions].slice(0, 15);
  normalized.versions = updatedVersions;

  const record: LessonRepoRecord = {
    lessonId: normalized.id,
    meta: mergedMeta,
    book: existing?.book ?? catalogEntry?.lesson,
    updated: normalized,
    ai: existing?.ai,
    versions: updatedVersions,
  };

  saveRepoRecord(record);
  return normalized;
}

export function saveAiGeneratedLessonToRepo(
  lesson: CurriculumLesson,
  ctx: LessonContextMeta = {},
  options: { promoteToUpdated?: boolean; approved?: boolean; summaryNote?: string } = {}
): CurriculumLesson {
  ensureCatalogIndexed();
  const existing = userRecordsMap.get(lesson.id);
  const catalogEntry = catalogIndexMap.get(lesson.id);

  const mergedMeta: LessonContextMeta = {
    level: ctx.level ?? lesson.level ?? existing?.meta.level ?? catalogEntry?.subject.levels[0] ?? 'middle',
    grade: ctx.grade ?? lesson.grade ?? existing?.meta.grade ?? catalogEntry?.subject.grades?.[0] ?? 1,
    stream: ctx.stream ?? lesson.stream ?? existing?.meta.stream ?? catalogEntry?.subject.streams?.[0],
    subjectId: ctx.subjectId ?? lesson.subjectId ?? existing?.meta.subjectId ?? catalogEntry?.subject.id ?? 'general',
    subjectName: ctx.subjectName ?? existing?.meta.subjectName ?? catalogEntry?.subject.name ?? 'مادة دراسية',
    term: ctx.term ?? lesson.term ?? existing?.meta.term ?? catalogEntry?.term ?? 1,
  };

  const now = Date.now();
  const prevVersions = existing?.versions ?? [];
  const nextVersion = Math.max(existing?.ai?.version ?? 0, ...prevVersions.map((v) => v.version), 0) + 1;

  const normalizedAi = normalizeLessonToUnified(
    {
      ...lesson,
      hasFullContent: true,
      version: nextVersion,
      updatedAt: now,
      approved: options.approved ?? false,
      needsReview: !(options.approved ?? false),
      isAiGenerated: true,
    },
    mergedMeta,
    'ai'
  );

  const versionItem: LessonVersionEntry = {
    version: nextVersion,
    source: 'ai',
    updatedAt: now,
    summaryNote: options.summaryNote ?? 'توليد بالذكاء الاصطناعي',
    lessonSnapshot: stripVersionsForSnapshot(normalizedAi),
  };

  const versions = [versionItem, ...prevVersions].slice(0, 15);
  normalizedAi.versions = versions;

  const record: LessonRepoRecord = {
    lessonId: normalizedAi.id,
    meta: mergedMeta,
    book: existing?.book ?? catalogEntry?.lesson,
    updated: existing?.updated,
    ai: normalizedAi,
    versions,
  };

  saveRepoRecord(record);

  if (options.promoteToUpdated) {
    return saveUpdatedLesson(
      { ...normalizedAi, approved: true, needsReview: false },
      mergedMeta,
      'اعتماد وترقية نسخة الذكاء الاصطناعي إلى آخر تحديث'
    );
  }

  return normalizedAi;
}

export function promoteAiLessonToUpdated(
  lessonId: string,
  summaryNote = 'تمت المراجعة والاعتماد من نسخة الذكاء الاصطناعي'
): CurriculumLesson | null {
  const existing = userRecordsMap.get(lessonId);
  if (!existing?.ai) return null;
  const approvedAi: CurriculumLesson = {
    ...existing.ai,
    approved: true,
    needsReview: false,
  };
  existing.ai = approvedAi;
  return saveUpdatedLesson(approvedAi, existing.meta, summaryNote);
}

export function revertLessonToVersion(lessonId: string, targetVersion: number): CurriculumLesson | null {
  const existing = userRecordsMap.get(lessonId);
  if (!existing) return null;
  const target = existing.versions.find((v) => v.version === targetVersion);
  if (!target) return null;

  return saveUpdatedLesson(
    {
      ...target.lessonSnapshot,
      approved: true,
      needsReview: false,
    },
    existing.meta,
    `استرجاع الإصدار رقم v${targetVersion}`
  );
}

export function deleteUserLesson(
  lessonId: string,
  scope: 'ai' | 'updated' | 'all_user' = 'all_user'
): void {
  const existing = userRecordsMap.get(lessonId);
  if (!existing) return;

  if (scope === 'ai') {
    delete existing.ai;
  } else if (scope === 'updated') {
    delete existing.updated;
  } else {
    delete existing.ai;
    delete existing.updated;
    existing.versions = [];
  }

  if (!existing.ai && !existing.updated && (!existing.versions || existing.versions.length === 0)) {
    userRecordsMap.delete(lessonId);
    persistFallbackToLocalStorage();
    void deleteRecordFromIdb(lessonId);
    notifyListeners();
    return;
  }

  saveRepoRecord({ ...existing });
}

export function getLessonRecord(lessonId: string): LessonRepoRecord | undefined {
  return userRecordsMap.get(lessonId);
}

export function listAllManagedLessons(filter?: {
  level?: EducationLevel;
  subjectId?: string;
  source?: LessonSourceType | 'all';
  search?: string;
}): ManagedLessonSummary[] {
  ensureCatalogIndexed();
  const allIds = new Set<string>([...catalogIndexMap.keys(), ...userRecordsMap.keys()]);
  const results: ManagedLessonSummary[] = [];
  const q = filter?.search?.trim().toLowerCase() ?? '';

  allIds.forEach((lessonId) => {
    const cat = catalogIndexMap.get(lessonId);
    const rec = userRecordsMap.get(lessonId);
    const activeLesson = rec?.updated ?? rec?.ai ?? rec?.book ?? cat?.lesson;
    if (!activeLesson) return;

    const level = rec?.meta.level ?? activeLesson.level ?? cat?.subject.levels[0] ?? 'middle';
    const grade = rec?.meta.grade ?? activeLesson.grade ?? cat?.subject.grades?.[0] ?? 1;
    const subjectId = rec?.meta.subjectId ?? activeLesson.subjectId ?? cat?.subject.id ?? 'general';
    const subjectName = rec?.meta.subjectName ?? cat?.subject.name ?? subjectId;
    const term = (rec?.meta.term ?? activeLesson.term ?? cat?.term ?? 1) as TermNumber;

    const hasBook = Boolean(rec?.book || cat?.lesson);
    const hasUpdated = Boolean(rec?.updated);
    const hasAi = Boolean(rec?.ai);
    const availableSources: LessonSourceType[] = [];
    if (hasBook) availableSources.push('book');
    if (hasUpdated) availableSources.push('updated');
    if (hasAi) availableSources.push('ai');

    if (filter?.level && level !== filter.level) return;
    if (filter?.subjectId && filter.subjectId !== 'all' && subjectId !== filter.subjectId) return;
    if (filter?.source && filter.source !== 'all' && !availableSources.includes(filter.source)) return;
    if (q && !activeLesson.title.toLowerCase().includes(q) && !subjectName.toLowerCase().includes(q)) {
      return;
    }

    const latestVersion = Math.max(
      rec?.updated?.version ?? 0,
      rec?.ai?.version ?? 0,
      hasBook ? 1 : 0
    );
    const latestUpdatedAt = Math.max(rec?.updated?.updatedAt ?? 0, rec?.ai?.updatedAt ?? 0) || undefined;

    results.push({
      lessonId,
      title: activeLesson.title,
      subjectId,
      subjectName,
      level,
      grade,
      term,
      availableSources,
      latestUpdatedAt,
      latestVersion,
      hasBook,
      hasUpdated,
      hasAi,
      needsReview: Boolean(hasAi && !rec?.ai?.approved && !hasUpdated),
      activeLesson,
    });
  });

  return results.sort((a, b) => (b.latestUpdatedAt ?? 0) - (a.latestUpdatedAt ?? 0));
}

export function exportRepositoryBackupJson(): string {
  const records: LessonRepoRecord[] = [];
  userRecordsMap.forEach((rec) => {
    records.push(rec);
  });
  return JSON.stringify(
    {
      schema: 'farah-lesson-repository-v1',
      exportedAt: Date.now(),
      records,
    },
    null,
    2
  );
}

export function importRepositoryBackupJson(
  jsonText: string,
  fallbackCtx: LessonContextMeta = {}
): { importedCount: number; errors: string[] } {
  ensureCatalogIndexed();
  const errors: string[] = [];
  let importedCount = 0;

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { importedCount: 0, errors: ['ملف JSON غير صالح ولا يمكن قراءته.'] };
  }

  const pushImportedLesson = (raw: Partial<CurriculumLesson>, meta?: LessonContextMeta) => {
    if (!raw || !raw.title) {
      errors.push('تم تجاهل عنصر لعدم احتوائه على عنوان درس.');
      return;
    }
    const id =
      raw.id && typeof raw.id === 'string'
        ? raw.id
        : `imp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const lessonPayload: CurriculumLesson = normalizeLessonToUnified(
      {
        id,
        title: raw.title,
        term: (raw.term as TermNumber) || meta?.term || fallbackCtx.term || 1,
        estimatedMinutes: raw.estimatedMinutes || 15,
        hasFullContent: true,
        sourcePage: raw.sourcePage,
        unitTitle: raw.unitTitle,
        objectives: raw.objectives ?? [],
        summary: raw.summary ?? [],
        explanation: raw.explanation ?? { intro: '', sections: [] },
        timeline: raw.timeline ?? [],
        keyTerms: raw.keyTerms ?? [],
        mindMap: raw.mindMap ?? { id: 'root', label: raw.title, children: [] },
        flashcards: raw.flashcards ?? [],
        mnemonics: raw.mnemonics ?? [],
        quiz: raw.quiz ?? [],
        questionBank: raw.questionBank,
        gameData: raw.gameData,
        exercises: raw.exercises ?? [],
        commonMistakes: raw.commonMistakes ?? [],
        visualNotes: raw.visualNotes ?? [],
        mapExercise: raw.mapExercise ?? null,
        documentAnalysis: raw.documentAnalysis,
      },
      { ...fallbackCtx, ...meta },
      'updated'
    );
    // Preserve official book record if present, save imported as new 'updated' version
    saveUpdatedLesson(lessonPayload, { ...fallbackCtx, ...meta }, 'استيراد من ملف JSON');
    importedCount += 1;
  };

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.records)) {
      for (const rec of obj.records as LessonRepoRecord[]) {
        if (rec.updated) pushImportedLesson(rec.updated, rec.meta);
        else if (rec.ai) pushImportedLesson(rec.ai, rec.meta);
        else if (rec.book) pushImportedLesson(rec.book, rec.meta);
      }
      return { importedCount, errors };
    }
    if (Array.isArray(obj.lessons)) {
      for (const l of obj.lessons as Partial<CurriculumLesson>[]) {
        pushImportedLesson(l, {
          level: (obj.level as EducationLevel) ?? fallbackCtx.level,
          grade: (obj.grade as number) ?? fallbackCtx.grade,
          subjectId: (obj.subjectId as string) ?? fallbackCtx.subjectId,
          subjectName: (obj.subjectName as string) ?? fallbackCtx.subjectName,
        });
      }
      return { importedCount, errors };
    }
    if (Array.isArray(parsed)) {
      for (const l of parsed as Partial<CurriculumLesson>[]) {
        pushImportedLesson(l, fallbackCtx);
      }
      return { importedCount, errors };
    }
    if (typeof obj.title === 'string') {
      pushImportedLesson(obj as Partial<CurriculumLesson>, fallbackCtx);
      return { importedCount, errors };
    }
  }

  return { importedCount, errors: errors.length ? errors : ['صيغة الملف غير مدعومة للاستيراد.'] };
}

/**
 * Matches a question/mistake/page text to the closest LessonCard index in LessonStudio
 * so clicking "راجع الدرس" jumps straight to the relevant card.
 */
export function findRelevantCardIndex(
  lesson: CurriculumLesson,
  level: EducationLevel,
  hintOrQuery?: number | string
): number {
  const cards = buildLessonCards(lesson, level);
  if (cards.length === 0) return 0;

  if (typeof hintOrQuery === 'number' && Number.isFinite(hintOrQuery)) {
    return Math.max(0, Math.min(cards.length - 1, Math.round(hintOrQuery)));
  }

  const query = typeof hintOrQuery === 'string' ? hintOrQuery.trim() : '';
  if (!query) {
    const summaryIdx = cards.findIndex((c) => c.kind === 'summary' || c.kind === 'explanation');
    return summaryIdx >= 0 ? summaryIdx : 0;
  }

  const tokens = query
    .replace(/[«»""()[\]؟?!.,:؛]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length >= 3);

  if (tokens.length === 0) return 0;

  let bestIdx = 0;
  let bestScore = -1;

  cards.forEach((card, idx) => {
    if (card.kind === 'takeaways') return;
    const haystack = [
      card.title,
      card.badge,
      ...(card.bullets ?? []),
      ...(card.paragraphs ?? []),
      card.exampleBox ?? '',
      ...(card.terms ?? []).map((t) => `${t.term} ${t.definition}`),
      ...(card.timelineEntries ?? []).map((t) => `${t.date} ${t.event} ${t.significance}`),
      ...(card.mistakes ?? []),
      ...(card.mnemonics ?? []).map((m) => `${m.title} ${m.content}`),
    ]
      .join(' ')
      .toLowerCase();

    let score = 0;
    for (const tok of tokens) {
      if (haystack.includes(tok)) {
        score += tok.length >= 5 ? 2 : 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });

  if (bestScore <= 0) {
    const fallbackIdx = cards.findIndex((c) => c.kind === 'summary' || c.kind === 'explanation');
    return fallbackIdx >= 0 ? fallbackIdx : 0;
  }
  return bestIdx;
}
