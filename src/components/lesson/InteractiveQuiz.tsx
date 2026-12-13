import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import { useVoiceEncouragement } from '../../hooks/useVoiceEncouragement';
import { useAppStore } from '../../store/useAppStore';
import type { QuizQuestion } from '../../types/curriculum';
import { MathText } from '../MathText';

interface InteractiveQuizProps {
  subjectId: string;
  lessonId: string;
  questions: QuizQuestion[];
}

export const InteractiveQuiz: React.FC<InteractiveQuizProps> = ({
  subjectId,
  lessonId,
  questions,
}) => {
  const recordQuizAnswer = useAppStore((s) => s.recordQuizAnswer);
  const { encourageAnswer, encourageEvent, resetStreak } = useVoiceEncouragement();

  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState('');
  const [fillValue, setFillValue] = useState('');
  const [orderList, setOrderList] = useState<string[]>(() =>
    questions[0]?.type === 'order' ? [...(questions[0].options ?? [])] : []
  );
  const [matchLeftPicked, setMatchLeftPicked] = useState<string | null>(null);
  const [matchedMap, setMatchedMap] = useState<Record<string, string>>({});

  const [submitted, setSubmitted] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);
  const [score, setScore] = useState(0);
  const [finished, setFinished] = useState(false);

  const question = questions[currentIdx];

  const shuffledMatchRights = useMemo(() => {
    if (!question?.matchPairs) return [];
    const rights = question.matchPairs.map((p) => p.right);
    return [...rights].sort((a, b) => a.localeCompare(b));
  }, [question]);

  if (!questions.length) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500">
        لا توجد أسئلة اختبار لهذا الدرس حالياً.
      </div>
    );
  }

  const loadQuestionState = (nextIdx: number) => {
    const q = questions[nextIdx];
    setCurrentIdx(nextIdx);
    setSelectedOption('');
    setFillValue('');
    setOrderList(q?.type === 'order' ? [...(q.options ?? [])] : []);
    setMatchLeftPicked(null);
    setMatchedMap({});
    setSubmitted(false);
    setIsCorrect(false);
  };

  const moveOrderItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= orderList.length) return;
    const copy = [...orderList];
    const tmp = copy[idx];
    copy[idx] = copy[target];
    copy[target] = tmp;
    setOrderList(copy);
  };

  const handleMatchRightClick = (rightVal: string) => {
    if (submitted || !matchLeftPicked) return;
    setMatchedMap((prev) => ({ ...prev, [matchLeftPicked]: rightVal }));
    setMatchLeftPicked(null);
  };

  const handleCheck = () => {
    if (!question || submitted) return;
    let ok = false;

    if (question.type === 'mcq' || question.type === 'tf') {
      ok = selectedOption.trim() === question.correctAnswer.trim();
    } else if (question.type === 'fill') {
      const normalizedUser = fillValue.trim().replace(',', '.').toLowerCase();
      const normalizedCorrect = question.correctAnswer.trim().replace(',', '.').toLowerCase();
      ok = normalizedUser === normalizedCorrect;
    } else if (question.type === 'order') {
      ok = orderList.join('||') === question.correctAnswer;
    } else if (question.type === 'match' && question.matchPairs) {
      ok = question.matchPairs.every((pair) => matchedMap[pair.left] === pair.right);
    }

    setIsCorrect(ok);
    setSubmitted(true);
    if (ok) setScore((s) => s + 1);
    recordQuizAnswer(subjectId, lessonId, question, ok);
    void encourageAnswer(ok, { fallbackSound: true });
  };

  const handleNext = () => {
    if (currentIdx < questions.length - 1) {
      loadQuestionState(currentIdx + 1);
    } else {
      setFinished(true);
      void encourageEvent('complete', { fallbackSound: true, maxWaitMs: 3000 });
    }
  };

  const handleRestart = () => {
    resetStreak();
    setScore(0);
    setFinished(false);
    loadQuestionState(0);
  };

  if (finished) {
    const pct = Math.round((score / questions.length) * 100);
    return (
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-6 sm:p-8 text-center space-y-4">
        <h3 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">
          أنهيت الاختبار السريع!
        </h3>
        <p className="text-3xl font-extrabold text-emerald-600 tabular-nums">
          {score} / {questions.length} ({pct}%)
        </p>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {pct >= 75
            ? 'أداء ممتاز! يمكنك الآن الانتقال للتمارين المفصلة أو وضع علامة "متقن" للدرس.'
            : 'محاولة طيبة! أضيفت الأسئلة التي أخطأت فيها إلى قائمة «مراجعة أخطائي» لتتقنها لاحقاً.'}
        </p>
        <button
          type="button"
          onClick={handleRestart}
          className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 min-h-[48px]"
        >
          <RotateCcw className="w-4 h-4" />
          <span>إعادة الاختبار</span>
        </button>
      </div>
    );
  }

  const canSubmit =
    (question.type === 'mcq' || question.type === 'tf')
      ? Boolean(selectedOption)
      : question.type === 'fill'
        ? fillValue.trim().length > 0
        : question.type === 'order'
          ? orderList.length > 0
          : question.type === 'match'
            ? Object.keys(matchedMap).length === (question.matchPairs?.length ?? 0)
            : false;

  const typeLabel: Record<QuizQuestion['type'], string> = {
    mcq: 'اختيار من متعدد',
    tf: 'صحيح أم خطأ',
    fill: 'ملء الفراغ',
    order: 'رتّب العناصر',
    match: 'المطابقة',
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between text-xs sm:text-sm text-slate-500 dark:text-slate-400 tabular-nums">
        <span>
          السؤال {currentIdx + 1} من {questions.length} · {typeLabel[question.type]}
        </span>
        <span className="font-bold text-emerald-700 dark:text-emerald-400">
          النتيجة: {score}
        </span>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-5 sm:p-6">
        <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-relaxed mb-5">
          <MathText text={question.question} />
        </h3>

        {/* MCQ & True/False */}
        {(question.type === 'mcq' || question.type === 'tf') && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(question.options ?? ['صحيح', 'خطأ']).map((opt) => {
              const active = selectedOption === opt;
              let stateClass =
                'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-400';
              if (submitted) {
                if (opt === question.correctAnswer) {
                  stateClass = 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-100';
                } else if (active && !isCorrect) {
                  stateClass = 'border-rose-500 bg-rose-50 dark:bg-rose-950/60 text-rose-900 dark:text-rose-100';
                }
              } else if (active) {
                stateClass = 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 ring-2 ring-emerald-500/20';
              }

              return (
                <button
                  key={opt}
                  type="button"
                  disabled={submitted}
                  onClick={() => setSelectedOption(opt)}
                  className={`p-4 rounded-xl border text-right font-semibold text-sm sm:text-base transition-colors min-h-[52px] ${stateClass}`}
                >
                  <MathText text={opt} />
                </button>
              );
            })}
          </div>
        )}

        {/* Fill in the blank */}
        {question.type === 'fill' && (
          <div>
            <input
              type="text"
              disabled={submitted}
              value={fillValue}
              onChange={(e) => setFillValue(e.target.value)}
              placeholder="اكتب إجابتك هنا..."
              className="w-full max-w-md rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        )}

        {/* Ordering */}
        {question.type === 'order' && (
          <div className="space-y-2.5">
            {orderList.map((item, idx) => (
              <div
                key={item}
                className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold text-slate-400 tabular-nums">{idx + 1}.</span>
                  <span className="font-semibold text-sm sm:text-base">
                    <MathText text={item} />
                  </span>
                </div>
                {!submitted && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => moveOrderItem(idx, -1)}
                      disabled={idx === 0}
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-30 min-h-[40px] min-w-[40px] flex items-center justify-center"
                      aria-label="تحريك للأعلى"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveOrderItem(idx, 1)}
                      disabled={idx === orderList.length - 1}
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-30 min-h-[40px] min-w-[40px] flex items-center justify-center"
                      aria-label="تحريك للأسفل"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Matching */}
        {question.type === 'match' && question.matchPairs && (
          <div className="space-y-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              اختر عنصراً من اليمين ثم اضغط على ما يوافقه من اليسار:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                {question.matchPairs.map((pair) => {
                  const picked = matchLeftPicked === pair.left;
                  const pairedWith = matchedMap[pair.left];
                  return (
                    <button
                      key={pair.left}
                      type="button"
                      disabled={submitted}
                      onClick={() => setMatchLeftPicked(pair.left)}
                      className={`w-full flex items-center justify-between gap-2 p-3.5 rounded-xl border text-sm font-semibold min-h-[48px] ${
                        picked
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                      }`}
                    >
                      <MathText text={pair.left} />
                      {pairedWith && (
                        <span className="text-xs text-emerald-700 dark:text-emerald-300">
                          ← <MathText text={pairedWith} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                {shuffledMatchRights.map((rightVal) => (
                  <button
                    key={rightVal}
                    type="button"
                    disabled={submitted || !matchLeftPicked}
                    onClick={() => handleMatchRightClick(rightVal)}
                    className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500 disabled:opacity-60 text-sm font-semibold min-h-[48px]"
                  >
                    <MathText text={rightVal} />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Feedback Box */}
        {submitted && (
          <div
            className={`mt-5 rounded-xl border p-4 ${
              isCorrect
                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100'
                : 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100'
            }`}
          >
            <div className="flex items-center gap-2 font-bold text-sm mb-1.5">
              {isCorrect ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>إجابة صحيحة! (+15 نقطة)</span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-rose-600" />
                  <span>إجابة غير دقيقة — لنتعلم السبب:</span>
                </>
              )}
            </div>
            <p className="text-sm leading-relaxed">
              <MathText text={question.explanation} />
            </p>
          </div>
        )}
      </div>

      {/* Action Button */}
      <div className="flex justify-end">
        {!submitted ? (
          <button
            type="button"
            disabled={!canSubmit}
            onClick={handleCheck}
            className="px-6 py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 disabled:opacity-40 transition-colors min-h-[48px]"
          >
            تحقق من الإجابة
          </button>
        ) : (
          <button
            type="button"
            onClick={handleNext}
            className="px-6 py-3 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-bold text-sm min-h-[48px]"
          >
            {currentIdx < questions.length - 1 ? 'السؤال التالي' : 'عرض النتيجة النهائية'}
          </button>
        )}
      </div>
    </div>
  );
};
