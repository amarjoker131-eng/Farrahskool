import React, { useEffect, useRef, useState } from 'react';
import { Bell, BookOpen, CheckCircle2, Pause, Play, RotateCcw, Sparkles, Timer } from 'lucide-react';
import { openFarahAssistant } from '../components/FarahAssistant';
import { getSubjectsForStudent } from '../data/curriculumCatalog';
import { getEnrichedSubjectsForStudent, useLessonRepoRevision } from '../services/lessonRepository';
import { useVoiceEncouragement } from '../hooks/useVoiceEncouragement';
import { useActiveProgress, useAppStore } from '../store/useAppStore';
import type { StudentProfile } from '../types/curriculum';
import { MathText } from '../components/MathText';

interface PomodoroPageProps {
  profile: StudentProfile;
}

export const PomodoroPage: React.FC<PomodoroPageProps> = ({ profile }) => {
  const progress = useActiveProgress();
  const repoRev = useLessonRepoRevision();
  const {
    completePomodoro,
    reminderEnabled,
    reminderTime,
    setReminderSettings,
    setPomodoroFocusRunning,
  } = useAppStore();
  const { encourageEvent } = useVoiceEncouragement();

  const subjects = React.useMemo(
    () =>
      getEnrichedSubjectsForStudent(
        getSubjectsForStudent(profile.level, profile.grade, profile.stream),
        profile.level,
        profile.grade,
        profile.stream
      ),
    [profile.level, profile.grade, profile.stream, repoRev]
  );
  const [selectedSubjectId, setSelectedSubjectId] = useState(subjects[0]?.id ?? '');
  const [phase, setPhase] = useState<'focus' | 'break'>('focus');
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [notifStatus, setNotifStatus] = useState('');
  const focusCompletedTickRef = useRef(false);

  // Sync active focus timer state so voice encouragements stay silent while studying unless overridden
  useEffect(() => {
    setPomodoroFocusRunning(running && phase === 'focus');
    return () => {
      setPomodoroFocusRunning(false);
    };
  }, [running, phase, setPomodoroFocusRunning]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          if (phase === 'focus') {
            focusCompletedTickRef.current = true;
            completePomodoro(selectedSubjectId);
            setPhase('break');
            return 5 * 60;
          } else {
            setPhase('focus');
            return 25 * 60;
          }
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running, phase, selectedSubjectId, completePomodoro]);

  // Speak Pomodoro break encouragement cleanly after state updates to 'break'
  useEffect(() => {
    if (phase === 'break' && focusCompletedTickRef.current) {
      focusCompletedTickRef.current = false;
      void encourageEvent('break', { fallbackSound: true, maxWaitMs: 3200 });
    }
  }, [phase, encourageEvent]);

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');
  const totalPhaseSeconds = phase === 'focus' ? 25 * 60 : 5 * 60;
  const pct = Math.round(((totalPhaseSeconds - secondsLeft) / totalPhaseSeconds) * 100);

  const switchPhase = (next: 'focus' | 'break') => {
    setRunning(false);
    setPhase(next);
    setSecondsLeft(next === 'focus' ? 25 * 60 : 5 * 60);
  };

  const handleToggleReminder = async () => {
    if (reminderEnabled) {
      setReminderSettings(false, reminderTime);
      setNotifStatus('تم إيقاف التذكير اليومي.');
      return;
    }

    if (typeof Notification === 'undefined') {
      setReminderSettings(true, reminderTime);
      setNotifStatus('تم تفعيل التذكير داخل التطبيق (المتصفح لا يدعم إشعارات النظام).');
      return;
    }

    const perm = await Notification.requestPermission();
    setReminderSettings(true, reminderTime);
    if (perm === 'granted') {
      setNotifStatus(`تم تفعيل الإشعارات اليومية للساعة ${reminderTime}.`);
      new Notification('المراجعة الذكية — تعلم مع فرح', {
        body: 'تم تفعيل التذكير اليومي للمراجعة بنجاح!',
      });
    } else {
      setNotifStatus('تم حفظ التذكير محلياً، يرجى السماح بالإشعارات في المتصفح إذا رغبت بتنبيهات الخلفية.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Pomodoro Timer Card */}
      <section className="lg:col-span-7 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Timer className="w-6 h-6 text-emerald-600" />
            <div>
              <h1 className="font-display text-xl font-bold">مؤقت بومودورو للتركيز</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                25 دقيقة مراجعة مركزة ثم 5 دقائق راحة (+50 نقطة لكل جلسة)
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => switchPhase('focus')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold min-h-[38px] ${
                phase === 'focus'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              تركيز (25 د)
            </button>
            <button
              type="button"
              onClick={() => switchPhase('break')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold min-h-[38px] ${
                phase === 'break'
                  ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              راحة (5 د)
            </button>
          </div>
        </div>

        {/* Clock Display */}
        <div className="rounded-3xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 p-8 text-center space-y-4">
          <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
            {phase === 'focus' ? 'وقت التركيز والمراجعة' : 'استراحة قصيرة لتجديد النشاط'}
          </p>
          <div className="font-mono-data text-5xl sm:text-6xl font-extrabold tracking-tight text-slate-900 dark:text-white tabular-nums">
            {mins}:{secs}
          </div>
          <div className="max-w-sm mx-auto h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                phase === 'focus' ? 'bg-emerald-600' : 'bg-sky-500'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {/* Subject select + controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <select
            value={selectedSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            aria-label="المادة التي تراجعها"
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-3 text-sm font-semibold min-h-[48px]"
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setRunning((r) => !r)}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 min-h-[48px]"
            >
              {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{running ? 'إيقاف مؤقت' : 'ابدأ المؤقت'}</span>
            </button>
            <button
              type="button"
              onClick={() => switchPhase(phase)}
              aria-label="إعادة ضبط المؤقت"
              className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[48px] min-w-[48px] flex items-center justify-center"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          عدد جلسات التركيز المنجزة: <strong>{progress.pomodoroCompleted}</strong>
        </p>
      </section>

      {/* Daily Reminders */}
      <section className="lg:col-span-5 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-2.5">
          <Bell className="w-5 h-5 text-amber-500" />
          <h2 className="font-display text-lg font-bold">تذكيرات المراجعة اليومية</h2>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          اختر وقتاً ثابتاً يومياً لتلقي تنبيه يحافظ على سلسلتك المتواصلة دون نسيان.
        </p>

        <div>
          <label htmlFor="reminder-time" className="block text-xs font-bold mb-2">
            الساعة المفضلة للمراجعة
          </label>
          <input
            id="reminder-time"
            type="time"
            value={reminderTime}
            onChange={(e) => setReminderSettings(reminderEnabled, e.target.value)}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-3 text-base tabular-nums"
          />
        </div>

        <button
          type="button"
          onClick={handleToggleReminder}
          className={`w-full py-3.5 rounded-xl font-bold text-sm transition-colors min-h-[48px] ${
            reminderEnabled
              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
              : 'bg-emerald-600 text-white hover:bg-emerald-700'
          }`}
        >
          {reminderEnabled ? 'إيقاف التذكير اليومي' : 'تفعيل التذكير اليومي'}
        </button>

        {notifStatus && (
          <p className="text-xs text-emerald-700 dark:text-emerald-300 leading-relaxed">
            {notifStatus}
          </p>
        )}
      </section>
    </div>
  );
};

export const SmartMistakeReviewPage: React.FC<{
  onBack: () => void;
  onReviewLesson?: (subjectId: string, lessonId: string, cardHintOrQuery?: number | string) => void;
}> = ({ onBack, onReviewLesson }) => {
  const progress = useActiveProgress();
  const clearMistake = useAppStore((s) => s.clearMistake);

  const mistakes = Object.values(progress.mistakes).sort((a, b) => b.wrongCount - a.wrongCount);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<Record<string, boolean>>({});

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6">
        <div>
          <h1 className="font-display text-xl font-bold">مراجعة أخطائي الذكية</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            يعرض التطبيق الأسئلة التي أخطأت فيها سابقاً مرتبة حسب تكرار الخطأ لتصحيحها وإتقانها
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mistakes.length > 0 && (
            <button
              type="button"
              onClick={() => openFarahAssistant({ mode: 'mistakes' })}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-l from-emerald-600 to-sky-600 text-white text-xs sm:text-sm font-extrabold min-h-[44px] shadow-sm"
            >
              <Sparkles className="w-4 h-4" />
              <span>تحليل أخطائي مع فرح</span>
            </button>
          )}
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-bold min-h-[44px]"
          >
            العودة للدروس
          </button>
        </div>
      </div>

      {mistakes.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
          <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
          <h2 className="font-display text-lg font-bold">سجل أخطائك نظيف تماماً!</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            كلما أخطأت في سؤال أثناء الاختبار السريع سيظهر هنا لتراجعه وتتقنه.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {mistakes.map((rec) => {
            const q = rec.question;
            const userVal = selectedAnswers[q.id] ?? '';
            const isSolved = feedback[q.id];

            const handleVerify = () => {
              const ok =
                userVal.trim().replace(',', '.').toLowerCase() ===
                q.correctAnswer.trim().replace(',', '.').toLowerCase();
              setFeedback((prev) => ({ ...prev, [q.id]: ok }));
              if (ok) {
                setTimeout(() => clearMistake(q.id), 900);
              }
            };

            return (
              <div
                key={q.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between text-xs text-amber-700 dark:text-amber-400 font-bold tabular-nums">
                  <span>تكرر الخطأ {rec.wrongCount} مرات</span>
                  {rec.sourcePage && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      ص {rec.sourcePage}
                    </span>
                  )}
                </div>
                <p className="font-bold text-base">
                  <MathText text={q.question} />
                </p>

                {q.options && q.options.length > 0 && q.type !== 'order' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {q.options.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setSelectedAnswers((p) => ({ ...p, [q.id]: opt }))}
                        className={`p-3.5 rounded-xl border text-right text-sm font-semibold min-h-[48px] ${
                          userVal === opt
                            ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <MathText text={opt} />
                      </button>
                    ))}
                  </div>
                ) : (
                  <input
                    type="text"
                    value={userVal}
                    onChange={(e) => setSelectedAnswers((p) => ({ ...p, [q.id]: e.target.value }))}
                    placeholder="اكتب الإجابة الصحيحة..."
                    className="w-full max-w-md rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2.5 text-sm"
                  />
                )}

                {isSolved === false && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">
                    ليست دقيقة بعد — تلميح: <MathText text={q.explanation} />
                  </p>
                )}
                {isSolved === true && (
                  <p className="text-xs font-bold text-emerald-600">
                    أحسنت! تم تصحيح الخطأ وإزالته من القائمة (+15 نقطة).
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={!userVal}
                    onClick={handleVerify}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs sm:text-sm font-bold disabled:opacity-40 min-h-[44px]"
                  >
                    تحقق وصحح الخطأ
                  </button>
                  {onReviewLesson && (
                    <button
                      type="button"
                      onClick={() =>
                        onReviewLesson(rec.subjectId, rec.lessonId, rec.cardHint ?? q.question)
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold text-emerald-700 dark:text-emerald-300 hover:border-emerald-500 min-h-[44px]"
                    >
                      <BookOpen className="w-4 h-4" />
                      <span>راجع الدرس</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
