import React, { useState } from 'react';
import { Loader2, Mic, MicOff, Send, Sparkles } from 'lucide-react';
import { type FeynmanResult, type TutorMessage } from '../../services/aiClient';
import { AIOrchestrator, useAiOrchestrator } from '../../services/AIOrchestrator';
import { useAppStore } from '../../store/useAppStore';
import type { CurriculumLesson, CurriculumSubject, StudentProfile } from '../../types/curriculum';
import { LocalAiToggleControl, OnlineUnavailableNotice } from '../LocalAiControls';
import { MathText } from '../MathText';

interface SocraticTutorPanelProps {
  profile: StudentProfile;
  subject: CurriculumSubject;
  lesson: CurriculumLesson;
}

export const SocraticTutorPanel: React.FC<SocraticTutorPanelProps> = ({
  profile,
  subject,
  lesson,
}) => {
  const addXp = useAppStore((s) => s.addXp);
  const orchestrator = useAiOrchestrator();
  const [messages, setMessages] = useState<TutorMessage[]>([
    {
      role: 'assistant',
      content: `أهلاً ${profile.name}! أنا معلمك الذكي لدرس «${lesson.title}». اسألني عن أي فكرة لم تتضح لك، وسأساعدك بالأسئلة التوجيهية خطوة بخطوة لتصل إلى الإجابة بنفسك.`,
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [needsSettings, setNeedsSettings] = useState(false);

  const lessonText = [
    lesson.explanation.intro,
    ...lesson.explanation.sections.map((s) => `${s.heading}: ${s.body}`),
    lesson.timeline?.length
      ? `التواريخ والأحداث في الدرس:\n${lesson.timeline.map((t) => `- ${t.date}: ${t.event} (${t.significance})`).join('\n')}`
      : '',
    lesson.keyTerms?.length
      ? `المصطلحات والشخصيات والأماكن:\n${lesson.keyTerms.map((k) => `- ${k.term} (${k.category}): ${k.definition}`).join('\n')}`
      : '',
    lesson.documentAnalysis
      ? `الوثيقة في الدرس (${lesson.documentAnalysis.documentSource}):\n${lesson.documentAnalysis.documentText}`
      : '',
    lesson.missingPagesNote ? `ملاحظة: ${lesson.missingPagesNote}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const nextMessages: TutorMessage[] = [...messages, { role: 'user', content: trimmed }];
    setMessages(nextMessages);
    setInput('');
    setError('');
    setNeedsSettings(false);
    setLoading(true);

    try {
      const reply = await AIOrchestrator.askSocraticTutor({
        channelKey: 'lesson_tools_tutor',
        studentName: profile.name,
        level: profile.level,
        grade: profile.grade,
        stream: profile.stream,
        subjectName: subject.name,
        lessonTitle: lesson.title,
        lessonSummary: lesson.summary,
        lessonExplanation: lessonText,
        strictBookOnly: lesson.strictBookOnly,
        sourcePage: lesson.sourcePage,
        lesson,
        messages: nextMessages,
      });
      setMessages([...nextMessages, { role: 'assistant', content: reply }]);
      addXp(10, subject.id, 1);
    } catch (err) {
      if (!AIOrchestrator.isStaleOrCancelledError(err)) {
        setError(err instanceof Error ? err.message : 'تعذر الاتصال بالمعلم الذكي.');
        setNeedsSettings(AIOrchestrator.needsSettingsFromError(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const isGeo = subject.id.includes('geography');
  const quickPrompts = lesson.strictBookOnly
    ? [
        isGeo
          ? 'لخّص لي أهم المعالم والأرقام الجغرافية الواردة في هذا الدرس فقط'
          : 'لخّص لي أهم التواريخ الواردة في هذا الدرس فقط',
        'اشرح لي الفكرة الرئيسية في هذا الدرس من الكتاب',
        'أعطني سؤالاً تدريبياً من محتوى هذا الدرس',
      ]
    : [
        'لم أفهم الفكرة الأساسية في هذا الدرس، من أين أبدأ؟',
        'أعطني سؤالاً تدريبياً لأختبر فهمي خطوة بخطوة',
        'ما هو الخطأ الشائع الذي يقع فيه التلاميذ في الامتحان؟',
      ];

  return (
    <div className="space-y-4">
      {lesson.strictBookOnly && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:text-emerald-200">
          الالتزام بالكتاب المدرسي: يجيب المعلم الذكي انطلاقاً من نص الدرس فقط، وإذا لم يجد الجواب في الكتاب سيقول لك: «لم أجده في الكتاب، راجع الأستاذ».
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {quickPrompts.map((p) => (
          <button
            key={p}
            type="button"
            disabled={loading}
            onClick={() => sendMessage(p)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-500 transition-colors min-h-[40px]"
          >
            {p}
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-4 space-y-3 max-h-[380px] overflow-y-auto">
        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`flex ${m.role === 'user' ? 'justify-start' : 'justify-end'}`}
          >
            <div
              className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                m.role === 'user'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
              }`}
            >
              <MathText text={m.content} />
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-end">
            <div className="inline-flex items-center gap-2 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-4 py-3 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
              <span>المعلم يفكر في سؤال توجيهي مناسب...</span>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
          مصدر إجابة المعلم الذكي:
        </span>
        <LocalAiToggleControl variant="inline" showBadge />
      </div>

      {orchestrator.activeSource === 'none' && !error && <OnlineUnavailableNotice />}

      {error && (
        needsSettings ? (
          <OnlineUnavailableNotice message={error} />
        ) : (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="اكتب سؤالك أو محاولتك في الحل..."
          className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 min-h-[48px]"
        />
        <button
          type="submit"
          disabled={!input.trim() || loading}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 disabled:opacity-40 min-h-[48px]"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">إرسال</span>
        </button>
      </form>
    </div>
  );
};

interface FeynmanPanelProps {
  profile: StudentProfile;
  subject: CurriculumSubject;
  lesson: CurriculumLesson;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const FeynmanPanel: React.FC<FeynmanPanelProps> = ({
  profile,
  subject,
  lesson,
}) => {
  const { addXp, unlockBadge } = useAppStore();
  const orchestrator = useAiOrchestrator();
  const [explanation, setExplanation] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<FeynmanResult | null>(null);
  const [error, setError] = useState('');
  const [needsSettings, setNeedsSettings] = useState(false);
  const [listening, setListening] = useState(false);

  const speechCtor =
    typeof window !== 'undefined'
      ? ((window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike })
          .SpeechRecognition ||
          (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike })
            .webkitSpeechRecognition)
      : undefined;

  const toggleVoiceInput = () => {
    if (!speechCtor) {
      setError('التسجيل الصوتي المباشر غير مدعوم في هذا المتصفح، يمكنك كتابة شرحك مباشرة.');
      return;
    }
    if (listening) {
      setListening(false);
      return;
    }
    AIOrchestrator.stopAllSpeech();
    setError('');
    setNeedsSettings(false);
    const recognition = new speechCtor();
    recognition.lang = subject.language === 'fr' ? 'fr-FR' : subject.language === 'en' ? 'en-US' : 'ar-DZ';
    recognition.interimResults = false;
    recognition.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setExplanation((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    setListening(true);
    recognition.start();
  };

  const handleEvaluate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (explanation.trim().length < 8) {
      setError('اكتب شرحك في جملتين واضحتين على الأقل ليتمكن المعلم من تقييمه.');
      return;
    }
    setError('');
    setNeedsSettings(false);
    setLoading(true);
    try {
      const res = await AIOrchestrator.evaluateFeynman({
        channelKey: 'lesson_tools_feynman',
        studentName: profile.name,
        level: profile.level,
        grade: profile.grade,
        lessonTitle: lesson.title,
        lessonSummary: lesson.summary,
        studentExplanation: explanation,
        lesson,
      });
      setResult(res);
      addXp(25, subject.id, 3);
      unlockBadge('feynman_pro');
    } catch (err) {
      if (!AIOrchestrator.isStaleOrCancelledError(err)) {
        setError(err instanceof Error ? err.message : 'تعذر تقييم الشرح حالياً.');
        setNeedsSettings(AIOrchestrator.needsSettingsFromError(err));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 p-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
        <strong>تقنية فاينمان:</strong> تخيّل أنك تشرح درس «{lesson.title}» لصديقك بأسلوبك الخاص دون النظر إلى الملخص. كلما شرحت ببساطة أكثر، تأكدت من فهمك الحقيقي!
      </div>

      <form onSubmit={handleEvaluate} className="space-y-3">
        <textarea
          rows={5}
          value={explanation}
          onChange={(e) => setExplanation(e.target.value)}
          placeholder="اكتب هنا شرحك للدرس بكلماتك البسيطة..."
          className="w-full rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 text-sm sm:text-base leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={toggleVoiceInput}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold min-h-[44px] ${
              listening
                ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{listening ? 'جاري الاستماع...' : 'إملاء صوتي'}</span>
          </button>

          <button
            type="submit"
            disabled={loading || explanation.trim().length < 8}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 disabled:opacity-40 min-h-[48px]"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{loading ? 'جاري التقييم...' : 'قيّم شرحي بالذكاء الاصطناعي'}</span>
          </button>
        </div>
      </form>

      {orchestrator.activeSource === 'none' && !error && <OnlineUnavailableNotice />}

      {error && (
        needsSettings ? (
          <OnlineUnavailableNotice message={error} />
        ) : (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )
      )}

      {result && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-emerald-200/70 dark:border-emerald-800 pb-3">
            <span className="font-bold text-base">تقييم فهمك للدرس</span>
            <span className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
              {result.score}%
            </span>
          </div>

          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            <MathText text={result.feedback} />
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-4">
              <h5 className="text-xs font-bold text-emerald-700 dark:text-emerald-400 mb-2">
                نقاط أتقنتها
              </h5>
              <ul className="space-y-1.5 text-sm list-disc list-inside text-slate-700 dark:text-slate-300">
                {result.strengths.map((s, idx) => (
                  <li key={idx}><MathText text={s} /></li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-4">
              <h5 className="text-xs font-bold text-amber-700 dark:text-amber-400 mb-2">
                نقاط تحتاج تعزيزاً أو لم تُذكر
              </h5>
              <ul className="space-y-1.5 text-sm list-disc list-inside text-slate-700 dark:text-slate-300">
                {result.missingPoints.length ? (
                  result.missingPoints.map((m, idx) => (
                    <li key={idx}><MathText text={m} /></li>
                  ))
                ) : (
                  <li>شرحك شامل لجميع العناصر الأساسية!</li>
                )}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
