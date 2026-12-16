import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Gamepad2,
  Timer,
  UserCog,
} from 'lucide-react';
import { AccountSettingsModal } from './components/AccountSettingsModal';
import { AiLessonGeneratorModal } from './components/AiLessonGeneratorModal';
import { FarahAssistant } from './components/FarahAssistant';
import { FarahSpeechBubble } from './components/FarahSpeechBubble';
import { AiOrchestratorToast, LocalAiToggleControl } from './components/LocalAiControls';
import { MissingArabicVoiceModal } from './components/MissingArabicVoiceModal';
import { OfflineIndicator } from './components/PWAInstallButton';
import { SplashScreen } from './components/SplashScreen';
import { getAllSubjects, getSubjectsForStudent } from './data/curriculumCatalog';
import { CurriculumBrowser } from './pages/CurriculumBrowser';
import { LessonStudio } from './pages/LessonStudio';
import { MemoryGamesPage } from './pages/MemoryGamesPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { PomodoroPage, SmartMistakeReviewPage } from './pages/PomodoroAndTools';
import { ProgressDashboard } from './pages/ProgressDashboard';
import { hydrateUserApiKey } from './services/aiKeyVault';
import {
  findRelevantCardIndex,
  getEnrichedSubjectsForStudent,
  resolveLessonBySource,
  useLessonRepoRevision,
} from './services/lessonRepository';
import { voiceService } from './services/voiceService';
import {
  useActiveProfile,
  useActiveProgress,
  useAppStore,
  useSubjectLessonSource,
  useVoicePrefs,
} from './store/useAppStore';
import type { CurriculumLesson, CurriculumSubject, TermNumber } from './types/curriculum';

type ActiveRoute =
  | 'lessons'
  | 'games'
  | 'progress'
  | 'pomodoro'
  | 'mistakes'
  | 'profile_edit'
  | 'profile_create'
  | 'profile_switch';

export default function App() {
  const activeProfile = useActiveProfile();
  const progress = useActiveProgress();
  const {
    darkMode,
    fontScale,
    nightBeforeExamMode,
    pomodoroFocusRunning,
    reminderEnabled,
    reminderTime,
    splashSoundEnabled,
    hasOpenedBefore,
    markAppOpened,
  } = useAppStore();
  const voicePrefs = useVoicePrefs();

  const repoRev = useLessonRepoRevision();
  const [showSplash, setShowSplash] = useState(true);
  const canSkipSplashRef = useRef(hasOpenedBefore || Boolean(activeProfile));
  const [route, setRoute] = useState<ActiveRoute>('lessons');
  const [activeLessonCtx, setActiveLessonCtx] = useState<{
    subject: CurriculumSubject;
    lesson: CurriculumLesson;
    initialCard?: number;
  } | null>(null);
  const [gamesInitialFocus, setGamesInitialFocus] = useState<{
    subjectId: string;
    lessonId: string;
    nonce: number;
  } | null>(null);
  const [activeCardTitle, setActiveCardTitle] = useState('');
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [settingsFocusSection, setSettingsFocusSection] = useState<'ai_api' | 'content' | null>(null);
  const [isPlayingGame, setIsPlayingGame] = useState(false);

  const [activeSubjectSource] = useSubjectLessonSource(
    activeProfile?.level ?? 'middle',
    activeProfile?.grade ?? 1,
    activeLessonCtx?.subject.id ?? 'general'
  );

  const resolvedActiveLesson = useMemo(() => {
    if (!activeLessonCtx || !activeProfile) return null;
    void repoRev;
    const res = resolveLessonBySource({
      lessonId: activeLessonCtx.lesson.id,
      baseLesson: activeLessonCtx.lesson,
      preferredSource: activeSubjectSource,
      ctx: {
        level: activeProfile.level,
        grade: activeProfile.grade,
        stream: activeProfile.stream,
        subjectId: activeLessonCtx.subject.id,
        subjectName: activeLessonCtx.subject.name,
        term: activeLessonCtx.lesson.term,
      },
    });
    return res?.lesson ?? activeLessonCtx.lesson;
  }, [activeLessonCtx, activeProfile, activeSubjectSource, repoRev]);

  const greetedProfileRef = useRef<string | null>(null);

  // Attach first-gesture audio/speech unlock and hydrate encrypted API key vault into memory
  useEffect(() => {
    voiceService.attachGlobalSpeechUnlock();
    void hydrateUserApiKey();
  }, []);

  // Allow any screen (e.g., Farah offline/no-key notice) to jump straight to AI & API or Content Settings
  useEffect(() => {
    const onOpenSettings = (evt: Event) => {
      const detail = (evt as CustomEvent<{ section?: 'ai_api' | 'content' }>).detail;
      setSettingsFocusSection(detail?.section ?? 'ai_api');
      setShowAccountModal(true);
    };
    window.addEventListener('farah-settings:open', onOpenSettings);
    return () => {
      window.removeEventListener('farah-settings:open', onOpenSettings);
    };
  }, []);

  const handleSplashFinish = useCallback(() => {
    markAppOpened();
    setShowSplash(false);
  }, [markAppOpened]);

  // Personalized welcome or return-after-absence greeting once splash closes and user interacts
  useEffect(() => {
    if (showSplash || !activeProfile) return;
    if (greetedProfileRef.current === activeProfile.id) return;

    let cancelled = false;
    const triggerGreeting = () => {
      if (cancelled || greetedProfileRef.current === activeProfile.id) return;
      greetedProfileRef.current = activeProfile.id;

      // Detect absence >= 2 days using lastStudyDate
      let isAbsent = false;
      if (progress.lastStudyDate) {
        const lastMs = Date.parse(progress.lastStudyDate);
        if (!Number.isNaN(lastMs)) {
          const diffDays = (Date.now() - lastMs) / (1000 * 60 * 60 * 24);
          if (diffDays >= 2) isAbsent = true;
        }
      }

      voiceService.unlockSpeechOnGesture();
      void voiceService.encourageStudent({
        category: isAbsent ? 'return_absent' : 'welcome',
        profile: activeProfile,
        prefs: voicePrefs,
        nightBeforeExamMode,
        pomodoroFocusRunning,
        maxWaitMs: 3000,
      });
    };

    const timer = window.setTimeout(triggerGreeting, 350);
    const onFirstTap = () => {
      window.clearTimeout(timer);
      triggerGreeting();
      window.removeEventListener('pointerdown', onFirstTap);
    };
    window.addEventListener('pointerdown', onFirstTap, { passive: true, once: true });

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', onFirstTap);
    };
  }, [showSplash, activeProfile, progress.lastStudyDate, voicePrefs, nightBeforeExamMode, pomodoroFocusRunning]);

  // Sync Tailwind v4 .dark class and font scale CSS variable on root <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.style.setProperty('--app-font-scale', String(fontScale));
  }, [darkMode, fontScale]);

  // Check daily reminder minute tick when app is open
  useEffect(() => {
    if (!reminderEnabled) return;
    const interval = window.setInterval(() => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      if (hhmm === reminderTime && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification('حان وقت المراجعة الذكية!', {
          body: 'افتح تطبيق تعلم مع فرح لإكمال مراجعتك اليومية والحفاظ على سلسلتك.',
        });
      }
    }, 60000);
    return () => window.clearInterval(interval);
  }, [reminderEnabled, reminderTime]);

  const splashOverlay = showSplash ? (
    <SplashScreen
      studentName={activeProfile?.name}
      canSkip={canSkipSplashRef.current}
      soundEnabled={splashSoundEnabled}
      onFinish={handleSplashFinish}
    />
  ) : null;

  if (!activeProfile || route === 'profile_switch' || route === 'profile_create') {
    return (
      <>
        <OnboardingPage
          initialMode={route === 'profile_create' ? 'create' : 'list'}
          onDone={() => {
            setActiveLessonCtx(null);
            setRoute('lessons');
          }}
          onCancel={activeProfile ? () => setRoute('lessons') : undefined}
        />
        <OfflineIndicator />
        <FarahSpeechBubble />
        {splashOverlay}
      </>
    );
  }

  if (route === 'profile_edit') {
    return (
      <>
        <OnboardingPage
          editingProfile={activeProfile}
          onDone={() => setRoute('lessons')}
          onCancel={() => setRoute('lessons')}
        />
        <OfflineIndicator />
        <FarahSpeechBubble />
        {splashOverlay}
      </>
    );
  }

  const notifyAppNavigated = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('farah-app:navigated'));
    }
  };

  const openLesson = (
    subject: CurriculumSubject,
    lesson: CurriculumLesson,
    initialCard = 0
  ) => {
    notifyAppNavigated();
    setIsPlayingGame(false);
    setActiveLessonCtx({ subject, lesson, initialCard });
  };

  const handleOpenLessonById = (
    subjectId: string,
    lessonId: string,
    cardHintOrQuery?: number | string
  ) => {
    const studentSubjects = getEnrichedSubjectsForStudent(
      getSubjectsForStudent(activeProfile.level, activeProfile.grade, activeProfile.stream),
      activeProfile.level,
      activeProfile.grade,
      activeProfile.stream
    );
    const allSubjects = getEnrichedSubjectsForStudent(
      getAllSubjects(),
      activeProfile.level,
      activeProfile.grade,
      activeProfile.stream
    );

    const findLessonIn = (list: CurriculumSubject[]) => {
      for (const subj of list) {
        if (subjectId && subj.id !== subjectId) continue;
        for (const t of [1, 2, 3] as TermNumber[]) {
          const found = subj.lessonsByTerm[t]?.find((l) => l.id === lessonId);
          if (found) return { subject: subj, lesson: found };
        }
      }
      for (const subj of list) {
        for (const t of [1, 2, 3] as TermNumber[]) {
          const found = subj.lessonsByTerm[t]?.find((l) => l.id === lessonId);
          if (found) return { subject: subj, lesson: found };
        }
      }
      return null;
    };

    const match = findLessonIn(studentSubjects) ?? findLessonIn(allSubjects);
    const targetSubj =
      match?.subject ??
      studentSubjects.find((s) => s.id === subjectId) ??
      studentSubjects[0];
    if (!targetSubj) return;

    const preferredSource = useAppStore
      .getState()
      .getSubjectLessonSource(activeProfile.level, activeProfile.grade, targetSubj.id);

    const resolved = resolveLessonBySource({
      lessonId,
      baseLesson: match?.lesson,
      preferredSource,
      ctx: {
        level: activeProfile.level,
        grade: activeProfile.grade,
        stream: activeProfile.stream,
        subjectId: targetSubj.id,
        subjectName: targetSubj.name,
        term: match?.lesson.term ?? 1,
      },
    });

    const finalLesson = resolved?.lesson ?? match?.lesson;
    if (!finalLesson) return;

    const initialCard = findRelevantCardIndex(
      finalLesson,
      activeProfile.level,
      cardHintOrQuery
    );
    notifyAppNavigated();
    setIsPlayingGame(false);
    setActiveLessonCtx({ subject: targetSubj, lesson: finalLesson, initialCard });
  };

  const handlePlayGamesForLesson = (subject: CurriculumSubject, lesson: CurriculumLesson) => {
    notifyAppNavigated();
    setActiveLessonCtx(null);
    setActiveCardTitle('');
    setGamesInitialFocus({
      subjectId: subject.id,
      lessonId: lesson.id,
      nonce: Date.now(),
    });
    setRoute('games');
  };

  const navigate = (next: ActiveRoute) => {
    notifyAppNavigated();
    setIsPlayingGame(false);
    setActiveLessonCtx(null);
    setActiveCardTitle('');
    setRoute(next);
  };

  const mistakeCount = Object.keys(progress.mistakes).length;
  const hideChrome = (route === 'games' && isPlayingGame) || Boolean(activeLessonCtx);
  const hideAssistantFab = route === 'games' && isPlayingGame;

  return (
    <div
      className={
        hideChrome
          ? 'h-[100dvh] overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100'
          : 'min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-24 md:pb-12'
      }
    >
      {/* Compact 56px Top Header */}
      {!hideChrome && (
      <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-4">
          {/* Zone 1: Single text brand wordmark */}
          <button
            type="button"
            onClick={() => navigate('lessons')}
            className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0"
          >
            المراجعة الذكية
          </button>

          {/* Zone 2: 5 concise single-line nav links (desktop) */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-600 dark:text-slate-300">
            <button
              type="button"
              onClick={() => navigate('lessons')}
              className={`hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0 py-1 ${
                route === 'lessons' && !activeLessonCtx ? 'text-emerald-700 dark:text-emerald-400 underline underline-offset-8' : ''
              }`}
            >
              المواد والدروس
            </button>
            <button
              type="button"
              onClick={() => navigate('games')}
              className={`hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0 py-1 ${
                route === 'games' ? 'text-emerald-700 dark:text-emerald-400 underline underline-offset-8' : ''
              }`}
            >
              ألعاب الذاكرة
            </button>
            <button
              type="button"
              onClick={() => navigate('progress')}
              className={`hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0 py-1 ${
                route === 'progress' ? 'text-emerald-700 dark:text-emerald-400 underline underline-offset-8' : ''
              }`}
            >
              لوحة التقدم
            </button>
            <button
              type="button"
              onClick={() => navigate('pomodoro')}
              className={`hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0 py-1 ${
                route === 'pomodoro' ? 'text-emerald-700 dark:text-emerald-400 underline underline-offset-8' : ''
              }`}
            >
              مؤقت بومودورو
            </button>
            <button
              type="button"
              onClick={() => navigate('mistakes')}
              className={`hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0 py-1 tabular-nums ${
                route === 'mistakes' ? 'text-emerald-700 dark:text-emerald-400 underline underline-offset-8' : ''
              }`}
            >
              مراجعة الأخطاء{mistakeCount > 0 ? ` (${mistakeCount})` : ''}
            </button>
          </nav>

          {/* Zone 3: Local AI toggle + active source badge + Account & Settings trigger */}
          <div className="flex items-center gap-1.5 shrink-0">
            <LocalAiToggleControl variant="header" showBadge hideBadgeOnXs={false} />
            <button
              type="button"
              onClick={() => {
                setSettingsFocusSection(null);
                setShowAccountModal(true);
              }}
              aria-label="إعدادات الحساب وتغيير المستوى"
              title="إعدادات الحساب وتغيير المستوى"
              className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity shrink-0"
            >
              <UserCog className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>
      )}

      {/* Account Switcher, New Account, Level Switcher & AI/API Settings Modal (available on all screens) */}
      <AccountSettingsModal
        isOpen={showAccountModal}
        activeProfile={activeProfile}
        initialFocusSection={settingsFocusSection}
        onClose={() => {
          setShowAccountModal(false);
          setSettingsFocusSection(null);
        }}
        onSwitchDone={() => {
          setActiveLessonCtx(null);
          setIsPlayingGame(false);
        }}
        onCreateNewAccount={() => {
          setActiveLessonCtx(null);
          setRoute('profile_create');
        }}
        onEditFullProfile={() => {
          setActiveLessonCtx(null);
          setRoute('profile_edit');
        }}
        onManageAccounts={() => {
          setActiveLessonCtx(null);
          setRoute('profile_switch');
        }}
      />

      {/* Main Content Container (Single Document Scroll) */}
      <main
        className={
          hideChrome
            ? 'w-full h-full'
            : route === 'lessons' || route === 'games'
              ? 'max-w-6xl mx-auto px-3 sm:px-6 pt-2.5 sm:pt-4'
              : 'max-w-6xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8'
        }
      >
        {activeLessonCtx ? (
          <LessonStudio
            profile={activeProfile}
            subject={activeLessonCtx.subject}
            lesson={activeLessonCtx.lesson}
            initialCardIndex={activeLessonCtx.initialCard ?? 0}
            onBack={() => {
              setActiveLessonCtx(null);
              setActiveCardTitle('');
            }}
            onOpenMistakes={() => navigate('mistakes')}
            onActiveCardChange={setActiveCardTitle}
            onPlayGamesForLesson={handlePlayGamesForLesson}
          />
        ) : route === 'lessons' ? (
          <CurriculumBrowser
            key={`${activeProfile.id}-${activeProfile.level}-${activeProfile.grade}-${activeProfile.stream ?? ''}`}
            profile={activeProfile}
            onOpenLesson={openLesson}
            onOpenSmartMistakes={() => navigate('mistakes')}
          />
        ) : route === 'games' ? (
          <MemoryGamesPage
            key={`${activeProfile.id}-${activeProfile.level}-${activeProfile.grade}-${activeProfile.stream ?? ''}`}
            profile={activeProfile}
            onPlayingChange={setIsPlayingGame}
            initialLessonFocus={gamesInitialFocus}
            onReviewLesson={handleOpenLessonById}
          />
        ) : route === 'progress' ? (
          <ProgressDashboard
            key={`${activeProfile.id}-${activeProfile.level}-${activeProfile.grade}-${activeProfile.stream ?? ''}`}
            profile={activeProfile}
            onOpenMistakes={() => navigate('mistakes')}
          />
        ) : route === 'pomodoro' ? (
          <PomodoroPage profile={activeProfile} />
        ) : (
          <SmartMistakeReviewPage
            onBack={() => navigate('lessons')}
            onReviewLesson={handleOpenLessonById}
          />
        )}
      </main>

      {/* Mobile Thumb-Zone Bottom Tab Bar (hidden during active gameplay) */}
      {!hideChrome && (
      <nav
        aria-label="التنقل السريع"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center"
      >
        <button
          type="button"
          onClick={() => navigate('lessons')}
          className={`flex flex-col items-center justify-center h-full text-[11px] font-bold ${
            route === 'lessons' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
          }`}
        >
          <BookOpen className="w-5 h-5 mb-0.5" />
          <span>الدروس</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('games')}
          className={`flex flex-col items-center justify-center h-full text-[11px] font-bold ${
            route === 'games' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
          }`}
        >
          <Gamepad2 className="w-5 h-5 mb-0.5" />
          <span>الألعاب</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('progress')}
          className={`flex flex-col items-center justify-center h-full text-[11px] font-bold ${
            route === 'progress' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
          }`}
        >
          <BarChart3 className="w-5 h-5 mb-0.5" />
          <span>تقدمي</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('pomodoro')}
          className={`flex flex-col items-center justify-center h-full text-[11px] font-bold ${
            route === 'pomodoro' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
          }`}
        >
          <Timer className="w-5 h-5 mb-0.5" />
          <span>بومودورو</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('mistakes')}
          className={`flex flex-col items-center justify-center h-full text-[11px] font-bold ${
            route === 'mistakes' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
          }`}
        >
          <AlertTriangle className="w-5 h-5 mb-0.5" />
          <span>أخطائي ({mistakeCount})</span>
        </button>
      </nav>
      )}

      {!hideChrome && <OfflineIndicator />}
      {!hideAssistantFab && (
        <FarahAssistant
          profile={activeProfile}
          subject={activeLessonCtx?.subject}
          lesson={resolvedActiveLesson ?? activeLessonCtx?.lesson}
          cardTitle={activeLessonCtx ? activeCardTitle : undefined}
          mistakes={Object.values(progress.mistakes)}
        />
      )}
      <AiLessonGeneratorModal
        profile={activeProfile}
        onOpenGeneratedLesson={(subj, lsn) => {
          setIsPlayingGame(false);
          setActiveLessonCtx({ subject: subj, lesson: lsn, initialCard: 0 });
        }}
      />
      <FarahSpeechBubble />
      <AiOrchestratorToast />
      <MissingArabicVoiceModal readyToCheck={!showSplash} />
      {splashOverlay}
    </div>
  );
}
