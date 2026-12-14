import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calculator,
  CheckCircle2,
  Clock,
  Eraser,
  Flag,
  Play,
  RotateCcw,
  Shuffle,
  User,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import { SUBJECTS, SUB_TO_ID, TOPICS_DATA } from '../data/curriculum';
import { MEB_PROFILES, calculateMebScore } from '../data/mebScoring';
import { LGS_QUESTIONS } from '../data/questions';
import {
  getOrCreateClientId,
  logExamAttemptToCloud,
  readStoredStudentName,
  saveStoredStudentName,
} from '../lib/firebase';
import {
  type LgsExamPackage,
  type PoolStatus,
  clearSeenQuestionIds,
  computePoolStatus,
  createDistinctLgsPackage,
  markQuestionsAsSeen,
  readSeenQuestionIds,
} from '../lib/questionHistory';
import type {
  ExamRecord,
  LgsQuestion,
  OptionLetter,
  ScoreState,
  SessionType,
  SubjectBreakdown,
  SubjectKey,
  SubjectName,
} from '../types/lgs';

export interface QuizLaunchRequest {
  topicId: string;
  nonce: number;
}

interface PracticeQuizProps {
  launchRequest: QuizLaunchRequest | null;
  onSaveExam: (exam: ExamRecord) => void;
  onFlagTopicReview: (topicId: string) => void;
  onGoToExams: () => void;
  onNotify: (message: string) => void;
}

type QuizPhase =
  | 'lobby'
  | 'active-session'
  | 'session-transition'
  | 'final-result'
  | 'topic-active'
  | 'topic-result';

type ReviewFilter = 'all' | 'sozel' | 'sayisal' | 'wrong' | 'blank';

interface SessionResult {
  session: SessionType;
  questions: LgsQuestion[];
  answers: Record<string, OptionLetter>;
  correct: number;
  wrong: number;
  blank: number;
  net: number;
  durationUsedSecs: number;
  subjects: Partial<Record<SubjectKey, SubjectBreakdown>>;
}

interface TopicQuizResult {
  title: string;
  questions: LgsQuestion[];
  answers: Record<string, OptionLetter>;
  correct: number;
  wrong: number;
  blank: number;
  net: number;
  scaledScore: number;
  weakTopics: Array<{ topicId: string; label: string; wrongCount: number }>;
}

const SOZEL_DURATION_SECS = 75 * 60;
const SAYISAL_DURATION_SECS = 80 * 60;

const SOZEL_SUBJECTS: Array<{ name: SubjectName; key: SubjectKey; count: number }> = [
  { name: 'Türkçe', key: 'tr', count: 20 },
  { name: 'İnkılap Tarihi', key: 'ink', count: 10 },
  { name: 'Din Kültürü', key: 'din', count: 10 },
  { name: 'İngilizce', key: 'ing', count: 10 },
];

const SAYISAL_SUBJECTS: Array<{ name: SubjectName; key: SubjectKey; count: number }> = [
  { name: 'Matematik', key: 'mat', count: 20 },
  { name: 'Fen Bilimleri', key: 'fen', count: 20 },
];

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getTodayKey(): string {
  return new Date().toISOString().split('T')[0];
}

function resolveAssetUrl(path: string): string {
  if (/^(https?:|data:|blob:)/.test(path)) return path;
  const clean = path.replace(/^\/+/, '');
  return `${import.meta.env.BASE_URL}${clean}`;
}

function gradeSession(
  session: SessionType,
  questions: LgsQuestion[],
  answers: Record<string, OptionLetter>,
  durationUsedSecs: number
): SessionResult {
  let correct = 0;
  let wrong = 0;
  let blank = 0;

  const subjects: Partial<Record<SubjectKey, SubjectBreakdown>> = {};
  const sessionSubs = session === 'sozel' ? SOZEL_SUBJECTS : SAYISAL_SUBJECTS;
  for (const s of sessionSubs) {
    subjects[s.key] = { d: 0, y: 0, net: 0 };
  }

  for (const q of questions) {
    const sKey = SUB_TO_ID[q.sub];
    const bucket = subjects[sKey] || { d: 0, y: 0, net: 0 };
    const userAns = answers[q.id];
    if (!userAns) {
      blank += 1;
    } else if (userAns === q.ans) {
      correct += 1;
      bucket.d += 1;
    } else {
      wrong += 1;
      bucket.y += 1;
    }
    subjects[sKey] = bucket;
  }

  for (const key of Object.keys(subjects) as SubjectKey[]) {
    const item = subjects[key];
    if (item) {
      item.net = Number((item.d - item.y / 3).toFixed(2));
    }
  }

  const net = Number((correct - wrong / 3).toFixed(2));

  return {
    session,
    questions,
    answers,
    correct,
    wrong,
    blank,
    net,
    durationUsedSecs,
    subjects,
  };
}

function buildCombinedScoreState(
  sozel: SessionResult,
  sayisal: SessionResult
): ScoreState {
  const pick = (src: Partial<Record<SubjectKey, SubjectBreakdown>>, k: SubjectKey) => {
    const v = src[k];
    return v ? { d: v.d, y: v.y } : { d: 0, y: 0 };
  };
  return {
    tr: pick(sozel.subjects, 'tr'),
    ink: pick(sozel.subjects, 'ink'),
    din: pick(sozel.subjects, 'din'),
    ing: pick(sozel.subjects, 'ing'),
    mat: pick(sayisal.subjects, 'mat'),
    fen: pick(sayisal.subjects, 'fen'),
  };
}

export function PracticeQuiz({
  launchRequest,
  onSaveExam,
  onFlagTopicReview,
  onGoToExams,
  onNotify,
}: PracticeQuizProps) {
  const [phase, setPhase] = useState<QuizPhase>('lobby');
  // One-time non-PII student nickname state
  const [studentName, setStudentName] = useState<string>(() => readStoredStudentName());
  const [seenIds, setSeenIds] = useState<string[]>(() =>
    readSeenQuestionIds(readStoredStudentName())
  );
  const initialBundle = useMemo(
    () => createDistinctLgsPackage(LGS_QUESTIONS, readSeenQuestionIds(readStoredStudentName())),
    []
  );
  const [examPkg, setExamPkg] = useState<LgsExamPackage>(() => initialBundle.pkg);
  const [poolStatus, setPoolStatus] = useState<PoolStatus>(() => initialBundle.poolStatus);
  const [sozelResult, setSozelResult] = useState<SessionResult | null>(null);
  const [sayisalResult, setSayisalResult] = useState<SessionResult | null>(null);
  const [lastCompletedSession, setLastCompletedSession] =
    useState<SessionType | null>(null);
  const [confirmRegenOpen, setConfirmRegenOpen] = useState(false);
  const [confirmHistoryResetOpen, setConfirmHistoryResetOpen] = useState(false);

  // Active 2-session exam state
  const [activeSession, setActiveSession] = useState<SessionType>('sozel');
  const [activeAnswers, setActiveAnswers] = useState<Record<string, OptionLetter>>({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [remainingSecs, setRemainingSecs] = useState(SOZEL_DURATION_SECS);
  const [confirmFinishOpen, setConfirmFinishOpen] = useState(false);

  // Final result review filter & double-save guard
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [zoomedImage, setZoomedImage] = useState<{ src: string; alt: string } | null>(
    null
  );
  const savedPkgIdRef = useRef<number | null>(null);
  const loggedSessionsRef = useRef<Set<string>>(new Set());

  const [pendingSession, setPendingSession] = useState<SessionType | null>(null);
  const [nameModalOpen, setNameModalOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [nameError, setNameError] = useState('');

  // Topic-only practice mode (launched from Konular tab)
  const [topicTitle, setTopicTitle] = useState('');
  const [topicQuestions, setTopicQuestions] = useState<LgsQuestion[]>([]);
  const [topicAnswers, setTopicAnswers] = useState<Record<string, OptionLetter>>({});
  const [topicIdx, setTopicIdx] = useState(0);
  const [topicConfirmOpen, setTopicConfirmOpen] = useState(false);
  const [topicResult, setTopicResult] = useState<TopicQuizResult | null>(null);

  // Latest state refs so countdown completion never reads stale answers
  const activeAnswersRef = useRef(activeAnswers);
  activeAnswersRef.current = activeAnswers;

  const activeQuestions =
    activeSession === 'sozel' ? examPkg.sozelQuestions : examPkg.sayisalQuestions;
  const activeTotalSecs =
    activeSession === 'sozel' ? SOZEL_DURATION_SECS : SAYISAL_DURATION_SECS;

  const launchExamSession = useCallback(
    (session: SessionType, pkgOverride?: LgsExamPackage, nameOverride?: string) => {
      const targetPkg = pkgOverride || examPkg;
      const targetName = nameOverride || readStoredStudentName() || studentName;
      const sessionQs =
        session === 'sozel' ? targetPkg.sozelQuestions : targetPkg.sayisalQuestions;
      const updatedSeen = markQuestionsAsSeen(
        targetName,
        sessionQs.map((q) => q.id)
      );
      setSeenIds(updatedSeen);
      setPoolStatus((prev) =>
        computePoolStatus(LGS_QUESTIONS, updatedSeen, prev.cycledSubjects)
      );
      setActiveSession(session);
      setActiveAnswers({});
      setCurrentIdx(0);
      setRemainingSecs(
        session === 'sozel' ? SOZEL_DURATION_SECS : SAYISAL_DURATION_SECS
      );
      setConfirmFinishOpen(false);
      setPhase('active-session');
    },
    [examPkg, studentName]
  );

  const startExamSession = useCallback(
    (session: SessionType) => {
      const existing = readStoredStudentName() || studentName;
      if (existing && existing.trim().length >= 2) {
        if (!studentName) setStudentName(existing);
        launchExamSession(session);
        return;
      }
      setPendingSession(session);
      setNameDraft('');
      setNameError('');
      setNameModalOpen(true);
    },
    [launchExamSession, studentName]
  );

  const handleSaveNicknameAndContinue = (e: React.FormEvent) => {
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
    const userSeen = readSeenQuestionIds(saved);
    setSeenIds(userSeen);

    let activeBundlePkg = examPkg;
    if (!sozelResult && !sayisalResult) {
      const rebuilt = createDistinctLgsPackage(LGS_QUESTIONS, userSeen);
      activeBundlePkg = rebuilt.pkg;
      setExamPkg(rebuilt.pkg);
      setPoolStatus(rebuilt.poolStatus);
    } else {
      setPoolStatus((prev) =>
        computePoolStatus(LGS_QUESTIONS, userSeen, prev.cycledSubjects)
      );
    }

    setNameModalOpen(false);
    setNameError('');
    if (pendingSession) {
      const target = pendingSession;
      setPendingSession(null);
      launchExamSession(target, activeBundlePkg, saved);
    } else {
      onNotify(`Kullanıcı adı "${saved}" olarak güncellendi.`);
    }
  };

  const finishActiveSession = useCallback(
    (timedOut = false) => {
      const questions =
        activeSession === 'sozel'
          ? examPkg.sozelQuestions
          : examPkg.sayisalQuestions;
      const totalDuration =
        activeSession === 'sozel' ? SOZEL_DURATION_SECS : SAYISAL_DURATION_SECS;
      const usedSecs = timedOut
        ? totalDuration
        : Math.max(1, totalDuration - remainingSecs);

      const graded = gradeSession(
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

      if (timedOut) {
        onNotify(
          `${activeSession === 'sozel' ? 'Sözel' : 'Sayısal'} bölüm süresi doldu ve tamamlandı.`
        );
      }

      const activeNick = (readStoredStudentName() || studentName || 'Misafir').slice(0, 40);
      const clientToken = getOrCreateClientId();
      const packageId = `pkg_${examPkg.id}`;
      const sessionKey = `${examPkg.id}_${activeSession}`;

      if (!loggedSessionsRef.current.has(sessionKey)) {
        loggedSessionsRef.current.add(sessionKey);
        const sessionSubjects: Record<SubjectKey, SubjectBreakdown> = {
          tr: graded.subjects.tr || { d: 0, y: 0, net: 0 },
          ink: graded.subjects.ink || { d: 0, y: 0, net: 0 },
          din: graded.subjects.din || { d: 0, y: 0, net: 0 },
          ing: graded.subjects.ing || { d: 0, y: 0, net: 0 },
          mat: graded.subjects.mat || { d: 0, y: 0, net: 0 },
          fen: graded.subjects.fen || { d: 0, y: 0, net: 0 },
        };
        void logExamAttemptToCloud({
          clientId: clientToken,
          studentName: activeNick,
          mode: activeSession,
          packageId,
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
          // Offline / network errors should never interrupt the student's exam
        });
      }

      if (nextSozel && nextSayisal) {
        if (savedPkgIdRef.current !== examPkg.id) {
          savedPkgIdRef.current = examPkg.id;
          const combinedState = buildCombinedScoreState(nextSozel, nextSayisal);
          const meb = calculateMebScore(combinedState, '2024');
          const subjectBreakdowns = {} as Record<SubjectKey, SubjectBreakdown>;
          for (const sub of SUBJECTS) {
            const s = meb.subjects[sub.id];
            subjectBreakdowns[sub.id] = { d: s.d, y: s.y, net: s.net };
          }
          onSaveExam({
            id: Date.now(),
            name: 'Tam LGS Denemesi (Sözel + Sayısal)',
            date: getTodayKey(),
            score: meb.score,
            net: meb.totalNet,
            totalQ: 90,
            sozelNet: meb.sozelNet,
            sayisalNet: meb.sayisalNet,
            sourceType: 'Deneme Yap',
            subjects: subjectBreakdowns,
          });
          void logExamAttemptToCloud({
            clientId: clientToken,
            studentName: activeNick,
            mode: 'tam',
            packageId,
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
            // Keep local save working even if offline
          });
          onNotify('Tam LGS sonucu Kayıtlı Denemeler tablosuna otomatik eklendi.');
        }
        setReviewFilter('all');
        setPhase('final-result');
      } else {
        setPhase('session-transition');
      }
    },
    [
      activeSession,
      examPkg,
      onNotify,
      onSaveExam,
      remainingSecs,
      sayisalResult,
      sozelResult,
      studentName,
    ]
  );

  // 1-second timer tick while solving a section
  useEffect(() => {
    if (phase !== 'active-session') return;
    const timer = window.setInterval(() => {
      setRemainingSecs((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  // Auto-finish when remainingSecs reaches 0
  useEffect(() => {
    if (phase === 'active-session' && remainingSecs === 0) {
      finishActiveSession(true);
    }
  }, [phase, remainingSecs, finishActiveSession]);

  // Topic quiz launcher from Konular tab
  useEffect(() => {
    if (!launchRequest) return;
    const pool = LGS_QUESTIONS.filter((q) => q.topicId === launchRequest.topicId);
    if (pool.length === 0) {
      onNotify('Bu konu için henüz soru bulunmuyor.');
      return;
    }
    const topicObj = TOPICS_DATA.find((t) => t.id === launchRequest.topicId);
    setTopicTitle(
      topicObj ? `${topicObj.sub}: ${topicObj.title}` : 'Konu Pratiği'
    );
    setTopicQuestions(shuffleArray(pool));
    setTopicAnswers({});
    setTopicIdx(0);
    setTopicConfirmOpen(false);
    setTopicResult(null);
    setPhase('topic-active');
  }, [launchRequest, onNotify]);

  const handleResetPackage = () => {
    const activeName = readStoredStudentName() || studentName;
    const latestSeen = readSeenQuestionIds(activeName);
    const excludeCurrent = new Set(
      [...examPkg.sozelQuestions, ...examPkg.sayisalQuestions].map((q) => q.id)
    );
    const nextBundle = createDistinctLgsPackage(LGS_QUESTIONS, latestSeen, excludeCurrent);
    setSeenIds(latestSeen);
    setExamPkg(nextBundle.pkg);
    setPoolStatus(nextBundle.poolStatus);
    setSozelResult(null);
    setSayisalResult(null);
    setLastCompletedSession(null);
    setActiveAnswers({});
    setConfirmRegenOpen(false);
    savedPkgIdRef.current = null;
    setPhase('lobby');
    if (nextBundle.poolStatus.cycledSubjects.length > 0) {
      onNotify(
        'Yeni sorular azaldığı için bazı derslerde en eski sorulardan takviye yapılarak farklı bir paket hazırlandı.'
      );
    } else {
      onNotify('Daha önce çözmediğin sorulardan 90 soruluk yeni LGS paketi hazırlandı.');
    }
  };

  const handleResetQuestionHistory = () => {
    const activeName = readStoredStudentName() || studentName;
    clearSeenQuestionIds(activeName);
    const excludeCurrent = new Set(
      [...examPkg.sozelQuestions, ...examPkg.sayisalQuestions].map((q) => q.id)
    );
    const nextBundle = createDistinctLgsPackage(LGS_QUESTIONS, [], excludeCurrent);
    setSeenIds([]);
    setExamPkg(nextBundle.pkg);
    setPoolStatus(nextBundle.poolStatus);
    setSozelResult(null);
    setSayisalResult(null);
    setLastCompletedSession(null);
    setActiveAnswers({});
    setConfirmHistoryResetOpen(false);
    savedPkgIdRef.current = null;
    onNotify('Çözülen soru geçmişi sıfırlandı ve tüm havuzdan yeni paket hazırlandı.');
  };

  const completeTopicQuiz = () => {
    let correct = 0;
    let wrong = 0;
    let blank = 0;
    const subStats = {
      tr: { d: 0, y: 0, net: 0 },
      ink: { d: 0, y: 0, net: 0 },
      din: { d: 0, y: 0, net: 0 },
      ing: { d: 0, y: 0, net: 0 },
      mat: { d: 0, y: 0, net: 0 },
      fen: { d: 0, y: 0, net: 0 },
    } as Record<SubjectKey, SubjectBreakdown>;
    const qCounts: Record<SubjectKey, number> = {
      tr: 0,
      ink: 0,
      din: 0,
      ing: 0,
      mat: 0,
      fen: 0,
    };
    const wrongByTopic: Record<string, number> = {};

    for (const q of topicQuestions) {
      const sKey = SUB_TO_ID[q.sub];
      qCounts[sKey] += 1;
      const ans = topicAnswers[q.id];
      if (!ans) blank += 1;
      else if (ans === q.ans) {
        correct += 1;
        subStats[sKey].d += 1;
      } else {
        wrong += 1;
        subStats[sKey].y += 1;
        wrongByTopic[q.topicId] = (wrongByTopic[q.topicId] || 0) + 1;
      }
    }

    const mebProfile = MEB_PROFILES['2024'];
    let weightedEarned = 0;
    let weightedMax = 0;
    let sozelNet = 0;
    let sayisalNet = 0;
    (Object.keys(subStats) as SubjectKey[]).forEach((k) => {
      const item = subStats[k];
      const rawNet = item.d - item.y / 3;
      item.net = Number(rawNet.toFixed(2));
      if (k === 'tr' || k === 'ink' || k === 'din' || k === 'ing') {
        sozelNet += item.net;
      } else {
        sayisalNet += item.net;
      }
      const coeff = mebProfile.subjects[k].netCoeff;
      weightedEarned += rawNet * coeff;
      weightedMax += qCounts[k] * coeff;
    });

    const net = Number((correct - wrong / 3).toFixed(2));
    const ratio = weightedMax > 0 ? weightedEarned / weightedMax : 0;
    const scaledScore = Number(
      Math.min(
        500,
        Math.max(
          100,
          mebProfile.zeroNetBase + ratio * (500 - mebProfile.zeroNetBase)
        )
      ).toFixed(2)
    );

    const weakTopics = Object.entries(wrongByTopic).map(([topicId, wrongCount]) => {
      const t = TOPICS_DATA.find((x) => x.id === topicId);
      return {
        topicId,
        label: t ? `${t.sub} · ${t.title}` : topicId,
        wrongCount,
      };
    });

    onSaveExam({
      id: Date.now(),
      name: `${topicTitle} (${topicQuestions.length} Soru)`,
      date: getTodayKey(),
      score: scaledScore,
      net,
      totalQ: topicQuestions.length,
      sozelNet: Number(sozelNet.toFixed(2)),
      sayisalNet: Number(sayisalNet.toFixed(2)),
      sourceType: 'Deneme Yap',
      subjects: subStats,
    });

    setTopicResult({
      title: topicTitle,
      questions: topicQuestions,
      answers: topicAnswers,
      correct,
      wrong,
      blank,
      net,
      scaledScore,
      weakTopics,
    });
    setTopicConfirmOpen(false);
    setPhase('topic-result');
    onNotify('Konu pratiği sonucu Kayıtlı Denemelere eklendi.');
  };

  // Combined MEB calculations for final result
  const finalAnalysis = useMemo(() => {
    if (!sozelResult || !sayisalResult) return null;
    const combinedState = buildCombinedScoreState(sozelResult, sayisalResult);
    const meb = calculateMebScore(combinedState, '2024');
    const allQuestions = [...sozelResult.questions, ...sayisalResult.questions];
    const allAnswers = { ...sozelResult.answers, ...sayisalResult.answers };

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
      meb,
      allQuestions,
      allAnswers,
      totalCorrect: sozelResult.correct + sayisalResult.correct,
      totalWrong: sozelResult.wrong + sayisalResult.wrong,
      totalBlank: sozelResult.blank + sayisalResult.blank,
      weakTopics,
    };
  }, [sozelResult, sayisalResult]);

  // ---------------------------------------------------------------------------
  // 1. ACTIVE 2-SESSION VIEW (Sözel or Sayısal)
  // ---------------------------------------------------------------------------
  if (phase === 'active-session' && activeQuestions.length > 0) {
    const q = activeQuestions[currentIdx];
    const topicObj = TOPICS_DATA.find((t) => t.id === q.topicId);
    const userAns = activeAnswers[q.id];
    const unansweredCount =
      activeQuestions.length - Object.keys(activeAnswers).length;
    const timerMins = String(Math.floor(remainingSecs / 60)).padStart(2, '0');
    const timerSecs = String(remainingSecs % 60).padStart(2, '0');
    const sessionTitle =
      activeSession === 'sozel'
        ? '1. Oturum · Sözel Bölüm'
        : '2. Oturum · Sayısal Bölüm';
    const pendingName =
      activeSession === 'sozel' ? 'Sayısal Bölüm' : 'Sözel Bölüm';
    const pendingCompleted =
      activeSession === 'sozel' ? Boolean(sayisalResult) : Boolean(sozelResult);

    return (
      <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="text-sm font-bold font-mono-num text-slate-900 dark:text-slate-100">
              {sessionTitle} · Soru {currentIdx + 1} / {activeQuestions.length}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {q.sub} ·{' '}
              {pendingCompleted
                ? `${pendingName} Tamamlandı`
                : `${pendingName} Beklemede`}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`text-xs font-mono-num font-semibold inline-flex items-center gap-1.5 ${
                remainingSecs <= 300
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              {timerMins}:{timerSecs} / {Math.floor(activeTotalSecs / 60)} dk
            </span>
            <button
              type="button"
              onClick={() => {
                if (unansweredCount > 0 && !confirmFinishOpen) {
                  setConfirmFinishOpen(true);
                  return;
                }
                finishActiveSession(false);
              }}
              className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Flag className="w-3.5 h-3.5" />
              Bölümü Bitir
            </button>
          </div>
        </div>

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

        <div className="min-h-[380px] sm:min-h-[410px] flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {q.sub}
              {topicObj ? ` · ${topicObj.title}` : ''} · {q.source}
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

        <div className="flex flex-wrap gap-1.5 justify-center pt-1">
          {activeQuestions.map((item, idx) => {
            const isAnswered = Boolean(activeAnswers[item.id]);
            const isCurrent = idx === currentIdx;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setCurrentIdx(idx)}
                className={`w-8 h-8 rounded-lg font-mono-num text-xs font-bold transition-colors ${
                  isAnswered
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                } ${isCurrent ? 'ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-[#131C2E]' : ''}`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>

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

  // ---------------------------------------------------------------------------
  // 2. SESSION TRANSITION (First session finished -> proceed to pending section)
  // ---------------------------------------------------------------------------
  if (phase === 'session-transition' && lastCompletedSession) {
    const completedResult =
      lastCompletedSession === 'sozel' ? sozelResult : sayisalResult;
    const completedLabel =
      lastCompletedSession === 'sozel' ? 'Sözel Bölüm' : 'Sayısal Bölüm';
    const nextSession: SessionType =
      lastCompletedSession === 'sozel' ? 'sayisal' : 'sozel';
    const nextButtonLabel =
      nextSession === 'sayisal'
        ? 'Sayısal Bölüm Sınavına Geç'
        : 'Sözel Bölüm Sınavına Geç';
    const nextSummary =
      nextSession === 'sayisal'
        ? '40 Soru · 80 Dakika · Matematik (20) ve Fen Bilimleri (20)'
        : '50 Soru · 75 Dakika · Türkçe (20), İnkılap (10), Din (10), İngilizce (10)';
    const subjectList =
      lastCompletedSession === 'sozel' ? SOZEL_SUBJECTS : SAYISAL_SUBJECTS;

    if (completedResult) {
      return (
        <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {completedLabel} Tamamlandı
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {nextSession === 'sayisal' ? 'Sayısal Bölüm' : 'Sözel Bölüm'} şu an
                beklemede. Tek LGS puanı için diğer bölümü tamamla.
              </p>
            </div>
            <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
              {nextSession === 'sayisal' ? 'Sayısal' : 'Sözel'} Beklemede
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden text-center">
            <div className="p-3.5">
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                Doğru
              </span>
              <strong className="mt-1 block text-xl font-bold font-mono-num text-emerald-600 dark:text-emerald-400">
                {completedResult.correct}
              </strong>
            </div>
            <div className="p-3.5">
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                Yanlış
              </span>
              <strong className="mt-1 block text-xl font-bold font-mono-num text-rose-600 dark:text-rose-400">
                {completedResult.wrong}
              </strong>
            </div>
            <div className="p-3.5">
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                Boş
              </span>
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
                const stat = completedResult.subjects[s.key] || {
                  d: 0,
                  y: 0,
                  net: 0,
                };
                const blankCount = s.count - stat.d - stat.y;
                return (
                  <div
                    key={s.key}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {s.name} ({s.count} Soru)
                    </span>
                    <span className="font-mono-num text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                      {stat.d} D · {stat.y} Y · {blankCount} B ·{' '}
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
                Sıradaki Oturum (Beklemede)
              </div>
              <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {nextSummary}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => startExamSession(nextSession)}
                className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Play className="w-4 h-4" />
                {nextButtonLabel}
              </button>
              <button
                type="button"
                onClick={() => setPhase('lobby')}
                className="h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Oturum Ekranına Dön
              </button>
            </div>
          </div>
        </div>
      );
    }
  }

  // ---------------------------------------------------------------------------
  // 3. FINAL COMBINED RESULT VIEW (Both Sözel & Sayısal completed -> 1 LGS Score)
  // ---------------------------------------------------------------------------
  if (phase === 'final-result' && sozelResult && sayisalResult && finalAnalysis) {
    const { meb, allQuestions, allAnswers, totalCorrect, totalWrong, totalBlank, weakTopics } =
      finalAnalysis;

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
        return true;
      });

    return (
      <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              LGS Deneme Sonucu · Birleşik MEB Karnesi
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Sözel (50 Soru) ve Sayısal (40 Soru) bölümleri birlikte
              değerlendirilmiştir.
            </p>
          </div>
          <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            Kayıtlı Denemelere İşlendi
          </span>
        </div>

        {/* Single Combined Official MEB LGS Score */}
        <div className="rounded-2xl bg-indigo-950 text-white p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div>
            <span className="text-xs font-medium text-indigo-200">
              Resmî MEB Kalibrasyonlu Tek LGS Puanı
            </span>
            <div className="text-4xl sm:text-5xl font-extrabold font-mono-num tracking-tight mt-1">
              {meb.score.toFixed(2)}
            </div>
            <div className="text-xs sm:text-sm text-indigo-200 mt-1.5">
              {meb.estimate} · 2024 MEB Değerlendirme Katsayıları
            </div>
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
                {meb.totalNet.toFixed(2)} / 90
              </strong>
            </div>
          </div>
        </div>

        {/* Separate Sözel & Sayısal Result Panels */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Sözel Bölüm Panel */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  1. Oturum · Sözel Bölüm
                </span>
              </div>
              <span className="text-xs sm:text-sm font-mono-num font-bold text-indigo-700 dark:text-indigo-300">
                {sozelResult.net.toFixed(2)} / 50 Net
              </span>
            </div>
            <div className="px-4 py-2.5 text-xs text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800/70 font-mono-num">
              Toplam: {sozelResult.correct} D · {sozelResult.wrong} Y ·{' '}
              {sozelResult.blank} B
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {SOZEL_SUBJECTS.map((s) => {
                const subRes = meb.subjects[s.key];
                const blankCount = s.count - subRes.d - subRes.y;
                return (
                  <div
                    key={s.key}
                    className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm"
                  >
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {s.name} ({s.count})
                    </span>
                    <span className="font-mono-num text-slate-600 dark:text-slate-300">
                      {subRes.d}D · {subRes.y}Y · {blankCount}B ·{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {subRes.net.toFixed(2)}
                      </strong>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Sayısal Bölüm Panel */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  2. Oturum · Sayısal Bölüm
                </span>
              </div>
              <span className="text-xs sm:text-sm font-mono-num font-bold text-emerald-700 dark:text-emerald-400">
                {sayisalResult.net.toFixed(2)} / 40 Net
              </span>
            </div>
            <div className="px-4 py-2.5 text-xs text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800/70 font-mono-num">
              Toplam: {sayisalResult.correct} D · {sayisalResult.wrong} Y ·{' '}
              {sayisalResult.blank} B
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {SAYISAL_SUBJECTS.map((s) => {
                const subRes = meb.subjects[s.key];
                const blankCount = s.count - subRes.d - subRes.y;
                return (
                  <div
                    key={s.key}
                    className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm"
                  >
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {s.name} ({s.count})
                    </span>
                    <span className="font-mono-num text-slate-600 dark:text-slate-300">
                      {subRes.d}D · {subRes.y}Y · {blankCount}B ·{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {subRes.net.toFixed(2)}
                      </strong>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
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
              {(
                [
                  { id: 'all', label: `Tümü (${allQuestions.length})` },
                  { id: 'sozel', label: 'Sözel (50)' },
                  { id: 'sayisal', label: 'Sayısal (40)' },
                  { id: 'wrong', label: `Yanlışlarım (${totalWrong})` },
                  { id: 'blank', label: `Boşlarım (${totalBlank})` },
                ] as Array<{ id: ReviewFilter; label: string }>
              ).map((tab) => (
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
                const sectionName = idx < 50 ? 'Sözel' : 'Sayısal';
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
                        Soru {idx + 1} · {sectionName} · {q.sub} · {q.source}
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
            onClick={handleResetPackage}
            className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center gap-2"
          >
            <RotateCcw className="w-4 h-4" />
            Yeni LGS Denemesi Hazırla
          </button>
          <button
            type="button"
            onClick={onGoToExams}
            className="h-11 px-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold text-slate-800 dark:text-slate-100"
          >
            Kayıtlı Denemelere Git
          </button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 4. TOPIC PRACTICE MODE (Only when launched from Konular -> Soru Çöz)
  // ---------------------------------------------------------------------------
  if (phase === 'topic-active' && topicQuestions.length > 0) {
    const q = topicQuestions[topicIdx];
    const userAns = topicAnswers[q.id];
    const unanswered = topicQuestions.length - Object.keys(topicAnswers).length;

    return (
      <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="text-sm font-bold font-mono-num text-slate-900 dark:text-slate-100">
              Konu Pratiği · Soru {topicIdx + 1} / {topicQuestions.length}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {topicTitle}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setPhase('lobby')}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              LGS Denemesine Dön
            </button>
            <button
              type="button"
              onClick={() => {
                if (unanswered > 0 && !topicConfirmOpen) {
                  setTopicConfirmOpen(true);
                  return;
                }
                completeTopicQuiz();
              }}
              className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Flag className="w-3.5 h-3.5" />
              Pratiği Bitir
            </button>
          </div>
        </div>

        {topicConfirmOpen && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs sm:text-sm font-medium text-amber-900 dark:text-amber-200">
              {unanswered} boş sorun bulunuyor. Yine de bitirmek istiyor musun?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTopicConfirmOpen(false)}
                className="h-8 px-3 rounded-lg border border-amber-300 dark:border-amber-700 text-xs font-semibold text-amber-900 dark:text-amber-200"
              >
                Devam Et
              </button>
              <button
                type="button"
                onClick={completeTopicQuiz}
                className="h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
              >
                Evet, Bitir
              </button>
            </div>
          </div>
        )}

        <div className="min-h-[380px] sm:min-h-[410px] flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {q.sub} · {q.source}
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
                    setTopicAnswers((prev) => ({ ...prev, [q.id]: letter }))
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

        <div className="sticky bottom-0 z-10 -mx-5 sm:-mx-6 -mb-5 sm:-mb-6 px-5 sm:px-6 py-3.5 rounded-b-2xl bg-white/95 dark:bg-[#131C2E]/95 backdrop-blur-xs border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={topicIdx === 0}
            onClick={() => setTopicIdx((i) => Math.max(0, i - 1))}
            className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            Önceki
          </button>

          <button
            type="button"
            onClick={() =>
              setTopicAnswers((prev) => {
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
            disabled={topicIdx === topicQuestions.length - 1}
            onClick={() =>
              setTopicIdx((i) => Math.min(topicQuestions.length - 1, i + 1))
            }
            className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            Sonraki
            <ArrowRight className="w-4 h-4" />
          </button>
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

  if (phase === 'topic-result' && topicResult) {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {topicResult.title} · Pratik Sonucu
          </h2>
          <span className="text-xs font-mono-num font-bold text-indigo-700 dark:text-indigo-400">
            {topicResult.net} / {topicResult.questions.length} Net
          </span>
        </div>

        <div className="space-y-3">
          {topicResult.questions.map((q, idx) => {
            const ua = topicResult.answers[q.id];
            const ok = ua === q.ans;
            return (
              <div
                key={q.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-sm"
              >
                <div className="flex justify-between text-xs font-semibold">
                  <span>
                    Soru {idx + 1} · {q.source}
                  </span>
                  <span
                    className={
                      ok
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }
                  >
                    {ok ? 'Doğru' : ua ? 'Yanlış' : 'Boş'}
                  </span>
                </div>
                <p className="text-slate-900 dark:text-slate-100 whitespace-pre-line">
                  {q.q}
                </p>
                {q.image && (
                  <img
                    src={resolveAssetUrl(q.image)}
                    alt={q.imageAlt || `${q.sub} soru görseli`}
                    className="max-h-56 w-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-2 object-contain"
                    loading="lazy"
                  />
                )}
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  Senin Cevabın: <strong>{ua || 'Boş'}</strong> · Doğru:{' '}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    {q.ans}) {q.options[q.ans]}
                  </strong>
                </div>
                {q.exp && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
                    {q.exp}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => setPhase('lobby')}
            className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
          >
            2 Oturumlu LGS Denemesine Dön
          </button>
          <button
            type="button"
            onClick={onGoToExams}
            className="h-11 px-5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100"
          >
            Kayıtlı Denemelere Git
          </button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 5. LOBBY VIEW (Ready 90-question 2-session LGS Exam — NO manual filters)
  // ---------------------------------------------------------------------------
  const hasPartialProgress = Boolean(sozelResult) !== Boolean(sayisalResult);

  return (
    <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            LGS Tam Deneme Paketi
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {LGS_QUESTIONS.length} doğrulanmış soruluk havuzdan daha önce çözmediğin 90
            soru seçildi · Tek birleşik MEB LGS puanı hesaplanır.
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-mono-num">
              Yeni soru havuzu:{' '}
              <strong className="font-semibold text-slate-900 dark:text-slate-100">
                {poolStatus.unseenTotal} / {poolStatus.totalQuestions}
              </strong>{' '}
              ({poolStatus.remainingFullExams} tam yeni deneme)
            </span>
            {studentName && (
              <span className="inline-flex items-center gap-1.5">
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
              </span>
            )}
            {seenIds.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmHistoryResetOpen(true)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 underline"
              >
                Soru Geçmişini Sıfırla
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (hasPartialProgress && !confirmRegenOpen) {
              setConfirmRegenOpen(true);
              return;
            }
            handleResetPackage();
          }}
          className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <Shuffle className="w-3.5 h-3.5" />
          Yeni Rastgele Paket Hazırla
        </button>
      </div>

      {confirmHistoryResetOpen && (
        <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200">
            Şimdiye kadar karşına çıkan {seenIds.length} soruluk geçmiş temizlenip tüm havuz
            tekrar açılacak. Onaylıyor musun?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmHistoryResetOpen(false)}
              className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Vazgeç
            </button>
            <button
              type="button"
              onClick={handleResetQuestionHistory}
              className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
            >
              Evet, Geçmişi Sıfırla
            </button>
          </div>
        </div>
      )}

      {confirmRegenOpen && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs sm:text-sm font-medium text-amber-900 dark:text-amber-200">
            Tamamladığın oturum sonucu sıfırlanıp yeni 90 soru çekilecek. Onaylıyor
            musun?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmRegenOpen(false)}
              className="h-8 px-3 rounded-lg border border-amber-300 dark:border-amber-700 text-xs font-semibold text-amber-900 dark:text-amber-200"
            >
              Vazgeç
            </button>
            <button
              type="button"
              onClick={handleResetPackage}
              className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
            >
              Evet, Yeni Paket Çek
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* 1. Oturum: Sözel Bölüm */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-5 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
                <BookOpen className="w-4 h-4" />
                1. Oturum
              </span>
              <span
                className={`text-xs font-semibold ${
                  sozelResult
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {sozelResult ? 'Tamamlandı' : 'Beklemede'}
              </span>
            </div>

            <div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                Sözel Bölüm
              </h3>
              <p className="text-xs sm:text-sm font-mono-num text-slate-500 dark:text-slate-400 mt-1">
                50 Soru · 75 Dakika Süre
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 text-xs text-slate-700 dark:text-slate-300">
              {SOZEL_SUBJECTS.map((s) => (
                <div
                  key={s.key}
                  className="px-3 py-2 rounded-lg bg-white dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 flex items-center justify-between"
                >
                  <span className="truncate">{s.name}</span>
                  <strong className="font-mono-num text-slate-900 dark:text-slate-100 ml-2">
                    {s.count}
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
            onClick={() => startExamSession('sozel')}
            className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-400 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Play className="w-4 h-4" />
            {sozelResult ? 'Sözel Bölüm Tamamlandı' : 'Sözel Bölümü Başlat'}
          </button>
        </div>

        {/* 2. Oturum: Sayısal Bölüm */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-5 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                <Calculator className="w-4 h-4" />
                2. Oturum
              </span>
              <span
                className={`text-xs font-semibold ${
                  sayisalResult
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {sayisalResult ? 'Tamamlandı' : 'Beklemede'}
              </span>
            </div>

            <div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                Sayısal Bölüm
              </h3>
              <p className="text-xs sm:text-sm font-mono-num text-slate-500 dark:text-slate-400 mt-1">
                40 Soru · 80 Dakika Süre
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 text-xs text-slate-700 dark:text-slate-300">
              {SAYISAL_SUBJECTS.map((s) => (
                <div
                  key={s.key}
                  className="px-3 py-2 rounded-lg bg-white dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 flex items-center justify-between"
                >
                  <span className="truncate">{s.name}</span>
                  <strong className="font-mono-num text-slate-900 dark:text-slate-100 ml-2">
                    {s.count}
                  </strong>
                </div>
              ))}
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
            onClick={() => startExamSession('sayisal')}
            className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-400 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Play className="w-4 h-4" />
            {sayisalResult ? 'Sayısal Bölüm Tamamlandı' : 'Sayısal Bölümü Başlat'}
          </button>
        </div>
      </div>

      <div className="text-xs text-slate-500 dark:text-slate-400">
        İstediğin oturumla başlayabilirsin. İlk bölümü bitirdiğinde diğeri
        beklemede kalır; iki bölüm de tamamlandığında hem bölüm özetleri ayrı
        görünür hem de tek resmî MEB LGS puanı hesaplanır.
      </div>

      {nameModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="student-nick-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
        >
          <form
            onSubmit={handleSaveNicknameAndContinue}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="student-nick-title"
                  className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100"
                >
                  {pendingSession ? 'Denemeye Başlamadan Önce' : 'Kullanıcı Adını Düzenle'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  Kişisel bilgi, e-posta veya şifre gerekmez. Sadece 1 kereye mahsus
                  bu cihazda kullanılacak bir kullanıcı adı ya da rumuz girmen yeterli.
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
                htmlFor="student-nickname-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Kullanıcı Adı / Rumuz
              </label>
              <input
                id="student-nickname-input"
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
                {pendingSession
                  ? pendingSession === 'sozel'
                    ? 'Kaydet ve Sözel Başlat'
                    : 'Kaydet ve Sayısal Başlat'
                  : 'Kaydet'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
