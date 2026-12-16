import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = 'gemini-4-hydrogen';
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

let cachedTtsAi: GoogleGenAI | null = null;
function getTtsAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedTtsAi) {
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsAi;
}

const ttsAudioCache = new Map<string, string>();
const TTS_CACHE_MAX = 120;

// Per-device rate limiter (in-memory sliding window)
const deviceMinuteBuckets = new Map<string, { count: number; resetAt: number }>();
const deviceDayBuckets = new Map<string, { count: number; resetAt: number }>();
const MAX_REQ_PER_MIN = 25;
const MAX_REQ_PER_DAY = 300;

function getDeviceIdentifier(req: express.Request): string {
  const rawDeviceId = req.header('x-device-id');
  if (rawDeviceId && /^[a-zA-Z0-9_-]{8,80}$/.test(rawDeviceId)) {
    return `dev:${rawDeviceId}`;
  }
  return `ip:${req.ip || req.socket.remoteAddress || 'unknown'}`;
}

function checkRateLimit(req: express.Request, res: express.Response): boolean {
  const id = getDeviceIdentifier(req);
  const now = Date.now();

  const minEntry = deviceMinuteBuckets.get(id);
  if (!minEntry || now >= minEntry.resetAt) {
    deviceMinuteBuckets.set(id, { count: 1, resetAt: now + 60_000 });
  } else {
    if (minEntry.count >= MAX_REQ_PER_MIN) {
      res.status(429).json({
        error: 'أنت تسأل بسرعة كبيرة! خذ نفساً قصيراً لثوانٍ ثم واصل المراجعة مع فرح.',
      });
      return false;
    }
    minEntry.count += 1;
  }

  const dayEntry = deviceDayBuckets.get(id);
  if (!dayEntry || now >= dayEntry.resetAt) {
    deviceDayBuckets.set(id, { count: 1, resetAt: now + 86_400_000 });
  } else {
    if (dayEntry.count >= MAX_REQ_PER_DAY) {
      res.status(429).json({
        error: 'بلغت الحد اليومي المسموح لطلبات المساعد الذكي على هذا الجهاز. واصل مراجعتك في البطاقات والألعاب وعد غداً!',
      });
      return false;
    }
    dayEntry.count += 1;
  }

  // Opportunistic cleanup to keep maps bounded
  if (deviceMinuteBuckets.size > 2000) {
    for (const [k, v] of deviceMinuteBuckets) {
      if (now >= v.resetAt) deviceMinuteBuckets.delete(k);
    }
  }
  if (deviceDayBuckets.size > 2000) {
    for (const [k, v] of deviceDayBuckets) {
      if (now >= v.resetAt) deviceDayBuckets.delete(k);
    }
  }
  return true;
}

function sanitizeFirstName(name?: string): string {
  if (!name || typeof name !== 'string') return '';
  const first = name.trim().split(/\s+/)[0] || '';
  return first.replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 24);
}

function buildFarahSystemPrompt(params: {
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
  const firstName = sanitizeFirstName(params.studentFirstName);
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

function getLevelPedagogy(level: string, grade: number): string {
  if (level === 'primary') {
    return `التلميذ في الطور الابتدائي (السنة ${grade} ابتدائي، عمر ${5 + grade} سنوات تقريباً). استعمل أسلوباً مرحاً، جملاً قصيرة جداً، أمثلة ملموسة من الحياة اليومية الجزائرية (السوق، المدرسة، العائلة، الطبيعة)، وتشجيعاً لطيفاً.`;
  }
  if (level === 'middle') {
    return `التلميذ في الطور المتوسط (السنة ${grade} متوسط، عمر ${10 + grade} سنوات تقريباً). استعمل أسلوباً منظماً وواضحاً، اربط المفاهيم بأمثلة واقعية، ووجهه نحو التفكير المنطقي والاستعداد لشهادة التعليم المتوسط عند الحاجة.`;
  }
  return `التلميذ في الطور الثانوي (السنة ${grade} ثانوي). استعمل أسلوباً علمياً ومنهجياً معمقاً يتماشى مع المنهاج الجزائري الرسمي ومعايير البكالوريا، مع توظيف المصطلحات الدقيقة والمعادلات عند الحاجة.`;
}

function extractGeminiErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message: 'تعذّر التحقق من مفتاح الذكاء الاصطناعي. يرجى التأكد من إعداد GEMINI_API_KEY في لوحة Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'تم بلوغ الحد المؤقت للطلبات، يرجى المحاولة بعد قليل.',
    };
  }
  return {
    status: 500,
    message: 'حدث خطأ أثناء الاتصال بالمساعدة فرح. يرجى المحاولة مجدداً.',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  // Allow Capacitor APK origins & local dev requests to call /api/* routes cleanly
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (
      origin &&
      (origin.startsWith('http://localhost') ||
        origin.startsWith('https://localhost') ||
        origin.startsWith('capacitor://') ||
        origin === process.env.APP_URL)
    ) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Device-Id');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, aiReady: Boolean(getAiClient()) });
  });

  // 1. Socratic Tutor Chat ("اسأل المعلم الذكي")
  app.post('/api/ai/tutor', async (req, res) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'خدمة المعلم الذكي غير مفعلة حالياً لأن مفتاح GEMINI_API_KEY غير مضبوط في الخادم.',
      });
      return;
    }

    const {
      studentName,
      level,
      grade,
      stream,
      subjectName,
      lessonTitle,
      lessonSummary,
      lessonExplanation,
      strictBookOnly,
      sourcePage,
      messages,
    } = req.body as {
      studentName?: string;
      level?: string;
      grade?: number;
      stream?: string;
      subjectName?: string;
      lessonTitle?: string;
      lessonSummary?: string[];
      lessonExplanation?: string;
      strictBookOnly?: boolean;
      sourcePage?: string;
      messages?: Array<{ role: 'user' | 'assistant'; content: string }>;
    };

    if (!lessonTitle || !Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'بيانات المحادثة غير مكتملة.' });
      return;
    }

    const pedagogy = getLevelPedagogy(level || 'middle', Number(grade || 1));
    const systemInstruction = strictBookOnly
      ? [
          'أنت معلم جزائري خبير بالكتاب المدرسي الرسمي. مهمتك الإجابة على أسئلة التلميذ انطلاقاً من نص الدرس والمعلومات المرجعية المستخرجة من الكتاب المدرسي المرفقة أدناه فقط.',
          pedagogy,
          `اسم التلميذ: ${studentName || 'التلميذ'}. المادة: ${subjectName || ''}.`,
          `الدرس الحالي: "${lessonTitle}"${sourcePage ? ` (صفحة الكتاب: ${sourcePage})` : ''}.`,
          lessonSummary?.length ? `ملخص الدرس من الكتاب:\n- ${lessonSummary.join('\n- ')}` : '',
          lessonExplanation ? `النص والمعلومات المرجعية الكاملة من الكتاب:\n${lessonExplanation.slice(0, 9000)}` : '',
          'قواعد صارمة لا يجوز مخالفتها أبداً:',
          '1. اعتمد حصراً على النص والمعلومات المرفقة أعلاه. يُمنع منعاً باتاً اختراع أو استحضار أي معلومة أو تاريخ أو اسم أو حدث من خارج النص المرفق.',
          '2. إذا سأل التلميذ عن أي معلومة غير موجودة في النص المرفق أعلاه (بما في ذلك الصفحات المفقودة مثل ص 56 أو أي معلومة من خارج الدرس)، أجب بهذه العبارة بالحرف دون أي تخمين: «لم أجده في الكتاب، راجع الأستاذ».',
          '3. إذا كانت المعلومة موجودة في النص المرفق، اشرحها بوضوح وبأسلوب يناسب عمر التلميذ مع تشجيعه وتوجيهه خطوة بخطوة.',
        ]
          .filter(Boolean)
          .join('\n\n')
      : [
          'أنت معلم جزائري خبير بالمنهاج الرسمي، تشرح بلغة بسيطة تناسب مستوى التلميذ، تلتزم بمحتوى الدرس، تشجع التلميذ، ولا تعطي الحل مباشرة قبل محاولته، وتعترف عند عدم التأكد.',
          pedagogy,
          `اسم التلميذ: ${studentName || 'التلميذ'}. المادة: ${subjectName || ''}. الشعبة: ${stream || 'عامة'}.`,
          `الدرس الحالي: "${lessonTitle}".`,
          lessonSummary?.length ? `ملخص الدرس:\n- ${lessonSummary.join('\n- ')}` : '',
          lessonExplanation ? `محتوى الشرح المرجعي:\n${lessonExplanation.slice(0, 3500)}` : '',
          'القواعد التربوية:',
          '1. اعتمد الطريقة السقراطية: وجّه التلميذ بسؤال قصير مساعد أو تلميح ذكي ليكتشف الإجابة بنفسه قبل إعطائه الجواب النهائي.',
          '2. إذا قدّم التلميذ محاولة، قيّمها بلطف وصحّحها إن أخطأ.',
          '3. لا تخرج عن إطار الدرس، وإذا سأل عن شيء غير موجود في الدرس اعترف بلطف أن المعلومة خارج هذا الدرس أو تحتاج مراجعة الكتاب المدرسي.',
          '4. استعمل صيغ LaTeX محصورة بين $...$ للرموز الرياضية والكيميائية عند الحاجة.',
        ]
          .filter(Boolean)
          .join('\n\n');

    const contents = messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents,
        config: {
          systemInstruction,
        },
      });
      res.json({ reply: response.text || 'لم أتمكن من صياغة رد واضح، هل يمكنك إعادة صياغة سؤالك؟' });
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 2. Simpler Explanation ("اشرح لي بطريقة أبسط")
  app.post('/api/ai/simplify', async (req, res) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'مفتاح GEMINI_API_KEY غير مضبوط في الخادم.',
      });
      return;
    }

    const { level, grade, subjectName, lessonTitle, currentText, stepDepth } = req.body as {
      level?: string;
      grade?: number;
      subjectName?: string;
      lessonTitle?: string;
      currentText?: string;
      stepDepth?: number;
    };

    if (!lessonTitle || !currentText) {
      res.status(400).json({ error: 'محتوى الدرس مطلوب للتبسيط.' });
      return;
    }

    const pedagogy = getLevelPedagogy(level || 'middle', Number(grade || 1));
    const systemInstruction = [
      'أنت معلم جزائري خبير بالمنهاج الرسمي، تشرح بلغة بسيطة تناسب مستوى التلميذ، تلتزم بمحتوى الدرس، تشجع التلميذ، وتعترف عند عدم التأكد.',
      pedagogy,
      `المطلوب: أعد شرح درس "${lessonTitle}" في مادة ${subjectName || ''} بطريقة أبسط بكثير من النص الأصلي (درجة التبسيط: ${stepDepth || 1}/3).`,
      'استعمل تشبيهات ومواقف من الحياة اليومية في الجزائر (مثل التسوق في السوق، تقسيم الخبز أو الحلوى، رحلة بالحافلة، ملعب الحي...).',
      'قسّم الشرح إلى 3 خطوات قصيرة واضحة وسهلة الفهم، دون إطالة مملة.',
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `النص الأصلي للدرس:\n${currentText.slice(0, 2800)}`,
        config: { systemInstruction },
      });
      res.json({ simplified: response.text || '' });
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 3. Feynman Technique Evaluation ("اشرحه بكلماتك")
  app.post('/api/ai/feynman', async (req, res) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'مفتاح GEMINI_API_KEY غير مضبوط في الخادم.',
      });
      return;
    }

    const { studentName, level, grade, lessonTitle, lessonSummary, studentExplanation } = req.body as {
      studentName?: string;
      level?: string;
      grade?: number;
      lessonTitle?: string;
      lessonSummary?: string[];
      studentExplanation?: string;
    };

    if (!lessonTitle || !studentExplanation || studentExplanation.trim().length < 8) {
      res.status(400).json({ error: 'يرجى كتابة شرحك الخاص (جملتين على الأقل) ليتم تقييمه.' });
      return;
    }

    const pedagogy = getLevelPedagogy(level || 'middle', Number(grade || 1));
    const systemInstruction = [
      'أنت معلم جزائري خبير بتقنية فاينمان للتعلم الفعّال.',
      pedagogy,
      `اسم التلميذ: ${studentName || 'التلميذ'}. الدرس: "${lessonTitle}".`,
      lessonSummary?.length ? `الأفكار الأساسية للدرس:\n- ${lessonSummary.join('\n- ')}` : '',
      'قيّم شرح التلميذ بأسلوب مشجع وصادق، وأعد JSON بالضبط وفق المخطط المحدد.',
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `شرح التلميذ بكلماته:\n"${studentExplanation}"`,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              score: { type: Type.INTEGER, description: 'نسبة الاستيعاب من 0 إلى 100' },
              strengths: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'نقاط القوة التي فهمها التلميذ جيداً',
              },
              missingPoints: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'النقاط الأساسية الناقصة أو غير الدقيقة',
              },
              feedback: { type: Type.STRING, description: 'رسالة تشجيعية وتوجيهية مختصرة للتلميذ' },
            },
            required: ['score', 'strengths', 'missingPoints', 'feedback'],
          },
        },
      });
      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 4. Generate Full Unified Lesson Content on demand (supports optional textbook text & image)
  app.post('/api/ai/generate-lesson', async (req, res) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'مفتاح GEMINI_API_KEY غير مضبوط في الخادم. يمكنك تصفح الدروس الجاهزة حالياً.',
      });
      return;
    }

    const {
      level,
      grade,
      stream,
      subjectName,
      term,
      lessonTitle,
      language,
      textbookText,
      textbookImageBase64,
      textbookImageMimeType,
    } = req.body as {
      level?: string;
      grade?: number;
      stream?: string;
      subjectName?: string;
      term?: number;
      lessonTitle?: string;
      language?: 'ar' | 'fr' | 'en';
      textbookText?: string;
      textbookImageBase64?: string;
      textbookImageMimeType?: string;
    };

    if (!subjectName || !lessonTitle) {
      res.status(400).json({ error: 'اسم المادة وعنوان الدرس مطلوبان.' });
      return;
    }

    const pedagogy = getLevelPedagogy(level || 'middle', Number(grade || 1));
    const langInstruction =
      language === 'fr'
        ? 'المادة لغة فرنسية: اكتب الشرح المساعد بالعربية مع أمثلة وجمل بالفرنسية.'
        : language === 'en'
          ? 'المادة لغة إنجليزية: اكتب الشرح المساعد بالعربية مع أمثلة وجمل بالإنجليزية.'
          : 'اكتب المحتوى باللغة العربية الفصحى المبسطة والواضحة.';

    const systemInstruction = [
      'أنت مفتش ومؤلف تربوي خبير في المنهاج الرسمي لوزارة التربية الوطنية الجزائرية.',
      pedagogy,
      langInstruction,
      `أنشئ وحدة مراجعة متكاملة للدرس "${lessonTitle}" في مادة ${subjectName} (الفصل ${term || 1}${stream ? ` - شعبة ${stream}` : ''}).`,
      'المطلوب بدقة: ملخص من 4 إلى 6 نقاط، شرح منظم مع أمثلة جزائرية، مصطلحات keyTerms، تواريخ timeline إن وجدت، 10 بطاقات مراجعة flashcards، 10 أسئلة اختبار متنوعة quiz (mcq/tf/fill)، حيل حفظ mnemonics، أخطاء شائعة commonMistakes، خريطة ذهنية mindMap، وبيانات ألعاب gameData.',
      'استعمل LaTeX محصوراً بين $...$ للرموز الرياضية والكيميائية عند اللزوم.',
      textbookText?.trim()
        ? 'اعتمد أساساً على نص الكتاب المدرسي المرفق ولا تختلق حقائق تتناقض معه.'
        : 'التزم بدقة بالمحتوى المدرسي الرسمي ولا تختلق حقائق غير مؤكدة.',
    ].join('\n');

    const promptText = [
      `ولّد محتوى المراجعة الكامل للدرس: "${lessonTitle}"`,
      textbookText?.trim() ? `النص المرجعي من الكتاب المدرسي:\n${textbookText.trim().slice(0, 9000)}` : '',
      textbookImageBase64 ? 'تم إرفاق صورة صفحة من الكتاب المدرسي؛ استخرج منها الأفكار والمفاهيم لبناء الدرس.' : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const contentsPayload =
      textbookImageBase64 && typeof textbookImageBase64 === 'string' && textbookImageBase64.length < 4_500_000
        ? {
            parts: [
              {
                inlineData: {
                  mimeType: textbookImageMimeType || 'image/jpeg',
                  data: textbookImageBase64,
                },
              },
              { text: promptText },
            ],
          }
        : promptText;

    const lessonResponseSchema = {
      type: Type.OBJECT,
      properties: {
        estimatedMinutes: { type: Type.INTEGER },
        objectives: { type: Type.ARRAY, items: { type: Type.STRING } },
        summary: { type: Type.ARRAY, items: { type: Type.STRING } },
        explanation: {
          type: Type.OBJECT,
          properties: {
            intro: { type: Type.STRING },
            sections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  heading: { type: Type.STRING },
                  body: { type: Type.STRING },
                  algerianExample: { type: Type.STRING },
                },
                required: ['heading', 'body', 'algerianExample'],
              },
            },
          },
          required: ['intro', 'sections'],
        },
        keyTerms: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              term: { type: Type.STRING },
              definition: { type: Type.STRING },
              category: { type: Type.STRING },
            },
            required: ['term', 'definition'],
          },
        },
        timeline: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              date: { type: Type.STRING },
              event: { type: Type.STRING },
              significance: { type: Type.STRING },
            },
            required: ['date', 'event'],
          },
        },
        mindMap: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            label: { type: Type.STRING },
            children: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  label: { type: Type.STRING },
                  note: { type: Type.STRING },
                  subItems: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['id', 'label', 'subItems'],
              },
            },
          },
          required: ['id', 'label', 'children'],
        },
        flashcards: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              front: { type: Type.STRING },
              back: { type: Type.STRING },
              hint: { type: Type.STRING },
            },
            required: ['id', 'front', 'back'],
          },
        },
        mnemonics: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              type: { type: Type.STRING },
              title: { type: Type.STRING },
              content: { type: Type.STRING },
              tip: { type: Type.STRING },
            },
            required: ['type', 'title', 'content'],
          },
        },
        commonMistakes: { type: Type.ARRAY, items: { type: Type.STRING } },
        quiz: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              type: { type: Type.STRING },
              question: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              correctAnswer: { type: Type.STRING },
              explanation: { type: Type.STRING },
            },
            required: ['id', 'type', 'question', 'correctAnswer', 'explanation'],
          },
        },
        exercises: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              difficulty: { type: Type.STRING },
              examStyle: { type: Type.STRING },
              statement: { type: Type.STRING },
              steps: { type: Type.ARRAY, items: { type: Type.STRING } },
              finalAnswer: { type: Type.STRING },
            },
            required: ['id', 'difficulty', 'statement', 'steps', 'finalAnswer'],
          },
        },
        gameData: {
          type: Type.OBJECT,
          properties: {
            matchingPairs: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  left: { type: Type.STRING },
                  right: { type: Type.STRING },
                  label: { type: Type.STRING },
                },
                required: ['left', 'right'],
              },
            },
            fillSentences: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sentence: { type: Type.STRING },
                  answer: { type: Type.STRING },
                  explanation: { type: Type.STRING },
                },
                required: ['sentence', 'answer'],
              },
            },
            tfStatements: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  statement: { type: Type.STRING },
                  isTrue: { type: Type.BOOLEAN },
                  explanation: { type: Type.STRING },
                },
                required: ['statement', 'isTrue'],
              },
            },
          },
        },
      },
      required: [
        'estimatedMinutes',
        'objectives',
        'summary',
        'explanation',
        'mindMap',
        'flashcards',
        'mnemonics',
        'quiz',
        'exercises',
      ],
    };

    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: contentsPayload,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: lessonResponseSchema,
        },
      });
      let generated: Record<string, unknown> = {};
      try {
        generated = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
      } catch {
        generated = {};
      }

      const needsRepair =
        !Array.isArray(generated.summary) ||
        generated.summary.length < 2 ||
        !Array.isArray(generated.flashcards) ||
        generated.flashcards.length < 4 ||
        !Array.isArray(generated.quiz) ||
        generated.quiz.length < 4;

      if (needsRepair) {
        const repairRes = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: `أصلح وأكمل بيانات درس "${lessonTitle}" ليكون فيه ملخص (4+ نقاط) وشرح منظم و10 بطاقات و10 أسئلة اختبار.\nالبيانات الحالية:\n${(response.text ?? '{}').slice(0, 7500)}`,
          config: {
            systemInstruction: 'أنت مصلح بيانات JSON تعليمية للمنهاج الجزائري.',
            responseMimeType: 'application/json',
            responseSchema: lessonResponseSchema,
          },
        });
        generated = JSON.parse((repairRes.text ?? '{}').trim()) as Record<string, unknown>;
      }

      res.json({ lesson: generated });
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  const cachedServerTtsModels: { ids: string[]; fetchedAt: number } = {
    ids: [],
    fetchedAt: 0,
  };

  async function resolveDynamicServerTtsModels(apiKey: string): Promise<string[]> {
    const now = Date.now();
    if (cachedServerTtsModels.ids.length > 0 && now - cachedServerTtsModels.fetchedAt < 10 * 60_000) {
      return cachedServerTtsModels.ids;
    }
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
      });
      if (!res.ok) return cachedServerTtsModels.ids;
      const json = (await res.json()) as {
        models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
      };
      const candidates = (json.models || [])
        .filter((m) => {
          const id = (m.name || '').replace(/^models\//, '').toLowerCase();
          const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
          return id.includes('tts') && methods.includes('generateContent');
        })
        .map((m) => (m.name || '').replace(/^models\//, '').trim())
        .filter(Boolean);

      const scoreTts = (id: string) => {
        const l = id.toLowerCase();
        const tier = l.includes('flash-lite-tts') ? 0 : l.includes('flash-tts') ? 1 : 2;
        const ver = l.match(/(\d+)(?:\.(\d+))?/);
        const maj = Number(ver?.[1] || 0);
        const min = Number(ver?.[2] || 0);
        return { tier, maj, min };
      };

      candidates.sort((a, b) => {
        const sa = scoreTts(a);
        const sb = scoreTts(b);
        return sa.tier - sb.tier || sb.maj - sa.maj || sb.min - sa.min || a.localeCompare(b);
      });

      if (candidates.length > 0) {
        cachedServerTtsModels.ids = Array.from(new Set(candidates));
        cachedServerTtsModels.fetchedAt = now;
      }
    } catch {
      // Keep any previous cache
    }
    return cachedServerTtsModels.ids;
  }

  function ensureWavBase64FromInlineAudio(base64Audio: string, mimeType?: string): string {
    const rawBuf = Buffer.from(base64Audio, 'base64');
    const hasRiffHeader =
      rawBuf.length >= 12 &&
      rawBuf[0] === 0x52 &&
      rawBuf[1] === 0x49 &&
      rawBuf[2] === 0x46 &&
      rawBuf[3] === 0x46 &&
      rawBuf[8] === 0x57 &&
      rawBuf[9] === 0x41 &&
      rawBuf[10] === 0x56 &&
      rawBuf[11] === 0x45;
    if (hasRiffHeader) return base64Audio;

    const rateMatch = (mimeType || '').match(/rate=(\d+)/i);
    const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
    const channels = 1;
    const bitsPerSample = 16;
    const byteRate = (sampleRate * channels * bitsPerSample) / 8;
    const blockAlign = (channels * bitsPerSample) / 8;
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + rawBuf.length, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(channels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitsPerSample, 34);
    header.write('data', 36);
    header.writeUInt32LE(rawBuf.length, 40);
    return Buffer.concat([header, rawBuf]).toString('base64');
  }

  // 5. Warm Female Arabic Teacher TTS ("صوت فرح الذكي" via dynamic Gemini TTS)
  app.post('/api/ai/tts', async (req, res) => {
    if (!checkRateLimit(req, res)) return;
    const ttsAi = getTtsAiClient();
    const apiKey = process.env.GEMINI_API_KEY;
    if (!ttsAi || !apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'خدمة النطق السحابي غير مفعلة حالياً لأن مفتاح GEMINI_API_KEY غير مضبوط في الخادم.',
      });
      return;
    }

    const { text } = req.body as { text?: string };
    const cleanText = typeof text === 'string' ? text.trim().slice(0, 600) : '';
    if (!cleanText) {
      res.status(400).json({ error: 'النص مطلوب لتحويله إلى صوت.' });
      return;
    }

    const cached = ttsAudioCache.get(cleanText);
    if (cached) {
      res.json({ audioBase64: cached, mimeType: 'audio/wav', cached: true });
      return;
    }

    const ttsModels = await resolveDynamicServerTtsModels(apiKey);
    if (ttsModels.length === 0) {
      res.status(404).json({ error: 'لا يتوفر نموذج نطق ذكي حالياً لدى المزود.' });
      return;
    }

    let lastStatus = 502;
    let lastMsg = 'تعذر توليد الصوت السحابي حالياً.';
    for (const ttsModel of ttsModels) {
      try {
        const response = await ttsAi.models.generateContent({
          model: ttsModel,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: cleanText,
                  speechMetadata: {
                    style: 'Warm, cheerful, gentle Algerian Arabic female teacher speaking clearly and encouragingly to a student',
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Kore' },
              },
            },
          },
        });

        const parts = response.candidates?.[0]?.content?.parts ?? [];
        const inline = parts.find((p) => Boolean(p?.inlineData?.data))?.inlineData;
        if (!inline?.data) {
          continue;
        }

        const wavBase64 = ensureWavBase64FromInlineAudio(inline.data, inline.mimeType);
        if (ttsAudioCache.size >= TTS_CACHE_MAX) {
          const oldestKey = ttsAudioCache.keys().next().value;
          if (oldestKey) ttsAudioCache.delete(oldestKey);
        }
        ttsAudioCache.set(cleanText, wavBase64);

        res.json({ audioBase64: wavBase64, mimeType: 'audio/wav', cached: false });
        return;
      } catch (err) {
        const extracted = extractGeminiErrorMessage(err);
        lastStatus = extracted.status;
        lastMsg = extracted.message;
      }
    }

    res.status(lastStatus).json({ error: lastMsg });
  });

  // 6. Farah Voice/Text Assistant — Streaming SSE Chat & Quick Tasks
  app.post('/api/ai/farah/stream', async (req, res) => {
    if (!checkRateLimit(req, res)) return;
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'خدمة فرح غير مفعلة حالياً لأن مفتاح GEMINI_API_KEY غير مضبوط في الخادم.',
      });
      return;
    }

    const {
      studentFirstName,
      level,
      grade,
      gender,
      subjectName,
      lessonTitle,
      cardTitle,
      lessonText,
      taskType,
      messages,
    } = req.body as {
      studentFirstName?: string;
      level?: string;
      grade?: number;
      gender?: string;
      subjectName?: string;
      lessonTitle?: string;
      cardTitle?: string;
      lessonText?: string;
      taskType?: 'chat' | 'simplify' | 'artifacts' | 'rapid_review';
      messages?: Array<{ role: 'user' | 'assistant'; content: string }>;
    };

    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'أرسل سؤالاً أو رسالة لبدء المحادثة مع فرح.' });
      return;
    }

    const extraDirective =
      taskType === 'simplify'
        ? 'المهمة: أعد شرح الفكرة أو البطاقة الحالية بأسلوب مبسّط جداً مع مثال من الحياة اليومية الجزائرية في 3 خطوات قصيرة.'
        : taskType === 'artifacts'
          ? 'المهمة: أنشئ ملخصاً سريعاً أو حيلة حفظ ممتعة أو بطاقات مراجعة قصيرة (سؤال وجواب) من نص الدرس المرفق فقط.'
          : taskType === 'rapid_review'
            ? 'المهمة: قدّم مراجعة صوتية سريعة لأهم نقاط الدرس للامتحان في فقرات قصيرة ومركّزة يسهل الاستماع إليها خلال دقيقتين.'
            : '';

    const systemInstruction = buildFarahSystemPrompt({
      studentFirstName,
      level,
      grade,
      gender,
      subjectName,
      lessonTitle,
      cardTitle,
      lessonText,
      extraTaskDirective: extraDirective,
    });

    // Keep strictly the last 6 turns to minimize latency and token footprint
    const recent = messages.slice(-6).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(m.content || '').slice(0, 1800) }],
    }));

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    try {
      const stream = await ai.models.generateContentStream({
        model: MODEL_NAME,
        contents: recent,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      for await (const chunk of stream) {
        const delta = chunk.text || '';
        if (delta) {
          res.write(`data: ${JSON.stringify({ delta })}\n\n`);
        }
      }
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err) {
      const { message } = extractGeminiErrorMessage(err);
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      res.end();
    }
  });

  // 7. Farah Oral Quiz Question Generator
  app.post('/api/ai/farah/oral-question', async (req, res) => {
    if (!checkRateLimit(req, res)) return;
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({ error: 'مفتاح GEMINI_API_KEY غير مضبوط في الخادم.' });
      return;
    }

    const {
      studentFirstName,
      level,
      grade,
      gender,
      subjectName,
      lessonTitle,
      lessonText,
      askedQuestions,
    } = req.body as {
      studentFirstName?: string;
      level?: string;
      grade?: number;
      gender?: string;
      subjectName?: string;
      lessonTitle?: string;
      lessonText?: string;
      askedQuestions?: string[];
    };

    if (!lessonTitle || !lessonText) {
      res.status(400).json({ error: 'محتوى الدرس مطلوب لطرح سؤال شفهي.' });
      return;
    }

    const systemInstruction = buildFarahSystemPrompt({
      studentFirstName,
      level,
      grade,
      gender,
      subjectName,
      lessonTitle,
      lessonText,
      extraTaskDirective: [
        'المهمة: اطرح سؤالاً شفهياً واحداً واضحاً وقصيراً من نص الدرس المرفق فقط ليُجيب عنه التلميذ بصوته، دون تكرار الأسئلة السابقة.',
        askedQuestions?.length ? `الأسئلة السابقة (لا تكررها):\n- ${askedQuestions.slice(-5).join('\n- ')}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    });

    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: 'ولّد سؤالاً شفهياً واحداً قصيراً ومشجعاً بصيغة JSON.',
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              question: { type: Type.STRING, description: 'السؤال الشفهي الذي تنطقه فرح للتلميذ' },
              hint: { type: Type.STRING, description: 'تلميح قصير يساعد التلميذ إذا احتاج' },
              expectedKeyPoints: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'العناصر الأساسية المتوقعة في الإجابة من نص الدرس',
              },
            },
            required: ['question', 'hint', 'expectedKeyPoints'],
          },
        },
      });
      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 8. Farah Oral Answer & Feynman Evaluation (Structured JSON: score, whatWasRight, whatToFix, encouragement)
  app.post('/api/ai/farah/evaluate-oral', async (req, res) => {
    if (!checkRateLimit(req, res)) return;
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({ error: 'مفتاح GEMINI_API_KEY غير مضبوط في الخادم.' });
      return;
    }

    const {
      studentFirstName,
      level,
      grade,
      gender,
      subjectName,
      lessonTitle,
      lessonText,
      question,
      studentAnswer,
      mode,
    } = req.body as {
      studentFirstName?: string;
      level?: string;
      grade?: number;
      gender?: string;
      subjectName?: string;
      lessonTitle?: string;
      lessonText?: string;
      question?: string;
      studentAnswer?: string;
      mode?: 'oral_quiz' | 'feynman';
    };

    if (!studentAnswer || studentAnswer.trim().length < 2) {
      res.status(400).json({ error: 'يرجى قول أو كتابة إجابتك أولاً لتقييمها.' });
      return;
    }

    const systemInstruction = buildFarahSystemPrompt({
      studentFirstName,
      level,
      grade,
      gender,
      subjectName,
      lessonTitle,
      lessonText,
      extraTaskDirective:
        mode === 'feynman'
          ? 'المهمة: قيّم شرح التلميذ للدرس بكلماته (تقنية فاينمان) اعتماداً على نص الدرس المرفق فقط. اذكر ما أصاب فيه، وما نقص أو يحتاج تصحيحاً بلطف، وعبارة تشجيعية تناديه باسمه.'
          : 'المهمة: قيّم إجابة التلميذ الشفهية على السؤال اعتماداً على نص الدرس المرفق فقط. شجعه باسمه وصحح أي نقص بلطف دون عبارات محبطة.',
    });

    const promptText = question
      ? `السؤال المطروح: "${question}"\nإجابة التلميذ: "${studentAnswer}"`
      : `شرح التلميذ للدرس بكلماته: "${studentAnswer}"`;

    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: promptText,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              score: { type: Type.INTEGER, description: 'نسبة التقييم من 0 إلى 100' },
              whatWasRight: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'النقاط الصحيحة التي ذكرها التلميذ',
              },
              whatToFix: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'النقاط الناقصة أو التي تحتاج تصحيحاً لطيفاً',
              },
              encouragement: {
                type: Type.STRING,
                description: 'جملة تشجيعية لطيفة باسم التلميذ مع التوجيه',
              },
            },
            required: ['score', 'whatWasRight', 'whatToFix', 'encouragement'],
          },
        },
      });
      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 9. Farah Mistake Analyzer ("تحليل أخطائي")
  app.post('/api/ai/farah/analyze-mistakes', async (req, res) => {
    if (!checkRateLimit(req, res)) return;
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({ error: 'مفتاح GEMINI_API_KEY غير مضبوط في الخادم.' });
      return;
    }

    const { studentFirstName, level, grade, gender, subjectName, lessonTitle, mistakes } = req.body as {
      studentFirstName?: string;
      level?: string;
      grade?: number;
      gender?: string;
      subjectName?: string;
      lessonTitle?: string;
      mistakes?: Array<{ question: string; correctAnswer: string; wrongCount: number; explanation?: string }>;
    };

    if (!Array.isArray(mistakes) || mistakes.length === 0) {
      res.status(400).json({ error: 'لا توجد أخطاء مسجلة لتحليلها حالياً.' });
      return;
    }

    const systemInstruction = buildFarahSystemPrompt({
      studentFirstName,
      level,
      grade,
      gender,
      subjectName,
      lessonTitle,
      extraTaskDirective:
        'المهمة: حلّل أخطاء التلميذ المرفقة، واقترح خطة مراجعة قصيرة من 3 خطوات عملية مع تمرينين مركزين لتثبيت الفهم، بأسلوب إيجابي مشجع.',
    });

    const formattedMistakes = mistakes
      .slice(0, 10)
      .map(
        (m, i) =>
          `${i + 1}. السؤال: ${m.question} | الجواب الصحيح: ${m.correctAnswer} | تكرار الخطأ: ${m.wrongCount}${m.explanation ? ` | التفسير: ${m.explanation}` : ''}`
      )
      .join('\n');

    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `قائمة أخطاء التلميذ:\n${formattedMistakes}`,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING, description: 'تشخيص مبسط ولطيف لنمط الأخطاء' },
              studyPlan: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'خطة مراجعة قصيرة من 2 إلى 4 خطوات',
              },
              focusedExercises: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    hint: { type: Type.STRING },
                    answer: { type: Type.STRING },
                  },
                  required: ['question', 'hint', 'answer'],
                },
              },
              encouragement: { type: Type.STRING, description: 'رسالة تحفيزية قصيرة باسم التلميذ' },
            },
            required: ['summary', 'studyPlan', 'focusedExercises', 'encouragement'],
          },
        },
      });
      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 10. Audio Transcription Fallback (when native/browser SpeechRecognition is unavailable)
  app.post('/api/ai/transcribe', async (req, res) => {
    if (!checkRateLimit(req, res)) return;
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({ error: 'مفتاح GEMINI_API_KEY غير مضبوط في الخادم.' });
      return;
    }

    const { audioBase64, mimeType, language } = req.body as {
      audioBase64?: string;
      mimeType?: string;
      language?: 'ar' | 'fr' | 'en';
    };

    if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.length > 5_000_000) {
      res.status(400).json({ error: 'التسجيل الصوتي غير صالح أو يتجاوز الحجم المسموح.' });
      return;
    }

    const safeMime =
      mimeType && /^audio\/(webm|mp4|mpeg|mp3|ogg|wav|aac)/i.test(mimeType)
        ? mimeType.split(';')[0]
        : 'audio/webm';

    const hintLang =
      language === 'fr' ? 'French' : language === 'en' ? 'English' : 'Arabic (including Algerian Arabic educational speech)';

    try {
      const response = await ai.models.generateContent({
        model: TRANSCRIBE_MODEL,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: safeMime,
                data: audioBase64,
              },
            },
            {
              text: `Transcribe the spoken ${hintLang} accurately into plain text only, without commentary or timestamps. If no speech is audible, return an empty string.`,
            },
          ],
        },
      });
      // Audio buffer is never persisted anywhere after transcription
      res.json({ text: (response.text ?? '').trim() });
    } catch (err) {
      const { status, message } = extractGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // Mount Vite middlewares in development, or serve dist in production
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(__dirname, 'dist'));
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`المراجعة الذكية server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
