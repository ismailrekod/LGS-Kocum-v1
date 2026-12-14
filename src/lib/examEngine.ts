import { SUB_TO_ID } from '../data/curriculum';
import { MEB_PROFILES } from '../data/mebScoring';
import type {
  ExamSessionResult,
  LgsQuestion,
  OptionLetter,
  ScoreState,
  SessionType,
  SubjectBreakdown,
  SubjectKey,
  SubjectName,
} from '../types/lgs';

export const SOZEL_DURATION_SECS = 75 * 60;
export const SAYISAL_DURATION_SECS = 80 * 60;

export const SOZEL_SUBJECTS: Array<{ name: SubjectName; key: SubjectKey; count: number }> = [
  { name: 'Türkçe', key: 'tr', count: 20 },
  { name: 'İnkılap Tarihi', key: 'ink', count: 10 },
  { name: 'Din Kültürü', key: 'din', count: 10 },
  { name: 'İngilizce', key: 'ing', count: 10 },
];

export const SAYISAL_SUBJECTS: Array<{ name: SubjectName; key: SubjectKey; count: number }> = [
  { name: 'Matematik', key: 'mat', count: 20 },
  { name: 'Fen Bilimleri', key: 'fen', count: 20 },
];

export function resolveAssetUrl(path: string): string {
  if (/^(https?:|data:|blob:)/.test(path)) return path;
  const clean = path.replace(/^\/+/, '');
  return `${import.meta.env.BASE_URL}${clean}`;
}

export function getTodayKey(): string {
  return new Date().toISOString().split('T')[0];
}

export function emptySubjectBreakdowns(): Record<SubjectKey, SubjectBreakdown> {
  return {
    tr: { d: 0, y: 0, net: 0 },
    ink: { d: 0, y: 0, net: 0 },
    din: { d: 0, y: 0, net: 0 },
    ing: { d: 0, y: 0, net: 0 },
    mat: { d: 0, y: 0, net: 0 },
    fen: { d: 0, y: 0, net: 0 },
  };
}

export function gradeExamSession(
  session: SessionType,
  questions: LgsQuestion[],
  answers: Record<string, OptionLetter>,
  durationUsedSecs: number
): ExamSessionResult {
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

export function buildCombinedScoreState(
  sozel: ExamSessionResult,
  sayisal: ExamSessionResult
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

export function computeSingleSessionMebEstimate(
  questions: LgsQuestion[],
  subjects: Partial<Record<SubjectKey, SubjectBreakdown>>
): number {
  const mebProfile = MEB_PROFILES['2024'];
  const qCounts: Record<SubjectKey, number> = {
    tr: 0,
    ink: 0,
    din: 0,
    ing: 0,
    mat: 0,
    fen: 0,
  };
  for (const q of questions) {
    qCounts[SUB_TO_ID[q.sub]] += 1;
  }

  let weightedEarned = 0;
  let weightedMax = 0;
  (Object.keys(qCounts) as SubjectKey[]).forEach((k) => {
    const count = qCounts[k];
    if (count === 0) return;
    const item = subjects[k] || { d: 0, y: 0, net: 0 };
    const rawNet = item.d - item.y / 3;
    const coeff = mebProfile.subjects[k].netCoeff;
    weightedEarned += rawNet * coeff;
    weightedMax += count * coeff;
  });

  const ratio = weightedMax > 0 ? weightedEarned / weightedMax : 0;
  return Number(
    Math.min(
      500,
      Math.max(100, mebProfile.zeroNetBase + ratio * (500 - mebProfile.zeroNetBase))
    ).toFixed(2)
  );
}
