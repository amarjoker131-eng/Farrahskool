import type { AiModelOption, AiProviderId } from '../types/curriculum';

export interface AiProviderCatalogEntry {
  id: AiProviderId;
  name: string;
  subtitle: string;
  requiresKey: boolean;
  keyPlaceholder: string;
  keyHint: string;
  defaultBaseUrl: string;
}

export const AI_PROVIDER_CATALOG: AiProviderCatalogEntry[] = [
  {
    id: 'app_server',
    name: 'الخادم الافتراضي للتطبيق',
    subtitle: 'يعمل مباشرة دون إدخال مفتاح عند الاتصال بخادم التطبيق أو الوسيط السحابي.',
    requiresKey: false,
    keyPlaceholder: '',
    keyHint: 'لا يحتاج لمفتاح شخصي من المستخدم.',
    defaultBaseUrl: '',
  },
  {
    id: 'google_gemini',
    name: 'Google Gemini (مجاني)',
    subtitle: 'مفتاح مجاني من Google AI Studio — يجلب قائمة النماذج المتاحة لحسابك تلقائياً.',
    requiresKey: true,
    keyPlaceholder: 'AIza... أو AQ....',
    keyHint: 'احصل على مفتاح مجاني من aistudio.google.com ثم الصقه هنا (تُقبل مفاتيح AIza وAQ دون قيود).',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  },
  {
    id: 'groq',
    name: 'Groq Cloud (مجاني وسريع)',
    subtitle: 'خطة مجانية بدون بطاقة بنكية — استجابة فائقة السرعة وممتاز باللغة العربية.',
    requiresKey: true,
    keyPlaceholder: 'gsk_...',
    keyHint: 'احصل على مفتاح مجاني من console.groq.com/keys ثم الصقه هنا.',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (نماذج مجانية)',
    subtitle: 'يجمع عدة نماذج مجانية تنتهي بـ :free دون رسوم.',
    requiresKey: true,
    keyPlaceholder: 'sk-or-v1-...',
    keyHint: 'احصل على مفتاح مجاني من openrouter.ai/keys واختر أي نموذج متاح.',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
  },
  {
    id: 'custom_openai',
    name: 'مزود مخصص (متوافق مع OpenAI)',
    subtitle: 'لأي مزود يدعم مسار /chat/completions عبر HTTPS.',
    requiresKey: true,
    keyPlaceholder: 'sk-...',
    keyHint: 'أدخل رابط HTTPS الأساسي (مثلاً https://api.example.com/v1) وسيتم جلب النماذج أو إدخالها يدوياً.',
    defaultBaseUrl: '',
  },
];

export function getProviderCatalogEntry(provider: AiProviderId): AiProviderCatalogEntry {
  return AI_PROVIDER_CATALOG.find((p) => p.id === provider) ?? AI_PROVIDER_CATALOG[0];
}

export function validateCustomBaseUrl(rawUrl: string): { ok: boolean; url?: string; error?: string } {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { ok: false, error: 'يرجى إدخال رابط المزود الأساسي.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'صيغة الرابط غير صالحة. يجب أن يبدأ بـ https://' };
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalDev = host === 'localhost' || host === '127.0.0.1' || host === '10.0.2.2';
  if (parsed.protocol !== 'https:' && !(isLocalDev && parsed.protocol === 'http:')) {
    return { ok: false, error: 'يجب أن يستخدم رابط المزود تشفير HTTPS الآمن.' };
  }

  // Block link-local / cloud metadata / private IPv4 ranges except explicit local dev
  if (
    host === '169.254.169.254' ||
    host === '0.0.0.0' ||
    (/^10\./.test(host) && host !== '10.0.2.2') ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return { ok: false, error: 'هذا العنوان غير مسموح به لأسباب أمان الشبكة.' };
  }

  return { ok: true, url: trimmed };
}

export function maskApiKey(key: string): string {
  const clean = key.trim();
  if (!clean) return '';
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••••${clean.slice(-4)}`;
}

// ============================================================================
// Dynamic Provider Models Cache (Non-sensitive public model metadata only)
// ============================================================================
const DYNAMIC_MODELS_CACHE_KEY = 'farah-dynamic-models-v1';
const DYNAMIC_TTS_MODELS_CACHE_KEY = 'farah-dynamic-gemini-tts-v1';

export function getCachedDynamicModels(provider: AiProviderId): AiModelOption[] {
  if (provider === 'app_server') return [];
  try {
    const raw = localStorage.getItem(DYNAMIC_MODELS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, AiModelOption[]>;
    const list = parsed?.[provider];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function setCachedDynamicModels(provider: AiProviderId, models: AiModelOption[]): void {
  if (provider === 'app_server') return;
  try {
    const raw = localStorage.getItem(DYNAMIC_MODELS_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, AiModelOption[]>) : {};
    parsed[provider] = models;
    localStorage.setItem(DYNAMIC_MODELS_CACHE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota issues
  }
}

export function getCachedGeminiTtsModels(): string[] {
  try {
    const raw = localStorage.getItem(DYNAMIC_TTS_MODELS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function setCachedGeminiTtsModels(models: string[]): void {
  try {
    localStorage.setItem(DYNAMIC_TTS_MODELS_CACHE_KEY, JSON.stringify(models));
  } catch {
    // Ignore
  }
}

export function clearCachedDynamicModels(provider?: AiProviderId): void {
  try {
    if (!provider) {
      localStorage.removeItem(DYNAMIC_MODELS_CACHE_KEY);
      localStorage.removeItem(DYNAMIC_TTS_MODELS_CACHE_KEY);
      return;
    }
    const raw = localStorage.getItem(DYNAMIC_MODELS_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, AiModelOption[]>;
    delete parsed[provider];
    localStorage.setItem(DYNAMIC_MODELS_CACHE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore
  }
}

// ============================================================================
// Encrypted On-Device API Key Vault (WebCrypto AES-GCM + IndexedDB wrapping key)
// Keeps the plaintext API key strictly out of plain localStorage / Zustand state
// ============================================================================
const ENC_KEY_STORAGE = 'farah-byok-enc-v1';
const IDB_NAME = 'farah-keyvault-db';
const IDB_STORE = 'keys';
const IDB_WRAP_KEY_ID = 'aes-wrap-v1';

let inMemoryApiKey = '';
let hydratedPromise: Promise<string> | null = null;
const vaultListeners = new Set<(hasKey: boolean) => void>();

function notifyVaultListeners() {
  const has = Boolean(inMemoryApiKey.trim());
  vaultListeners.forEach((fn) => fn(has));
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function openKeyIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function getOrCreateDeviceCryptoKey(): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const db = await openKeyIdb();
  if (!db) return null;

  const existing = await new Promise<CryptoKey | null>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_WRAP_KEY_ID);
      req.onsuccess = () => resolve((req.result as CryptoKey | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  if (existing) {
    db.close();
    return existing;
  }

  try {
    const generated = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false, // Non-extractable hardware/WebView key handle
      ['encrypt', 'decrypt']
    );
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(generated, IDB_WRAP_KEY_ID);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    db.close();
    return generated;
  } catch {
    db.close();
    return null;
  }
}

let vaultHydrationAttempted = false;
let vaultDecryptFailed = false;

export async function hydrateUserApiKey(): Promise<string> {
  if (inMemoryApiKey) {
    vaultHydrationAttempted = true;
    vaultDecryptFailed = false;
    return inMemoryApiKey;
  }
  if (hydratedPromise) return hydratedPromise;

  hydratedPromise = (async () => {
    try {
      const raw = localStorage.getItem(ENC_KEY_STORAGE);
      if (!raw) {
        vaultHydrationAttempted = true;
        vaultDecryptFailed = false;
        return '';
      }
      const parsed = JSON.parse(raw) as { v?: number; iv?: string; ct?: string };
      if (parsed.v === 1 && parsed.iv && parsed.ct) {
        const aesKey = await getOrCreateDeviceCryptoKey();
        if (!aesKey) {
          vaultHydrationAttempted = true;
          vaultDecryptFailed = true;
          return '';
        }
        const iv = base64ToBytes(parsed.iv);
        const ct = base64ToBytes(parsed.ct);
        const plainBuf = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: new Uint8Array(iv) },
          aesKey,
          new Uint8Array(ct)
        );
        const decoded = new TextDecoder().decode(plainBuf).trim();
        inMemoryApiKey = decoded;
        vaultHydrationAttempted = true;
        vaultDecryptFailed = !decoded;
        notifyVaultListeners();
        return decoded;
      }
      vaultHydrationAttempted = true;
      vaultDecryptFailed = true;
      return '';
    } catch {
      vaultHydrationAttempted = true;
      vaultDecryptFailed = true;
      return '';
    } finally {
      hydratedPromise = null;
    }
  })();

  return hydratedPromise;
}

export function getActiveApiKeySync(): string {
  return inMemoryApiKey;
}

export function hasStoredOrMemoryApiKey(): boolean {
  if (inMemoryApiKey.trim()) return true;
  if (vaultHydrationAttempted && vaultDecryptFailed) return false;
  try {
    return Boolean(localStorage.getItem(ENC_KEY_STORAGE));
  } catch {
    return false;
  }
}

export async function saveUserApiKey(
  rawKey: string,
  persistOnDevice: boolean
): Promise<{ savedToDisk: boolean }> {
  const clean = rawKey.trim();
  inMemoryApiKey = clean;

  if (!clean) {
    clearUserApiKey();
    return { savedToDisk: false };
  }

  if (!persistOnDevice) {
    try {
      localStorage.removeItem(ENC_KEY_STORAGE);
    } catch {
      // Ignore
    }
    notifyVaultListeners();
    return { savedToDisk: false };
  }

  try {
    const aesKey = await getOrCreateDeviceCryptoKey();
    if (aesKey && typeof crypto !== 'undefined' && crypto.subtle) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encoded = new TextEncoder().encode(clean);
      const cipherBuf = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        aesKey,
        encoded
      );
      localStorage.setItem(
        ENC_KEY_STORAGE,
        JSON.stringify({
          v: 1,
          iv: bytesToBase64(iv),
          ct: bytesToBase64(new Uint8Array(cipherBuf)),
        })
      );
      notifyVaultListeners();
      return { savedToDisk: true };
    }
  } catch {
    // Keep strictly in memory if WebCrypto encrypted vault is unavailable
  }

  notifyVaultListeners();
  return { savedToDisk: false };
}

export function clearUserApiKey(): void {
  inMemoryApiKey = '';
  try {
    localStorage.removeItem(ENC_KEY_STORAGE);
  } catch {
    // Ignore
  }
  notifyVaultListeners();
}

export function subscribeApiKeyVault(listener: (hasKey: boolean) => void): () => void {
  vaultListeners.add(listener);
  listener(hasStoredOrMemoryApiKey());
  return () => {
    vaultListeners.delete(listener);
  };
}
