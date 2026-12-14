import { STORAGE_KEYS } from '../data/curriculum';
import type { LgsQuestion, SubjectName } from '../types/lgs';

export interface LgsExamPackage {
  id: number;
  sozelQuestions: LgsQuestion[];
  sayisalQuestions: LgsQuestion[];
}

export interface PoolStatus {
  totalQuestions: number;
  unseenTotal: number;
  remainingFullExams: number;
  cycledSubjects: SubjectName[];
}

interface StoredSeenHistory {
  byUser: Record<string, string[]>;
}

const SUBJECT_QUOTAS: Array<{ sub: SubjectName; count: number }> = [
  { sub: 'Türkçe', count: 20 },
  { sub: 'İnkılap Tarihi', count: 10 },
  { sub: 'Din Kültürü', count: 10 },
  { sub: 'İngilizce', count: 10 },
  { sub: 'Matematik', count: 20 },
  { sub: 'Fen Bilimleri', count: 20 },
];

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function normalizeStudentKey(studentName: string): string {
  const cleaned = studentName.replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr-TR');
  return cleaned.length >= 2 ? cleaned : '__default__';
}

function readAllSeenHistory(): StoredSeenHistory {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.seenQuestions);
    if (!raw) return { byUser: {} };
    const parsed = JSON.parse(raw) as Partial<StoredSeenHistory>;
    if (!parsed || typeof parsed !== 'object' || !parsed.byUser || typeof parsed.byUser !== 'object') {
      return { byUser: {} };
    }
    return { byUser: parsed.byUser };
  } catch {
    return { byUser: {} };
  }
}

function writeAllSeenHistory(data: StoredSeenHistory): void {
  try {
    localStorage.setItem(STORAGE_KEYS.seenQuestions, JSON.stringify(data));
  } catch {
    // Ignore storage write errors
  }
}

export function readSeenQuestionIds(studentName: string): string[] {
  const key = normalizeStudentKey(studentName);
  const store = readAllSeenHistory();
  const list = store.byUser[key];
  return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : [];
}

export function markQuestionsAsSeen(studentName: string, questionIds: string[]): string[] {
  if (questionIds.length === 0) return readSeenQuestionIds(studentName);
  const key = normalizeStudentKey(studentName);
  const store = readAllSeenHistory();
  const existing = Array.isArray(store.byUser[key]) ? store.byUser[key] : [];
  const incomingSet = new Set(questionIds);
  // Keep chronological LRU order: earlier items at start, newly solved items moved to end
  const filtered = existing.filter((id) => !incomingSet.has(id));
  const updated = [...filtered, ...questionIds];
  store.byUser[key] = updated;
  writeAllSeenHistory(store);
  return updated;
}

export function clearSeenQuestionIds(studentName: string): void {
  const key = normalizeStudentKey(studentName);
  const store = readAllSeenHistory();
  delete store.byUser[key];
  writeAllSeenHistory(store);
}

export function computePoolStatus(
  pool: LgsQuestion[],
  seenIds: string[],
  cycledSubjects: SubjectName[] = []
): PoolStatus {
  const seenSet = new Set(seenIds);
  let unseenTotal = 0;
  const unseenBySub: Record<SubjectName, number> = {
    'Türkçe': 0,
    'İnkılap Tarihi': 0,
    'Din Kültürü': 0,
    'İngilizce': 0,
    'Matematik': 0,
    'Fen Bilimleri': 0,
  };

  for (const q of pool) {
    if (!seenSet.has(q.id)) {
      unseenTotal += 1;
      unseenBySub[q.sub] += 1;
    }
  }

  const remainingFullExams = Math.min(
    ...SUBJECT_QUOTAS.map((item) => Math.floor(unseenBySub[item.sub] / item.count))
  );

  return {
    totalQuestions: pool.length,
    unseenTotal,
    remainingFullExams: Number.isFinite(remainingFullExams) ? remainingFullExams : 0,
    cycledSubjects,
  };
}

export function createDistinctLgsPackage(
  pool: LgsQuestion[],
  seenIds: string[],
  excludeCurrentIds?: Set<string>
): { pkg: LgsExamPackage; poolStatus: PoolStatus } {
  const seenOrder = new Map<string, number>();
  seenIds.forEach((id, index) => {
    seenOrder.set(id, index);
  });

  const cycledSubjects: SubjectName[] = [];

  const pickFor = (subject: SubjectName, count: number): LgsQuestion[] => {
    const subjectPool = pool.filter((q) => q.sub === subject);
    const unseenFresh = shuffleArray(
      subjectPool.filter((q) => !seenOrder.has(q.id) && !excludeCurrentIds?.has(q.id))
    );
    const unseenHeld = shuffleArray(
      subjectPool.filter((q) => !seenOrder.has(q.id) && excludeCurrentIds?.has(q.id))
    );

    const chosen: LgsQuestion[] = [...unseenFresh, ...unseenHeld].slice(0, count);

    if (chosen.length < count) {
      cycledSubjects.push(subject);
      const chosenIds = new Set(chosen.map((q) => q.id));
      // Fill remaining slots with oldest-seen questions first (avoiding current package first)
      const seenNotCurrent = subjectPool
        .filter((q) => seenOrder.has(q.id) && !chosenIds.has(q.id) && !excludeCurrentIds?.has(q.id))
        .sort((a, b) => (seenOrder.get(a.id) ?? 0) - (seenOrder.get(b.id) ?? 0));

      const seenInCurrent = subjectPool
        .filter((q) => seenOrder.has(q.id) && !chosenIds.has(q.id) && excludeCurrentIds?.has(q.id))
        .sort((a, b) => (seenOrder.get(a.id) ?? 0) - (seenOrder.get(b.id) ?? 0));

      const needed = count - chosen.length;
      chosen.push(...[...seenNotCurrent, ...seenInCurrent].slice(0, needed));
    }

    return shuffleArray(chosen);
  };

  const sozelQuestions = [
    ...pickFor('Türkçe', 20),
    ...pickFor('İnkılap Tarihi', 10),
    ...pickFor('Din Kültürü', 10),
    ...pickFor('İngilizce', 10),
  ];

  const sayisalQuestions = [
    ...pickFor('Matematik', 20),
    ...pickFor('Fen Bilimleri', 20),
  ];

  return {
    pkg: {
      id: Date.now(),
      sozelQuestions,
      sayisalQuestions,
    },
    poolStatus: computePoolStatus(pool, seenIds, cycledSubjects),
  };
}
