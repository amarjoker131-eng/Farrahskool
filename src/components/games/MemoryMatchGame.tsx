import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Eye, Layers } from 'lucide-react';
import { motion } from 'motion/react';
import { shuffleArray, type MemoryMatchPair } from '../../services/memoryGameGenerator';
import { playGameSound } from '../../services/gameSound';
import { useVoiceEncouragement } from '../../hooks/useVoiceEncouragement';
import type { GameDifficulty } from '../../types/curriculum';
import type { GameRoundOutcome, RoundMistakeDetail } from './types';
import {
  ConfettiBurst,
  GameStageShell,
  resolveSubjectTheme,
} from './GameStageShell';

interface MemoryMatchGameProps {
  pairs: MemoryMatchPair[];
  difficulty: GameDifficulty;
  muted: boolean;
  onToggleMute: () => void;
  onExit: () => void;
  onFinish: (outcome: GameRoundOutcome) => void;
}

interface BoardTile {
  uid: string;
  pairId: string;
  side: 'left' | 'right';
  text: string;
  pairTypeLabel: string;
}

export const MemoryMatchGame: React.FC<MemoryMatchGameProps> = ({
  pairs,
  difficulty,
  muted,
  onToggleMute,
  onExit,
  onFinish,
}) => {
  const tiles = useMemo<BoardTile[]>(() => {
    const raw: BoardTile[] = [];
    for (const p of pairs) {
      raw.push({
        uid: `${p.id}_L`,
        pairId: p.id,
        side: 'left',
        text: p.leftText,
        pairTypeLabel: p.pairTypeLabel,
      });
      raw.push({
        uid: `${p.id}_R`,
        pairId: p.id,
        side: 'right',
        text: p.rightText,
        pairTypeLabel: p.pairTypeLabel,
      });
    }
    return shuffleArray(raw);
  }, [pairs]);

  const [peeking, setPeeking] = useState(difficulty === 'easy');
  const [flippedUids, setFlippedUids] = useState<string[]>([]);
  const [matchedPairIds, setMatchedPairIds] = useState<string[]>([]);
  const [wrongPairUids, setWrongPairUids] = useState<string[]>([]);
  const [attempts, setAttempts] = useState(0);
  const [score, setScore] = useState(0);
  const [hearts, setHearts] = useState(3);
  const [celebrate, setCelebrate] = useState(false);
  const [statusLine, setStatusLine] = useState<string>('اقلب بطاقتين متطابقتين من نفس المفهوم');
  const [mismatchMap, setMismatchMap] = useState<Record<string, RoundMistakeDetail>>({});
  const [locked, setLocked] = useState(false);
  const { encourageAnswer, encourageEvent } = useVoiceEncouragement();

  const timersRef = useRef<number[]>([]);
  const theme = resolveSubjectTheme(pairs[0]?.subjectId, pairs[0]?.subjectName);

  useEffect(() => {
    if (difficulty === 'easy') {
      setPeeking(true);
      setStatusLine('احفظ مواقع البطاقات بسرعة قبل أن تنقلب!');
      const t = window.setTimeout(() => {
        setPeeking(false);
        setStatusLine('ابدأ المطابقة الآن');
      }, 2600);
      timersRef.current.push(t);
    } else {
      setPeeking(false);
      setStatusLine('اقلب بطاقتين متطابقتين من نفس المفهوم');
    }

    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    };
  }, [difficulty, pairs]);

  const gridTemplateClass =
    tiles.length <= 8
      ? 'grid-cols-2 grid-rows-4 sm:grid-cols-4 sm:grid-rows-2'
      : tiles.length <= 12
        ? 'grid-cols-3 grid-rows-4 sm:grid-cols-4 sm:grid-rows-3'
        : 'grid-cols-4 grid-rows-4';

  const handleTileTap = (tile: BoardTile) => {
    if (peeking || locked) return;
    if (matchedPairIds.includes(tile.pairId)) return;
    if (flippedUids.includes(tile.uid)) return;

    playGameSound('flip', muted);
    const nextFlipped = [...flippedUids, tile.uid];
    setFlippedUids(nextFlipped);

    if (nextFlipped.length < 2) return;

    setLocked(true);
    setAttempts((a) => a + 1);
    const firstTile = tiles.find((t) => t.uid === nextFlipped[0]);
    const secondTile = tile;

    if (firstTile && firstTile.pairId === secondTile.pairId) {
      playGameSound('match', muted);
      const nextMatched = [...matchedPairIds, firstTile.pairId];
      const nextScore = score + 25;
      setScore(nextScore);
      setStatusLine('تطابق صحيح! +25 نقطة');
      setCelebrate(true);
      const cTimer = window.setTimeout(() => setCelebrate(false), 600);
      timersRef.current.push(cTimer);

      const isFinalMatch = nextMatched.length >= pairs.length;
      if (!isFinalMatch) {
        void encourageAnswer(true, { gameMuted: muted });
      }

      const t = window.setTimeout(() => {
        setMatchedPairIds(nextMatched);
        setFlippedUids([]);
        setLocked(false);

        if (isFinalMatch) {
          playGameSound('victory', muted);
          const mistakeList = Object.values(mismatchMap);
          const cleanPairs = Math.max(0, pairs.length - mistakeList.length);
          const finalScore = Math.max(20, cleanPairs * 25 + (pairs.length - cleanPairs) * 10);
          void (async () => {
            await encourageEvent('complete', { gameMuted: muted, maxWaitMs: 1450 });
            onFinish({
              gameType: 'memory_match',
              difficulty,
              score: finalScore,
              maxScore: pairs.length * 25,
              correctCount: cleanPairs,
              totalCount: pairs.length,
              xpEarned: Math.max(15, cleanPairs * 8 + 10),
              subjectId: pairs[0]?.subjectId,
              lessonIds: Array.from(new Set(pairs.map((p) => p.lessonId))),
              mistakes: mistakeList,
            });
          })();
        }
      }, 340);
      timersRef.current.push(t);
    } else {
      playGameSound('wrong', muted);
      void encourageAnswer(false, { gameMuted: muted });
      setHearts((h) => Math.max(0, h - 1));
      setWrongPairUids(nextFlipped);
      setStatusLine('ليست متطابقة — حاول تذكّر موقعيهما');

      if (firstTile) {
        const pairA = pairs.find((p) => p.id === firstTile.pairId);
        if (pairA) {
          setMismatchMap((prev) => ({
            ...prev,
            [pairA.id]: {
              id: pairA.id,
              gameType: 'memory_match',
              subjectId: pairA.subjectId,
              subjectName: pairA.subjectName,
              lessonId: pairA.lessonId,
              lessonTitle: pairA.lessonTitle,
              sourcePage: pairA.sourcePage,
              prompt: `مطابقة (${pairA.pairTypeLabel}): «${pairA.leftText}»`,
              userAnswer: `طابقته مع «${secondTile.text}»`,
              correctAnswer: pairA.rightText,
              explanation: `الثنائي الصحيح في الكتاب: «${pairA.leftText}» ↔ «${pairA.rightText}».`,
            },
          }));
        }
      }

      const t = window.setTimeout(() => {
        setFlippedUids([]);
        setWrongPairUids([]);
        setLocked(false);
      }, 820);
      timersRef.current.push(t);
    }
  };

  return (
    <GameStageShell
      theme={theme}
      currentStep={matchedPairIds.length}
      totalSteps={pairs.length}
      progressLabel={`أزواج ${matchedPairIds.length}/${pairs.length} · محاولات ${attempts}`}
      score={score}
      hearts={hearts}
      muted={muted}
      onToggleMute={onToggleMute}
      onExit={onExit}
    >
      <ConfettiBurst active={celebrate} />

      <div className="flex-1 min-h-0 flex flex-col gap-2">
        {/* Compact Peek / Status Bar */}
        <div
          className={`shrink-0 rounded-2xl px-3.5 py-2 text-xs font-bold flex items-center justify-center gap-2 border ${
            peeking
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              : 'bg-white/80 dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
          }`}
        >
          {peeking && <Eye className="w-4 h-4 text-amber-600 shrink-0" />}
          <span className="truncate">{statusLine}</span>
        </div>

        {/* Full-Height Adaptive 3x4 / 4x4 Card Grid (Zero Scroll) */}
        <div className={`flex-1 min-h-0 grid gap-2 sm:gap-2.5 ${gridTemplateClass}`}>
          {tiles.map((tile, idx) => {
            const isMatched = matchedPairIds.includes(tile.pairId);
            const isWrong = wrongPairUids.includes(tile.uid);
            const isRevealed = peeking || isMatched || flippedUids.includes(tile.uid);

            return (
              <motion.button
                key={tile.uid}
                type="button"
                disabled={isMatched || peeking}
                onClick={() => handleTileTap(tile)}
                animate={isWrong ? { x: [0, -6, 6, -4, 4, 0] } : { x: 0 }}
                transition={{ duration: 0.25 }}
                className={`h-full w-full min-h-0 rounded-2xl border-2 p-1.5 sm:p-2.5 text-center flex flex-col items-center justify-center gap-0.5 sm:gap-1 overflow-hidden transition-transform active:scale-[0.97] ${
                  isMatched
                    ? 'border-emerald-500 bg-emerald-500 text-white shadow-sm'
                    : isWrong
                      ? 'border-rose-500 bg-rose-100 dark:bg-rose-950/60 text-rose-900 dark:text-rose-100'
                      : isRevealed
                        ? 'border-sky-500 bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-md'
                        : 'border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 hover:border-emerald-500 text-slate-500 dark:text-slate-400 shadow-sm'
                }`}
              >
                {isRevealed ? (
                  <>
                    <span
                      className={`text-[9px] sm:text-[10px] font-bold flex items-center gap-1 shrink-0 max-w-full ${
                        isMatched ? 'text-white/90' : 'text-slate-400 dark:text-slate-400'
                      }`}
                    >
                      {isMatched && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                      <span className="truncate max-w-full">{tile.pairTypeLabel}</span>
                    </span>
                    <span className="text-[10px] sm:text-xs font-extrabold leading-snug line-clamp-3 sm:line-clamp-4 break-words">
                      {tile.text}
                    </span>
                  </>
                ) : (
                  <>
                    <span className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center ${theme.badgeBg}`}>
                      <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </span>
                    <span className="font-mono-data text-[10px] sm:text-[11px] font-extrabold tabular-nums">
                      {idx + 1}
                    </span>
                  </>
                )}
              </motion.button>
            );
          })}
        </div>
      </div>
    </GameStageShell>
  );
};
