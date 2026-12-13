import React, { useState } from 'react';
import { ChevronDown, ChevronLeft, Maximize2, Minimize2 } from 'lucide-react';
import type { MindMapNode } from '../../types/curriculum';
import { MathText } from '../MathText';

interface MindMapViewProps {
  mindMap: MindMapNode;
}

export const MindMapView: React.FC<MindMapViewProps> = ({ mindMap }) => {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    mindMap.children.forEach((c, idx) => {
      init[c.id] = idx < 2;
    });
    return init;
  });

  const toggleBranch = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expandAll = () => {
    const next: Record<string, boolean> = {};
    mindMap.children.forEach((c) => {
      next[c.id] = true;
    });
    setExpandedIds(next);
  };

  const collapseAll = () => {
    setExpandedIds({});
  };

  if (!mindMap.children.length) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500">
        لا توجد فروع في الخريطة الذهنية لهذا الدرس.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          اضغط على أي فرع لتوسيع تفاصيله أو طيّها لترسيخ البنية الذهنية للدرس.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={expandAll}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[40px]"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>توسيع الكل</span>
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[40px]"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            <span>طي الكل</span>
          </button>
        </div>
      </div>

      {/* Central Root Node */}
      <div className="flex flex-col items-center">
        <div className="px-6 py-3.5 rounded-2xl bg-emerald-600 text-white font-display font-bold text-base sm:text-lg shadow-sm text-center">
          <MathText text={mindMap.label} />
        </div>
        <div className="w-0.5 h-6 bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
      </div>

      {/* Interactive Branches Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {mindMap.children.map((branch, idx) => {
          const isOpen = Boolean(expandedIds[branch.id]);
          return (
            <div
              key={branch.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => toggleBranch(branch.id)}
                className="w-full flex items-center justify-between gap-3 p-4 text-right hover:bg-slate-100/70 dark:hover:bg-slate-800 transition-colors min-h-[56px]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      0{idx + 1}.
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
                      <MathText text={branch.label} />
                    </span>
                  </div>
                  {branch.note && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      <MathText text={branch.note} />
                    </p>
                  )}
                </div>
                {isOpen ? (
                  <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                ) : (
                  <ChevronLeft className="w-4 h-4 text-slate-500 shrink-0" />
                )}
              </button>

              {isOpen && (
                <ul className="px-4 pb-4 pt-1 space-y-2 border-t border-slate-200/70 dark:border-slate-700/70">
                  {branch.subItems.map((item, sIdx) => (
                    <li
                      key={sIdx}
                      className="text-sm text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 rounded-xl px-3.5 py-2.5 border border-slate-200/80 dark:border-slate-700"
                    >
                      <MathText text={item} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
