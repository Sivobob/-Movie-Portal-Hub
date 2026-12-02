import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  MovieData,
  getLocalMovies,
  getCatalogFromIdb,
  fetchSeedCatalogJson,
  fetchMergedMoviesCatalog,
  getTimestampMs,
  saveLocalMovies,
  sortMoviesList,
  isMovieDeleted,
} from '../services/movieStorage';
import { normalizeMoviePosters } from '../utils/posterUrl';
import { buildApiUrl } from '../utils/apiConfig';
import { hasPlayableContent, isSeriesComplete } from '../utils/seriesCompleteness';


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

const FOREGROUND_HEARTBEAT_MS = 15000;
const MIN_SERVER_SYNC_GAP_MS = 1500;

function hasRealPosterUrl(url?: string | null): boolean {
  const s = String(url || '').trim();
  return Boolean(s && s !== 'N/A' && (/^https?:\/\//i.test(s) || s.startsWith('/posters/')));
}

function countMovieEpisodes(movie?: MovieData | null): number {
  if (!movie || !Array.isArray(movie.seasons)) return 0;
  return movie.seasons.reduce((acc, s) => acc + (Array.isArray(s?.episodes) ? s.episodes.length : 0), 0);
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

  const incomingTgDate = getTimestampMs(incoming.telegramDateMs);
  const existingTgDate = getTimestampMs(existing.telegramDateMs);
  const preservedTgDate =
    incomingTgDate > 0 && existingTgDate > 0
      ? Math.min(incomingTgDate, existingTgDate)
      : incomingTgDate || existingTgDate || undefined;

  const incomingHasAuthenticSeedDate = incomingTgDate > 0 && existingTgDate <= 0;

  const existingBadge = String(existing.qualityBadge || '').trim().toUpperCase();
  const incomingBadge = String(incoming.qualityBadge || '').trim().toUpperCase();
  const incomingUpgradedFromPrint = existingBadge === 'HDTC' && incomingBadge === 'HD';

  const base = incomingUpgradedFromPrint
    ? incoming
    : preferIncoming
    ? existingUpdated > incomingUpdated &&
      !incomingHasMoreContent &&
      !incomingHasAuthenticSeedDate &&
      hasRealPosterUrl(existing.posterUrl)
      ? existing
      : incoming
    : incomingHasMoreContent || incomingUpdated > existingUpdated || incomingHasAuthenticSeedDate
    ? incoming
    : existing;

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
    ? (incomingUpdated >= existingUpdated || !existingBadge || existingBadge === 'NONE'
        ? incoming.qualityBadge
        : existing.qualityBadge)
    : existingBadge && existingBadge !== 'NONE'
    ? existing.qualityBadge
    : base.qualityBadge;

  return {
    ...base,
    ...(preservedTgDate ? { telegramDateMs: preservedTgDate } : {}),
    ...(resolvedBadge ? { qualityBadge: resolvedBadge } : {}),
    posterUrl: bestPoster,
    backdropUrl: bestBackdrop,
  };
}

export function MoviesProvider({ children }: { children: React.ReactNode }) {
  const initialLocal = sortMoviesList(
    getLocalMovies().filter((m: any) => m && m.published !== false && hasPlayableContent(m) && isSeriesComplete(m))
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
      rawList
        .filter(
          (m: any) =>
            m &&
            m.id &&
            m.published !== false &&
            hasPlayableContent(m) &&
            isSeriesComplete(m) &&
            !isMovieDeleted(m.id, m.title, m.originalTitle)
        )
        .map((m) => normalizeMoviePosters(m) as MovieData)
    );

    setMovies((prev) => {
      const prevSig = buildCatalogSignature(prev);
      const map = new Map<string, MovieData>();
      prev
        .filter((m) => !isMovieDeleted(m.id, m.title, m.originalTitle))
        .forEach((m) => map.set(m.id, m));
      normalized.forEach((m) => {
        map.set(m.id, mergeMovieRecord(map.get(m.id), m, preferIncoming));
      });
      const combined = sortMoviesList(
        Array.from(map.values()).filter((m) => !isMovieDeleted(m.id, m.title, m.originalTitle))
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

      const publishedQuery = query(collection(db, 'movies'), where('published', '==', true));

      const task = (async () => {
        try {
          lastServerSyncMsRef.current = Date.now();
          const snap = await getDocsFromServer(publishedQuery);
          const docsList = snap.docs.map(
            (d) => ({ id: d.id, ...d.data() } as MovieData)
          );
          if (docsList.length > 0) {
            mergeMoviesIntoState(docsList, true);
          }
        } catch (err) {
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
      const seedData = await fetchSeedCatalogJson().catch(() => []);
      if (isMountedRef.current && seedData.length > 0) {
        mergeMoviesIntoState(seedData, true);
      }
      await syncFromServer(true);
      if (forceResubscribe) {
        resubscribeTriggerRef.current();
      }
    },
    [mergeMoviesIntoState, syncFromServer]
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

    const loadSeedCatalog = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastSeedFetchMsRef.current < 10_000) return;
      lastSeedFetchMsRef.current = now;
      const seedData = await fetchSeedCatalogJson().catch(() => []);
      if (active && seedData.length > 0) {
        mergeMoviesIntoState(seedData, true);
      }
    };

    // Hydrate from cached catalog + IDB + seed on initial boot
    fetchMergedMoviesCatalog()
      .then((merged) => {
        if (active && merged.length > 0) {
          mergeMoviesIntoState(merged, true);
        }
      })
      .catch(() => {});

    getCatalogFromIdb()
      .then((idbItems) => {
        if (active && idbItems.length > 0) {
          mergeMoviesIntoState(idbItems, false);
        }
      })
      .catch(() => {});

    void loadSeedCatalog(true);

    const publishedQuery = query(collection(db, 'movies'), where('published', '==', true));

    const attachMoviesSnapshot = () => {
      if (!isMountedRef.current) return;
      if (unsubMovies) {
        try {
          unsubMovies();
        } catch {}
        unsubMovies = null;
      }

      unsubMovies = onSnapshot(
        publishedQuery,
        { includeMetadataChanges: false },
        (snapshot) => {
          if (!isMountedRef.current) return;
          if (!snapshot.metadata.fromCache) {
            lastServerSyncMsRef.current = Date.now();
          }
          const docsList = snapshot.docs.map(
            (d) => ({ id: d.id, ...d.data() } as MovieData)
          );
          mergeMoviesIntoState(docsList, !snapshot.metadata.fromCache);
        },
        (err) => {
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
        const updatedAt = Number(snap.data()?.updatedAt || 0);
        if (updatedAt > lastSeenCatalogMarkerRef.current) {
          const hadPreviousMarker = lastSeenCatalogMarkerRef.current > 0;
          lastSeenCatalogMarkerRef.current = updatedAt;
          if (hadPreviousMarker) {
            void syncFromServer(true);
          }
        }
      },
      () => {}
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
        sse = new EventSource(url);
        sse.onopen = () => {
          sseConnectedRef.current = true;
          sseRetryMs = 1500;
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
            if (pushedMovies.length > 0) {
              mergeMoviesIntoState(pushedMovies, true);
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

    // 5. Lightweight foreground heartbeat (never tears down active onSnapshot when catalog is unchanged)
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
      void checkCatalogMarkerFromServer();
      if (!sseConnectedRef.current) {
        void loadSeedCatalog(false);
      }
    }, FOREGROUND_HEARTBEAT_MS);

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
        getLocalMovies().filter((m: any) => m && m.published !== false && hasPlayableContent(m) && isSeriesComplete(m))
      );
      if (local.length > 0) {
        mergeMoviesIntoState(local, true);
      }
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
        if (!sse) connectLiveCatalogSse();
        void checkCatalogMarkerFromServer();
        void loadSeedCatalog(false);
        void syncFromServer(false);
      }, 250);
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        scheduleResumeSync();
      }
    };

    const handleOnline = () => {
      attachMoviesSnapshot();
      connectLiveCatalogSse();
      void loadSeedCatalog(true);
      void syncFromServer(true);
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

    window.addEventListener('focus', scheduleResumeSync);
    window.addEventListener('pageshow', scheduleResumeSync);
    window.addEventListener('movie_portal_resume_sync', scheduleResumeSync);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      isMountedRef.current = false;
      sseConnectedRef.current = false;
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
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [mergeMoviesIntoState, syncFromServer]);

  return (
    <MoviesContext.Provider value={{ movies, isLoading, refreshMovies }}>
      {children}
    </MoviesContext.Provider>
  );
}

export function useMovies() {
  return useContext(MoviesContext);
}
