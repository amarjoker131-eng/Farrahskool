import { useAppStore } from '../store/useAppStore';
import type {
  AiProviderId,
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
import {
  AiProviderError,
  callByokGeminiTts,
  callByokJson,
  callByokText,
  callByokTranscribe,
  type ConnectionTestResult,
  fetchAvailableModels,
  resolveActiveByok,
  streamByokChat,
  testByokConnection,
} from './aiByokClient';

export { AiProviderError, fetchAvailableModels, type ConnectionTestResult };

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
  return first.replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 24);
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

function getLevelPedagogyClient(level: string, grade: number): string {
  if (level === 'primary') {
    return `التلميذ في الطور الابتدائي (السنة ${grade} ابتدائي، عمر ${5 + grade} سنوات تقريباً). استعمل أسلوباً مرحاً، جملاً قصيرة جداً، أمثلة ملموسة من الحياة اليومية الجزائرية، وتشجيعاً لطيفاً.`;
  }
  if (level === 'middle') {
    return `التلميذ في الطور المتوسط (السنة ${grade} متوسط، عمر ${10 + grade} سنوات تقريباً). استعمل أسلوباً منظماً وواضحاً، اربط المفاهيم بأمثلة واقعية، ووجهه نحو التفكير المنطقي والاستعداد لشهادة التعليم المتوسط عند الحاجة.`;
  }
  return `التلميذ في الطور الثانوي (السنة ${grade} ثانوي). استعمل أسلوباً علمياً ومنهجياً يتماشى مع المنهاج الجزائري الرسمي ومعايير البكالوريا.`;
}

function buildFarahClientPrompt(params: {
  studentFirstName?: string;
  level?: string;
  grade?: number;
  gender?: string;
  subjectName?: string;
  lessonTitle?: string;
  cardTitle?: string;
  lessonText?: string;
  extraTaskDirective?: string;
}): string {
  const firstName = (params.studentFirstName || '').trim().split(/\s+/)[0] || '';
  const levelKey = params.level === 'primary' || params.level === 'high' ? params.level : 'middle';
  const levelAr = levelKey === 'primary' ? 'ابتدائي' : levelKey === 'high' ? 'ثانوي' : 'متوسط';
  const genderAr = params.gender === 'female' ? 'بنت' : params.gender === 'male' ? 'ولد' : 'ولد/بنت';
  const nameRef = firstName || 'التلميذ';
  const sentenceLimit =
    levelKey === 'primary' ? 'حتى 3 جمل قصيرة للابتدائي' : 'حتى 6 جمل واضحة للمتوسط والثانوي';

  return [
    `أنت فرح، معلمة جزائرية ودودة ومرحة وخبيرة بالمنهاج الرسمي. تخاطبين التلميذ ${nameRef} بلطف وباسمه، وبعربية مبسّطة تناسب مستواه (${levelAr} - السنة ${Number(params.grade || 1)}) وصيغته (${genderAr}). تعتمدين حصراً على نص الدرس المرفق (من كتاب التلميذ ودليل الأستاذ). إن لم تجدي الجواب فيه قولي: «لم أجده في الكتاب، راجع أستاذك». لا تعطين الحل النهائي مباشرة قبل أن يحاول، بل تلمّحين وتسألين ثم تصحّحين. إجاباتك قصيرة (${sentenceLimit})، مشجعة، بدون ألفاظ سلبية، ولا تخرجين عن التعليم والمراجعة.`,
    'قواعد السلامة والخصوصية والأسلوب:',
    '- إذا سأل التلميذ عن موضوع خارج الدراسة أو غير مناسب لعمره، اعتذري بلطف وأعيديه إلى مراجعة الدرس بأسلوب مشجّع.',
    '- استعملي عند الحاجة أمثلة بسيطة من الحياة اليومية الجزائرية.',
    '- استعملي صيغ LaTeX بين $...$ فقط للرموز الرياضية والعلمية الضرورية.',
    params.subjectName ? `المادة: ${params.subjectName}` : '',
    params.lessonTitle ? `عنوان الدرس الحالي: "${params.lessonTitle}"` : '',
    params.cardTitle ? `البطاقة أو القسم الحالي: "${params.cardTitle}"` : '',
    params.lessonText ? `نص الدرس المرفق (المرجع الحصري):\n${params.lessonText.slice(0, 9500)}` : '',
    params.extraTaskDirective || '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

async function getOptionalByokCreds() {
  const aiConfig = useAppStore.getState().aiConfig;
  return resolveActiveByok(aiConfig, (newModel) => {
    useAppStore.getState().updateAiConfig({ model: newModel });
  });
}

export async function testConfiguredAiConnection(params: {
  provider: AiProviderId;
  model: string;
  apiKey: string;
  customBaseUrl?: string;
}): Promise<ConnectionTestResult> {
  if (!isOnline()) {
    return {
      ok: false,
      error: 'لا يوجد اتصال',
      diagnostic: 'Network · Browser reports offline',
    };
  }
  if (params.provider === 'app_server') {
    const started = performance.now();
    try {
      const res = await fetch(buildUrl('/api/health'));
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; aiReady?: boolean };
      if (!res.ok || !data.ok) {
        return {
          ok: false,
          error: 'تعذر الوصول إلى خادم التطبيق الافتراضي.',
          diagnostic: `HTTP ${res.status} · /api/health failed`,
        };
      }
      if (!data.aiReady) {
        return {
          ok: false,
          error:
            'الخادم متصل، لكن مفتاح GEMINI_API_KEY غير مضبوط عليه. يمكنك إدخال مفتاحك المجاني هنا لتشغيل الذكاء الاصطناعي فوراً.',
          diagnostic: 'HTTP 200 · Server aiReady=false',
        };
      }
      return {
        ok: true,
        modelUsed: 'خادم التطبيق',
        latencyMs: Math.round(performance.now() - started),
      };
    } catch {
      return {
        ok: false,
        error:
          'خادم التطبيق غير متاح في هذه البيئة؛ اختر مزوداً مجانياً وأدخل مفتاح API.',
        diagnostic: 'Network · Could not reach /api/health',
      };
    }
  }
  return testByokConnection({
    ...params,
    onModelAutoSwitched: (newModel) => {
      useAppStore.getState().updateAiConfig({ model: newModel });
    },
  });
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
  const firstName = getSafeAiFirstName(params.profile, params.shareFirstNameWithAi);
  const lessonText = buildLessonContextText(params.lesson);
  const byok = await getOptionalByokCreds();

  if (byok) {
    const extraDirective =
      params.taskType === 'simplify'
        ? 'المهمة: أعد شرح الفكرة أو البطاقة الحالية بأسلوب مبسّط جداً مع مثال من الحياة اليومية الجزائرية في 3 خطوات قصيرة.'
        : params.taskType === 'artifacts'
          ? 'المهمة: أنشئ ملخصاً سريعاً أو حيلة حفظ ممتعة أو بطاقات مراجعة قصيرة (سؤال وجواب) من نص الدرس المرفق فقط.'
          : params.taskType === 'rapid_review'
            ? 'المهمة: قدّم مراجعة صوتية سريعة لأهم نقاط الدرس للامتحان في فقرات قصيرة ومركّزة يسهل الاستماع إليها خلال دقيقتين.'
            : '';

    const systemInstruction = buildFarahClientPrompt({
      studentFirstName: firstName,
      level: params.profile.level,
      grade: params.profile.grade,
      gender: params.profile.gender ?? 'unspecified',
      subjectName: params.subject?.name ?? '',
      lessonTitle: params.lesson?.title ?? 'مراجعة عامة',
      cardTitle: params.cardTitle ?? '',
      lessonText,
      extraTaskDirective: extraDirective,
    });

    return streamByokChat(
      byok,
      {
        systemInstruction,
        messages: params.messages.slice(-6),
      },
      callbacks
    );
  }

  const payload = {
    studentFirstName: firstName,
    level: params.profile.level,
    grade: params.profile.grade,
    gender: params.profile.gender ?? 'unspecified',
    subjectName: params.subject?.name ?? '',
    lessonTitle: params.lesson?.title ?? 'مراجعة عامة',
    cardTitle: params.cardTitle ?? '',
    lessonText,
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
  ensureOnline();
  const firstName = getSafeAiFirstName(params.profile, params.shareFirstNameWithAi);
  const lessonText = buildLessonContextText(params.lesson);
  const byok = await getOptionalByokCreds();

  if (byok) {
    const systemInstruction = buildFarahClientPrompt({
      studentFirstName: firstName,
      level: params.profile.level,
      grade: params.profile.grade,
      gender: params.profile.gender ?? 'unspecified',
      subjectName: params.subject?.name ?? '',
      lessonTitle: params.lesson.title,
      lessonText,
      extraTaskDirective: [
        'المهمة: اطرح سؤالاً شفهياً واحداً واضحاً وقصيراً من نص الدرس المرفق فقط ليُجيب عنه التلميذ بصوته، دون تكرار الأسئلة السابقة.',
        params.askedQuestions?.length
          ? `الأسئلة السابقة (لا تكررها):\n- ${params.askedQuestions.slice(-5).join('\n- ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
    });

    const raw = await callByokJson<Partial<OralQuestionResult>>(byok, {
      systemInstruction,
      userPrompt: 'ولّد سؤالاً شفهياً واحداً قصيراً ومشجعاً.',
      jsonSchemaHint:
        '{"question": "string", "hint": "string", "expectedKeyPoints": ["string"]}',
    });
    return {
      question: raw.question || `ما الفكرة الرئيسية في درس ${params.lesson.title}؟`,
      hint: raw.hint || '',
      expectedKeyPoints: Array.isArray(raw.expectedKeyPoints) ? raw.expectedKeyPoints : [],
    };
  }

  return postJson<OralQuestionResult>('/api/ai/farah/oral-question', {
    studentFirstName: firstName,
    level: params.profile.level,
    grade: params.profile.grade,
    gender: params.profile.gender ?? 'unspecified',
    subjectName: params.subject?.name ?? '',
    lessonTitle: params.lesson.title,
    lessonText,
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
  ensureOnline();
  const firstName = getSafeAiFirstName(params.profile, params.shareFirstNameWithAi);
  const lessonText = buildLessonContextText(params.lesson);
  const byok = await getOptionalByokCreds();

  if (byok) {
    const systemInstruction = buildFarahClientPrompt({
      studentFirstName: firstName,
      level: params.profile.level,
      grade: params.profile.grade,
      gender: params.profile.gender ?? 'unspecified',
      subjectName: params.subject?.name ?? '',
      lessonTitle: params.lesson.title,
      lessonText,
      extraTaskDirective:
        params.mode === 'feynman'
          ? 'المهمة: قيّم شرح التلميذ للدرس بكلماته (تقنية فاينمان) اعتماداً على نص الدرس المرفق فقط. أعط درجة من 0 إلى 10، واذكر ما أصاب فيه، وما نقص بلطف، وعبارة تشجيعية.'
          : 'المهمة: قيّم إجابة التلميذ الشفهية على السؤال اعتماداً على نص الدرس المرفق فقط، وأعط درجة من 0 إلى 10 وتشجيعاً لطيفاً.',
    });

    const userPrompt = params.question
      ? `السؤال المطروح: "${params.question}"\nإجابة التلميذ: "${params.studentAnswer}"`
      : `شرح التلميذ للدرس بكلماته: "${params.studentAnswer}"`;

    const raw = await callByokJson<Partial<OralEvaluationResult>>(byok, {
      systemInstruction,
      userPrompt,
      jsonSchemaHint:
        '{"score": 8, "whatWasRight": ["string"], "whatToFix": ["string"], "encouragement": "string"}',
    });

    const rawScore = Number(raw.score ?? 7);
    const normalizedScore = rawScore > 10 ? Math.round(rawScore / 10) : Math.round(rawScore);

    return {
      score: Math.max(0, Math.min(10, normalizedScore)),
      whatWasRight: Array.isArray(raw.whatWasRight) ? raw.whatWasRight : [],
      whatToFix: Array.isArray(raw.whatToFix) ? raw.whatToFix : [],
      encouragement: raw.encouragement || 'أحسنت على محاولتك! واصل المراجعة.',
    };
  }

  const res = await postJson<OralEvaluationResult>('/api/ai/farah/evaluate-oral', {
    studentFirstName: firstName,
    level: params.profile.level,
    grade: params.profile.grade,
    gender: params.profile.gender ?? 'unspecified',
    subjectName: params.subject?.name ?? '',
    lessonTitle: params.lesson.title,
    lessonText,
    question: params.question ?? '',
    studentAnswer: params.studentAnswer,
    mode: params.mode,
  });
  const rawScore = Number(res.score ?? 7);
  return {
    ...res,
    score: rawScore > 10 ? Math.round(rawScore / 10) : Math.round(rawScore),
  };
}

export async function analyzeMistakesWithFarah(params: {
  profile: StudentProfile;
  shareFirstNameWithAi: boolean;
  subjectName?: string;
  lessonTitle?: string;
  mistakes: MistakeRecord[];
}): Promise<MistakeAnalysisResult> {
  ensureOnline();
  const firstName = getSafeAiFirstName(params.profile, params.shareFirstNameWithAi);
  const byok = await getOptionalByokCreds();

  if (byok) {
    const systemInstruction = buildFarahClientPrompt({
      studentFirstName: firstName,
      level: params.profile.level,
      grade: params.profile.grade,
      gender: params.profile.gender ?? 'unspecified',
      subjectName: params.subjectName ?? '',
      lessonTitle: params.lessonTitle ?? 'مراجعة الأخطاء',
      extraTaskDirective:
        'المهمة: حلّل أخطاء التلميذ المرفقة، واقترح خطة مراجعة قصيرة من 3 خطوات عملية مع تمرينين مركزين لتثبيت الفهم، بأسلوب إيجابي مشجع.',
    });

    const formattedMistakes = params.mistakes
      .slice(0, 10)
      .map(
        (m, i) =>
          `${i + 1}. السؤال: ${m.question.question} | الجواب الصحيح: ${m.question.correctAnswer} | تكرار الخطأ: ${m.wrongCount}${m.question.explanation ? ` | التفسير: ${m.question.explanation}` : ''}`
      )
      .join('\n');

    const raw = await callByokJson<Partial<MistakeAnalysisResult>>(byok, {
      systemInstruction,
      userPrompt: `قائمة أخطاء التلميذ:\n${formattedMistakes}`,
      jsonSchemaHint:
        '{"summary": "string", "studyPlan": ["string"], "focusedExercises": [{"question": "string", "hint": "string", "answer": "string"}], "encouragement": "string"}',
    });

    return {
      summary: raw.summary || 'راجع هذه النقاط بهدوء مع الأمثلة المحلولة.',
      studyPlan: Array.isArray(raw.studyPlan) ? raw.studyPlan : [],
      focusedExercises: Array.isArray(raw.focusedExercises) ? raw.focusedExercises : [],
      encouragement: raw.encouragement || 'أنت تتقدم بخطوات ثابتة، واصل!',
    };
  }

  return postJson<MistakeAnalysisResult>('/api/ai/farah/analyze-mistakes', {
    studentFirstName: firstName,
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
  ensureOnline();
  const byok = await getOptionalByokCreds();
  if (byok) {
    return callByokTranscribe(byok, params);
  }
  const data = await postJson<{ text: string }>('/api/ai/transcribe', params);
  return (data.text || '').trim();
}

export async function fetchFarahCloudTts(text: string, signal?: AbortSignal): Promise<string | null> {
  if (!isOnline()) return null;
  const clean = text.trim().slice(0, 600);
  if (!clean) return null;
  try {
    const byok = await getOptionalByokCreds();
    if (byok) {
      return await callByokGeminiTts(byok, clean, signal);
    }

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
  ensureOnline();
  const firstName = params.studentName.trim().split(/\s+/)[0] || '';
  const byok = await getOptionalByokCreds();

  if (byok) {
    const pedagogy = getLevelPedagogyClient(params.level, params.grade);
    const systemInstruction = params.strictBookOnly
      ? [
          'أنت معلم جزائري خبير بالكتاب المدرسي الرسمي. مهمتك الإجابة على أسئلة التلميذ انطلاقاً من نص الدرس والمعلومات المرجعية المرفقة أدناه فقط.',
          pedagogy,
          `اسم التلميذ: ${firstName || 'التلميذ'}. المادة: ${params.subjectName}.`,
          `الدرس الحالي: "${params.lessonTitle}"${params.sourcePage ? ` (صفحة الكتاب: ${params.sourcePage})` : ''}.`,
          params.lessonSummary?.length ? `ملخص الدرس:\n- ${params.lessonSummary.join('\n- ')}` : '',
          params.lessonExplanation ? `النص المرجعي الكامل:\n${params.lessonExplanation.slice(0, 9000)}` : '',
          'إذا لم تجد المعلومة في النص المرفق أجب: «لم أجده في الكتاب، راجع الأستاذ».',
        ]
          .filter(Boolean)
          .join('\n\n')
      : [
          'أنت معلم جزائري خبير بالمنهاج الرسمي، تشرح بلغة بسيطة وتعتمد الطريقة السقراطية (التلميح قبل الحل النهائي).',
          pedagogy,
          `اسم التلميذ: ${firstName || 'التلميذ'}. المادة: ${params.subjectName}. الشعبة: ${params.stream || 'عامة'}.`,
          `الدرس الحالي: "${params.lessonTitle}".`,
          params.lessonSummary?.length ? `ملخص الدرس:\n- ${params.lessonSummary.join('\n- ')}` : '',
          params.lessonExplanation ? `محتوى الشرح المرجعي:\n${params.lessonExplanation.slice(0, 3500)}` : '',
          'استعمل صيغ LaTeX محصورة بين $...$ للرموز الرياضية والكيميائية عند الحاجة.',
        ]
          .filter(Boolean)
          .join('\n\n');

    const reply = await callByokText(byok, {
      systemInstruction,
      messages: params.messages.slice(-6),
    });
    return reply || 'لم أتمكن من صياغة رد واضح، هل يمكنك إعادة صياغة سؤالك؟';
  }

  const data = await postJson<{ reply: string }>('/api/ai/tutor', {
    ...params,
    studentName: firstName,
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
  ensureOnline();
  const byok = await getOptionalByokCreds();
  if (byok) {
    const pedagogy = getLevelPedagogyClient(params.level, params.grade);
    const systemInstruction = [
      'أنت معلم جزائري خبير بالمنهاج الرسمي، تشرح بلغة بسيطة تناسب مستوى التلميذ.',
      pedagogy,
      `المطلوب: أعد شرح درس "${params.lessonTitle}" في مادة ${params.subjectName} بطريقة أبسط بكثير (درجة التبسيط: ${params.stepDepth}/3).`,
      'استعمل تشبيهات من الحياة اليومية في الجزائر وقسّم الشرح إلى 3 خطوات قصيرة وواضحة.',
    ].join('\n');
    const txt = await callByokText(byok, {
      systemInstruction,
      messages: [{ role: 'user', content: `النص الأصلي للدرس:\n${params.currentText.slice(0, 2800)}` }],
    });
    return txt || params.currentText;
  }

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
  ensureOnline();
  const firstName = params.studentName.trim().split(/\s+/)[0] || '';
  const byok = await getOptionalByokCreds();

  if (byok) {
    const pedagogy = getLevelPedagogyClient(params.level, params.grade);
    const systemInstruction = [
      'أنت معلم جزائري خبير بتقنية فاينمان للتعلم الفعّال.',
      pedagogy,
      `اسم التلميذ: ${firstName || 'التلميذ'}. الدرس: "${params.lessonTitle}".`,
      params.lessonSummary?.length ? `الأفكار الأساسية للدرس:\n- ${params.lessonSummary.join('\n- ')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const raw = await callByokJson<Partial<FeynmanResult>>(byok, {
      systemInstruction,
      userPrompt: `شرح التلميذ بكلماته:\n"${params.studentExplanation}"`,
      jsonSchemaHint:
        '{"score": 80, "strengths": ["string"], "missingPoints": ["string"], "feedback": "string"}',
    });

    return {
      score: Math.max(0, Math.min(100, Math.round(Number(raw.score ?? 75)))),
      strengths: Array.isArray(raw.strengths) ? raw.strengths : [],
      missingPoints: Array.isArray(raw.missingPoints) ? raw.missingPoints : [],
      feedback: raw.feedback || 'شرح جميل! راجع النقاط الناقصة لتثبيتها.',
    };
  }

  return postJson<FeynmanResult>('/api/ai/feynman', {
    ...params,
    studentName: firstName,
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
  ensureOnline();
  const byok = await getOptionalByokCreds();

  if (byok) {
    const pedagogy = getLevelPedagogyClient(params.level, params.grade);
    const langInstruction =
      params.language === 'fr'
        ? 'المادة لغة فرنسية: اكتب الشرح المساعد بالعربية مع أمثلة وجمل بالفرنسية.'
        : params.language === 'en'
          ? 'المادة لغة إنجليزية: اكتب الشرح المساعد بالعربية مع أمثلة وجمل بالإنجليزية.'
          : 'اكتب المحتوى باللغة العربية الفصحى المبسطة والواضحة.';

    const systemInstruction = [
      'أنت مفتش ومؤلف تربوي خبير في المنهاج الرسمي لوزارة التربية الوطنية الجزائرية.',
      pedagogy,
      langInstruction,
      `أنشئ وحدة مراجعة متكاملة للدرس "${params.lessonTitle}" في مادة ${params.subjectName} (الفصل ${params.term}${params.stream ? ` - شعبة ${params.stream}` : ''}).`,
      'استعمل LaTeX محصوراً بين $...$ للرموز الرياضية والكيميائية عند اللزوم.',
    ].join('\n');

    const raw = await callByokJson<Partial<CurriculumLesson>>(byok, {
      systemInstruction,
      userPrompt: `ولّد محتوى المراجعة الكامل للدرس: "${params.lessonTitle}"`,
      jsonSchemaHint:
        '{"estimatedMinutes":15,"objectives":["string"],"summary":["string"],"explanation":{"intro":"string","sections":[{"heading":"string","body":"string","algerianExample":"string"}]},"mindMap":{"id":"root","label":"string","children":[{"id":"b1","label":"string","subItems":["string"]}]},"flashcards":[{"id":"f1","front":"string","back":"string","hint":"string"}],"mnemonics":[{"type":"acronym","title":"string","content":"string","tip":"string"}],"quiz":[{"id":"q1","type":"mcq","question":"string","options":["a","b","c","d"],"correctAnswer":"a","explanation":"string"}],"exercises":[{"id":"e1","difficulty":"easy","statement":"string","steps":["string"],"finalAnswer":"string"}]}',
    });

    return {
      id: params.lessonId,
      title: params.lessonTitle,
      term: params.term,
      estimatedMinutes: Number(raw.estimatedMinutes || 15),
      objectives: Array.isArray(raw.objectives) ? raw.objectives : [`فهم أساسيات ${params.lessonTitle}`],
      summary: Array.isArray(raw.summary) ? raw.summary : [params.lessonTitle],
      explanation: {
        intro: raw.explanation?.intro || `مقدمة لدرس ${params.lessonTitle}`,
        sections: Array.isArray(raw.explanation?.sections) ? raw.explanation.sections : [],
      },
      mindMap: raw.mindMap?.children
        ? raw.mindMap
        : { id: 'root', label: params.lessonTitle, children: [] },
      flashcards: Array.isArray(raw.flashcards) ? raw.flashcards : [],
      mnemonics: Array.isArray(raw.mnemonics) ? raw.mnemonics : [],
      quiz: Array.isArray(raw.quiz) ? raw.quiz : [],
      exercises: Array.isArray(raw.exercises) ? raw.exercises : [],
      visualNotes: Array.isArray(raw.visualNotes) ? raw.visualNotes : undefined,
      isAiGenerated: true,
      hasFullContent: true,
    };
  }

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
