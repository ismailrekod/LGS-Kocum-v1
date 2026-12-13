import { useEffect, useState } from 'react';
import { ACADEMIC_YEAR_START_MS, LGS_EXAM_DATE_MS } from '../data/curriculum';

interface CountdownParts {
  days: number;
  hours: number;
  mins: number;
  secs: number;
  weeks: number;
  remDays: number;
  yearPct: number;
}

function computeCountdown(): CountdownParts {
  const now = Date.now();
  const diff = Math.max(0, LGS_EXAM_DATE_MS - now);
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const mins = Math.floor((diff / (1000 * 60)) % 60);
  const secs = Math.floor((diff / 1000) % 60);
  const yearPct = Math.min(
    100,
    Math.max(0, ((now - ACADEMIC_YEAR_START_MS) / (LGS_EXAM_DATE_MS - ACADEMIC_YEAR_START_MS)) * 100)
  );
  return {
    days,
    hours,
    mins,
    secs,
    weeks: Math.floor(days / 7),
    remDays: days % 7,
    yearPct,
  };
}

export function CountdownStrip() {
  const [cd, setCd] = useState<CountdownParts>(computeCountdown);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCd(computeCountdown());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <section
      aria-label="2027 LGS Geri Sayım"
      className="rounded-2xl bg-indigo-950 dark:bg-[#111936] text-white border border-indigo-900/60 dark:border-indigo-900/50 px-5 py-4"
    >
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="space-y-0.5">
          <h2 className="text-sm sm:text-base font-bold tracking-tight text-white">
            2027 LGS&apos;ye Kalan Süre
          </h2>
          <p className="text-xs sm:text-sm text-indigo-200/90 font-mono-num">
            13 Haziran 2027 Pazar · 09:30 · {cd.weeks} Hafta {cd.remDays} Gün
          </p>
        </div>

        <div className="grid grid-cols-4 gap-2 sm:gap-3 shrink-0">
          {[
            { value: String(cd.days), label: 'Gün' },
            { value: String(cd.hours).padStart(2, '0'), label: 'Saat' },
            { value: String(cd.mins).padStart(2, '0'), label: 'Dakika' },
            { value: String(cd.secs).padStart(2, '0'), label: 'Saniye' },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-center min-w-[60px]"
            >
              <span className="block text-lg sm:text-xl font-bold font-mono-num leading-tight">
                {item.value}
              </span>
              <span className="block text-[11px] text-indigo-200 font-medium">
                {item.label}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-3.5 flex items-center gap-3 text-xs text-indigo-200">
        <span className="whitespace-nowrap shrink-0">2026–2027 Eğitim Yılı</span>
        <div className="flex-1 h-2 rounded-full bg-white/15 overflow-hidden">
          <div
            className="h-full bg-emerald-400 transition-all duration-500"
            style={{ width: `${cd.yearPct.toFixed(1)}%` }}
          />
        </div>
        <span className="font-mono-num font-semibold text-white whitespace-nowrap shrink-0">
          %{cd.yearPct.toFixed(1)}
        </span>
      </div>
    </section>
  );
}
