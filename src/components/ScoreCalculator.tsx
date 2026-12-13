import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Info, Minus, Plus, RotateCcw, Save } from 'lucide-react';
import { SUBJECTS } from '../data/curriculum';
import {
  MEB_PROFILES,
  calculateMebScore,
  type MebReferenceYear,
} from '../data/mebScoring';
import type { ExamRecord, ScoreState, SubjectBreakdown, SubjectKey } from '../types/lgs';

interface ScoreCalculatorProps {
  examsCount: number;
  onSaveExam: (exam: ExamRecord) => void;
  onNotify: (message: string) => void;
}

const INITIAL_SCORE_STATE: ScoreState = {
  tr: { d: 0, y: 0 },
  ink: { d: 0, y: 0 },
  din: { d: 0, y: 0 },
  ing: { d: 0, y: 0 },
  mat: { d: 0, y: 0 },
  fen: { d: 0, y: 0 },
};

function getTodayDateString(): string {
  return new Date().toISOString().split('T')[0];
}

export function ScoreCalculator({ examsCount, onSaveExam, onNotify }: ScoreCalculatorProps) {
  const [scores, setScores] = useState<ScoreState>(INITIAL_SCORE_STATE);
  const [refYear, setRefYear] = useState<MebReferenceYear>('2024');
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [examName, setExamName] = useState('');
  const [examDate, setExamDate] = useState(getTodayDateString);

  const profile = MEB_PROFILES[refYear];
  const calculation = useMemo(
    () => calculateMebScore(scores, refYear),
    [scores, refYear]
  );

  const updateValue = (id: SubjectKey, field: 'd' | 'y', nextRaw: number) => {
    const sub = SUBJECTS.find((s) => s.id === id);
    if (!sub) return;
    const otherField = field === 'd' ? 'y' : 'd';

    setScores((prev) => {
      const otherVal = prev[id][otherField];
      let val = Number.isNaN(nextRaw) ? 0 : Math.floor(nextRaw);
      if (val < 0) val = 0;
      if (val + otherVal > sub.max) val = sub.max - otherVal;
      return {
        ...prev,
        [id]: {
          ...prev[id],
          [field]: val,
        },
      };
    });
  };

  const stepValue = (id: SubjectKey, field: 'd' | 'y', delta: number) => {
    updateValue(id, field, scores[id][field] + delta);
  };

  const handleReset = () => {
    setScores(INITIAL_SCORE_STATE);
    onNotify('Puan hesaplama alanları sıfırlandı.');
  };

  const handleSave = () => {
    if (!calculation.hasInput) {
      onNotify('Kaydetmek için en az 1 soru girmelisin.');
      return;
    }
    const cleanName = examName.trim() || `Deneme #${examsCount + 1}`;
    const subjectsForRecord = {} as Record<SubjectKey, SubjectBreakdown>;
    (Object.keys(calculation.subjects) as SubjectKey[]).forEach((k) => {
      const item = calculation.subjects[k];
      subjectsForRecord[k] = { d: item.d, y: item.y, net: item.net };
    });

    const record: ExamRecord = {
      id: Date.now(),
      name: cleanName,
      date: examDate || getTodayDateString(),
      score: calculation.score,
      net: calculation.totalNet,
      totalQ: 90,
      sozelNet: calculation.sozelNet,
      sayisalNet: calculation.sayisalNet,
      sourceType: 'Puan Hesap',
      subjects: subjectsForRecord,
    };
    onSaveExam(record);
    setExamName('');
    onNotify(`"${cleanName}" Kayıtlı Denemelere işlendi.`);
  };

  const renderSessionGroup = (session: 'sozel' | 'sayisal', title: string, meta: string) => {
    const list = SUBJECTS.filter((s) => s.session === session);
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{title}</h3>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 font-mono-num">
            {meta}
          </span>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {list.map((sub) => {
            const val = scores[sub.id];
            const subRes = calculation.subjects[sub.id];
            const stat = profile.subjects[sub.id];
            return (
              <div
                key={sub.id}
                className="py-3.5 first:pt-1 last:pb-1 grid grid-cols-1 sm:grid-cols-[1.4fr_1fr_1fr_auto] gap-3 items-center"
              >
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                    {sub.name}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
                    {sub.max} Soru · Ağırlık {stat.mebWeight}x · MEB Ort: {stat.meanCorrect.toFixed(2)}
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`${sub.id}-d`}
                    className="text-xs font-medium text-slate-600 dark:text-slate-400"
                  >
                    Doğru
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => stepValue(sub.id, 'd', -1)}
                      aria-label={`${sub.name} doğru azalt`}
                      className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <input
                      id={`${sub.id}-d`}
                      type="number"
                      min={0}
                      max={sub.max}
                      value={val.d}
                      onChange={(e) => updateValue(sub.id, 'd', parseInt(e.target.value, 10))}
                      className="h-10 w-full min-w-[48px] text-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono-num font-semibold text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => stepValue(sub.id, 'd', 1)}
                      aria-label={`${sub.name} doğru artır`}
                      className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`${sub.id}-y`}
                    className="text-xs font-medium text-slate-600 dark:text-slate-400"
                  >
                    Yanlış
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => stepValue(sub.id, 'y', -1)}
                      aria-label={`${sub.name} yanlış azalt`}
                      className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <input
                      id={`${sub.id}-y`}
                      type="number"
                      min={0}
                      max={sub.max}
                      value={val.y}
                      onChange={(e) => updateValue(sub.id, 'y', parseInt(e.target.value, 10))}
                      className="h-10 w-full min-w-[48px] text-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono-num font-semibold text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => stepValue(sub.id, 'y', 1)}
                      aria-label={`${sub.name} yanlış artır`}
                      className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="sm:text-right pt-1 sm:pt-4">
                  <span className="text-xs text-slate-500 dark:text-slate-400 sm:hidden mr-2">
                    Net:
                  </span>
                  <span className="font-mono-num text-sm font-bold text-indigo-700 dark:text-indigo-400 whitespace-nowrap">
                    {subRes.net.toFixed(2)} Net
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_1fr] gap-6 items-start">
      <div className="space-y-6">
        <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                MEB Resmî Puanlama Referansı
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {profile.description}
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900/70 shrink-0">
              {(['2024', '2023'] as MebReferenceYear[]).map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setRefYear(yr)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold font-mono-num transition-colors whitespace-nowrap ${
                    refYear === yr
                      ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {yr} LGS
                </button>
              ))}
            </div>
          </div>

          {renderSessionGroup('sozel', '1. Oturum · Sözel Bölüm', '50 Soru · 75 Dk')}
          {renderSessionGroup('sayisal', '2. Oturum · Sayısal Bölüm', '40 Soru · 80 Dk')}
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowBreakdown((v) => !v)}
            className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
          >
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                MEB Standart Puan (SP) ve TASP Hesaplama Dökümü
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
                Toplam TASP: {calculation.tasp.toFixed(2)} · Taban ({refYear}): {profile.zeroNetBase.toFixed(2)}
              </div>
            </div>
            {showBreakdown ? (
              <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
            )}
          </button>

          {showBreakdown && (
            <div className="px-5 sm:px-6 pb-5 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] text-xs sm:text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                      <th className="py-2 text-left font-semibold">Alt Test</th>
                      <th className="py-2 text-right font-semibold">Net</th>
                      <th className="py-2 text-right font-semibold">MEB Ort.</th>
                      <th className="py-2 text-right font-semibold">Standart Puan (SP)</th>
                      <th className="py-2 text-right font-semibold">Ağırlık</th>
                      <th className="py-2 text-right font-semibold">ASP (SP×Ağ.)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {SUBJECTS.map((sub) => {
                      const res = calculation.subjects[sub.id];
                      const stat = profile.subjects[sub.id];
                      return (
                        <tr key={sub.id}>
                          <td className="py-2.5 text-left font-medium text-slate-900 dark:text-slate-100">
                            {sub.name}
                          </td>
                          <td className="py-2.5 text-right font-mono-num text-slate-700 dark:text-slate-300">
                            {res.net.toFixed(2)}
                          </td>
                          <td className="py-2.5 text-right font-mono-num text-slate-500 dark:text-slate-400">
                            {stat.meanCorrect.toFixed(2)}
                          </td>
                          <td className="py-2.5 text-right font-mono-num text-slate-700 dark:text-slate-300">
                            {res.sp.toFixed(2)}
                          </td>
                          <td className="py-2.5 text-right font-mono-num font-semibold text-indigo-700 dark:text-indigo-400">
                            {res.mebWeight}
                          </td>
                          <td className="py-2.5 text-right font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                            {res.asp.toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-3.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                <div>
                  MEB kılavuzuna göre her dersin neti (Doğru − Yanlış/3) Türkiye ortalaması ve
                  standart sapmasıyla ortalaması 50, standart sapması 10 olan Standart Puana (SP)
                  dönüştürülür; Türkçe, Matematik ve Fen 4 ile, diğer dersler 1 ile çarpılıp TASP
                  bulunur ve 100–500 aralığındaki MSP&apos;ye ölçeklenir.
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <aside className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5 lg:sticky lg:top-6">
        <div className="rounded-xl bg-indigo-700 dark:bg-indigo-600 text-white px-5 py-6 text-center">
          <div className="text-xs font-medium text-indigo-100">
            MEB {refYear} Referanslı LGS Puanın
          </div>
          <div className="text-4xl sm:text-5xl font-extrabold font-mono-num tracking-tight mt-1.5 mb-2">
            {calculation.score.toFixed(2)}
          </div>
          <div className="text-xs sm:text-sm text-indigo-100 font-medium">
            {calculation.estimate}
          </div>
        </div>

        <div className="grid grid-cols-2 divide-x divide-slate-200 dark:divide-slate-800 py-2 border-y border-slate-200 dark:border-slate-800 text-center">
          <div className="px-2">
            <span className="block text-xs text-slate-500 dark:text-slate-400">Toplam Net</span>
            <strong className="mt-1 block text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
              {calculation.totalNet.toFixed(2)} / 90
            </strong>
          </div>
          <div className="px-2">
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              Sözel / Sayısal
            </span>
            <strong className="mt-1 block text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
              {calculation.sozelNet.toFixed(1)} / {calculation.sayisalNet.toFixed(1)}
            </strong>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleReset}
            className="flex-1 h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4" />
            Sıfırla
          </button>
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Kayıtlı Denemelere İşle
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-[1.35fr_1fr] gap-2.5">
            <input
              type="text"
              value={examName}
              onChange={(e) => setExamName(e.target.value)}
              placeholder="Deneme adı (ör: Özdebir 3)"
              className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <input
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono-num text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <button
            type="button"
            onClick={handleSave}
            className="w-full h-11 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            Denemeye Kaydet
          </button>
        </div>
      </aside>
    </div>
  );
}
