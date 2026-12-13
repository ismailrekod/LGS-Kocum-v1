import { useMemo, useState } from 'react';
import { BookOpenCheck, Play, Repeat } from 'lucide-react';
import { SUBJECT_NAMES, TOPICS_DATA } from '../data/curriculum';
import { LGS_QUESTIONS } from '../data/questions';
import type { SubjectName, TopicProgress } from '../types/lgs';

interface TopicTrackerProps {
  topicProgress: Record<string, TopicProgress>;
  onToggleDone: (topicId: string) => void;
  onToggleReview: (topicId: string) => void;
  onStartTopicQuiz: (topicId: string) => void;
}

export function TopicTracker({
  topicProgress,
  onToggleDone,
  onToggleReview,
  onStartTopicQuiz,
}: TopicTrackerProps) {
  const [subjectFilter, setSubjectFilter] = useState<'Tümü' | SubjectName>('Tümü');
  const [onlyReview, setOnlyReview] = useState(false);

  const summary = useMemo(() => {
    const doneCount = TOPICS_DATA.filter((t) => topicProgress[t.id]?.done).length;
    const reviewCount = TOPICS_DATA.filter((t) => topicProgress[t.id]?.review).length;
    const pct = Math.round((doneCount / TOPICS_DATA.length) * 100);
    return { doneCount, reviewCount, pct };
  }, [topicProgress]);

  const filteredTopics = useMemo(() => {
    return TOPICS_DATA.filter((t) => {
      if (subjectFilter !== 'Tümü' && t.sub !== subjectFilter) return false;
      if (onlyReview && !topicProgress[t.id]?.review) return false;
      return true;
    });
  }, [subjectFilter, onlyReview, topicProgress]);

  const questionCountByTopic = useMemo(() => {
    const map: Record<string, number> = {};
    for (const q of LGS_QUESTIONS) {
      map[q.topicId] = (map[q.topicId] || 0) + 1;
    }
    return map;
  }, []);

  return (
    <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          2027 LGS Konu Takip Çizelgesi
        </h2>
        <span className="text-xs font-mono-num font-semibold text-slate-500 dark:text-slate-400">
          {summary.doneCount} / {TOPICS_DATA.length} Konu Tamamlandı
        </span>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300">
          <span>Genel Müfredat İlerlemen</span>
          <span className="font-mono-num text-emerald-700 dark:text-emerald-400">
            %{summary.pct}
          </span>
        </div>
        <div className="h-3 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${summary.pct}%` }}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900/70">
          {(['Tümü', ...SUBJECT_NAMES] as const).map((sub) => {
            const active = subjectFilter === sub;
            return (
              <button
                key={sub}
                type="button"
                onClick={() => setSubjectFilter(sub)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {sub}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setOnlyReview((v) => !v)}
          className={`h-9 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
            onlyReview
              ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <Repeat className="w-3.5 h-3.5" />
          Tekrar İşaretliler ({summary.reviewCount})
        </button>
      </div>

      {filteredTopics.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Seçili filtreye uygun konu bulunamadı.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {filteredTopics.map((topic) => {
            const prog = topicProgress[topic.id] || { done: false, review: false };
            const qCount = questionCountByTopic[topic.id] || 0;

            return (
              <div
                key={topic.id}
                className={`px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                  prog.done
                    ? 'bg-emerald-50/40 dark:bg-emerald-950/15'
                    : prog.review
                      ? 'bg-amber-50/40 dark:bg-amber-950/15'
                      : 'bg-white dark:bg-[#131C2E]'
                }`}
              >
                <label className="flex items-start gap-3 flex-1 min-w-[220px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prog.done}
                    onChange={() => onToggleDone(topic.id)}
                    className="mt-0.5 h-5 w-5 rounded border-slate-300 text-emerald-600 focus:ring-indigo-500 cursor-pointer shrink-0 accent-emerald-600"
                  />
                  <div>
                    <div
                      className={`text-sm font-semibold ${
                        prog.done
                          ? 'line-through text-slate-400 dark:text-slate-500'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {topic.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
                      {topic.sub} · {qCount} Kazanım Sorusu
                      {prog.done ? ' · Tamamlandı' : ''}
                      {prog.review && !prog.done ? ' · Tekrar İşaretli' : ''}
                    </div>
                  </div>
                </label>

                <div className="flex items-center gap-2 shrink-0">
                  {qCount > 0 && (
                    <button
                      type="button"
                      onClick={() => onStartTopicQuiz(topic.id)}
                      className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {qCount} Soru Çöz
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onToggleReview(topic.id)}
                    className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                      prog.review
                        ? 'border-amber-400 bg-amber-100/80 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {prog.done ? (
                      <BookOpenCheck className="w-3.5 h-3.5" />
                    ) : (
                      <Repeat className="w-3.5 h-3.5" />
                    )}
                    {prog.review ? 'Tekrarda' : 'Tekrar'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
