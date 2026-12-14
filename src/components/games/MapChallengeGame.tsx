import React, { useEffect, useState } from 'react';
import { CheckCircle2, Compass, EyeOff, MapPin } from 'lucide-react';
import { motion } from 'motion/react';
import { shuffleArray, type MapChallengeRound } from '../../services/memoryGameGenerator';
import { playGameSound } from '../../services/gameSound';
import { useVoiceEncouragement } from '../../hooks/useVoiceEncouragement';
import type { GameDifficulty } from '../../types/curriculum';
import type { GameRoundOutcome, RoundMistakeDetail } from './types';
import {
  ConfettiBurst,
  GameStageShell,
  resolveSubjectTheme,
} from './GameStageShell';

interface MapChallengeGameProps {
  rounds: MapChallengeRound[];
  difficulty: GameDifficulty;
  muted: boolean;
  onToggleMute: () => void;
  onExit: () => void;
  onFinish: (outcome: GameRoundOutcome) => void;
  onReviewLesson?: (subjectId: string, lessonId: string, hintText?: string) => void;
}

export const MapChallengeGame: React.FC<MapChallengeGameProps> = ({
  rounds,
  difficulty,
  muted,
  onToggleMute,
  onExit,
  onFinish,
  onReviewLesson,
}) => {
  const [mapIdx, setMapIdx] = useState(0);
  const [noLabelsMode, setNoLabelsMode] = useState(difficulty === 'hard');
  const [orderedTargets, setOrderedTargets] = useState(() =>
    rounds[0] ? shuffleArray(rounds[0].mapData.regions) : []
  );
  const [targetIdx, setTargetIdx] = useState(0);
  const [solvedIds, setSolvedIds] = useState<string[]>([]);
  const [failedOnCurrent, setFailedOnCurrent] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [score, setScore] = useState(0);
  const [hearts, setHearts] = useState(3);
  const [celebrate, setCelebrate] = useState(false);
  const [shakeMap, setShakeMap] = useState(false);
  const [firstTryCorrect, setFirstTryCorrect] = useState(0);
  const [totalTargetsSeen, setTotalTargetsSeen] = useState(0);
  const [mistakes, setMistakes] = useState<RoundMistakeDetail[]>([]);
  const { encourageAnswer, encourageEvent } = useVoiceEncouragement();

  const currentMap = rounds[mapIdx];

  useEffect(() => {
    setNoLabelsMode(difficulty === 'hard');
  }, [difficulty]);

  useEffect(() => {
    if (rounds[mapIdx]) {
      setOrderedTargets(shuffleArray(rounds[mapIdx].mapData.regions));
      setTargetIdx(0);
      setSolvedIds([]);
      setFailedOnCurrent(false);
      setFeedback(null);
    }
  }, [mapIdx, rounds]);

  if (!currentMap) return null;

  const theme = resolveSubjectTheme(currentMap.subjectId, currentMap.subjectName);
  const currentTarget = orderedTargets[targetIdx];
  const isMapDone = solvedIds.length >= orderedTargets.length;

  const handlePinTap = (regionId: string, regionName: string) => {
    if (isMapDone || !currentTarget) return;

    if (regionId === currentTarget.id) {
      playGameSound('correct', muted);
      setCelebrate(true);
      window.setTimeout(() => setCelebrate(false), 600);

      const nextSolved = solvedIds.includes(regionId) ? solvedIds : [...solvedIds, regionId];
      setSolvedIds(nextSolved);

      const pts = failedOnCurrent ? 10 : noLabelsMode ? 25 : 20;
      const nextScore = score + pts;
      const nextFirstTry = firstTryCorrect + (failedOnCurrent ? 0 : 1);
      const nextTotalSeen = totalTargetsSeen + 1;

      setScore(nextScore);
      setFirstTryCorrect(nextFirstTry);
      setTotalTargetsSeen(nextTotalSeen);
      setFeedback({ ok: true, text: `أحسنت! حددت «${regionName}» بدقة.` });

      if (targetIdx < orderedTargets.length - 1) {
        void encourageAnswer(true, { gameMuted: muted });
        setTargetIdx((i) => i + 1);
        setFailedOnCurrent(false);
      } else if (mapIdx < rounds.length - 1) {
        void encourageAnswer(true, { gameMuted: muted });
        window.setTimeout(() => {
          setMapIdx((m) => m + 1);
        }, 1050);
      } else {
        playGameSound('victory', muted);
        void (async () => {
          await encourageEvent('complete', { gameMuted: muted, maxWaitMs: 1450 });
          onFinish({
            gameType: 'map_challenge',
            difficulty,
            score: nextScore,
            maxScore: nextTotalSeen * (noLabelsMode ? 25 : 20),
            correctCount: nextFirstTry,
            totalCount: nextTotalSeen,
            xpEarned: Math.max(15, Math.round(nextScore / 3) + (noLabelsMode ? 15 : 5)),
            subjectId: currentMap.subjectId,
            lessonIds: Array.from(new Set(rounds.map((r) => r.lessonId))),
            mistakes,
          });
        })();
      }
    } else {
      playGameSound('wrong', muted);
      void encourageAnswer(false, { gameMuted: muted });
      setShakeMap(true);
      window.setTimeout(() => setShakeMap(false), 280);
      if (!failedOnCurrent) {
        setHearts((h) => Math.max(0, h - 1));
        setFailedOnCurrent(true);
        setMistakes((prev) => [
          ...prev,
          {
            id: `${currentMap.lessonId}_${currentTarget.id}`,
            gameType: 'map_challenge',
            subjectId: currentMap.subjectId,
            subjectName: currentMap.subjectName,
            lessonId: currentMap.lessonId,
            lessonTitle: currentMap.lessonTitle,
            sourcePage: currentMap.sourcePage,
            prompt: `تحديد موقع «${currentTarget.name}» على خريطة (${currentMap.mapData.title})`,
            userAnswer: noLabelsMode ? 'اختيار موقع غير مطابق على الخريطة الصماء' : `النقر على «${regionName}»`,
            correctAnswer: currentTarget.name,
            explanation: currentTarget.hint
              ? `تلميح الكتاب المدرسي لموقع «${currentTarget.name}»: ${currentTarget.hint}`
              : `الموقع المطلوب هو «${currentTarget.name}» في درس ${currentMap.lessonTitle}.`,
          },
        ]);
      }
      setFeedback({
        ok: false,
        text: noLabelsMode
          ? `موقع غير مطابق في وضع «بدون أسماء»! أعد المحاولة لتحديد «${currentTarget.name}».`
          : `هذا الموقع هو «${regionName}». ابحث عن «${currentTarget.name}»${currentTarget.hint ? ` (${currentTarget.hint})` : ''}.`,
      });
    }
  };

  return (
    <GameStageShell
      theme={theme}
      currentStep={solvedIds.length}
      totalSteps={orderedTargets.length}
      progressLabel={`خريطة ${mapIdx + 1}/${rounds.length} · ${currentMap.mapData.title}`}
      score={score}
      hearts={hearts}
      muted={muted}
      onToggleMute={onToggleMute}
      onExit={onExit}
      extraHudSlot={
        <button
          type="button"
          onClick={() => setNoLabelsMode((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold min-h-[34px] transition-colors ${
            noLabelsMode
              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-transparent'
              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
          }`}
        >
          <EyeOff className="w-3.5 h-3.5" />
          <span>بدون أسماء</span>
        </button>
      }
    >
      <ConfettiBurst active={celebrate} />

      <div className="flex-1 min-h-0 flex flex-col gap-2">
        {/* Full-Height Interactive Map Arena with Dedicated Non-Overlapping Question Header */}
        <motion.div
          animate={shakeMap ? { x: [0, -7, 7, -4, 4, 0] } : { x: 0 }}
          transition={{ duration: 0.25 }}
          className={`flex-1 min-h-0 rounded-3xl p-[2.5px] bg-gradient-to-br ${theme.borderGradient} shadow-lg flex flex-col overflow-hidden`}
        >
          <div className="relative flex-1 min-h-0 rounded-[21px] bg-sky-100/85 dark:bg-slate-950 overflow-hidden flex flex-col p-2 gap-2">
            {/* Floating-style Target Badge at top — zero overlap with northern coast pins */}
            {!isMapDone && currentTarget && (
              <div className="shrink-0 z-20 flex justify-center">
                <div className="w-full max-w-lg rounded-2xl border-2 border-emerald-400/80 dark:border-emerald-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-3.5 py-2 shadow-sm flex items-center gap-2.5">
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold tabular-nums shrink-0 ${theme.badgeBg}`}
                  >
                    {solvedIds.length + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      المس الموقع على الخريطة ({solvedIds.length}/{orderedTargets.length}):
                    </p>
                    <p className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                      {currentTarget.name}
                    </p>
                    {!noLabelsMode && difficulty === 'easy' && currentTarget.hint && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {currentTarget.hint}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* SVG + Pin Coordinate Map Body */}
            <div className="relative flex-1 min-h-0 flex items-center justify-center">
              {/* Compass Chip */}
              <div className="absolute bottom-1.5 left-1.5 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/90 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                <Compass className="w-3.5 h-3.5 text-emerald-600" />
                <span>شمال</span>
              </div>

              <div className="relative w-full max-w-2xl aspect-[16/10] max-h-full">
                <svg viewBox="0 0 100 62" className="w-full h-full">
                  <rect x="0" y="0" width="100" height="12" fill="currentColor" className="text-sky-200/75 dark:text-sky-950/60" />
                  {!noLabelsMode && (
                    <text x="50" y="7" textAnchor="middle" className="fill-sky-800 dark:fill-sky-300 text-[2.8px] font-bold">
                      البحر الأبيض المتوسط
                    </text>
                  )}
                  <path
                    d="M27,13 L36,11 L49,12 L62,10 L76,10 L77,17 L75,26 L77,36 L76,46 L68,51 L60,57 L53,54 L43,49 L30,42 L14,37 L14,31 L24,25 L26,18 Z"
                    fill="currentColor"
                    className="text-emerald-100/95 dark:text-emerald-950/80"
                    stroke="#059669"
                    strokeWidth="0.65"
                  />
                  <path d="M27,17 Q50,15 76,16" fill="none" stroke="#059669" strokeOpacity="0.25" strokeDasharray="1.5 1.5" strokeWidth="0.35" />
                  <path d="M25,24 Q50,22 75,24" fill="none" stroke="#d97706" strokeOpacity="0.25" strokeDasharray="1.5 1.5" strokeWidth="0.35" />
                </svg>

                {(currentMap.mapData.regions ?? []).map((reg) => {
                  const solved = solvedIds.includes(reg.id);
                  return (
                    <button
                      key={reg.id}
                      type="button"
                      onClick={() => handlePinTap(reg.id, reg.name)}
                      style={{ left: `${reg.x}%`, top: `${reg.y}%` }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center shadow-md transition-transform active:scale-95 ${
                        solved
                          ? 'bg-emerald-600 text-white ring-4 ring-emerald-500/25'
                          : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-white border-2 border-emerald-600 hover:scale-110'
                      }`}
                      title={solved && !noLabelsMode ? reg.name : 'اضغط لتحديد الموقع'}
                      aria-label={solved ? reg.name : 'موقع جغرافي على الخريطة'}
                    >
                      {solved ? <CheckCircle2 className="w-4 h-4" /> : <MapPin className="w-4 h-4" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </motion.div>

        {/* Pinned Compact Feedback Strip */}
        <div
          className={`shrink-0 rounded-2xl border px-3.5 py-2 text-xs sm:text-sm font-bold min-h-[44px] flex items-center justify-between gap-2 ${
            feedback
              ? feedback.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : 'bg-white/85 dark:bg-slate-900/85 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          <span className="truncate flex-1">
            {feedback?.text ?? `توجيه: ${currentMap.mapData.instructions}`}
          </span>
          {feedback && !feedback.ok && onReviewLesson && currentTarget && (
            <button
              type="button"
              onClick={() =>
                onReviewLesson(currentMap.subjectId, currentMap.lessonId, currentTarget.name)
              }
              className="shrink-0 px-2.5 py-1 rounded-lg bg-white/90 dark:bg-slate-800 text-rose-700 dark:text-rose-200 border border-rose-300 dark:border-rose-700 text-[11px] font-extrabold hover:bg-white"
            >
              راجع الدرس
            </button>
          )}
        </div>
      </div>
    </GameStageShell>
  );
};
