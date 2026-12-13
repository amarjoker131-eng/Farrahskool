import React, { useEffect, useState } from 'react';
import { RefreshCw, Settings, Volume2, X } from 'lucide-react';
import { voiceService } from '../services/voiceService';
import { useVoicePrefs } from '../store/useAppStore';

const DISMISSED_KEY = 'farah-tts-notice-dismissed';

interface MissingArabicVoiceModalProps {
  /** بمجرد انتهاء شاشة الترحيب نتحقق من توفر الصوت العربي */
  readyToCheck: boolean;
}

export const MissingArabicVoiceModal: React.FC<MissingArabicVoiceModalProps> = ({
  readyToCheck,
}) => {
  const voicePrefs = useVoicePrefs();
  const [visible, setVisible] = useState(false);
  const [settingsOpenedHint, setSettingsOpenedHint] = useState(false);
  const [rechecking, setRechecking] = useState(false);
  const [notFoundNote, setNotFoundNote] = useState(false);

  const isNative = voiceService.isNativePlatform();

  useEffect(() => {
    const unsub = voiceService.subscribeToMissingArabicVoice((missing) => {
      if (!missing) {
        setVisible(false);
        return;
      }
      if (!voicePrefs.enabled || voicePrefs.appMuted || voicePrefs.cloudTtsEnabled) {
        return;
      }
      try {
        if (localStorage.getItem(DISMISSED_KEY) === '1') {
          return;
        }
      } catch {
        // Ignore storage errors
      }
      setVisible(true);
    });
    return unsub;
  }, [voicePrefs.enabled, voicePrefs.appMuted, voicePrefs.cloudTtsEnabled]);

  // First-launch probe once splash finishes
  useEffect(() => {
    if (!readyToCheck) return;
    if (!voicePrefs.enabled || voicePrefs.appMuted || voicePrefs.cloudTtsEnabled) return;
    try {
      if (localStorage.getItem(DISMISSED_KEY) === '1') return;
    } catch {
      // Ignore
    }

    const timer = window.setTimeout(() => {
      void voiceService.checkArabicVoiceAvailable(false);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [readyToCheck, voicePrefs.enabled, voicePrefs.appMuted, voicePrefs.cloudTtsEnabled]);

  // Re-check automatically when student returns from Android TTS settings
  useEffect(() => {
    if (!visible || !settingsOpenedHint) return;
    const handleReturn = () => {
      if (document.visibilityState === 'visible') {
        void voiceService.checkArabicVoiceAvailable(true).then((ok) => {
          if (ok) setVisible(false);
        });
      }
    };
    document.addEventListener('visibilitychange', handleReturn);
    window.addEventListener('focus', handleReturn);
    return () => {
      document.removeEventListener('visibilitychange', handleReturn);
      window.removeEventListener('focus', handleReturn);
    };
  }, [visible, settingsOpenedHint]);

  if (!visible) return null;

  const handleDismissLater = () => {
    try {
      localStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // Ignore
    }
    setVisible(false);
  };

  const handleOpenSettings = async () => {
    setNotFoundNote(false);
    const opened = await voiceService.openDeviceTtsSettings();
    setSettingsOpenedHint(true);
    if (!opened) {
      setNotFoundNote(true);
    }
  };

  const handleRecheck = async () => {
    setRechecking(true);
    setNotFoundNote(false);
    const ok = await voiceService.checkArabicVoiceAvailable(true);
    setRechecking(false);
    if (ok) {
      try {
        localStorage.removeItem(DISMISSED_KEY);
      } catch {
        // Ignore
      }
      setVisible(false);
    } else {
      setNotFoundNote(true);
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[65] bg-slate-950/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="تثبيت الصوت العربي"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-emerald-200 dark:border-emerald-800/70 shadow-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Volume2 className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                تفعيل التشجيع الصوتي العربي
              </h2>
              <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                تعلّم مع فرح
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismissLater}
            aria-label="إغلاق"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 p-3.5 space-y-2">
          <p className="text-sm font-bold text-slate-900 dark:text-amber-100 leading-relaxed">
            لتسمع التشجيع الصوتي، ثبّت اللغة العربية في محرك Google لتحويل النص إلى كلام
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            المسار في الهاتف: إعدادات النظام ← اللغة والإدخال ← تحويل النص إلى كلام ← اختر محرك Google وحمّل حزمة اللغة العربية.
          </p>
          <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
            حتى بدون الصوت العربي، ستظهر رسالة فرح المشجعة مع رنة لطيفة بعد كل إجابة.
          </p>
        </div>

        {notFoundNote && (
          <p className="text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-xl px-3 py-2">
            {isNative
              ? 'لم يتم العثور على حزمة صوت عربي بعد. تأكد من تنزيل العربية في إعدادات النطق ثم اضغط «تحقق مجدداً».'
              : 'في المتصفح، أضف صوتاً عربياً من إعدادات النظام (تحويل النص إلى كلام) ثم حدّث الصفحة أو اضغط «تحقق مجدداً».'}
          </p>
        )}

        <div className="flex flex-col sm:flex-row gap-2 pt-1">
          <button
            type="button"
            onClick={() => void handleOpenSettings()}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold min-h-[44px] shadow-sm transition-colors"
          >
            <Settings className="w-4 h-4" />
            <span>فتح إعدادات النطق</span>
          </button>

          {settingsOpenedHint && (
            <button
              type="button"
              disabled={rechecking}
              onClick={() => void handleRecheck()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold min-h-[44px] disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${rechecking ? 'animate-spin' : ''}`} />
              <span>تحقق مجدداً</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDismissLater}
            className="px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-bold min-h-[44px] transition-colors"
          >
            لاحقاً
          </button>
        </div>
      </div>
    </div>
  );
};
