import type { LgsQuestion } from '../types/lgs';
import { DIN_QUESTIONS } from './questions/din';
import { FEN_QUESTIONS } from './questions/fen';
import { ING_QUESTIONS } from './questions/ing';
import { INK_QUESTIONS } from './questions/ink';
import { MAT_QUESTIONS } from './questions/mat';
import { TR_QUESTIONS } from './questions/tr';

export const LGS_QUESTIONS: LgsQuestion[] = [
  ...TR_QUESTIONS,
  ...MAT_QUESTIONS,
  ...FEN_QUESTIONS,
  ...INK_QUESTIONS,
  ...DIN_QUESTIONS,
  ...ING_QUESTIONS,
];
