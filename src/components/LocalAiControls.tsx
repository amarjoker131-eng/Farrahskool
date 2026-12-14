import React, { useEffect, useState } from 'react';
import { AlertTriangle, Bot, BotOff, KeyRound } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AIOrchestrator,
  NO_ONLINE_RESPONDER_MESSAGE,
  type OrchestratorToastEvent,
  useAiOrchestrator,
} from '../services/AIOrchestrator';

interface LocalAiToggleControlProps {
  variant?: 'header' | 'inline' | 'dark';
  showBadge?: boolean;
  hideBadgeOnXs?: boolean;
}

export const LocalAiToggleControl: React.FC<LocalAiToggleControlProps> = ({
  variant = 'inline',
  showBadge = true,
  hideBadgeOnXs = false,
}) => {
  const snap = useAiOrchestrator();
  const isDark = variant === 'dark';

  const badgeText =
    snap.activeSource === 'online'
      ? '🌐 متصل'
      : snap.activeSource === 'local'
        ? '📱 محلي'
        : '⚠️ بلا ذكاء';

  const badgeClass = isDark
    ? snap.activeSource === 'online'
      ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
      : snap.activeSource === 'local'
        ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
        : 'bg-rose-500/25 border-rose-400/50 text-rose-200'
    : snap.activeSource === 'online'
      ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200'
      : snap.activeSource === 'local'
        ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
        : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-200';

  const btnSizeClass = variant === 'header' ? 'w-9 h-9 sm:w-10 sm:h-10 rounded-xl' : 'w-8 h-8 rounded-xl';
  const btnColorClass = isDark
    ? snap.localEnabled
      ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/35'
      : 'bg-white/10 border-white/20 text-slate-300 hover:bg-white/15'
    : snap.localEnabled
      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950'
      : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700';

  const labelText = snap.localEnabled
    ? 'الذكاء المحلي مفعّل — اضغط لإيقافه'
    : 'الذكاء المحلي متوقف — اضغط لتفعيله';

  return (
    <div className="inline-flex items-center gap-1.5 shrink-0">
      {showBadge && (
        <button
          type="button"
          onClick={() => {
            if (snap.activeSource === 'none') {
              AIOrchestrator.openSettingsForApiKey();
            } else {
              AIOrchestrator.toggleLocalAi();
            }
          }}
          title={
            snap.activeSource === 'none'
              ? NO_ONLINE_RESPONDER_MESSAGE
              : `المصدر النشط للرد: ${badgeText}`
          }
          className={`${hideBadgeOnXs ? 'hidden sm:inline-flex' : 'inline-flex'} items-center gap-1 px-2 py-1 rounded-lg border text-[10px] sm:text-[11px] font-extrabold whitespace-nowrap leading-none min-h-[28px] transition-colors ${badgeClass}`}
        >
          <span>{badgeText}</span>
        </button>
      )}

      <button
        type="button"
        onClick={() => AIOrchestrator.toggleLocalAi()}
        aria-label={labelText}
        aria-pressed={!snap.localEnabled}
        title={labelText}
        className={`inline-flex items-center justify-center border transition-colors shrink-0 ${btnSizeClass} ${btnColorClass}`}
      >
        {snap.localEnabled ? (
          <Bot className="w-4 h-4" />
        ) : (
          <BotOff className="w-4 h-4" />
        )}
      </button>
    </div>
  );
};

interface OnlineUnavailableNoticeProps {
  message?: string;
  darkSurface?: boolean;
  onOpenSettings?: () => void;
}

export const OnlineUnavailableNotice: React.FC<OnlineUnavailableNoticeProps> = ({
  message = NO_ONLINE_RESPONDER_MESSAGE,
  darkSurface = false,
  onOpenSettings,
}) => {
  return (
    <div
      className={`rounded-xl border px-3 py-2.5 text-xs font-bold flex flex-wrap items-center justify-between gap-2 ${
        darkSurface
          ? 'bg-amber-950/70 border-amber-400/40 text-amber-100'
          : 'bg-amber-50 dark:bg-amber-950/45 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-100'
      }`}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500" />
        <span className="leading-snug">{message}</span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => AIOrchestrator.setAiMode('auto')}
          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold min-h-[30px]"
        >
          تفعيل المحلي
        </button>
        <button
          type="button"
          onClick={() => {
            onOpenSettings?.();
            AIOrchestrator.openSettingsForApiKey();
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold min-h-[30px]"
        >
          <KeyRound className="w-3 h-3" />
          <span>الإعدادات</span>
        </button>
      </div>
    </div>
  );
};

export const AiOrchestratorToast: React.FC = () => {
  const [toast, setToast] = useState<OrchestratorToastEvent | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    const unsub = AIOrchestrator.subscribeToToasts((evt) => {
      setToast(evt);
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setToast((cur) => (cur?.id === evt.id ? null : cur));
      }, evt.durationMs || 2000);
    });
    return () => {
      if (timer) window.clearTimeout(timer);
      unsub();
    };
  }, []);

  return (
    <AnimatePresence>
      {toast && (
        <motion.div
          key={toast.id}
          dir="rtl"
          initial={{ opacity: 0, y: -14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.2 }}
          className="fixed top-16 left-1/2 -translate-x-1/2 z-[95] px-4 py-2.5 rounded-2xl shadow-xl border bg-slate-900/95 dark:bg-slate-800/95 text-white border-slate-700 text-xs sm:text-sm font-extrabold flex items-center gap-2 max-w-[92vw] pointer-events-none"
        >
          <BotOff className="w-4 h-4 text-amber-300 shrink-0" />
          <span className="truncate">{toast.message}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
