import React, { useState } from 'react';
import type { VisualNoteItem } from '../../types/curriculum';
import { MathText } from '../MathText';

interface VisualDiagramsProps {
  lessonId: string;
  visualNotes?: VisualNoteItem[];
}

export const VisualDiagrams: React.FC<VisualDiagramsProps> = ({ lessonId, visualNotes = [] }) => {
  // Interactive Thales ratio slider for geometry lessons
  const [thalesScale, setThalesScale] = useState(0.5);
  // Interactive capacitor / kinetics progress slider for science/math
  const [sliderVal, setSliderVal] = useState(50);

  return (
    <div className="space-y-6">
      {/* Interactive SVG Simulation tailored by lesson context */}
      {lessonId.includes('thales') && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
            <div>
              <h4 className="font-bold text-base text-slate-900 dark:text-white">
                مختبر طالس التفاعلي
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                حرّك موضع المستقيم $(MN)$ الموازي لـ $(BC)$ ولاحظ ثبات النسب الثلاث
              </p>
            </div>
            <label className="flex items-center gap-3 text-xs font-bold tabular-nums">
              <span>نسبة التصغير k = {thalesScale.toFixed(2)}</span>
              <input
                type="range"
                min="0.25"
                max="0.85"
                step="0.05"
                value={thalesScale}
                onChange={(e) => setThalesScale(Number(e.target.value))}
                className="accent-emerald-600"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 flex justify-center">
              <svg viewBox="0 0 320 220" className="w-full max-w-[340px] h-auto">
                {/* Main Triangle ABC */}
                <polygon
                  points="160,24 40,196 280,196"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  className="text-slate-700 dark:text-slate-300"
                />
                {/* Dynamic MN parallel line */}
                {(() => {
                  const mx = 160 + (40 - 160) * thalesScale;
                  const my = 24 + (196 - 24) * thalesScale;
                  const nx = 160 + (280 - 160) * thalesScale;
                  const ny = 24 + (196 - 24) * thalesScale;
                  return (
                    <>
                      <line
                        x1={mx}
                        y1={my}
                        x2={nx}
                        y2={ny}
                        stroke="#059669"
                        strokeWidth="3"
                      />
                      <circle cx={mx} cy={my} r="4.5" fill="#059669" />
                      <circle cx={nx} cy={ny} r="4.5" fill="#059669" />
                      <text x={mx - 18} y={my + 4} className="fill-emerald-700 dark:fill-emerald-300 text-[12px] font-bold">M</text>
                      <text x={nx + 8} y={ny + 4} className="fill-emerald-700 dark:fill-emerald-300 text-[12px] font-bold">N</text>
                    </>
                  );
                })()}
                <text x="155" y="16" className="fill-slate-800 dark:fill-slate-200 text-[13px] font-bold">A</text>
                <text x="24" y="202" className="fill-slate-800 dark:fill-slate-200 text-[13px] font-bold">B</text>
                <text x="286" y="202" className="fill-slate-800 dark:fill-slate-200 text-[13px] font-bold">C</text>
              </svg>
            </div>
            <div className="md:col-span-5 space-y-2.5 text-sm tabular-nums">
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                <MathText text={`$\\frac{AM}{AB} = ${thalesScale.toFixed(2)}$`} />
              </div>
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                <MathText text={`$\\frac{AN}{AC} = ${thalesScale.toFixed(2)}$`} />
              </div>
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                <MathText text={`$\\frac{MN}{BC} = ${thalesScale.toFixed(2)}$`} />
              </div>
            </div>
          </div>
        </div>
      )}

      {lessonId.includes('electrolysis') && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-5 sm:p-6">
          <h4 className="font-bold text-base text-slate-900 dark:text-white mb-1">
            رسم تخطيطي لوعاء التحليل الكهربائي البسيط
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            حركة الشوارد الموجبة نحو المهبط (-) والشوارد السالبة نحو المصعد (+)
          </p>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 flex justify-center">
            <svg viewBox="0 0 360 200" className="w-full max-w-[380px] h-auto">
              {/* Battery */}
              <line x1="150" y1="24" x2="150" y2="44" stroke="#059669" strokeWidth="4" />
              <line x1="168" y1="16" x2="168" y2="52" stroke="#dc2626" strokeWidth="3" />
              <text x="136" y="38" className="fill-emerald-700 text-[14px] font-bold">-</text>
              <text x="176" y="38" className="fill-rose-600 text-[14px] font-bold">+</text>
              {/* Wires */}
              <polyline points="150,34 86,34 86,88" fill="none" stroke="currentColor" strokeWidth="2" className="text-slate-600" />
              <polyline points="168,34 254,34 254,88" fill="none" stroke="currentColor" strokeWidth="2" className="text-slate-600" />
              {/* Beaker */}
              <path d="M56 76 L56 184 L284 184 L284 76" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-slate-700 dark:text-slate-300" />
              <rect x="58" y="106" width="224" height="76" fill="#0ea5e9" fillOpacity="0.15" />
              {/* Electrodes */}
              <rect x="80" y="88" width="12" height="76" rx="2" fill="#475569" />
              <rect x="248" y="88" width="12" height="76" rx="2" fill="#475569" />
              <text x="64" y="178" className="fill-slate-700 dark:fill-slate-200 text-[11px] font-bold">المهبط (-)</text>
              <text x="228" y="178" className="fill-slate-700 dark:fill-slate-200 text-[11px] font-bold">المصعد (+)</text>
              {/* Ions */}
              <circle cx="135" cy="136" r="14" fill="#059669" fillOpacity="0.2" stroke="#059669" strokeWidth="1.5" />
              <text x="123" y="140" className="fill-emerald-800 dark:fill-emerald-200 text-[11px] font-bold">Zn²⁺</text>
              <path d="M118 136 L98 136" stroke="#059669" strokeWidth="2" markerEnd="url(#arrow)" />
              <circle cx="205" cy="136" r="14" fill="#dc2626" fillOpacity="0.2" stroke="#dc2626" strokeWidth="1.5" />
              <text x="196" y="140" className="fill-rose-800 dark:fill-rose-200 text-[11px] font-bold">Cl⁻</text>
              <path d="M222 136 L242 136" stroke="#dc2626" strokeWidth="2" />
            </svg>
          </div>
        </div>
      )}

      {/* Visual Notes from Lesson Data */}
      {visualNotes.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visualNotes.map((vn, idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
            >
              <div>
                <h4 className="font-bold text-slate-900 dark:text-white text-base">
                  <MathText text={vn.title} />
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  <MathText text={vn.caption} />
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {vn.items.map((item, iIdx) => (
                  <div
                    key={iIdx}
                    className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3 text-center"
                  >
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <MathText text={item.label} />
                    </p>
                    <p className="text-base font-extrabold text-emerald-700 dark:text-emerald-300 mt-1">
                      <MathText text={item.value} />
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-bold text-base">منحنى التثبيت البصري للدرس</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                حرّك مؤشر التقدم لربط نسبة الفهم بعدد التكرارات المثالية
              </p>
            </div>
            <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
              التركيز: {sliderVal}%
            </span>
          </div>
          <input
            type="range"
            min="10"
            max="100"
            value={sliderVal}
            onChange={(e) => setSliderVal(Number(e.target.value))}
            className="w-full accent-emerald-600"
          />
          <div className="grid grid-cols-3 gap-3 text-center text-xs tabular-nums">
            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <p className="text-slate-500">قراءة بصرية</p>
              <p className="font-bold text-base mt-1">{Math.round(sliderVal * 0.4)}%</p>
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <p className="text-slate-500">تطبيق وحل</p>
              <p className="font-bold text-base mt-1">{Math.round(sliderVal * 0.85)}%</p>
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <p className="text-slate-500">شرح فاينمان</p>
              <p className="font-bold text-base mt-1">{Math.min(100, Math.round(sliderVal * 1.1))}%</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
