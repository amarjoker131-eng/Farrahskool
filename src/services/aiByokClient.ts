import type { AiProviderConfig, AiProviderId } from '../types/curriculum';
import {
  getActiveApiKeySync,
  getProviderCatalogEntry,
  hydrateUserApiKey,
  validateCustomBaseUrl,
} from './aiKeyVault';

export interface ByokChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ResolvedByokCredentials {
  provider: Exclude<AiProviderId, 'app_server'>;
  model: string;
  apiKey: string;
  baseUrl: string;
}

export async function resolveActiveByok(
  config: AiProviderConfig
): Promise<ResolvedByokCredentials | null> {
  if (!config || config.provider === 'app_server') {
    return null;
  }

  let apiKey = getActiveApiKeySync().trim();
  if (!apiKey) {
    apiKey = (await hydrateUserApiKey()).trim();
  }

  if (!apiKey) {
    throw new Error(
      'لم يتم إدخال مفتاح API بعد. افتح «إعدادات الحساب ← الذكاء الاصطناعي ومفتاح API» وأدخل مفتاحك أو اختر «الخادم الافتراضي للتطبيق».'
    );
  }

  const catalog = getProviderCatalogEntry(config.provider);
  const model = (config.model || catalog.models[0]?.id || '').trim();
  if (!model) {
    throw new Error('يرجى اختيار نموذج ذكاء اصطناعي صالح من الإعدادات.');
  }

  let baseUrl = catalog.defaultBaseUrl;
  if (config.provider === 'custom_openai') {
    const checked = validateCustomBaseUrl(config.customBaseUrl || '');
    if (!checked.ok || !checked.url) {
      throw new Error(checked.error || 'رابط المزود غير صالح.');
    }
    baseUrl = checked.url;
  }

  return {
    provider: config.provider,
    model,
    apiKey,
    baseUrl,
  };
}

function sanitizeUpstreamError(status: number, bodyText: string): string {
  const lower = bodyText.toLowerCase();
  if (status === 401 || status === 403 || lower.includes('api_key_invalid') || lower.includes('invalid api key') || lower.includes('incorrect api key')) {
    return 'مفتاح API غير صالح أو مرفوض من المزود. تحقّق من نسخه كاملاً في إعدادات الذكاء الاصطناعي.';
  }
  if (status === 404 || lower.includes('not found') || lower.includes('does not exist')) {
    return 'النموذج المختار غير متاح حالياً لدى هذا المزود. جرّب اختيار نموذج مجاني آخر من القائمة.';
  }
  if (status === 429 || lower.includes('rate limit') || lower.includes('quota') || lower.includes('resource_exhausted')) {
    return 'تم تجاوز الحد المجاني المؤقت للمزود (Rate Limit). انتظر دقيقة أو بدّل إلى نموذج مجاني آخر.';
  }
  return 'تعذّر الاتصال بمزود الذكاء الاصطناعي حالياً. تحقّق من الإنترنت وإعدادات المفتاح.';
}

function stripReasoningTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export function extractJsonFromText<T>(rawText: string): T {
  const cleaned = stripReasoningTags(rawText)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const startObj = cleaned.indexOf('{');
    const endObj = cleaned.lastIndexOf('}');
    if (startObj >= 0 && endObj > startObj) {
      return JSON.parse(cleaned.slice(startObj, endObj + 1)) as T;
    }
    throw new Error('لم يعد النموذج تنسيق JSON صالحاً. جرّب اختيار نموذج آخر أو إعادة المحاولة.');
  }
}

function resolveOpenAiHeaders(creds: ResolvedByokCredentials): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${creds.apiKey}`,
  };
  if (creds.provider === 'openrouter') {
    headers['HTTP-Referer'] = typeof window !== 'undefined' ? window.location.origin : 'https://farahskool.app';
    headers['X-Title'] = 'تعلم مع فرح';
  }
  return headers;
}

export async function streamByokChat(
  creds: ResolvedByokCredentials,
  params: {
    systemInstruction: string;
    messages: ByokChatMessage[];
  },
  callbacks: {
    onDelta: (fullTextSoFar: string, chunk: string) => void;
    signal?: AbortSignal;
  }
): Promise<string> {
  if (creds.provider === 'google_gemini') {
    const url = `${creds.baseUrl}/models/${encodeURIComponent(creds.model)}:streamGenerateContent?alt=sse`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': creds.apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemInstruction }] },
        contents: params.messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
      }),
      signal: callbacks.signal,
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(sanitizeUpstreamError(res.status, errBody));
    }

    if (!res.body) {
      throw new Error('لم يرد تدفق بيانات من Gemini.');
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
        const payloadStr = trimmed.slice(5).trim();
        if (!payloadStr || payloadStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payloadStr) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const chunk =
            parsed.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
          if (chunk) {
            fullText += chunk;
            callbacks.onDelta(fullText, chunk);
          }
        } catch {
          // Ignore partial SSE JSON frames
        }
      }
    }

    return fullText.trim() || 'لم أتمكن من صياغة رد واضح، هل يمكنك إعادة طرح سؤالك؟';
  }

  // OpenAI-compatible SSE (Groq / OpenRouter / Custom OpenAI)
  const url = `${creds.baseUrl}/chat/completions`;
  const res = await fetch(url, {
    method: 'POST',
    headers: resolveOpenAiHeaders(creds),
    body: JSON.stringify({
      model: creds.model,
      stream: true,
      messages: [
        { role: 'system', content: params.systemInstruction },
        ...params.messages.map((m) => ({ role: m.role, content: m.content })),
      ],
    }),
    signal: callbacks.signal,
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(sanitizeUpstreamError(res.status, errBody));
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream') || !res.body) {
    const json = (await res.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const txt = stripReasoningTags(json.choices?.[0]?.message?.content || '');
    if (txt) callbacks.onDelta(txt, txt);
    return txt || 'لم أتمكن من صياغة رد واضح.';
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let rawAccumulated = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payloadStr = trimmed.slice(5).trim();
      if (!payloadStr || payloadStr === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payloadStr) as {
          choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
        };
        const chunk =
          parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content ?? '';
        if (chunk) {
          rawAccumulated += chunk;
          const visible = stripReasoningTags(rawAccumulated);
          callbacks.onDelta(visible, chunk);
        }
      } catch {
        // Ignore partial chunk
      }
    }
  }

  return stripReasoningTags(rawAccumulated) || 'لم أتمكن من صياغة رد واضح.';
}

export async function callByokText(
  creds: ResolvedByokCredentials,
  params: {
    systemInstruction: string;
    messages: ByokChatMessage[];
    maxTokens?: number;
  },
  signal?: AbortSignal
): Promise<string> {
  if (creds.provider === 'google_gemini') {
    const url = `${creds.baseUrl}/models/${encodeURIComponent(creds.model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': creds.apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemInstruction }] },
        contents: params.messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
        generationConfig: params.maxTokens ? { maxOutputTokens: params.maxTokens } : undefined,
      }),
      signal,
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(sanitizeUpstreamError(res.status, errBody));
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return (
      json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || ''
    );
  }

  const url = `${creds.baseUrl}/chat/completions`;
  const res = await fetch(url, {
    method: 'POST',
    headers: resolveOpenAiHeaders(creds),
    body: JSON.stringify({
      model: creds.model,
      messages: [
        { role: 'system', content: params.systemInstruction },
        ...params.messages.map((m) => ({ role: m.role, content: m.content })),
      ],
      ...(params.maxTokens ? { max_tokens: params.maxTokens } : {}),
    }),
    signal,
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(sanitizeUpstreamError(res.status, errBody));
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return stripReasoningTags(json.choices?.[0]?.message?.content || '');
}

export async function callByokJson<T>(
  creds: ResolvedByokCredentials,
  params: {
    systemInstruction: string;
    userPrompt: string;
    jsonSchemaHint: string;
  },
  signal?: AbortSignal
): Promise<T> {
  const fullSystem = `${params.systemInstruction}\n\nأعد النتيجة بصيغة JSON صالحة فقط دون أي نص إضافي قبل أو بعد الكائن.\nالمخطط المطلوب:\n${params.jsonSchemaHint}`;

  if (creds.provider === 'google_gemini') {
    const url = `${creds.baseUrl}/models/${encodeURIComponent(creds.model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': creds.apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: fullSystem }] },
        contents: [{ role: 'user', parts: [{ text: params.userPrompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
      signal,
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(sanitizeUpstreamError(res.status, errBody));
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const txt = json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '{}';
    return extractJsonFromText<T>(txt);
  }

  const url = `${creds.baseUrl}/chat/completions`;
  const sendOpenAiJson = async (useResponseFormat: boolean) =>
    fetch(url, {
      method: 'POST',
      headers: resolveOpenAiHeaders(creds),
      body: JSON.stringify({
        model: creds.model,
        ...(useResponseFormat ? { response_format: { type: 'json_object' } } : {}),
        messages: [
          { role: 'system', content: fullSystem },
          { role: 'user', content: params.userPrompt },
        ],
      }),
      signal,
    });

  let res = await sendOpenAiJson(creds.provider === 'groq');
  if (!res.ok && creds.provider === 'groq' && res.status === 400) {
    res = await sendOpenAiJson(false);
  }

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(sanitizeUpstreamError(res.status, errBody));
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const txt = json.choices?.[0]?.message?.content || '{}';
  return extractJsonFromText<T>(txt);
}

export async function callByokTranscribe(
  creds: ResolvedByokCredentials,
  params: {
    audioBase64: string;
    mimeType: string;
    language?: 'ar' | 'fr' | 'en';
  }
): Promise<string> {
  const hintLang =
    params.language === 'fr'
      ? 'French'
      : params.language === 'en'
        ? 'English'
        : 'Arabic (including Algerian Arabic educational speech)';

  if (creds.provider === 'google_gemini') {
    const safeMime = params.mimeType.split(';')[0] || 'audio/webm';
    const url = `${creds.baseUrl}/models/${encodeURIComponent(creds.model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': creds.apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: safeMime, data: params.audioBase64 } },
              {
                text: `Transcribe the spoken ${hintLang} accurately into plain text only without timestamps or commentary.`,
              },
            ],
          },
        ],
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(sanitizeUpstreamError(res.status, errBody));
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return (
      json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || ''
    );
  }

  if (creds.provider === 'groq') {
    const binary = atob(params.audioBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: params.mimeType || 'audio/webm' });
    const ext = params.mimeType.includes('mp4') ? 'm4a' : params.mimeType.includes('ogg') ? 'ogg' : 'webm';
    const form = new FormData();
    form.append('file', blob, `voice.${ext}`);
    form.append('model', 'whisper-large-v3-turbo');
    if (params.language) {
      form.append('language', params.language);
    }

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
      },
      body: form,
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(sanitizeUpstreamError(res.status, errBody));
    }
    const json = (await res.json()) as { text?: string };
    return (json.text || '').trim();
  }

  throw new Error('هذا المزود لا يدعم تفريغ الصوت الاحتياطي؛ يعمل التعرّف الصوتي المباشر للجهاز أو الكتابة.');
}

export async function callByokGeminiTts(
  creds: ResolvedByokCredentials,
  text: string,
  signal?: AbortSignal
): Promise<string | null> {
  if (creds.provider !== 'google_gemini') {
    return null;
  }

  const ttsModels = ['gemini-2.5-flash-preview-tts', 'gemini-3.8-flash-lite-tts'];
  for (const ttsModel of ttsModels) {
    try {
      const url = `${creds.baseUrl}/models/${encodeURIComponent(ttsModel)}:generateContent`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': creds.apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Kore' },
              },
            },
          },
        }),
        signal,
      });

      if (!res.ok) continue;
      const json = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
        }>;
      };
      const inline = json.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (inline?.data) {
        return `data:${inline.mimeType || 'audio/wav'};base64,${inline.data}`;
      }
    } catch {
      // Try next or fall back to device voice gracefully
    }
  }
  return null;
}

export async function testByokConnection(params: {
  provider: AiProviderId;
  model: string;
  apiKey: string;
  customBaseUrl?: string;
}): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
  const started = performance.now();
  try {
    if (params.provider === 'app_server') {
      const res = await fetch('/api/health');
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; aiReady?: boolean };
      if (!res.ok || !data.ok) {
        return { ok: false, error: 'تعذر الوصول إلى خادم التطبيق الافتراضي.' };
      }
      if (!data.aiReady) {
        return {
          ok: false,
          error: 'الخادم متصل، لكن مفتاح GEMINI_API_KEY غير مضبوط على الخادم. أدخل مفتاحك المجاني هنا.',
        };
      }
      return { ok: true, latencyMs: Math.round(performance.now() - started) };
    }

    const cleanKey = params.apiKey.trim();
    if (!cleanKey) {
      return { ok: false, error: 'أدخل مفتاح API أولاً لاختبار الاتصال.' };
    }
    const catalog = getProviderCatalogEntry(params.provider);
    let baseUrl = catalog.defaultBaseUrl;
    if (params.provider === 'custom_openai') {
      const checked = validateCustomBaseUrl(params.customBaseUrl || '');
      if (!checked.ok || !checked.url) {
        return { ok: false, error: checked.error || 'رابط المزود غير صالح.' };
      }
      baseUrl = checked.url;
    }

    const creds: ResolvedByokCredentials = {
      provider: params.provider,
      model: (params.model || catalog.models[0]?.id || '').trim(),
      apiKey: cleanKey,
      baseUrl,
    };

    const reply = await callByokText(creds, {
      systemInstruction: 'أجب بكلمة واحدة فقط بالعربية.',
      messages: [{ role: 'user', content: 'قل: جاهز' }],
      maxTokens: 24,
    });
    if (!reply) {
      return { ok: false, error: 'استجاب المزود بدون نص. تحقّق من اسم النموذج.' };
    }
    return { ok: true, latencyMs: Math.round(performance.now() - started) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'فشل اختبار الاتصال.',
    };
  }
}
