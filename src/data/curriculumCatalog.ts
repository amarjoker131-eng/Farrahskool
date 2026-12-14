import rawCurriculum from './curriculum.json';
import rawHistoryGeo5ap from '../../data/history-geo-5ap.json';
import type {
  CurriculumLesson,
  CurriculumMetadata,
  CurriculumSubject,
  DocumentAnalysisExercise,
  EducationLevel,
  ExerciseItem,
  HighSchoolStream,
  KeyTermEntry,
  MapExerciseData,
  MindMapNode,
  TermNumber,
  TimelineEntry,
} from '../types/curriculum';

const catalogData = rawCurriculum as CurriculumMetadata;

interface RawHistoryGeoLesson {
  id: string;
  title: string;
  estimatedMinutes: number;
  source_page?: string;
  pdf_page?: number;
  missingPagesNote?: string;
  strictBookOnly?: boolean;
  objectives: string[];
  summary: string[];
  explanation: {
    intro: string;
    sections: Array<{ heading: string; body: string; algerianExample: string }>;
  };
  timeline?: TimelineEntry[];
  key_terms?: KeyTermEntry[];
  mind_map: MindMapNode;
  flashcards: Array<{ id: string; front: string; back: string; hint?: string }>;
  mnemonics: Array<{ type: string; title: string; content: string; tip?: string }>;
  quiz: CurriculumLesson['quiz'];
  exercises?: ExerciseItem[];
  document_analysis?: DocumentAnalysisExercise;
  map_exercise?: MapExerciseData | null;
  common_mistakes?: string[];
}

interface RawHistoryGeoDataset {
  level: EducationLevel;
  grade: number;
  levelLabel: string;
  sourceFiles: {
    textbook: string;
    guide?: string;
    notes?: string[];
  };
  subjects: Record<
    string,
    {
      id: string;
      name: string;
      language?: 'ar' | 'fr' | 'en';
      colorKey?: CurriculumSubject['colorKey'];
      textbook?: string;
      guide?: string;
      maxPages?: number;
      statusNote?: string;
      terms: Record<
        string,
        {
          label: string;
          termNote?: string;
          units: Array<{
            id: string;
            title: string;
            domainCompetency?: string;
            lessons: RawHistoryGeoLesson[];
          }>;
        }
      >;
    }
  >;
}

/**
 * Generic loader for any `data/history-geo-[level].json` file following the structure:
 * level -> subject (تاريخ | جغرافيا | تربية مدنية) -> term (1/2/3) -> unit -> lesson
 */
export function loadHistoryGeoDataset(dataset: RawHistoryGeoDataset): CurriculumSubject[] {
  const subjects: CurriculumSubject[] = [];

  for (const subjRaw of Object.values(dataset.subjects)) {
    const lessonsByTerm: CurriculumSubject['lessonsByTerm'] = { 1: [], 2: [], 3: [] };

    ([1, 2, 3] as TermNumber[]).forEach((termNum) => {
      const termData = subjRaw.terms?.[String(termNum)];
      if (!termData) return;

      for (const unit of termData.units || []) {
        for (const rawLesson of unit.lessons || []) {
          // Convert document_analysis into structured exercises so existing exercise tab works seamlessly too
          const derivedExercises: ExerciseItem[] =
            rawLesson.exercises && rawLesson.exercises.length > 0
              ? rawLesson.exercises
              : rawLesson.document_analysis
                ? rawLesson.document_analysis.questions.map((q, qIdx) => ({
                    id: `${rawLesson.id}_doc_ex_${qIdx + 1}`,
                    difficulty: qIdx === 0 ? 'easy' : 'medium',
                    examStyle: `تحليل وثيقة (${rawLesson.document_analysis?.documentSource ?? 'الكتاب المدرسي'})`,
                    statement: `${rawLesson.document_analysis?.documentText ?? ''}\n\nالسؤال: ${q.question}`,
                    steps: [
                      'اقرأ السند المأخوذ من الكتاب المدرسي بتركيز واستخرج الكلمات المفتاحية.',
                      'اربط المعطيات بأحداث الدرس وتواريخه دون إضافة معلومات من خارج الكتاب.',
                    ],
                    finalAnswer: q.modelAnswer,
                  }))
                : [];

          lessonsByTerm[termNum].push({
            id: rawLesson.id,
            title: rawLesson.title,
            term: termNum,
            estimatedMinutes: rawLesson.estimatedMinutes,
            hasFullContent: true,
            unitTitle: unit.title,
            domainCompetency: unit.domainCompetency,
            sourcePage: rawLesson.source_page,
            pdfPage: rawLesson.pdf_page,
            pdfUrl: subjRaw.textbook ?? dataset.sourceFiles.textbook,
            pdfMaxPages: subjRaw.maxPages ?? 91,
            pdfDownloadName:
              subjRaw.id === 'prim5_geography'
                ? 'كتاب-الجغرافيا-السنة-الخامسة-ابتدائي.pdf'
                : 'كتاب-التاريخ-السنة-الخامسة-ابتدائي.pdf',
            missingPagesNote: rawLesson.missingPagesNote,
            termReviewNote: termData.termNote,
            strictBookOnly: rawLesson.strictBookOnly ?? true,
            objectives: rawLesson.objectives || [],
            summary: rawLesson.summary || [],
            explanation: rawLesson.explanation,
            timeline: rawLesson.timeline || [],
            keyTerms: rawLesson.key_terms || [],
            mindMap: rawLesson.mind_map,
            flashcards: rawLesson.flashcards || [],
            mnemonics: rawLesson.mnemonics || [],
            quiz: rawLesson.quiz || [],
            exercises: derivedExercises,
            documentAnalysis: rawLesson.document_analysis,
            mapExercise: rawLesson.map_exercise ?? null,
            commonMistakes: rawLesson.common_mistakes || [],
          });
        }
      }
    });

    subjects.push({
      id: subjRaw.id,
      name: subjRaw.name,
      language: subjRaw.language ?? 'ar',
      colorKey: subjRaw.colorKey ?? 'indigo',
      levels: [dataset.level],
      grades: [dataset.grade],
      descriptionNote: subjRaw.statusNote,
      lessonsByTerm,
    });
  }

  return subjects;
}

const structuredHistoryGeoSubjects: CurriculumSubject[] = [
  ...loadHistoryGeoDataset(rawHistoryGeo5ap as unknown as RawHistoryGeoDataset),
];

const extraSubjectTemplates: CurriculumSubject[] = [
  {
    id: 'prim_science',
    name: 'التربية العلمية والتكنولوجية',
    language: 'ar',
    colorKey: 'teal',
    levels: ['primary'],
    lessonsByTerm: {
      1: [
        {
          id: 'prim-sci-respiration',
          title: 'التنفس والقواعد الصحية للتنفس',
          term: 1,
          estimatedMinutes: 12,
          hasFullContent: false,
          objectives: ['التعرف على مسار الهواء أثناء الشهيق والزفير', 'الالتزام بالقواعد الصحية لحماية الجهاز التنفسي'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'التنفس', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      2: [
        {
          id: 'prim-sci-plants',
          title: 'حاجيات النبات الأخضر للنمو',
          term: 2,
          estimatedMinutes: 12,
          hasFullContent: false,
          objectives: ['تحديد حاجة النبات إلى الماء والأملاح المعدنية والضوء'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'النبات الأخضر', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      3: [],
    },
  },
  {
    id: 'prim_hist_geo',
    name: 'التاريخ والجغرافيا',
    language: 'ar',
    colorKey: 'indigo',
    levels: ['primary'],
    grades: [3, 4],
    lessonsByTerm: {
      1: [
        {
          id: 'prim-hg-phases',
          title: 'المراحل التاريخية الكبرى وتاريخ الجزائر القديم',
          term: 1,
          estimatedMinutes: 14,
          hasFullContent: false,
          objectives: ['تحديد المعالم الزمنية للمراحل التاريخية الأربع'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'المراحل التاريخية', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      2: [
        {
          id: 'prim-hg-map',
          title: 'موقع الجزائر الجغرافي والتضاريس',
          term: 2,
          estimatedMinutes: 14,
          hasFullContent: false,
          objectives: ['تحديد موقع الجزائر في شمال إفريقيا والمناخ السائد'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'جغرافيا الجزائر', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      3: [],
    },
  },
  {
    id: 'mid_science',
    name: 'علوم الطبيعة والحياة',
    language: 'ar',
    colorKey: 'teal',
    levels: ['middle'],
    lessonsByTerm: {
      1: [
        {
          id: 'mid-sci-digestion',
          title: 'تحولات الأغذية خلال الهضم والإنزيمات',
          term: 1,
          estimatedMinutes: 18,
          hasFullContent: false,
          objectives: ['تفسير التحول الآلي والكيميائي للأغذية ودور الإنزيمات النوعية'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'الهضم', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      2: [
        {
          id: 'mid-sci-immunity',
          title: 'الاستجابة المناعية النوعية واللانوعية',
          term: 2,
          estimatedMinutes: 20,
          hasFullContent: false,
          objectives: ['التمييز بين الخطوط الدفاعية الثلاثة للجسم'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'المناعة', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      3: [],
    },
  },
  {
    id: 'mid_hist_geo',
    name: 'التاريخ والجغرافيا',
    language: 'ar',
    colorKey: 'indigo',
    levels: ['middle'],
    lessonsByTerm: {
      1: [
        {
          id: 'mid-hg-occupation',
          title: 'الاحتلال الفرنسي للجزائر والمقاومات الشعبية',
          term: 1,
          estimatedMinutes: 18,
          hasFullContent: false,
          objectives: ['تحليل أسباب الاحتلال ومراحل المقاومة المسلحة'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'المقاومة الوطنية', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      2: [
        {
          id: 'mid-hg-revolution',
          title: 'الثورة التحريرية الكبرى 1954–1962',
          term: 2,
          estimatedMinutes: 20,
          hasFullContent: false,
          objectives: ['تحديد محطات الثورة التحريرية ومؤتمر الصومام ومفاوضات إيفيان'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'الثورة التحريرية', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      3: [],
    },
  },
  {
    id: 'mid_english',
    name: 'اللغة الإنجليزية (English)',
    language: 'en',
    colorKey: 'rose',
    levels: ['middle'],
    lessonsByTerm: {
      1: [
        {
          id: 'mid-en-landmarks',
          title: 'Me, Universal Landmarks and Outstanding Figures',
          term: 1,
          estimatedMinutes: 15,
          hasFullContent: false,
          objectives: ['Use comparative of equality and passive voice in historical descriptions'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'Landmarks', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      2: [],
      3: [],
    },
  },
  {
    id: 'mid_french',
    name: 'اللغة الفرنسية (Français)',
    language: 'fr',
    colorKey: 'sky',
    levels: ['middle'],
    lessonsByTerm: {
      1: [
        {
          id: 'mid-fr-argumentatif',
          title: "Le texte argumentatif : Thèse et Arguments",
          term: 1,
          estimatedMinutes: 15,
          hasFullContent: false,
          objectives: ["Identifier la thèse, les arguments et les connecteurs logiques"],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'Texte argumentatif', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      2: [],
      3: [],
    },
  },
  {
    id: 'high_science',
    name: 'علوم الطبيعة والحياة',
    language: 'ar',
    colorKey: 'teal',
    levels: ['high'],
    streams: ['st', 'se', 'math'],
    lessonsByTerm: {
      1: [
        {
          id: 'high-sci-protein',
          title: 'تركيب البروتين (الاستنساخ والترجمة)',
          term: 1,
          estimatedMinutes: 25,
          hasFullContent: false,
          objectives: ['شرح آليتي الاستنساخ في النواة والترجمة في الهيولى'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'تركيب البروتين', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      2: [
        {
          id: 'high-sci-enzymes',
          title: 'النشاط الإنزيمي للبروتينات',
          term: 2,
          estimatedMinutes: 22,
          hasFullContent: false,
          objectives: ['تفسير التخصص المزدوج للإنزيم وتأثير الحرارة وpH'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'الإنزيمات', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      3: [],
    },
  },
  {
    id: 'high_arabic',
    name: 'اللغة العربية وآدابها',
    language: 'ar',
    colorKey: 'amber',
    levels: ['high'],
    streams: ['st', 'lit', 'se', 'math', 'tm', 'ge', 'lp', 'lang'],
    lessonsByTerm: {
      1: [
        {
          id: 'high-ar-madih',
          title: 'شعر المديح النبوي والزهد في عصر الضعف',
          term: 1,
          estimatedMinutes: 18,
          hasFullContent: false,
          objectives: ['استخلاص خصائص شعر المديح عند البوصيري ومظاهر التقليد والتجديد'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'عصر الضعف', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      2: [
        {
          id: 'high-ar-mahjar',
          title: 'النزعة الإنسانية في شعر المهجر',
          term: 2,
          estimatedMinutes: 18,
          hasFullContent: false,
          objectives: ['تحليل خصائص المدرسة الرومانسية في المهجر (إيليا أبو ماضي)'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'المهجر', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      3: [],
    },
  },
  {
    id: 'high_hist_geo',
    name: 'التاريخ والجغرافيا',
    language: 'ar',
    colorKey: 'indigo',
    levels: ['high'],
    streams: ['st', 'lit', 'se', 'math', 'tm', 'ge', 'lp', 'lang'],
    lessonsByTerm: {
      1: [
        {
          id: 'high-hg-coldwar',
          title: 'بروز الصراع وتشكل العالم (الحرب الباردة)',
          term: 1,
          estimatedMinutes: 22,
          hasFullContent: false,
          objectives: ['تحديد أسباب واستراتيجيات الكتلتين خلال الحرب الباردة'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'الحرب الباردة', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      2: [],
      3: [],
    },
  },
  {
    id: 'high_ge_accounting',
    name: 'التسيير المحاسبي والمالي',
    language: 'ar',
    colorKey: 'emerald',
    levels: ['high'],
    streams: ['ge'],
    lessonsByTerm: {
      1: [
        {
          id: 'high-ge-amortization',
          title: 'الاهتلاكات ونقص قيمة التثبيتات',
          term: 1,
          estimatedMinutes: 24,
          hasFullContent: false,
          objectives: ['إعداد جدول الاهتلاك الخطي والمتناقص والمتزايد'],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'الاهتلاكات', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      2: [],
      3: [],
    },
  },
  {
    id: 'high_french',
    name: 'اللغة الفرنسية (Français)',
    language: 'fr',
    colorKey: 'sky',
    levels: ['high'],
    streams: ['st', 'lit', 'se', 'math', 'tm', 'ge', 'lp', 'lang'],
    lessonsByTerm: {
      1: [
        {
          id: 'high-fr-historique',
          title: "Le texte d'histoire : Visée communicative et objectivité",
          term: 1,
          estimatedMinutes: 18,
          hasFullContent: false,
          objectives: ["Dégager les marques de subjectivité ou d'objectivité dans un récit historique"],
          summary: [],
          explanation: { intro: '', sections: [] },
          mindMap: { id: 'root', label: 'Texte historique', children: [] },
          flashcards: [],
          mnemonics: [],
          quiz: [],
          exercises: [],
        },
      ],
      2: [],
      3: [],
    },
  },
];

export const curriculumLevels = catalogData.levels;
export const curriculumStreams = catalogData.streams;

function normalizeLessonArrays(lesson: CurriculumLesson): CurriculumLesson {
  return {
    ...lesson,
    objectives: Array.isArray(lesson.objectives) ? lesson.objectives : [],
    summary: Array.isArray(lesson.summary) ? lesson.summary : [],
    explanation: {
      intro: lesson.explanation?.intro ?? '',
      sections: Array.isArray(lesson.explanation?.sections) ? lesson.explanation.sections : [],
    },
    mindMap: lesson.mindMap?.children
      ? lesson.mindMap
      : { id: lesson.mindMap?.id || 'root', label: lesson.mindMap?.label || lesson.title, children: [] },
    timeline: Array.isArray(lesson.timeline) ? lesson.timeline : [],
    keyTerms: Array.isArray(lesson.keyTerms) ? lesson.keyTerms : [],
    flashcards: Array.isArray(lesson.flashcards) ? lesson.flashcards : [],
    mnemonics: Array.isArray(lesson.mnemonics) ? lesson.mnemonics : [],
    quiz: Array.isArray(lesson.quiz) ? lesson.quiz : [],
    exercises: Array.isArray(lesson.exercises) ? lesson.exercises : [],
    commonMistakes: Array.isArray(lesson.commonMistakes) ? lesson.commonMistakes : [],
    mapExercise: lesson.mapExercise
      ? {
          ...lesson.mapExercise,
          regions: Array.isArray(lesson.mapExercise.regions) ? lesson.mapExercise.regions : [],
        }
      : null,
  };
}

export function getAllSubjects(): CurriculumSubject[] {
  return [...structuredHistoryGeoSubjects, ...catalogData.subjects, ...extraSubjectTemplates].map(
    (subj) => ({
      ...subj,
      lessonsByTerm: {
        1: (subj.lessonsByTerm?.[1] ?? []).map(normalizeLessonArrays),
        2: (subj.lessonsByTerm?.[2] ?? []).map(normalizeLessonArrays),
        3: (subj.lessonsByTerm?.[3] ?? []).map(normalizeLessonArrays),
      },
    })
  );
}

export function getSubjectsForStudent(
  level: EducationLevel,
  grade: number,
  stream?: HighSchoolStream
): CurriculumSubject[] {
  return getAllSubjects().filter((subj) => {
    if (!subj.levels.includes(level)) return false;
    if (subj.grades && !subj.grades.includes(grade)) return false;
    if (level === 'high' && stream && subj.streams && !subj.streams.includes(stream)) {
      return false;
    }
    return true;
  });
}

export function getLevelLabel(level: EducationLevel, grade: number): string {
  const lvl = catalogData.levels.find((l) => l.id === level);
  const gr = lvl?.grades.find((g) => g.grade === grade);
  return gr?.label ?? lvl?.label ?? '';
}

export function getStreamLabel(stream?: HighSchoolStream): string {
  if (!stream) return '';
  return catalogData.streams.find((s) => s.id === stream)?.label ?? '';
}

export function resolveLessonWithCache(
  lesson: CurriculumLesson,
  aiCache: Record<string, CurriculumLesson>
): CurriculumLesson {
  if (aiCache?.[lesson.id]) {
    return normalizeLessonArrays(aiCache[lesson.id]);
  }
  return normalizeLessonArrays(lesson);
}

export function getAllLessonsForStudent(
  level: EducationLevel,
  grade: number,
  stream?: HighSchoolStream,
  aiCache: Record<string, CurriculumLesson> = {}
): Array<{ subject: CurriculumSubject; lesson: CurriculumLesson; term: TermNumber }> {
  const subjects = getSubjectsForStudent(level, grade, stream);
  const result: Array<{ subject: CurriculumSubject; lesson: CurriculumLesson; term: TermNumber }> = [];
  for (const subject of subjects) {
    ([1, 2, 3] as TermNumber[]).forEach((term) => {
      for (const raw of subject.lessonsByTerm[term] || []) {
        result.push({
          subject,
          lesson: resolveLessonWithCache(raw, aiCache),
          term,
        });
      }
    });
  }
  return result;
}
