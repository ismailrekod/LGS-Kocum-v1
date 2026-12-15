import { useEffect, useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => {
          void install();
        }}
        title="Uygulamayı Yükle"
        aria-label="Uygulamayı Yükle"
        className="h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-4 h-4" />
        <span className="hidden xl:inline">Yükle</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Ana Ekrana Ekle"
          aria-label="Ana Ekrana Ekle"
          className="h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-xs font-semibold text-indigo-700 dark:text-indigo-300 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <Smartphone className="w-4 h-4" />
          <span className="hidden xl:inline">Ana Ekrana Ekle</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  iPhone / iPad Ana Ekrana Ekleme
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Kapat"
                  className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-sm text-slate-600 dark:text-slate-300 space-y-2 list-decimal list-inside">
                <li>
                  Safari alt/üst çubuğundaki{' '}
                  <strong className="inline-flex items-center gap-1 text-slate-900 dark:text-slate-100">
                    <Share className="w-3.5 h-3.5" /> Paylaş
                  </strong>{' '}
                  simgesine dokun.
                </li>
                <li>
                  Listede aşağı kaydırıp{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    Ana Ekrana Ekle
                  </strong>{' '}
                  seçeneğine dokun.
                </li>
                <li>
                  Sağ üstten{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    Ekle
                  </strong>{' '}
                  diyerek tam ekran uygulama gibi aç.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
              >
                Anladım
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineBanner() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold shadow-lg inline-flex items-center gap-2">
      <WifiOff className="w-3.5 h-3.5" />
      <span>Çevrimdışı Mod · Önbellekteki veriler kullanılıyor</span>
    </div>
  );
}
