/**
 * Cloudflare Worker Proxy for «المراجعة الذكية – تعلم مع فرح»
 * يحفظ مفتاح GEMINI_API_KEY في متغير سري بالخادم (wrangler secret put GEMINI_API_KEY)
 * ويطبق حد الطلبات لكل جهاز (Rate Limiting) لحماية المفتاح في تطبيق APK والمتصفح.
 */

export interface Env {
  GEMINI_API_KEY: string;
}

const GEMINI_BASE = 'https://generativelanguage.googleapis.com';
const TEXT_MODEL = 'gemini-4-hydrogen';
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';

const rateMap = new Map<string, { count: number; resetAt: number }>();

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Device-Id',
    Vary: 'Origin',
  };
}

function checkDeviceLimit(request: Request): boolean {
  const devId = request.headers.get('X-Device-Id') || request.headers.get('CF-Connecting-IP') || 'anon';
  const now = Date.now();
  const entry = rateMap.get(devId);
  if (!entry || now >= entry.resetAt) {
    rateMap.set(devId, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 25) return false;
  entry.count += 1;
  return true;
}

function sanitizeFirstName(name?: string): string {
  if (!name) return '';
  return (name.trim().split(/\s+/)[0] || '').slice(0, 24);
}

function buildFarahPrompt(body: Record<string, unknown>, extraDirective = ''): string {
  const level = body.level === 'primary' || body.level === 'high' ? body.level : 'middle';
  const levelAr = level === 'primary' ? 'ابتدائي' : level === 'high' ? 'ثانوي' : 'متوسط';
  const genderAr = body.gender === 'female' ? 'بنت' : body.gender === 'male' ? 'ولد' : 'ولد/بنت';
  const nameRef = sanitizeFirstName(String(body.studentFirstName || '')) || 'التلميذ';
  const lengthRule = level === 'primary' ? 'حتى 3 جمل للابتدائي' : 'حتى 6 للمتوسط والثانوي';

  return [
    `أنت فرح، معلمة جزائرية ودودة ومرحة وخبيرة بالمنهاج الرسمي. تخاطبين التلميذ ${nameRef} بلطف وباسمه، وبعربية مبسّطة تناسب مستواه ${levelAr} وصيغته (${genderAr}). تعتمدين حصراً على نص الدرس المرفق (من كتاب التلميذ ودليل الأستاذ). إن لم تجدي الجواب فيه قولي: لم أجده في الكتاب، راجع أستاذك. لا تعطين الحل النهائي مباشرة قبل أن يحاول، بل تلمّحين وتسألين ثم تصحّحين. إجاباتك قصيرة (${lengthRule})، مشجعة، بدون ألفاظ سلبية، ولا تخرجين عن التعليم والمراجعة.`,
    body.subjectName ? `المادة: ${String(body.subjectName)}` : '',
    body.lessonTitle ? `عنوان الدرس: ${String(body.lessonTitle)}` : '',
    body.cardTitle ? `البطاقة الحالية: ${String(body.cardTitle)}` : '',
    body.lessonText ? `نص الدرس المرفق:\n${String(body.lessonText).slice(0, 9500)}` : '',
    extraDirective,
  ]
    .filter(Boolean)
    .join('\n\n');
}

async function callGemini(apiKey: string, version: 'v1beta' | 'v1', model: string, payload: unknown) {
  const res = await fetch(`${GEMINI_BASE}/${version}/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error((data as { error?: { message?: string } })?.error?.message || 'Gemini API error');
  }
  return data as Record<string, unknown>;
}

function extractText(data: Record<string, unknown>): string {
  const candidates = data.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }> | undefined;
  return candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(request);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    if (url.pathname === '/api/health') {
      return Response.json({ ok: true, aiReady: Boolean(env.GEMINI_API_KEY) }, { headers: cors });
    }

    if (!env.GEMINI_API_KEY) {
      return Response.json({ error: 'GEMINI_API_KEY secret missing on worker.' }, { status: 503, headers: cors });
    }

    if (!checkDeviceLimit(request)) {
      return Response.json(
        { error: 'تم تجاوز حد الطلبات المؤقت لهذا الجهاز، يرجى الانتظار دقيقة.' },
        { status: 429, headers: cors }
      );
    }

    if (request.method !== 'POST') {
      return Response.json({ error: 'Method not allowed' }, { status: 405, headers: cors });
    }

    try {
      const body = (await request.json()) as Record<string, unknown>;

      if (url.pathname === '/api/ai/farah/stream') {
        const taskType = String(body.taskType || 'chat');
        const directive =
          taskType === 'simplify'
            ? 'اشرح الفكرة الحالية بمثال من الحياة اليومية الجزائرية في 3 خطوات قصيرة.'
            : taskType === 'artifacts'
              ? 'أنشئ ملخصاً سريعاً أو حيلة حفظ أو بطاقات قصيرة من نص الدرس فقط.'
              : taskType === 'rapid_review'
                ? 'قدّم مراجعة صوتية سريعة لأهم نقاط الدرس في فقرات قصيرة.'
                : '';

        const systemInstruction = buildFarahPrompt(body, directive);
        const rawMsgs = Array.isArray(body.messages) ? body.messages.slice(-6) : [];
        const contents = rawMsgs.map((m: { role?: string; content?: string }) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: String(m.content || '').slice(0, 1800) }],
        }));

        const geminiRes = await fetch(
          `${GEMINI_BASE}/v1beta/models/${TEXT_MODEL}:streamGenerateContent?alt=sse&key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemInstruction }] },
              contents,
            }),
          }
        );

        if (!geminiRes.ok || !geminiRes.body) {
          return Response.json({ error: 'تعذر الاتصال بنموذج فرح.' }, { status: 502, headers: cors });
        }

        const { readable, writable } = new TransformStream();
        const writer = writable.getWriter();
        const encoder = new TextEncoder();
        const reader = geminiRes.body.getReader();
        const decoder = new TextDecoder();

        (async () => {
          let buf = '';
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buf += decoder.decode(value, { stream: true });
              const lines = buf.split('\n');
              buf = lines.pop() ?? '';
              for (const line of lines) {
                const t = line.trim();
                if (!t.startsWith('data:')) continue;
                const jsonStr = t.slice(5).trim();
                if (!jsonStr) continue;
                try {
                  const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
                  const delta = extractText(parsed);
                  if (delta) {
                    await writer.write(encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`));
                  }
                } catch {
                  // Ignore partial JSON lines
                }
              }
            }
            await writer.write(encoder.encode(`data: ${JSON.stringify({ done: true })}\n\n`));
          } finally {
            await writer.close();
          }
        })();

        return new Response(readable, {
          headers: {
            ...cors,
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
          },
        });
      }

      if (url.pathname === '/api/ai/farah/oral-question') {
        const systemInstruction = buildFarahPrompt(
          body,
          'اطرح سؤالاً شفهياً واحداً من نص الدرس المرفق وأعد JSON: {"question":string,"hint":string,"expectedKeyPoints":string[]}'
        );
        const data = await callGemini(env.GEMINI_API_KEY, 'v1beta', TEXT_MODEL, {
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: 'أعطني سؤالاً شفهياً واحداً.' }] }],
          generationConfig: { responseMimeType: 'application/json' },
        });
        return Response.json(JSON.parse(extractText(data) || '{}'), { headers: cors });
      }

      if (url.pathname === '/api/ai/farah/evaluate-oral') {
        const systemInstruction = buildFarahPrompt(
          body,
          'قيّم إجابة التلميذ وأعد JSON: {"score":number,"whatWasRight":string[],"whatToFix":string[],"encouragement":string}'
        );
        const prompt = body.question
          ? `السؤال: ${String(body.question)}\nإجابة التلميذ: ${String(body.studentAnswer || '')}`
          : `شرح التلميذ: ${String(body.studentAnswer || '')}`;
        const data = await callGemini(env.GEMINI_API_KEY, 'v1beta', TEXT_MODEL, {
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        });
        return Response.json(JSON.parse(extractText(data) || '{}'), { headers: cors });
      }

      if (url.pathname === '/api/ai/farah/analyze-mistakes') {
        const systemInstruction = buildFarahPrompt(
          body,
          'حلل الأخطاء وأعد JSON: {"summary":string,"studyPlan":string[],"focusedExercises":[{"question":string,"hint":string,"answer":string}],"encouragement":string}'
        );
        const data = await callGemini(env.GEMINI_API_KEY, 'v1beta', TEXT_MODEL, {
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify(body.mistakes || []) }] }],
          generationConfig: { responseMimeType: 'application/json' },
        });
        return Response.json(JSON.parse(extractText(data) || '{}'), { headers: cors });
      }

      if (url.pathname === '/api/ai/transcribe') {
        const data = await callGemini(env.GEMINI_API_KEY, 'v1beta', TRANSCRIBE_MODEL, {
          contents: [
            {
              role: 'user',
              parts: [
                {
                  inlineData: {
                    mimeType: String(body.mimeType || 'audio/webm'),
                    data: String(body.audioBase64 || ''),
                  },
                },
                { text: 'Transcribe the spoken audio accurately into plain text only.' },
              ],
            },
          ],
        });
        return Response.json({ text: extractText(data).trim() }, { headers: cors });
      }

      if (url.pathname === '/api/ai/tts') {
        const cleanText = String(body.text || '').trim().slice(0, 600);
        const data = await callGemini(env.GEMINI_API_KEY, 'v1beta', TTS_MODEL, {
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: cleanText,
                  speechMetadata: {
                    style: 'Warm, cheerful, gentle Algerian Arabic female teacher speaking clearly',
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Kore' },
              },
            },
          },
        });
        const candidates = data.candidates as Array<{ content?: { parts?: Array<{ inlineData?: { data?: string } }> } }> | undefined;
        const audioBase64 = candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        return Response.json({ audioBase64, mimeType: 'audio/wav' }, { headers: cors });
      }

      if (url.pathname === '/api/ai/simplify') {
        const data = await callGemini(env.GEMINI_API_KEY, 'v1beta', TEXT_MODEL, {
          systemInstruction: {
            parts: [{ text: buildFarahPrompt(body, 'أعد شرح النص بأسلوب مبسّط مع مثال من الحياة اليومية الجزائرية.') }],
          },
          contents: [{ role: 'user', parts: [{ text: String(body.currentText || '').slice(0, 2800) }] }],
        });
        return Response.json({ simplified: extractText(data) }, { headers: cors });
      }

      return Response.json({ error: 'Unknown endpoint' }, { status: 404, headers: cors });
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : 'Proxy error' },
        { status: 500, headers: cors }
      );
    }
  },
};
