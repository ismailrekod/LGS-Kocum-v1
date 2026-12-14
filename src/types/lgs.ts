export type TabId =
  | 'puan'
  | 'sayac'
  | 'deneme-yap'
  | 'deneme'
  | 'hazir-deneme'
  | 'konular'
  | 'yonetim';

export type SubjectKey = 'tr' | 'ink' | 'din' | 'ing' | 'mat' | 'fen';

export type SubjectName =
  | 'Türkçe'
  | 'İnkılap Tarihi'
  | 'Din Kültürü'
  | 'İngilizce'
  | 'Matematik'
  | 'Fen Bilimleri';

export type SessionType = 'sozel' | 'sayisal';

export type ExamAttemptMode = 'sozel' | 'sayisal' | 'tam';

export interface ExamAttemptInput {
  clientId: string;
  studentName: string;
  mode: ExamAttemptMode;
  packageId: string;
  correct: number;
  wrong: number;
  blank: number;
  totalQ: number;
  net: number;
  sozelNet: number;
  sayisalNet: number;
  score: number;
  durationSecs: number;
  subjects: Record<SubjectKey, SubjectBreakdown>;
}

export interface ExamAttemptRecord extends ExamAttemptInput {
  id: string;
  createdAtMs: number;
}

export interface SubjectConfig {
  id: SubjectKey;
  name: string;
  curriculumName: SubjectName;
  session: SessionType;
  max: number;
  coeff: number;
  weight: string;
}

export interface SubjectInput {
  d: number;
  y: number;
}

export type ScoreState = Record<SubjectKey, SubjectInput>;

export interface SubjectBreakdown {
  d: number;
  y: number;
  net: number;
}

export interface ExamRecord {
  id: number;
  name: string;
  date: string;
  score: number;
  net: number;
  totalQ: number;
  sozelNet: number;
  sayisalNet: number;
  sourceType: 'Deneme Yap' | 'Hazır Deneme' | 'Puan Hesap';
  subjects: Record<SubjectKey, SubjectBreakdown>;
}

export interface TopicItem {
  id: string;
  sub: SubjectName;
  title: string;
}

export interface TopicProgress {
  done: boolean;
  review: boolean;
}

export type OptionLetter = 'A' | 'B' | 'C' | 'D';

export interface LgsQuestion {
  id: string;
  sub: SubjectName;
  topicId: string;
  year: number;
  source: string;
  q: string;
  image?: string;
  imageAlt?: string;
  options: Record<OptionLetter, string>;
  optionImages?: Partial<Record<OptionLetter, string>>;
  ans: OptionLetter;
  exp: string;
}

export interface ExamSessionResult {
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

export type ReadyExamFormat = 'tam' | 'sozel' | 'sayisal';

export interface ReadyExamPackage {
  id: string;
  order: number;
  title: string;
  subtitle: string;
  format: ReadyExamFormat;
  sozelDurationSecs?: number;
  sayisalDurationSecs?: number;
  sozelQuestions: LgsQuestion[];
  sayisalQuestions: LgsQuestion[];
}

export interface ReadyExamHistoryEntry {
  examId: string;
  lastScore: number;
  lastNet: number;
  totalQ: number;
  completedAt: string;
  attemptsCount: number;
}

export interface ReadyExamDraft {
  examId: string;
  activeSession: SessionType;
  currentIdx: number;
  answers: Record<string, OptionLetter>;
  flaggedIds: string[];
  remainingSecs: number;
  isPaused: boolean;
  sozelResult: ExamSessionResult | null;
  sayisalResult: ExamSessionResult | null;
  updatedAtMs: number;
}

export interface TimerStats {
  date: string;
  count: number;
  mins: number;
}
