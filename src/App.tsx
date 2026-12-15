import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Calculator,
  Check,
  ChevronDown,
  ClipboardCheck,
  FilePlus2,
  Moon,
  Shield,
  Sun,
  Timer,
  TrendingUp,
} from 'lucide-react';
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

const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  icon: typeof Calculator;
}> = [
  { id: 'puan', label: 'Puan Hesapla', icon: Calculator },
  { id: 'sayac', label: 'Sayaç', icon: Timer },
  { id: 'deneme-yap', label: 'Deneme Sınavı Oluştur', icon: FilePlus2 },
  { id: 'deneme', label: 'Başarı Grafiği', icon: TrendingUp },
  { id: 'hazir-deneme', label: 'Hazır Deneme Çöz', icon: ClipboardCheck },
  { id: 'konular', label: 'Ders ve Konular', icon: BookOpen },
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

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

  const activeNavItem = NAV_ITEMS.find((item) => item.id === activeTab);
  const ActiveNavIcon = activeNavItem?.icon ?? Shield;
  const activeNavLabel =
    activeTab === 'yonetim' ? 'Yönetim' : (activeNavItem?.label ?? 'Menü');

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-40 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-xs">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-4">
          <button
            type="button"
            onClick={() => {
              setActiveTab('puan');
              setMenuOpen(false);
            }}
            className="text-base sm:text-lg font-extrabold tracking-tight text-indigo-700 dark:text-indigo-400 whitespace-nowrap shrink-0 font-display"
          >
            LGS Koçum
          </button>

          <div ref={menuContainerRef} className="relative lg:hidden min-w-0">
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="h-9 px-2.5 sm:px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 max-w-[190px] sm:max-w-[260px] transition-colors"
            >
              <ActiveNavIcon className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span className="truncate">{activeNavLabel}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform ${
                  menuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Sayfa seçimi"
                className="absolute left-1/2 -translate-x-1/2 sm:left-0 sm:translate-x-0 top-full mt-2 w-[min(92vw,320px)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C2E] shadow-xl p-1.5 space-y-0.5 z-50"
              >
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMenuOpen(false);
                      }}
                      className={`w-full px-3 py-2.5 rounded-lg text-left text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 transition-colors ${
                        active
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active
                              ? 'text-indigo-600 dark:text-indigo-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {active && (
                        <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Ana menü"
            className="hidden lg:flex items-center gap-1 xl:gap-1.5"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(item.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs xl:text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => {
                setActiveTab((prev) => (prev === 'yonetim' ? 'puan' : 'yonetim'));
                setMenuOpen(false);
              }}
              aria-pressed={activeTab === 'yonetim'}
              aria-label="Yönetim Paneli"
              title="Yönetim Paneli"
              className={`h-8 w-8 sm:h-9 sm:w-9 rounded-lg border inline-flex items-center justify-center transition-colors shrink-0 ${
                activeTab === 'yonetim'
                  ? 'border-indigo-600 bg-indigo-600 text-white dark:border-indigo-500 dark:bg-indigo-500'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Shield className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Aydınlık tema' : 'Karanlık tema'}
              title={isDark ? 'Aydınlık tema' : 'Karanlık tema'}
              className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center transition-colors shrink-0"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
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
