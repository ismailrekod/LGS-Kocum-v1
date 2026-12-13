export type TabId = 'puan' | 'sayac' | 'deneme-yap' | 'deneme' | 'konular';

export type SubjectKey = 'tr' | 'ink' | 'din' | 'ing' | 'mat' | 'fen';

export type SubjectName =
  | 'Türkçe'
  | 'İnkılap Tarihi'
  | 'Din Kültürü'
  | 'İngilizce'
  | 'Matematik'
  | 'Fen Bilimleri';

export type SessionType = 'sozel' | 'sayisal';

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
  sourceType: 'Deneme Yap' | 'Puan Hesap';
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

export interface TimerStats {
  date: string;
  count: number;
  mins: number;
}
