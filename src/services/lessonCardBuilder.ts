import type {
  CurriculumLesson,
  DocumentAnalysisExercise,
  EducationLevel,
  ExerciseItem,
  KeyTermEntry,
  MapExerciseData,
  MindMapNode,
  MnemonicItem,
  TimelineEntry,
  VisualNoteItem,
} from '../types/curriculum';

export type LessonCardKind =
  | 'objectives'
  | 'summary'
  | 'explanation'
  | 'timeline'
  | 'map'
  | 'key_terms'
  | 'document'
  | 'mind_map'
  | 'mnemonics'
  | 'exercises'
  | 'visuals'
  | 'common_mistakes'
  | 'takeaways';

export interface LessonCardData {
  id: string;
  kind: LessonCardKind;
  badge: string;
  title: string;
  partLabel?: string;
  speechText: string;
  farahTip?: string;
  bullets?: string[];
  paragraphs?: string[];
  exampleBox?: string;
  timelineEntries?: TimelineEntry[];
  mapData?: MapExerciseData;
  terms?: KeyTermEntry[];
  documentData?: DocumentAnalysisExercise;
  mindMap?: MindMapNode;
  mnemonics?: MnemonicItem[];
  exerciseItem?: ExerciseItem;
  visualNote?: VisualNoteItem;
  mistakes?: string[];
  takeawayPoints?: string[];
}

function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

/** Word budget per card tailored cleanly to the student's stage */
export function getWordBudgetForLevel(level: EducationLevel): number {
  if (level === 'primary') return 38;
  if (level === 'middle') return 72;
  return 100;
}

/** Splits a long paragraph into sentence-aligned chunks under `maxWords` */
function splitParagraphByWords(text: string, maxWords: number): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (countWords(clean) <= maxWords) return [clean];

  const sentences = clean
    .split(/(?<=[.!؟؛\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 1) {
    // Fallback word slice when no punctuation splits exist
    const words = clean.split(/\s+/);
    const chunks: string[] = [];
    for (let i = 0; i < words.length; i += maxWords) {
      chunks.push(words.slice(i, i + maxWords).join(' '));
    }
    return chunks;
  }

  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (current && countWords(candidate) > maxWords) {
      chunks.push(current);
      current = sentence;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/** Groups short array items so each card stays within `maxWords` and item cap */
function chunkItemsByWords(items: string[], maxWords: number, maxItems = 4): string[][] {
  if (!items.length) return [];
  const groups: string[][] = [];
  let bucket: string[] = [];
  let wordsSoFar = 0;

  for (const item of items) {
    const w = countWords(item);
    if (bucket.length > 0 && (wordsSoFar + w > maxWords || bucket.length >= maxItems)) {
      groups.push(bucket);
      bucket = [item];
      wordsSoFar = w;
    } else {
      bucket.push(item);
      wordsSoFar += w;
    }
  }
  if (bucket.length > 0) groups.push(bucket);
  return groups;
}

const FARAH_TIPS: Record<LessonCardKind, string[]> = {
  objectives: ['لنبدأ معاً! اقرأ أهداف الدرس لتعرف ما سنكتشفه اليوم.'],
  summary: ['تذكّر هذه النقاط الذهبية، فهي قلب الدرس!'],
  explanation: ['تخيّل الموقف بوضوح، والمثال اليومي سيجعل الفهم سهلاً جداً!'],
  timeline: ['المس أي حدث على السلم الزمني لتقرأ قصته وتختبر حفظك للتاريخ!'],
  map: ['أرني مهارتك في تحديد المعالم على الخريطة!'],
  key_terms: ['المس أي بطاقة مصطلح لتفتح لك تعريفه بوضوح.'],
  document: ['اقرأ الوثيقة بتركيز كالمحقق الصغير ثم تحقّق من الإجابة!'],
  mind_map: ['افتح الفروع لترى كيف تترابط أفكار الدرس في عقلك!'],
  mnemonics: ['هذه الخدعة الذكية ستجعلك لا تنسى المعلومة أبداً!'],
  exercises: ['جرّب التفكير في الحل أولاً، ثم اكشف الخطوة التالية!'],
  visuals: ['الصور والرسوم تساعد الذاكرة على التذكر بسرعة.'],
  common_mistakes: ['انتبه جيداً! تجنّب هذه الأخطاء لتفوز بالعلامة الكاملة.'],
  takeaways: ['رائع جداً يا بطل! الآن ثبّت ما تعلمته بالبطاقات أو الاختبار السريع.'],
};

function pickTip(level: EducationLevel, kind: LessonCardKind, idx: number): string | undefined {
  if (level !== 'primary') return undefined;
  const list = FARAH_TIPS[kind];
  return list[idx % list.length];
}

/**
 * Splits a CurriculumLesson into single-idea, screen-friendly cards following the exact pedagogical sequence:
 * 1. Objectives -> 2. Smart Summary -> 3. Explanation -> 4. Timeline / Map ->
 * 5. Key Terms (& Document/Exercises/Visuals if available) -> 6. Mind Map ->
 * 7. Mnemonics -> 8. Common Mistakes -> 9. Takeaways & Next Step
 */
export function buildLessonCards(lesson: CurriculumLesson, level: EducationLevel): LessonCardData[] {
  const maxWords = getWordBudgetForLevel(level);
  const cards: LessonCardData[] = [];

  // 1. الأهداف (Objectives)
  if (lesson.objectives.length > 0) {
    const objChunks = chunkItemsByWords(lesson.objectives, maxWords, level === 'primary' ? 2 : 3);
    objChunks.forEach((group, idx) => {
      cards.push({
        id: `${lesson.id}_obj_${idx}`,
        kind: 'objectives',
        badge: 'أهداف الدرس',
        title: objChunks.length > 1 ? `ماذا سنتعلم في هذا الدرس؟ (${idx + 1}/${objChunks.length})` : 'ماذا سنتعلم في هذا الدرس؟',
        partLabel: lesson.domainCompetency ? `الكفاءة: ${lesson.domainCompetency}` : undefined,
        bullets: group,
        speechText: `أهداف الدرس. ${group.join('. ')}`,
        farahTip: pickTip(level, 'objectives', idx),
      });
    });
  }

  // 2. الملخص الذكي (Summary)
  if (lesson.summary.length > 0) {
    const sumChunks = chunkItemsByWords(lesson.summary, maxWords, level === 'primary' ? 2 : 3);
    sumChunks.forEach((group, idx) => {
      cards.push({
        id: `${lesson.id}_sum_${idx}`,
        kind: 'summary',
        badge: 'الملخص الذكي',
        title:
          sumChunks.length > 1
            ? `الفكرة الأساسية (${idx + 1}/${sumChunks.length})`
            : 'ملخص الدرس في نقاط واضحة',
        bullets: group,
        speechText: `الملخص الذكي. ${group.join('. ')}`,
        farahTip: pickTip(level, 'summary', idx),
      });
    });
  }

  // 3. الشرح (Explanation: intro + sections auto-split by word budget)
  if (lesson.explanation.intro.trim()) {
    const introChunks = splitParagraphByWords(lesson.explanation.intro, maxWords);
    introChunks.forEach((chunk, idx) => {
      cards.push({
        id: `${lesson.id}_intro_${idx}`,
        kind: 'explanation',
        badge: 'مدخل الشرح',
        title: introChunks.length > 1 ? `تمهيد الدرس (${idx + 1}/${introChunks.length})` : 'تمهيد الدرس',
        paragraphs: [chunk],
        speechText: chunk,
        farahTip: pickTip(level, 'explanation', idx),
      });
    });
  }

  lesson.explanation.sections.forEach((sec, sIdx) => {
    const bodyChunks = splitParagraphByWords(sec.body, maxWords);
    bodyChunks.forEach((chunk, cIdx) => {
      const isLastChunk = cIdx === bodyChunks.length - 1;
      const includeExample = isLastChunk && Boolean(sec.algerianExample?.trim());
      cards.push({
        id: `${lesson.id}_exp_${sIdx}_${cIdx}`,
        kind: 'explanation',
        badge: 'شرح مبسّط',
        title: sec.heading,
        partLabel: bodyChunks.length > 1 ? `الجزء ${cIdx + 1} من ${bodyChunks.length}` : undefined,
        paragraphs: [chunk],
        exampleBox: includeExample ? sec.algerianExample : undefined,
        speechText: `${sec.heading}. ${chunk}${includeExample ? `. مثال: ${sec.algerianExample}` : ''}`,
        farahTip: pickTip(level, 'explanation', sIdx + cIdx),
      });
    });
  });

  // 4. الخط الزمني أو الخريطة (Timeline / Map)
  if (lesson.timeline && lesson.timeline.length > 0) {
    cards.push({
      id: `${lesson.id}_timeline`,
      kind: 'timeline',
      badge: 'السلم الزمني التفاعلي',
      title: 'أهم المحطات والتواريخ',
      timelineEntries: lesson.timeline,
      speechText: `التواريخ والأحداث الرئيسية: ${lesson.timeline
        .map((t) => `${t.date}: ${t.event}`)
        .join('. ')}`,
      farahTip: pickTip(level, 'timeline', 0),
    });
  }

  if (lesson.mapExercise && lesson.mapExercise.regions.length > 0) {
    cards.push({
      id: `${lesson.id}_map`,
      kind: 'map',
      badge: 'الخريطة التفاعلية',
      title: lesson.mapExercise.title || 'تحديد المعالم على الخريطة',
      mapData: lesson.mapExercise,
      speechText: `${lesson.mapExercise.title}. ${lesson.mapExercise.instructions}`,
      farahTip: pickTip(level, 'map', 0),
    });
  }

  // 5. المصطلحات والشخصيات (Key Terms — interactive chips opening bottom sheet)
  if (lesson.keyTerms && lesson.keyTerms.length > 0) {
    const perCard = level === 'primary' ? 4 : 6;
    for (let i = 0; i < lesson.keyTerms.length; i += perCard) {
      const slice = lesson.keyTerms.slice(i, i + perCard);
      const pageNum = Math.floor(i / perCard) + 1;
      const totalPages = Math.ceil(lesson.keyTerms.length / perCard);
      cards.push({
        id: `${lesson.id}_terms_${i}`,
        kind: 'key_terms',
        badge: 'مصطلحات وشخصيات',
        title:
          totalPages > 1
            ? `اضغط على أي بطاقة لعرض التعريف (${pageNum}/${totalPages})`
            : 'المصطلحات والشخصيات الأساسية',
        terms: slice,
        speechText: slice.map((t) => `${t.term}: ${t.definition}`).join('. '),
        farahTip: pickTip(level, 'key_terms', i),
      });
    }
  }

  // Document analysis (preserve textbook document activity cleanly)
  if (lesson.documentAnalysis) {
    cards.push({
      id: `${lesson.id}_document`,
      kind: 'document',
      badge: 'دراسة وثيقة من الكتاب',
      title: lesson.documentAnalysis.title,
      partLabel: lesson.documentAnalysis.documentSource,
      documentData: lesson.documentAnalysis,
      speechText: `${lesson.documentAnalysis.title}. ${lesson.documentAnalysis.documentText}`,
      farahTip: pickTip(level, 'document', 0),
    });
  }

  // 6. الخريطة الذهنية (Mind Map)
  if (lesson.mindMap && lesson.mindMap.children.length > 0) {
    cards.push({
      id: `${lesson.id}_mindmap`,
      kind: 'mind_map',
      badge: 'الخريطة الذهنية',
      title: lesson.mindMap.label || lesson.title,
      mindMap: lesson.mindMap,
      speechText: `الخريطة الذهنية لـ ${lesson.mindMap.label}: ${lesson.mindMap.children
        .map((b) => `${b.label}: ${b.subItems.join('، ')}`)
        .join('. ')}`,
      farahTip: pickTip(level, 'mind_map', 0),
    });
  }

  // 7. حيل الحفظ (Mnemonics)
  if (lesson.mnemonics && lesson.mnemonics.length > 0) {
    const perCard = level === 'primary' ? 1 : 2;
    for (let i = 0; i < lesson.mnemonics.length; i += perCard) {
      const slice = lesson.mnemonics.slice(i, i + perCard);
      cards.push({
        id: `${lesson.id}_mnem_${i}`,
        kind: 'mnemonics',
        badge: 'حيل الحفظ الذكية',
        title:
          lesson.mnemonics.length > perCard
            ? `طريقة ذكية للتذكر (${Math.floor(i / perCard) + 1}/${Math.ceil(lesson.mnemonics.length / perCard)})`
            : 'احفظ الدرس بذكاء دون نسيان',
        mnemonics: slice,
        speechText: slice.map((m) => `${m.title}. ${m.content}`).join('. '),
        farahTip: pickTip(level, 'mnemonics', i),
      });
    }
  }

  // Optional Visual notes & Exercises (if textbook/subject has them, e.g. STEM or extra)
  if (lesson.visualNotes && lesson.visualNotes.length > 0) {
    lesson.visualNotes.forEach((v, idx) => {
      cards.push({
        id: `${lesson.id}_vis_${idx}`,
        kind: 'visuals',
        badge: 'رسم توضيحي',
        title: v.title,
        visualNote: v,
        speechText: `${v.title}. ${v.caption}`,
        farahTip: pickTip(level, 'visuals', idx),
      });
    });
  }

  if (lesson.exercises && lesson.exercises.length > 0 && !lesson.documentAnalysis) {
    lesson.exercises.slice(0, 3).forEach((ex, idx) => {
      cards.push({
        id: `${lesson.id}_ex_${idx}`,
        kind: 'exercises',
        badge: 'تمرين تطبيقي',
        title: ex.examStyle ? `تمرين (${ex.examStyle})` : `تمرين تطبيقي ${idx + 1}`,
        exerciseItem: ex,
        speechText: ex.statement,
        farahTip: pickTip(level, 'exercises', idx),
      });
    });
  }

  // 8. الأخطاء الشائعة (Common Mistakes)
  if (lesson.commonMistakes && lesson.commonMistakes.length > 0) {
    const mChunks = chunkItemsByWords(lesson.commonMistakes, maxWords, level === 'primary' ? 2 : 3);
    mChunks.forEach((group, idx) => {
      cards.push({
        id: `${lesson.id}_mistakes_${idx}`,
        kind: 'common_mistakes',
        badge: 'انتبه لهذه الأخطاء',
        title: 'أخطاء شائعة يتجنبها المتفوقون',
        mistakes: group,
        speechText: `أخطاء شائعة يجب تجنبها: ${group.join('. ')}`,
        farahTip: pickTip(level, 'common_mistakes', idx),
      });
    });
  }

  // 9. ما الذي تعلمته؟ (Final Takeaways + Direct Jump to Review Modes)
  const takeawaySource =
    lesson.summary.length > 0
      ? lesson.summary.slice(0, 3)
      : lesson.objectives.slice(0, 3);

  cards.push({
    id: `${lesson.id}_takeaways`,
    kind: 'takeaways',
    badge: 'خلاصة رحلتك',
    title: 'ما الذي تعلمته اليوم؟',
    takeawayPoints: takeawaySource,
    speechText: `أحسنت! أنهيت بطاقات درس ${lesson.title}. الآن اختبر نفسك بالبطاقات التعليمية أو الاختبار السريع.`,
    farahTip: pickTip(level, 'takeaways', 0),
  });

  return cards;
}
