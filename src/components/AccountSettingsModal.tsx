import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  BotOff,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Globe,
  GraduationCap,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Mic,
  Moon,
  Pencil,
  Play,
  RefreshCw,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  Type as TypeIcon,
  UserCheck,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  curriculumLevels,
  curriculumStreams,
  getLevelLabel,
  getStreamLabel,
} from '../data/curriculumCatalog';
import {
  AI_PROVIDER_CATALOG,
  clearUserApiKey,
  getActiveApiKeySync,
  getCachedDynamicModels,
  getProviderCatalogEntry,
  hydrateUserApiKey,
  maskApiKey,
  saveUserApiKey,
  validateCustomBaseUrl,
} from '../services/aiKeyVault';
import {
  AIOrchestrator,
  NO_ONLINE_RESPONDER_MESSAGE,
  useAiOrchestrator,
} from '../services/AIOrchestrator';
import { fetchAvailableModels, testConfiguredAiConnection } from '../services/aiService';
import { type UnifiedVoiceInfo, voiceService } from '../services/voiceService';
import {
  type FontScale,
  useAiConfig,
  useAppStore,
  useAssistantPrefs,
  useVoicePrefs,
} from '../store/useAppStore';
import type {
  AiModelOption,
  AiProviderId,
  AiResponderMode,
  EducationLevel,
  HighSchoolStream,
  StudentProfile,
  VoiceEncouragementMode,
} from '../types/curriculum';
import { listAllManagedLessons, useLessonRepoRevision } from '../services/lessonRepository';
import { ContentManagerModal } from './ContentManagerModal';
import { PWAInstallButton } from './PWAInstallButton';

const FONT_SCALES: Array<{ scale: FontScale; label: string }> = [
  { scale: 0.95, label: 'صغير' },
  { scale: 1, label: 'عادي' },
  { scale: 1.12, label: 'كبير' },
  { scale: 1.24, label: 'أكبر' },
];

interface AccountSettingsModalProps {
  isOpen: boolean;
  activeProfile: StudentProfile;
  initialFocusSection?: 'ai_api' | 'content' | null;
  onClose: () => void;
  onSwitchDone: () => void;
  onCreateNewAccount: () => void;
  onEditFullProfile: () => void;
  onManageAccounts: () => void;
}

export const AccountSettingsModal: React.FC<AccountSettingsModalProps> = ({
  isOpen,
  activeProfile,
  initialFocusSection = null,
  onClose,
  onSwitchDone,
  onCreateNewAccount,
  onEditFullProfile,
  onManageAccounts,
}) => {
  const {
    profiles,
    switchProfile,
    updateProfile,
    darkMode,
    toggleDarkMode,
    fontScale,
    setFontScale,
    splashSoundEnabled,
    toggleSplashSound,
    updateVoicePrefs,
    updateAssistantPrefs,
    updateAiConfig,
    assistantUsageToday,
    clearAllFarahChats,
  } = useAppStore();
  const voicePrefs = useVoicePrefs();
  const assistantPrefs = useAssistantPrefs();
  const aiConfig = useAiConfig();
  const orchestrator = useAiOrchestrator();
  const repoRev = useLessonRepoRevision();
  const aiSectionRef = useRef<HTMLElement | null>(null);
  const contentSectionRef = useRef<HTMLElement | null>(null);
  const [showContentManager, setShowContentManager] = useState(false);

  const [level, setLevel] = useState<EducationLevel>(activeProfile.level);
  const [grade, setGrade] = useState<number>(activeProfile.grade);
  const [stream, setStream] = useState<HighSchoolStream>(activeProfile.stream ?? 'se');
  const [levelSavedToast, setLevelSavedToast] = useState(false);
  const [arabicVoices, setArabicVoices] = useState<UnifiedVoiceInfo[]>([]);
  const [voicesChecked, setVoicesChecked] = useState(false);
  const [hasArabicSupport, setHasArabicSupport] = useState(true);
  const [recheckingVoice, setRecheckingVoice] = useState(false);
  const [chatsClearedToast, setChatsClearedToast] = useState(false);

  // BYOK AI Provider & API Key state
  const [aiProviderDraft, setAiProviderDraft] = useState<AiProviderId>(aiConfig.provider);
  const [aiModelDraft, setAiModelDraft] = useState(aiConfig.model);
  const [customBaseUrlDraft, setCustomBaseUrlDraft] = useState(aiConfig.customBaseUrl);
  const [persistKeyDraft, setPersistKeyDraft] = useState(aiConfig.persistKeyOnDevice);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [savedMaskedKey, setSavedMaskedKey] = useState('');
  const [showKeyText, setShowKeyText] = useState(false);
  const [dynamicModels, setDynamicModels] = useState<AiModelOption[]>(() =>
    getCachedDynamicModels(aiConfig.provider)
  );
  const [fetchingModels, setFetchingModels] = useState(false);
  const [manualModelMode, setManualModelMode] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [copiedDiagnostic, setCopiedDiagnostic] = useState(false);
  const [aiStatusFeedback, setAiStatusFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    diagnostic?: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen || !initialFocusSection) return;
    const t = window.setTimeout(() => {
      if (initialFocusSection === 'ai_api') {
        aiSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (initialFocusSection === 'content') {
        contentSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 120);
    return () => window.clearTimeout(t);
  }, [isOpen, initialFocusSection]);

  const loadModelsForProvider = useCallback(
    async (params: {
      provider: AiProviderId;
      apiKey: string;
      customBaseUrl?: string;
      currentModel?: string;
      syncToStoreIfSameProvider?: boolean;
    }): Promise<AiModelOption[]> => {
      if (params.provider === 'app_server') {
        setDynamicModels([]);
        return [];
      }

      const keyToUse = params.apiKey.trim();
      if (!keyToUse && params.provider !== 'openrouter') {
        const cached = getCachedDynamicModels(params.provider);
        setDynamicModels(cached);
        return cached;
      }

      setFetchingModels(true);
      try {
        const res = await fetchAvailableModels({
          provider: params.provider,
          apiKey: keyToUse,
          customBaseUrl: params.customBaseUrl,
        });

        if (res.ok) {
          setDynamicModels(res.models);
          if (res.models.length > 0) {
            const desired = (params.currentModel || '').trim();
            const stillValid = desired && res.models.some((m) => m.id === desired);
            const chosen = stillValid ? desired : res.models[0].id;
            setAiModelDraft(chosen);
            setManualModelMode(false);
            if (params.syncToStoreIfSameProvider && chosen !== aiConfig.model) {
              updateAiConfig({ model: chosen });
            }
          }
          return res.models;
        }

        const cached = getCachedDynamicModels(params.provider);
        setDynamicModels(cached);
        if (res.error) {
          setAiStatusFeedback({
            type: 'error',
            text: res.error,
            diagnostic: res.diagnostic,
          });
        }
        return cached;
      } finally {
        setFetchingModels(false);
      }
    },
    [aiConfig.model, updateAiConfig]
  );

  // Suppress floating Farah button while AccountSettingsModal is open
  useEffect(() => {
    if (!isOpen) return;
    window.dispatchEvent(new CustomEvent('farah-fab:suppress', { detail: true }));
    return () => {
      window.dispatchEvent(new CustomEvent('farah-fab:suppress', { detail: false }));
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setLevel(activeProfile.level);
      setGrade(activeProfile.grade);
      setStream(activeProfile.stream ?? 'se');
      setLevelSavedToast(false);

      setAiProviderDraft(aiConfig.provider);
      setAiModelDraft(aiConfig.model);
      setCustomBaseUrlDraft(aiConfig.customBaseUrl);
      setPersistKeyDraft(aiConfig.persistKeyOnDevice);
      setApiKeyDraft('');
      setShowKeyText(false);
      setManualModelMode(false);
      setCopiedDiagnostic(false);
      setAiStatusFeedback(null);
      setDynamicModels(getCachedDynamicModels(aiConfig.provider));

      let active = true;
      void hydrateUserApiKey().then((loaded) => {
        if (!active) return;
        const current = loaded || getActiveApiKeySync();
        setSavedMaskedKey(current ? maskApiKey(current) : '');

        if (aiConfig.provider !== 'app_server' && (current || aiConfig.provider === 'openrouter')) {
          void loadModelsForProvider({
            provider: aiConfig.provider,
            apiKey: current,
            customBaseUrl: aiConfig.customBaseUrl,
            currentModel: aiConfig.model,
            syncToStoreIfSameProvider: true,
          });
        }
      });

      void voiceService.checkArabicVoiceAvailable(false).then((ok) => {
        if (!active) return;
        setHasArabicSupport(ok);
        setArabicVoices(voiceService.getArabicVoices());
        setVoicesChecked(true);
      });
      const unsub = voiceService.subscribeToVoicesChanged(() => {
        if (!active) return;
        setArabicVoices(voiceService.getArabicVoices());
        setHasArabicSupport(voiceService.hasArabicVoice());
        setVoicesChecked(true);
      });
      return () => {
        active = false;
        unsub();
      };
    }
  }, [
    isOpen,
    activeProfile,
    aiConfig.provider,
    aiConfig.model,
    aiConfig.customBaseUrl,
    aiConfig.persistKeyOnDevice,
    loadModelsForProvider,
  ]);

  if (!isOpen) return null;

  const levelMeta = curriculumLevels.find((l) => l.id === level) ?? curriculumLevels[0];
  const availableStreams = curriculumStreams.filter((s) => s.grades.includes(grade));

  const hasAcademicChanges =
    level !== activeProfile.level ||
    grade !== activeProfile.grade ||
    (level === 'high' && stream !== (activeProfile.stream ?? 'se'));

  const handleLevelChange = (nextLevel: EducationLevel) => {
    setLevel(nextLevel);
    setLevelSavedToast(false);
    const meta = curriculumLevels.find((l) => l.id === nextLevel);
    const defaultGrade = meta?.grades[meta.grades.length - 1]?.grade ?? 1;
    setGrade(defaultGrade);
    if (nextLevel === 'high') {
      const valid = curriculumStreams.filter((s) => s.grades.includes(defaultGrade));
      if (valid.length > 0 && !valid.some((v) => v.id === stream)) {
        setStream(valid[0].id);
      }
    }
  };

  const handleGradeChange = (nextGrade: number) => {
    setGrade(nextGrade);
    setLevelSavedToast(false);
    if (level === 'high') {
      const valid = curriculumStreams.filter((s) => s.grades.includes(nextGrade));
      if (valid.length > 0 && !valid.some((v) => v.id === stream)) {
        setStream(valid[0].id);
      }
    }
  };

  const handleSaveAcademicLevel = () => {
    updateProfile(activeProfile.id, {
      level,
      grade,
      stream: level === 'high' ? stream : undefined,
    });
    setLevelSavedToast(true);
    onSwitchDone();
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="إعدادات الحساب والمستوى الدراسي"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-xl max-h-[90dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={activeProfile.avatar}
              alt={activeProfile.name}
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                {activeProfile.name}
              </h2>
              <p className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold truncate">
                {getLevelLabel(activeProfile.level, activeProfile.grade)}
                {activeProfile.stream ? ` · ${getStreamLabel(activeProfile.stream)}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditFullProfile();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[38px]"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>تعديل البيانات</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق إعدادات الحساب"
              className="p-2 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-rose-100 hover:text-rose-700 min-h-[38px] min-w-[38px] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* 1. Account Actions: Switch Account & Create New Account */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
                <Users className="w-4 h-4 text-emerald-600" />
                <span>تغيير الحساب أو إنشاء حساب جديد</span>
              </h3>
              {profiles.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onManageAccounts();
                  }}
                  className="text-xs font-bold text-slate-500 hover:text-emerald-600 dark:text-slate-400"
                >
                  إدارة الحسابات
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {profiles.map((p) => {
                const isCurrent = p.id === activeProfile.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      if (!isCurrent) {
                        switchProfile(p.id);
                        onSwitchDone();
                      }
                      onClose();
                    }}
                    className={`flex items-center justify-between gap-2.5 p-3 rounded-2xl border text-right transition-colors min-h-[56px] ${
                      isCurrent
                        ? 'border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/50'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 hover:border-emerald-400'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={p.avatar}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {p.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {getLevelLabel(p.level, p.grade)}
                          {p.stream ? ` · ${getStreamLabel(p.stream)}` : ''}
                        </p>
                      </div>
                    </div>
                    {isCurrent && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-[10px] font-extrabold shrink-0">
                        <UserCheck className="w-3 h-3" />
                        نشط
                      </span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onCreateNewAccount();
                }}
                className="flex items-center justify-center gap-2 p-3 rounded-2xl border-2 border-dashed border-emerald-400 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300 text-sm font-extrabold hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors min-h-[56px]"
              >
                <UserPlus className="w-4 h-4" />
                <span>إنشاء حساب جديد</span>
              </button>
            </div>
          </section>

          {/* 2. Quick Educational Level / Grade / Stream Switcher */}
          <section className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
                <GraduationCap className="w-4 h-4 text-sky-600" />
                <span>تغيير المستوى الدراسي</span>
              </h3>
              {levelSavedToast && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                  <Check className="w-3.5 h-3.5" />
                  تم تحديث المستوى
                </span>
              )}
            </div>

            {/* Level */}
            <div className="grid grid-cols-3 gap-2">
              {curriculumLevels.map((lvl) => {
                const active = level === lvl.id;
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => handleLevelChange(lvl.id)}
                    className={`px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold transition-colors min-h-[42px] ${
                      active
                        ? 'border-sky-600 bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-200'
                        : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {lvl.label}
                  </button>
                );
              })}
            </div>

            {/* Grade */}
            <div className="flex flex-wrap gap-2">
              {levelMeta.grades.map((g) => {
                const active = grade === g.grade;
                return (
                  <button
                    key={g.grade}
                    type="button"
                    onClick={() => handleGradeChange(g.grade)}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold transition-colors min-h-[38px] ${
                      active
                        ? 'bg-sky-600 border-sky-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-sky-400'
                    }`}
                  >
                    {g.label}
                  </button>
                );
              })}
            </div>

            {/* Stream for High School */}
            {level === 'high' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {availableStreams.map((st) => {
                  const active = stream === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setStream(st.id);
                        setLevelSavedToast(false);
                      }}
                      className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-bold text-right transition-colors min-h-[40px] ${
                        active
                          ? 'border-sky-600 bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-200'
                          : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span>{st.label}</span>
                      {active && <Check className="w-3.5 h-3.5 text-sky-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              disabled={!hasAcademicChanges}
              onClick={handleSaveAcademicLevel}
              className="w-full py-2.5 px-4 rounded-xl bg-sky-600 text-white text-xs sm:text-sm font-extrabold hover:bg-sky-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors min-h-[42px]"
            >
              تطبيق المستوى الدراسي الجديد
            </button>
          </section>

          {/* 3. Personalized Voice Encouragement Settings */}
          <section className="space-y-3.5 pt-4 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
                <Mic className="w-4 h-4 text-emerald-600" />
                <span>التشجيع الصوتي الشخصي (فرح)</span>
              </h3>

              <button
                type="button"
                onClick={() => updateVoicePrefs({ enabled: !voicePrefs.enabled })}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors min-h-[34px] ${
                  voicePrefs.enabled
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {voicePrefs.enabled ? 'مفعّل' : 'متوقف'}
              </button>
            </div>

            {voicesChecked && (!hasArabicSupport || arabicVoices.length === 0) && !voicePrefs.cloudTtsEnabled && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-2 flex-1">
                  <p className="font-bold leading-relaxed">
                    لتسمع التشجيع الصوتي، ثبّت اللغة العربية في محرك Google لتحويل النص إلى كلام
                  </p>
                  <p className="opacity-90 leading-relaxed">
                    إعدادات النظام ← اللغة والإدخال ← تحويل النص إلى كلام. ستظهر فقاعة فرح مع رنة تشجيعية دائماً حتى دون صوت عربي.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    {voiceService.isNativePlatform() && (
                      <button
                        type="button"
                        onClick={() => void voiceService.openDeviceTtsSettings()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] min-h-[32px]"
                      >
                        <Settings className="w-3.5 h-3.5" />
                        <span>فتح إعدادات النطق</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={recheckingVoice}
                      onClick={() => {
                        setRecheckingVoice(true);
                        void voiceService.checkArabicVoiceAvailable(true).then((ok) => {
                          setHasArabicSupport(ok);
                          setArabicVoices(voiceService.getArabicVoices());
                          setRecheckingVoice(false);
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-400 dark:border-amber-700 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 font-bold text-[11px] min-h-[32px]"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${recheckingVoice ? 'animate-spin' : ''}`} />
                      <span>تحقق مجدداً</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {voicePrefs.enabled && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-3.5">
                {/* Mode by Level + Quick Test */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        {
                          id: 'auto',
                          label: activeProfile.level === 'high' ? 'تلقائي (معتدل للثانوي)' : 'تلقائي (شامل)',
                        },
                        { id: 'full', label: 'تشجيع دائم' },
                        { id: 'moderate', label: 'للإنجازات فقط' },
                      ] as Array<{ id: VoiceEncouragementMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateVoicePrefs({ mode: m.id })}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors min-h-[32px] ${
                          voicePrefs.mode === m.id
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={!orchestrator.localEnabled}
                    onClick={() => {
                      voiceService.unlockSpeechOnGesture();
                      void voiceService
                        .encourageStudent({
                          category: 'welcome',
                          profile: activeProfile,
                          prefs: { ...voicePrefs, enabled: true, appMuted: false },
                          fallbackSound: true,
                          maxWaitMs: 3500,
                        })
                        .then((res) => {
                          if (!res.spoken) {
                            void voiceService.checkArabicVoiceAvailable(true).then((ok) => {
                              setHasArabicSupport(ok);
                              setArabicVoices(voiceService.getArabicVoices());
                              setVoicesChecked(true);
                            });
                          }
                        });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white text-xs font-extrabold min-h-[34px] shadow-sm"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>جرّب الصوت</span>
                  </button>
                </div>

                {!orchestrator.localEnabled && (
                  <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                    التشجيع الصوتي المحلي متوقف حالياً لأن الذكاء المحلي معطّل (وضع إنترنت فقط).
                  </p>
                )}

                {/* Volume & Rate Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      <span>مستوى الصوت</span>
                      <span className="tabular-nums">{Math.round(voicePrefs.volume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={voicePrefs.volume}
                      onChange={(e) => updateVoicePrefs({ volume: Number(e.target.value) })}
                      className="w-full accent-emerald-600"
                    />
                  </label>

                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      <span>سرعة النطق</span>
                      <span className="tabular-nums">{voicePrefs.rate.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.65}
                      max={1.25}
                      step={0.05}
                      value={voicePrefs.rate}
                      onChange={(e) => updateVoicePrefs({ rate: Number(e.target.value) })}
                      className="w-full accent-emerald-600"
                    />
                  </label>
                </div>

                {/* Arabic Voice Picker when multiple Arabic voices exist */}
                {arabicVoices.length > 1 && (
                  <label className="block space-y-1">
                    <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      الصوت العربي المفضّل
                    </span>
                    <select
                      value={voicePrefs.voiceURI}
                      onChange={(e) => updateVoicePrefs({ voiceURI: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
                    >
                      <option value="">تلقائي (أفضل صوت عربي متاح)</option>
                      {arabicVoices.map((v) => (
                        <option key={v.voiceURI} value={v.voiceURI}>
                          {v.name} ({v.lang})
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {/* Extra Options: Mute, Darija, Exam Respect, Cloud TTS */}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => updateVoicePrefs({ appMuted: !voicePrefs.appMuted })}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold min-h-[34px] ${
                      voicePrefs.appMuted
                        ? 'border-rose-400 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {voicePrefs.appMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5 text-emerald-600" />}
                    <span>{voicePrefs.appMuted ? 'الوضع الصامت مفعّل' : 'الوضع الصامت: متوقف'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => updateVoicePrefs({ darijaEnabled: !voicePrefs.darijaEnabled })}
                    className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold min-h-[34px] ${
                      voicePrefs.darijaEnabled
                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    عبارات جزائرية خفيفة: {voicePrefs.darijaEnabled ? 'نعم' : 'لا'}
                  </button>

                  <button
                    type="button"
                    onClick={() => updateVoicePrefs({ cloudTtsEnabled: !voicePrefs.cloudTtsEnabled })}
                    className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold min-h-[34px] ${
                      voicePrefs.cloudTtsEnabled
                        ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-200'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    صوت سحابي واضح (إنترنت): {voicePrefs.cloudTtsEnabled ? 'مفعّل' : 'محلي فقط'}
                  </button>

                  <button
                    type="button"
                    onClick={() => updateVoicePrefs({ allowInExamMode: !voicePrefs.allowInExamMode })}
                    className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold min-h-[34px] ${
                      voicePrefs.allowInExamMode
                        ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {voicePrefs.allowInExamMode ? 'النطق مسموح وقت الامتحان' : 'صمت أثناء الامتحان والتركيز'}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 3b. Smart Assistant Farah & Parental Controls */}
          <section className="space-y-3.5 pt-4 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
                <Bot className="w-4 h-4 text-sky-600" />
                <span>المساعد الذكي الصوتي (فرح)</span>
              </h3>

              <button
                type="button"
                onClick={() => updateAssistantPrefs({ enabled: !assistantPrefs.enabled })}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors min-h-[34px] ${
                  assistantPrefs.enabled
                    ? 'bg-sky-600 border-sky-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {assistantPrefs.enabled ? 'مفعّل' : 'متوقف'}
              </button>
            </div>

            {assistantPrefs.enabled && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-3.5">
                {/* Voice Source & Mic Toggles */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      نوع صوت فرح في المحادثة
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateAssistantPrefs({ voiceSource: 'ai' })}
                        className={`px-2.5 py-2 rounded-xl border text-[11px] font-extrabold min-h-[36px] ${
                          assistantPrefs.voiceSource === 'ai'
                            ? 'bg-sky-600 border-sky-600 text-white'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        صوت ذكي واضح
                      </button>
                      <button
                        type="button"
                        onClick={() => updateAssistantPrefs({ voiceSource: 'device' })}
                        className={`px-2.5 py-2 rounded-xl border text-[11px] font-extrabold min-h-[36px] ${
                          assistantPrefs.voiceSource === 'device'
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        صوت الجهاز
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      <span>سرعة كلام المساعد</span>
                      <span className="tabular-nums">{assistantPrefs.speechRate.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.75}
                      max={1.2}
                      step={0.05}
                      value={assistantPrefs.speechRate}
                      onChange={(e) =>
                        updateAssistantPrefs({ speechRate: Number(e.target.value) })
                      }
                      className="w-full accent-sky-600 mt-2"
                    />
                  </div>
                </div>

                {/* Privacy, Mic & Delete History */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateAssistantPrefs({ micEnabled: !assistantPrefs.micEnabled })
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold min-h-[34px] ${
                      assistantPrefs.micEnabled
                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>الميكروفون: {assistantPrefs.micEnabled ? 'مسموح' : 'معطّل'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updateAssistantPrefs({
                        shareFirstNameWithAi: !assistantPrefs.shareFirstNameWithAi,
                      })
                    }
                    className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold min-h-[34px] ${
                      assistantPrefs.shareFirstNameWithAi
                        ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-200'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    مشاركة الاسم الأول فقط: {assistantPrefs.shareFirstNameWithAi ? 'نعم' : 'لا'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      clearAllFarahChats();
                      setChatsClearedToast(true);
                      window.setTimeout(() => setChatsClearedToast(false), 2500);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-[11px] font-bold min-h-[34px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{chatsClearedToast ? 'تم حذف السجل!' : 'حذف سجل المحادثات'}</span>
                  </button>
                </div>

                {/* Parental Mode */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" />
                      <div>
                        <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                          وضع الأهل (حد الاستخدام اليومي)
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          الاستخدام اليوم:{' '}
                          {assistantUsageToday?.date === new Date().toISOString().slice(0, 10)
                            ? Math.ceil(assistantUsageToday.seconds / 60)
                            : 0}{' '}
                          دقيقة
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        updateAssistantPrefs({
                          parentalModeEnabled: !assistantPrefs.parentalModeEnabled,
                        })
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border min-h-[30px] ${
                        assistantPrefs.parentalModeEnabled
                          ? 'bg-amber-600 border-amber-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {assistantPrefs.parentalModeEnabled ? 'مفعّل' : 'متوقف'}
                    </button>
                  </div>

                  {assistantPrefs.parentalModeEnabled && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-slate-500 ml-1">
                        الحد اليومي:
                      </span>
                      {[10, 15, 20, 30, 45, 60].map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() =>
                            updateAssistantPrefs({ parentalDailyMinutesLimit: mins })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border tabular-nums ${
                            assistantPrefs.parentalDailyMinutesLimit === mins
                              ? 'bg-amber-600 border-amber-600 text-white'
                              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {mins} د
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* 3c. AI Provider & Personal API Key (BYOK) */}
          <section
            id="ai-api-settings-section"
            ref={aiSectionRef}
            className="space-y-3.5 pt-4 border-t border-slate-100 dark:border-slate-800"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
                <KeyRound className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>الذكاء الاصطناعي ومفتاح API</span>
              </h3>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate max-w-[220px]" dir="auto">
                {getProviderCatalogEntry(aiConfig.provider).name}
                {aiConfig.provider !== 'app_server' && aiConfig.model ? ` · ${aiConfig.model}` : ''}
              </span>
            </div>

            {/* Single Responder & Local AI Control Card */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {orchestrator.localEnabled ? (
                    <Bot className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <BotOff className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                      تشغيل الذكاء المحلي (مصدر واحد للرد)
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      التشجيع الصوتي الجاهز، صوت الجهاز، والردود المحلية دون إنترنت
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={orchestrator.localEnabled}
                  aria-label={orchestrator.localEnabled ? 'إيقاف الذكاء المحلي' : 'تفعيل الذكاء المحلي'}
                  onClick={() => AIOrchestrator.toggleLocalAi({ showToast: true })}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
                    orchestrator.localEnabled
                      ? 'bg-emerald-600 border-emerald-600'
                      : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                      orchestrator.localEnabled ? '-translate-x-6' : '-translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* 3-Mode Responder Selector */}
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    {
                      id: 'auto' as AiResponderMode,
                      label: 'تلقائي',
                      sub: 'متصل أو محلي',
                    },
                    {
                      id: 'online_only' as AiResponderMode,
                      label: 'إنترنت فقط',
                      sub: 'إيقاف المحلي',
                    },
                    {
                      id: 'local_only' as AiResponderMode,
                      label: 'محلي فقط',
                      sub: 'دون إنترنت',
                    },
                  ] as const
                ).map((m) => {
                  const active = orchestrator.aiMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => AIOrchestrator.setAiMode(m.id, { showToast: true })}
                      className={`px-2 py-2 rounded-xl border text-center transition-colors min-h-[44px] ${
                        active
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span className="block text-xs font-extrabold">{m.label}</span>
                      <span
                        className={`block text-[10px] ${
                          active ? 'text-indigo-100' : 'text-slate-400'
                        }`}
                      >
                        {m.sub}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Active Source Live Status */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold pt-0.5">
                <span className="text-slate-500 dark:text-slate-400">المصدر النشط حالياً:</span>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border ${
                    orchestrator.activeSource === 'online'
                      ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-200'
                      : orchestrator.activeSource === 'local'
                        ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                        : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
                  }`}
                >
                  {orchestrator.activeSource === 'online' ? (
                    <>
                      <Globe className="w-3.5 h-3.5" />
                      <span>🌐 متصل (نموذج الإنترنت)</span>
                    </>
                  ) : orchestrator.activeSource === 'local' ? (
                    <>
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>📱 محلي (دون تداخل)</span>
                    </>
                  ) : (
                    <span>⚠️ لا يوجد ذكاء متصل</span>
                  )}
                </span>
              </div>

              {orchestrator.activeSource === 'none' && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 px-3 py-2 text-[11px] font-bold text-amber-900 dark:text-amber-100">
                  {NO_ONLINE_RESPONDER_MESSAGE} — يمكنك إضافة مفتاحك أدناه أو تفعيل المحلي.
                </div>
              )}
            </div>

            {(() => {
              const selectedCatalog = getProviderCatalogEntry(aiProviderDraft);
              const isModelInDynamicList = dynamicModels.some((m) => m.id === aiModelDraft);

              const handleSelectProvider = (nextProvider: AiProviderId) => {
                setAiProviderDraft(nextProvider);
                setAiStatusFeedback(null);
                setCopiedDiagnostic(false);
                setManualModelMode(false);

                if (nextProvider === 'app_server') {
                  setAiModelDraft('');
                  setDynamicModels([]);
                  updateAiConfig({
                    provider: 'app_server',
                    model: '',
                  });
                  void AIOrchestrator.refreshCapabilities();
                  return;
                }

                const cached = getCachedDynamicModels(nextProvider);
                setDynamicModels(cached);
                const fallbackSelection =
                  nextProvider === aiConfig.provider && aiConfig.model
                    ? aiConfig.model
                    : cached[0]?.id ?? '';
                setAiModelDraft(fallbackSelection);

                const typedKey = apiKeyDraft.trim();
                const storedForSameProvider =
                  nextProvider === aiConfig.provider ? getActiveApiKeySync().trim() : '';
                const keyToUse = typedKey || storedForSameProvider;
                if (keyToUse || nextProvider === 'openrouter') {
                  void loadModelsForProvider({
                    provider: nextProvider,
                    apiKey: keyToUse,
                    customBaseUrl: customBaseUrlDraft,
                    currentModel: fallbackSelection,
                    syncToStoreIfSameProvider: nextProvider === aiConfig.provider,
                  });
                }
              };

              const handleRefreshModels = async () => {
                setAiStatusFeedback(null);
                setCopiedDiagnostic(false);
                const keyToUse = apiKeyDraft.trim() || getActiveApiKeySync().trim();
                const models = await loadModelsForProvider({
                  provider: aiProviderDraft,
                  apiKey: keyToUse,
                  customBaseUrl: customBaseUrlDraft,
                  currentModel: aiModelDraft,
                  syncToStoreIfSameProvider: aiProviderDraft === aiConfig.provider,
                });
                if (models.length > 0) {
                  setAiStatusFeedback({
                    type: 'success',
                    text: `تم تحديث القائمة (${models.length} نموذج متاح).`,
                  });
                }
              };

              const handleSaveAiSettings = async () => {
                setAiStatusFeedback(null);
                setCopiedDiagnostic(false);
                if (aiProviderDraft === 'app_server') {
                  updateAiConfig({
                    provider: 'app_server',
                    model: '',
                    customBaseUrl: '',
                    persistKeyOnDevice: persistKeyDraft,
                  });
                  void AIOrchestrator.refreshCapabilities();
                  setAiStatusFeedback({
                    type: 'success',
                    text: 'تم تفعيل الخادم الافتراضي للتطبيق.',
                  });
                  return;
                }

                if (aiProviderDraft === 'custom_openai') {
                  const urlCheck = validateCustomBaseUrl(customBaseUrlDraft);
                  if (!urlCheck.ok) {
                    setAiStatusFeedback({
                      type: 'error',
                      text: urlCheck.error || 'رابط المزود غير صالح.',
                    });
                    return;
                  }
                }

                const keyToUse = apiKeyDraft.trim() || getActiveApiKeySync().trim();
                if (!keyToUse) {
                  setAiStatusFeedback({
                    type: 'error',
                    text: 'يرجى إدخال مفتاح API الخاص بك أولاً.',
                  });
                  return;
                }

                const { savedToDisk } = await saveUserApiKey(keyToUse, persistKeyDraft);
                setSavedMaskedKey(maskApiKey(keyToUse));
                setApiKeyDraft('');
                setShowKeyText(false);

                // Fetch fresh dynamic models using the newly saved key immediately
                const fetchedList = await loadModelsForProvider({
                  provider: aiProviderDraft,
                  apiKey: keyToUse,
                  customBaseUrl: customBaseUrlDraft,
                  currentModel: aiModelDraft,
                });

                const selectedValid =
                  aiModelDraft.trim() &&
                  (fetchedList.length === 0 ||
                    fetchedList.some((m) => m.id === aiModelDraft.trim()));

                const finalModel = selectedValid
                  ? aiModelDraft.trim()
                  : fetchedList[0]?.id || aiModelDraft.trim();

                setAiModelDraft(finalModel);
                updateAiConfig({
                  provider: aiProviderDraft,
                  model: finalModel,
                  customBaseUrl: customBaseUrlDraft.trim().replace(/\/+$/, ''),
                  persistKeyOnDevice: persistKeyDraft,
                });
                void AIOrchestrator.refreshCapabilities();

                if (fetchedList.length > 0 || finalModel) {
                  setAiStatusFeedback({
                    type: 'success',
                    text: savedToDisk
                      ? `تم حفظ المفتاح مشفراً على جهازك وتفعيل ${selectedCatalog.name}${finalModel ? ` (${finalModel})` : ''}.`
                      : `تم تفعيل ${selectedCatalog.name}${finalModel ? ` (${finalModel})` : ''} لهذه الجلسة فقط دون حفظ المفتاح على القرص.`,
                  });
                }
              };

              const handleTestAiConnection = async () => {
                setAiStatusFeedback(null);
                setCopiedDiagnostic(false);
                setTestingConnection(true);
                try {
                  const typedKey = apiKeyDraft.trim();
                  const keyToTest = typedKey || getActiveApiKeySync().trim();
                  const result = await testConfiguredAiConnection({
                    provider: aiProviderDraft,
                    model: aiModelDraft.trim(),
                    apiKey: keyToTest,
                    customBaseUrl: customBaseUrlDraft,
                  });
                  if (result.ok) {
                    const effectiveModel =
                      result.modelUsed && aiProviderDraft !== 'app_server'
                        ? result.modelUsed
                        : aiModelDraft.trim();
                    if (effectiveModel && effectiveModel !== aiModelDraft && aiProviderDraft !== 'app_server') {
                      setAiModelDraft(effectiveModel);
                    }
                    if (aiProviderDraft !== 'app_server' && keyToTest) {
                      await saveUserApiKey(keyToTest, persistKeyDraft);
                      setSavedMaskedKey(maskApiKey(keyToTest));
                      if (typedKey) {
                        setApiKeyDraft('');
                        setShowKeyText(false);
                      }
                      updateAiConfig({
                        provider: aiProviderDraft,
                        model: effectiveModel,
                        customBaseUrl: customBaseUrlDraft.trim().replace(/\/+$/, ''),
                        persistKeyOnDevice: persistKeyDraft,
                      });
                      void AIOrchestrator.refreshCapabilities();
                    }
                    setAiStatusFeedback({
                      type: 'success',
                      text: `✓ يعمل وتم تفعيله بنموذج ${result.modelUsed || aiModelDraft || selectedCatalog.name}${
                        result.switchedFrom ? ` (تم التبديل تلقائياً من ${result.switchedFrom})` : ''
                      } · ${result.latencyMs ?? 0} مللي ثانية`,
                    });
                  } else {
                    setAiStatusFeedback({
                      type: 'error',
                      text: `✗ ${result.error || 'تعذر الاتصال بالمزود'}`,
                      diagnostic: result.diagnostic,
                    });
                  }
                } finally {
                  setTestingConnection(false);
                }
              };

              const handleDeleteSavedKey = () => {
                clearUserApiKey();
                setApiKeyDraft('');
                setSavedMaskedKey('');
                setDynamicModels([]);
                updateAiConfig({
                  provider: 'app_server',
                  model: '',
                });
                setAiProviderDraft('app_server');
                setAiModelDraft('');
                void AIOrchestrator.refreshCapabilities();
                setAiStatusFeedback({
                  type: 'success',
                  text: 'تم مسح المفتاح نهائياً من الجهاز والعودة إلى الخادم الافتراضي.',
                });
              };

              const handleCopyDiagnostic = async (diagnosticText: string) => {
                try {
                  await navigator.clipboard.writeText(diagnosticText);
                  setCopiedDiagnostic(true);
                  window.setTimeout(() => setCopiedDiagnostic(false), 2000);
                } catch {
                  // Ignore clipboard restrictions
                }
              };

              return (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-3.5">
                  {/* Provider Picker */}
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      اختر مزود الذكاء الاصطناعي
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {AI_PROVIDER_CATALOG.map((prov) => {
                        const active = aiProviderDraft === prov.id;
                        return (
                          <button
                            key={prov.id}
                            type="button"
                            onClick={() => handleSelectProvider(prov.id)}
                            className={`text-right px-3 py-2.5 rounded-xl border transition-colors min-h-[44px] flex items-center justify-between gap-2 ${
                              active
                                ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-100'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-indigo-400'
                            }`}
                          >
                            <span className="text-xs font-extrabold truncate">{prov.name}</span>
                            {active && <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-0.5">
                      {selectedCatalog.subtitle}
                    </p>
                  </div>

                  {/* Provider Details when BYOK selected */}
                  {selectedCatalog.requiresKey && (
                    <div className="space-y-3 pt-1">
                      {/* Custom OpenAI-compatible Base URL */}
                      {selectedCatalog.id === 'custom_openai' && (
                        <div className="space-y-1">
                          <label
                            htmlFor="ai-custom-url"
                            className="block text-[11px] font-bold text-slate-600 dark:text-slate-300"
                          >
                            رابط المزود (HTTPS Base URL)
                          </label>
                          <input
                            id="ai-custom-url"
                            type="url"
                            dir="ltr"
                            value={customBaseUrlDraft}
                            onChange={(e) => setCustomBaseUrlDraft(e.target.value)}
                            placeholder="https://api.example.com/v1"
                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-left min-h-[40px]"
                          />
                        </div>
                      )}

                      {/* API Key Input */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="ai-api-key-input"
                            className="text-[11px] font-bold text-slate-600 dark:text-slate-300"
                          >
                            مفتاح API الشخصي
                          </label>
                          {savedMaskedKey && (
                            <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 font-mono" dir="ltr">
                              المحفوظ: {savedMaskedKey}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <input
                            id="ai-api-key-input"
                            type={showKeyText ? 'text' : 'password'}
                            dir="ltr"
                            autoComplete="off"
                            spellCheck={false}
                            value={apiKeyDraft}
                            onChange={(e) => setApiKeyDraft(e.target.value)}
                            placeholder={
                              savedMaskedKey
                                ? 'أدخل مفتاحاً جديداً للاستبدال أو اتركه فارغاً'
                                : selectedCatalog.keyPlaceholder
                            }
                            className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-left min-h-[44px]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKeyText((v) => !v)}
                            aria-label={showKeyText ? 'إخفاء المفتاح' : 'إظهار المفتاح'}
                            className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
                          >
                            {showKeyText ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>

                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {selectedCatalog.keyHint}
                        </p>
                      </div>

                      {/* Dynamic Model Selector + Refresh List */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="ai-model-select"
                            className="block text-[11px] font-bold text-slate-600 dark:text-slate-300"
                          >
                            النموذج المتاح (يُجلب تلقائياً من المزود)
                          </label>
                          <button
                            type="button"
                            disabled={fetchingModels}
                            onClick={() => void handleRefreshModels()}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-[11px] font-extrabold hover:bg-indigo-100 dark:hover:bg-indigo-950/70 disabled:opacity-50 min-h-[30px]"
                          >
                            <RefreshCw className={`w-3 h-3 ${fetchingModels ? 'animate-spin' : ''}`} />
                            <span>{fetchingModels ? 'جارٍ الجلب...' : 'تحديث القائمة'}</span>
                          </button>
                        </div>

                        {dynamicModels.length > 0 ? (
                          <select
                            id="ai-model-select"
                            dir="ltr"
                            value={manualModelMode || (aiModelDraft && !isModelInDynamicList) ? '__custom__' : aiModelDraft}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__custom__') {
                                setManualModelMode(true);
                                setAiModelDraft('');
                              } else {
                                setManualModelMode(false);
                                setAiModelDraft(val);
                                if (aiProviderDraft === aiConfig.provider) {
                                  updateAiConfig({ model: val });
                                }
                              }
                            }}
                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-xs font-semibold text-left min-h-[42px]"
                          >
                            {dynamicModels.map((m, idx) => (
                              <option key={m.id} value={m.id}>
                                {idx === 0 ? `★ ${m.label}` : m.label}
                              </option>
                            ))}
                            <option value="__custom__">إدخال اسم نموذج يدوياً...</option>
                          </select>
                        ) : (
                          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                            {fetchingModels
                              ? 'جارٍ جلب النماذج المتاحة من المزود...'
                              : 'احفظ المفتاح أو اضغط «تحديث القائمة» لجلب النماذج المتاحة لحسابك، أو اكتب اسم النموذج يدوياً.'}
                          </div>
                        )}

                        {(dynamicModels.length === 0 || manualModelMode || (Boolean(aiModelDraft) && !isModelInDynamicList)) && (
                          <input
                            type="text"
                            dir="ltr"
                            value={aiModelDraft}
                            onChange={(e) => setAiModelDraft(e.target.value)}
                            placeholder="اكتب معرّف النموذج أو اضغط تحديث القائمة"
                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-left min-h-[40px]"
                          />
                        )}
                      </div>

                      {/* Encrypted Persistence Toggle */}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPersistKeyDraft(true)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-bold min-h-[36px] ${
                            persistKeyDraft
                              ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>حفظ مشفّر على هذا الجهاز</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setPersistKeyDraft(false)}
                          className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold min-h-[36px] ${
                            !persistKeyDraft
                              ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          لهذه الجلسة فقط (في الذاكرة)
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Actions: Save / Test / Clear */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {selectedCatalog.requiresKey && (
                      <button
                        type="button"
                        disabled={fetchingModels}
                        onClick={() => void handleSaveAiSettings()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold min-h-[42px] disabled:opacity-60"
                      >
                        {fetchingModels ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Check className="w-4 h-4" />
                        )}
                        <span>حفظ وتفعيل</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={testingConnection}
                      onClick={() => void handleTestAiConnection()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs font-extrabold hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[42px] disabled:opacity-50"
                    >
                      {testingConnection ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>اختبار الاتصال</span>
                    </button>

                    {(savedMaskedKey || apiKeyDraft) && (
                      <button
                        type="button"
                        onClick={handleDeleteSavedKey}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs font-extrabold min-h-[42px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>مسح المفتاح</span>
                      </button>
                    )}
                  </div>

                  {/* Connection / Save Feedback + Copyable Diagnostic Line */}
                  {aiStatusFeedback && (
                    <div
                      className={`rounded-xl border p-2.5 space-y-2 text-xs font-bold ${
                        aiStatusFeedback.type === 'success'
                          ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                          : 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        {aiStatusFeedback.type === 'success' ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                        ) : (
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        )}
                        <span className="leading-relaxed">{aiStatusFeedback.text}</span>
                      </div>

                      {aiStatusFeedback.diagnostic && (
                        <div
                          dir="ltr"
                          className="flex items-center justify-between gap-2 rounded-lg bg-white/80 dark:bg-slate-950/60 border border-rose-200/80 dark:border-rose-900 px-2.5 py-1.5 text-[11px] font-mono font-normal text-slate-700 dark:text-slate-300"
                        >
                          <span className="truncate select-all">{aiStatusFeedback.diagnostic}</span>
                          <button
                            type="button"
                            onClick={() => void handleCopyDiagnostic(aiStatusFeedback.diagnostic!)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-sans text-[10px] font-bold shrink-0 hover:bg-slate-200"
                          >
                            {copiedDiagnostic ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                <span>تم النسخ</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>نسخ</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Honest Security Notice */}
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed flex items-start gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>
                      يُحفظ المفتاح مشفراً على جهازك فقط (AES-GCM) ولا يُرسل إلى أي طرف ثالث سوى المزود الذي اخترته. ننصح باستخدام مفاتيح مجانية بدون بطاقة بنكية.
                    </span>
                  </p>
                </div>
              );
            })()}
          </section>

          {/* 3d. Content & Lesson Sources Management */}
          <section
            id="content-management-section"
            ref={contentSectionRef}
            className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
                <Layers className="w-4 h-4 text-emerald-600" />
                <span>إدارة المحتوى ومصادر الدروس</span>
              </h3>
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                {(() => {
                  void repoRev;
                  const customCount = listAllManagedLessons().filter(
                    (l) => l.hasUpdated || l.hasAi
                  ).length;
                  return customCount > 0 ? `${customCount} درساً محدّثاً/مولّداً` : 'الكتاب الرسمي';
                })()}
              </span>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed flex-1 min-w-[200px]">
                عدّل الدروس، راجع أو اعتمد مسودات الذكاء الاصطناعي، استرجع الإصدارات السابقة، أو استورد كتب PDF وملفات JSON دون المساس بنسخة الكتاب الرسمي.
              </p>
              <button
                type="button"
                onClick={() => setShowContentManager(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold min-h-[42px] shrink-0"
              >
                <Layers className="w-4 h-4" />
                <span>فتح إدارة المحتوى</span>
              </button>
            </div>
          </section>

          {/* 4. App & Display Settings */}
          <section className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <h3 className="text-xs font-extrabold text-slate-500 dark:text-slate-400">
              إعدادات المظهر والتطبيق
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleDarkMode}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px]"
              >
                {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
                <span>{darkMode ? 'الوضع النهاري' : 'الوضع الليلي'}</span>
              </button>

              <button
                type="button"
                onClick={toggleSplashSound}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px]"
              >
                {splashSoundEnabled ? (
                  <Volume2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <VolumeX className="w-4 h-4 text-slate-400" />
                )}
                <span>{splashSoundEnabled ? 'صوت الترحيب: مفعّل' : 'صوت الترحيب: متوقف'}</span>
              </button>

              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                <TypeIcon className="w-3.5 h-3.5 mx-1.5 text-slate-500" />
                {FONT_SCALES.map((item) => (
                  <button
                    key={item.scale}
                    type="button"
                    onClick={() => setFontScale(item.scale)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold min-h-[32px] ${
                      fontScale === item.scale
                        ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <PWAInstallButton />
            </div>
          </section>
        </div>
      </div>

      <ContentManagerModal
        isOpen={showContentManager}
        profile={activeProfile}
        onClose={() => setShowContentManager(false)}
      />
    </div>
  );
};
