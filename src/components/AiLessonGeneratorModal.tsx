import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Camera,
  CheckCircle2,
  FileText,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  curriculumLevels,
  curriculumStreams,
  getSubjectsForStudent,
} from '../data/curriculumCatalog';
import {
  AIOrchestrator,
  AiOrchestratorUnavailableError,
  useAiOrchestrator,
} from '../services/AIOrchestrator';
import {
  getEnrichedSubjectsForStudent,
  saveAiGeneratedLessonToRepo,
} from '../services/lessonRepository';
import { useAppStore } from '../store/useAppStore';
import type {
  CurriculumLesson,
  CurriculumSubject,
  EducationLevel,
  HighSchoolStream,
  StudentProfile,
  TermNumber,
} from '../types/curriculum';
import { LessonSourceBadge } from './LessonSourceControl';
import { OnlineUnavailableNotice } from './LocalAiControls';

export interface FarahGeneratorOpenDetail {
  level?: EducationLevel;
  grade?: number;
  stream?: HighSchoolStream;
  subjectId?: string;
  subjectName?: string;
  term?: TermNumber;
  lessonId?: string;
  lessonTitle?: string;
  prefillTextbookText?: string;
}

export function openAiLessonGenerator(detail?: FarahGeneratorOpenDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<FarahGeneratorOpenDetail>('farah-generator:open', { detail })
  );
}

async function compressImageFileToBase64(
  file: File
): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('تعذر تحميل الصورة المختارة.'));
      img.onload = () => {
        const maxWidth = 1280;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('تعذر معالجة الصورة في المتصفح.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.82);
        const commaIdx = compressedDataUrl.indexOf(',');
        const base64 = commaIdx >= 0 ? compressedDataUrl.slice(commaIdx + 1) : '';
        resolve({
          base64,
          mimeType: 'image/jpeg',
          previewUrl: compressedDataUrl,
        });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

interface AiLessonGeneratorModalProps {
  profile: StudentProfile;
  onOpenGeneratedLesson?: (subject: CurriculumSubject, lesson: CurriculumLesson) => void;
}

export const AiLessonGeneratorModal: React.FC<AiLessonGeneratorModalProps> = ({
  profile,
  onOpenGeneratedLesson,
}) => {
  const orchestrator = useAiOrchestrator();
  const setSubjectLessonSource = useAppStore((s) => s.setSubjectLessonSource);

  const [isOpen, setIsOpen] = useState(false);
  const [stage, setStage] = useState<'form' | 'preview'>('form');

  const [level, setLevel] = useState<EducationLevel>(profile.level);
  const [grade, setGrade] = useState<number>(profile.grade);
  const [stream, setStream] = useState<HighSchoolStream>(profile.stream ?? 'se');
  const [subjectId, setSubjectId] = useState<string>('');
  const [term, setTerm] = useState<TermNumber>(1);
  const [lessonIdOverride, setLessonIdOverride] = useState<string>('');
  const [lessonTitle, setLessonTitle] = useState<string>('');
  const [textbookText, setTextbookText] = useState<string>('');
  const [imageAttachment, setImageAttachment] = useState<{
    base64: string;
    mimeType: string;
    previewUrl: string;
    fileName: string;
  } | null>(null);

  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [unavailableErr, setUnavailableErr] = useState<AiOrchestratorUnavailableError | null>(null);
  const [previewLesson, setPreviewLesson] = useState<CurriculumLesson | null>(null);
  const [processingImage, setProcessingImage] = useState(false);

  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const subjects = useMemo(() => {
    const base = getSubjectsForStudent(level, grade, level === 'high' ? stream : undefined);
    return getEnrichedSubjectsForStudent(base, level, grade, level === 'high' ? stream : undefined);
  }, [level, grade, stream]);

  const activeSubject = useMemo(
    () => subjects.find((s) => s.id === subjectId) ?? subjects[0] ?? null,
    [subjects, subjectId]
  );

  useEffect(() => {
    const onOpen = (evt: Event) => {
      const detail = (evt as CustomEvent<FarahGeneratorOpenDetail | undefined>).detail ?? {};
      const nextLevel = detail.level ?? profile.level;
      const nextGrade = detail.grade ?? profile.grade;
      const nextStream = detail.stream ?? profile.stream ?? 'se';
      const nextSubjects = getSubjectsForStudent(
        nextLevel,
        nextGrade,
        nextLevel === 'high' ? nextStream : undefined
      );

      setLevel(nextLevel);
      setGrade(nextGrade);
      setStream(nextStream);
      setSubjectId(
        detail.subjectId && nextSubjects.some((s) => s.id === detail.subjectId)
          ? detail.subjectId
          : nextSubjects[0]?.id ?? ''
      );
      setTerm(detail.term ?? 1);
      setLessonIdOverride(detail.lessonId ?? '');
      setLessonTitle(detail.lessonTitle ?? '');
      setTextbookText(detail.prefillTextbookText ?? '');
      setImageAttachment(null);
      setPreviewLesson(null);
      setErrorMsg(null);
      setUnavailableErr(null);
      setStage('form');
      setIsOpen(true);
    };

    window.addEventListener('farah-generator:open', onOpen);
    return () => window.removeEventListener('farah-generator:open', onOpen);
  }, [profile.level, profile.grade, profile.stream]);

  useEffect(() => {
    if (!isOpen) return;
    window.dispatchEvent(new CustomEvent('farah-fab:suppress', { detail: true }));
    return () => {
      window.dispatchEvent(new CustomEvent('farah-fab:suppress', { detail: false }));
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const levelMeta = curriculumLevels.find((l) => l.id === level) ?? curriculumLevels[0];
  const availableStreams = curriculumStreams.filter((s) => s.grades.includes(grade));

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setProcessingImage(true);
    try {
      const compressed = await compressImageFileToBase64(file);
      setImageAttachment({
        ...compressed,
        fileName: file.name,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر معالجة صورة الصفحة.');
    } finally {
      setProcessingImage(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const handleGenerate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanTitle = lessonTitle.trim();
    if (!cleanTitle) {
      setErrorMsg('اكتب عنوان الدرس أولاً.');
      return;
    }
    if (!activeSubject) {
      setErrorMsg('اختر مادة دراسية صالحة.');
      return;
    }

    setErrorMsg(null);
    setUnavailableErr(null);
    setGenerating(true);

    const targetLessonId =
      lessonIdOverride.trim() ||
      `ai_${activeSubject.id}_t${term}_${Date.now().toString(36)}`;

    try {
      const generated = await AIOrchestrator.generateLesson({
        level,
        grade,
        stream: level === 'high' ? stream : undefined,
        subjectId: activeSubject.id,
        subjectName: activeSubject.name,
        term,
        lessonId: targetLessonId,
        lessonTitle: cleanTitle,
        language: activeSubject.language ?? 'ar',
        textbookText: textbookText.trim() || undefined,
        textbookImageBase64: imageAttachment?.base64,
        textbookImageMimeType: imageAttachment?.mimeType,
      });
      setPreviewLesson(generated);
      setStage('preview');
    } catch (err) {
      if (AIOrchestrator.isStaleOrCancelledError(err)) return;
      if (err instanceof AiOrchestratorUnavailableError) {
        setUnavailableErr(err);
      }
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر توليد الدرس بالذكاء الاصطناعي حالياً.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleCommitSave = (options: { promoteToUpdated: boolean; openAfter: boolean }) => {
    if (!previewLesson || !activeSubject) return;

    const saved = saveAiGeneratedLessonToRepo(
      previewLesson,
      {
        level,
        grade,
        stream: level === 'high' ? stream : undefined,
        subjectId: activeSubject.id,
        subjectName: activeSubject.name,
        term,
      },
      {
        approved: options.promoteToUpdated,
        promoteToUpdated: options.promoteToUpdated,
        summaryNote: options.promoteToUpdated
          ? 'توليد ومراجعة واعتماد في آخر تحديث'
          : 'مسودة مولّدة بالذكاء الاصطناعي',
      }
    );

    setSubjectLessonSource(
      level,
      grade,
      activeSubject.id,
      options.promoteToUpdated ? 'updated' : 'ai'
    );

    setIsOpen(false);
    if (options.openAfter && onOpenGeneratedLesson) {
      onOpenGeneratedLesson(activeSubject, saved);
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="توليد درس متكامل بالذكاء الاصطناعي"
      onClick={() => !generating && setIsOpen(false)}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-indigo-50/70 dark:bg-indigo-950/30 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                {stage === 'form' ? 'ولّد درساً متكاملاً بالذكاء الاصطناعي' : 'مراجعة الدرس المولّد قبل الحفظ'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                يبني تلقائياً: الملخص، الشرح، 10 بطاقات، 10 أسئلة اختبار، وبيانات الألعاب
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={generating}
            onClick={() => setIsOpen(false)}
            aria-label="إغلاق مولد الدروس"
            className="p-2 rounded-xl bg-white/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-rose-100 hover:text-rose-700 min-h-[38px] min-w-[38px] flex items-center justify-center disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {unavailableErr && (
            <OnlineUnavailableNotice
              message={unavailableErr.message}
              onOpenSettings={() => {
                setIsOpen(false);
                AIOrchestrator.openSettingsForApiKey();
              }}
            />
          )}

          {errorMsg && !unavailableErr && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 flex items-start gap-2 text-xs font-bold text-rose-800 dark:text-rose-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          {stage === 'form' ? (
            <form onSubmit={handleGenerate} className="space-y-3.5">
              {/* Context row: Level, Grade, Term */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">الطور</span>
                  <select
                    value={level}
                    onChange={(e) => {
                      const nextLvl = e.target.value as EducationLevel;
                      setLevel(nextLvl);
                      const meta = curriculumLevels.find((l) => l.id === nextLvl);
                      const nextG = meta?.grades[0]?.grade ?? 1;
                      setGrade(nextG);
                    }}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold min-h-[40px]"
                  >
                    {curriculumLevels.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">السنة</span>
                  <select
                    value={grade}
                    onChange={(e) => setGrade(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold min-h-[40px]"
                  >
                    {levelMeta.grades.map((g) => (
                      <option key={g.grade} value={g.grade}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">الفصل</span>
                  <select
                    value={term}
                    onChange={(e) => setTerm(Number(e.target.value) as TermNumber)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold min-h-[40px]"
                  >
                    <option value={1}>الفصل الأول</option>
                    <option value={2}>الفصل الثاني</option>
                    <option value={3}>الفصل الثالث</option>
                  </select>
                </label>
              </div>

              {level === 'high' && availableStreams.length > 0 && (
                <label className="block space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">الشعبة</span>
                  <select
                    value={stream}
                    onChange={(e) => setStream(e.target.value as HighSchoolStream)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold min-h-[40px]"
                  >
                    {availableStreams.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {/* Subject & Lesson Title */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">المادة</span>
                  <select
                    value={activeSubject?.id ?? ''}
                    onChange={(e) => setSubjectId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold min-h-[42px]"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    عنوان الدرس
                  </span>
                  <input
                    type="text"
                    required
                    value={lessonTitle}
                    onChange={(e) => setLessonTitle(e.target.value)}
                    placeholder="مثال: المقاومة الشعبية المنظمة للأمير عبد القادر"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold min-h-[42px]"
                  />
                </label>
              </div>

              {/* Optional Textbook Text Excerpt */}
              <label className="block space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-emerald-600" />
                    <span>نص مقتطف من الكتاب المدرسي (اختياري — يُحسّن الدقة)</span>
                  </span>
                  {textbookText && (
                    <button
                      type="button"
                      onClick={() => setTextbookText('')}
                      className="text-[11px] font-bold text-rose-600 hover:underline"
                    >
                      مسح النص
                    </button>
                  )}
                </div>
                <textarea
                  rows={4}
                  value={textbookText}
                  onChange={(e) => setTextbookText(e.target.value)}
                  placeholder="الصق هنا فقرات الدرس أو التواريخ والمصطلحات من كتاب التلميذ أو ملف PDF ليعتمد عليها النموذج حصراً..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 px-3 py-2 text-xs leading-relaxed"
                />
              </label>

              {/* Optional Textbook Page Photo */}
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <Camera className="w-4 h-4 text-indigo-600" />
                    <span>صورة صفحة من الكتاب أو الدفتر (اختياري)</span>
                  </div>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImagePick}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={processingImage}
                    onClick={() => imageInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 text-[11px] font-extrabold hover:bg-indigo-50 min-h-[34px]"
                  >
                    {processingImage ? 'جارٍ الضغط...' : imageAttachment ? 'تغيير الصورة' : 'اختر صورة'}
                  </button>
                </div>

                {imageAttachment && (
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={imageAttachment.previewUrl}
                        alt="معاينة صفحة الكتاب"
                        className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                          {imageAttachment.fileName}
                        </p>
                        <p className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">
                          تم ضغط الصورة بنجاح وجاهزة للإرسال
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setImageAttachment(null)}
                      aria-label="إزالة الصورة"
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {orchestrator.aiMode === 'local_only' && (
                <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                  ملاحظة: أنت الآن في «الوضع المحلي فقط». لتوليد درس جديد بالذكاء الاصطناعي فعّل الوضع التلقائي أو الإنترنت.
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => setIsOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 min-h-[42px]"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={generating || !lessonTitle.trim()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold min-h-[42px] shadow-sm"
                >
                  {generating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>جارٍ توليد الدرس ومراجعته...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>توليد الدرس الآن</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            previewLesson && (
              <div className="space-y-4">
                {/* Preview Banner */}
                <div className="rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/35 p-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <LessonSourceBadge source="ai" approved={false} />
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        {activeSubject?.name} · الفصل {term}
                      </span>
                    </div>
                    <h3 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                      {previewLesson.title}
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => setStage('form')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>تعديل المدخلات</span>
                  </button>
                </div>

                {/* Counts Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2.5">
                    <p className="text-base font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {previewLesson.summary.length}
                    </p>
                    <p className="text-[11px] font-bold text-slate-500">نقاط ملخص</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2.5">
                    <p className="text-base font-extrabold text-sky-700 dark:text-sky-400 tabular-nums">
                      {previewLesson.flashcards.length}
                    </p>
                    <p className="text-[11px] font-bold text-slate-500">بطاقة مراجعة</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2.5">
                    <p className="text-base font-extrabold text-indigo-700 dark:text-indigo-400 tabular-nums">
                      {previewLesson.quiz.length}
                    </p>
                    <p className="text-[11px] font-bold text-slate-500">سؤال اختبار</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2.5">
                    <p className="text-base font-extrabold text-amber-700 dark:text-amber-400 tabular-nums">
                      {(previewLesson.keyTerms?.length ?? 0) + (previewLesson.timeline?.length ?? 0)}
                    </p>
                    <p className="text-[11px] font-bold text-slate-500">مصطلح وتاريخ</p>
                  </div>
                </div>

                {/* Review Summary & Sample Preview */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3 max-h-64 overflow-y-auto">
                  <div>
                    <p className="text-xs font-extrabold text-slate-800 dark:text-slate-100 mb-1.5 flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-emerald-600" />
                      <span>معاينة الملخص</span>
                    </p>
                    <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300 list-disc pr-4">
                      {previewLesson.summary.slice(0, 5).map((pt, idx) => (
                        <li key={idx}>{pt}</li>
                      ))}
                    </ul>
                  </div>

                  {previewLesson.explanation.sections[0] && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                      <p className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                        {previewLesson.explanation.sections[0].heading}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-3">
                        {previewLesson.explanation.sections[0].body}
                      </p>
                    </div>
                  )}

                  {previewLesson.quiz[0] && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                      <p className="text-[11px] font-extrabold text-indigo-700 dark:text-indigo-300">
                        نموذج سؤال ({previewLesson.quiz.length} أسئلة جاهزة للاختبار والألعاب):
                      </p>
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-0.5">
                        {previewLesson.quiz[0].question}
                      </p>
                    </div>
                  )}
                </div>

                {/* Commit Actions */}
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleCommitSave({ promoteToUpdated: false, openAfter: false })}
                    className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[42px]"
                  >
                    حفظ كمسودة ذكاء اصطناعي
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCommitSave({ promoteToUpdated: true, openAfter: true })}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold min-h-[42px]"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>اعتماد في «آخر تحديث» وفتح</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCommitSave({ promoteToUpdated: false, openAfter: true })}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold min-h-[42px]"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>حفظ وفتح الدرس الآن</span>
                  </button>
                </div>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
};
