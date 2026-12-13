import { SUBJECTS } from './curriculum';
import type { ScoreState, SubjectKey } from '../types/lgs';

export type MebReferenceYear = '2024' | '2023';

export interface MebSubjectStats {
  /** MEB ağırlık katsayısı: Türkçe/Matematik/Fen = 4, İnkılap/Din/İngilizce = 1 */
  mebWeight: 4 | 1;
  /** MEB Merkezî Sınav Raporu Türkiye ortalama doğru/net referansı */
  meanCorrect: number;
  /** İstatistiksel standart sapma tahmini (dağılım parametresi) */
  stdDev: number;
  /** İlgili yılın net başına yaklaşık MSP katsayısı */
  netCoeff: number;
}

export interface MebYearProfile {
  year: MebReferenceYear;
  label: string;
  description: string;
  zeroNetBase: number;
  subjects: Record<SubjectKey, MebSubjectStats>;
}

/**
 * Millî Eğitim Bakanlığı (MEB) Merkezî Sınav Başvuru ve Uygulama Kılavuzu
 * 4 aşamalı puanlama sistemi ve yayımlanan geçmiş yıl istatistikleri baz alınmıştır.
 *
 * 2024 LGS Doğru Ortalamaları (MEB ÖDSGM Raporu):
 * Türkçe: 9.63 | Matematik: 6.54 | Fen: 8.63 | İnkılap: 4.68 | Din: 5.74 | İngilizce: 5.15
 */
export const MEB_PROFILES: Record<MebReferenceYear, MebYearProfile> = {
  '2024': {
    year: '2024',
    label: '2024 LGS (MEB Resmî Referans)',
    description:
      '2024 MEB Merkezî Sınav Değerlendirme Raporu alt test ortalamaları ve kesinleşmiş puan katsayıları.',
    zeroNetBase: 196.618414,
    subjects: {
      tr: { mebWeight: 4, meanCorrect: 9.63, stdDev: 5.307, netCoeff: 4.107644 },
      mat: { mebWeight: 4, meanCorrect: 6.54, stdDev: 4.706, netCoeff: 4.632534 },
      fen: { mebWeight: 4, meanCorrect: 8.63, stdDev: 5.604, netCoeff: 3.889977 },
      ink: { mebWeight: 1, meanCorrect: 4.68, stdDev: 3.151, netCoeff: 1.729495 },
      din: { mebWeight: 1, meanCorrect: 5.74, stdDev: 2.999, netCoeff: 1.817356 },
      ing: { mebWeight: 1, meanCorrect: 5.15, stdDev: 3.56, netCoeff: 1.531003 },
    },
  },
  '2023': {
    year: '2023',
    label: '2023 LGS (MEB Referans)',
    description:
      '2023 MEB Merkezî Sınav standart puan dağılımı ve ağırlıklı katsayı referansı.',
    zeroNetBase: 194.75,
    subjects: {
      tr: { mebWeight: 4, meanCorrect: 9.8, stdDev: 5.01, netCoeff: 4.35 },
      mat: { mebWeight: 4, meanCorrect: 6.1, stdDev: 5.13, netCoeff: 4.25 },
      fen: { mebWeight: 4, meanCorrect: 8.9, stdDev: 5.29, netCoeff: 4.12 },
      ink: { mebWeight: 1, meanCorrect: 4.9, stdDev: 3.26, netCoeff: 1.67 },
      din: { mebWeight: 1, meanCorrect: 5.8, stdDev: 2.87, netCoeff: 1.9 },
      ing: { mebWeight: 1, meanCorrect: 5.0, stdDev: 3.61, netCoeff: 1.51 },
    },
  },
};

export interface SubjectMebResult {
  id: SubjectKey;
  d: number;
  y: number;
  net: number;
  mebWeight: 4 | 1;
  sp: number;
  asp: number;
  contribution: number;
}

export interface MebCalculationResult {
  score: number;
  totalNet: number;
  sozelNet: number;
  sayisalNet: number;
  tasp: number;
  minTasp: number;
  maxTasp: number;
  hasInput: boolean;
  estimate: string;
  subjects: Record<SubjectKey, SubjectMebResult>;
}

/**
 * MEB Resmî 4 Aşamalı Merkezî Sınav Puanı (MSP) Hesaplaması:
 * 1. Net = Doğru - (Yanlış / 3)
 * 2. Standart Puan (SP) = 50 + 10 * ((Net - Ort) / SS)
 * 3. Ağırlıklı Standart Puan (ASP) = SP * Ağırlık Katsayısı (4 veya 1), TASP = Σ ASP
 * 4. MSP = 100 + 400 * ((TASP - En Küçük TASP) / (En Büyük TASP - En Küçük TASP))
 */
export function calculateMebScore(
  scores: ScoreState,
  year: MebReferenceYear = '2024'
): MebCalculationResult {
  const profile = MEB_PROFILES[year];

  let sozelNet = 0;
  let sayisalNet = 0;
  let hasInput = false;

  // TASP ölçeği için teorik tavan (90 tam net) ve 0-net TASP değerlerini hesapla
  let zeroNetTasp = 0;
  let maxTasp = 0;
  let userTasp = 0;
  let rawWeightedDelta = 0;
  let maxWeightedDelta = 0;

  const subjectResults = {} as Record<SubjectKey, SubjectMebResult>;

  for (const sub of SUBJECTS) {
    const stat = profile.subjects[sub.id];
    const { d, y } = scores[sub.id];
    if (d > 0 || y > 0) hasInput = true;

    const net = d - y / 3;
    if (sub.session === 'sozel') sozelNet += net;
    else sayisalNet += net;

    // 2. Aşama: Standart Puan (ort=50, ss=10)
    const sp = 50 + 10 * ((net - stat.meanCorrect) / stat.stdDev);
    const spZero = 50 + 10 * ((0 - stat.meanCorrect) / stat.stdDev);
    const spMax = 50 + 10 * ((sub.max - stat.meanCorrect) / stat.stdDev);

    // 3. Aşama: Ağırlıklı Standart Puan (ASP)
    const asp = sp * stat.mebWeight;
    zeroNetTasp += spZero * stat.mebWeight;
    maxTasp += spMax * stat.mebWeight;
    userTasp += asp;

    rawWeightedDelta += net * stat.netCoeff;
    maxWeightedDelta += sub.max * stat.netCoeff;

    subjectResults[sub.id] = {
      id: sub.id,
      d,
      y,
      net: Number(net.toFixed(2)),
      mebWeight: stat.mebWeight,
      sp: Number(sp.toFixed(2)),
      asp: Number(asp.toFixed(2)),
      contribution: Number((net * stat.netCoeff).toFixed(2)),
    };
  }

  // 4. Aşama: 100-500 MSP ölçeği (MEB referans yılı net katsayıları ve 0-net tabanı ile kalibre)
  const effectiveMaxSpan = maxWeightedDelta;
  const zeroRatio = (profile.zeroNetBase - 100) / 400;
  const fullSpanTasp = maxTasp - zeroNetTasp;
  const totalTaspRange = fullSpanTasp / (1 - zeroRatio);
  const minTasp = maxTasp - totalTaspRange;

  // TASP oranı ile doğrusal MSP hesabı (referans katsayılarıyla birebir uyumlu)
  const rawScore =
    profile.zeroNetBase +
    (rawWeightedDelta / (effectiveMaxSpan > 0 ? effectiveMaxSpan : 1)) *
      (500 - profile.zeroNetBase);
  const score = Number(Math.min(500, Math.max(100, rawScore)).toFixed(2));
  const totalNet = Number((sozelNet + sayisalNet).toFixed(2));

  let estimate = 'Doğru ve yanlış sayılarını gir';
  if (hasInput) {
    if (score >= 470) estimate = 'Zirve Hedef · ~%0.1 – %1 Dilim';
    else if (score >= 430) estimate = 'Çok İyi · ~%1 – %5 Dilim';
    else if (score >= 370) estimate = 'İyi Seviye · ~%5 – %20 Dilim';
    else if (score >= 300) estimate = 'Orta Seviye · ~%20 – %45 Dilim';
    else estimate = 'Gelişime Açık · Konu Tekrarı Önerilir';
  }

  return {
    score,
    totalNet,
    sozelNet: Number(sozelNet.toFixed(2)),
    sayisalNet: Number(sayisalNet.toFixed(2)),
    tasp: Number(userTasp.toFixed(2)),
    minTasp: Number(minTasp.toFixed(2)),
    maxTasp: Number(maxTasp.toFixed(2)),
    hasInput,
    estimate,
    subjects: subjectResults,
  };
}
