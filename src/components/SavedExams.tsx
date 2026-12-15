import { useMemo, useState } from 'react';
import { Calculator, ClipboardList, FileText, Trash2 } from 'lucide-react';
import type { ExamRecord, SubjectKey } from '../types/lgs';

interface SavedExamsProps {
  exams: ExamRecord[];
  onDeleteExam: (id: number) => void;
  onGoToQuiz: () => void;
  onGoToReadyExams: () => void;
  onGoToCalculator: () => void;
}

export function SavedExams({
  exams,
  onDeleteExam,
  onGoToQuiz,
  onGoToReadyExams,
  onGoToCalculator,
}: SavedExamsProps) {
  const [hoveredId, setHoveredId] = useState<number | null>(null);

  const sortedExams = useMemo(
    () => [...exams].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    [exams]
  );

  const stats = useMemo(() => {
    if (sortedExams.length === 0) {
      return { max: '-', avg: '-', avgNet: '-', diff: '-' };
    }
    const scores = sortedExams.map((e) => e.score);
    const nets = sortedExams.map((e) => e.net || 0);
    const max = Math.max(...scores);
    const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
    const avgNet = nets.reduce((a, b) => a + b, 0) / nets.length;
    const diff =
      sortedExams.length > 1
        ? sortedExams[sortedExams.length - 1].score -
          sortedExams[sortedExams.length - 2].score
        : null;

    return {
      max: max.toFixed(2),
      avg: avg.toFixed(2),
      avgNet: avgNet.toFixed(2),
      diff: diff !== null ? `${diff >= 0 ? '+' : ''}${diff.toFixed(2)}` : '-',
    };
  }, [sortedExams]);

  // SVG Chart geometry
  const chartW = 760;
  const chartH = 220;
  const padL = 42;
  const padR = 24;
  const padT = 24;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const chartPoints = useMemo(() => {
    return sortedExams.map((ex, i) => {
      const x =
        sortedExams.length === 1
          ? padL + plotW / 2
          : padL + (i / (sortedExams.length - 1)) * plotW;
      const clamped = Math.min(500, Math.max(100, ex.score));
      const y = padT + plotH - ((clamped - 100) / 400) * plotH;
      return { x, y, ex };
    });
  }, [sortedExams, plotW, plotH]);

  const polylinePoints = chartPoints.map((p) => `${p.x},${p.y}`).join(' ');
  const areaPath =
    chartPoints.length > 1
      ? `M ${chartPoints[0].x},${padT + plotH} ` +
        chartPoints.map((p) => `L ${p.x},${p.y}`).join(' ') +
        ` L ${chartPoints[chartPoints.length - 1].x},${padT + plotH} Z`
      : '';

  const hoveredExam =
    hoveredId !== null ? sortedExams.find((e) => e.id === hoveredId) ?? null : null;

  const formatSubNet = (ex: ExamRecord, key: SubjectKey) => {
    const item = ex.subjects?.[key];
    if (!item || (item.d === 0 && item.y === 0)) return '-';
    return item.net.toFixed(2);
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          Kayıtlı Denemeler ve Gelişim Grafiği
        </h2>
        <span className="text-xs font-mono-num font-semibold text-slate-500 dark:text-slate-400">
          {sortedExams.length} Deneme Kayıtlı
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
        <div className="p-4">
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            En Yüksek Puan
          </span>
          <strong className="mt-1 block text-xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {stats.max}
          </strong>
        </div>
        <div className="p-4">
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            Ortalama Puan
          </span>
          <strong className="mt-1 block text-xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {stats.avg}
          </strong>
        </div>
        <div className="p-4">
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            Ortalama Net
          </span>
          <strong className="mt-1 block text-xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {stats.avgNet}
          </strong>
        </div>
        <div className="p-4">
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            Son Değişim
          </span>
          <strong className="mt-1 block text-xl font-bold font-mono-num text-indigo-700 dark:text-indigo-400">
            {stats.diff}
          </strong>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2 min-h-[20px]">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Puan Trendi (100 – 500 Ölçeği)
          </span>
          {hoveredExam && (
            <span className="text-xs font-mono-num text-indigo-700 dark:text-indigo-300 font-semibold">
              {hoveredExam.name} · {hoveredExam.date} · {hoveredExam.score.toFixed(2)} Puan
            </span>
          )}
        </div>

        {sortedExams.length === 0 ? (
          <div className="h-[190px] flex items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400 px-4">
            Grafik oluşturmak için Deneme Sınavı Oluştur, Hazır Deneme Çöz veya Puan Hesapla sekmesinden ilk denemeni kaydet.
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full min-w-[460px] h-auto select-none"
              role="img"
              aria-label="Deneme puanları gelişim grafiği"
            >
              <defs>
                <linearGradient id="scoreAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#4f46e5" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {[100, 200, 300, 400, 500].map((val) => {
                const y = padT + plotH - ((val - 100) / 400) * plotH;
                return (
                  <g key={val}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={chartW - padR}
                      y2={y}
                      className="stroke-slate-200 dark:stroke-slate-800"
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-slate-400 dark:fill-slate-500 text-[11px] font-mono-num"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {areaPath && <path d={areaPath} fill="url(#scoreAreaGrad)" />}

              {chartPoints.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#4f46e5"
                  strokeWidth="2.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={polylinePoints}
                />
              )}

              {chartPoints.map((pt) => {
                const shortName =
                  pt.ex.name.length > 11 ? `${pt.ex.name.slice(0, 10)}…` : pt.ex.name;
                return (
                  <g
                    key={pt.ex.id}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredId(pt.ex.id)}
                    onMouseLeave={() => setHoveredId(null)}
                  >
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={hoveredId === pt.ex.id ? 7 : 5.5}
                      className="fill-emerald-500 stroke-white dark:stroke-slate-900"
                      strokeWidth="2"
                    />
                    <text
                      x={pt.x}
                      y={pt.y - 11}
                      textAnchor="middle"
                      className="fill-slate-800 dark:fill-slate-100 text-[11px] font-bold font-mono-num"
                    >
                      {Math.round(pt.ex.score)}
                    </text>
                    <text
                      x={pt.x}
                      y={chartH - 10}
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-slate-400 text-[10px]"
                    >
                      {shortName}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Deneme Sonuç Tablosu
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onGoToReadyExams}
              className="h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              Hazır Deneme Çöz
            </button>
            <button
              type="button"
              onClick={onGoToQuiz}
              className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              Deneme Sınavı Oluştur
            </button>
            <button
              type="button"
              onClick={onGoToCalculator}
              className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Calculator className="w-3.5 h-3.5" />
              Puan Hesapla
            </button>
          </div>
        </div>

        {sortedExams.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-2">
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
              Henüz kayıtlı deneme bulunmuyor. Hazır Deneme Çöz, Deneme Sınavı Oluştur veya
              Puan Hesapla sekmesinden sonuç eklediğinde tüm netlerin burada listelenir.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[780px] text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 text-left">Deneme ve Kaynak</th>
                  <th className="py-3 px-2.5 text-right">TR</th>
                  <th className="py-3 px-2.5 text-right">İNK</th>
                  <th className="py-3 px-2.5 text-right">DİN</th>
                  <th className="py-3 px-2.5 text-right">İNG</th>
                  <th className="py-3 px-2.5 text-right">MAT</th>
                  <th className="py-3 px-2.5 text-right">FEN</th>
                  <th className="py-3 px-3 text-right">Söz / Say</th>
                  <th className="py-3 px-3 text-right">Top. Net</th>
                  <th className="py-3 px-3 text-right">Puan</th>
                  <th className="py-3 px-3 text-center">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {[...sortedExams].reverse().map((ex) => {
                  const sozSay =
                    ex.sozelNet !== undefined && ex.sayisalNet !== undefined
                      ? `${ex.sozelNet} / ${ex.sayisalNet}`
                      : '-';
                  const netLabel = ex.totalQ
                    ? `${Number(ex.net).toFixed(2)} / ${ex.totalQ}`
                    : Number(ex.net).toFixed(2);
                  return (
                    <tr
                      key={ex.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-3 px-4 text-left">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {ex.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
                          {ex.date} · {ex.sourceType}
                        </div>
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono-num text-slate-700 dark:text-slate-300">
                        {formatSubNet(ex, 'tr')}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono-num text-slate-700 dark:text-slate-300">
                        {formatSubNet(ex, 'ink')}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono-num text-slate-700 dark:text-slate-300">
                        {formatSubNet(ex, 'din')}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono-num text-slate-700 dark:text-slate-300">
                        {formatSubNet(ex, 'ing')}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono-num text-slate-700 dark:text-slate-300">
                        {formatSubNet(ex, 'mat')}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono-num text-slate-700 dark:text-slate-300">
                        {formatSubNet(ex, 'fen')}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {sozSay}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {netLabel}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num font-bold text-indigo-700 dark:text-indigo-400">
                        {ex.score.toFixed(2)}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => onDeleteExam(ex.id)}
                          aria-label={`${ex.name} denemesini sil`}
                          className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
