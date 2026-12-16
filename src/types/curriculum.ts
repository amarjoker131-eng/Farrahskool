export type EducationLevel = 'primary' | 'middle' | 'high';

export type HighSchoolStream =
  | 'st'   // جذع مشترك علوم وتكنولوجيا (1 ثانوي)
  | 'lit'  // جذع مشترك آداب (1 ثانوي)
  | 'se'   // علوم تجريبية
  | 'math' // رياضيات
  | 'tm'   // تقني رياضي
  | 'ge'   // تسيير واقتصاد
  | 'lp'   // آداب وفلسفة
  | 'lang'; // لغات أجنبية

export type TermNumber = 1 | 2 | 3;

export type LessonStatus = 'not_started' | 'in_progress' | 'mastered';

export type QuizQuestionType = 'mcq' | 'tf' | 'fill' | 'order' | 'match';

export interface MindMapBranch {
  id: string;
  label: string;
  note?: string;
  subItems: string[];
}

export interface MindMapNode {
  id: string;
  label: string;
  children: MindMapBranch[];
}

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  hint?: string;
}

export interface MnemonicItem {
  type: 'rhyme' | 'acronym' | 'story' | 'memory_palace' | string;
  title: string;
  content: string;
  tip?: string;
}

export interface QuizQuestion {
  id: string;
  type: QuizQuestionType;
  question: string;
  options?: string[];
  /** For 'match': pairs of [left, right]. For 'order': items in correct order are stored in correctAnswer joined by '||' or options shuffled. */
  matchPairs?: Array<{ left: string; right: string }>;
  correctAnswer: string;
  explanation: string;
}

export interface ExerciseItem {
  id: string;
  difficulty: 'easy' | 'medium' | 'hard';
  examStyle?: string;
  statement: string;
  steps: string[];
  finalAnswer: string;
}

export interface VisualNoteItem {
  title: string;
  caption: string;
  diagramType?: 'process' | 'comparison' | 'bars' | 'svg_geometry' | 'svg_circuit';
  items: Array<{ label: string; value: string }>;
}

export interface ExplanationSection {
  heading: string;
  body: string;
  algerianExample: string;
}

export interface TimelineEntry {
  date: string;
  event: string;
  significance: string;
}

export interface KeyTermEntry {
  term: string;
  category: 'مصطلح' | 'شخصية' | 'مكان' | string;
  definition: string;
}

export interface DocumentAnalysisExercise {
  title: string;
  documentSource: string;
  documentText: string;
  questions: Array<{
    question: string;
    modelAnswer: string;
  }>;
}

export interface MapExerciseRegion {
  id: string;
  name: string;
  x: number; // percentage 0..100
  y: number; // percentage 0..100
  hint?: string;
}

export interface MapExerciseData {
  title: string;
  instructions: string;
  regions: MapExerciseRegion[];
}

export type LessonSourceType = 'book' | 'updated' | 'ai';

export interface UnifiedQuestionItem extends QuizQuestion {
  questionId: string;
  lessonId: string;
  difficulty: GameDifficulty;
  sourcePage?: string;
  cardHint?: number;
}

export interface LessonGameData {
  timelineEvents?: TimelineEntry[];
  matchingPairs?: Array<{ left: string; right: string; label?: string }>;
  mapRegions?: MapExerciseRegion[];
  fillSentences?: Array<{ sentence: string; answer: string; explanation?: string }>;
  tfStatements?: Array<{ statement: string; isTrue: boolean; explanation?: string }>;
}

export interface LessonVersionEntry {
  version: number;
  source: LessonSourceType;
  updatedAt: number;
  summaryNote?: string;
  lessonSnapshot: Omit<CurriculumLesson, 'versions'>;
}

export interface CurriculumLesson {
  id: string;
  title: string;
  term: TermNumber;
  estimatedMinutes: number;
  isAiGenerated?: boolean;
  hasFullContent?: boolean;
  source?: LessonSourceType;
  version?: number;
  updatedAt?: number;
  approved?: boolean;
  needsReview?: boolean;
  level?: EducationLevel;
  grade?: number;
  stream?: HighSchoolStream;
  subjectId?: string;
  unitTitle?: string;
  domainCompetency?: string;
  sourcePage?: string;
  pdfPage?: number;
  pdfUrl?: string;
  pdfMaxPages?: number;
  pdfDownloadName?: string;
  missingPagesNote?: string;
  termReviewNote?: string;
  strictBookOnly?: boolean;
  objectives: string[];
  summary: string[];
  explanation: {
    intro: string;
    sections: ExplanationSection[];
  };
  timeline?: TimelineEntry[];
  keyTerms?: KeyTermEntry[];
  mindMap: MindMapNode;
  flashcards: FlashcardItem[];
  mnemonics: MnemonicItem[];
  quiz: QuizQuestion[];
  questionBank?: UnifiedQuestionItem[];
  gameData?: LessonGameData;
  versions?: LessonVersionEntry[];
  exercises: ExerciseItem[];
  documentAnalysis?: DocumentAnalysisExercise;
  mapExercise?: MapExerciseData | null;
  commonMistakes?: string[];
  visualNotes?: VisualNoteItem[];
}

export interface CurriculumSubject {
  id: string;
  name: string;
  language: 'ar' | 'fr' | 'en';
  colorKey: 'emerald' | 'sky' | 'amber' | 'indigo' | 'rose' | 'teal';
  levels: EducationLevel[];
  grades?: number[];
  streams?: HighSchoolStream[];
  descriptionNote?: string;
  lessonsByTerm: {
    1: CurriculumLesson[];
    2: CurriculumLesson[];
    3: CurriculumLesson[];
  };
}

export interface CurriculumMetadata {
  levels: Array<{
    id: EducationLevel;
    label: string;
    grades: Array<{ grade: number; label: string }>;
  }>;
  streams: Array<{
    id: HighSchoolStream;
    label: string;
    grades: number[];
  }>;
  subjects: CurriculumSubject[];
}

export type StudentGender = 'male' | 'female' | 'unspecified';

export type VoiceEncouragementMode = 'auto' | 'full' | 'moderate';

export interface VoicePreferences {
  enabled: boolean;
  mode: VoiceEncouragementMode;
  volume: number;
  rate: number;
  voiceURI: string;
  darijaEnabled: boolean;
  allowInExamMode: boolean;
  cloudTtsEnabled: boolean;
  appMuted: boolean;
}

export interface StudentProfile {
  id: string;
  name: string;
  gender?: StudentGender;
  level: EducationLevel;
  grade: number;
  stream?: HighSchoolStream;
  avatar: string;
  examDate?: string;
  createdAt: number;
}

export interface SM2CardState {
  repetitions: number;
  interval: number;
  easeFactor: number;
  nextReviewAt: number;
  lastReviewedAt: number;
}

export interface MistakeRecord {
  lessonId: string;
  subjectId: string;
  questionId: string;
  question: QuizQuestion;
  wrongCount: number;
  lastWrongAt: number;
  sourcePage?: string;
  cardHint?: number;
}

export interface LessonQuizStat {
  answered: number;
  correct: number;
  lastAnsweredAt: number;
}

export interface LessonGameStat {
  rounds: number;
  totalAccuracy: number;
  bestScore: number;
  lastPlayedAt: number;
}

export type MemoryGameType =
  | 'timeline_order'
  | 'who_am_i'
  | 'map_challenge'
  | 'memory_match'
  | 'fill_blank'
  | 'speed_tf';

export type GameDifficulty = 'easy' | 'medium' | 'hard';

export interface GameMissedItem {
  id: string;
  gameType: MemoryGameType;
  subjectId: string;
  subjectName: string;
  lessonId: string;
  lessonTitle: string;
  sourcePage?: string;
  prompt: string;
  correctAnswer: string;
  explanation: string;
  wrongCount: number;
  streakCorrect: number;
  lastWrongAt: number;
  nextReviewAt: number;
}

export interface LessonCardProgress {
  currentCard: number;
  maxCard: number;
  totalCards: number;
  updatedAt: number;
}

export interface StudentProgress {
  lessonStatus: Record<string, LessonStatus>;
  xp: number;
  streakDays: number;
  lastStudyDate: string;
  studyMinutes: number;
  subjectMinutes: Record<string, number>;
  flashcardsSM2: Record<string, SM2CardState>;
  mistakes: Record<string, MistakeRecord>;
  badges: string[];
  pomodoroCompleted: number;
  dailyChallengeDate?: string;
  dailyChallengeDone?: boolean;
  downloadedLessonIds: string[];
  gameMissedItems?: Record<string, GameMissedItem>;
  gameHighScores?: Partial<Record<MemoryGameType, number>>;
  gamesCompleted?: number;
  lessonCardProgress?: Record<string, LessonCardProgress>;
  lessonQuizStats?: Record<string, LessonQuizStat>;
  lessonGameStats?: Record<string, LessonGameStat>;
  lastOpenedLesson?: {
    subjectId: string;
    lessonId: string;
    updatedAt: number;
  };
}

export type AssistantVoiceSource = 'device' | 'ai';

export type FarahActionMode =
  | 'chat'
  | 'oral_quiz'
  | 'feynman'
  | 'mistakes'
  | 'rapid_review'
  | 'study_artifacts';

export interface OralEvaluationResult {
  score: number;
  whatWasRight: string[];
  whatToFix: string[];
  encouragement: string;
}

export interface MistakeAnalysisResult {
  summary: string;
  studyPlan: string[];
  focusedExercises: Array<{
    question: string;
    hint: string;
    answer: string;
  }>;
  encouragement: string;
}

export interface FarahChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: FarahActionMode;
  createdAt: number;
  oralEval?: OralEvaluationResult;
  mistakePlan?: MistakeAnalysisResult;
  source?: 'online' | 'local';
  modelUsed?: string;
  localReason?: string;
  localReasonCode?: 'no_key' | 'offline' | 'manual_local' | 'online_failed';
}

export interface AssistantPreferences {
  enabled: boolean;
  micEnabled: boolean;
  voiceSource: AssistantVoiceSource;
  autoSpeakReplies?: boolean;
  speechRate: number;
  shareFirstNameWithAi: boolean;
  parentalModeEnabled: boolean;
  parentalDailyMinutesLimit: number;
}

export interface AssistantUsageToday {
  date: string;
  seconds: number;
}

export type AiProviderId =
  | 'app_server'
  | 'google_gemini'
  | 'groq'
  | 'openrouter'
  | 'custom_openai';

export interface AiModelOption {
  id: string;
  label: string;
  freeTier: boolean;
  note?: string;
}

export interface AiProviderConfig {
  provider: AiProviderId;
  model: string;
  customBaseUrl: string;
  persistKeyOnDevice: boolean;
}

export type AiResponderMode = 'auto' | 'online_only' | 'local_only';

