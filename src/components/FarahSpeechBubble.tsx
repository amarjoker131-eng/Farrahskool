import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, Volume2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import farahMascotImg from '../assets/images/farah_mascot_guide_1797171061656.jpg';
import { type SpeechBubbleEvent, voiceService } from '../services/voiceService';

export const FarahSpeechBubble: React.FC = () => {
  const [activeBubble, setActiveBubble] = useState<SpeechBubbleEvent | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const unsubscribe = voiceService.subscribeToSpeechBubble((event) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      setActiveBubble(event);
      timerRef.current = window.setTimeout(() => {
        setActiveBubble((cur) => (cur?.id === event.id ? null : cur));
      }, Math.max(1800, event.durationMs));
    });

    return () => {
      unsubscribe();
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const toneClasses =
    activeBubble?.mood === 'supportive'
      ? 'border-sky-300 dark:border-sky-700 bg-sky-50/95 dark:bg-sky-950/95 text-sky-950 dark:text-sky-50'
      : activeBubble?.mood === 'celebration'
        ? 'border-amber-400 dark:border-amber-600 bg-amber-50/95 dark:bg-amber-950/95 text-amber-950 dark:text-amber-50'
        : activeBubble?.mood === 'greeting'
          ? 'border-teal-400 dark:border-teal-700 bg-teal-50/95 dark:bg-teal-950/95 text-teal-950 dark:text-teal-50'
          : 'border-emerald-400 dark:border-emerald-700 bg-emerald-50/95 dark:bg-emerald-950/95 text-emerald-950 dark:text-emerald-50';

  const badgeColor =
    activeBubble?.mood === 'supportive'
      ? 'text-sky-600 dark:text-sky-300'
      : activeBubble?.mood === 'celebration'
        ? 'text-amber-600 dark:text-amber-300'
        : 'text-emerald-600 dark:text-emerald-300';

  return (
    <div
      dir="rtl"
      aria-live="polite"
      className="pointer-events-none fixed top-16 inset-x-0 z-[60] flex justify-center px-3 sm:px-6"
    >
      <AnimatePresence mode="wait">
        {activeBubble && (
          <motion.div
            key={activeBubble.id}
            initial={{ opacity: 0, y: -14, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            className={`max-w-md w-fit rounded-2xl border-2 px-3.5 py-2.5 shadow-xl backdrop-blur-md flex items-center gap-2.5 ${toneClasses}`}
          >
            <div className="relative shrink-0">
              <img
                src={farahMascotImg}
                alt="فرح"
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-xl object-cover border border-white/80 dark:border-slate-700 shadow-sm"
              />
              <span
                className={`absolute -bottom-1 -left-1 w-4 h-4 rounded-full bg-white dark:bg-slate-900 flex items-center justify-center shadow ${badgeColor}`}
              >
                {activeBubble.mood === 'celebration' ? (
                  <Sparkles className="w-2.5 h-2.5" />
                ) : (
                  <Volume2 className="w-2.5 h-2.5" />
                )}
              </span>
            </div>

            <div className="min-w-0">
              <p className={`text-[10px] font-extrabold leading-none mb-1 ${badgeColor}`}>
                فرح تشجّعك
              </p>
              <p className="text-xs sm:text-sm font-extrabold leading-snug">
                {activeBubble.text}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
