import { Fragment, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  Download,
  LogIn,
  LogOut,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  deleteAdminAttempt,
  isVerifiedAdminUser,
  signInAdminWithGoogle,
  signOutAdmin,
  subscribeAdminAttempts,
  subscribeAdminAuth,
} from '../lib/firebase';
import type { ExamAttemptMode, ExamAttemptRecord, SubjectKey } from '../types/lgs';

interface AdminDashboardProps {
  onNotify: (message: string) => void;
}

const SUBJECT_META: Array<{ key: SubjectKey; label: string; short: string; maxQ: number }> = [
  { key: 'tr', label: 'Türkçe', short: 'TR', maxQ: 20 },
  { key: 'mat', label: 'Matematik', short: 'MAT', maxQ: 20 },
  { key: 'fen', label: 'Fen Bilimleri', short: 'FEN', maxQ: 20 },
  { key: 'ink', label: 'İnkılap Tarihi', short: 'İNK', maxQ: 10 },
  { key: 'din', label: 'Din Kültürü', short: 'DİN', maxQ: 10 },
  { key: 'ing', label: 'İngilizce', short: 'İNG', maxQ: 10 },
];

const MODE_LABELS: Record<ExamAttemptMode, string> = {
  tam: 'Tam LGS (90 Soru)',
  sozel: 'Sözel (50 Soru)',
  sayisal: 'Sayısal (40 Soru)',
};

function formatDateTime(ms: number): string {
  return new Intl.DateTimeFormat('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function formatDayKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortDay(dayKey: string): string {
  const parts = dayKey.split('-');
  if (parts.length !== 3) return dayKey;
  return `${parts[2]}.${parts[1]}`;
}

function formatDuration(secs: number): string {
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins} dk ${String(rem).padStart(2, '0')} sn`;
}

export function AdminDashboard({ onNotify }: AdminDashboardProps) {
  const [authState, setAuthState] = useState<{ authReady: boolean; user: User | null }>({
    authReady: false,
    user: null,
  });
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [attempts, setAttempts] = useState<ExamAttemptRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | ExamAttemptMode>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeAdminAuth((nextState) => {
      setAuthState(nextState);
    });
    return unsubscribe;
  }, []);

  const isAuthorizedAdmin =
    authState.authReady && isVerifiedAdminUser(authState.user);

  useEffect(() => {
    if (!isAuthorizedAdmin) {
      setAttempts([]);
      setLoadingLogs(false);
      setLogsError(null);
      return;
    }
    setLoadingLogs(true);
    setLogsError(null);
    const unsubscribe = subscribeAdminAttempts(
      (rows) => {
        setAttempts(rows);
        setLoadingLogs(false);
      },
      (errMessage) => {
        setLogsError(errMessage);
        setLoadingLogs(false);
      }
    );
    return unsubscribe;
  }, [isAuthorizedAdmin]);

  const handleGoogleLogin = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInAdminWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('Giriş penceresi kapatıldı. Tekrar deneyebilirsin.');
      } else if (msg.includes('unauthorized-domain')) {
        setAuthError(
          'Bu alan adı Firebase Authentication Yetkili Alan Adları listesinde tanımlı değil. Firebase Console üzerinden alan adını ekle.'
        );
      } else {
        setAuthError('Google ile yönetici girişi tamamlanamadı.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutAdmin();
    onNotify('Yönetici oturumu kapatıldı.');
  };

  const handleDeleteAttempt = async (attemptId: string) => {
    setDeletingId(attemptId);
    try {
      await deleteAdminAttempt(attemptId);
      setConfirmDeleteId(null);
      onNotify('Deneme kaydı silindi.');
    } catch {
      onNotify('Kayıt silinirken bir hata oluştu.');
    } finally {
      setDeletingId(null);
    }
  };

  const analytics = useMemo(() => {
    const tamRows = attempts.filter((a) => a.mode === 'tam');
    const sozelRows = attempts.filter((a) => a.mode === 'sozel');
    const sayisalRows = attempts.filter((a) => a.mode === 'sayisal');

    const uniqueNames = new Set(
      attempts.map((a) => a.studentName.trim().toLocaleLowerCase('tr-TR'))
    );

    const avgScore =
      tamRows.length > 0
        ? tamRows.reduce((acc, r) => acc + r.score, 0) / tamRows.length
        : 0;
    const maxScore =
      tamRows.length > 0 ? Math.max(...tamRows.map((r) => r.score)) : 0;
    const avgTamNet =
      tamRows.length > 0
        ? tamRows.reduce((acc, r) => acc + r.net, 0) / tamRows.length
        : 0;

    // Score distribution buckets (Tam LGS)
    const scoreBuckets = [
      { label: '100–249', min: 100, max: 249.99, count: 0 },
      { label: '250–349', min: 250, max: 349.99, count: 0 },
      { label: '350–424', min: 350, max: 424.99, count: 0 },
      { label: '425–500', min: 425, max: 500.01, count: 0 },
    ];
    for (const r of tamRows) {
      const bucket = scoreBuckets.find((b) => r.score >= b.min && r.score <= b.max);
      if (bucket) bucket.count += 1;
    }

    // Daily activity over the most recent 10 active days
    const dailyMap = new Map<
      string,
      { dayKey: string; count: number; tamCount: number; scoreSum: number }
    >();
    for (const row of attempts) {
      const key = formatDayKey(row.createdAtMs);
      const cur = dailyMap.get(key) || {
        dayKey: key,
        count: 0,
        tamCount: 0,
        scoreSum: 0,
      };
      cur.count += 1;
      if (row.mode === 'tam') {
        cur.tamCount += 1;
        cur.scoreSum += row.score;
      }
      dailyMap.set(key, cur);
    }
    const dailySeries = Array.from(dailyMap.values())
      .sort((a, b) => a.dayKey.localeCompare(b.dayKey))
      .slice(-10)
      .map((item) => ({
        ...item,
        avgScore: item.tamCount > 0 ? item.scoreSum / item.tamCount : 0,
      }));

    // Subject average net from Tam LGS (or fallback across sessions that tested each subject)
    const subjectAverages = SUBJECT_META.map((sub) => {
      const relevant = attempts.filter((row) => {
        if (row.mode === 'tam') return true;
        if (row.mode === 'sozel') {
          return sub.key === 'tr' || sub.key === 'ink' || sub.key === 'din' || sub.key === 'ing';
        }
        return sub.key === 'mat' || sub.key === 'fen';
      });
      const avgNet =
        relevant.length > 0
          ? relevant.reduce((sum, r) => sum + (r.subjects?.[sub.key]?.net || 0), 0) /
            relevant.length
          : 0;
      const pct = Math.max(0, Math.min(100, (avgNet / sub.maxQ) * 100));
      return {
        ...sub,
        avgNet,
        pct,
        sampleCount: relevant.length,
      };
    });

    // Per-student leaderboard / summary
    const studentMap = new Map<
      string,
      {
        displayName: string;
        totalLogs: number;
        tamCount: number;
        sessionCount: number;
        bestScore: number;
        scoreSum: number;
        lastAtMs: number;
      }
    >();
    for (const row of attempts) {
      const norm = row.studentName.trim().toLocaleLowerCase('tr-TR');
      const cur = studentMap.get(norm) || {
        displayName: row.studentName,
        totalLogs: 0,
        tamCount: 0,
        sessionCount: 0,
        bestScore: 0,
        scoreSum: 0,
        lastAtMs: 0,
      };
      cur.totalLogs += 1;
      if (row.mode === 'tam') {
        cur.tamCount += 1;
        cur.scoreSum += row.score;
        if (row.score > cur.bestScore) cur.bestScore = row.score;
      } else {
        cur.sessionCount += 1;
      }
      if (row.createdAtMs > cur.lastAtMs) {
        cur.lastAtMs = row.createdAtMs;
        cur.displayName = row.studentName;
      }
      studentMap.set(norm, cur);
    }
    const studentSummaries = Array.from(studentMap.values())
      .map((s) => ({
        ...s,
        avgScore: s.tamCount > 0 ? s.scoreSum / s.tamCount : 0,
      }))
      .sort((a, b) => b.lastAtMs - a.lastAtMs);

    return {
      totalCount: attempts.length,
      tamCount: tamRows.length,
      sozelCount: sozelRows.length,
      sayisalCount: sayisalRows.length,
      uniqueStudentCount: uniqueNames.size,
      avgScore,
      maxScore,
      avgTamNet,
      scoreBuckets,
      dailySeries,
      subjectAverages,
      studentSummaries,
    };
  }, [attempts]);

  const filteredAttempts = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return attempts.filter((row) => {
      if (modeFilter !== 'all' && row.mode !== modeFilter) return false;
      if (q && !row.studentName.toLocaleLowerCase('tr-TR').includes(q)) {
        return false;
      }
      return true;
    });
  }, [attempts, modeFilter, searchQuery]);

  const handleExportCsv = () => {
    if (filteredAttempts.length === 0) return;
    const headers = [
      'Tarih',
      'Kullanici Adi',
      'Tur',
      'Soru Sayisi',
      'Dogru',
      'Yanlis',
      'Bos',
      'Sozel Net',
      'Sayisal Net',
      'Toplam Net',
      'LGS Puani',
      'Sure (sn)',
    ];
    const escapeCsv = (val: string | number) => {
      const s = String(val);
      if (s.includes(',') || s.includes('"') || s.includes('\n')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };
    const lines = [
      headers.join(','),
      ...filteredAttempts.map((r) =>
        [
          formatDateTime(r.createdAtMs),
          r.studentName,
          MODE_LABELS[r.mode],
          r.totalQ,
          r.correct,
          r.wrong,
          r.blank,
          r.sozelNet.toFixed(2),
          r.sayisalNet.toFixed(2),
          r.net.toFixed(2),
          r.mode === 'tam' ? r.score.toFixed(2) : '-',
          r.durationSecs,
        ]
          .map(escapeCsv)
          .join(',')
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lgs-kocum-loglar-${formatDayKey(Date.now())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Loglar CSV olarak indirildi.');
  };

  // ---------------------------------------------------------------------------
  // AUTH GATE VIEWS
  // ---------------------------------------------------------------------------
  if (!authState.authReady) {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-8 text-center">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Oturum durumu kontrol ediliyor...
        </p>
      </div>
    );
  }

  if (!authState.user) {
    return (
      <div className="max-w-lg mx-auto rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Yönetici Paneli Girişi
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Tüm öğrencilerin deneme istatistiklerini ve loglarını görüntülemek için
              yetkili Google hesabınla giriş yap.
            </p>
          </div>
        </div>

        {authError && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs sm:text-sm text-rose-800 dark:text-rose-200">
            {authError}
          </div>
        )}

        <button
          type="button"
          disabled={signingIn}
          onClick={handleGoogleLogin}
          className="w-full h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
        >
          <LogIn className="w-4 h-4" />
          {signingIn ? 'Giriş Yapılıyor...' : 'Google ile Yönetici Girişi Yap'}
        </button>

        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Öğrenciler kendi cihazlarında yalnızca kendi denemelerini görür; bulut
          kayıtlarına yalnızca yetkili yönetici hesabı ({ADMIN_EMAIL}) erişebilir.
        </p>
      </div>
    );
  }

  if (!isAuthorizedAdmin) {
    return (
      <div className="max-w-lg mx-auto rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-4">
        <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          Yetkisiz Hesap
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          Şu an <strong className="font-semibold">{authState.user.email}</strong>{' '}
          hesabı ile oturum açık. Bu panel yalnızca yönetici hesabı ({ADMIN_EMAIL})
          için yetkilendirilmiştir.
        </p>
        <button
          type="button"
          onClick={handleSignOut}
          className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-2"
        >
          <LogOut className="w-4 h-4" />
          Çıkış Yap ve Farklı Hesap Seç
        </button>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // AUTHORIZED ADMIN DASHBOARD
  // ---------------------------------------------------------------------------
  const maxDailyCount = Math.max(
    1,
    ...analytics.dailySeries.map((item) => item.count)
  );
  const maxBucketCount = Math.max(
    1,
    ...analytics.scoreBuckets.map((b) => b.count)
  );

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700 dark:text-indigo-400">
            <ShieldCheck className="w-4 h-4" />
            <span>Yönetici Paneli · {authState.user.email}</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            Deneme Katılımı, İstatistikler ve Loglar
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Deneme Yap ekranından tamamlanan Sözel, Sayısal ve Tam LGS oturumlarının
            genel özeti.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={filteredAttempts.length === 0}
            onClick={handleExportCsv}
            className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            CSV İndir
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            Çıkış
          </button>
        </div>
      </div>

      {logsError && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs sm:text-sm text-rose-800 dark:text-rose-200">
          Veriler okunurken hata oluştu. Firestore kurallarını ve bağlantıyı kontrol
          et.
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
        <div className="p-4 sm:p-5">
          <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
            Toplam Kayıt
          </span>
          <strong className="mt-1 block text-2xl font-bold font-mono-num tabular-nums text-slate-900 dark:text-slate-100">
            {analytics.totalCount}
          </strong>
          <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
            {analytics.tamCount} Tam · {analytics.sozelCount} Sözel ·{' '}
            {analytics.sayisalCount} Sayısal
          </span>
        </div>

        <div className="p-4 sm:p-5">
          <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
            Katılan Kullanıcı
          </span>
          <strong className="mt-1 block text-2xl font-bold font-mono-num tabular-nums text-indigo-700 dark:text-indigo-400">
            {analytics.uniqueStudentCount}
          </strong>
          <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
            Farklı kullanıcı adı
          </span>
        </div>

        <div className="p-4 sm:p-5">
          <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
            Ortalama LGS Puanı
          </span>
          <strong className="mt-1 block text-2xl font-bold font-mono-num tabular-nums text-emerald-600 dark:text-emerald-400">
            {analytics.tamCount > 0 ? analytics.avgScore.toFixed(2) : '—'}
          </strong>
          <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
            Tam LGS (500 üzerinden)
          </span>
        </div>

        <div className="p-4 sm:p-5">
          <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
            En Yüksek Puan
          </span>
          <strong className="mt-1 block text-2xl font-bold font-mono-num tabular-nums text-slate-900 dark:text-slate-100">
            {analytics.tamCount > 0 ? analytics.maxScore.toFixed(2) : '—'}
          </strong>
          <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
            Tam LGS rekoru
          </span>
        </div>

        <div className="p-4 sm:p-5 col-span-2 lg:col-span-1">
          <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
            Ortalama Toplam Net
          </span>
          <strong className="mt-1 block text-2xl font-bold font-mono-num tabular-nums text-slate-900 dark:text-slate-100">
            {analytics.tamCount > 0 ? `${analytics.avgTamNet.toFixed(2)} / 90` : '—'}
          </strong>
          <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
            Tam deneme ortalaması
          </span>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Daily Activity Bar Chart */}
        <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                Günlük Deneme Katılımı
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Son aktif günlere göre oturum sayısı ve günlük ortalama puan
              </p>
            </div>
          </div>

          {analytics.dailySeries.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              Henüz kayıtlı deneme hareketi yok.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-44 flex items-end gap-2 sm:gap-3 pt-4 pb-1 px-2 border-b border-slate-200 dark:border-slate-800">
                {analytics.dailySeries.map((day) => {
                  const barHeightPct = Math.max(10, (day.count / maxDailyCount) * 100);
                  return (
                    <div
                      key={day.dayKey}
                      className="flex-1 min-w-0 flex flex-col items-center justify-end h-full gap-1.5"
                    >
                      <span className="text-[11px] font-mono-num font-semibold text-slate-700 dark:text-slate-300">
                        {day.count}
                      </span>
                      <div className="w-full max-w-[38px] flex-1 flex items-end">
                        <div
                          style={{ height: `${barHeightPct}%` }}
                          title={`${formatShortDay(day.dayKey)}: ${day.count} kayıt${
                            day.avgScore > 0 ? ` · Ort: ${day.avgScore.toFixed(1)}` : ''
                          }`}
                          className="w-full rounded-t-md bg-indigo-600 dark:bg-indigo-500 transition-all"
                        />
                      </div>
                      <span className="text-[10px] sm:text-[11px] font-mono-num text-slate-500 dark:text-slate-400 truncate">
                        {formatShortDay(day.dayKey)}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                {analytics.dailySeries
                  .filter((d) => d.avgScore > 0)
                  .slice(-4)
                  .map((d) => (
                    <span key={d.dayKey} className="font-mono-num">
                      {formatShortDay(d.dayKey)} Ort: {d.avgScore.toFixed(1)}
                    </span>
                  ))}
              </div>
            </div>
          )}
        </div>

        {/* Subject Averages + Score Distribution */}
        <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              Ders Bazlı Ortalama Netler & Puan Dağılımı
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Tüm deneme oturumlarından ders ortalamaları ve puan aralıkları
            </p>
          </div>

          <div className="space-y-2.5">
            {analytics.subjectAverages.map((sub) => (
              <div key={sub.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {sub.label}
                  </span>
                  <span className="font-mono-num tabular-nums text-slate-600 dark:text-slate-300">
                    {sub.sampleCount > 0
                      ? `${sub.avgNet.toFixed(2)} / ${sub.maxQ} Net`
                      : `0.00 / ${sub.maxQ}`}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    style={{ width: `${sub.pct}%` }}
                    className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500 transition-all"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Tam LGS Puan Dağılımı
            </div>
            <div className="grid grid-cols-4 gap-2">
              {analytics.scoreBuckets.map((b) => (
                <div
                  key={b.label}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-2.5 text-center"
                >
                  <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                    {b.label}
                  </div>
                  <div className="text-base font-bold font-mono-num tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {b.count}
                  </div>
                  <div className="mt-1.5 h-1 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      style={{ width: `${(b.count / maxBucketCount) * 100}%` }}
                      className="h-full bg-indigo-600 dark:bg-indigo-400"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Per-Student Summary Table */}
      <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              Kullanıcı Bazlı Özet ({analytics.studentSummaries.length})
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Filtrelemek için bir kullanıcı adına tıkla
          </span>
        </div>

        {analytics.studentSummaries.length === 0 ? (
          <div className="p-6 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {loadingLogs ? 'Yükleniyor...' : 'Henüz kullanıcı kaydı bulunmuyor.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-xs">
                  <th className="py-2.5 px-4 font-semibold">Kullanıcı Adı</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Tam LGS</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Tekil Oturum</th>
                  <th className="py-2.5 px-4 font-semibold text-right">En Yüksek Puan</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Ortalama Puan</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Son Aktivite</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {analytics.studentSummaries.map((stu) => (
                  <tr
                    key={stu.displayName}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-900/40"
                  >
                    <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                      <button
                        type="button"
                        onClick={() => setSearchQuery(stu.displayName)}
                        className="text-indigo-700 dark:text-indigo-300 hover:underline text-left"
                      >
                        {stu.displayName}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num tabular-nums">
                      {stu.tamCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num tabular-nums">
                      {stu.sessionCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                      {stu.tamCount > 0 ? stu.bestScore.toFixed(2) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num tabular-nums">
                      {stu.tamCount > 0 ? stu.avgScore.toFixed(2) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num tabular-nums text-xs text-slate-500 dark:text-slate-400">
                      {formatDateTime(stu.lastAtMs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detailed Logs Table */}
      <div className="rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
            Detaylı Deneme Logları ({filteredAttempts.length})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Kullanıcı adı ara..."
                className="h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 p-0.5 text-xs">
              {(
                [
                  { id: 'all', label: 'Tümü' },
                  { id: 'tam', label: 'Tam LGS' },
                  { id: 'sozel', label: 'Sözel' },
                  { id: 'sayisal', label: 'Sayısal' },
                ] as const
              ).map((tab) => {
                const active = modeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setModeFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Temizle
              </button>
            )}
          </div>
        </div>

        {loadingLogs ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Deneme logları yükleniyor...
          </div>
        ) : filteredAttempts.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Seçili filtrelere uygun kayıt bulunamadı.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-xs">
                  <th className="py-2.5 px-4 font-semibold">Tarih</th>
                  <th className="py-2.5 px-4 font-semibold">Kullanıcı</th>
                  <th className="py-2.5 px-4 font-semibold">Oturum</th>
                  <th className="py-2.5 px-4 font-semibold text-right">D / Y / B</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Sözel Net</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Sayısal Net</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Toplam Net</th>
                  <th className="py-2.5 px-4 font-semibold text-right">LGS Puanı</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Süre</th>
                  <th className="py-2.5 px-4 font-semibold text-right">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredAttempts.map((row) => {
                  const expanded = expandedId === row.id;
                  const confirming = confirmDeleteId === row.id;
                  return (
                    <Fragment key={row.id}>
                      <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                        <td className="py-3 px-4 font-mono-num tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatDateTime(row.createdAtMs)}
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                          {row.studentName}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-xs font-semibold">
                          <span
                            className={
                              row.mode === 'tam'
                                ? 'text-indigo-700 dark:text-indigo-300'
                                : row.mode === 'sozel'
                                  ? 'text-sky-700 dark:text-sky-300'
                                  : 'text-emerald-700 dark:text-emerald-300'
                            }
                          >
                            {MODE_LABELS[row.mode]}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num tabular-nums whitespace-nowrap text-xs">
                          {row.correct} / {row.wrong} / {row.blank}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num tabular-nums">
                          {row.mode === 'sayisal' ? '—' : row.sozelNet.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num tabular-nums">
                          {row.mode === 'sozel' ? '—' : row.sayisalNet.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num tabular-nums font-semibold">
                          {row.net.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num tabular-nums font-bold text-indigo-700 dark:text-indigo-300">
                          {row.mode === 'tam' ? row.score.toFixed(2) : '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatDuration(row.durationSecs)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedId(expanded ? null : row.id)
                              }
                              className="h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                            >
                              Detay
                              {expanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>

                            {confirming ? (
                              <>
                                <button
                                  type="button"
                                  disabled={deletingId === row.id}
                                  onClick={() => handleDeleteAttempt(row.id)}
                                  className="h-7 px-2 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                                >
                                  Onayla
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300"
                                >
                                  İptal
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(row.id)}
                                aria-label="Kaydı sil"
                                className="h-7 w-7 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 inline-flex items-center justify-center"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {expanded && (
                        <tr className="bg-slate-50/70 dark:bg-slate-900/50">
                          <td colSpan={10} className="px-4 py-3">
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                              {SUBJECT_META.map((sub) => {
                                const stat = row.subjects?.[sub.key] || {
                                  d: 0,
                                  y: 0,
                                  net: 0,
                                };
                                return (
                                  <div
                                    key={sub.key}
                                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C2E] px-3 py-2 text-xs"
                                  >
                                    <div className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                                      {sub.label}
                                    </div>
                                    <div className="mt-1 font-mono-num tabular-nums text-slate-600 dark:text-slate-300">
                                      {stat.d} D · {stat.y} Y ·{' '}
                                      <strong className="text-slate-900 dark:text-slate-100">
                                        {stat.net.toFixed(2)} Net
                                      </strong>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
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
