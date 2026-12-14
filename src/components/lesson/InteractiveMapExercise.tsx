import React, { useEffect, useState } from 'react';
import { CheckCircle2, Compass, MapPin, RotateCcw } from 'lucide-react';
import type { MapExerciseData } from '../../types/curriculum';

interface InteractiveMapExerciseProps {
  mapData?: MapExerciseData | null;
}

export const InteractiveMapExercise: React.FC<InteractiveMapExerciseProps> = ({ mapData }) => {
  const [targetIdx, setTargetIdx] = useState(0);
  const [solvedIds, setSolvedIds] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setTargetIdx(0);
    setSolvedIds([]);
    setFeedback(null);
  }, [mapData]);

  if (!mapData || !mapData.regions?.length) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/30 p-6 text-center space-y-2">
        <MapPin className="w-7 h-7 text-slate-400 mx-auto" />
        <h4 className="font-bold text-sm text-slate-800 dark:text-slate-200">
          تمارين الخرائط التفاعلية
        </h4>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          لا يتضمن هذا الدرس خريطة تفاعلية؛ تتوفر الخرائط التفاعلية في دروس الجغرافيا التي تحتوي على معالم جغرافية في الكتاب المدرسي.
        </p>
      </div>
    );
  }

  const currentTarget = mapData.regions[targetIdx];
  const isAllSolved = solvedIds.length === mapData.regions.length;

  const handlePinTap = (regionId: string, regionName: string) => {
    if (isAllSolved || !currentTarget) return;
    if (regionId === currentTarget.id) {
      const nextSolved = solvedIds.includes(regionId) ? solvedIds : [...solvedIds, regionId];
      setSolvedIds(nextSolved);
      setFeedback({ ok: true, text: `أحسنت! حددت «${regionName}» بشكل صحيح.` });
      if (targetIdx < mapData.regions.length - 1) {
        setTargetIdx(targetIdx + 1);
      }
    } else {
      setFeedback({
        ok: false,
        text: `هذا الموقع هو «${regionName}». حاول إيجاد «${currentTarget.name}»${currentTarget.hint ? ` (${currentTarget.hint})` : ''}.`,
      });
    }
  };

  const reset = () => {
    setTargetIdx(0);
    setSolvedIds([]);
    setFeedback(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="font-display font-bold text-base text-slate-900 dark:text-white">
            {mapData.title}
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">{mapData.instructions}</p>
        </div>
        <button
          type="button"
          onClick={reset}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold min-h-[38px]"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>إعادة</span>
        </button>
      </div>

      {!isAllSolved && currentTarget ? (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-3 text-sm font-bold text-emerald-900 dark:text-emerald-100">
          المطلوب تحديده باللمس ({solvedIds.length}/{mapData.regions.length}): {currentTarget.name}
        </div>
      ) : (
        <div className="rounded-xl bg-emerald-600 text-white px-4 py-3 text-sm font-bold flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5" />
          <span>ممتاز! حددت جميع المواقع الجغرافية على الخريطة بنجاح.</span>
        </div>
      )}

      {/* Touchable Map Canvas */}
      <div className="relative w-full aspect-[16/10] rounded-2xl border border-slate-200 dark:border-slate-700 bg-sky-100/70 dark:bg-slate-900 overflow-hidden">
        <div className="absolute top-3 left-3 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/90 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200">
          <Compass className="w-3.5 h-3.5 text-emerald-600" />
          <span>شمال</span>
        </div>

        <svg viewBox="0 0 100 62" className="w-full h-full">
          {/* Mediterranean Sea strip */}
          <rect x="0" y="0" width="100" height="12" fill="currentColor" className="text-sky-200/70 dark:text-sky-950/60" />
          <text x="50" y="7" textAnchor="middle" className="fill-sky-800 dark:fill-sky-300 text-[2.8px] font-bold">
            البحر الأبيض المتوسط
          </text>

          {/* Stylized Algeria Border Outline matching percentage coordinates */}
          <path
            d="M27,13 L36,11 L49,12 L62,10 L76,10 L77,17 L75,26 L77,36 L76,46 L68,51 L60,57 L53,54 L43,49 L30,42 L14,37 L14,31 L24,25 L26,18 Z"
            fill="currentColor"
            className="text-emerald-100/90 dark:text-emerald-950/75"
            stroke="#059669"
            strokeWidth="0.6"
          />

          {/* Horizontal natural region guide lines (Tell / Highlands / Sahara) */}
          <path d="M27,17 Q50,15 76,16" fill="none" stroke="#059669" strokeOpacity="0.25" strokeDasharray="1.5 1.5" strokeWidth="0.35" />
          <path d="M25,24 Q50,22 75,24" fill="none" stroke="#d97706" strokeOpacity="0.25" strokeDasharray="1.5 1.5" strokeWidth="0.35" />
        </svg>

        {mapData.regions.map((reg) => {
          const solved = solvedIds.includes(reg.id);
          return (
            <button
              key={reg.id}
              type="button"
              onClick={() => handlePinTap(reg.id, reg.name)}
              style={{ left: `${reg.x}%`, top: `${reg.y}%` }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] rounded-full flex items-center justify-center shadow-md transition-transform active:scale-95 ${
                solved
                  ? 'bg-emerald-600 text-white ring-4 ring-emerald-500/20'
                  : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-white border-2 border-emerald-600 hover:scale-110'
              }`}
              title={solved ? reg.name : 'اضغط لتحديد الموقع'}
              aria-label={solved ? reg.name : 'نقطة على الخريطة'}
            >
              <MapPin className="w-4 h-4" />
            </button>
          );
        })}
      </div>

      {solvedIds.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {mapData.regions
            .filter((r) => solvedIds.includes(r.id))
            .map((r) => (
              <span
                key={r.id}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-200"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {r.name}
              </span>
            ))}
        </div>
      )}

      {feedback && (
        <p className={`text-xs font-bold ${feedback.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
          {feedback.text}
        </p>
      )}
    </div>
  );
};
