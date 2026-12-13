import React, { useEffect, useState } from 'react';
import { BookOpen, Sparkles, Star } from 'lucide-react';
import { motion } from 'motion/react';
import { playWelcomeSound } from '../services/gameSound';

interface SplashScreenProps {
  studentName?: string;
  canSkip: boolean;
  soundEnabled: boolean;
  onFinish: () => void;
}

const MIN_SPLASH_MS = 2300;
const SKIP_REVEAL_MS = 1000;

export const SplashScreen: React.FC<SplashScreenProps> = ({
  studentName,
  canSkip,
  soundEnabled,
  onFinish,
}) => {
  const [minElapsed, setMinElapsed] = useState(false);
  const [appReady, setAppReady] = useState(() =>
    typeof document !== 'undefined' ? document.readyState === 'complete' : true
  );
  const [showSkip, setShowSkip] = useState(false);
  const [exiting, setExiting] = useState(false);

  const onFinishRef = React.useRef(onFinish);
  onFinishRef.current = onFinish;

  const greetingText = studentName
    ? `مرحبا ${studentName}، أنا فرح`
    : 'مرحبا أنا فرح';

  // Play optional welcome chime once on mount
  useEffect(() => {
    if (soundEnabled) {
      playWelcomeSound(false);
    }
  }, [soundEnabled]);

  // Enforce 2.3s minimum display + track document readiness + 1s skip reveal + safety fallback
  useEffect(() => {
    const minTimer = window.setTimeout(() => setMinElapsed(true), MIN_SPLASH_MS);
    const skipTimer = canSkip
      ? window.setTimeout(() => setShowSkip(true), SKIP_REVEAL_MS)
      : undefined;
    const readyFallbackTimer = window.setTimeout(() => setAppReady(true), 3500);

    const handleLoad = () => setAppReady(true);
    if (document.readyState === 'complete') {
      setAppReady(true);
    } else {
      window.addEventListener('load', handleLoad, { once: true });
    }

    return () => {
      window.clearTimeout(minTimer);
      window.clearTimeout(readyFallbackTimer);
      if (skipTimer) window.clearTimeout(skipTimer);
      window.removeEventListener('load', handleLoad);
    };
  }, [canSkip]);

  // Trigger fade-out once minimum display and readiness are satisfied
  useEffect(() => {
    if (!minElapsed || !appReady || exiting) return;
    setExiting(true);
  }, [minElapsed, appReady, exiting]);

  // Call onFinish after the fade-out transition completes (never cancelled by exiting state change)
  useEffect(() => {
    if (!exiting) return;
    const doneTimer = window.setTimeout(() => {
      onFinishRef.current();
    }, 360);
    return () => window.clearTimeout(doneTimer);
  }, [exiting]);

  const handleSkip = () => {
    if (exiting) return;
    setExiting(true);
  };

  return (
    <motion.div
      dir="rtl"
      initial={{ opacity: 1 }}
      animate={{ opacity: exiting ? 0 : 1 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="fixed inset-0 z-[100] h-[100dvh] w-full overflow-hidden flex flex-col items-center justify-center bg-gradient-to-br from-[#56C2DF] via-[#3B9BE0] to-[#267DC5] dark:from-slate-950 dark:via-[#153e63] dark:to-[#0f2b46] text-white select-none"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {/* Subtle Transparent Islamic Geometric & Educational Pattern */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <svg className="w-full h-full opacity-[0.09]" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="splash-islamic-stars" width="84" height="84" patternUnits="userSpaceOnUse">
              <rect x="24" y="24" width="36" height="36" rx="4" fill="none" stroke="#FFFFFF" strokeWidth="1.2" />
              <rect
                x="24"
                y="24"
                width="36"
                height="36"
                rx="4"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="1.2"
                transform="rotate(45 42 42)"
              />
              <circle cx="42" cy="42" r="4" fill="#FFFFFF" opacity="0.5" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#splash-islamic-stars)" />
        </svg>

        {/* Soft ambient decorative icons */}
        <Star className="absolute top-[12%] right-[12%] w-10 h-10 text-white/15" />
        <BookOpen className="absolute bottom-[16%] right-[14%] w-12 h-12 text-white/12 -rotate-12" />
        <Sparkles className="absolute top-[18%] left-[14%] w-9 h-9 text-amber-200/20" />
        <Star className="absolute bottom-[18%] left-[16%] w-8 h-8 text-white/15" />
      </div>

      {/* Skip button for returning users after 1s */}
      {canSkip && showSkip && (
        <motion.button
          type="button"
          onClick={handleSkip}
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="absolute top-4 left-4 z-20 px-4 py-1.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-xs font-extrabold text-white backdrop-blur-sm min-h-[36px] transition-colors"
        >
          تخطي
        </motion.button>
      )}

      {/* Centered Sequential Content */}
      <div className="relative z-10 px-6 flex flex-col items-center text-center max-w-md w-full">
        {/* 1. Official Brand Icon (128px -> 160px) with gentle bounce */}
        <motion.div
          initial={{ scale: 0.55, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 260, damping: 16, duration: 0.6 }}
          className="rounded-[34px] overflow-hidden shadow-2xl shadow-black/25 ring-4 ring-white/30"
        >
          <img
            src="./icons/icon-512.png"
            alt="تعلم مع فرح"
            referrerPolicy="no-referrer"
            className="w-32 h-32 sm:w-40 sm:h-40 object-cover block"
          />
        </motion.div>

        {/* 2. Greeting after ~0.5s with fade + upward slide */}
        <motion.h1
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.48, duration: 0.45, ease: 'easeOut' }}
          className="font-display mt-7 text-2xl sm:text-4xl font-extrabold tracking-tight text-white drop-shadow-sm text-balance"
        >
          {greetingText}
        </motion.h1>

        {/* 3. Tagline + Sleek Progress Bar & Three Animated Dots */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.72, duration: 0.4, ease: 'easeOut' }}
          className="mt-2.5 flex flex-col items-center gap-4 w-full"
        >
          <p className="text-sm sm:text-base font-semibold text-sky-50/95">
            رفيقك في المراجعة الذكية
          </p>

          {/* Thin smooth progress track */}
          <div className="w-44 h-1.5 rounded-full bg-white/25 overflow-hidden">
            <motion.div
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 2.1, ease: 'easeInOut' }}
              style={{ transformOrigin: 'right center' }}
              className="w-full h-full rounded-full bg-gradient-to-l from-amber-300 via-white to-sky-100"
            />
          </div>

          {/* Three animated loading dots */}
          <div className="flex items-center justify-center gap-1.5" aria-label="جاري التحميل">
            {[0, 1, 2].map((i) => (
              <motion.span
                key={i}
                animate={{ opacity: [0.35, 1, 0.35], scale: [0.85, 1.15, 0.85] }}
                transition={{
                  duration: 1.1,
                  repeat: Infinity,
                  delay: i * 0.18,
                  ease: 'easeInOut',
                }}
                className="w-2 h-2 rounded-full bg-white/90"
              />
            ))}
          </div>
        </motion.div>
      </div>
    </motion.div>
  );
};
