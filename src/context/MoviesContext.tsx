import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
} from 'firebase/firestore';
import { db, getFirebaseDiagnosticInfo, handleFirestoreError, OperationType } from '../firebase';
import { useAuth } from './AuthContext';
import {
  MovieData,
  clearAllMoviesLocally,
  getLocalMovies,
  getCatalogFromIdb,
  fetchRemoteSeedCatalogResult,
  fetchMergedMoviesCatalog,
  getTimestampMs,
  isBeforeCatalogWipe,
  purgePreWipeFirestoreMoviesIfAdmin,
  reconcileCatalogToFirestoreIfAdmin,
  saveLocalMovies,
  sortMoviesList,
  isMovieDeleted,
} from '../services/movieStorage';
import { normalizeMoviePosters } from '../utils/posterUrl';
import { buildApiUrl, probeWorkingBackendUrl } from '../utils/apiConfig';
import { hasPlayableContent, isMovieRecordSeries, normalizeSeriesSeasons } from '../utils/seriesCompleteness';
import { dedupeMoviesCatalog, isJunkCatalogRecord } from '../utils/catalogDedupe';
import { runDirectTelegramSyncPass, startTelegramDirectSyncLoop } from '../services/telegramDirectSync';

interface MoviesContextValue {
  movies: MovieData[];
  isLoading: boolean;
  refreshMovies: (forceResubscribe?: boolean) => Promise<void>;
}

const MoviesContext = createContext<MoviesContextValue>({
  movies: [],
  isLoading: false,
  refreshMovies: async () => {},
});

const MIN_SERVER_SYNC_GAP_MS = 1500;

function hasRealPosterUrl(url?: string | null): boolean {
  const s = String(url || '').trim();
  return Boolean(s && s !== 'N/A' && (/^https?:\/\//i.test(s) || s.startsWith('/posters/')));
}

function countMovieEpisodes(movie?: MovieData | null): number {
  if (!movie || !Array.isArray(movie.seasons)) return 0;
  return movie.seasons.reduce((acc, s) => acc + (Array.isArray(s?.episodes) ? s.episodes.length : 0), 0);
}

function isCatalogItemEligible(m: any): boolean {
  return Boolean(
    m &&
      m.id &&
      m.published !== false &&
      !isJunkCatalogRecord(m) &&
      hasPlayableContent(m) &&
      !isBeforeCatalogWipe(m) &&
      !isMovieDeleted(m.id, m.title, m.originalTitle)
  );
}

function logCatalogSummary(source: string, list: MovieData[]) {
  let seriesCount = 0;
  let movieCount = 0;
  let hdCount = 0;
  for (const m of list) {
    if (isMovieRecordSeries(m)) seriesCount++;
    else movieCount++;
    if (String(m.qualityBadge || '').toUpperCase() === 'HD') hdCount++;
  }
  console.info('[MovieHub Sync Diag] Catalog snapshot summary:', {
    source,
    totalPublished: list.length,
    publishedMovies: movieCount,
    publishedSeries: seriesCount,
    hdCount,
  });
}

function buildCatalogSignature(list: MovieData[]): string {
  if (!Array.isArray(list) || list.length === 0) return 'empty';
  const parts: string[] = new Array(list.length);
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    const epCount = countMovieEpisodes(m);
    const updated = getTimestampMs(m.updatedAt) || getTimestampMs(m.createdAt) || 0;
    const views = Number(m.viewsCount || 0) || 0;
    const lastSeason = Array.isArray(m.seasons) && m.seasons.length > 0 ? m.seasons[m.seasons.length - 1] : null;
    const lastEp = lastSeason && Array.isArray(lastSeason.episodes) && lastSeason.episodes.length > 0
      ? lastSeason.episodes[lastSeason.episodes.length - 1]
      : null;
    parts[i] = `${m.id}|${m.title}|${m.releaseYear}|${updated}|${m.qualityBadge || ''}|${m.streamingUrl || ''}|${m.posterUrl || ''}|${epCount}|${lastEp?.streamUrl || ''}|${views}`;
  }
  return parts.join('~');
}

function mergeMovieRecord(existing: MovieData | undefined, incoming: MovieData, preferIncoming: boolean): MovieData {
  if (!existing) return incoming;
  const existingUpdated = getTimestampMs(existing.updatedAt) || getTimestampMs(existing.createdAt) || 0;
  const incomingUpdated = getTimestampMs(incoming.updatedAt) || getTimestampMs(incoming.createdAt) || 0;
  const existingEpCount = countMovieEpisodes(existing);
  const incomingEpCount = countMovieEpisodes(incoming);
  const incomingHasMoreContent = incomingEpCount > existingEpCount;
  const existingHasMoreContent = existingEpCount > incomingEpCount;

  const incomingTgDate = getTimestampMs(incoming.telegramDateMs);
  const existingTgDate = getTimestampMs(existing.telegramDateMs);
  const preservedTgDate =
    incomingTgDate > 0 && existingTgDate > 0
      ? Math.min(incomingTgDate, existingTgDate)
      : incomingTgDate || existingTgDate || undefined;

  const incomingHasAuthenticSeedDate = incomingTgDate > 0 && existingTgDate <= 0;

  const existingHasTitle = Boolean(String(existing.title || '').trim());
  const incomingHasTitle = Boolean(String(incoming.title || '').trim());
  const existingBadge = String(existing.qualityBadge || '').trim().toUpperCase();
  const incomingBadge = String(incoming.qualityBadge || '').trim().toUpperCase();
  const incomingUpgradedFromPrint = existingBadge === 'HDTC' && incomingBadge === 'HD';

  // Fresh server data (preferIncoming=true) wins unless incoming lacks a title or existing has strictly more episodes
  const base = !incomingHasTitle && existingHasTitle
    ? existing
    : incomingUpgradedFromPrint
    ? incoming
    : preferIncoming
    ? existingHasMoreContent
      ? existing
      : incomingUpdated >= existingUpdated || existingUpdated === 0
      ? incoming
      : existing
    : incomingHasMoreContent || incomingUpdated > existingUpdated || incomingHasAuthenticSeedDate
    ? incoming
    : existing;
  const other = base === incoming ? existing : incoming;

  function pickNonEmpty<T>(primary: T, fallback: T): T {
    if (primary !== undefined && primary !== null && String(primary).trim() !== '') {
      return primary;
    }
    return fallback;
  }

  const bestPoster = hasRealPosterUrl(base.posterUrl)
    ? base.posterUrl
    : hasRealPosterUrl(incoming.posterUrl)
    ? incoming.posterUrl
    : hasRealPosterUrl(existing.posterUrl)
    ? existing.posterUrl
    : base.posterUrl || incoming.posterUrl || existing.posterUrl || '';

  const bestBackdrop = hasRealPosterUrl(base.backdropUrl)
    ? base.backdropUrl
    : hasRealPosterUrl(incoming.backdropUrl)
    ? incoming.backdropUrl
    : hasRealPosterUrl(existing.backdropUrl)
    ? existing.backdropUrl
    : bestPoster;

  const resolvedBadge = incomingUpgradedFromPrint
    ? incoming.qualityBadge
    : incomingBadge && incomingBadge !== 'NONE'
    ? (preferIncoming || incomingUpdated >= existingUpdated || !existingBadge || existingBadge === 'NONE'
        ? incoming.qualityBadge
        : existing.qualityBadge)
    : existingBadge && existingBadge !== 'NONE'
    ? existing.qualityBadge
    : base.qualityBadge;

  const baseSeasons = Array.isArray(base.seasons) && base.seasons.length > 0 ? base.seasons : other.seasons;

  return {
    ...other,
    ...base,
    title: pickNonEmpty(base.title, other.title),
    originalTitle: pickNonEmpty(base.originalTitle, other.originalTitle),
    streamingUrl: pickNonEmpty(base.streamingUrl, other.streamingUrl),
    displayCategory: pickNonEmpty(base.displayCategory, other.displayCategory),
    originalCategory: pickNonEmpty(base.originalCategory, other.originalCategory),
    contentType: pickNonEmpty(base.contentType, other.contentType),
    language: pickNonEmpty(base.language, other.language),
    genre: pickNonEmpty(base.genre, other.genre),
    releaseYear: base.releaseYear || other.releaseYear,
    runtime: pickNonEmpty(base.runtime, other.runtime),
    duration: base.duration || other.duration,
    rating: base.rating ?? other.rating,
    ...(baseSeasons ? { seasons: baseSeasons } : {}),
    published: incoming.published !== false && existing.published !== false ? true : base.published,
    ...(preservedTgDate ? { telegramDateMs: preservedTgDate } : {}),
    ...(resolvedBadge ? { qualityBadge: resolvedBadge } : {}),
    posterUrl: bestPoster,
    backdropUrl: bestBackdrop,
  };
}

export function MoviesProvider({ children }: { children: React.ReactNode }) {
  const { user, loading: authLoading, isAdmin } = useAuth();

  const initialLocal = sortMoviesList(
    getLocalMovies().filter((m: any) => isCatalogItemEligible(m))
  );

  const [movies, setMovies] = useState<MovieData[]>(initialLocal);
  const [isLoading, setIsLoading] = useState<boolean>(initialLocal.length === 0);
  const lastSavedSigRef = useRef<string>(buildCatalogSignature(initialLocal));
  const isMountedRef = useRef(true);
  const lastServerSyncMsRef = useRef<number>(0);
  const lastSeedFetchMsRef = useRef<number>(0);
  const lastSeenCatalogMarkerRef = useRef<number>(0);
  const syncInFlightRef = useRef<Promise<void> | null>(null);
  const resubscribeTriggerRef = useRef<() => void>(() => {});
  const sseConnectedRef = useRef<boolean>(false);
  const moviesRef = useRef<MovieData[]>(initialLocal);
  const seedHydratedRef = useRef<boolean>(initialLocal.length > 0);

  // Keep latest catalog snapshot accessible for async background Telegram sync without re-subscribing effects
  useEffect(() => {
    moviesRef.current = movies;
  }, [movies]);

  // Persist catalog asynchronously only when content actually changed (eliminates synchronous multi-MB JSON lag on WebView)
  useEffect(() => {
    const sig = buildCatalogSignature(movies);
    if (sig === lastSavedSigRef.current) return;
    lastSavedSigRef.current = sig;
    const timer = setTimeout(() => {
      try {
        saveLocalMovies(movies);
      } catch {}
    }, 60);
    return () => clearTimeout(timer);
  }, [movies]);

  const mergeMoviesIntoState = useCallback((rawList: MovieData[], preferIncoming: boolean) => {
    if (!isMountedRef.current || !Array.isArray(rawList) || rawList.length === 0) return;
    const normalized = sortMoviesList<MovieData>(
      dedupeMoviesCatalog(
        rawList
          .filter((m: any) => isCatalogItemEligible(m))
          .map((m) => normalizeSeriesSeasons(normalizeMoviePosters(m) as MovieData))
      )
    );

    setMovies((prev) => {
      const prevSig = buildCatalogSignature(prev);
      const map = new Map<string, MovieData>();
      prev
        .filter((m) => !isJunkCatalogRecord(m) && !isMovieDeleted(m.id, m.title, m.originalTitle))
        .forEach((m) => map.set(m.id, m));
      normalized.forEach((m) => {
        map.set(m.id, mergeMovieRecord(map.get(m.id), m, preferIncoming));
      });
      const combined = sortMoviesList(
        dedupeMoviesCatalog(
          Array.from(map.values()).filter(
            (m) => !isJunkCatalogRecord(m) && !isMovieDeleted(m.id, m.title, m.originalTitle)
          )
        )
      );
      if (buildCatalogSignature(combined) === prevSig) {
        return prev;
      }
      return combined;
    });
    setIsLoading(false);
  }, []);

  const syncFromServer = useCallback(
    async (force = false) => {
      if (!isMountedRef.current) return;
      const now = Date.now();
      if (!force && now - lastServerSyncMsRef.current < MIN_SERVER_SYNC_GAP_MS) {
        return;
      }
      if (syncInFlightRef.current) {
        return syncInFlightRef.current;
      }

      const moviesColRef = collection(db, 'movies');

      const task = (async () => {
        try {
          lastServerSyncMsRef.current = Date.now();
          const snap = await getDocsFromServer(moviesColRef);
          const docsList = snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as MovieData))
            .filter((m) => isCatalogItemEligible(m));
          logCatalogSummary('firestore_getDocsFromServer', docsList);
          if (docsList.length > 0) {
            mergeMoviesIntoState(docsList, true);
          }
        } catch (err: any) {
          console.warn('[MovieHub Sync Diag] Firestore getDocsFromServer error:', {
            code: err?.code,
            message: err?.message || String(err),
          });
          handleFirestoreError(err, OperationType.LIST, 'movies', false);
        } finally {
          syncInFlightRef.current = null;
        }
      })();

      syncInFlightRef.current = task;
      return task;
    },
    [mergeMoviesIntoState]
  );

  const refreshMovies = useCallback(
    async (forceResubscribe = false) => {
      if (Capacitor.isNativePlatform()) {
        await probeWorkingBackendUrl(true).catch(() => null);
      }
      const seedRes = await fetchRemoteSeedCatalogResult().catch(() => ({
        items: [] as MovieData[],
        fromRemote: false,
        sourceUrl: '',
      }));
      if (isMountedRef.current && seedRes.items.length > 0) {
        seedHydratedRef.current = true;
        mergeMoviesIntoState(seedRes.items, seedRes.fromRemote);
      }
      await syncFromServer(true);
      await runDirectTelegramSyncPass({
        force: true,
        bypassGap: true,
        currentMovies: moviesRef.current,
        canWriteFirestore: isAdmin,
      }).catch(() => ({ addedCount: 0, updatedCount: 0 }));
      if (forceResubscribe) {
        resubscribeTriggerRef.current();
      }
    },
    [isAdmin, mergeMoviesIntoState, syncFromServer]
  );

  useEffect(() => {
    isMountedRef.current = true;
    let active = true;
    let unsubMovies: (() => void) | null = null;
    let unsubSyncMarker: (() => void) | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let resumeDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let sse: EventSource | null = null;
    let sseReconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let sseRetryMs = 1500;
    let bc: BroadcastChannel | null = null;

    const fbDiag = getFirebaseDiagnosticInfo();
    console.info('[MovieHub Sync Diag] Initializing catalog & Firestore listeners:', {
      platform: Capacitor.isNativePlatform() ? 'android_apk' : 'web',
      projectId: fbDiag.projectId,
      database: fbDiag.firestoreDatabaseId,
      authLoading,
      userUid: user?.uid || null,
      userEmail: user?.email || null,
      isAdmin,
    });

    const loadSeedCatalog = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastSeedFetchMsRef.current < 8_000) return;
      lastSeedFetchMsRef.current = now;
      if (Capacitor.isNativePlatform() && force) {
        await probeWorkingBackendUrl(false).catch(() => null);
      }
      const seedRes = await fetchRemoteSeedCatalogResult().catch(() => ({
        items: [] as MovieData[],
        fromRemote: false,
        sourceUrl: '',
      }));
      if (active && seedRes.items.length > 0) {
        seedHydratedRef.current = true;
        // Strictly prioritize remote server catalog over local cache; never let stale bundled seed overwrite newer data
        mergeMoviesIntoState(seedRes.items, seedRes.fromRemote);
        if (seedRes.fromRemote && isAdmin && !Capacitor.isNativePlatform()) {
          void reconcileCatalogToFirestoreIfAdmin(seedRes.items, true);
        }
      }
      if (active) {
        seedHydratedRef.current = true;
      }
    };

    // Ensure native remote backend URL is probed immediately so /api/movies/catalog & SSE don't wait
    if (Capacitor.isNativePlatform()) {
      void probeWorkingBackendUrl(true).then(() => {
        if (active) {
          void loadSeedCatalog(true);
          if (!sseConnectedRef.current) {
            connectLiveCatalogSse();
          }
        }
      });
    }

    if (isAdmin && user) {
      void purgePreWipeFirestoreMoviesIfAdmin(true);
    }

    // Hydrate from remote catalog + Firestore + IDB on initial boot
    fetchMergedMoviesCatalog()
      .then((merged) => {
        if (!active) return;
        seedHydratedRef.current = true;
        if (merged.length > 0) {
          mergeMoviesIntoState(merged, true);
        } else {
          setMovies([]);
          setIsLoading(false);
        }
      })
      .catch(() => {
        seedHydratedRef.current = true;
      });

    getCatalogFromIdb()
      .then((idbItems) => {
        if (active && idbItems.length > 0) {
          mergeMoviesIntoState(idbItems, false);
        }
      })
      .catch(() => {});

    void loadSeedCatalog(true);

    // Query full movies collection & filter published !== false so records match Chrome Web App 100%
    const moviesCollectionRef = collection(db, 'movies');

    const attachMoviesSnapshot = () => {
      if (!isMountedRef.current) return;
      if (unsubMovies) {
        try {
          unsubMovies();
        } catch {}
        unsubMovies = null;
      }

      console.info('[MovieHub Sync Diag] Attaching Firestore onSnapshot listener:', {
        collection: 'movies',
        projectId: fbDiag.projectId,
        database: fbDiag.firestoreDatabaseId,
        userUid: user?.uid || 'anonymous',
      });

      unsubMovies = onSnapshot(
        moviesCollectionRef,
        { includeMetadataChanges: false },
        (snapshot) => {
          if (!isMountedRef.current) return;
          const fromServer = !snapshot.metadata.fromCache;
          if (fromServer) {
            lastServerSyncMsRef.current = Date.now();
          }
          const docsList = snapshot.docs
            .map((d) => ({ id: d.id, ...d.data() } as MovieData))
            .filter((m) => isCatalogItemEligible(m));
          logCatalogSummary(
            fromServer ? 'firestore_onSnapshot_server' : 'firestore_onSnapshot_cache',
            docsList
          );
          if (docsList.length > 0) {
            mergeMoviesIntoState(docsList, fromServer);
          } else if (fromServer) {
            setIsLoading(false);
          }
        },
        (err) => {
          console.error('[MovieHub Sync Diag] Firestore onSnapshot error:', {
            code: (err as any)?.code,
            message: (err as any)?.message || String(err),
            userUid: user?.uid || null,
          });
          handleFirestoreError(err, OperationType.LIST, 'movies', false);
          if (isMountedRef.current) {
            setIsLoading(false);
            const msg = String((err as any)?.message || '').toLowerCase();
            const code = String((err as any)?.code || '').toLowerCase();
            const isMissingDb = code === 'not-found' || msg.includes('does not exist');
            if (retryTimer) clearTimeout(retryTimer);
            retryTimer = setTimeout(() => {
              attachMoviesSnapshot();
              syncFromServer(true);
            }, isMissingDb ? 60000 : 3500);
          }
        }
      );
    };

    resubscribeTriggerRef.current = attachMoviesSnapshot;

    // 1. Primary real-time Firestore listener on movies collection
    attachMoviesSnapshot();
    // 2. Immediate fresh server fetch on boot
    void syncFromServer(true);

    // 3. Secondary real-time listener on lightweight 1-doc sync marker (app_config/catalog_sync)
    unsubSyncMarker = onSnapshot(
      doc(db, 'app_config', 'catalog_sync'),
      { includeMetadataChanges: false },
      (snap) => {
        if (!isMountedRef.current || !snap.exists()) return;
        const markerData = snap.data() as any;
        const updatedAt = Number(markerData?.updatedAt || 0);
        if (updatedAt > lastSeenCatalogMarkerRef.current) {
          const hadPreviousMarker = lastSeenCatalogMarkerRef.current > 0;
          lastSeenCatalogMarkerRef.current = updatedAt;
          if (hadPreviousMarker) {
            console.info('[MovieHub Sync Diag] app_config/catalog_sync updated:', {
              updatedAt,
              action: markerData?.action,
            });
            if (markerData?.action === 'delete_all') {
              clearAllMoviesLocally();
              setMovies([]);
              setIsLoading(false);
            }
            void syncFromServer(true);
            void loadSeedCatalog(true);
          }
        }
      },
      (err) => {
        console.warn('[MovieHub Sync Diag] catalog_sync listener error:', (err as any)?.code || (err as any)?.message);
      }
    );

    // 4. Live Server-Sent Events stream for zero-latency Telegram push updates
    const connectLiveCatalogSse = () => {
      if (!active || typeof window === 'undefined' || typeof EventSource === 'undefined') return;
      if (sse) {
        try {
          sse.close();
        } catch {}
        sse = null;
      }
      try {
        const url = buildApiUrl('/api/telegram/live-events');
        if (/^https?:\/\/127\.0\.0\.1:\d+\//i.test(url)) {
          console.warn('[MovieHub Sync Diag] Refusing SSE on local bridge URL:', url);
          return;
        }
        console.info('[MovieHub Sync Diag] Connecting Telegram SSE stream:', url);
        sse = new EventSource(url);
        sse.onopen = () => {
          sseConnectedRef.current = true;
          sseRetryMs = 1500;
          console.info('[MovieHub Sync Diag] Telegram SSE connected:', url);
        };
        sse.addEventListener('catalog_updated', (event: MessageEvent) => {
          if (!active) return;
          try {
            const payload = event?.data ? JSON.parse(String(event.data)) : null;
            const pushedMovies: MovieData[] = Array.isArray(payload?.movies)
              ? payload.movies
              : payload?.movie
              ? [payload.movie]
              : [];
            console.info('[MovieHub Sync Diag] SSE catalog_updated received:', {
              pushedCount: pushedMovies.length,
              action: payload?.action,
            });
            if (payload?.action === 'delete_all') {
              clearAllMoviesLocally();
              setMovies([]);
              setIsLoading(false);
            } else if (pushedMovies.length > 0) {
              mergeMoviesIntoState(pushedMovies, true);
              if (isAdmin && !Capacitor.isNativePlatform()) {
                void reconcileCatalogToFirestoreIfAdmin(pushedMovies, true, {
                  bypassCooldown: true,
                  maxItems: 20,
                });
              }
            }
          } catch {}
          void loadSeedCatalog(true);
          void syncFromServer(true);
        });
        sse.onerror = () => {
          sseConnectedRef.current = false;
          if (sse) {
            try {
              sse.close();
            } catch {}
            sse = null;
          }
          if (!active) return;
          if (sseReconnectTimer) clearTimeout(sseReconnectTimer);
          const wait = sseRetryMs;
          sseRetryMs = Math.min(15000, sseRetryMs * 2);
          sseReconnectTimer = setTimeout(connectLiveCatalogSse, wait);
        };
      } catch {}
    };
    connectLiveCatalogSse();

    // 5. Lightweight foreground heartbeat (keeps APK synced with Telegram server & Firestore even if SSE drops on mobile data)
    const checkCatalogMarkerFromServer = async () => {
      if (!isMountedRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const markerSnap = await getDocFromServer(doc(db, 'app_config', 'catalog_sync'));
        if (markerSnap.exists()) {
          const updatedAt = Number(markerSnap.data()?.updatedAt || 0);
          if (updatedAt > lastSeenCatalogMarkerRef.current) {
            lastSeenCatalogMarkerRef.current = updatedAt;
            await syncFromServer(true);
            void loadSeedCatalog(true);
          }
        }
      } catch {
        // Fallback silently if offline
      }
    };

    heartbeatTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void checkCatalogMarkerFromServer();
      void loadSeedCatalog(false);
      if (!sseConnectedRef.current) {
        connectLiveCatalogSse();
      }
    }, 10000);

    // 6. Same-device & cross-tab instant updates
    const handleDirectMovieUpsert = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      const list: MovieData[] = Array.isArray(detail) ? detail : detail?.id ? [detail] : [];
      if (list.length > 0) {
        mergeMoviesIntoState(list, true);
      }
    };
    window.addEventListener('telegram_direct_movie_upsert', handleDirectMovieUpsert);

    const handleLocalMoviesUpdated = (event?: Event) => {
      const detail = (event as CustomEvent)?.detail;
      if (detail && detail.id) {
        mergeMoviesIntoState([detail], true);
        return;
      }
      const local = sortMoviesList(
        getLocalMovies().filter((m: any) => isCatalogItemEligible(m))
      );
      if (local.length > 0) {
        mergeMoviesIntoState(local, false);
      }
      void loadSeedCatalog(true);
      void syncFromServer(true);
    };
    window.addEventListener('movies_updated', handleLocalMoviesUpdated);

    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        bc = new BroadcastChannel('movie_portal_updates');
        bc.onmessage = (event) => {
          if (event.data?.type === 'DIRECT_MOVIE_UPSERT' && event.data?.movie?.id) {
            mergeMoviesIntoState([event.data.movie], true);
          } else if (event.data?.type === 'MOVIES_UPDATED' || event.data?.type === 'NEW_RELEASE') {
            handleLocalMoviesUpdated();
          }
        };
      } catch {}
    }

    // 7. Debounced unified resume handler (prevents focus + visibilitychange + APK resume storm)
    const scheduleResumeSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (resumeDebounceTimer) clearTimeout(resumeDebounceTimer);
      resumeDebounceTimer = setTimeout(() => {
        resumeDebounceTimer = null;
        if (!isMountedRef.current) return;
        console.info('[MovieHub Sync Diag] Foreground resume sync triggered');
        if (Capacitor.isNativePlatform()) {
          void probeWorkingBackendUrl(true).then(() => {
            if (active && !sseConnectedRef.current) connectLiveCatalogSse();
            if (active) void loadSeedCatalog(true);
          });
        } else {
          if (!sse) connectLiveCatalogSse();
          void loadSeedCatalog(true);
        }
        void checkCatalogMarkerFromServer();
        void syncFromServer(true);
        void runDirectTelegramSyncPass({
          force: true,
          bypassGap: true,
          currentMovies: moviesRef.current,
          canWriteFirestore: isAdmin,
        });
      }, 250);
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        scheduleResumeSync();
      }
    };

    const handleOnline = () => {
      console.info('[MovieHub Sync Diag] Network connectivity restored — reattaching Firestore & SSE');
      if (Capacitor.isNativePlatform()) {
        void probeWorkingBackendUrl(true).then(() => {
          if (active) {
            connectLiveCatalogSse();
            void loadSeedCatalog(true);
          }
        });
      } else {
        connectLiveCatalogSse();
        void loadSeedCatalog(true);
      }
      attachMoviesSnapshot();
      void syncFromServer(true);
      void runDirectTelegramSyncPass({
        force: true,
        bypassGap: true,
        currentMovies: moviesRef.current,
        canWriteFirestore: isAdmin,
      });
    };

    const handleMovieViewRecorded = (event: Event) => {
      const targetId = String((event as CustomEvent)?.detail?.movieId || '').trim();
      if (!targetId || !isMountedRef.current) return;
      setMovies((prev) =>
        prev.map((m) =>
          m.id === targetId
            ? { ...m, viewsCount: Math.max(0, Math.floor(Number(m.viewsCount || 0) || 0)) + 1 }
            : m
        )
      );
    };
    window.addEventListener('movie_view_recorded', handleMovieViewRecorded);

    // 8. Real-time direct Telegram MTProto sync loop for APK & SSE-disconnected clients
    const stopDirectTelegramSync = startTelegramDirectSyncLoop(() => moviesRef.current, {
      intervalMs: 3500,
      isAdmin,
      shouldPoll: () =>
        seedHydratedRef.current && (Capacitor.isNativePlatform() || !sseConnectedRef.current),
    });

    window.addEventListener('focus', scheduleResumeSync);
    window.addEventListener('pageshow', scheduleResumeSync);
    window.addEventListener('movie_portal_resume_sync', scheduleResumeSync);
    window.addEventListener('movie_portal_network_restored', handleOnline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      isMountedRef.current = false;
      sseConnectedRef.current = false;
      stopDirectTelegramSync();
      if (unsubMovies) {
        try {
          unsubMovies();
        } catch {}
      }
      if (unsubSyncMarker) {
        try {
          unsubSyncMarker();
        } catch {}
      }
      if (retryTimer) clearTimeout(retryTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (resumeDebounceTimer) clearTimeout(resumeDebounceTimer);
      if (sseReconnectTimer) clearTimeout(sseReconnectTimer);
      if (sse) {
        try {
          sse.close();
        } catch {}
      }
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
      window.removeEventListener('telegram_direct_movie_upsert', handleDirectMovieUpsert);
      window.removeEventListener('movies_updated', handleLocalMoviesUpdated);
      window.removeEventListener('movie_view_recorded', handleMovieViewRecorded);
      window.removeEventListener('focus', scheduleResumeSync);
      window.removeEventListener('pageshow', scheduleResumeSync);
      window.removeEventListener('movie_portal_resume_sync', scheduleResumeSync);
      window.removeEventListener('movie_portal_network_restored', handleOnline);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [mergeMoviesIntoState, syncFromServer, user?.uid, authLoading, isAdmin]);

  return (
    <MoviesContext.Provider value={{ movies, isLoading, refreshMovies }}>
      {children}
    </MoviesContext.Provider>
  );
}

export function useMovies() {
  return useContext(MoviesContext);
}
