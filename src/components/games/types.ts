import type { GameDifficulty, GameMissedItem, MemoryGameType } from '../../types/curriculum';

export interface RoundMistakeDetail {
  id: string;
  gameType: MemoryGameType;
  subjectId: string;
  subjectName: string;
  lessonId: string;
  lessonTitle: string;
  sourcePage?: string;
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  explanation: string;
}

export interface GameRoundOutcome {
  gameType: MemoryGameType;
  difficulty: GameDifficulty;
  score: number;
  maxScore: number;
  correctCount: number;
  totalCount: number;
  xpEarned: number;
  subjectId?: string;
  lessonIds?: string[];
  mistakes: RoundMistakeDetail[];
  /** For Memory Match or targeted retries: IDs answered cleanly */
  resolvedIds?: string[];
}

export type MissedItemInput = Omit<
  GameMissedItem,
  'wrongCount' | 'streakCorrect' | 'lastWrongAt' | 'nextReviewAt'
>;
