import React, { useEffect, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Download, X } from 'lucide-react';

interface TextbookViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  lessonTitle: string;
  pdfUrl: string;
  initialPdfPage?: number;
  maxPages?: number;
  downloadFileName?: string;
  sourcePage?: string;
  missingPagesNote?: string;
}

export const TextbookViewerModal: React.FC<TextbookViewerModalProps> = ({
  isOpen,
  onClose,
  lessonTitle,
  pdfUrl,
  initialPdfPage = 1,
  maxPages = 101,
  downloadFileName = 'الكتاب-المدرسي-السنة-الخامسة-ابتدائي.pdf',
  sourcePage,
  missingPagesNote,
}) => {
  const [pdfPage, setPdfPage] = useState(initialPdfPage);

  useEffect(() => {
    if (isOpen) {
      setPdfPage(initialPdfPage);
    }
  }, [isOpen, initialPdfPage, pdfUrl]);

  if (!isOpen) return null;

  const iframeSrc = `${pdfUrl}#page=${pdfPage}&view=FitH`;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`عرض الدرس في الكتاب: ${lessonTitle}`}
    >
      <div className="w-full max-w-5xl h-[90vh] bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-900">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                {lessonTitle}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {sourcePage ? `صفحات الكتاب المدرسي: ص ${sourcePage}` : 'الكتاب المدرسي الرسمي'} · صفحة الملف: {pdfPage}/{maxPages}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1">
              <button
                type="button"
                onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 min-h-[34px] min-w-[34px] flex items-center justify-center"
                title="الصفحة السابقة"
                aria-label="الصفحة السابقة"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <span className="px-2 text-xs font-bold tabular-nums">{pdfPage}</span>
              <button
                type="button"
                onClick={() => setPdfPage((p) => Math.min(maxPages, p + 1))}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 min-h-[34px] min-w-[34px] flex items-center justify-center"
                title="الصفحة التالية"
                aria-label="الصفحة التالية"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>

            <a
              href={pdfUrl}
              download={downloadFileName}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[38px]"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">تحميل PDF</span>
            </a>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-rose-100 hover:text-rose-700 min-h-[38px] min-w-[38px] flex items-center justify-center"
              aria-label="إغلاق عارض الكتاب"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {missingPagesNote && (
          <div className="px-4 sm:px-6 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 text-xs font-medium text-amber-900 dark:text-amber-200">
            {missingPagesNote}
          </div>
        )}

        {/* Embedded PDF Viewer */}
        <div className="flex-1 bg-slate-100 dark:bg-slate-950 relative">
          <iframe
            key={iframeSrc}
            src={iframeSrc}
            title={`الكتاب المدرسي — ${lessonTitle}`}
            className="w-full h-full border-0"
          />
        </div>
      </div>
    </div>
  );
};
