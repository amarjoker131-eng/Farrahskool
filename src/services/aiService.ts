import type {
  CurriculumLesson,
  CurriculumSubject,
  EducationLevel,
  HighSchoolStream,
  MistakeAnalysisResult,
  MistakeRecord,
  OralEvaluationResult,
  StudentProfile,
  TermNumber,
} from '../types/curriculum';

export interface TutorMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface FeynmanResult {
  score: number;
  strengths: string[];
  missingPoints: string[];
  feedback: string;
}

export interface OralQuestionResult {
  question: string;
  hint: string;
  expectedKeyPoints: string[];
}

export type FarahStreamTask = 'chat' | 'simplify' | 'artifacts' | 'rapid_review';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const DEVICE_ID_STORAGE_KEY = 'farah-anon-device-id';

/**
 * معرّف عشوائي مجهول للجهاز يُستعمل فقط لحماية الوسيط الخلفي من إساءة الاستخدام (Rate Limit).
 * لا يحتوي على أي بيانات شخصية للتلميذ.
 */
export function getAnonymousDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,80}$/.test(existing)) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return 'dev_anonymous_client';
  }
}

export function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

/**
 * خصوصية الأطفال: لا نرسل الاسم الكامل أو الصورة أو المعرف الشخصي للذكاء الاصطناعي،
 * بل الاسم الأول فقط إذا سمح المستخدم بذلك.
 */
export function getSafeAiFirstName(
  profile: Pick<StudentProfile, 'name'> | null | undefined,
  shareFirstNameWithAi: boolean
): string {
  if (!shareFirstNameWithAi || !profile?.name) return '';
  const first = profile.name.trim().split(/\s+/)[0] || '';
  return first.slice(0, 24);
}

export function buildLessonContextText(lesson?: CurriculumLesson | null): string {
  if (!lesson) return '';
  const parts: string[] = [];
  if (lesson.objectives?.length) {
    parts.push(`أهداف الدرس:\n- ${lesson.objectives.join('\n- ')}`);
  }
  if (lesson.summary?.length) {
    parts.push(`ملخص الدرس:\n- ${lesson.summary.join('\n- ')}`);
  }
  if (lesson.explanation?.intro) {
    parts.push(`مقدمة الدرس:\n${lesson.explanation.intro}`);
  }
  if (lesson.explanation?.sections?.length) {
    parts.push(
      lesson.explanation.sections
        .map((s) => `${s.heading}:\n${s.body}${s.algerianExample ? `\nمثال: ${s.algerianExample}` : ''}`)
        .join('\n\n')
    );
  }
  if (lesson.timeline?.length) {
    parts.push(
      `التواريخ والأحداث:\n${lesson.timeline
        .map((t) => `- ${t.date}: ${t.event} (${t.significance})`)
        .join('\n')}`
    );
  }
  if (lesson.keyTerms?.length) {
    parts.push(
      `المصطلحات والشخصيات:\n${lesson.keyTerms
        .map((k) => `- ${k.term} (${k.category}): ${k.definition}`)
        .join('\n')}`
    );
  }
  if (lesson.documentAnalysis) {
    parts.push(
      `الوثيقة (${lesson.documentAnalysis.documentSource}):\n${lesson.documentAnalysis.documentText}`
    );
  }
  if (lesson.missingPagesNote) {
    parts.push(`ملاحظة المنهج: ${lesson.missingPagesNote}`);
  }
  return parts.filter(Boolean).join('\n\n').slice(0, 9500);
}

function buildUrl(path: string): string {
  return path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
}

function defaultHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'X-Device-Id': getAnonymousDeviceId(),
  };
}

function ensureOnline(): void {
  if (!isOnline()) {
    throw new Error('أنت الآن بدون إنترنت. تتوقف فرح الذكية مؤقتاً وتبقى الدروس والبطاقات والألعاب شغالة.');
  }
}

async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  ensureOnline();
  const res = await fetch(buildUrl(url), {
    method: 'POST',
    headers: defaultHeaders(),
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'تعذر الاتصال بالمساعدة فرح، يرجى المحاولة مجدداً.');
  }
  return data as T;
}

/**
 * البث المباشر لإجابة فرح مع الحفاظ على آخر 6 رسائل فقط.
 */
export async function streamFarahChat(
  params: {
    profile: StudentProfile;
    shareFirstNameWithAi: boolean;
    subject?: CurriculumSubject | null;
    lesson?: CurriculumLesson | null;
    cardTitle?: string;
    taskType?: FarahStreamTask;
    messages: TutorMessage[];
  },
  callbacks: {
    onDelta: (fullTextSoFar: string, chunk: string) => void;
    signal?: AbortSignal;
  }
): Promise<string> {
  ensureOnline();
  const payload = {
    studentFirstName: getSafeAiFirstName(params.profile, params.shareFirstNameWithAi),
    level: params.profile.level,
    grade: params.profile.grade,
    gender: params.profile.gender ?? 'unspecified',
    subjectName: params.subject?.name ?? '',
    lessonTitle: params.lesson?.title ?? 'مراجعة عامة',
    cardTitle: params.cardTitle ?? '',
    lessonText: buildLessonContextText(params.lesson),
    taskType: params.taskType ?? 'chat',
    messages: params.messages.slice(-6),
  };

  const res = await fetch(buildUrl('/api/ai/farah/stream'), {
    method: 'POST',
    headers: defaultHeaders(),
    body: JSON.stringify(payload),
    signal: callbacks.signal,
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'تعذر الاتصال بالمساعدة فرح حالياً.');
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream') || !res.body) {
    const json = (await res.json().catch(() => ({}))) as { reply?: string; delta?: string };
    const text = json.reply || json.delta || '';
    if (text) callbacks.onDelta(text, text);
    return text;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const jsonStr = trimmed.slice(5).trim();
      if (!jsonStr) continue;
      try {
        const evt = JSON.parse(jsonStr) as { delta?: string; done?: boolean; error?: string };
        if (evt.error) {
          throw new Error(evt.error);
        }
        if (evt.delta) {
          fullText += evt.delta;
          callbacks.onDelta(fullText, evt.delta);
        }
      } catch (e) {
        if (e instanceof Error && e.message && !e.message.includes('JSON')) {
          throw e;
        }
      }
    }
  }

  return fullText.trim() || 'لم أتمكن من صياغة رد واضح، هل يمكنك إعادة طرح سؤالك؟';
}

export async function requestOralQuestion(params: {
  profile: StudentProfile;
  shareFirstNameWithAi: boolean;
  subject?: CurriculumSubject | null;
  lesson: CurriculumLesson;
  askedQuestions: string[];
}): Promise<OralQuestionResult> {
  return postJson<OralQuestionResult>('/api/ai/farah/oral-question', {
    studentFirstName: getSafeAiFirstName(params.profile, params.shareFirstNameWithAi),
    level: params.profile.level,
    grade: params.profile.grade,
    gender: params.profile.gender ?? 'unspecified',
    subjectName: params.subject?.name ?? '',
    lessonTitle: params.lesson.title,
    lessonText: buildLessonContextText(params.lesson),
    askedQuestions: params.askedQuestions.slice(-5),
  });
}

export async function evaluateOralAnswer(params: {
  profile: StudentProfile;
  shareFirstNameWithAi: boolean;
  subject?: CurriculumSubject | null;
  lesson: CurriculumLesson;
  question?: string;
  studentAnswer: string;
  mode: 'oral_quiz' | 'feynman';
}): Promise<OralEvaluationResult> {
  return postJson<OralEvaluationResult>('/api/ai/farah/evaluate-oral', {
    studentFirstName: getSafeAiFirstName(params.profile, params.shareFirstNameWithAi),
    level: params.profile.level,
    grade: params.profile.grade,
    gender: params.profile.gender ?? 'unspecified',
    subjectName: params.subject?.name ?? '',
    lessonTitle: params.lesson.title,
    lessonText: buildLessonContextText(params.lesson),
    question: params.question ?? '',
    studentAnswer: params.studentAnswer,
    mode: params.mode,
  });
}

export async function analyzeMistakesWithFarah(params: {
  profile: StudentProfile;
  shareFirstNameWithAi: boolean;
  subjectName?: string;
  lessonTitle?: string;
  mistakes: MistakeRecord[];
}): Promise<MistakeAnalysisResult> {
  return postJson<MistakeAnalysisResult>('/api/ai/farah/analyze-mistakes', {
    studentFirstName: getSafeAiFirstName(params.profile, params.shareFirstNameWithAi),
    level: params.profile.level,
    grade: params.profile.grade,
    gender: params.profile.gender ?? 'unspecified',
    subjectName: params.subjectName ?? '',
    lessonTitle: params.lessonTitle ?? 'مراجعة الأخطاء',
    mistakes: params.mistakes.slice(0, 10).map((m) => ({
      question: m.question.question,
      correctAnswer: m.question.correctAnswer,
      wrongCount: m.wrongCount,
      explanation: m.question.explanation,
    })),
  });
}

export async function transcribeAudioWithGemini(params: {
  audioBase64: string;
  mimeType: string;
  language?: 'ar' | 'fr' | 'en';
}): Promise<string> {
  const data = await postJson<{ text: string }>('/api/ai/transcribe', params);
  return (data.text || '').trim();
}

export async function fetchFarahCloudTts(text: string, signal?: AbortSignal): Promise<string | null> {
  if (!isOnline()) return null;
  const clean = text.trim().slice(0, 600);
  if (!clean) return null;
  try {
    const data = await postJson<{ audioBase64?: string; mimeType?: string }>(
      '/api/ai/tts',
      { text: clean },
      signal
    );
    if (!data.audioBase64) return null;
    return `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`;
  } catch {
    return null;
  }
}

// Existing Lesson/Tutor exports unified cleanly here
export async function askSocraticTutor(params: {
  studentName: string;
  level: EducationLevel;
  grade: number;
  stream?: HighSchoolStream;
  subjectName: string;
  lessonTitle: string;
  lessonSummary: string[];
  lessonExplanation: string;
  strictBookOnly?: boolean;
  sourcePage?: string;
  messages: TutorMessage[];
}): Promise<string> {
  const data = await postJson<{ reply: string }>('/api/ai/tutor', {
    ...params,
    // Privacy: pass only first name
    studentName: params.studentName.trim().split(/\s+/)[0] || '',
    messages: params.messages.slice(-6),
  });
  return data.reply;
}

export async function simplifyLessonText(params: {
  level: EducationLevel;
  grade: number;
  subjectName: string;
  lessonTitle: string;
  currentText: string;
  stepDepth: number;
}): Promise<string> {
  const data = await postJson<{ simplified: string }>('/api/ai/simplify', params);
  return data.simplified;
}

export async function evaluateFeynmanExplanation(params: {
  studentName: string;
  level: EducationLevel;
  grade: number;
  lessonTitle: string;
  lessonSummary: string[];
  studentExplanation: string;
}): Promise<FeynmanResult> {
  return postJson<FeynmanResult>('/api/ai/feynman', {
    ...params,
    studentName: params.studentName.trim().split(/\s+/)[0] || '',
  });
}

export async function generateAiLesson(params: {
  level: EducationLevel;
  grade: number;
  stream?: HighSchoolStream;
  subjectName: string;
  term: TermNumber;
  lessonId: string;
  lessonTitle: string;
  language: 'ar' | 'fr' | 'en';
}): Promise<CurriculumLesson> {
  const data = await postJson<{ lesson: Omit<CurriculumLesson, 'id' | 'title' | 'term'> }>(
    '/api/ai/generate-lesson',
    params
  );
  return {
    ...data.lesson,
    id: params.lessonId,
    title: params.lessonTitle,
    term: params.term,
    isAiGenerated: true,
    hasFullContent: true,
  };
}
