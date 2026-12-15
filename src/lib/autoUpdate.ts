import { registerSW } from 'virtual:pwa-register';

const VERSION_STORAGE_KEY = 'lgs_reloaded_version';
const CHECK_INTERVAL_MS = 60_000;
const MIN_CHECK_GAP_MS = 15_000;

let initialized = false;
let isDeferred = false;
let pendingReloadVersion: string | null = null;
let pendingSwReload = false;
let isRefreshing = false;
let lastCheckAt = 0;
let swRegistration: ServiceWorkerRegistration | undefined;
let swScriptUrl = '';
let notifyCallback: ((message: string) => void) | null = null;

function isReloadAttempted(version: string): boolean {
  try {
    return sessionStorage.getItem(VERSION_STORAGE_KEY) === version;
  } catch {
    return false;
  }
}

function markReloadAttempted(version: string): void {
  try {
    sessionStorage.setItem(VERSION_STORAGE_KEY, version);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

async function performHardRefresh(targetVersion?: string): Promise<void> {
  if (isRefreshing) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (targetVersion && isReloadAttempted(targetVersion)) return;

  isRefreshing = true;

  if (targetVersion) {
    markReloadAttempted(targetVersion);
  }

  try {
    notifyCallback?.('Uygulama en güncel sürüme yenileniyor...');
  } catch {
    // Ignore notification errors
  }

  try {
    if ('caches' in window) {
      const cacheNames = await window.caches.keys();
      await Promise.all(cacheNames.map((name) => window.caches.delete(name)));
    }
  } catch {
    // Ignore Cache API errors
  }

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister()));
    }
  } catch {
    // Ignore Service Worker unregister errors
  }

  try {
    const res = await fetch(window.location.href, {
      cache: 'reload',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
    if (!res.ok) {
      isRefreshing = false;
      return;
    }
  } catch {
    isRefreshing = false;
    return;
  }

  window.location.reload();
}

function triggerSwReload(): void {
  if (isRefreshing) return;
  if (isDeferred) {
    pendingSwReload = true;
    return;
  }
  isRefreshing = true;
  window.location.reload();
}

async function checkRemoteVersion(): Promise<void> {
  if (isRefreshing) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  try {
    const base = import.meta.env.BASE_URL || '/';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    const url = `${normalizedBase}version.json?t=${Date.now()}`;

    const res = await fetch(url, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });

    if (!res.ok) return;

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return;

    const data = (await res.json()) as { version?: unknown };
    const remoteVersion = typeof data?.version === 'string' ? data.version : '';

    if (!remoteVersion || remoteVersion === __APP_BUILD_ID__) {
      return;
    }

    if (isReloadAttempted(remoteVersion)) {
      return;
    }

    if (isDeferred) {
      pendingReloadVersion = remoteVersion;
      return;
    }

    await performHardRefresh(remoteVersion);
  } catch {
    // Offline or transient network error — keep running with cached bundle
  }
}

async function checkServiceWorkerUpdate(): Promise<void> {
  if (!swRegistration) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  try {
    if (swScriptUrl) {
      await fetch(swScriptUrl, {
        cache: 'no-store',
        headers: { 'Service-Worker': 'script' },
      });
    }
    await swRegistration.update();
  } catch {
    // Ignore transient SW update errors
  }
}

export async function checkForAppUpdates(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastCheckAt < MIN_CHECK_GAP_MS) {
    return;
  }
  lastCheckAt = now;

  await Promise.allSettled([checkRemoteVersion(), checkServiceWorkerUpdate()]);
}

export function setAutoUpdateNotifier(cb: ((message: string) => void) | null): void {
  notifyCallback = cb;
}

export function setAutoUpdateDeferred(deferred: boolean): void {
  isDeferred = deferred;
  if (!deferred) {
    if (pendingReloadVersion) {
      const target = pendingReloadVersion;
      pendingReloadVersion = null;
      void performHardRefresh(target);
      return;
    }
    if (pendingSwReload) {
      pendingSwReload = false;
      triggerSwReload();
    }
  }
}

export function initAutoUpdate(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const hadController =
    'serviceWorker' in navigator && Boolean(navigator.serviceWorker.controller);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return;
      triggerSwReload();
    });
  }

  registerSW({
    immediate: true,
    onNeedReload() {
      triggerSwReload();
    },
    onRegisteredSW(url, registration) {
      swScriptUrl = url;
      swRegistration = registration;
      void checkForAppUpdates(true);
    },
  });

  const handleVisibilityOrFocus = () => {
    if (document.visibilityState === 'visible') {
      void checkForAppUpdates(false);
    }
  };

  const handleOnline = () => {
    void checkForAppUpdates(true);
  };

  window.addEventListener('focus', handleVisibilityOrFocus);
  document.addEventListener('visibilitychange', handleVisibilityOrFocus);
  window.addEventListener('online', handleOnline);

  window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void checkForAppUpdates(false);
    }
  }, CHECK_INTERVAL_MS);

  void checkForAppUpdates(true);
}
