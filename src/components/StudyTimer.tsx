import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Square } from 'lucide-react';
import { STORAGE_KEYS } from '../data/curriculum';
import type { TimerStats } from '../types/lgs';

interface StudyTimerProps {
  onNotify: (message: string) => void;
}

type PresetId = 'focus' | 'etut' | 'sozel' | 'sayisal' | 'short' | 'custom';

interface PresetOption {
  id: Exclude<PresetId, 'custom'>;
  shortLabel: string;
  mins: number;
  displayLabel: string;
}

const PRESETS: PresetOption[] = [
  { id: 'focus', shortLabel: '25 Dk Çalışma', mins: 25, displayLabel: 'Ders Çalışma (25 Dk)' },
  { id: 'etut', shortLabel: '40 Dk Etüt', mins: 40, displayLabel: 'Etüt (40 Dk)' },
  { id: 'sozel', shortLabel: '75 Dk Sözel', mins: 75, displayLabel: 'Sözel Oturum (75 Dk)' },
  { id: 'sayisal', shortLabel: '80 Dk Sayısal', mins: 80, displayLabel: 'Sayısal Oturum (80 Dk)' },
  { id: 'short', shortLabel: '5 Dk Mola', mins: 5, displayLabel: 'Kısa Mola (5 Dk)' },
];

const RADIUS = 102;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function getTodayKey(): string {
  return new Date().toISOString().split('T')[0];
}

function readTimerStats(): TimerStats {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.timerStats);
    const parsed = raw ? (JSON.parse(raw) as Partial<TimerStats>) : {};
    if (parsed.date === getTodayKey()) {
      return {
        date: parsed.date,
        count: typeof parsed.count === 'number' ? parsed.count : 0,
        mins: typeof parsed.mins === 'number' ? parsed.mins : 0,
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return { date: getTodayKey(), count: 0, mins: 0 };
}

function playChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.16, ctx.currentTime + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.18 + 0.5);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.18);
      osc.stop(ctx.currentTime + i * 0.18 + 0.52);
    });
  } catch {
    // Ignore audio context block
  }
}

export function StudyTimer({ onNotify }: StudyTimerProps) {
  const [mode, setMode] = useState<PresetId>('focus');
  const [totalSecs, setTotalSecs] = useState(25 * 60);
  const [remainingSecs, setRemainingSecs] = useState(25 * 60);
  const [label, setLabel] = useState('Ders Çalışma (25 Dk)');
  const [running, setRunning] = useState(false);

  const [customLabel, setCustomLabel] = useState('');
  const [customMins, setCustomMins] = useState('30');
  const [stats, setStats] = useState<TimerStats>(readTimerStats);

  const endTimeRef = useRef<number | null>(null);

  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => {
      if (endTimeRef.current === null) return;
      const next = Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000));
      setRemainingSecs(next);

      if (next <= 0) {
        window.clearInterval(interval);
        setRunning(false);
        endTimeRef.current = null;
        playChime();

        if (mode !== 'short') {
          const current = readTimerStats();
          const updated: TimerStats = {
            date: getTodayKey(),
            count: current.count + 1,
            mins: current.mins + Math.round(totalSecs / 60),
          };
          localStorage.setItem(STORAGE_KEYS.timerStats, JSON.stringify(updated));
          setStats(updated);
          onNotify('Süre tamamlandı! Harika çalışma.');
        } else {
          onNotify('Mola bitti, derse dönebilirsin.');
        }
      }
    }, 300);

    return () => window.clearInterval(interval);
  }, [running, mode, totalSecs, onNotify]);

  const selectPreset = (preset: PresetOption) => {
    setRunning(false);
    endTimeRef.current = null;
    setMode(preset.id);
    setTotalSecs(preset.mins * 60);
    setRemainingSecs(preset.mins * 60);
    setLabel(preset.displayLabel);
  };

  const applyCustomTimer = () => {
    const mins = parseInt(customMins, 10);
    if (Number.isNaN(mins) || mins < 1 || mins > 300) {
      onNotify('Lütfen 1 ile 300 arasında bir dakika değeri gir.');
      return;
    }
    const nextLabel = customLabel.trim() || `Özel Süre (${mins} Dk)`;
    setRunning(false);
    endTimeRef.current = null;
    setMode('custom');
    setTotalSecs(mins * 60);
    setRemainingSecs(mins * 60);
    setLabel(nextLabel);
    onNotify(`"${nextLabel}" (${mins} dk) ayarlandı.`);
  };

  const toggleRun = () => {
    if (running) {
      if (endTimeRef.current !== null) {
        setRemainingSecs(Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000)));
      }
      setRunning(false);
      endTimeRef.current = null;
    } else {
      const startFrom = remainingSecs <= 0 ? totalSecs : remainingSecs;
      if (remainingSecs <= 0) setRemainingSecs(totalSecs);
      endTimeRef.current = Date.now() + startFrom * 1000;
      setRunning(true);
    }
  };

  const stopAndReset = () => {
    setRunning(false);
    endTimeRef.current = null;
    setRemainingSecs(totalSecs);
    onNotify('Sayaç sıfırlandı.');
  };

  const minsText = String(Math.floor(remainingSecs / 60)).padStart(2, '0');
  const secsText = String(remainingSecs % 60).padStart(2, '0');
  const progressOffset =
    CIRCUMFERENCE * (totalSecs > 0 ? (totalSecs - remainingSecs) / totalSecs : 0);

  const ringStrokeClass =
    mode === 'short'
      ? 'stroke-emerald-500'
      : mode === 'custom'
        ? 'stroke-amber-500'
        : 'stroke-indigo-600 dark:stroke-indigo-400';

  return (
    <div className="max-w-3xl mx-auto rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-7 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          Çalışma ve Sınav Sayacı
        </h2>
        <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
          Bugün: {stats.count} Oturum · {stats.mins} Dakika
        </span>
      </div>

      <div className="flex flex-wrap gap-2 justify-center p-1.5 rounded-xl bg-slate-100 dark:bg-slate-900/70">
        {PRESETS.map((p) => {
          const active = mode === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => selectPreset(p)}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {p.shortLabel}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1.5fr_0.8fr_auto] gap-3 items-end pb-6 border-b border-slate-100 dark:border-slate-800">
        <div className="flex flex-col gap-1">
          <label
            htmlFor="custom-timer-label"
            className="text-xs font-medium text-slate-600 dark:text-slate-400"
          >
            Amaç (Sınav / Ders)
          </label>
          <input
            id="custom-timer-label"
            type="text"
            value={customLabel}
            onChange={(e) => setCustomLabel(e.target.value)}
            placeholder="Ör: Matematik Denemesi"
            className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label
            htmlFor="custom-timer-mins"
            className="text-xs font-medium text-slate-600 dark:text-slate-400"
          >
            Süre (Dakika)
          </label>
          <input
            id="custom-timer-mins"
            type="number"
            min={1}
            max={300}
            value={customMins}
            onChange={(e) => setCustomMins(e.target.value)}
            className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono-num text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <button
          type="button"
          onClick={applyCustomTimer}
          className="h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors whitespace-nowrap shrink-0"
        >
          Süreyi Ayarla
        </button>
      </div>

      <div className="flex flex-col items-center py-2">
        <div className="relative w-[230px] h-[230px]">
          <svg className="w-[230px] h-[230px] -rotate-90" viewBox="0 0 230 230">
            <circle
              cx="115"
              cy="115"
              r={RADIUS}
              fill="none"
              className="stroke-slate-200 dark:stroke-slate-800"
              strokeWidth="11"
            />
            <circle
              cx="115"
              cy="115"
              r={RADIUS}
              fill="none"
              strokeWidth="11"
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={progressOffset}
              className={`${ringStrokeClass} transition-[stroke-dashoffset] duration-300 ease-linear`}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
            <div className="text-4xl font-extrabold font-mono-num tracking-tight text-slate-900 dark:text-slate-100">
              {minsText}:{secsText}
            </div>
            <div className="mt-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 max-w-[165px] truncate">
              {label}
            </div>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={toggleRun}
            className={`h-11 px-6 rounded-xl text-sm font-semibold text-white inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
              running
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {running ? 'Duraklat' : 'Başlat'}
          </button>
          <button
            type="button"
            onClick={stopAndReset}
            className="h-11 px-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Square className="w-4 h-4" />
            Sıfırla
          </button>
        </div>
      </div>
    </div>
  );
}
