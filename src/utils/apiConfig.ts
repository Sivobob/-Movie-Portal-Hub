export const CLOUD_RUN_BACKEND_URL = 'https://ais-pre-sn6caoksdywrreidv7mlky-835315626292.asia-northeast1.run.app';
export const LIVE_BACKEND_URL = 'https://ais-dev-sn6caoksdywrreidv7mlky-835315626292.asia-northeast1.run.app';
export const PRE_BACKEND_URL = 'https://ais-pre-sn6caoksdywrreidv7mlky-835315626292.asia-northeast1.run.app';
export const LEGACY_BACKEND_URLS = [
  'https://ais-pre-4n6f3rwprixwgrrojpy5vw-560942295760.asia-northeast1.run.app',
  'https://ais-dev-4n6f3rwprixwgrrojpy5vw-560942295760.asia-northeast1.run.app',
  'https://ais-pre-gg6wpn6h5ft5rvviorewqu-828533060153.asia-northeast1.run.app',
  'https://ais-dev-gg6wpn6h5ft5rvviorewqu-828533060153.asia-northeast1.run.app',
  'https://ais-pre-v5uj5rxvcqhxjfo7x5ccyr-835315626292.asia-northeast1.run.app',
  'https://ais-pre-6ejzhiqpwvhbnrmdodefzr-997472249123.asia-east1.run.app',
];
export const APP_VERSION = 'v3.5.367';

const ENV_BACKEND_URL = (
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL) ||
  ''
)
  .toString()
  .trim()
  .replace(/\/+$/, '');

let resolvedNativeBackendUrl: string | null = null;
let resolvedRemoteApiUrl: string | null = null;
let resolvedRemoteTranscodeUrl: string | null = null;
let lastProbeTimestamp = 0;
let inflightProbePromise: Promise<string | null> | null = null;
let bridgeReadyPromise: Promise<void> | null = null;
const PROBE_CACHE_TTL_MS = 45 * 1000;

function isNativeAppRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as any;
  if (w.AndroidPlayerBridge || w.AndroidStreamBridge) return true;
  const cap = w.Capacitor;
  return Boolean(cap && typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() : cap?.isNativePlatform);
}

function isLoadedOnRemoteLiveWebOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const { protocol, hostname } = window.location;
    return protocol === 'https:' && !/^(localhost|127\.0\.0\.1)$/i.test(hostname);
  } catch {
    return false;
  }
}

/**
 * Only these paths are served by the Android in-app localhost HTTP bridge (`LocalStreamServer.java`).
 * Catalog (`/api/movies/catalog`), live SSE (`/api/telegram/live-events`), metadata, posters, and updates
 * MUST ALWAYS resolve against a real remote backend origin—never `127.0.0.1`!
 */
export function isLocalStreamBridgeSupportedPath(path: string): boolean {
  const clean = (path.startsWith('/') ? path : `/${path}`).toLowerCase();
  return (
    clean.startsWith('/api/stream') ||
    clean.startsWith('/api/telegram/stream') ||
    clean.startsWith('/__bridge/') ||
    clean === '/api/health' ||
    clean.startsWith('/api/health?')
  );
}

export function getNativeSavedBackendUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const bridge = (window as any).AndroidPlayerBridge;
    if (bridge && typeof bridge.getSavedBackendBaseUrl === 'function') {
      const url = String(bridge.getSavedBackendBaseUrl() || '').trim().replace(/\/+$/, '');
      if (/^https?:\/\//i.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(url)) {
        return url;
      }
    }
  } catch {}
  return '';
}

export function getNativeLocalBridgeUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const bridge = (window as any).AndroidStreamBridge;
    if (bridge && typeof bridge.getLocalBaseUrl === 'function') {
      const url = String(bridge.getLocalBaseUrl() || '').trim().replace(/\/+$/, '');
      if (url.startsWith('http://127.0.0.1:')) {
        return url;
      }
    }
  } catch {}
  return '';
}

export function isUsingLocalNativeBridge(): boolean {
  const base = getApiBaseUrl();
  return /^https?:\/\/127\.0\.0\.1:\d+/i.test(base);
}

export function hasRemoteTranscodeBackend(): boolean {
  if (!isNativeAppRuntime()) return true;
  return Boolean(resolvedRemoteTranscodeUrl);
}

export function getRemoteTranscodeBackendUrl(): string {
  if (!isNativeAppRuntime()) return '';
  return resolvedRemoteTranscodeUrl || '';
}

export function getRemoteApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const customServer = localStorage.getItem('movie_portal_backend_url');
    if (customServer && customServer.trim() && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(customServer.trim())) {
      return customServer.trim().replace(/\/+$/, '');
    }
  } catch {}

  if (!isNativeAppRuntime()) {
    return ENV_BACKEND_URL || '';
  }

  if (isLoadedOnRemoteLiveWebOrigin()) {
    return (
      resolvedRemoteApiUrl ||
      resolvedRemoteTranscodeUrl ||
      (window.location?.origin ? window.location.origin.replace(/\/+$/, '') : '') ||
      PRE_BACKEND_URL
    );
  }

  return (
    resolvedRemoteApiUrl ||
    resolvedRemoteTranscodeUrl ||
    getNativeSavedBackendUrl() ||
    ENV_BACKEND_URL ||
    PRE_BACKEND_URL
  );
}

export function getRemoteCatalogCandidateUrls(): string[] {
  if (typeof window === 'undefined') return [];
  let custom = '';
  try {
    custom = (localStorage.getItem('movie_portal_backend_url') || '').trim().replace(/\/+$/, '');
  } catch {}
  const currentOrigin = isLoadedOnRemoteLiveWebOrigin()
    ? window.location.origin.replace(/\/+$/, '')
    : '';
  const nativeSaved = getNativeSavedBackendUrl();

  return Array.from(
    new Set(
      [
        custom,
        resolvedRemoteApiUrl || '',
        resolvedRemoteTranscodeUrl || '',
        nativeSaved,
        currentOrigin,
        ENV_BACKEND_URL,
        PRE_BACKEND_URL,
        LIVE_BACKEND_URL,
        CLOUD_RUN_BACKEND_URL,
        ...LEGACY_BACKEND_URLS,
      ]
        .map((u) => String(u || '').trim().replace(/\/+$/, ''))
        .filter((u) => /^https?:\/\//i.test(u) && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(u))
    )
  );
}

export function forceUseLocalNativeBridge(): string {
  const localUrl = getNativeLocalBridgeUrl();
  if (localUrl) {
    resolvedNativeBackendUrl = localUrl;
    lastProbeTimestamp = Date.now();
  }
  return localUrl;
}

export function abortLocalBridgeStreams(): void {
  if (typeof window === 'undefined') return;
  try {
    (window as any).AndroidStreamBridge?.abortAllStreams?.();
  } catch {}
  try {
    (window as any).__tgStreamBridge?.abortAll?.();
  } catch {}
}

export async function ensureAndroidStreamBridge(): Promise<string> {
  if (typeof window === 'undefined' || !isNativeAppRuntime()) return '';
  const localUrl = getNativeLocalBridgeUrl();
  if (!localUrl) return '';

  if (!bridgeReadyPromise) {
    bridgeReadyPromise = import('./browserTelegramStream')
      .then((mod) => {
        mod.installAndroidStreamBridge(localUrl);
      })
      .catch((err) => {
        bridgeReadyPromise = null;
        console.warn('[AndroidBridge] Initialization warning:', err);
      });
  }
  await bridgeReadyPromise;
  return localUrl;
}

/**
 * Returns the base URL for API requests.
 * - Browser sessions (Chrome on AI Studio, Render, Cloud Run, localhost web): use relative `/api/...` paths.
 * - Native Android APK (Capacitor https://localhost): resolve live public backend URL,
 *   or built-in localhost Telegram streaming bridge for stream endpoints if no public transcode backend is reachable.
 */
export function getApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';

  // 1. User or runtime override (only if explicitly configured)
  try {
    const customServer = localStorage.getItem('movie_portal_backend_url');
    if (customServer && customServer.trim()) {
      return customServer.trim().replace(/\/+$/, '');
    }
  } catch {}

  // 2. Regular web browser: use VITE_API_BASE_URL when configured (e.g. Cloudflare Pages), otherwise relative paths
  if (!isNativeAppRuntime()) {
    return ENV_BACKEND_URL || '';
  }

  // 3. For Native APK loaded on a live HTTPS server: use same-origin unless another remote transcode server was resolved
  if (isLoadedOnRemoteLiveWebOrigin()) {
    return (
      resolvedRemoteTranscodeUrl ||
      resolvedRemoteApiUrl ||
      resolvedNativeBackendUrl ||
      (typeof window !== 'undefined' && window.location?.origin ? window.location.origin.replace(/\/+$/, '') : '') ||
      ''
    );
  }

  // 4. For Native APK loaded from bundled localhost: prefer healthy public backend, else local bridge for streams
  const localBridge = getNativeLocalBridgeUrl();
  return (
    resolvedRemoteTranscodeUrl ||
    localBridge ||
    resolvedRemoteApiUrl ||
    resolvedNativeBackendUrl ||
    getNativeSavedBackendUrl() ||
    ENV_BACKEND_URL ||
    ''
  );
}

interface HealthCheckResult {
  ok: boolean;
  transcodeSupported: boolean;
  telegramConfigured: boolean;
}

async function checkBackendHealth(baseUrl: string, timeoutMs = 3800): Promise<HealthCheckResult> {
  const target = baseUrl.replace(/\/+$/, '');
  if (!target) return { ok: false, transcodeSupported: false, telegramConfigured: false };
  const healthUrl = `${target}/api/health`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(healthUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.redirected && /aistudio\.google\.com|__cookie_check|accounts\.google/i.test(res.url)) {
      return { ok: false, transcodeSupported: false, telegramConfigured: false };
    }

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !ct.includes('application/json')) {
      return { ok: false, transcodeSupported: false, telegramConfigured: false };
    }

    const data = await res.json().catch(() => null);
    if (!data || data.status !== 'ok') {
      return { ok: false, transcodeSupported: false, telegramConfigured: false };
    }
    const telegramConfigured = data.telegramConfigured !== false;
    const transcodeSupported =
      data.transcodeSupported === true ||
      (data.ffmpegAvailable === true && data.ffprobeAvailable === true && telegramConfigured);
    return { ok: true, transcodeSupported, telegramConfigured };
  } catch {
    return { ok: false, transcodeSupported: false, telegramConfigured: false };
  }
}

async function fetchFirestoreConfiguredBackendUrls(): Promise<string[]> {
  try {
    const [{ doc, getDocFromServer, getDoc }, { db }] = await Promise.all([
      import('firebase/firestore'),
      import('../firebase'),
    ]);
    const readDocUrls = async (colName: string): Promise<string[]> => {
      try {
        const ref = doc(db, colName, 'backend');
        const snap = await getDocFromServer(ref).catch(() => getDoc(ref));
        if (!snap || !snap.exists()) return [];
        const d: any = snap.data() || {};
        return [d.backendUrl, d.liveAppUrl, d.webAppUrl, d.apiBaseUrl, d.frontendUrl, d.url]
          .map((v) => String(v || '').trim().replace(/\/+$/, ''))
          .filter((v) => /^https?:\/\//i.test(v) && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(v));
      } catch {
        return [];
      }
    };

    const controllerTimeout = new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 2200));
    const readAll = Promise.all([readDocUrls('app_config'), readDocUrls('admins')])
      .then(([pubUrls, adminUrls]) => Array.from(new Set([...pubUrls, ...adminUrls])))
      .catch(() => [] as string[]);
    return await Promise.race([readAll, controllerTimeout]);
  } catch {
    return [];
  }
}

async function fetchGitHubLiveAppUrl(): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(
      `https://raw.githubusercontent.com/Sivobob/-Movie-Portal-Hub/main/public/version.json?t=${Date.now()}`,
      { cache: 'no-store', signal: controller.signal }
    ).finally(() => clearTimeout(timer));
    if (!res.ok) return '';
    const data = await res.json().catch(() => null);
    const url = String(data?.liveAppUrl || data?.webAppUrl || '').trim().replace(/\/+$/, '');
    return /^https?:\/\//i.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(url) ? url : '';
  } catch {
    return '';
  }
}

export async function probeWorkingBackendUrl(force = false): Promise<string | null> {
  const bridgeInitPromise = ensureAndroidStreamBridge().catch(() => '');

  if (
    !force &&
    (resolvedRemoteApiUrl || resolvedNativeBackendUrl) &&
    Date.now() - lastProbeTimestamp < PROBE_CACHE_TTL_MS
  ) {
    await bridgeInitPromise;
    return resolvedRemoteApiUrl || resolvedNativeBackendUrl;
  }

  if (!force && inflightProbePromise) {
    return inflightProbePromise;
  }

  inflightProbePromise = (async () => {
    let custom = '';
    try {
      custom = (localStorage.getItem('movie_portal_backend_url') || '').trim().replace(/\/+$/, '');
    } catch {}

    const currentOrigin = isLoadedOnRemoteLiveWebOrigin()
      ? window.location.origin.replace(/\/+$/, '')
      : '';
    const nativeSaved = getNativeSavedBackendUrl();

    const staticCandidates = Array.from(
      new Set(
        [
          custom,
          nativeSaved,
          currentOrigin,
          ENV_BACKEND_URL,
          PRE_BACKEND_URL,
          LIVE_BACKEND_URL,
          CLOUD_RUN_BACKEND_URL,
          ...LEGACY_BACKEND_URLS,
        ].filter(Boolean)
      )
    );

    const checkResults = new Map<string, HealthCheckResult & { candidate: string }>();
    const probeCandidate = async (candidate: string) => {
      const res = await checkBackendHealth(candidate, 3200);
      const entry = { candidate, ...res };
      checkResults.set(candidate, entry);
      return entry;
    };

    // Race static health checks in parallel WITH Firestore app_config/backend & GitHub version.json lookup
    const dynamicPromises = [
      fetchFirestoreConfiguredBackendUrls().then(async (fsUrls) => {
        const results = await Promise.all(
          fsUrls
            .filter((u) => u && !checkResults.has(u))
            .map((u) => probeCandidate(u))
        );
        return results.find((r) => r.ok) || results[0] || null;
      }),
      fetchGitHubLiveAppUrl().then(async (ghUrl) => {
        if (ghUrl && !checkResults.has(ghUrl)) {
          return probeCandidate(ghUrl);
        }
        return null;
      }),
    ];

    const staticPromises = staticCandidates.map((c) => probeCandidate(c));

    // Return immediately as soon as the first fullHealthy (FFmpeg + Telegram) remote backend responds
    const firstHealthy = await Promise.any(
      [...staticPromises, ...dynamicPromises].map((p) =>
        p.then((res) => {
          if (res && res.ok && res.transcodeSupported && res.telegramConfigured) {
            return res;
          }
          throw new Error('not_full_healthy');
        })
      )
    ).catch(() => null);

    if (firstHealthy) {
      resolvedNativeBackendUrl = firstHealthy.candidate;
      resolvedRemoteApiUrl = firstHealthy.candidate;
      resolvedRemoteTranscodeUrl = firstHealthy.candidate;
      lastProbeTimestamp = Date.now();
      try {
        (window as any).AndroidPlayerBridge?.setBackendBaseUrl?.(firstHealthy.candidate);
      } catch {}
      console.info('[MovieHub Sync Diag] Resolved full-healthy remote backend:', firstHealthy.candidate);
      await bridgeInitPromise;
      return firstHealthy.candidate;
    }

    await Promise.allSettled([...staticPromises, ...dynamicPromises]);
    const checks = Array.from(checkResults.values());
    const fullHealthy = checks.find((c) => c.ok && c.transcodeSupported && c.telegramConfigured);
    if (fullHealthy) {
      resolvedNativeBackendUrl = fullHealthy.candidate;
      resolvedRemoteApiUrl = fullHealthy.candidate;
      resolvedRemoteTranscodeUrl = fullHealthy.candidate;
      lastProbeTimestamp = Date.now();
      try {
        (window as any).AndroidPlayerBridge?.setBackendBaseUrl?.(fullHealthy.candidate);
      } catch {}
      console.info('[MovieHub Sync Diag] Resolved remote backend (settled):', fullHealthy.candidate);
      await bridgeInitPromise;
      return fullHealthy.candidate;
    }

    // Even if FFmpeg transcode is unavailable on the remote host, keep the healthy remote API URL
    // for catalog (/api/movies/catalog), live SSE, metadata, posters, and updates!
    const healthyRemoteApi = checks.find((c) => c.ok);
    if (healthyRemoteApi) {
      resolvedRemoteApiUrl = healthyRemoteApi.candidate;
      try {
        (window as any).AndroidPlayerBridge?.setBackendBaseUrl?.(healthyRemoteApi.candidate);
      } catch {}
      console.info('[MovieHub Sync Diag] Resolved remote catalog/API backend:', healthyRemoteApi.candidate);
    }

    resolvedRemoteTranscodeUrl = null;

    // On native Android APK: use built-in in-app localhost streaming bridge for streams when no remote transcode server exists
    const localBridgeUrl = await bridgeInitPromise;
    if (localBridgeUrl) {
      resolvedNativeBackendUrl = localBridgeUrl;
      lastProbeTimestamp = Date.now();
      return healthyRemoteApi?.candidate || localBridgeUrl;
    }

    if (healthyRemoteApi) {
      resolvedNativeBackendUrl = healthyRemoteApi.candidate;
      lastProbeTimestamp = Date.now();
      return healthyRemoteApi.candidate;
    }

    console.warn('[MovieHub Sync Diag] No live remote backend responded to /api/health', {
      probed: checks.map((c) => ({ url: c.candidate, ok: c.ok })),
    });
    return null;
  })().finally(() => {
    inflightProbePromise = null;
  });

  return inflightProbePromise;
}

export function buildApiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (isNativeAppRuntime() && !isLocalStreamBridgeSupportedPath(cleanPath)) {
    const remoteBase = getRemoteApiBaseUrl();
    return remoteBase ? `${remoteBase}${cleanPath}` : `${PRE_BACKEND_URL}${cleanPath}`;
  }
  let base = getApiBaseUrl();
  if (!base && isNativeAppRuntime()) {
    base = PRE_BACKEND_URL;
  }
  return base ? `${base}${cleanPath}` : cleanPath;
}

/**
 * Guarantees a fully-qualified absolute URL (https://...) suitable for
 * Android Native Java HttpURLConnection download tasks and bridge callers.
 */
export function buildAbsoluteDownloadUrl(pathOrUrl: string): string {
  const clean = String(pathOrUrl || '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean;
  const cleanPath = clean.startsWith('/') ? clean : `/${clean}`;

  if (isNativeAppRuntime()) {
    const remote = getRemoteTranscodeBackendUrl() || (isLocalStreamBridgeSupportedPath(cleanPath) ? '' : getRemoteApiBaseUrl());
    if (remote) {
      return `${remote.replace(/\/+$/, '')}${cleanPath}`;
    }
    const local = getNativeLocalBridgeUrl();
    if (local) {
      return `${local.replace(/\/+$/, '')}${cleanPath}`;
    }
  }

  const base = getApiBaseUrl();
  return base ? `${base.replace(/\/+$/, '')}${cleanPath}` : cleanPath;
}

/**
 * When running on the live published HTTPS app (e.g. ais-pre-...run.app),
 * ensure Firestore `app_config/backend` (publicly readable by all APKs) and `admins/backend`
 * record the live origin so already-installed Android APKs automatically discover
 * the active Cloud Run endpoint and sync real-time updates.
 */
export async function syncLiveAppOriginToFirestoreIfPublished(force = false): Promise<void> {
  if (typeof window === 'undefined' || isNativeAppRuntime()) return;
  try {
    const origin = window.location.origin.replace(/\/+$/, '');
    const hostname = window.location.hostname.toLowerCase();
    // Only advertise public non-dev HTTPS origins (ais-dev requires Google Auth cookies)
    if (
      !origin.startsWith('https://') ||
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname.startsWith('ais-dev-')
    ) {
      return;
    }

    const sessionKey = `mp_live_origin_synced_${origin}`;
    if (!force && sessionStorage.getItem(sessionKey) === '1') return;

    const health = await checkBackendHealth(origin, 2500);
    if (!health.ok) return;

    const [{ doc, getDoc, setDoc }, { db, auth }, quotaMod] = await Promise.all([
      import('firebase/firestore'),
      import('../firebase'),
      import('../services/firestoreQuotaService'),
    ]);

    if (!auth.currentUser) return;
    if (!quotaMod.isFirestoreWriteAllowed()) return;

    const payload = {
      liveAppUrl: origin,
      webAppUrl: origin,
      backendUrl: origin,
      apiBaseUrl: origin,
      updatedAt: Date.now(),
    };

    const appConfigRef = doc(db, 'app_config', 'backend');
    const appCfgSnap = await getDoc(appConfigRef).catch(() => null);
    const appCfgData = appCfgSnap && appCfgSnap.exists() ? (appCfgSnap.data() as any) : null;
    const needsPublicSync =
      !appCfgData || appCfgData.liveAppUrl !== origin || appCfgData.backendUrl !== origin;

    let publicOk = !needsPublicSync;
    if (needsPublicSync) {
      const res = await quotaMod.guardedFirestoreWrite(() =>
        setDoc(appConfigRef, payload, { merge: true })
      );
      publicOk = Boolean(res.ok);
    }

    const adminBackendRef = doc(db, 'admins', 'backend');
    const adminSnap = await getDoc(adminBackendRef).catch(() => null);
    const adminData = adminSnap && adminSnap.exists() ? (adminSnap.data() as any) : null;
    if (!adminData || adminData.liveAppUrl !== origin || adminData.backendUrl !== origin) {
      await quotaMod
        .guardedFirestoreWrite(() => setDoc(adminBackendRef, payload, { merge: true }))
        .catch(() => {});
    }

    if (publicOk) {
      sessionStorage.setItem(sessionKey, '1');
    }
  } catch {
    // Non-critical background sync
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('movie_portal_backend_resolved', (ev: Event) => {
    const url = String((ev as CustomEvent)?.detail || '').trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(url)) {
      resolvedRemoteApiUrl = url;
      if (!resolvedNativeBackendUrl || /^https?:\/\/127\.0\.0\.1/i.test(resolvedNativeBackendUrl)) {
        resolvedNativeBackendUrl = url;
      }
      lastProbeTimestamp = Date.now();
    }
  });
}
