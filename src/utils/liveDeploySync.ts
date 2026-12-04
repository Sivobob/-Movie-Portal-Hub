const CHECK_INTERVAL_MS = 30_000;
let started = false;
let lastCheckedAt = 0;
let reloadTriggered = false;

function getCurrentModuleScriptPath(): string {
  if (typeof document === 'undefined') return '';
  const scripts = Array.from(document.querySelectorAll('script[type="module"][src]'));
  for (const s of scripts) {
    const src = s.getAttribute('src') || '';
    if (src.includes('/assets/')) {
      return src.split('?')[0];
    }
  }
  return '';
}

function extractModuleScriptPathFromHtml(html: string): string {
  if (!html) return '';
  const match = html.match(/<script[^>]+type=["']module["'][^>]+src=["']([^"']*\/assets\/[^"']+\.js(?:\?[^"']*)?)["']/i)
    || html.match(/src=["']([^"']*\/assets\/index-[^"']+\.js(?:\?[^"']*)?)["']/i);
  return match?.[1] ? match[1].split('?')[0] : '';
}

async function clearStaleWebCaches(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
    }
  } catch {}
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
    }
  } catch {}
}

async function checkForNewLiveDeployment(force = false): Promise<void> {
  if (typeof window === 'undefined' || reloadTriggered) return;

  const { protocol, hostname } = window.location;
  if (protocol !== 'https:' || /^(localhost|127\.0\.0\.1)$/i.test(hostname)) {
    return;
  }

  const currentScript = getCurrentModuleScriptPath();
  if (!currentScript) return;

  const now = Date.now();
  if (!force && now - lastCheckedAt < CHECK_INTERVAL_MS) return;
  lastCheckedAt = now;

  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 4500) : null;
    const res = await fetch(`/?_live_check=${now}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
      ...(controller ? { signal: controller.signal } : {}),
    }).finally(() => {
      if (timer) clearTimeout(timer);
    });

    if (!res.ok) return;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('text/html')) return;

    const html = await res.text();
    const latestScript = extractModuleScriptPathFromHtml(html);
    if (!latestScript || latestScript === currentScript) {
      return;
    }

    reloadTriggered = true;
    await clearStaleWebCaches();
    window.location.reload();
  } catch {
    // Silent network failure; retry on next resume/focus
  }
}

export function startLiveDeploySync(): () => void {
  if (typeof window === 'undefined' || started) {
    return () => {};
  }
  started = true;

  const onVisibilityOrFocus = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    checkForNewLiveDeployment(false).catch(() => {});
  };

  const onResumeSync = () => {
    checkForNewLiveDeployment(true).catch(() => {});
  };

  const initialTimer = window.setTimeout(() => {
    checkForNewLiveDeployment(true).catch(() => {});
  }, 4000);

  window.addEventListener('focus', onVisibilityOrFocus);
  document.addEventListener('visibilitychange', onVisibilityOrFocus);
  window.addEventListener('movie_portal_resume_sync', onResumeSync);

  return () => {
    started = false;
    window.clearTimeout(initialTimer);
    window.removeEventListener('focus', onVisibilityOrFocus);
    document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    window.removeEventListener('movie_portal_resume_sync', onResumeSync);
  };
}
