import { useCallback, useEffect, useRef, useState } from 'react';
import { Moon, Shield, Sun } from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { CountdownStrip } from './components/CountdownStrip';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';
import { PracticeQuiz, type QuizLaunchRequest } from './components/PracticeQuiz';
import { ReadyExams } from './components/ReadyExams';
import { SavedExams } from './components/SavedExams';
import { ScoreCalculator } from './components/ScoreCalculator';
import { StudyTimer } from './components/StudyTimer';
import { TopicTracker } from './components/TopicTracker';
import { STORAGE_KEYS } from './data/curriculum';
import { setAutoUpdateDeferred, setAutoUpdateNotifier } from './lib/autoUpdate';
import type { ExamRecord, TabId, TopicProgress } from './types/lgs';

const NAV_ITEMS: Array<{ id: TabId; label: string }> = [
  { id: 'puan', label: 'Puan Hesapla' },
  { id: 'sayac', label: 'Sayaç' },
  { id: 'deneme-yap', label: 'Deneme Sınavı Oluştur' },
  { id: 'deneme', label: 'Başarı Grafiği' },
  { id: 'hazir-deneme', label: 'Hazır Deneme Çöz' },
  { id: 'konular', label: 'Ders ve Konular' },
];

function readInitialDarkMode(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.theme) === 'dark';
  } catch {
    return false;
  }
}

function readInitialExams(): ExamRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.exams);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readInitialTopicProgress(): Record<string, TopicProgress> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.topics);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('puan');
  const [isDark, setIsDark] = useState<boolean>(readInitialDarkMode);
  const [exams, setExams] = useState<ExamRecord[]>(readInitialExams);
  const [topicProgress, setTopicProgress] = useState<Record<string, TopicProgress>>(
    readInitialTopicProgress
  );
  const [quizLaunch, setQuizLaunch] = useState<QuizLaunchRequest | null>(null);
  const [readyExamFocused, setReadyExamFocused] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    const metaTheme = document.getElementById('meta-theme');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#0b1120' : '#4338ca');
    }
    try {
      localStorage.setItem(STORAGE_KEYS.theme, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage write errors
    }
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.exams, JSON.stringify(exams));
    } catch {
      // Ignore storage write errors
    }
  }, [exams]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.topics, JSON.stringify(topicProgress));
    } catch {
      // Ignore storage write errors
    }
  }, [topicProgress]);

  const notify = useCallback((message: string) => {
    setToastMsg(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    setAutoUpdateNotifier(notify);
    return () => {
      setAutoUpdateNotifier(null);
    };
  }, [notify]);

  useEffect(() => {
    setAutoUpdateDeferred(readyExamFocused);
  }, [readyExamFocused]);

  const handleSaveExam = useCallback((record: ExamRecord) => {
    setExams((prev) => [...prev, record]);
  }, []);

  const handleDeleteExam = useCallback(
    (id: number) => {
      setExams((prev) => prev.filter((item) => item.id !== id));
      notify('Deneme kaydı silindi.');
    },
    [notify]
  );

  const handleToggleTopicDone = useCallback((topicId: string) => {
    setTopicProgress((prev) => {
      const cur = prev[topicId] || { done: false, review: false };
      return {
        ...prev,
        [topicId]: { ...cur, done: !cur.done },
      };
    });
  }, []);

  const handleToggleTopicReview = useCallback((topicId: string) => {
    setTopicProgress((prev) => {
      const cur = prev[topicId] || { done: false, review: false };
      return {
        ...prev,
        [topicId]: { ...cur, review: !cur.review },
      };
    });
  }, []);

  const handleFlagTopicReview = useCallback(
    (topicId: string) => {
      setTopicProgress((prev) => {
        const cur = prev[topicId] || { done: false, review: false };
        return {
          ...prev,
          [topicId]: { ...cur, review: true },
        };
      });
      notify('Konu tekrar listesine eklendi.');
    },
    [notify]
  );

  const handleStartTopicQuiz = useCallback((topicId: string) => {
    setQuizLaunch({ topicId, nonce: Date.now() });
    setActiveTab('deneme-yap');
  }, []);

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-xs">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 lg:gap-5">
          <button
            type="button"
            onClick={() => setActiveTab('puan')}
            className="text-lg font-extrabold tracking-tight text-indigo-700 dark:text-indigo-400 whitespace-nowrap shrink-0 font-display"
          >
            LGS Koçum
          </button>

          <nav
            aria-label="Ana menü"
            className="hidden md:flex items-center gap-3.5 xl:gap-5 overflow-x-auto"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1.5 text-[13px] xl:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() =>
                setActiveTab((prev) => (prev === 'yonetim' ? 'puan' : 'yonetim'))
              }
              aria-pressed={activeTab === 'yonetim'}
              className={`h-9 px-3 rounded-lg border text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'yonetim'
                  ? 'border-indigo-600 bg-indigo-600 text-white dark:border-indigo-500 dark:bg-indigo-500'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Shield className="w-4 h-4" />
              <span className="hidden sm:inline">Yönetim</span>
            </button>
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span className="hidden sm:inline">{isDark ? 'Aydınlık' : 'Karanlık'}</span>
            </button>
          </div>
        </div>

        <nav
          aria-label="Mobil menü"
          className="md:hidden border-t border-slate-100 dark:border-slate-800/80 px-4 py-2 flex items-center gap-4 overflow-x-auto"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300'
                    : 'border-transparent text-slate-600 dark:text-slate-400'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-6">
        {activeTab !== 'yonetim' && !(activeTab === 'hazir-deneme' && readyExamFocused) && (
          <CountdownStrip />
        )}

        <section className={activeTab === 'puan' ? 'block' : 'hidden'}>
          <ScoreCalculator
            examsCount={exams.length}
            onSaveExam={handleSaveExam}
            onNotify={notify}
          />
        </section>

        <section className={activeTab === 'sayac' ? 'block' : 'hidden'}>
          <StudyTimer onNotify={notify} />
        </section>

        <section className={activeTab === 'deneme-yap' ? 'block' : 'hidden'}>
          <PracticeQuiz
            launchRequest={quizLaunch}
            onSaveExam={handleSaveExam}
            onFlagTopicReview={handleFlagTopicReview}
            onGoToExams={() => setActiveTab('deneme')}
            onNotify={notify}
          />
        </section>

        <section className={activeTab === 'deneme' ? 'block' : 'hidden'}>
          <SavedExams
            exams={exams}
            onDeleteExam={handleDeleteExam}
            onGoToQuiz={() => setActiveTab('deneme-yap')}
            onGoToReadyExams={() => setActiveTab('hazir-deneme')}
            onGoToCalculator={() => setActiveTab('puan')}
          />
        </section>

        <section className={activeTab === 'hazir-deneme' ? 'block' : 'hidden'}>
          <ReadyExams
            isTabActive={activeTab === 'hazir-deneme'}
            onSaveExam={handleSaveExam}
            onFlagTopicReview={handleFlagTopicReview}
            onGoToExams={() => setActiveTab('deneme')}
            onGoToRandomExam={() => setActiveTab('deneme-yap')}
            onFocusModeChange={setReadyExamFocused}
            onNotify={notify}
          />
        </section>

        <section className={activeTab === 'konular' ? 'block' : 'hidden'}>
          <TopicTracker
            topicProgress={topicProgress}
            onToggleDone={handleToggleTopicDone}
            onToggleReview={handleToggleTopicReview}
            onStartTopicQuiz={handleStartTopicQuiz}
          />
        </section>

        {activeTab === 'yonetim' && (
          <section>
            <AdminDashboard onNotify={notify} />
          </section>
        )}
      </main>

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs sm:text-sm font-semibold shadow-lg border border-slate-700 dark:border-slate-300 whitespace-nowrap"
        >
          {toastMsg}
        </div>
      )}

      <OfflineBanner />
    </div>
  );
}
