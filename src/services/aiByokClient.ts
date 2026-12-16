import type { AiModelOption, AiProviderConfig, AiProviderId } from '../types/curriculum';
import {
  getActiveApiKeySync,
  getCachedDynamicModels,
  getCachedGeminiTtsModels,
  getProviderCatalogEntry,
  hydrateUserApiKey,
  setCachedDynamicModels,
  setCachedGeminiTtsModels,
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
  onModelAutoSwitched?: (newModel: string) => void;
}

export class AiProviderError extends Error {
  status?: number;
  diagnostic: string;
  modelAttempted?: string;
  isKeyError: boolean;
  isModelError: boolean;
  isNetworkError: boolean;

  constructor(params: {
    message: string;
    diagnostic: string;
    status?: number;
    modelAttempted?: string;
    isKeyError?: boolean;
    isModelError?: boolean;
    isNetworkError?: boolean;
  }) {
    super(params.message);
    this.name = 'AiProviderError';
    this.status = params.status;
    this.diagnostic = params.diagnostic;
    this.modelAttempted = params.modelAttempted;
    this.isKeyError = Boolean(params.isKeyError);
    this.isModelError = Boolean(params.isModelError);
    this.isNetworkError = Boolean(params.isNetworkError);
  }
}

export function scrubSecretFromText(raw: string, apiKey?: string): string {
  let out = raw || '';
  const trimmedKey = (apiKey || '').trim();
  if (trimmedKey) {
    out = out.split(trimmedKey).join('***');
    try {
      const encoded = encodeURIComponent(trimmedKey);
      if (encoded && encoded !== trimmedKey) {
        out = out.split(encoded).join('***');
      }
    } catch {
      // Ignore URI errors
    }
  }
  out = out
    .replace(/AIza[0-9A-Za-z_-]{8,}/g, 'AIza***')
    .replace(/AQ\.[0-9A-Za-z._-]{8,}/g, 'AQ.***')
    .replace(/gsk_[0-9A-Za-z_-]{8,}/g, 'gsk_***')
    .replace(/sk-[0-9A-Za-z._-]{8,}/g, 'sk-***')
    .replace(/([?&]key=)[^&\s]+/gi, '$1***');
  return out.replace(/\s+/g, ' ').trim();
}

function extractUpstreamErrorMessage(rawBody: string, apiKey?: string): string {
  const trimmed = (rawBody || '').trim();
  if (!trimmed) return 'No details provided by server';
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { message?: string; status?: string } | string;
      message?: string;
      detail?: string;
    };
    const msg =
      (typeof parsed.error === 'object' ? parsed.error?.message : parsed.error) ||
      parsed.message ||
      parsed.detail ||
      trimmed;
    return scrubSecretFromText(String(msg), apiKey).slice(0, 220);
  } catch {
    return scrubSecretFromText(trimmed, apiKey).slice(0, 220);
  }
}

function isModelUnavailableMessage(lowerBody: string): boolean {
  return (
    (lowerBody.includes('model') &&
      (lowerBody.includes('not found') ||
        lowerBody.includes('not supported') ||
        lowerBody.includes('unavailable') ||
        lowerBody.includes('does not exist') ||
        lowerBody.includes('deprecated') ||
        lowerBody.includes('access') ||
        lowerBody.includes('permission') ||
        lowerBody.includes('disabled'))) ||
    lowerBody.includes('is not found for api version')
  );
}

function isKeyRejectedMessage(lowerBody: string): boolean {
  return (
    lowerBody.includes('api_key_invalid') ||
    lowerBody.includes('api key not valid') ||
    lowerBody.includes('invalid api key') ||
    lowerBody.includes('incorrect api key') ||
    lowerBody.includes('invalid_api_key') ||
    lowerBody.includes('api key expired') ||
    lowerBody.includes('unauthorized') ||
    lowerBody.includes('invalid authentication') ||
    lowerBody.includes('consumer_suspended')
  );
}

function buildProviderHttpError(params: {
  status: number;
  bodyText: string;
  apiKey?: string;
  modelAttempted?: string;
}): AiProviderError {
  const cleanProviderMsg = extractUpstreamErrorMessage(params.bodyText, params.apiKey);
  const lower = cleanProviderMsg.toLowerCase();
  const diagnostic = `HTTP ${params.status} · ${cleanProviderMsg}`;

  const keyRejected = isKeyRejectedMessage(lower);
  const modelUnavailable = !keyRejected && isModelUnavailableMessage(lower);

  if (params.status === 404 || (params.status === 403 && modelUnavailable)) {
    return new AiProviderError({
      status: params.status,
      message: 'النموذج غير متاح، سأجرّب نموذجاً آخر',
      diagnostic,
      modelAttempted: params.modelAttempted,
      isModelError: true,
    });
  }

  if (params.status === 400 || params.status === 401 || params.status === 403) {
    return new AiProviderError({
      status: params.status,
      message: 'المفتاح غير صحيح أو مقيّد',
      diagnostic,
      modelAttempted: params.modelAttempted,
      isKeyError: params.status !== 400 || keyRejected || lower.includes('key'),
      isModelError: params.status === 400 && modelUnavailable,
    });
  }

  if (params.status === 429) {
    return new AiProviderError({
      status: 429,
      message: 'تجاوزت الحد المجاني اليوم، حاول لاحقاً أو غيّر النموذج',
      diagnostic,
      modelAttempted: params.modelAttempted,
      isModelError: true,
    });
  }

  if (params.status === 503 || params.status >= 500) {
    return new AiProviderError({
      status: params.status,
      message: 'المزود مشغول مؤقتاً، حاول لاحقاً أو غيّر النموذج',
      diagnostic,
      modelAttempted: params.modelAttempted,
      isModelError: params.status === 503,
    });
  }

  return new AiProviderError({
    status: params.status,
    message: 'تعذّر الاتصال بمزود الذكاء الاصطناعي حالياً.',
    diagnostic,
    modelAttempted: params.modelAttempted,
  });
}

function toProviderError(err: unknown, apiKey?: string, modelAttempted?: string): AiProviderError {
  if (err instanceof AiProviderError) return err;
  if (err instanceof DOMException && err.name === 'AbortError') {
    throw err;
  }
  const rawMsg = err instanceof Error ? err.message : String(err || 'Unknown network error');
  const lower = rawMsg.toLowerCase();
  const isOffline =
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    err instanceof TypeError ||
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('load failed') ||
    lower.includes('fetch');

  const cleaned = scrubSecretFromText(rawMsg, apiKey);
  if (isOffline) {
    return new AiProviderError({
      message: 'لا يوجد اتصال',
      diagnostic: `Network · ${cleaned || 'Failed to fetch'}`,
      modelAttempted,
      isNetworkError: true,
    });
  }

  return new AiProviderError({
    message: cleaned || 'تعذّر الاتصال بمزود الذكاء الاصطناعي.',
    diagnostic: cleaned || 'Error',
    modelAttempted,
  });
}

function shouldAutoRetryWithNextModel(err: AiProviderError): boolean {
  if (err.isNetworkError) return false;
  if (err.status === 404 || err.status === 429 || err.status === 503) return true;
  if (err.status === 403 && err.isModelError && !err.isKeyError) return true;
  return false;
}

// ============================================================================
// Dynamic Model Discovery & Sorting (No Hardcoded Model Lists)
// ============================================================================

function extractVersionScore(id: string): [number, number, number] {
  const lower = id.toLowerCase();
  // Match patterns like gemini-2.5-flash, gemini-3.1-flash-lite, llama-3.3-70b, qwen3-32b
  const verMatch = lower.match(/(?:gemini|llama|qwen|gemma|deepseek|mistral|gpt)[-_]?(\d+)(?:\.(\d+))?/);
  if (verMatch) {
    const major = Number(verMatch[1] || 0);
    const minor = Number(verMatch[2] || 0);
    const stability = lower.includes('preview') || lower.includes('exp') ? 0 : 1;
    return [major, minor, stability];
  }
  const anyNum = lower.match(/(\d+)(?:\.(\d+))?/);
  if (anyNum) {
    return [Number(anyNum[1] || 0), Number(anyNum[2] || 0), 1];
  }
  return [0, 0, 1];
}

function sortGeminiTtsModels(modelIds: string[]): string[] {
  const getTtsTier = (id: string): number => {
    const l = id.toLowerCase();
    if (l.includes('flash-lite-tts')) return 0;
    if (l.includes('flash-tts')) return 1;
    return 2;
  };
  return [...modelIds].sort((a, b) => {
    const tierDiff = getTtsTier(a) - getTtsTier(b);
    if (tierDiff !== 0) return tierDiff;
    const [aMaj, aMin, aStab] = extractVersionScore(a);
    const [bMaj, bMin, bStab] = extractVersionScore(b);
    if (bMaj !== aMaj) return bMaj - aMaj;
    if (bMin !== aMin) return bMin - aMin;
    if (bStab !== aStab) return bStab - aStab;
    return a.length - b.length || a.localeCompare(b);
  });
}

function sortGeminiTextModels(models: AiModelOption[]): AiModelOption[] {
  const getTier = (id: string): number => {
    const l = id.toLowerCase();
    if (l.includes('flash-lite')) return 0;
    if (l.includes('flash')) return 1;
    return 2;
  };

  return [...models].sort((a, b) => {
    const tierDiff = getTier(a.id) - getTier(b.id);
    if (tierDiff !== 0) return tierDiff;

    const [aMaj, aMin, aStab] = extractVersionScore(a.id);
    const [bMaj, bMin, bStab] = extractVersionScore(b.id);
    if (bMaj !== aMaj) return bMaj - aMaj;
    if (bMin !== aMin) return bMin - aMin;
    if (bStab !== aStab) return bStab - aStab;

    // Prefer concise canonical aliases over dated snapshots if same version
    return a.id.length - b.id.length || a.id.localeCompare(b.id);
  });
}

export interface FetchModelsResult {
  ok: boolean;
  models: AiModelOption[];
  error?: string;
  diagnostic?: string;
  status?: number;
}

export async function fetchAvailableModels(params: {
  provider: AiProviderId;
  apiKey: string;
  customBaseUrl?: string;
  signal?: AbortSignal;
}): Promise<FetchModelsResult> {
  if (params.provider === 'app_server') {
    return { ok: true, models: [] };
  }

  const cleanKey = params.apiKey.trim();
  if (!cleanKey && params.provider !== 'openrouter') {
    return {
      ok: false,
      models: getCachedDynamicModels(params.provider),
      error: 'أدخل مفتاح API أولاً لجلب النماذج المتاحة.',
    };
  }

  const catalog = getProviderCatalogEntry(params.provider);
  let baseUrl = catalog.defaultBaseUrl;
  if (params.provider === 'custom_openai') {
    const checked = validateCustomBaseUrl(params.customBaseUrl || '');
    if (!checked.ok || !checked.url) {
      return {
        ok: false,
        models: [],
        error: checked.error || 'رابط المزود غير صالح.',
      };
    }
    baseUrl = checked.url;
  }

  try {
    if (params.provider === 'google_gemini') {
      const res = await fetch(`${baseUrl}/models`, {
        method: 'GET',
        headers: {
          'x-goog-api-key': cleanKey,
        },
        signal: params.signal,
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        const pErr = buildProviderHttpError({
          status: res.status,
          bodyText: errBody,
          apiKey: cleanKey,
        });
        return {
          ok: false,
          models: [],
          status: pErr.status,
          error: pErr.message,
          diagnostic: pErr.diagnostic,
        };
      }

      const json = (await res.json()) as {
        models?: Array<{
          name?: string;
          displayName?: string;
          supportedGenerationMethods?: string[];
        }>;
      };

      const rawList = Array.isArray(json.models) ? json.models : [];
      const textModels: AiModelOption[] = [];
      const ttsModels: string[] = [];
      const seen = new Set<string>();

      for (const m of rawList) {
        const rawName = (m.name || '').trim();
        const id = rawName.replace(/^models\//, '');
        if (!id || seen.has(id)) continue;
        const methods = Array.isArray(m.supportedGenerationMethods)
          ? m.supportedGenerationMethods
          : [];
        if (!methods.includes('generateContent')) continue;

        const lowerId = id.toLowerCase();
        if (lowerId.includes('tts')) {
          ttsModels.push(id);
          continue;
        }
        if (
          lowerId.includes('live') ||
          lowerId.includes('image') ||
          lowerId.includes('embedding') ||
          lowerId.includes('imagen') ||
          lowerId.includes('veo') ||
          lowerId.includes('native-audio') ||
          lowerId.includes('aqa') ||
          lowerId.includes('robotics') ||
          lowerId.includes('computer-use')
        ) {
          continue;
        }

        seen.add(id);
        textModels.push({
          id,
          label: m.displayName ? `${m.displayName} (${id})` : id,
          freeTier: true,
        });
      }

      const sorted = sortGeminiTextModels(textModels);
      const sortedTts = sortGeminiTtsModels(Array.from(new Set(ttsModels)));
      setCachedDynamicModels('google_gemini', sorted);
      if (sortedTts.length > 0) {
        setCachedGeminiTtsModels(sortedTts);
      }

      if (sorted.length === 0) {
        return {
          ok: false,
          models: [],
          error: 'لم يُعثر على نماذج نصية تدعم التوليد لهذا المفتاح.',
          diagnostic: 'HTTP 200 · No generateContent text models returned',
        };
      }

      return { ok: true, models: sorted };
    }

    if (params.provider === 'groq') {
      const res = await fetch(`${baseUrl}/models`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${cleanKey}`,
        },
        signal: params.signal,
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        const pErr = buildProviderHttpError({
          status: res.status,
          bodyText: errBody,
          apiKey: cleanKey,
        });
        return {
          ok: false,
          models: [],
          status: pErr.status,
          error: pErr.message,
          diagnostic: pErr.diagnostic,
        };
      }

      const json = (await res.json()) as {
        data?: Array<{ id?: string; active?: boolean }>;
      };

      const filtered = (json.data || [])
        .filter((m) => {
          const id = (m.id || '').trim();
          if (!id || m.active === false) return false;
          return !/whisper|tts|guard|playai|safeguard|orpheus/i.test(id);
        })
        .map((m) => ({
          id: m.id!.trim(),
          label: m.id!.trim(),
          freeTier: true,
        }))
        .sort((a, b) => {
          const score = (id: string) =>
            id.includes('llama-3.3')
              ? 0
              : id.includes('llama-3.1')
                ? 1
                : id.includes('qwen')
                  ? 2
                  : 3;
          return score(a.id) - score(b.id) || a.id.localeCompare(b.id);
        });

      setCachedDynamicModels('groq', filtered);
      return { ok: true, models: filtered };
    }

    if (params.provider === 'openrouter') {
      const headers: Record<string, string> = {};
      if (cleanKey) {
        headers.Authorization = `Bearer ${cleanKey}`;
      }
      const res = await fetch(`${baseUrl}/models`, {
        method: 'GET',
        headers,
        signal: params.signal,
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        const pErr = buildProviderHttpError({
          status: res.status,
          bodyText: errBody,
          apiKey: cleanKey,
        });
        return {
          ok: false,
          models: [],
          status: pErr.status,
          error: pErr.message,
          diagnostic: pErr.diagnostic,
        };
      }

      const json = (await res.json()) as {
        data?: Array<{
          id?: string;
          name?: string;
          pricing?: { prompt?: string; completion?: string };
        }>;
      };

      const freeModels = (json.data || [])
        .filter((m) => {
          const id = (m.id || '').trim();
          if (!id) return false;
          if (/whisper|tts|image|embedding|moderation/i.test(id)) return false;
          return (
            id.endsWith(':free') ||
            (m.pricing?.prompt === '0' && m.pricing?.completion === '0')
          );
        })
        .map((m) => ({
          id: m.id!.trim(),
          label: m.name ? `${m.name} (${m.id})` : m.id!.trim(),
          freeTier: true,
        }))
        .sort((a, b) => {
          const rank = (id: string) =>
            id.includes('gemma')
              ? 0
              : id.includes('llama-3.3')
                ? 1
                : id.includes('qwen')
                  ? 2
                  : id.endsWith(':free')
                    ? 3
                    : 4;
          return rank(a.id) - rank(b.id) || a.id.localeCompare(b.id);
        });

      setCachedDynamicModels('openrouter', freeModels);
      return { ok: true, models: freeModels };
    }

    // custom_openai
    const res = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cleanKey}`,
      },
      signal: params.signal,
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const pErr = buildProviderHttpError({
        status: res.status,
        bodyText: errBody,
        apiKey: cleanKey,
      });
      // Some OpenAI-compatible servers omit /models (404/405); let user type manually without blocking
      if (res.status === 404 || res.status === 405) {
        return {
          ok: true,
          models: [],
        };
      }
      return {
        ok: false,
        models: [],
        status: pErr.status,
        error: pErr.message,
        diagnostic: pErr.diagnostic,
      };
    }

    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    const list = (json.data || [])
      .filter((m) => Boolean(m.id?.trim()))
      .map((m) => ({
        id: m.id!.trim(),
        label: m.id!.trim(),
        freeTier: false,
      }));
    setCachedDynamicModels('custom_openai', list);
    return { ok: true, models: list };
  } catch (err) {
    const pErr = toProviderError(err, cleanKey);
    return {
      ok: false,
      models: [],
      status: pErr.status,
      error: pErr.message,
      diagnostic: pErr.diagnostic,
    };
  }
}

export async function resolveActiveByok(
  config: AiProviderConfig,
  onModelAutoSwitched?: (newModel: string) => void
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
  let baseUrl = catalog.defaultBaseUrl;
  if (config.provider === 'custom_openai') {
    const checked = validateCustomBaseUrl(config.customBaseUrl || '');
    if (!checked.ok || !checked.url) {
      throw new Error(checked.error || 'رابط المزود غير صالح.');
    }
    baseUrl = checked.url;
  }

  let model = (config.model || '').trim();
  if (!model) {
    const cached = getCachedDynamicModels(config.provider);
    if (cached.length > 0) {
      model = cached[0].id;
      onModelAutoSwitched?.(model);
    } else {
      const fetched = await fetchAvailableModels({
        provider: config.provider,
        apiKey,
        customBaseUrl: baseUrl,
      });
      if (!fetched.ok) {
        throw new AiProviderError({
          status: fetched.status,
          message: fetched.error || 'تعذّر جلب النماذج المتاحة من المزود.',
          diagnostic: fetched.diagnostic || 'Model list fetch failed',
        });
      }
      model = fetched.models[0]?.id || '';
      if (model) {
        onModelAutoSwitched?.(model);
      }
    }
  }

  if (!model) {
    throw new Error('لم يُختر نموذج بعد. افتح إعدادات الذكاء الاصطناعي واضغط «تحديث القائمة».');
  }

  return {
    provider: config.provider,
    model,
    apiKey,
    baseUrl,
    onModelAutoSwitched,
  };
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
    headers['HTTP-Referer'] =
      typeof window !== 'undefined' ? window.location.origin : 'https://farahskool.app';
    headers['X-Title'] = 'تعلم مع فرح';
  }
  return headers;
}

// ============================================================================
// Automatic Model Fallback Loop (Up to 3 attempts on 404 / model-403 / 429 / 503)
// ============================================================================

async function buildCandidateModelsList(creds: ResolvedByokCredentials): Promise<string[]> {
  let cached = getCachedDynamicModels(creds.provider).map((m) => m.id);
  if (cached.length === 0) {
    const fetched = await fetchAvailableModels({
      provider: creds.provider,
      apiKey: creds.apiKey,
      customBaseUrl: creds.baseUrl,
    });
    if (fetched.ok) {
      cached = fetched.models.map((m) => m.id);
    }
  }
  const ordered = [creds.model, ...cached].filter(Boolean);
  return Array.from(new Set(ordered));
}

function notifyAutoSwitchedModel(provider: AiProviderId, newModel: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('farah-ai:model-switched', {
      detail: { provider, model: newModel },
    })
  );
}

async function runWithModelFallback<T>(
  creds: ResolvedByokCredentials,
  executor: (activeCreds: ResolvedByokCredentials) => Promise<T>
): Promise<{ result: T; modelUsed: string; switchedFrom?: string }> {
  const maxAttempts = 3;
  let candidates = [creds.model].filter(Boolean);
  let loadedExtraCandidates = false;
  let lastError: AiProviderError | null = null;

  for (let attemptIdx = 0; attemptIdx < maxAttempts; attemptIdx++) {
    const currentModel = candidates[attemptIdx];
    if (!currentModel) break;

    const attemptCreds: ResolvedByokCredentials = {
      ...creds,
      model: currentModel,
    };

    try {
      const result = await executor(attemptCreds);
      if (attemptIdx > 0 && currentModel !== creds.model) {
        creds.onModelAutoSwitched?.(currentModel);
        notifyAutoSwitchedModel(creds.provider, currentModel);
        return { result, modelUsed: currentModel, switchedFrom: creds.model };
      }
      return { result, modelUsed: currentModel };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      const pErr = toProviderError(err, creds.apiKey, currentModel);
      lastError = pErr;

      if (!shouldAutoRetryWithNextModel(pErr) || attemptIdx >= maxAttempts - 1) {
        throw pErr;
      }

      if (!loadedExtraCandidates) {
        loadedExtraCandidates = true;
        const expanded = await buildCandidateModelsList(creds);
        candidates = expanded;
      }

      if (attemptIdx + 1 >= candidates.length) {
        throw pErr;
      }
    }
  }

  throw (
    lastError ||
    new AiProviderError({
      message: 'تعذّر الاتصال بالنماذج المتاحة لدى المزود.',
      diagnostic: 'All fallback attempts exhausted',
    })
  );
}

export async function streamByokChat(
  creds: ResolvedByokCredentials,
  params: {
    systemInstruction: string;
    messages: ByokChatMessage[];
  },
  callbacks: {
    onDelta: (fullTextSoFar: string, chunk: string) => void;
    onModelUsed?: (model: string) => void;
    signal?: AbortSignal;
  }
): Promise<string> {
  const { result, modelUsed } = await runWithModelFallback(creds, async (activeCreds) => {
    if (activeCreds.provider === 'google_gemini') {
      const url = `${activeCreds.baseUrl}/models/${encodeURIComponent(activeCreds.model)}:streamGenerateContent?alt=sse`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': activeCreds.apiKey,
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
        throw buildProviderHttpError({
          status: res.status,
          bodyText: errBody,
          apiKey: activeCreds.apiKey,
          modelAttempted: activeCreds.model,
        });
      }

      if (!res.body) {
        throw new AiProviderError({
          message: 'لم يرد تدفق بيانات من المزود.',
          diagnostic: 'Empty response stream body',
          modelAttempted: activeCreds.model,
        });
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
    const url = `${activeCreds.baseUrl}/chat/completions`;
    const res = await fetch(url, {
      method: 'POST',
      headers: resolveOpenAiHeaders(activeCreds),
      body: JSON.stringify({
        model: activeCreds.model,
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
      throw buildProviderHttpError({
        status: res.status,
        bodyText: errBody,
        apiKey: activeCreds.apiKey,
        modelAttempted: activeCreds.model,
      });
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
  });

  callbacks.onModelUsed?.(modelUsed);
  return result;
}

async function callSingleModelText(
  activeCreds: ResolvedByokCredentials,
  params: {
    systemInstruction: string;
    messages: ByokChatMessage[];
    maxTokens?: number;
  },
  signal?: AbortSignal
): Promise<string> {
  if (activeCreds.provider === 'google_gemini') {
    const url = `${activeCreds.baseUrl}/models/${encodeURIComponent(activeCreds.model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': activeCreds.apiKey,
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
      throw buildProviderHttpError({
        status: res.status,
        bodyText: errBody,
        apiKey: activeCreds.apiKey,
        modelAttempted: activeCreds.model,
      });
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || '';
  }

  const url = `${activeCreds.baseUrl}/chat/completions`;
  const res = await fetch(url, {
    method: 'POST',
    headers: resolveOpenAiHeaders(activeCreds),
    body: JSON.stringify({
      model: activeCreds.model,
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
    throw buildProviderHttpError({
      status: res.status,
      bodyText: errBody,
      apiKey: activeCreds.apiKey,
      modelAttempted: activeCreds.model,
    });
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return stripReasoningTags(json.choices?.[0]?.message?.content || '');
}

export async function callByokText(
  creds: ResolvedByokCredentials,
  params: {
    systemInstruction: string;
    messages: ByokChatMessage[];
    maxTokens?: number;
    onModelUsed?: (model: string) => void;
  },
  signal?: AbortSignal
): Promise<string> {
  const { result, modelUsed } = await runWithModelFallback(creds, (activeCreds) =>
    callSingleModelText(activeCreds, params, signal)
  );
  params.onModelUsed?.(modelUsed);
  return result;
}

export async function callByokJson<T>(
  creds: ResolvedByokCredentials,
  params: {
    systemInstruction: string;
    userPrompt: string;
    jsonSchemaHint: string;
    imageBase64?: string;
    imageMimeType?: string;
    onModelUsed?: (model: string) => void;
  },
  signal?: AbortSignal
): Promise<T> {
  const fullSystem = `${params.systemInstruction}\n\nأعد النتيجة بصيغة JSON صالحة فقط دون أي نص إضافي قبل أو بعد الكائن.\nالمخطط المطلوب:\n${params.jsonSchemaHint}`;
  const cleanImageB64 = params.imageBase64?.trim();
  const safeImageMime = params.imageMimeType?.trim() || 'image/jpeg';

  const { result, modelUsed } = await runWithModelFallback(creds, async (activeCreds) => {
    if (activeCreds.provider === 'google_gemini') {
      const url = `${activeCreds.baseUrl}/models/${encodeURIComponent(activeCreds.model)}:generateContent`;
      const parts: Array<Record<string, unknown>> = [];
      if (cleanImageB64) {
        parts.push({
          inlineData: {
            mimeType: safeImageMime,
            data: cleanImageB64,
          },
        });
      }
      parts.push({ text: params.userPrompt });

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': activeCreds.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: fullSystem }] },
          contents: [{ role: 'user', parts }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
        signal,
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw buildProviderHttpError({
          status: res.status,
          bodyText: errBody,
          apiKey: activeCreds.apiKey,
          modelAttempted: activeCreds.model,
        });
      }

      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const txt = json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '{}';
      return extractJsonFromText<T>(txt);
    }

    const url = `${activeCreds.baseUrl}/chat/completions`;
    const userContent = cleanImageB64
      ? [
          { type: 'text', text: params.userPrompt },
          {
            type: 'image_url',
            image_url: { url: `data:${safeImageMime};base64,${cleanImageB64}` },
          },
        ]
      : params.userPrompt;

    const sendOpenAiJson = async (useResponseFormat: boolean) =>
      fetch(url, {
        method: 'POST',
        headers: resolveOpenAiHeaders(activeCreds),
        body: JSON.stringify({
          model: activeCreds.model,
          ...(useResponseFormat ? { response_format: { type: 'json_object' } } : {}),
          messages: [
            { role: 'system', content: fullSystem },
            { role: 'user', content: userContent },
          ],
        }),
        signal,
      });

    let res = await sendOpenAiJson(activeCreds.provider === 'groq');
    if (!res.ok && activeCreds.provider === 'groq' && res.status === 400) {
      res = await sendOpenAiJson(false);
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw buildProviderHttpError({
        status: res.status,
        bodyText: errBody,
        apiKey: activeCreds.apiKey,
        modelAttempted: activeCreds.model,
      });
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const txt = json.choices?.[0]?.message?.content || '{}';
    return extractJsonFromText<T>(txt);
  });

  params.onModelUsed?.(modelUsed);
  return result;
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
    const { result } = await runWithModelFallback(creds, async (activeCreds) => {
      const url = `${activeCreds.baseUrl}/models/${encodeURIComponent(activeCreds.model)}:generateContent`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': activeCreds.apiKey,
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
        throw buildProviderHttpError({
          status: res.status,
          bodyText: errBody,
          apiKey: activeCreds.apiKey,
          modelAttempted: activeCreds.model,
        });
      }
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      return (
        json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || ''
      );
    });
    return result;
  }

  if (creds.provider === 'groq') {
    const groqModels = getCachedDynamicModels('groq');
    void groqModels;
    const binary = atob(params.audioBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: params.mimeType || 'audio/webm' });
    const ext = params.mimeType.includes('mp4')
      ? 'm4a'
      : params.mimeType.includes('ogg')
        ? 'ogg'
        : 'webm';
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
      throw buildProviderHttpError({
        status: res.status,
        bodyText: errBody,
        apiKey: creds.apiKey,
      });
    }
    const json = (await res.json()) as { text?: string };
    return (json.text || '').trim();
  }

  throw new Error(
    'هذا المزود لا يدعم تفريغ الصوت الاحتياطي؛ يعمل التعرّف الصوتي المباشر للجهاز أو الكتابة.'
  );
}

export interface CloudTtsPayload {
  audioBase64: string;
  mimeType: string;
  modelUsed: string;
}

export async function callByokGeminiTts(
  creds: ResolvedByokCredentials,
  text: string,
  signal?: AbortSignal
): Promise<CloudTtsPayload | null> {
  if (creds.provider !== 'google_gemini') {
    return null;
  }

  let ttsModels = sortGeminiTtsModels(getCachedGeminiTtsModels());
  if (ttsModels.length === 0) {
    await fetchAvailableModels({
      provider: 'google_gemini',
      apiKey: creds.apiKey,
      customBaseUrl: creds.baseUrl,
      signal,
    }).catch(() => undefined);
    ttsModels = sortGeminiTtsModels(getCachedGeminiTtsModels());
  }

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
      const parts = json.candidates?.[0]?.content?.parts ?? [];
      const inline = parts.find((p) => Boolean(p?.inlineData?.data))?.inlineData;
      if (inline?.data) {
        return {
          audioBase64: inline.data,
          mimeType: inline.mimeType || 'audio/L16;codec=pcm;rate=24000',
          modelUsed: ttsModel,
        };
      }
    } catch {
      // Fall back gracefully to next TTS model or device TTS
    }
  }
  return null;
}

export interface ConnectionTestResult {
  ok: boolean;
  modelUsed?: string;
  switchedFrom?: string;
  latencyMs?: number;
  error?: string;
  diagnostic?: string;
}

export async function testByokConnection(params: {
  provider: AiProviderId;
  model: string;
  apiKey: string;
  customBaseUrl?: string;
  onModelAutoSwitched?: (newModel: string) => void;
}): Promise<ConnectionTestResult> {
  const started = performance.now();
  try {
    if (params.provider === 'app_server') {
      const res = await fetch('/api/health');
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; aiReady?: boolean };
      if (!res.ok || !data.ok) {
        return {
          ok: false,
          error: 'تعذر الوصول إلى خادم التطبيق الافتراضي.',
          diagnostic: `HTTP ${res.status} · /api/health unavailable`,
        };
      }
      if (!data.aiReady) {
        return {
          ok: false,
          error:
            'الخادم متصل، لكن مفتاح GEMINI_API_KEY غير مضبوط على الخادم. أدخل مفتاحك المجاني هنا.',
          diagnostic: 'HTTP 200 · Server aiReady=false',
        };
      }
      return {
        ok: true,
        modelUsed: 'خادم التطبيق',
        latencyMs: Math.round(performance.now() - started),
      };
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

    let modelToTest = params.model.trim();
    if (!modelToTest) {
      const cached = getCachedDynamicModels(params.provider);
      if (cached.length > 0) {
        modelToTest = cached[0].id;
      } else {
        const fetched = await fetchAvailableModels({
          provider: params.provider,
          apiKey: cleanKey,
          customBaseUrl: baseUrl,
        });
        if (!fetched.ok) {
          return {
            ok: false,
            error: fetched.error || 'تعذر جلب قائمة النماذج من المزود.',
            diagnostic: fetched.diagnostic,
          };
        }
        modelToTest = fetched.models[0]?.id || '';
      }
    }

    if (!modelToTest) {
      return {
        ok: false,
        error: 'لم يُعثر على نموذج لاختباره. اضغط «تحديث القائمة» أو اكتب اسم النموذج.',
      };
    }

    const creds: ResolvedByokCredentials = {
      provider: params.provider,
      model: modelToTest,
      apiKey: cleanKey,
      baseUrl,
      onModelAutoSwitched: params.onModelAutoSwitched,
    };

    const { result, modelUsed, switchedFrom } = await runWithModelFallback(creds, (active) =>
      callSingleModelText(active, {
        systemInstruction: 'أجب بكلمة واحدة فقط بالعربية.',
        messages: [{ role: 'user', content: 'قل: جاهز' }],
        maxTokens: 24,
      })
    );

    if (!result) {
      return {
        ok: false,
        error: 'استجاب المزود بدون نص. تحقّق من اسم النموذج.',
        diagnostic: `HTTP 200 · Empty completion from ${modelUsed}`,
      };
    }

    return {
      ok: true,
      modelUsed,
      switchedFrom,
      latencyMs: Math.round(performance.now() - started),
    };
  } catch (err) {
    const pErr = toProviderError(err, params.apiKey, params.model);
    return {
      ok: false,
      error: pErr.message,
      diagnostic: pErr.diagnostic,
    };
  }
}
