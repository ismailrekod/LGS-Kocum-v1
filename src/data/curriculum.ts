import type { SubjectConfig, SubjectKey, SubjectName, TopicItem } from '../types/lgs';

export const SUBJECTS: SubjectConfig[] = [
  { id: 'tr', name: 'Türkçe', curriculumName: 'Türkçe', session: 'sozel', max: 20, coeff: 4.107644, weight: '4x' },
  { id: 'ink', name: 'T.C. İnkılap Tarihi', curriculumName: 'İnkılap Tarihi', session: 'sozel', max: 10, coeff: 1.729495, weight: '1x' },
  { id: 'din', name: 'Din Kültürü ve Ahlak B.', curriculumName: 'Din Kültürü', session: 'sozel', max: 10, coeff: 1.817356, weight: '1x' },
  { id: 'ing', name: 'Yabancı Dil (İngilizce)', curriculumName: 'İngilizce', session: 'sozel', max: 10, coeff: 1.531003, weight: '1x' },
  { id: 'mat', name: 'Matematik', curriculumName: 'Matematik', session: 'sayisal', max: 20, coeff: 4.632534, weight: '4x' },
  { id: 'fen', name: 'Fen Bilimleri', curriculumName: 'Fen Bilimleri', session: 'sayisal', max: 20, coeff: 3.889977, weight: '4x' },
];

export const SUBJECT_NAMES: SubjectName[] = [
  'Türkçe',
  'Matematik',
  'Fen Bilimleri',
  'İnkılap Tarihi',
  'Din Kültürü',
  'İngilizce',
];

export const SUB_TO_ID: Record<SubjectName, SubjectKey> = {
  'Türkçe': 'tr',
  'İnkılap Tarihi': 'ink',
  'Din Kültürü': 'din',
  'İngilizce': 'ing',
  'Matematik': 'mat',
  'Fen Bilimleri': 'fen',
};

export const TOPICS_DATA: TopicItem[] = [
  { id: 'tr1', sub: 'Türkçe', title: 'Sözcükte Anlam' },
  { id: 'tr2', sub: 'Türkçe', title: 'Cümlede Anlam' },
  { id: 'tr3', sub: 'Türkçe', title: 'Paragrafta Anlam ve Metin Analizi' },
  { id: 'tr4', sub: 'Türkçe', title: 'Fiilimsiler (İsim-Fiil, Sıfat-Fiil, Zarf-Fiil)' },
  { id: 'tr5', sub: 'Türkçe', title: 'Cümlenin Ögeleri' },
  { id: 'tr6', sub: 'Türkçe', title: 'Cümle Türleri & Fiilde Çatı' },
  { id: 'tr7', sub: 'Türkçe', title: 'Yazım Kuralları & Noktalama İşaretleri' },
  { id: 'tr8', sub: 'Türkçe', title: 'Sözel Mantık, Görsel Okuma & Söz Sanatları' },
  { id: 'mat1', sub: 'Matematik', title: 'Çarpanlar ve Katlar (EBOB - EKOK)' },
  { id: 'mat2', sub: 'Matematik', title: 'Üslü İfadeler ve Bilimsel Gösterim' },
  { id: 'mat3', sub: 'Matematik', title: 'Kareköklü İfadeler' },
  { id: 'mat4', sub: 'Matematik', title: 'Veri Analizi (Grafikler)' },
  { id: 'mat5', sub: 'Matematik', title: 'Basit Olayların Olma Olasılığı' },
  { id: 'mat6', sub: 'Matematik', title: 'Cebirsel İfadeler ve Özdeşlikler' },
  { id: 'mat7', sub: 'Matematik', title: 'Doğrusal Denklemler & Eğim' },
  { id: 'mat8', sub: 'Matematik', title: 'Eşitsizlikler' },
  { id: 'mat9', sub: 'Matematik', title: 'Üçgenler & Eşlik ve Benzerlik' },
  { id: 'mat10', sub: 'Matematik', title: 'Dönüşüm Geometrisi & Geometrik Cisimler' },
  { id: 'fen1', sub: 'Fen Bilimleri', title: '1. Ünite: Mevsimler ve İklim' },
  { id: 'fen2', sub: 'Fen Bilimleri', title: '2. Ünite: DNA ve Genetik Kod' },
  { id: 'fen3', sub: 'Fen Bilimleri', title: '3. Ünite: Basınç (Katı, Sıvı, Gaz)' },
  { id: 'fen4', sub: 'Fen Bilimleri', title: '4. Ünite: Madde ve Endüstri' },
  { id: 'fen5', sub: 'Fen Bilimleri', title: '5. Ünite: Basit Makineler' },
  { id: 'fen6', sub: 'Fen Bilimleri', title: '6. Ünite: Enerji Dönüşümleri ve Çevre Bilimi' },
  { id: 'fen7', sub: 'Fen Bilimleri', title: '7. Ünite: Elektrik Yükleri ve Elektrik Enerjisi' },
  { id: 'ink1', sub: 'İnkılap Tarihi', title: '1. Bir Kahraman Doğuyor' },
  { id: 'ink2', sub: 'İnkılap Tarihi', title: '2. Millî Uyanış: Bağımsızlık Yolunda Adımlar' },
  { id: 'ink3', sub: 'İnkılap Tarihi', title: '3. Millî Bir Destan: Ya İstiklal Ya Ölüm!' },
  { id: 'ink4', sub: 'İnkılap Tarihi', title: '4. Atatürkçülük ve Çağdaşlaşan Türkiye' },
  { id: 'ink5', sub: 'İnkılap Tarihi', title: '5. Demokratikleşme Çabaları' },
  { id: 'ink6', sub: 'İnkılap Tarihi', title: '6. Atatürk Dönemi Türk Dış Politikası' },
  { id: 'ink7', sub: 'İnkılap Tarihi', title: '7. Atatürk’ün Ölümü ve Sonrası' },
  { id: 'din1', sub: 'Din Kültürü', title: '1. Kader İnancı' },
  { id: 'din2', sub: 'Din Kültürü', title: '2. Zekât ve Sadaka' },
  { id: 'din3', sub: 'Din Kültürü', title: '3. Din ve Hayat' },
  { id: 'din4', sub: 'Din Kültürü', title: '4. Hz. Muhammed’in Örnekliği' },
  { id: 'din5', sub: 'Din Kültürü', title: '5. Kur’an-ı Kerim ve Özellikleri' },
  { id: 'ing1', sub: 'İngilizce', title: 'Unit 1: Friendship & Unit 2: Teen Life' },
  { id: 'ing2', sub: 'İngilizce', title: 'Unit 3: In the Kitchen & Unit 4: On the Phone' },
  { id: 'ing3', sub: 'İngilizce', title: 'Unit 5: The Internet & Unit 6: Adventures' },
  { id: 'ing4', sub: 'İngilizce', title: 'Unit 7: Tourism & Unit 8: Chores' },
  { id: 'ing5', sub: 'İngilizce', title: 'Unit 9: Science & Unit 10: Natural Forces' },
];

export const LGS_EXAM_DATE_MS = new Date('2027-06-13T09:30:00+03:00').getTime();
export const ACADEMIC_YEAR_START_MS = new Date('2026-09-14T08:30:00+03:00').getTime();

export const STORAGE_KEYS = {
  theme: 'lgs_kocum_theme',
  timerStats: 'lgs_timer_stats',
  exams: 'lgs_kocum_exams_v1',
  topics: 'lgs_kocum_topics_v1',
  studentName: 'lgs_kocum_student_name_v1',
  studentClientId: 'lgs_kocum_client_id_v1',
  seenQuestions: 'lgs_kocum_seen_questions_v1',
  readyExamDraft: 'lgs_kocum_ready_exam_draft_v1',
  readyExamHistory: 'lgs_kocum_ready_exam_history_v1',
} as const;
