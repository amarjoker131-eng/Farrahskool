import React, { useMemo, useState } from 'react';
import { Award, CalendarDays, Clock, Flame, TrendingUp, Trophy } from 'lucide-react';
import { getSubjectsForStudent } from '../data/curriculumCatalog';
import { BADGES_CATALOG, getLevelFromXp, useActiveProgress, useAppStore } from '../store/useAppStore';
import type { StudentProfile } from '../types/curriculum';

interface ProgressDashboardProps {
  profile: StudentProfile;
  onOpenMistakes: () => void;
}

const WEEK_DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export const ProgressDashboard: React.FC<ProgressDashboardProps> = ({
  profile,
  onOpenMistakes,
}) => {
  const progress = useActiveProgress();
  const updateProfile = useAppStore((s) => s.updateProfile);
  const [examDateInput, setExamDateInput] = useState(profile.examDate ?? '');

  const subjects = useMemo(
    () => getSubjectsForStudent(profile.level, profile.grade, profile.stream),
    [profile.level, profile.grade, profile.stream]
  );

  const subjectStats = useMemo(() => {
    return subjects.map((subj) => {
      const lessons = [
        ...(subj.lessonsByTerm?.[1] ?? []),
        ...(subj.lessonsByTerm?.[2] ?? []),
        ...(subj.lessonsByTerm?.[3] ?? []),
      ];
      const total = Math.max(lessons.length, 1);
      const mastered = lessons.filter((l) => progress.lessonStatus[l.id] === 'mastered').length;
      const inProgress = lessons.filter((l) => progress.lessonStatus[l.id] === 'in_progress').length;
      const pct = Math.round(((mastered + inProgress * 0.4) / total) * 100);
      const mistakesInSubj = Object.values(progress.mistakes).filter(
        (m) => m.subjectId === subj.id
      ).length;
      return {
        id: subj.id,
        name: subj.name,
        mastered,
        total: lessons.length,
        pct: Math.min(100, pct),
        minutes: progress.subjectMinutes[subj.id] || 0,
        mistakes: mistakesInSubj,
      };
    });
  }, [subjects, progress]);

  const totalMastered = subjectStats.reduce((acc, s) => acc + s.mastered, 0);
  const totalLessons = subjectStats.reduce((acc, s) => acc + s.total, 0);
  const overallPct = totalLessons > 0 ? Math.round((totalMastered / totalLessons) * 100) : 0;
  const weakSubjects = subjectStats.filter((s) => s.mistakes > 0 || s.pct < 40);

  const daysUntilExam = useMemo(() => {
    if (!profile.examDate) return null;
    const diff = new Date(profile.examDate).getTime() - Date.now();
    return Math.ceil(diff / (24 * 60 * 60 * 1000));
  }, [profile.examDate]);

  const weeklyPlan = useMemo(() => {
    const sorted = [...subjectStats].sort((a, b) => a.pct - b.pct);
    return WEEK_DAYS.map((day, idx) => {
      const subj = sorted[idx % Math.max(sorted.length, 1)];
      const isWeekend = idx === 4 || idx === 5;
      return {
        day,
        subjectName: subj?.name ?? 'مراجعة شاملة',
        task: isWeekend
          ? 'حل موضوع نموذجي + مراجعة الأخطاء والبطاقات'
          : daysUntilExam !== null && daysUntilExam <= 14
            ? 'ملخص ذكي + اختبار سريع (وضع ما قبل الامتحان)'
            : 'فهم الشرح + 10 بطاقات SM-2 + تمرين تطبيقي',
        duration: isWeekend ? '50 د' : '30 د',
      };
    });
  }, [subjectStats, daysUntilExam]);

  const handleSaveExamDate = (e: React.FormEvent) => {
    e.preventDefault();
    updateProfile(profile.id, { examDate: examDateInput || undefined });
  };

  return (
    <div className="space-y-8">
      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>نسبة الإتقان الكلية</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-2 tabular-nums">
            {overallPct}%
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {totalMastered} من {totalLessons} درس متقن
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>النقاط والمستوى</span>
            <Trophy className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-2 tabular-nums">
            {progress.xp}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            المستوى {getLevelFromXp(progress.xp)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>سلسلة الاستمرارية</span>
            <Flame className="w-4 h-4 text-rose-500" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-2 tabular-nums">
            {progress.streakDays} أيام
          </p>
          <p className="text-xs text-slate-500 mt-1">مواظبة يومية</p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>وقت المراجعة</span>
            <Clock className="w-4 h-4 text-sky-600" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-2 tabular-nums">
            {progress.studyMinutes} د
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {progress.pomodoroCompleted} جلسات بومودورو
          </p>
        </div>
      </section>

      {/* Subject Mastery Chart + Weaknesses */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="font-display text-lg font-bold">نسبة الإتقان حسب المادة</h2>
          <div className="space-y-4">
            {subjectStats.map((s) => (
              <div key={s.id} className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-bold text-slate-800 dark:text-slate-100">{s.name}</span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {s.pct}% · {s.minutes} د
                  </span>
                </div>
                <div className="h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                    style={{ width: `${Math.max(4, s.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold mb-2">نقاط تحتاج تعزيزاً</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              المواد ذات النسبة الأقل أو التي سجلت فيها أخطاء في الاختبارات:
            </p>
            <div className="space-y-2.5">
              {weakSubjects.slice(0, 4).map((w) => (
                <div
                  key={w.id}
                  className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-sm"
                >
                  <span className="font-semibold">{w.name}</span>
                  <span className="text-xs text-amber-700 dark:text-amber-300 font-bold tabular-nums">
                    {w.mistakes > 0 ? `${w.mistakes} أخطاء للمراجعة` : `${w.pct}% إتقان`}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {Object.keys(progress.mistakes).length > 0 && (
            <button
              type="button"
              onClick={onOpenMistakes}
              className="w-full py-3 rounded-xl bg-amber-500 text-white font-bold text-sm hover:bg-amber-600 transition-colors min-h-[48px]"
            >
              ابدأ جلسة تصحيح الأخطاء الذكية
            </button>
          )}
        </div>
      </section>

      {/* Weekly Exam Revision Planner */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <CalendarDays className="w-6 h-6 text-emerald-600 shrink-0" />
            <div>
              <h2 className="font-display text-lg font-bold">خطة المراجعة الأسبوعية المقترحة</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {daysUntilExam !== null
                  ? daysUntilExam > 0
                    ? `متبقي ${daysUntilExam} يوماً على موعد امتحاناتك — تم ترتيب الأولويات تلقائياً`
                    : 'وصلت لفترة الامتحانات! ركّز على الملخصات ومراجعة الأخطاء'
                  : 'أدخل تاريخ الامتحان القادم لتخصيص وتيرة خطتك الأسبوعية'}
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveExamDate} className="flex items-center gap-2">
            <input
              type="date"
              value={examDateInput}
              onChange={(e) => setExamDateInput(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm tabular-nums min-h-[42px]"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs sm:text-sm font-bold hover:bg-emerald-700 min-h-[42px]"
            >
              تحديث الموعد
            </button>
          </form>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {weeklyPlan.map((slot) => (
            <div
              key={slot.day}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-1.5"
            >
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="text-emerald-700 dark:text-emerald-400">{slot.day}</span>
                <span className="text-slate-500 tabular-nums">{slot.duration}</span>
              </div>
              <p className="font-bold text-sm text-slate-900 dark:text-white">{slot.subjectName}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{slot.task}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Badges */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h2 className="font-display text-lg font-bold">شارات الإنجاز والتحفيز</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {BADGES_CATALOG.map((badge) => {
            const unlocked = progress.badges.includes(badge.id);
            return (
              <div
                key={badge.id}
                className={`flex items-center gap-3 p-4 rounded-2xl border ${
                  unlocked
                    ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/60 dark:bg-emerald-950/30'
                    : 'border-slate-200 dark:border-slate-800 opacity-60'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    unlocked
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-bold text-sm text-slate-900 dark:text-white">{badge.title}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{badge.description}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
