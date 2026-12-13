import React, { useRef, useState } from 'react';
import { Camera, Check, GraduationCap, Plus, ShieldCheck, Trash2, User } from 'lucide-react';
import { curriculumLevels, curriculumStreams, getLevelLabel, getStreamLabel } from '../data/curriculumCatalog';
import { useAppStore } from '../store/useAppStore';
import type {
  EducationLevel,
  HighSchoolStream,
  StudentGender,
  StudentProfile,
} from '../types/curriculum';

import avatarExplorerImg from '../assets/images/avatar_primary_explorer_1797171060935.jpg';
import avatarScholarImg from '../assets/images/avatar_scholar_student_1797171060998.jpg';
import farahMascotImg from '../assets/images/farah_mascot_guide_1797171061656.jpg';
import heroStudyDeskImg from '../assets/images/hero_study_desk_1797171060495.jpg';

const PRESET_AVATARS = [
  { id: 'explorer', label: 'مستكشف', src: avatarExplorerImg },
  { id: 'scholar', label: 'مجتهد', src: avatarScholarImg },
  { id: 'farah', label: 'مع فرح', src: farahMascotImg },
];

interface OnboardingPageProps {
  editingProfile?: StudentProfile | null;
  initialMode?: 'list' | 'create';
  onDone?: () => void;
  onCancel?: () => void;
}

export const OnboardingPage: React.FC<OnboardingPageProps> = ({
  editingProfile,
  initialMode = 'list',
  onDone,
  onCancel,
}) => {
  const { profiles, createProfile, updateProfile, switchProfile, deleteProfile } = useAppStore();

  const [showForm, setShowForm] = useState<boolean>(
    Boolean(editingProfile) || initialMode === 'create' || profiles.length === 0
  );
  const [name, setName] = useState(editingProfile?.name ?? '');
  const [gender, setGender] = useState<StudentGender>(editingProfile?.gender ?? 'unspecified');
  const [level, setLevel] = useState<EducationLevel>(editingProfile?.level ?? 'middle');
  const [grade, setGrade] = useState<number>(editingProfile?.grade ?? 4);
  const [stream, setStream] = useState<HighSchoolStream>(editingProfile?.stream ?? 'se');
  const [examDate, setExamDate] = useState(editingProfile?.examDate ?? '');
  const [avatar, setAvatar] = useState(editingProfile?.avatar ?? PRESET_AVATARS[1].src);
  const [error, setError] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const levelMeta = curriculumLevels.find((l) => l.id === level) ?? curriculumLevels[0];
  const availableStreams = curriculumStreams.filter((s) => s.grades.includes(grade));

  const handleLevelChange = (nextLevel: EducationLevel) => {
    setLevel(nextLevel);
    const meta = curriculumLevels.find((l) => l.id === nextLevel);
    const defaultGrade = meta?.grades[meta.grades.length - 1]?.grade ?? 1;
    setGrade(defaultGrade);
    if (nextLevel === 'primary') {
      setAvatar(PRESET_AVATARS[0].src);
    } else if (!avatar.startsWith('data:')) {
      setAvatar(PRESET_AVATARS[1].src);
    }
    if (nextLevel === 'high') {
      const valid = curriculumStreams.filter((s) => s.grades.includes(defaultGrade));
      if (valid.length > 0 && !valid.some((v) => v.id === stream)) {
        setStream(valid[0].id);
      }
    }
  };

  const handleGradeChange = (nextGrade: number) => {
    setGrade(nextGrade);
    if (level === 'high') {
      const valid = curriculumStreams.filter((s) => s.grades.includes(nextGrade));
      if (valid.length > 0 && !valid.some((v) => v.id === stream)) {
        setStream(valid[0].id);
      }
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxSide = 220;
        const ratio = Math.min(maxSide / img.width, maxSide / img.height, 1);
        canvas.width = Math.round(img.width * ratio);
        canvas.height = Math.round(img.height * ratio);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setAvatar(canvas.toDataURL('image/jpeg', 0.8));
        }
      };
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('يرجى إدخال اسم التلميذ للمتابعة.');
      return;
    }
    setError('');
    const payload = {
      name: trimmed,
      gender,
      level,
      grade,
      stream: level === 'high' ? stream : undefined,
      avatar,
      examDate: examDate || undefined,
    };

    if (editingProfile) {
      updateProfile(editingProfile.id, payload);
    } else {
      createProfile(payload);
    }
    onDone?.();
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto">
        {!editingProfile && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch mb-8">
            <div className="lg:col-span-7 flex flex-col justify-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-10">
              <div className="flex items-center gap-3 mb-4">
                <img
                  src={farahMascotImg}
                  alt="فرح - رفيقة المراجعة الذكية"
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                />
                <div>
                  <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    تعلّم مع فرح · المنهاج الجزائري الرسمي
                  </p>
                  <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white text-balance">
                    المراجعة الذكية لكل أطوار التعليم
                  </h1>
                </div>
              </div>

              <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
                رفيقك الشخصي لمراجعة دروس الابتدائي والمتوسط والثانوي حسب الفصول الثلاثة، عبر ملخصات ذكية، بطاقات التكرار المتباعد، خرائط ذهنية، وتمارين نموذجية مع معلم ذكي يشجعك خطوة بخطوة.
              </p>

              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400 pt-4 border-t border-slate-100 dark:border-slate-800">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  بياناتك وصورتك محفوظة على جهازك فقط
                </span>
                <span aria-hidden="true">·</span>
                <span>يعمل بدون إنترنت للدروس المحفوظة</span>
                <span aria-hidden="true">·</span>
                <span>يدعم حسابات متعددة للإخوة</span>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-3xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-emerald-50 dark:bg-slate-900 min-h-[220px]">
              <img
                src={heroStudyDeskImg}
                alt="مكتب مراجعة منظم"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        )}

        {/* Saved Profiles Switcher if profiles already exist */}
        {!editingProfile && profiles.length > 0 && !showForm && (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
              <div>
                <h2 className="font-display text-xl font-bold">اختر ملف التلميذ للمتابعة</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  يمكن لكل فرد من العائلة الاحتفاظ بتقدمه الخاص على نفس الجهاز
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onCancel && (
                  <button
                    type="button"
                    onClick={onCancel}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[44px]"
                  >
                    رجوع
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowForm(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors min-h-[44px]"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة تلميذ جديد</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {profiles.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-emerald-500 dark:hover:border-emerald-500 transition-colors bg-slate-50/70 dark:bg-slate-800/40"
                >
                  <button
                    type="button"
                    onClick={() => {
                      switchProfile(p.id);
                      onDone?.();
                    }}
                    className="flex items-center gap-3 text-right flex-1 min-w-0 min-h-[48px]"
                  >
                    <img
                      src={p.avatar}
                      alt={p.name}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white truncate">{p.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {getLevelLabel(p.level, p.grade)}
                        {p.stream ? ` · ${getStreamLabel(p.stream)}` : ''}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteProfile(p.id)}
                    aria-label={`حذف ملف ${p.name}`}
                    className="p-2.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Registration / Edit Form */}
        {showForm && (
          <form
            onSubmit={handleSubmit}
            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6"
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-bold">
                    {editingProfile ? 'تعديل ملف التلميذ' : 'إنشاء ملف التلميذ'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    نكيّف الدروس وأسلوب الشرح تلقائياً حسب طورك الدراسي
                  </p>
                </div>
              </div>
              {!editingProfile && profiles.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 px-3 py-2"
                >
                  العودة للحسابات
                </button>
              )}
            </div>

            {error && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-4 py-3 text-sm font-medium text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Name */}
              <div>
                <label htmlFor="student-name" className="block text-sm font-bold mb-2">
                  اسم التلميذ <span className="text-rose-600">*</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="student-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="مثال: أمين بن علي"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-10 pl-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                </div>
              </div>

              {/* Exam date */}
              <div>
                <label htmlFor="exam-date" className="block text-sm font-bold mb-2">
                  تاريخ الامتحانات القادم (اختياري لخطة المراجعة)
                </label>
                <input
                  id="exam-date"
                  type="date"
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-3 text-base tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            {/* Optional Gender for Grammar-Accurate Voice Encouragement */}
            <div>
              <span className="block text-sm font-bold mb-2">
                صيغة التشجيع الصوتي (اختياري لضبط المذكر والمؤنث)
              </span>
              <div className="grid grid-cols-3 gap-2.5">
                {(
                  [
                    { id: 'male', label: 'ولد (أحسنتَ)' },
                    { id: 'female', label: 'بنت (أحسنتِ)' },
                    { id: 'unspecified', label: 'محايد' },
                  ] as Array<{ id: StudentGender; label: string }>
                ).map((item) => {
                  const active = gender === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setGender(item.id)}
                      className={`px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold transition-colors min-h-[44px] ${
                        active
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200'
                          : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Level */}
            <div>
              <span className="block text-sm font-bold mb-2.5">الطور التعليمي</span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {curriculumLevels.map((lvl) => {
                  const active = level === lvl.id;
                  return (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => handleLevelChange(lvl.id)}
                      className={`flex items-center justify-between px-4 py-3.5 rounded-2xl border text-right font-bold transition-colors min-h-[52px] ${
                        active
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span>{lvl.label}</span>
                      {active && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Grade */}
            <div>
              <span className="block text-sm font-bold mb-2.5">السنة الدراسية</span>
              <div className="flex flex-wrap gap-2.5">
                {levelMeta.grades.map((g) => {
                  const active = grade === g.grade;
                  return (
                    <button
                      key={g.grade}
                      type="button"
                      onClick={() => handleGradeChange(g.grade)}
                      className={`px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors min-h-[44px] ${
                        active
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-400'
                      }`}
                    >
                      {g.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* High School Stream */}
            {level === 'high' && (
              <div>
                <span className="block text-sm font-bold mb-2.5">الشعبة (التعليم الثانوي)</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {availableStreams.map((st) => {
                    const active = stream === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setStream(st.id)}
                        className={`flex items-center justify-between px-4 py-3 rounded-xl border text-sm font-semibold text-right transition-colors min-h-[48px] ${
                          active
                            ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200'
                            : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <span>{st.label}</span>
                        {active && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Avatar selector */}
            <div>
              <span className="block text-sm font-bold mb-2.5">صورة التلميذ (اختياري)</span>
              <div className="flex flex-wrap items-center gap-4">
                {PRESET_AVATARS.map((item) => {
                  const active = avatar === item.src;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setAvatar(item.src)}
                      className={`flex flex-col items-center gap-1.5 p-2 rounded-2xl border transition-colors ${
                        active
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                      }`}
                    >
                      <img
                        src={item.src}
                        alt={item.label}
                        referrerPolicy="no-referrer"
                        className="w-14 h-14 rounded-xl object-cover"
                      />
                      <span className="text-xs font-medium">{item.label}</span>
                    </button>
                  );
                })}

                {avatar.startsWith('data:') && (
                  <div className="flex flex-col items-center gap-1.5 p-2 rounded-2xl border border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50">
                    <img
                      src={avatar}
                      alt="صورتك الشخصية"
                      className="w-14 h-14 rounded-xl object-cover"
                    />
                    <span className="text-xs font-medium">صورتك</span>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  capture="user"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[52px]"
                >
                  <Camera className="w-4 h-4 text-emerald-600" />
                  <span>رفع من الجهاز أو الكاميرا</span>
                </button>
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-end gap-3">
              {(editingProfile || onCancel) && (
                <button
                  type="button"
                  onClick={() => (onCancel ? onCancel() : onDone?.())}
                  className="px-5 py-3 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[48px]"
                >
                  إلغاء
                </button>
              )}
              <button
                type="submit"
                className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-emerald-600 text-white text-base font-bold hover:bg-emerald-700 transition-colors min-h-[50px]"
              >
                {editingProfile ? 'حفظ التعديلات' : 'ابدأ المراجعة مع فرح'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
