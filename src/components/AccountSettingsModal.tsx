import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Check,
  GraduationCap,
  Mic,
  Moon,
  Pencil,
  Play,
  RefreshCw,
  Settings,
  ShieldCheck,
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
import { type UnifiedVoiceInfo, voiceService } from '../services/voiceService';
import {
  type FontScale,
  useAppStore,
  useAssistantPrefs,
  useVoicePrefs,
} from '../store/useAppStore';
import type {
  EducationLevel,
  HighSchoolStream,
  StudentProfile,
  VoiceEncouragementMode,
} from '../types/curriculum';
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
  onClose: () => void;
  onSwitchDone: () => void;
  onCreateNewAccount: () => void;
  onEditFullProfile: () => void;
  onManageAccounts: () => void;
}

export const AccountSettingsModal: React.FC<AccountSettingsModalProps> = ({
  isOpen,
  activeProfile,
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
    assistantUsageToday,
    clearAllFarahChats,
  } = useAppStore();
  const voicePrefs = useVoicePrefs();
  const assistantPrefs = useAssistantPrefs();

  const [level, setLevel] = useState<EducationLevel>(activeProfile.level);
  const [grade, setGrade] = useState<number>(activeProfile.grade);
  const [stream, setStream] = useState<HighSchoolStream>(activeProfile.stream ?? 'se');
  const [levelSavedToast, setLevelSavedToast] = useState(false);
  const [arabicVoices, setArabicVoices] = useState<UnifiedVoiceInfo[]>([]);
  const [voicesChecked, setVoicesChecked] = useState(false);
  const [hasArabicSupport, setHasArabicSupport] = useState(true);
  const [recheckingVoice, setRecheckingVoice] = useState(false);
  const [chatsClearedToast, setChatsClearedToast] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setLevel(activeProfile.level);
      setGrade(activeProfile.grade);
      setStream(activeProfile.stream ?? 'se');
      setLevelSavedToast(false);

      let active = true;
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
  }, [isOpen, activeProfile]);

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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold min-h-[34px] shadow-sm"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>جرّب الصوت</span>
                  </button>
                </div>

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
    </div>
  );
};
