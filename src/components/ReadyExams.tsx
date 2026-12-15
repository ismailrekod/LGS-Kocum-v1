import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Calculator,
  CheckCircle2,
  ClipboardList,
  Clock,
  Eraser,
  Flag,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  User,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import { SUBJECTS, STORAGE_KEYS, SUB_TO_ID, TOPICS_DATA } from '../data/curriculum';
import { calculateMebScore } from '../data/mebScoring';
import { READY_EXAMS } from '../data/readyExams';
import {
  buildCombinedScoreState,
  computeSingleSessionMebEstimate,
  emptySubjectBreakdowns,
  getTodayKey,
  gradeExamSession,
  resolveAssetUrl,
  SAYISAL_DURATION_SECS,
  SAYISAL_SUBJECTS,
  SOZEL_DURATION_SECS,
  SOZEL_SUBJECTS,
} from '../lib/examEngine';
import {
  getOrCreateClientId,
  logExamAttemptToCloud,
  readStoredStudentName,
  saveStoredStudentName,
} from '../lib/firebase';
import type {
  ExamRecord,
  ExamSessionResult,
  LgsQuestion,
  OptionLetter,
  ReadyExamDraft,
  ReadyExamHistoryEntry,
  ReadyExamPackage,
  SessionType,
  SubjectBreakdown,
  SubjectKey,
} from '../types/lgs';

interface ReadyExamsProps {
  isTabActive?: boolean;
  onSaveExam: (exam: ExamRecord) => void;
  onFlagTopicReview: (topicId: string) => void;
  onGoToExams: () => void;
  onGoToRandomExam: () => void;
  onFocusModeChange: (focused: boolean) => void;
  onNotify: (message: string) => void;
}

type ReadyPhase =
  | 'catalog'
  | 'lobby'
  | 'active'
  | 'session-transition'
  | 'final-result';

type ReviewFilter = 'all' | 'sozel' | 'sayisal' | 'wrong' | 'blank' | 'flagged';

function readReadyExamHistory(): Record<string, ReadyExamHistoryEntry> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.readyExamHistory);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeReadyExamHistory(data: Record<string, ReadyExamHistoryEntry>): void {
  try {
    localStorage.setItem(STORAGE_KEYS.readyExamHistory, JSON.stringify(data));
  } catch {
    // Ignore storage write errors
  }
}

function readReadyExamDraft(): ReadyExamDraft | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.readyExamDraft);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReadyExamDraft>;
    if (!parsed || typeof parsed.examId !== 'string') return null;
    if (parsed.activeSession !== 'sozel' && parsed.activeSession !== 'sayisal') return null;
    return {
      examId: parsed.examId,
      activeSession: parsed.activeSession,
      currentIdx: typeof parsed.currentIdx === 'number' ? parsed.currentIdx : 0,
      answers: parsed.answers && typeof parsed.answers === 'object' ? parsed.answers : {},
      flaggedIds: Array.isArray(parsed.flaggedIds) ? parsed.flaggedIds : [],
      remainingSecs: typeof parsed.remainingSecs === 'number' ? parsed.remainingSecs : 0,
      isPaused: Boolean(parsed.isPaused),
      sozelResult: parsed.sozelResult ?? null,
      sayisalResult: parsed.sayisalResult ?? null,
      updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : Date.now(),
    };
  } catch {
    return null;
  }
}

function writeReadyExamDraft(draft: ReadyExamDraft | null): void {
  try {
    if (!draft) {
      localStorage.removeItem(STORAGE_KEYS.readyExamDraft);
    } else {
      localStorage.setItem(STORAGE_KEYS.readyExamDraft, JSON.stringify(draft));
    }
  } catch {
    // Ignore storage write errors
  }
}

function getSessionDurationSecs(exam: ReadyExamPackage, session: SessionType): number {
  if (session === 'sozel') {
    return exam.sozelDurationSecs ?? SOZEL_DURATION_SECS;
  }
  return exam.sayisalDurationSecs ?? SAYISAL_DURATION_SECS;
}

function getSessionQuestions(exam: ReadyExamPackage, session: SessionType): LgsQuestion[] {
  return session === 'sozel' ? exam.sozelQuestions : exam.sayisalQuestions;
}

function getExamTotalQuestions(exam: ReadyExamPackage): number {
  return exam.sozelQuestions.length + exam.sayisalQuestions.length;
}

function getExamTotalMinutes(exam: ReadyExamPackage): number {
  let totalSecs = 0;
  if (exam.sozelQuestions.length > 0) {
    totalSecs += getSessionDurationSecs(exam, 'sozel');
  }
  if (exam.sayisalQuestions.length > 0) {
    totalSecs += getSessionDurationSecs(exam, 'sayisal');
  }
  return Math.round(totalSecs / 60);
}

function formatFormatLabel(exam: ReadyExamPackage): string {
  if (exam.format === 'tam') return '2 Oturum (Sözel + Sayısal)';
  if (exam.format === 'sozel') return 'Tek Oturum (Sözel)';
  return 'Tek Oturum (Sayısal)';
}

function buildSubjectCounts(questions: LgsQuestion[]) {
  const counts: Partial<Record<SubjectKey, number>> = {};
  for (const q of questions) {
    const k = SUB_TO_ID[q.sub];
    counts[k] = (counts[k] || 0) + 1;
  }
  return counts;
}

export function ReadyExams({
  isTabActive = true,
  onSaveExam,
  onFlagTopicReview,
  onGoToExams,
  onGoToRandomExam,
  onFocusModeChange,
  onNotify,
}: ReadyExamsProps) {
  const orderedExams = useMemo(
    () => [...READY_EXAMS].sort((a, b) => a.order - b.order),
    []
  );

  const [phase, setPhase] = useState<ReadyPhase>('catalog');
  const [selectedExamId, setSelectedExamId] = useState<string | null>(null);
  const [studentName, setStudentName] = useState<string>(() => readStoredStudentName());
  const [historyMap, setHistoryMap] = useState<Record<string, ReadyExamHistoryEntry>>(
    readReadyExamHistory
  );
  const [savedDraft, setSavedDraft] = useState<ReadyExamDraft | null>(() => {
    const draft = readReadyExamDraft();
    if (!draft) return null;
    return READY_EXAMS.some((e) => e.id === draft.examId) ? draft : null;
  });

  // Active exam state
  const [activeSession, setActiveSession] = useState<SessionType>('sozel');
  const [activeAnswers, setActiveAnswers] = useState<Record<string, OptionLetter>>({});
  const [flaggedIds, setFlaggedIds] = useState<string[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [remainingSecs, setRemainingSecs] = useState(SOZEL_DURATION_SECS);
  const [isPaused, setIsPaused] = useState(false);
  const [confirmFinishOpen, setConfirmFinishOpen] = useState(false);

  // Completed session results
  const [sozelResult, setSozelResult] = useState<ExamSessionResult | null>(null);
  const [sayisalResult, setSayisalResult] = useState<ExamSessionResult | null>(null);
  const [lastCompletedSession, setLastCompletedSession] = useState<SessionType | null>(null);

  // Review & modals
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [zoomedImage, setZoomedImage] = useState<{ src: string; alt: string } | null>(null);
  const [pendingSession, setPendingSession] = useState<SessionType | null>(null);
  const [nameModalOpen, setNameModalOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [nameError, setNameError] = useState('');

  const activeAnswersRef = useRef(activeAnswers);
  activeAnswersRef.current = activeAnswers;
  const savedAttemptIdRef = useRef<string | null>(null);
  const loggedSessionsRef = useRef<Set<string>>(new Set());

  const selectedExam = useMemo(
    () => orderedExams.find((e) => e.id === selectedExamId) ?? null,
    [orderedExams, selectedExamId]
  );

  // Toggle focus mode (hides global LGS countdown strip while an exam session is running)
  useEffect(() => {
    onFocusModeChange(phase === 'active');
    return () => onFocusModeChange(false);
  }, [phase, onFocusModeChange]);

  // Auto-pause countdown if user switches to another tab mid-exam
  useEffect(() => {
    if (!isTabActive && phase === 'active' && !isPaused) {
      setIsPaused(true);
    }
  }, [isTabActive, phase, isPaused]);

  // Persist active draft continuously while in active phase
  useEffect(() => {
    if (phase !== 'active' || !selectedExam) return;
    const draft: ReadyExamDraft = {
      examId: selectedExam.id,
      activeSession,
      currentIdx,
      answers: activeAnswers,
      flaggedIds,
      remainingSecs,
      isPaused,
      sozelResult,
      sayisalResult,
      updatedAtMs: Date.now(),
    };
    writeReadyExamDraft(draft);
    setSavedDraft(draft);
  }, [
    phase,
    selectedExam,
    activeSession,
    currentIdx,
    activeAnswers,
    flaggedIds,
    remainingSecs,
    isPaused,
    sozelResult,
    sayisalResult,
  ]);

  const recordCompletionHistory = useCallback(
    (exam: ReadyExamPackage, score: number, net: number) => {
      const totalQ = getExamTotalQuestions(exam);
      setHistoryMap((prev) => {
        const existing = prev[exam.id];
        const next: Record<string, ReadyExamHistoryEntry> = {
          ...prev,
          [exam.id]: {
            examId: exam.id,
            lastScore: score,
            lastNet: net,
            totalQ,
            completedAt: getTodayKey(),
            attemptsCount: (existing?.attemptsCount || 0) + 1,
          },
        };
        writeReadyExamHistory(next);
        return next;
      });
    },
    []
  );

  const launchSession = useCallback(
    (exam: ReadyExamPackage, session: SessionType) => {
      const duration = getSessionDurationSecs(exam, session);
      setSelectedExamId(exam.id);
      setActiveSession(session);
      setActiveAnswers({});
      setFlaggedIds([]);
      setCurrentIdx(0);
      setRemainingSecs(duration);
      setIsPaused(false);
      setConfirmFinishOpen(false);
      setPhase('active');
    },
    []
  );

  const requestStartSession = useCallback(
    (session: SessionType) => {
      if (!selectedExam) return;
      const existingName = readStoredStudentName() || studentName;
      if (existingName && existingName.trim().length >= 2) {
        if (!studentName) setStudentName(existingName);
        launchSession(selectedExam, session);
        return;
      }
      setPendingSession(session);
      setNameDraft('');
      setNameError('');
      setNameModalOpen(true);
    },
    [launchSession, selectedExam, studentName]
  );

  const handleSaveNickname = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameDraft.replace(/\s+/g, ' ').trim();
    if (cleaned.length < 2) {
      setNameError('En az 2 karakterlik bir kullanıcı adı yazmalısın.');
      return;
    }
    if (cleaned.length > 40) {
      setNameError('Kullanıcı adı en fazla 40 karakter olabilir.');
      return;
    }
    const saved = saveStoredStudentName(cleaned);
    setStudentName(saved);
    setNameModalOpen(false);
    setNameError('');
    if (pendingSession && selectedExam) {
      const target = pendingSession;
      setPendingSession(null);
      launchSession(selectedExam, target);
    } else {
      onNotify(`Kullanıcı adı "${saved}" olarak güncellendi.`);
    }
  };

  const finishActiveSession = useCallback(
    (timedOut = false) => {
      if (!selectedExam) return;
      const questions = getSessionQuestions(selectedExam, activeSession);
      const totalDuration = getSessionDurationSecs(selectedExam, activeSession);
      const usedSecs = timedOut
        ? totalDuration
        : Math.max(1, totalDuration - remainingSecs);

      const graded = gradeExamSession(
        activeSession,
        questions,
        activeAnswersRef.current,
        usedSecs
      );

      const nextSozel = activeSession === 'sozel' ? graded : sozelResult;
      const nextSayisal = activeSession === 'sayisal' ? graded : sayisalResult;

      if (activeSession === 'sozel') {
        setSozelResult(graded);
      } else {
        setSayisalResult(graded);
      }
      setLastCompletedSession(activeSession);
      setConfirmFinishOpen(false);
      setIsPaused(false);

      if (timedOut) {
        onNotify(
          `${activeSession === 'sozel' ? 'Sözel' : 'Sayısal'} bölüm süresi doldu ve tamamlandı.`
        );
      }

      const safePkgId = `ready_${selectedExam.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)}`;
      const activeNick = (readStoredStudentName() || studentName || 'Misafir').slice(0, 40);
      const clientToken = getOrCreateClientId();

      // Log single session only if standard LGS session size (50 or 40)
      const sessionKey = `${selectedExam.id}_${activeSession}`;
      const expectedSessionTotal = activeSession === 'sozel' ? 50 : 40;
      if (
        questions.length === expectedSessionTotal &&
        !loggedSessionsRef.current.has(sessionKey)
      ) {
        loggedSessionsRef.current.add(sessionKey);
        const sessionSubjects = {
          ...emptySubjectBreakdowns(),
          ...graded.subjects,
        } as Record<SubjectKey, SubjectBreakdown>;
        void logExamAttemptToCloud({
          clientId: clientToken,
          studentName: activeNick,
          mode: activeSession,
          packageId: safePkgId,
          correct: graded.correct,
          wrong: graded.wrong,
          blank: graded.blank,
          totalQ: questions.length,
          net: graded.net,
          sozelNet: activeSession === 'sozel' ? graded.net : 0,
          sayisalNet: activeSession === 'sayisal' ? graded.net : 0,
          score: 0,
          durationSecs: usedSecs,
          subjects: sessionSubjects,
        }).catch(() => {
          // Offline errors should never block the student
        });
      }

      const needsSozel = selectedExam.sozelQuestions.length > 0;
      const needsSayisal = selectedExam.sayisalQuestions.length > 0;
      const allDone =
        (!needsSozel || Boolean(nextSozel)) && (!needsSayisal || Boolean(nextSayisal));

      if (allDone) {
        writeReadyExamDraft(null);
        setSavedDraft(null);

        const attemptKey = `${selectedExam.id}_${selectedExam.order}_${Boolean(nextSozel)}_${Boolean(nextSayisal)}`;
        if (savedAttemptIdRef.current !== attemptKey) {
          savedAttemptIdRef.current = attemptKey;

          if (nextSozel && nextSayisal) {
            const combinedState = buildCombinedScoreState(nextSozel, nextSayisal);
            const meb = calculateMebScore(combinedState, '2024');
            const subjectBreakdowns = {} as Record<SubjectKey, SubjectBreakdown>;
            for (const sub of SUBJECTS) {
              const s = meb.subjects[sub.id];
              subjectBreakdowns[sub.id] = { d: s.d, y: s.y, net: s.net };
            }
            const totalQ = nextSozel.questions.length + nextSayisal.questions.length;

            onSaveExam({
              id: Date.now(),
              name: selectedExam.title,
              date: getTodayKey(),
              score: meb.score,
              net: meb.totalNet,
              totalQ,
              sozelNet: meb.sozelNet,
              sayisalNet: meb.sayisalNet,
              sourceType: 'Hazır Deneme',
              subjects: subjectBreakdowns,
            });
            recordCompletionHistory(selectedExam, meb.score, meb.totalNet);

            if (totalQ === 90) {
              void logExamAttemptToCloud({
                clientId: clientToken,
                studentName: activeNick,
                mode: 'tam',
                packageId: safePkgId,
                correct: nextSozel.correct + nextSayisal.correct,
                wrong: nextSozel.wrong + nextSayisal.wrong,
                blank: nextSozel.blank + nextSayisal.blank,
                totalQ: 90,
                net: meb.totalNet,
                sozelNet: meb.sozelNet,
                sayisalNet: meb.sayisalNet,
                score: meb.score,
                durationSecs: nextSozel.durationUsedSecs + nextSayisal.durationUsedSecs,
                subjects: subjectBreakdowns,
              }).catch(() => {
                // Keep local save working offline
              });
            }
          } else {
            const onlyResult = (nextSozel || nextSayisal)!;
            const estScore = computeSingleSessionMebEstimate(
              onlyResult.questions,
              onlyResult.subjects
            );
            const subjectBreakdowns = {
              ...emptySubjectBreakdowns(),
              ...onlyResult.subjects,
            } as Record<SubjectKey, SubjectBreakdown>;
            onSaveExam({
              id: Date.now(),
              name: selectedExam.title,
              date: getTodayKey(),
              score: estScore,
              net: onlyResult.net,
              totalQ: onlyResult.questions.length,
              sozelNet: onlyResult.session === 'sozel' ? onlyResult.net : 0,
              sayisalNet: onlyResult.session === 'sayisal' ? onlyResult.net : 0,
              sourceType: 'Hazır Deneme',
              subjects: subjectBreakdowns,
            });
            recordCompletionHistory(selectedExam, estScore, onlyResult.net);
          }

          onNotify(`${selectedExam.title} sonucu Kayıtlı Denemelere eklendi.`);
        }

        setReviewFilter('all');
        setPhase('final-result');
      } else {
        // Save mid-exam transition state in draft too
        const nextSession: SessionType = activeSession === 'sozel' ? 'sayisal' : 'sozel';
        const nextDuration = getSessionDurationSecs(selectedExam, nextSession);
        const midDraft: ReadyExamDraft = {
          examId: selectedExam.id,
          activeSession: nextSession,
          currentIdx: 0,
          answers: {},
          flaggedIds: [],
          remainingSecs: nextDuration,
          isPaused: true,
          sozelResult: nextSozel,
          sayisalResult: nextSayisal,
          updatedAtMs: Date.now(),
        };
        writeReadyExamDraft(midDraft);
        setSavedDraft(midDraft);
        setPhase('session-transition');
      }
    },
    [
      activeSession,
      onNotify,
      onSaveExam,
      recordCompletionHistory,
      remainingSecs,
      sayisalResult,
      selectedExam,
      sozelResult,
      studentName,
    ]
  );

  // Countdown tick — stops immediately while paused
  useEffect(() => {
    if (phase !== 'active' || isPaused) return;
    const timer = window.setInterval(() => {
      setRemainingSecs((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, isPaused]);

  // Auto-finish when remaining time hits 0
  useEffect(() => {
    if (phase === 'active' && !isPaused && remainingSecs === 0) {
      finishActiveSession(true);
    }
  }, [phase, isPaused, remainingSecs, finishActiveSession]);

  const handleSelectExamForLobby = (exam: ReadyExamPackage) => {
    savedAttemptIdRef.current = null;
    loggedSessionsRef.current.clear();
    setSelectedExamId(exam.id);
    setSozelResult(null);
    setSayisalResult(null);
    setLastCompletedSession(null);
    setActiveAnswers({});
    setFlaggedIds([]);
    setIsPaused(false);
    setPhase('lobby');
  };

  const handleResumeDraft = (draft: ReadyExamDraft) => {
    const exam = orderedExams.find((e) => e.id === draft.examId);
    if (!exam) return;
    savedAttemptIdRef.current = null;
    setSelectedExamId(exam.id);
    setSozelResult(draft.sozelResult);
    setSayisalResult(draft.sayisalResult);
    setActiveSession(draft.activeSession);
    setActiveAnswers(draft.answers);
    setFlaggedIds(draft.flaggedIds);
    const maxIdx = Math.max(0, getSessionQuestions(exam, draft.activeSession).length - 1);
    setCurrentIdx(Math.min(draft.currentIdx, maxIdx));
    setRemainingSecs(draft.remainingSecs);
    setIsPaused(false);
    setConfirmFinishOpen(false);
    setPhase('active');
    onNotify(`${exam.title} kaldığın yerden devam ediyor.`);
  };

  const handleDiscardDraft = () => {
    writeReadyExamDraft(null);
    setSavedDraft(null);
    onNotify('Yarım kalan deneme taslağı temizlendi.');
  };

  const toggleFlagQuestion = (qId: string) => {
    setFlaggedIds((prev) =>
      prev.includes(qId) ? prev.filter((id) => id !== qId) : [...prev, qId]
    );
  };

  // Combined final analysis (handles both 2-session and single-session exams)
  const finalAnalysis = useMemo(() => {
    if (!selectedExam) return null;
    const needsSozel = selectedExam.sozelQuestions.length > 0;
    const needsSayisal = selectedExam.sayisalQuestions.length > 0;
    if ((needsSozel && !sozelResult) || (needsSayisal && !sayisalResult)) {
      return null;
    }

    const allQuestions = [
      ...(sozelResult?.questions || []),
      ...(sayisalResult?.questions || []),
    ];
    const allAnswers: Record<string, OptionLetter> = {
      ...(sozelResult?.answers || {}),
      ...(sayisalResult?.answers || {}),
    };
    const totalCorrect = (sozelResult?.correct || 0) + (sayisalResult?.correct || 0);
    const totalWrong = (sozelResult?.wrong || 0) + (sayisalResult?.wrong || 0);
    const totalBlank = (sozelResult?.blank || 0) + (sayisalResult?.blank || 0);
    const totalNet = Number((totalCorrect - totalWrong / 3).toFixed(2));

    let score = 0;
    let estimate = '';
    let subjects = emptySubjectBreakdowns();

    if (sozelResult && sayisalResult) {
      const combined = buildCombinedScoreState(sozelResult, sayisalResult);
      const meb = calculateMebScore(combined, '2024');
      score = meb.score;
      estimate = meb.estimate;
      for (const sub of SUBJECTS) {
        const s = meb.subjects[sub.id];
        subjects[sub.id] = { d: s.d, y: s.y, net: s.net };
      }
    } else {
      const single = (sozelResult || sayisalResult)!;
      score = computeSingleSessionMebEstimate(single.questions, single.subjects);
      estimate = 'Tek Oturum MEB Ölçekli Tahmin';
      subjects = { ...subjects, ...single.subjects };
    }

    const wrongByTopic: Record<string, number> = {};
    for (const q of allQuestions) {
      const ua = allAnswers[q.id];
      if (ua && ua !== q.ans) {
        wrongByTopic[q.topicId] = (wrongByTopic[q.topicId] || 0) + 1;
      }
    }
    const weakTopics = Object.entries(wrongByTopic)
      .sort((a, b) => b[1] - a[1])
      .map(([topicId, wrongCount]) => {
        const t = TOPICS_DATA.find((item) => item.id === topicId);
        return {
          topicId,
          label: t ? `${t.sub} · ${t.title}` : topicId,
          wrongCount,
        };
      });

    return {
      score,
      estimate,
      totalNet,
      totalCorrect,
      totalWrong,
      totalBlank,
      allQuestions,
      allAnswers,
      subjects,
      weakTopics,
    };
  }, [selectedExam, sozelResult, sayisalResult]);

  // ---------------------------------------------------------------------------
  // 1. ACTIVE EXAM SESSION (Sticky Top Timer + Pause/Resume + Focus Mode)
  // ---------------------------------------------------------------------------
  if (phase === 'active' && selectedExam) {
    const activeQuestions = getSessionQuestions(selectedExam, activeSession);
    const activeTotalSecs = getSessionDurationSecs(selectedExam, activeSession);
    const q = activeQuestions[currentIdx];

    if (q) {
      const topicObj = TOPICS_DATA.find((t) => t.id === q.topicId);
      const userAns = activeAnswers[q.id];
      const isFlagged = flaggedIds.includes(q.id);
      const unansweredCount =
        activeQuestions.length - Object.keys(activeAnswers).length;
      const timerMins = String(Math.floor(remainingSecs / 60)).padStart(2, '0');
      const timerSecs = String(remainingSecs % 60).padStart(2, '0');
      const isLowTime = remainingSecs <= 300;
      const sessionTitle =
        activeSession === 'sozel' ? '1. Oturum · Sözel' : '2. Oturum · Sayısal';

      return (
        <div className="space-y-4">
          {/* Sticky Top Timer & Control Strip */}
          <div className="sticky top-2 z-30 rounded-2xl bg-white/95 dark:bg-[#131C2E]/95 backdrop-blur-xs border border-slate-200 dark:border-slate-700 shadow-sm px-4 py-2.5 sm:px-5 sm:py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {selectedExam.title} · {sessionTitle}
              </div>
              <div className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                Soru {currentIdx + 1} / {activeQuestions.length} ·{' '}
                {Object.keys(activeAnswers).length} İşaretli
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-2.5 ml-auto">
              <div
                aria-live="polite"
                className={`h-9 px-3 rounded-lg border font-mono-num text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  isPaused
                    ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                    : isLowTime
                      ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-slate-900 dark:text-slate-100'
                }`}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {timerMins}:{timerSecs}
                </span>
                <span className="text-[11px] font-medium opacity-75 hidden sm:inline">
                  / {Math.floor(activeTotalSecs / 60)} dk
                </span>
                {isPaused && (
                  <span className="text-[11px] font-semibold">· Duraklatıldı</span>
                )}
                {!isPaused && isLowTime && (
                  <span className="text-[11px] font-semibold">· Son 5 dk</span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsPaused((p) => !p)}
                aria-pressed={isPaused}
                className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  isPaused
                    ? 'border-indigo-600 bg-indigo-600 hover:bg-indigo-700 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100'
                }`}
              >
                {isPaused ? (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    Devam Et
                  </>
                ) : (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    Duraklat
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (unansweredCount > 0 && !confirmFinishOpen) {
                    setConfirmFinishOpen(true);
                    return;
                  }
                  finishActiveSession(false);
                }}
                className="h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Flag className="w-3.5 h-3.5" />
                Bölümü Bitir
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-col gap-5">
            {confirmFinishOpen && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs sm:text-sm font-medium text-amber-900 dark:text-amber-200">
                  Bu bölümde {unansweredCount} boş sorun var. Bölümü yine de bitirmek
                  istiyor musun?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmFinishOpen(false)}
                    className="h-8 px-3 rounded-lg border border-amber-300 dark:border-amber-700 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50"
                  >
                    Çözmeye Devam Et
                  </button>
                  <button
                    type="button"
                    onClick={() => finishActiveSession(false)}
                    className="h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                  >
                    Evet, Bölümü Bitir
                  </button>
                </div>
              </div>
            )}

            {isPaused ? (
              <div className="min-h-[340px] flex flex-col items-center justify-center text-center px-4 py-10 space-y-5">
                <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 inline-flex items-center justify-center">
                  <Pause className="w-6 h-6" />
                </div>
                <div className="space-y-1.5 max-w-md">
                  <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                    Sınav Duraklatıldı
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Gerçek sınav koşullarını korumak için süre durduruldu ve soru
                    içeriği gizlendi. Hazır olduğunda kaldığın saniyeden devam
                    edebilirsin.
                  </p>
                </div>
                <div className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                  Kalan Süre: {timerMins}:{timerSecs} · İşaretlenen:{' '}
                  {Object.keys(activeAnswers).length} / {activeQuestions.length}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setIsPaused(false)}
                    className="h-11 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <Play className="w-4 h-4" />
                    Sınava Devam Et
                  </button>
                  <button
                    type="button"
                    onClick={() => setPhase('catalog')}
                    className="h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    Taslağı Koru ve Çık
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="min-h-[380px] sm:min-h-[410px] flex flex-col justify-between gap-4">
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {q.sub}
                        {topicObj ? ` · ${topicObj.title}` : ''} · {q.source}
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleFlagQuestion(q.id)}
                        aria-pressed={isFlagged}
                        className={`h-8 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                          isFlagged
                            ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                        {isFlagged ? 'Kontrol İşaretli' : 'Kontrol Et'}
                      </button>
                    </div>

                    <p className="text-base sm:text-[17px] leading-relaxed font-medium text-slate-900 dark:text-slate-100 whitespace-pre-line">
                      {q.q}
                    </p>

                    {q.image && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            setZoomedImage({
                              src: resolveAssetUrl(q.image!),
                              alt: q.imageAlt || `${q.sub} soru görseli`,
                            })
                          }
                          className="group relative inline-flex max-w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white p-2.5 overflow-hidden hover:border-indigo-400 transition-colors"
                        >
                          <img
                            src={resolveAssetUrl(q.image)}
                            alt={q.imageAlt || `${q.sub} soru görseli`}
                            className="max-h-72 sm:max-h-80 w-auto object-contain mx-auto"
                            loading="lazy"
                          />
                          <span className="absolute bottom-2 right-2 h-7 px-2 rounded-lg bg-slate-900/75 text-white text-[11px] font-medium inline-flex items-center gap-1 opacity-85 group-hover:opacity-100">
                            <ZoomIn className="w-3.5 h-3.5" />
                            Büyüt
                          </span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5 pt-2">
                    {(['A', 'B', 'C', 'D'] as OptionLetter[]).map((letter) => {
                      const selected = userAns === letter;
                      const optImg = q.optionImages?.[letter];
                      return (
                        <button
                          key={letter}
                          type="button"
                          onClick={() =>
                            setActiveAnswers((prev) => ({
                              ...prev,
                              [q.id]: letter,
                            }))
                          }
                          className={`w-full text-left px-4 py-3.5 rounded-xl border text-sm sm:text-[15px] font-medium flex items-start gap-3 transition-colors ${
                            selected
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'bg-slate-50/70 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-indigo-300 dark:hover:border-indigo-700'
                          }`}
                        >
                          <span
                            className={`w-7 h-7 rounded-lg font-mono-num text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                              selected
                                ? 'bg-white/20 text-white'
                                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-indigo-700 dark:text-indigo-300'
                            }`}
                          >
                            {letter}
                          </span>
                          <div className="flex-1 space-y-2">
                            {q.options[letter] && (
                              <span className="block leading-snug pt-0.5">
                                {q.options[letter]}
                              </span>
                            )}
                            {optImg && (
                              <img
                                src={resolveAssetUrl(optImg)}
                                alt={`${letter} seçeneği görseli`}
                                className="max-h-28 w-auto rounded-lg bg-white p-1.5 object-contain border border-slate-200 dark:border-slate-700"
                                loading="lazy"
                              />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Question Palette */}
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Soru Gezgini</span>
                    <span>
                      Yeşil: Cevaplı · Sarı Kenar: Kontrol İşaretli · Gri: Boş
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 justify-center">
                    {activeQuestions.map((item, idx) => {
                      const isAnswered = Boolean(activeAnswers[item.id]);
                      const isItemFlagged = flaggedIds.includes(item.id);
                      const isCurrent = idx === currentIdx;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setCurrentIdx(idx)}
                          aria-label={`Soru ${idx + 1}${isAnswered ? ' cevaplandı' : ' boş'}${isItemFlagged ? ', kontrol işaretli' : ''}`}
                          className={`w-8 h-8 rounded-lg font-mono-num text-xs font-bold transition-colors ${
                            isAnswered
                              ? 'bg-emerald-600 text-white'
                              : isItemFlagged
                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-400'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          } ${
                            isItemFlagged && isAnswered
                              ? 'outline-2 outline-amber-400'
                              : ''
                          } ${
                            isCurrent
                              ? 'ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-[#131C2E]'
                              : ''
                          }`}
                        >
                          {idx + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Sticky Bottom Controls */}
                <div className="sticky bottom-0 z-10 -mx-5 sm:-mx-6 -mb-5 sm:-mb-6 px-5 sm:px-6 py-3.5 rounded-b-2xl bg-white/95 dark:bg-[#131C2E]/95 backdrop-blur-xs border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Önceki
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setActiveAnswers((prev) => {
                        const copy = { ...prev };
                        delete copy[q.id];
                        return copy;
                      })
                    }
                    className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Eraser className="w-4 h-4" />
                    Boş Bırak
                  </button>

                  <button
                    type="button"
                    disabled={currentIdx === activeQuestions.length - 1}
                    onClick={() =>
                      setCurrentIdx((i) => Math.min(activeQuestions.length - 1, i + 1))
                    }
                    className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    Sonraki
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </>
            )}
          </div>

          {zoomedImage && (
            <div
              role="dialog"
              aria-modal="true"
              onClick={() => setZoomedImage(null)}
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative max-w-4xl w-full rounded-2xl bg-white p-3 sm:p-4 shadow-2xl"
              >
                <button
                  type="button"
                  onClick={() => setZoomedImage(null)}
                  aria-label="Görseli kapat"
                  className="absolute top-3 right-3 h-9 w-9 rounded-lg bg-slate-900/80 text-white inline-flex items-center justify-center hover:bg-slate-900"
                >
                  <X className="w-4 h-4" />
                </button>
                <img
                  src={zoomedImage.src}
                  alt={zoomedImage.alt}
                  className="max-h-[82vh] w-auto mx-auto object-contain"
                />
              </div>
            </div>
          )}
        </div>
      );
    }
  }

  // ---------------------------------------------------------------------------
  // 2. SESSION TRANSITION (First session completed -> start second session)
  // ---------------------------------------------------------------------------
  if (phase === 'session-transition' && selectedExam && lastCompletedSession) {
    const completedResult =
      lastCompletedSession === 'sozel' ? sozelResult : sayisalResult;
    const completedLabel =
      lastCompletedSession === 'sozel' ? 'Sözel Bölüm' : 'Sayısal Bölüm';
    const nextSession: SessionType =
      lastCompletedSession === 'sozel' ? 'sayisal' : 'sozel';
    const nextQuestions = getSessionQuestions(selectedExam, nextSession);
    const nextMins = Math.round(getSessionDurationSecs(selectedExam, nextSession) / 60);
    const subjectList =
      lastCompletedSession === 'sozel' ? SOZEL_SUBJECTS : SAYISAL_SUBJECTS;

    if (completedResult) {
      return (
        <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {selectedExam.title} · {completedLabel} Tamamlandı
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                Sıradaki oturumu başlatarak deneme sonucunu birleştirebilirsin.
              </p>
            </div>
            <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
              {nextSession === 'sayisal' ? 'Sayısal Beklemede' : 'Sözel Beklemede'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden text-center">
            <div className="p-3.5">
              <span className="block text-xs text-slate-500 dark:text-slate-400">Doğru</span>
              <strong className="mt-1 block text-xl font-bold font-mono-num text-emerald-600 dark:text-emerald-400">
                {completedResult.correct}
              </strong>
            </div>
            <div className="p-3.5">
              <span className="block text-xs text-slate-500 dark:text-slate-400">Yanlış</span>
              <strong className="mt-1 block text-xl font-bold font-mono-num text-rose-600 dark:text-rose-400">
                {completedResult.wrong}
              </strong>
            </div>
            <div className="p-3.5">
              <span className="block text-xs text-slate-500 dark:text-slate-400">Boş</span>
              <strong className="mt-1 block text-xl font-bold font-mono-num text-slate-700 dark:text-slate-200">
                {completedResult.blank}
              </strong>
            </div>
            <div className="p-3.5">
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                {completedLabel} Net
              </span>
              <strong className="mt-1 block text-xl font-bold font-mono-num text-indigo-700 dark:text-indigo-400">
                {completedResult.net.toFixed(2)} / {completedResult.questions.length}
              </strong>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900/60 text-xs font-bold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              {completedLabel} Ders Dağılımı
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {subjectList.map((s) => {
                const stat = completedResult.subjects[s.key] || { d: 0, y: 0, net: 0 };
                return (
                  <div
                    key={s.key}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {s.name}
                    </span>
                    <span className="font-mono-num text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                      {stat.d} D · {stat.y} Y ·{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {stat.net.toFixed(2)} Net
                      </strong>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/60 dark:bg-indigo-950/30 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                Sıradaki Oturum
              </div>
              <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {nextSession === 'sayisal' ? '2. Oturum · Sayısal Bölüm' : '1. Oturum · Sözel Bölüm'}{' '}
                · {nextQuestions.length} Soru · {nextMins} Dakika
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => requestStartSession(nextSession)}
                className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Play className="w-4 h-4" />
                Sınava Başla
              </button>
              <button
                type="button"
                onClick={() => setPhase('lobby')}
                className="h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Oturum Özeti
              </button>
            </div>
          </div>
        </div>
      );
    }
  }

  // ---------------------------------------------------------------------------
  // 3. FINAL RESULT VIEW
  // ---------------------------------------------------------------------------
  if (phase === 'final-result' && selectedExam && finalAnalysis) {
    const {
      score,
      estimate,
      totalNet,
      totalCorrect,
      totalWrong,
      totalBlank,
      allQuestions,
      allAnswers,
      subjects,
      weakTopics,
    } = finalAnalysis;

    const filteredReview = allQuestions
      .map((q, idx) => ({ q, idx }))
      .filter(({ q }) => {
        const ua = allAnswers[q.id];
        if (reviewFilter === 'sozel') {
          return (
            q.sub === 'Türkçe' ||
            q.sub === 'İnkılap Tarihi' ||
            q.sub === 'Din Kültürü' ||
            q.sub === 'İngilizce'
          );
        }
        if (reviewFilter === 'sayisal') {
          return q.sub === 'Matematik' || q.sub === 'Fen Bilimleri';
        }
        if (reviewFilter === 'wrong') return Boolean(ua) && ua !== q.ans;
        if (reviewFilter === 'blank') return !ua;
        if (reviewFilter === 'flagged') return flaggedIds.includes(q.id);
        return true;
      });

    const filterTabs: Array<{ id: ReviewFilter; label: string }> = [
      { id: 'all', label: `Tümü (${allQuestions.length})` },
      ...(sozelResult && sayisalResult
        ? [
            { id: 'sozel' as const, label: `Sözel (${sozelResult.questions.length})` },
            { id: 'sayisal' as const, label: `Sayısal (${sayisalResult.questions.length})` },
          ]
        : []),
      { id: 'wrong', label: `Yanlışlarım (${totalWrong})` },
      { id: 'blank', label: `Boşlarım (${totalBlank})` },
      ...(flaggedIds.length > 0
        ? [{ id: 'flagged' as const, label: `İşaretli (${flaggedIds.length})` }]
        : []),
    ];

    return (
      <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {selectedExam.title} · Sınav Sonucu
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {formatFormatLabel(selectedExam)} · {allQuestions.length} soru üzerinden
              değerlendirildi.
            </p>
          </div>
          <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            Denemelere İşlendi
          </span>
        </div>

        <div className="rounded-2xl bg-indigo-950 text-white p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div>
            <span className="text-xs font-medium text-indigo-200">
              MEB Kalibrasyonlu LGS Puanı
            </span>
            <div className="text-4xl sm:text-5xl font-extrabold font-mono-num tracking-tight mt-1">
              {score.toFixed(2)}
            </div>
            <div className="text-xs sm:text-sm text-indigo-200 mt-1.5">{estimate}</div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-5 border-t md:border-t-0 md:border-l border-indigo-800 pt-4 md:pt-0 md:pl-6 text-center">
            <div>
              <span className="block text-[11px] text-indigo-200">Doğru</span>
              <strong className="mt-0.5 block text-xl font-bold font-mono-num text-emerald-300">
                {totalCorrect}
              </strong>
            </div>
            <div>
              <span className="block text-[11px] text-indigo-200">Yanlış</span>
              <strong className="mt-0.5 block text-xl font-bold font-mono-num text-rose-300">
                {totalWrong}
              </strong>
            </div>
            <div>
              <span className="block text-[11px] text-indigo-200">Boş</span>
              <strong className="mt-0.5 block text-xl font-bold font-mono-num text-slate-200">
                {totalBlank}
              </strong>
            </div>
            <div>
              <span className="block text-[11px] text-indigo-200">Toplam Net</span>
              <strong className="mt-0.5 block text-xl font-bold font-mono-num text-white">
                {totalNet.toFixed(2)} / {allQuestions.length}
              </strong>
            </div>
          </div>
        </div>

        {/* Per-Session Breakdown Cards */}
        <div
          className={`grid grid-cols-1 ${
            sozelResult && sayisalResult ? 'lg:grid-cols-2' : ''
          } gap-4`}
        >
          {sozelResult && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    1. Oturum · Sözel Bölüm
                  </span>
                </div>
                <span className="text-xs sm:text-sm font-mono-num font-bold text-indigo-700 dark:text-indigo-300">
                  {sozelResult.net.toFixed(2)} / {sozelResult.questions.length} Net
                </span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {SOZEL_SUBJECTS.filter((s) =>
                  sozelResult.questions.some((q) => SUB_TO_ID[q.sub] === s.key)
                ).map((s) => {
                  const subRes = subjects[s.key];
                  return (
                    <div
                      key={s.key}
                      className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm"
                    >
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {s.name}
                      </span>
                      <span className="font-mono-num text-slate-600 dark:text-slate-300">
                        {subRes.d}D · {subRes.y}Y ·{' '}
                        <strong className="text-slate-900 dark:text-slate-100">
                          {subRes.net.toFixed(2)} Net
                        </strong>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {sayisalResult && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {sozelResult ? '2. Oturum · ' : ''}Sayısal Bölüm
                  </span>
                </div>
                <span className="text-xs sm:text-sm font-mono-num font-bold text-emerald-700 dark:text-emerald-400">
                  {sayisalResult.net.toFixed(2)} / {sayisalResult.questions.length} Net
                </span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {SAYISAL_SUBJECTS.filter((s) =>
                  sayisalResult.questions.some((q) => SUB_TO_ID[q.sub] === s.key)
                ).map((s) => {
                  const subRes = subjects[s.key];
                  return (
                    <div
                      key={s.key}
                      className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm"
                    >
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {s.name}
                      </span>
                      <span className="font-mono-num text-slate-600 dark:text-slate-300">
                        {subRes.d}D · {subRes.y}Y ·{' '}
                        <strong className="text-slate-900 dark:text-slate-100">
                          {subRes.net.toFixed(2)} Net
                        </strong>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Weak Topics */}
        {weakTopics.length > 0 && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Dikkat Gerektiren Konular
            </div>
            <div className="divide-y divide-amber-200/70 dark:divide-amber-800/50">
              {weakTopics.map((item) => (
                <div
                  key={item.topicId}
                  className="py-2 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-amber-950 dark:text-amber-100"
                >
                  <span>
                    {item.label} · {item.wrongCount} yanlış
                  </span>
                  <button
                    type="button"
                    onClick={() => onFlagTopicReview(item.topicId)}
                    className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    Tekrara Ekle
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Filterable Question Review */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Soru Bazlı Çözüm İncelemesi
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {filterTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setReviewFilter(tab.id)}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors ${
                    reviewFilter === tab.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {filteredReview.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                Bu filtrede görüntülenecek soru bulunmuyor.
              </div>
            ) : (
              filteredReview.map(({ q, idx }) => {
                const userAns = allAnswers[q.id];
                const isCorrect = userAns === q.ans;
                const isWrong = Boolean(userAns) && userAns !== q.ans;
                return (
                  <div
                    key={q.id}
                    className={`rounded-xl border p-4 space-y-2.5 ${
                      isCorrect
                        ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/40 dark:bg-emerald-950/20'
                        : isWrong
                          ? 'border-rose-200 dark:border-rose-900/70 bg-rose-50/40 dark:bg-rose-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Soru {idx + 1} · {q.sub} · {q.source}
                      </span>
                      <span
                        className={`text-xs font-bold inline-flex items-center gap-1 ${
                          isCorrect
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : isWrong
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {isCorrect ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" /> Doğru
                          </>
                        ) : isWrong ? (
                          <>
                            <XCircle className="w-3.5 h-3.5" /> Yanlış
                          </>
                        ) : (
                          'Boş Bırakıldı'
                        )}
                      </span>
                    </div>

                    <p className="text-sm text-slate-900 dark:text-slate-100 whitespace-pre-line leading-relaxed">
                      {q.q}
                    </p>

                    {q.image && (
                      <div className="pt-1">
                        <img
                          src={resolveAssetUrl(q.image)}
                          alt={q.imageAlt || `${q.sub} soru görseli`}
                          className="max-h-56 w-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-2 object-contain"
                          loading="lazy"
                        />
                      </div>
                    )}

                    <div className="text-xs sm:text-sm space-y-1 text-slate-700 dark:text-slate-300">
                      <div>
                        Senin Cevabın:{' '}
                        <strong>
                          {userAns ? `${userAns}) ${q.options[userAns]}` : 'Boş'}
                        </strong>
                      </div>
                      <div>
                        Doğru Cevap:{' '}
                        <strong className="text-emerald-700 dark:text-emerald-400">
                          {q.ans}) {q.options[q.ans]}
                        </strong>
                      </div>
                    </div>

                    {q.exp && (
                      <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        <strong className="text-slate-800 dark:text-slate-200">
                          Çözüm Açıklaması:
                        </strong>{' '}
                        {q.exp}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={() => handleSelectExamForLobby(selectedExam)}
            className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center gap-2"
          >
            <RotateCcw className="w-4 h-4" />
            Bu Denemeyi Tekrar Çöz
          </button>
          <button
            type="button"
            onClick={() => setPhase('catalog')}
            className="h-11 px-5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Hazır Denemelere Dön
          </button>
          <button
            type="button"
            onClick={onGoToExams}
            className="h-11 px-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold text-slate-800 dark:text-slate-100"
          >
            Başarı Grafiğine Git
          </button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 4. EXAM LOBBY VIEW (Selected Exam Session Overview -> "Sınava Başla")
  // ---------------------------------------------------------------------------
  if (phase === 'lobby' && selectedExam) {
    const hasSozel = selectedExam.sozelQuestions.length > 0;
    const hasSayisal = selectedExam.sayisalQuestions.length > 0;
    const sozelCounts = buildSubjectCounts(selectedExam.sozelQuestions);
    const sayisalCounts = buildSubjectCounts(selectedExam.sayisalQuestions);
    const sozelMins = Math.round(getSessionDurationSecs(selectedExam, 'sozel') / 60);
    const sayisalMins = Math.round(getSessionDurationSecs(selectedExam, 'sayisal') / 60);

    return (
      <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setPhase('catalog')}
              className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Hazır Denemelere Dön
            </button>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
              {selectedExam.title}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {selectedExam.subtitle} · {getExamTotalQuestions(selectedExam)} Soru ·{' '}
              {getExamTotalMinutes(selectedExam)} Dakika
            </p>
          </div>

          {studentName && (
            <div className="text-xs text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>
                Kullanıcı: <strong className="font-semibold">{studentName}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setPendingSession(null);
                  setNameDraft(studentName);
                  setNameError('');
                  setNameModalOpen(true);
                }}
                className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold"
              >
                Değiştir
              </button>
            </div>
          )}
        </div>

        <div
          className={`grid grid-cols-1 ${
            hasSozel && hasSayisal ? 'md:grid-cols-2' : ''
          } gap-4`}
        >
          {hasSozel && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-5 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span className="inline-flex items-center gap-2 text-indigo-700 dark:text-indigo-400">
                    <BookOpen className="w-4 h-4" />
                    1. Oturum
                  </span>
                  <span
                    className={
                      sozelResult
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }
                  >
                    {sozelResult ? 'Tamamlandı' : 'Hazır'}
                  </span>
                </div>

                <div>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                    Sözel Bölüm
                  </h3>
                  <p className="text-xs sm:text-sm font-mono-num text-slate-500 dark:text-slate-400 mt-1">
                    {selectedExam.sozelQuestions.length} Soru · {sozelMins} Dakika Süre
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1 text-xs text-slate-700 dark:text-slate-300">
                  {SOZEL_SUBJECTS.filter((s) => (sozelCounts[s.key] || 0) > 0).map((s) => (
                    <div
                      key={s.key}
                      className="px-3 py-2 rounded-lg bg-white dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 flex items-center justify-between"
                    >
                      <span className="truncate">{s.name}</span>
                      <strong className="font-mono-num text-slate-900 dark:text-slate-100 ml-2">
                        {sozelCounts[s.key]}
                      </strong>
                    </div>
                  ))}
                </div>

                {sozelResult && (
                  <div className="pt-1 text-xs sm:text-sm font-mono-num font-semibold text-emerald-700 dark:text-emerald-400">
                    Sonuç: {sozelResult.correct} D · {sozelResult.wrong} Y ·{' '}
                    {sozelResult.blank} B · {sozelResult.net.toFixed(2)} Net
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={Boolean(sozelResult)}
                onClick={() => requestStartSession('sozel')}
                className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-400 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Play className="w-4 h-4" />
                {sozelResult ? 'Sözel Bölüm Tamamlandı' : 'Sınava Başla'}
              </button>
            </div>
          )}

          {hasSayisal && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-5 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                    <Calculator className="w-4 h-4" />
                    {hasSozel ? '2. Oturum' : 'Sayısal Oturum'}
                  </span>
                  <span
                    className={
                      sayisalResult
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }
                  >
                    {sayisalResult ? 'Tamamlandı' : 'Hazır'}
                  </span>
                </div>

                <div>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                    Sayısal Bölüm
                  </h3>
                  <p className="text-xs sm:text-sm font-mono-num text-slate-500 dark:text-slate-400 mt-1">
                    {selectedExam.sayisalQuestions.length} Soru · {sayisalMins} Dakika Süre
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1 text-xs text-slate-700 dark:text-slate-300">
                  {SAYISAL_SUBJECTS.filter((s) => (sayisalCounts[s.key] || 0) > 0).map(
                    (s) => (
                      <div
                        key={s.key}
                        className="px-3 py-2 rounded-lg bg-white dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 flex items-center justify-between"
                      >
                        <span className="truncate">{s.name}</span>
                        <strong className="font-mono-num text-slate-900 dark:text-slate-100 ml-2">
                          {sayisalCounts[s.key]}
                        </strong>
                      </div>
                    )
                  )}
                </div>

                {sayisalResult && (
                  <div className="pt-1 text-xs sm:text-sm font-mono-num font-semibold text-emerald-700 dark:text-emerald-400">
                    Sonuç: {sayisalResult.correct} D · {sayisalResult.wrong} Y ·{' '}
                    {sayisalResult.blank} B · {sayisalResult.net.toFixed(2)} Net
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={Boolean(sayisalResult)}
                onClick={() => requestStartSession('sayisal')}
                className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-400 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Play className="w-4 h-4" />
                {sayisalResult ? 'Sayısal Bölüm Tamamlandı' : 'Sınava Başla'}
              </button>
            </div>
          )}
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Sınava Başla düğmesine bastığında üstteki sabit zaman göstergesi geri sayıma
          başlar. İhtiyaç halinde sayacın yanındaki Duraklat düğmesiyle süreyi
          durdurabilirsin; sınav bittiğinde sonucun Başarı Grafiği sekmesine aktarılır.
        </div>

        {nameModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ready-nick-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
          >
            <form
              onSubmit={handleSaveNickname}
              className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3
                    id="ready-nick-title"
                    className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100"
                  >
                    {pendingSession ? 'Sınava Başlamadan Önce' : 'Kullanıcı Adını Düzenle'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    Yalnızca bu cihazda kullanılacak bir kullanıcı adı veya rumuz girmen
                    yeterli.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNameModalOpen(false);
                    setPendingSession(null);
                    setNameError('');
                  }}
                  aria-label="Kapat"
                  className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="ready-nickname-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Kullanıcı Adı / Rumuz
                </label>
                <input
                  id="ready-nickname-input"
                  type="text"
                  autoFocus
                  minLength={2}
                  maxLength={40}
                  value={nameDraft}
                  onChange={(e) => {
                    setNameDraft(e.target.value);
                    if (nameError) setNameError('');
                  }}
                  placeholder="Örn: Zeynep8A veya Kartal07"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {nameError && (
                  <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                    {nameError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setNameModalOpen(false);
                    setPendingSession(null);
                    setNameError('');
                  }}
                  className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  className="h-10 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5"
                >
                  <Play className="w-4 h-4" />
                  {pendingSession ? 'Kaydet ve Sınava Başla' : 'Kaydet'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 5. CATALOG VIEW (Ordered List of Isolated Ready Mock Exams)
  // ---------------------------------------------------------------------------
  const draftExam = savedDraft
    ? orderedExams.find((e) => e.id === savedDraft.examId) ?? null
    : null;

  return (
    <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Hazır Deneme Çöz
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Konu testlerinden ve Deneme Sınavı Oluştur havuzundan tamamen bağımsız tam sınav
            kitapçıkları · Çözdüğün denemeler Başarı Grafiği sekmesine işlenir.
          </p>
        </div>

        <span className="text-xs font-mono-num font-semibold text-slate-500 dark:text-slate-400">
          {orderedExams.length} Hazır Deneme
        </span>
      </div>

      {draftExam && savedDraft && (
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/70 dark:bg-indigo-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
              Yarım Kalan Sınav Taslağı
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {draftExam.title} ·{' '}
              {savedDraft.activeSession === 'sozel' ? 'Sözel Bölüm' : 'Sayısal Bölüm'}
            </div>
            <div className="text-xs font-mono-num text-slate-600 dark:text-slate-300">
              Kalan Süre: {String(Math.floor(savedDraft.remainingSecs / 60)).padStart(2, '0')}:
              {String(savedDraft.remainingSecs % 60).padStart(2, '0')} ·{' '}
              {Object.keys(savedDraft.answers).length} soru işaretli
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleResumeDraft(savedDraft)}
              className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              Kaldığın Yerden Devam Et
            </button>
            <button
              type="button"
              onClick={handleDiscardDraft}
              aria-label="Yarım kalan taslağı sil"
              className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 hover:text-rose-600 inline-flex items-center justify-center"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {orderedExams.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 sm:p-10 text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center mx-auto">
            <ClipboardList className="w-5 h-5" />
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Henüz hazır deneme kitapçığı eklenmedi
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Paylaşacağın tam deneme sınavları burada &ldquo;Hazır Deneme 1&rdquo;,
              &ldquo;Hazır Deneme 2&rdquo; şeklinde sırayla listelenecek. Konu
              sorularından tamamen ayrı tutulan bu kitapçıkları üstte sabit geri sayım
              sayacı ve duraklat/devam et kontrolüyle çözebileceksin.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onGoToRandomExam}
              className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold whitespace-nowrap"
            >
              Deneme Sınavı Oluştur
            </button>
            <button
              type="button"
              onClick={onGoToExams}
              className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Başarı Grafiği
            </button>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          {orderedExams.map((exam, index) => {
            const history = historyMap[exam.id];
            const totalQ = getExamTotalQuestions(exam);
            const totalMins = getExamTotalMinutes(exam);
            const hasDraftForThis = savedDraft?.examId === exam.id;
            const numLabel = String(exam.order || index + 1).padStart(2, '0');

            return (
              <div
                key={exam.id}
                className="p-4 sm:p-5 bg-white dark:bg-[#131C2E] hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-xs font-mono-num font-bold text-indigo-600 dark:text-indigo-400">
                      {numLabel}.
                    </span>
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {exam.title}
                    </h3>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                    {exam.subtitle}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num pt-0.5">
                    <span>{totalQ} Soru</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatFormatLabel(exam)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{totalMins} Dakika</span>
                    <span aria-hidden="true">·</span>
                    {history ? (
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                        Son Puan: {history.lastScore.toFixed(2)} ({history.lastNet.toFixed(2)} Net · {history.completedAt})
                      </span>
                    ) : (
                      <span>Henüz Çözülmedi</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {hasDraftForThis && savedDraft && (
                    <button
                      type="button"
                      onClick={() => handleResumeDraft(savedDraft)}
                      className="h-10 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Devam Et
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSelectExamForLobby(exam)}
                    className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {history ? 'Tekrar Çöz' : 'Denemeyi Seç'}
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
