import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Download,
  FileJson,
  FileText,
  History,
  Layers,
  Loader2,
  Pencil,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getLevelLabel, getSubjectsForStudent } from '../data/curriculumCatalog';
import {
  deleteUserLesson,
  exportRepositoryBackupJson,
  getEnrichedSubjectsForStudent,
  getLessonRecord,
  importRepositoryBackupJson,
  listAllManagedLessons,
  normalizeLessonToUnified,
  promoteAiLessonToUpdated,
  revertLessonToVersion,
  saveUpdatedLesson,
  useLessonRepoRevision,
} from '../services/lessonRepository';
import { extractTextFromPdfBuffer, type PdfExtractResult } from '../services/pdfExtractService';
import { useAppStore } from '../store/useAppStore';
import type {
  CurriculumLesson,
  LessonSourceType,
  StudentProfile,
  TermNumber,
} from '../types/curriculum';
import { openAiLessonGenerator } from './AiLessonGeneratorModal';
import { LessonSourceBadge } from './LessonSourceControl';

interface ContentManagerModalProps {
  isOpen: boolean;
  profile: StudentProfile;
  onClose: () => void;
}

type ManagerTab = 'browse' | 'json' | 'pdf';
type SourceFilter = 'all' | LessonSourceType | 'needs_review';

function formatShortDate(ts?: number): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString('ar-DZ', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export const ContentManagerModal: React.FC<ContentManagerModalProps> = ({
  isOpen,
  profile,
  onClose,
}) => {
  const repoRev = useLessonRepoRevision();
  const setSubjectLessonSource = useAppStore((s) => s.setSubjectLessonSource);

  const [activeTab, setActiveTab] = useState<ManagerTab>('browse');
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Version drawer & inline delete confirm
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Inline Lesson Editor State
  const [editingLesson, setEditingLesson] = useState<{
    lessonId: string;
    subjectId: string;
    subjectName: string;
    term: TermNumber;
    title: string;
    intro: string;
    summaryText: string;
    flashcardsText: string;
    original: CurriculumLesson;
  } | null>(null);

  // JSON Import / Export state
  const [jsonPasteDraft, setJsonPasteDraft] = useState('');
  const jsonFileRef = useRef<HTMLInputElement | null>(null);

  // PDF Import state
  const pdfFileRef = useRef<HTMLInputElement | null>(null);
  const [pdfExtracting, setPdfExtracting] = useState(false);
  const [pdfResult, setPdfResult] = useState<PdfExtractResult | null>(null);
  const [pdfSubjectId, setPdfSubjectId] = useState<string>('');
  const [pdfTerm, setPdfTerm] = useState<TermNumber>(1);
  const [pdfLessonTitle, setPdfLessonTitle] = useState('');
  const [pdfEditedText, setPdfEditedText] = useState('');

  const studentSubjects = useMemo(() => {
    const base = getSubjectsForStudent(profile.level, profile.grade, profile.stream);
    return getEnrichedSubjectsForStudent(base, profile.level, profile.grade, profile.stream);
  }, [profile.level, profile.grade, profile.stream, repoRev]);

  useEffect(() => {
    if (!pdfSubjectId && studentSubjects.length > 0) {
      setPdfSubjectId(studentSubjects[0].id);
    }
  }, [pdfSubjectId, studentSubjects]);

  useEffect(() => {
    if (!isOpen) return;
    setStatusBanner(null);
    setConfirmDeleteId(null);
    window.dispatchEvent(new CustomEvent('farah-fab:suppress', { detail: true }));
    return () => {
      window.dispatchEvent(new CustomEvent('farah-fab:suppress', { detail: false }));
    };
  }, [isOpen]);

  const managedLessons = useMemo(() => {
    const all = listAllManagedLessons({
      source:
        sourceFilter === 'all' || sourceFilter === 'needs_review' ? 'all' : sourceFilter,
      search: searchQuery,
    });
    if (sourceFilter === 'needs_review') {
      return all.filter((item) => item.needsReview);
    }
    return all;
  }, [sourceFilter, searchQuery, repoRev]);

  if (!isOpen) return null;

  const openInlineEditor = (lesson: CurriculumLesson, subjectId: string, subjectName: string, term: TermNumber) => {
    setEditingLesson({
      lessonId: lesson.id,
      subjectId,
      subjectName,
      term,
      title: lesson.title,
      intro: lesson.explanation?.intro ?? '',
      summaryText: (lesson.summary ?? []).join('\n'),
      flashcardsText: (lesson.flashcards ?? [])
        .map((f) => `${f.front} :: ${f.back}`)
        .join('\n'),
      original: lesson,
    });
  };

  const handleSaveInlineEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLesson) return;

    const cleanSummary = editingLesson.summaryText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const parsedCards = editingLesson.flashcardsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, idx) => {
        const parts = line.split('::');
        const front = (parts[0] || '').trim();
        const back = (parts.slice(1).join('::') || '').trim();
        if (!front || !back) return null;
        return {
          id: editingLesson.original.flashcards[idx]?.id ?? `${editingLesson.lessonId}_fc_${idx + 1}`,
          front,
          back,
        };
      })
      .filter((c): c is { id: string; front: string; back: string } => Boolean(c));

    const updatedPayload: CurriculumLesson = {
      ...editingLesson.original,
      title: editingLesson.title.trim() || editingLesson.original.title,
      summary: cleanSummary.length > 0 ? cleanSummary : editingLesson.original.summary,
      explanation: {
        ...editingLesson.original.explanation,
        intro: editingLesson.intro.trim(),
      },
      flashcards: parsedCards.length > 0 ? parsedCards : editingLesson.original.flashcards,
    };

    const saved = saveUpdatedLesson(
      updatedPayload,
      {
        level: editingLesson.original.level ?? profile.level,
        grade: editingLesson.original.grade ?? profile.grade,
        stream: editingLesson.original.stream ?? profile.stream,
        subjectId: editingLesson.subjectId,
        subjectName: editingLesson.subjectName,
        term: editingLesson.term,
      },
      'تعديل يدوي عبر إدارة المحتوى'
    );

    setSubjectLessonSource(profile.level, profile.grade, editingLesson.subjectId, 'updated');
    setStatusBanner({
      type: 'success',
      text: `تم حفظ «${saved.title}» كإصدار v${saved.version ?? 1} في «آخر تحديث» مع الإبقاء على نسخة الكتاب سليمة.`,
    });
    setEditingLesson(null);
  };

  const handleExportJson = () => {
    const json = exportRepositoryBackupJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `farah-lessons-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setStatusBanner({
      type: 'success',
      text: 'تم تنزيل النسخة الاحتياطية للدروس والمصادر بصيغة JSON.',
    });
  };

  const handleImportJsonText = (rawText: string) => {
    if (!rawText.trim()) {
      setStatusBanner({ type: 'error', text: 'ألصق محتوى JSON أو اختر ملفاً أولاً.' });
      return;
    }
    const res = importRepositoryBackupJson(rawText, {
      level: profile.level,
      grade: profile.grade,
      stream: profile.stream,
      subjectId: studentSubjects[0]?.id ?? 'general',
      subjectName: studentSubjects[0]?.name ?? 'مادة دراسية',
      term: 1,
    });

    if (res.importedCount > 0) {
      setJsonPasteDraft('');
      setStatusBanner({
        type: 'success',
        text: `تم استيراد ${res.importedCount} درساً إلى «آخر تحديث» بنجاح (بقيت دروس الكتاب الأصلية دون مساس).`,
      });
    } else {
      setStatusBanner({
        type: 'error',
        text: res.errors[0] || 'لم يتم استيراد أي دروس من الملف.',
      });
    }
  };

  const handleJsonFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      handleImportJsonText(text);
    } catch {
      setStatusBanner({ type: 'error', text: 'تعذر قراءة ملف JSON المحدد.' });
    } finally {
      if (jsonFileRef.current) jsonFileRef.current.value = '';
    }
  };

  const handlePdfPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusBanner(null);
    setPdfExtracting(true);
    try {
      const buf = await file.arrayBuffer();
      const res = await extractTextFromPdfBuffer(buf);
      setPdfResult(res);
      setPdfEditedText(res.text);
      if (!pdfLessonTitle.trim()) {
        setPdfLessonTitle(file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim());
      }
    } catch {
      setStatusBanner({
        type: 'error',
        text: 'تعذر استخراج النص من ملف PDF.',
      });
    } finally {
      setPdfExtracting(false);
      if (pdfFileRef.current) pdfFileRef.current.value = '';
    }
  };

  const handleSavePdfAsUpdatedLesson = () => {
    const cleanText = pdfEditedText.trim();
    const cleanTitle = pdfLessonTitle.trim();
    if (!cleanTitle || cleanText.length < 20) {
      setStatusBanner({
        type: 'error',
        text: 'أدخل عنوان الدرس وتأكد من وجود نص مستخرج كافٍ قبل الحفظ.',
      });
      return;
    }

    const subj = studentSubjects.find((s) => s.id === pdfSubjectId) ?? studentSubjects[0];
    const paragraphs = cleanText
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter((p) => p.length > 10);

    const summaryPts = cleanText
      .split(/\n|[.؟]/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 15)
      .slice(0, 5);

    const lessonId = `pdf_${subj?.id ?? 'general'}_t${pdfTerm}_${Date.now().toString(36)}`;
    const draft = normalizeLessonToUnified(
      {
        id: lessonId,
        title: cleanTitle,
        term: pdfTerm,
        estimatedMinutes: 15,
        objectives: [`استيعاب أفكار درس ${cleanTitle}`],
        summary: summaryPts.length > 0 ? summaryPts : [cleanText.slice(0, 140)],
        explanation: {
          intro: paragraphs[0] ?? cleanText.slice(0, 400),
          sections: (paragraphs.length > 0 ? paragraphs : [cleanText])
            .slice(0, 6)
            .map((body, idx) => ({
              heading: `المحور ${idx + 1}`,
              body,
              algerianExample: 'مستخرج من نص الكتاب المدرسي المرفق.',
            })),
        },
        mindMap: { id: 'root', label: cleanTitle, children: [] },
        flashcards: summaryPts.map((pt, idx) => ({
          id: `${lessonId}_fc_${idx + 1}`,
          front: `اذكر الفكرة رقم ${idx + 1} في درس ${cleanTitle}`,
          back: pt,
        })),
        mnemonics: [],
        quiz: [],
        exercises: [],
        hasFullContent: true,
      },
      {
        level: profile.level,
        grade: profile.grade,
        stream: profile.stream,
        subjectId: subj?.id ?? 'general',
        subjectName: subj?.name ?? 'مادة دراسية',
        term: pdfTerm,
      },
      'updated'
    );

    saveUpdatedLesson(
      draft,
      {
        level: profile.level,
        grade: profile.grade,
        stream: profile.stream,
        subjectId: subj?.id ?? 'general',
        subjectName: subj?.name ?? 'مادة دراسية',
        term: pdfTerm,
      },
      'استيراد نص مباشر من كتاب PDF'
    );

    if (subj) {
      setSubjectLessonSource(profile.level, profile.grade, subj.id, 'updated');
    }

    setStatusBanner({
      type: 'success',
      text: `تم حفظ «${cleanTitle}» في «آخر تحديث». يمكنك الآن فتحه أو توليد اختبارات وألعاب له بالذكاء الاصطناعي.`,
    });
    setActiveTab('browse');
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="إدارة المحتوى ومصادر الدروس"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-3xl max-h-[92dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/90 dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                إدارة المحتوى ومصادر الدروس
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                تصفح وتعديل الإصدارات، استيراد JSON أو كتب PDF مع حفظ نسخة الكتاب الرسمية دائماً
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق إدارة المحتوى"
            className="p-2 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-rose-100 hover:text-rose-700 min-h-[38px] min-w-[38px] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2 overflow-x-auto shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('browse')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap min-h-[38px] ${
              activeTab === 'browse'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>الدروس والإصدارات ({managedLessons.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('json')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap min-h-[38px] ${
              activeTab === 'json'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            <FileJson className="w-3.5 h-3.5" />
            <span>استيراد / تصدير JSON</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('pdf')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap min-h-[38px] ${
              activeTab === 'pdf'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>استيراد كتاب PDF</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              openAiLessonGenerator({
                level: profile.level,
                grade: profile.grade,
                stream: profile.stream,
              });
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-200 text-xs font-extrabold whitespace-nowrap min-h-[38px] mr-auto"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>توليد درس جديد</span>
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {statusBanner && (
            <div
              className={`rounded-xl border p-3 flex items-start gap-2 text-xs font-bold ${
                statusBanner.type === 'success'
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                  : 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
              }`}
            >
              {statusBanner.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{statusBanner.text}</span>
            </div>
          )}

          {/* Inline Editor Subpanel */}
          {editingLesson && (
            <form
              onSubmit={handleSaveInlineEdit}
              className="rounded-2xl border-2 border-sky-400 dark:border-sky-700 bg-sky-50/50 dark:bg-sky-950/25 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs sm:text-sm font-extrabold text-sky-900 dark:text-sky-100">
                  تعديل سريع (يُحفظ في «آخر تحديث» دون تعديل نسخة الكتاب)
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingLesson(null)}
                  className="text-xs font-bold text-slate-500 hover:text-rose-600"
                >
                  إغلاق المحرر
                </button>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">عنوان الدرس</span>
                <input
                  type="text"
                  value={editingLesson.title}
                  onChange={(e) =>
                    setEditingLesson({ ...editingLesson, title: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">المقدمة</span>
                <textarea
                  rows={2}
                  value={editingLesson.intro}
                  onChange={(e) =>
                    setEditingLesson({ ...editingLesson, intro: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  نقاط الملخص (سطر لكل نقطة)
                </span>
                <textarea
                  rows={4}
                  value={editingLesson.summaryText}
                  onChange={(e) =>
                    setEditingLesson({ ...editingLesson, summaryText: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs leading-relaxed"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  بطاقات المراجعة (سطر لكل بطاقة بصيغة: السؤال :: الجواب)
                </span>
                <textarea
                  rows={4}
                  value={editingLesson.flashcardsText}
                  onChange={(e) =>
                    setEditingLesson({ ...editingLesson, flashcardsText: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs leading-relaxed"
                />
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingLesson(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold"
                >
                  حفظ كإصدار محدّث
                </button>
              </div>
            </form>
          )}

          {/* TAB 1: Browse / Edit / Versions / Approve / Delete */}
          {activeTab === 'browse' && (
            <div className="space-y-3">
              {/* Search & Source Filter */}
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ابحث باسم الدرس أو المادة..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-9 pl-3 py-2 text-xs font-semibold min-h-[40px]"
                  />
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'all', label: 'الكل' },
                      { id: 'book', label: 'الكتاب' },
                      { id: 'updated', label: 'آخر تحديث' },
                      { id: 'ai', label: 'الذكاء' },
                      { id: 'needs_review', label: 'بحاجة لمراجعة' },
                    ] as Array<{ id: SourceFilter; label: string }>
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSourceFilter(f.id)}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border min-h-[36px] ${
                        sourceFilter === f.id
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Lessons List */}
              <div className="space-y-2.5">
                {managedLessons.slice(0, 60).map((item) => {
                  const rec = getLessonRecord(item.lessonId);
                  const versions = rec?.versions ?? [];
                  const isHistoryOpen = expandedHistoryId === item.lessonId;
                  const isConfirmingDel = confirmDeleteId === item.lessonId;

                  return (
                    <div
                      key={item.lessonId}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {item.hasBook && <LessonSourceBadge source="book" />}
                            {item.hasUpdated && (
                              <LessonSourceBadge
                                source="updated"
                                version={rec?.updated?.version}
                              />
                            )}
                            {item.hasAi && (
                              <LessonSourceBadge
                                source="ai"
                                approved={!item.needsReview}
                              />
                            )}
                            {item.latestUpdatedAt && (
                              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                · {formatShortDate(item.latestUpdatedAt)}
                              </span>
                            )}
                          </div>
                          <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {item.subjectName} · {getLevelLabel(item.level, item.grade)} · الفصل {item.term}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              openInlineEditor(
                                item.activeLesson,
                                item.subjectId,
                                item.subjectName,
                                item.term
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-sky-400"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>تعديل</span>
                          </button>

                          {item.hasAi && item.needsReview && (
                            <button
                              type="button"
                              onClick={() => {
                                promoteAiLessonToUpdated(item.lessonId);
                                setSubjectLessonSource(
                                  item.level,
                                  item.grade,
                                  item.subjectId,
                                  'updated'
                                );
                                setStatusBanner({
                                  type: 'success',
                                  text: `تم اعتماد «${item.title}» وترقيته إلى «آخر تحديث».`,
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>اعتماد</span>
                            </button>
                          )}

                          {versions.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedHistoryId(isHistoryOpen ? null : item.lessonId)
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                            >
                              <History className="w-3 h-3" />
                              <span>الإصدارات ({versions.length})</span>
                            </button>
                          )}

                          {(item.hasAi || item.hasUpdated) && (
                            isConfirmingDel ? (
                              <div className="inline-flex items-center gap-1 rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/50 px-2 py-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    deleteUserLesson(item.lessonId, 'all_user');
                                    setConfirmDeleteId(null);
                                    setStatusBanner({
                                      type: 'success',
                                      text: `تم حذف النسخ المخصّصة لدرس «${item.title}» وبقيت نسخة الكتاب الرسمية إن وجدت.`,
                                    });
                                  }}
                                  className="px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[10px] font-extrabold"
                                >
                                  تأكيد الحذف
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300"
                                >
                                  إلغاء
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(item.lessonId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 text-[11px] font-bold text-rose-600 dark:text-rose-300"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>حذف المخصّص</span>
                              </button>
                            )
                          )}
                        </div>
                      </div>

                      {isHistoryOpen && versions.length > 0 && (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 space-y-1.5">
                          <p className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                            سجل الإصدارات المحفوظة:
                          </p>
                          {versions.map((ver) => (
                            <div
                              key={`${ver.version}-${ver.updatedAt}`}
                              className="flex items-center justify-between gap-2 text-[11px] py-1 border-t border-slate-100 dark:border-slate-800 first:border-t-0"
                            >
                              <div className="min-w-0">
                                <span className="font-extrabold text-slate-800 dark:text-slate-100">
                                  v{ver.version}
                                </span>{' '}
                                <span className="text-slate-500">
                                  ({ver.source === 'ai' ? 'ذكاء اصطناعي' : 'محدّث'}) ·{' '}
                                  {formatShortDate(ver.updatedAt)}
                                </span>
                                {ver.summaryNote && (
                                  <span className="block text-[10px] text-slate-400 truncate">
                                    {ver.summaryNote}
                                  </span>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  revertLessonToVersion(item.lessonId, ver.version);
                                  setStatusBanner({
                                    type: 'success',
                                    text: `تم استرجاع الإصدار v${ver.version} لدرس «${item.title}».`,
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 font-bold shrink-0"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>استرجاع</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}

                {managedLessons.length === 0 && (
                  <p className="text-center text-xs text-slate-500 py-8">
                    لا توجد دروس مطابقة لخيار البحث أو التصفية الحالي.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: JSON Import / Export */}
          {activeTab === 'json' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    تصدير نسخة احتياطية كاملة (JSON)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    يصدر جميع الدروس المحدّثة والمولّدة وسجل الإصدارات دون المساس بالكتاب الرسمي.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold min-h-[42px]"
                >
                  <Download className="w-4 h-4" />
                  <span>تصدير JSON</span>
                </button>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      استيراد دروس من JSON
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      يُحفظ كل درس مستورد في مصدر «آخر تحديث» مع بقاء نسخة «الكتاب والدليل» محفوظة.
                    </p>
                  </div>
                  <input
                    ref={jsonFileRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleJsonFilePick}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => jsonFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-extrabold min-h-[40px]"
                  >
                    <Upload className="w-4 h-4" />
                    <span>اختر ملف JSON</span>
                  </button>
                </div>

                <textarea
                  rows={5}
                  dir="ltr"
                  value={jsonPasteDraft}
                  onChange={(e) => setJsonPasteDraft(e.target.value)}
                  placeholder='{"lessons":[{"title":"درس مخصص","summary":["نقطة 1"],"flashcards":[{"front":"سؤال","back":"جواب"}]}]}'
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-xs font-mono text-left"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleImportJsonText(jsonPasteDraft)}
                    className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold min-h-[40px]"
                  >
                    استيراد النص الملصق
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: PDF Textbook Extractor */}
          {activeTab === 'pdf' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-dashed border-emerald-400 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    استخراج نص كتاب مدرسي أو دليل أستاذ (PDF)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    يُقرأ الملف محلياً على جهازك دون رفعه لأي خادم خارجي.
                  </p>
                </div>
                <input
                  ref={pdfFileRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={handlePdfPick}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={pdfExtracting}
                  onClick={() => pdfFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold min-h-[42px]"
                >
                  {pdfExtracting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>جارٍ استخراج النص...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4" />
                      <span>اختر ملف PDF</span>
                    </>
                  )}
                </button>
              </div>

              {pdfResult && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                      عدد الصفحات المكتشفة: {pdfResult.pageCount} صفحة
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                      {pdfEditedText.length} حرف مستخرج
                    </span>
                  </div>

                  {pdfResult.warning && (
                    <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-2.5 text-xs font-bold text-amber-900 dark:text-amber-200">
                      {pdfResult.warning}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">المادة</span>
                      <select
                        value={pdfSubjectId}
                        onChange={(e) => setPdfSubjectId(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold min-h-[38px]"
                      >
                        {studentSubjects.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">الفصل</span>
                      <select
                        value={pdfTerm}
                        onChange={(e) => setPdfTerm(Number(e.target.value) as TermNumber)}
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold min-h-[38px]"
                      >
                        <option value={1}>الفصل 1</option>
                        <option value={2}>الفصل 2</option>
                        <option value={3}>الفصل 3</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">عنوان الدرس</span>
                      <input
                        type="text"
                        value={pdfLessonTitle}
                        onChange={(e) => setPdfLessonTitle(e.target.value)}
                        placeholder="عنوان الدرس المستخرج"
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold min-h-[38px]"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      معاينة النص المستخرج (يمكنك تنقيحه أو قص الجزء المطلوب)
                    </span>
                    <textarea
                      rows={6}
                      value={pdfEditedText}
                      onChange={(e) => setPdfEditedText(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-xs leading-relaxed"
                    />
                  </label>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={handleSavePdfAsUpdatedLesson}
                      className="px-4 py-2 rounded-xl border border-emerald-500 text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs font-extrabold min-h-[40px]"
                    >
                      حفظ النص في «آخر تحديث»
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        openAiLessonGenerator({
                          level: profile.level,
                          grade: profile.grade,
                          stream: profile.stream,
                          subjectId: pdfSubjectId,
                          term: pdfTerm,
                          lessonTitle: pdfLessonTitle.trim() || undefined,
                          prefillTextbookText: pdfEditedText.slice(0, 8000),
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold min-h-[40px]"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>توليد درس متكامل من هذا النص</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
