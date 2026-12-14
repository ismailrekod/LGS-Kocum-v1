import type { ReadyExamPackage } from '../types/lgs';
import { HD1_SOZEL_QUESTIONS } from './hd1Sozel';
import { HD1_SAYISAL_QUESTIONS } from './hd1Sayisal';

// Ready mock exams live completely separate from the topic/random question pool (LGS_QUESTIONS).
// New PDF mock exams added in future turns will be appended here in sequential order.
export const READY_EXAMS: ReadyExamPackage[] = [
  {
    id: 'hazir-deneme-1',
    order: 1,
    title: 'Hazır Deneme 1',
    subtitle: 'Yeni Nesil Tam LGS Denemesi (Sözel + Sayısal)',
    format: 'tam',
    sozelQuestions: HD1_SOZEL_QUESTIONS,
    sayisalQuestions: HD1_SAYISAL_QUESTIONS,
  },
];
