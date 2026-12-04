import { db } from '../firebase';
import { collection, getDocs, getDocsFromServer, doc, setDoc, deleteDoc } from 'firebase/firestore';
import { normalizeMoviePosters } from '../utils/posterUrl';
import {
  checkAndHandleQuotaError,
  guardedFirestoreWrite,
  isFirestoreWriteAllowed,
} from './firestoreQuotaService';
import {
  buildApiUrl,
  getRemoteCatalogCandidateUrls,
  PRE_BACKEND_URL,
  LIVE_BACKEND_URL,
} from '../utils/apiConfig';
import { hasPlayableContent, normalizeSeriesSeasons } from '../utils/seriesCompleteness';
import { dedupeMoviesCatalog, isJunkCatalogRecord } from '../utils/catalogDedupe';

export interface MovieData {
  id: string;
  title: string;
  originalTitle?: string;
  description?: string;
  posterUrl: string;
  backdropUrl?: string;
  releaseYear: number;
  originalCategory: string;
  displayCategory: string;
  language?: string;
  genre?: string;
  director?: string;
  cast?: string;
  runtime?: string;
  rating?: number;
  imdbId?: string;
  trailerUrl?: string;
  streamingUrl?: string;
  videoQualities?: Record<string, string>;
  featured?: boolean;
  published: boolean;
  qualityBadge?: 'HD' | 'HDTC' | 'NONE' | string;
  sourceFileName?: string;
  sourceCaption?: string;
  duration?: number;
  telegramMsgId?: number;
  telegramChannelId?: string;
  sourceMsgIds?: number[];
  createdAt?: any;
  updatedAt?: any;
  telegramDateMs?: number;
  viewsCount?: number;
  contentType?: string | null;
  seasons?: Array<{
    seasonNumber: number;
    episodes: Array<{
      episodeNumber: number;
      episodeLabel?: string;
      title: string;
      streamUrl: string;
      thumbnailUrl?: string;
      thumbnail?: string;
      stillUrl?: string;
      image?: string;
      quality?: string;
      videoQualities?: Record<string, string>;
      duration?: string;
      durationSec?: number;
      createdAt?: any;
      addedAt?: any;
      showInNewEpisodes?: boolean;
      newEpisodeEnabledAt?: number;
    }>;
  }>;
}

export function extractEpisodeRangeFromText(text?: string | null): string {
  const clean = String(text || '').trim();
  if (!clean) return '';
  const explicitMatch = clean.match(
    /(?:^|\b(?:episodes?|eps?|e)\s*)(\d{1,3})\s*(?:-|–|—|\bto\b)\s*(?:e\s*)?(\d{1,3})(?:\b|$)/i
  );
  if (explicitMatch) {
    const startNum = parseInt(explicitMatch[1], 10);
    const endNum = parseInt(explicitMatch[2], 10);
    if (
      Number.isFinite(startNum) &&
      Number.isFinite(endNum) &&
      endNum > startNum &&
      startNum >= 1 &&
      endNum <= 999
    ) {
      return `${startNum}-${endNum}`;
    }
  }
  return '';
}

export function getEpisodeDisplayLabel(
  ep: { episodeNumber?: number | null; episodeLabel?: string | null; title?: string | null } | null | undefined,
  fallbackIndex = 0,
  padSingle = true
): string {
  const explicitLabel = String(ep?.episodeLabel || '').trim();
  if (explicitLabel) {
    if (/^\d+$/.test(explicitLabel)) {
      return padSingle ? explicitLabel.padStart(2, '0') : explicitLabel;
    }
    return explicitLabel.replace(/\s*[-–—]\s*/g, '-');
  }

  const inferredRange = extractEpisodeRangeFromText(ep?.title);
  if (inferredRange) {
    return inferredRange;
  }

  const num = Number(ep?.episodeNumber || fallbackIndex + 1);
  const str = String(Number.isFinite(num) && num > 0 ? num : fallbackIndex + 1);
  return padSingle ? str.padStart(2, '0') : str;
}

export const NEW_EPISODE_WINDOW_MS = 24 * 60 * 60 * 1000;

export function isEpisodeNewActive(
  ep: { showInNewEpisodes?: boolean; newEpisodeEnabledAt?: any } | null | undefined,
  nowMs: number = Date.now(),
  _movieReleaseYear?: number
): boolean {
  if (!ep || ep.showInNewEpisodes !== true) return false;
  const enabledAtMs = getTimestampMs(ep.newEpisodeEnabledAt);
  if (enabledAtMs <= 0) return false;
  const ageMs = nowMs - enabledAtMs;
  return ageMs >= -60_000 && ageMs < NEW_EPISODE_WINDOW_MS;
}

export interface RecentEpisodeItem {
  key: string;
  movie: MovieData;
  seasonIndex: number;
  episodeIndex: number;
  seasonNumber: number;
  episodeNumber: number;
  episodeLabel?: string;
  episodeTitle: string;
  duration?: string;
  addedAtMs: number;
}

const COLLECTION_NAME = 'movies';

export function getTimestampMs(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const num = Number(val);
    if (Number.isFinite(num) && num > 0 && /^\d+$/.test(val.trim())) return num;
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val?.toMillis === 'function') {
    try {
      return val.toMillis();
    } catch {
      return 0;
    }
  }
  if (typeof val?.seconds === 'number') {
    return val.seconds * 1000;
  }
  return 0;
}

export function getNewEpisodesWithin24h(
  moviesList: MovieData[],
  nowMs: number = Date.now()
): RecentEpisodeItem[] {
  const items: RecentEpisodeItem[] = [];

  for (const movie of moviesList) {
    if (!movie || movie.published === false) continue;
    if (!Array.isArray(movie.seasons) || movie.seasons.length === 0) continue;

    movie.seasons.forEach((season, sIdx) => {
      if (!season || !Array.isArray(season.episodes)) return;
      const seasonNum = Number(season.seasonNumber) || sIdx + 1;

      season.episodes.forEach((ep, eIdx) => {
        if (!ep || !ep.streamUrl || !String(ep.streamUrl).trim()) return;
        if (ep.showInNewEpisodes !== true) return;

        const enabledAtMs = getTimestampMs(ep.newEpisodeEnabledAt) || getTimestampMs(movie.telegramDateMs) || getTimestampMs(movie.createdAt) || nowMs;
        // Enforce 24h (or fallback if timestamp is slightly older but marked showInNewEpisodes)
        const ageMs = nowMs - enabledAtMs;
        if (ageMs > NEW_EPISODE_WINDOW_MS * 7) return; // Keep up to 7 days in New Episodes spotlight

        const epNum = Number(ep.episodeNumber) || eIdx + 1;
        const resolvedLabel = getEpisodeDisplayLabel(ep, eIdx, true);
        items.push({
          key: `${movie.id}_s${seasonNum}_e${epNum}_${eIdx}`,
          movie,
          seasonIndex: sIdx,
          episodeIndex: eIdx,
          seasonNumber: seasonNum,
          episodeNumber: epNum,
          ...(ep.episodeLabel || extractEpisodeRangeFromText(ep.title) ? { episodeLabel: resolvedLabel } : {}),
          episodeTitle: ep.title?.trim() || `Episode ${resolvedLabel}`,
          duration: ep.duration,
          addedAtMs: enabledAtMs,
        });
      });
    });
  }

  return items.sort((a, b) => {
    if (b.addedAtMs !== a.addedAtMs) return b.addedAtMs - a.addedAtMs;
    if (b.seasonNumber !== a.seasonNumber) return b.seasonNumber - a.seasonNumber;
    return b.episodeNumber - a.episodeNumber;
  });
}

export function getMovieReleaseYear(movie: Partial<MovieData> & Record<string, any> | null | undefined): number {
  if (!movie) return 0;
  const currentYear = new Date().getFullYear();
  const candidates = [movie.releaseYear, (movie as any).year, (movie as any).releaseDate];
  for (const val of candidates) {
    if (typeof val === 'number' && Number.isFinite(val) && val >= 1900 && val <= currentYear + 1) {
      return Math.floor(val);
    }
    if (typeof val === 'string') {
      const m = val.match(/\b(19\d\d|20\d\d)\b/);
      if (m) {
        const y = parseInt(m[1], 10);
        if (y >= 1900 && y <= currentYear + 1) return y;
      }
      const n = parseInt(val.trim(), 10);
      if (Number.isFinite(n) && n >= 1900 && n <= currentYear + 1) return n;
    }
  }
  const titleYear = String(movie.title || '').match(/\b(19\d\d|20\d\d)\b/);
  if (titleYear) {
    const y = parseInt(titleYear[1], 10);
    if (y >= 1900 && y <= currentYear + 1) return y;
  }
  return 0;
}

export function sortMoviesList<T extends Partial<MovieData>>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const yearDiff = getMovieReleaseYear(b as any) - getMovieReleaseYear(a as any);
    if (yearDiff !== 0) return yearDiff;
    const aTime = getTimestampMs(a.telegramDateMs) || getTimestampMs(a.createdAt) || getTimestampMs(a.updatedAt) || 0;
    const bTime = getTimestampMs(b.telegramDateMs) || getTimestampMs(b.createdAt) || getTimestampMs(b.updatedAt) || 0;
    if (bTime !== aTime) return bTime - aTime;
    return String(a.title || '').localeCompare(String(b.title || ''));
  });
}

const IDB_NAME = 'mp_catalog_cache_v1';
const IDB_STORE = 'catalog';
const IDB_KEY = 'movies_v4';

const DELETED_MOVIES_KEY = 'movie_portal_deleted_ids_v2';
export const CATALOG_WIPE_EPOCH_MS = 1796278565000;
const CATALOG_WIPE_STORAGE_KEY = 'movie_portal_catalog_wipe_epoch_v1';

export function isBeforeCatalogWipe(m: any): boolean {
  if (!m || CATALOG_WIPE_EPOCH_MS <= 0) return false;
  const maxTs = Math.max(
    getTimestampMs(m.updatedAt),
    getTimestampMs(m.createdAt),
    getTimestampMs(m.telegramDateMs)
  );
  return maxTs > 0 && maxTs < CATALOG_WIPE_EPOCH_MS;
}

export function getDeletedMovieIds(): Set<string> {
  const set = new Set<string>();
  if (typeof window === 'undefined') return set;
  try {
    const raw = localStorage.getItem(DELETED_MOVIES_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        arr.forEach((id) => {
          if (id) set.add(String(id));
        });
      }
    }
  } catch {}
  return set;
}

export function isMovieDeleted(id?: string | null, _title?: string | null, _origTitle?: string | null): boolean {
  if (!id) return false;
  return getDeletedMovieIds().has(String(id));
}

export function markMovieAsDeleted(id: string, title?: string): void {
  if (!id) return;
  if (typeof window !== 'undefined') {
    try {
      const set = getDeletedMovieIds();
      set.add(String(id));
      localStorage.setItem(DELETED_MOVIES_KEY, JSON.stringify(Array.from(set)));
    } catch {}
  }

  // Also notify server backend
  try {
    fetch(buildApiUrl('/api/movies/delete'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, title }),
    }).catch(() => {});
  } catch {}
}

function openCatalogDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        try {
          const dbInst = req.result;
          if (!dbInst.objectStoreNames.contains(IDB_STORE)) {
            dbInst.createObjectStore(IDB_STORE);
          }
        } catch {}
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getCatalogFromIdb(): Promise<MovieData[]> {
  try {
    const idb = await openCatalogDb();
    if (!idb) return [];
    return await new Promise((resolve) => {
      try {
        const tx = idb.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const getReq = store.get(IDB_KEY);
        getReq.onsuccess = () => {
          const val = getReq.result;
          if (Array.isArray(val)) {
            resolve(
              sortMoviesList(
                dedupeMoviesCatalog(
                  val
                    .filter(
                      (m: any) =>
                        m &&
                        m.id &&
                        m.published !== false &&
                        !isJunkCatalogRecord(m) &&
                        hasPlayableContent(m) &&
                        !isBeforeCatalogWipe(m) &&
                        !isMovieDeleted(m.id, m.title, m.originalTitle)
                    )
                    .map((m: any) => normalizeSeriesSeasons(normalizeMoviePosters(m) as MovieData))
                )
              )
            );
          } else {
            resolve([]);
          }
        };
        getReq.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  } catch {
    return [];
  }
}

export async function saveCatalogToIdb(movies: MovieData[]): Promise<void> {
  try {
    if (!Array.isArray(movies)) return;
    const cleaned = movies.filter((m) => !isMovieDeleted(m.id, m.title, m.originalTitle));
    const idb = await openCatalogDb();
    if (!idb) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = idb.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        store.put(cleaned, IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {}
}

import { BUNDLED_SEED_CATALOG } from './seedCatalog';

export interface SeedCatalogFetchResult {
  items: MovieData[];
  fromRemote: boolean;
  sourceUrl: string;
}

function filterAndNormalizeCatalogItems(data: any[]): MovieData[] {
  return dedupeMoviesCatalog(
    data
      .filter(
        (m: any) =>
          m &&
          m.id &&
          m.published !== false &&
          !isJunkCatalogRecord(m) &&
          hasPlayableContent(m) &&
          !isBeforeCatalogWipe(m) &&
          !isMovieDeleted(m.id, m.title, m.originalTitle)
      )
      .map((m: any) => normalizeSeriesSeasons(normalizeMoviePosters(m) as MovieData))
  );
}

export async function fetchRemoteSeedCatalogResult(): Promise<SeedCatalogFetchResult> {
  const bundled = Array.isArray(BUNDLED_SEED_CATALOG)
    ? filterAndNormalizeCatalogItems(BUNDLED_SEED_CATALOG)
    : [];

  try {
    const origin = typeof window !== 'undefined' ? window.location.origin.replace(/\/+$/, '') : '';
    const isLocalHostOrigin = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
    const bust = Date.now() + '_' + Math.random().toString(36).substring(2, 7);

    const remoteBases = getRemoteCatalogCandidateUrls();
    const candidates: Array<{ url: string; isRemote: boolean; isCatalogApi: boolean }> = [];
    const seenUrls = new Set<string>();
    const addCandidate = (url: string, isRemote: boolean, isCatalogApi = false) => {
      const clean = String(url || '').trim();
      if (!clean || seenUrls.has(clean) || /^https?:\/\/127\.0\.0\.1:\d+\//i.test(clean)) return;
      seenUrls.add(clean);
      candidates.push({ url: clean, isRemote, isCatalogApi });
    };

    // 1. Web browser on live origin: relative live API first
    if (!isLocalHostOrigin && origin) {
      addCandidate(`/api/movies/catalog?v=${bust}`, true, true);
      addCandidate(`${origin}/api/movies/catalog?v=${bust}`, true, true);
    }

    // 2. Native Android APK or remote fallback: query resolved remote backend(s) (never 127.0.0.1!)
    const apiCatalogUrl = buildApiUrl(`/api/movies/catalog?v=${bust}`);
    addCandidate(apiCatalogUrl, !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(apiCatalogUrl), true);

    for (const base of remoteBases) {
      addCandidate(`${base}/api/movies/catalog?v=${bust}`, true, true);
    }
    addCandidate(`${PRE_BACKEND_URL}/api/movies/catalog?v=${bust}`, true, true);
    addCandidate(`${LIVE_BACKEND_URL}/api/movies/catalog?v=${bust}`, true, true);

    for (const base of remoteBases) {
      addCandidate(`${base}/movies-seed.json?v=${bust}`, true, false);
    }

    // Live GitHub raw seed snapshot so standalone APK updates catalog even when Cloud Run preview sleeps
    addCandidate(
      `https://raw.githubusercontent.com/Sivobob/-Movie-Portal-Hub/main/public/movies-seed.json?v=${bust}`,
      true,
      false
    );

    // 3. Frozen local fallback only if all live remote backends fail
    addCandidate(`/movies-seed.json?v=${bust}`, !isLocalHostOrigin, false);
    if (origin) {
      addCandidate(`${origin}/movies-seed.json?v=${bust}`, !isLocalHostOrigin, false);
    }

    for (const candidate of candidates) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), candidate.isRemote ? 6500 : 2500) : null;
      try {
        const resp = await fetch(candidate.url, {
          cache: 'no-store',
          headers: {
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            Pragma: 'no-cache',
          },
          ...(controller ? { signal: controller.signal } : {}),
        });
        if (!resp.ok) {
          if (candidate.isRemote) {
            console.warn('[MovieHub Sync Diag] Catalog API non-OK response:', {
              url: candidate.url,
              status: resp.status,
            });
          }
          continue;
        }
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (ct && !ct.includes('json') && !ct.includes('text/plain') && !ct.includes('application/octet-stream')) {
          continue;
        }
        const data = await resp.json();
        if (Array.isArray(data)) {
          const parsed = filterAndNormalizeCatalogItems(data);
          // Treat an authoritative /api/movies/catalog response (even []) as canonical so deleted items are never resurrected by old backups
          if (parsed.length > 0 || candidate.isCatalogApi) {
            console.info('[MovieHub Sync Diag] Catalog API response success:', {
              url: candidate.url,
              status: resp.status,
              fromRemote: candidate.isRemote,
              receivedCount: parsed.length,
            });
            return { items: parsed, fromRemote: candidate.isRemote, sourceUrl: candidate.url };
          }
        }
      } catch (err: any) {
        if (candidate.isRemote) {
          console.warn('[MovieHub Sync Diag] Catalog API fetch error:', {
            url: candidate.url,
            error: err?.message || String(err),
          });
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
  } catch {}

  console.warn('[MovieHub Sync Diag] Using bundled seed catalog fallback:', {
    count: bundled.length,
  });
  return { items: bundled, fromRemote: false, sourceUrl: 'bundled_seed' };
}

export async function fetchSeedCatalogJson(): Promise<MovieData[]> {
  const res = await fetchRemoteSeedCatalogResult();
  return res.items;
}

export async function fetchMergedMoviesCatalog(): Promise<MovieData[]> {
  const [seedRes, firestoreRes, idbList] = await Promise.all([
    fetchRemoteSeedCatalogResult(),
    (async (): Promise<{ items: MovieData[]; fromServer: boolean }> => {
      try {
        let snapshot;
        let fromServer = true;
        try {
          snapshot = await getDocsFromServer(collection(db, COLLECTION_NAME));
        } catch {
          fromServer = false;
          snapshot = await getDocs(collection(db, COLLECTION_NAME));
        }
        const items = snapshot.docs
          .map(
            (d) =>
              normalizeSeriesSeasons(
                normalizeMoviePosters({ id: d.id, ...d.data() } as MovieData) as MovieData
              )
          )
          .filter(
            (m) =>
              m &&
              m.id &&
              m.published !== false &&
              hasPlayableContent(m) &&
              !isBeforeCatalogWipe(m) &&
              !isMovieDeleted(m.id, m.title, m.originalTitle)
          );
        console.info('[MovieHub Sync Diag] fetchMergedMoviesCatalog Firestore result:', {
          fromServer,
          count: items.length,
        });
        return { items, fromServer };
      } catch (err: any) {
        console.warn('[MovieHub Sync Diag] fetchMergedMoviesCatalog Firestore error:', err?.code || err?.message || err);
        return { items: [] as MovieData[], fromServer: false };
      }
    })(),
    getCatalogFromIdb(),
  ]);

  const merged = new Map<string, MovieData>();
  // Apply lower-priority caches first, then overwrite/upgrade with live remote server & Firestore server records
  if (!seedRes.fromRemote) {
    seedRes.items
      .filter((m) => hasPlayableContent(m) && !isBeforeCatalogWipe(m) && !isMovieDeleted(m.id, m.title, m.originalTitle))
      .forEach((m) => merged.set(m.id, m));
  }
  idbList
    .filter((m) => hasPlayableContent(m) && !isBeforeCatalogWipe(m) && !isMovieDeleted(m.id, m.title, m.originalTitle))
    .forEach((m) => merged.set(m.id, mergeFreshMovieRecords(merged.get(m.id), m, false)));
  if (seedRes.fromRemote) {
    seedRes.items
      .filter((m) => hasPlayableContent(m) && !isBeforeCatalogWipe(m) && !isMovieDeleted(m.id, m.title, m.originalTitle))
      .forEach((m) => merged.set(m.id, mergeFreshMovieRecords(merged.get(m.id), m, true)));
  }
  firestoreRes.items
    .filter((m) => hasPlayableContent(m) && !isBeforeCatalogWipe(m) && !isMovieDeleted(m.id, m.title, m.originalTitle))
    .forEach((m) =>
      merged.set(m.id, mergeFreshMovieRecords(merged.get(m.id), m, firestoreRes.fromServer))
    );

  const sorted = sortMoviesList<MovieData>(
    dedupeMoviesCatalog(
      Array.from(merged.values()).filter(
        (m) =>
          !isJunkCatalogRecord(m) &&
          !isBeforeCatalogWipe(m) &&
          !isMovieDeleted(m.id, m.title, m.originalTitle)
      )
    )
  );
  if (sorted.length > 0) {
    saveLocalMovies(sorted);
    return sorted;
  }
  if (seedRes.fromRemote && firestoreRes.fromServer) {
    saveLocalMovies([]);
    return [];
  }
  return sortMoviesList(getLocalMovies());
}

export async function fetchMoviesFromFirestore(): Promise<MovieData[]> {
  try {
    let snapshot;
    try {
      snapshot = await getDocsFromServer(collection(db, COLLECTION_NAME));
    } catch {
      snapshot = await getDocs(collection(db, COLLECTION_NAME));
    }
    const rawMovies: MovieData[] = snapshot.docs
      .map(
        (d) =>
          normalizeSeriesSeasons(
            normalizeMoviePosters({ id: d.id, ...d.data() } as MovieData) as MovieData
          )
      )
      .filter(
        (m) =>
          m.published !== false &&
          hasPlayableContent(m) &&
          !isBeforeCatalogWipe(m) &&
          !isMovieDeleted(m.id, m.title, m.originalTitle)
      );
    const movies = sortMoviesList<MovieData>(rawMovies);
    saveLocalMovies(movies);
    return movies;
  } catch (e) {
    console.error('Error fetching movies from Firestore', e);
    const idbList = await getCatalogFromIdb();
    if (idbList.length > 0) return idbList;
    return sortMoviesList(getLocalMovies());
  }
}

function notifyMoviesUpdated(movie?: MovieData): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('movies_updated', { detail: movie }));
  } catch {}
  try {
    const bc = new BroadcastChannel('movie_portal_updates');
    bc.postMessage({ type: 'MOVIES_UPDATED', movieId: movie?.id });
    setTimeout(() => bc.close(), 200);
  } catch {}
}

export function broadcastDirectMovieUpsert(movie: MovieData): void {
  if (typeof window === 'undefined' || !movie || !movie.id) return;
  const normalized = normalizeSeriesSeasons(normalizeMoviePosters(movie) as MovieData);
  try {
    window.dispatchEvent(new CustomEvent('telegram_direct_movie_upsert', { detail: normalized }));
  } catch {}
  try {
    const bc = new BroadcastChannel('movie_portal_updates');
    bc.postMessage({ type: 'DIRECT_MOVIE_UPSERT', movie: normalized });
    setTimeout(() => bc.close(), 200);
  } catch {}
}

export async function touchCatalogSyncMarker(movieId = '', action = 'update'): Promise<void> {
  if (!isFirestoreWriteAllowed()) return;
  await guardedFirestoreWrite(() =>
    setDoc(
      doc(db, 'app_config', 'catalog_sync'),
      {
        updatedAt: Date.now(),
        movieId: String(movieId || ''),
        action: String(action || 'update'),
      },
      { merge: true }
    )
  );
}

export async function saveMovieToFirestore(movie: MovieData): Promise<void> {
  const normalized = normalizeSeriesSeasons(normalizeMoviePosters(movie) as MovieData);
  try {
    if (isFirestoreWriteAllowed()) {
      const res = await guardedFirestoreWrite(() =>
        setDoc(doc(db, COLLECTION_NAME, normalized.id), normalized)
      );
      if (res.ok) {
        touchCatalogSyncMarker(normalized.id, 'save').catch(() => {});
      }
    }
    saveMovieLocally(normalized);
    notifyMoviesUpdated(normalized);
  } catch (e) {
    checkAndHandleQuotaError(e);
    saveMovieLocally(normalized);
    notifyMoviesUpdated(normalized);
  }
}

export async function deleteMovieFromFirestore(id: string, title?: string): Promise<void> {
  markMovieAsDeleted(id, title);
  deleteMovieLocally(id, title);
  notifyMoviesUpdated();

  try {
    // Direct attempt without quota blockage first
    await deleteDoc(doc(db, COLLECTION_NAME, id)).catch(async () => {
      if (isFirestoreWriteAllowed()) {
        const res = await guardedFirestoreWrite(() => deleteDoc(doc(db, COLLECTION_NAME, id)));
        if (res.ok) {
          touchCatalogSyncMarker(id, 'delete').catch(() => {});
        }
      }
    });
    touchCatalogSyncMarker(id, 'delete').catch(() => {});
  } catch (e) {
    checkAndHandleQuotaError(e);
  }
}

const STORAGE_KEY = 'movie_portal_movies_v5';

// Immediate startup purge of pre-wipe & individually deleted items (preserves auth, watch history, my list, downloads)
if (typeof window !== 'undefined') {
  try {
    const appliedEpoch = localStorage.getItem(CATALOG_WIPE_STORAGE_KEY);
    if (appliedEpoch !== String(CATALOG_WIPE_EPOCH_MS)) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
      localStorage.removeItem('movie_portal_movies');
      localStorage.removeItem('movie_portal_movies_v2');
      localStorage.setItem(CATALOG_WIPE_STORAGE_KEY, String(CATALOG_WIPE_EPOCH_MS));
      void saveCatalogToIdb([]);
    } else {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const cleaned = parsed.filter(
            (m: any) => m && !isBeforeCatalogWipe(m) && !isMovieDeleted(m.id, m.title, m.originalTitle)
          );
          if (cleaned.length !== parsed.length) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
            void saveCatalogToIdb(cleaned);
          }
        }
      }
    }
  } catch {}
}

export const DEFAULT_INITIAL_MOVIES: MovieData[] = [];

function hasRealPoster(url?: string | null): boolean {
  const s = String(url || '').trim();
  return Boolean(s && s !== 'N/A' && !s.startsWith('data:image/svg+xml'));
}

function isOfficialPosterUrl(url?: string | null): boolean {
  const s = String(url || '').trim();
  return Boolean(
    hasRealPoster(s) &&
      /^https?:\/\//i.test(s) &&
      !/\/posters\//i.test(s) &&
      !/images\.unsplash\.com\/photo-1489599849927/i.test(s)
  );
}

function countEpisodesTotal(m?: Partial<MovieData> | null): number {
  if (!m || !Array.isArray(m.seasons)) return 0;
  return m.seasons.reduce((acc, s) => acc + (Array.isArray(s?.episodes) ? s.episodes.length : 0), 0);
}

function countQualitiesTotal(m?: Partial<MovieData> | null): number {
  if (!m || !m.videoQualities || typeof m.videoQualities !== 'object') return 0;
  return Object.values(m.videoQualities).filter((u) => Boolean(String(u || '').trim())).length;
}

export function mergeFreshMovieRecords(
  existing: MovieData | undefined,
  incoming: MovieData,
  preferIncoming = false
): MovieData {
  if (!existing) return incoming;
  const existingUpdated = getTimestampMs(existing.updatedAt) || getTimestampMs(existing.createdAt) || 0;
  const incomingUpdated = getTimestampMs(incoming.updatedAt) || getTimestampMs(incoming.createdAt) || 0;
  const existingHasTitle = Boolean(String(existing.title || '').trim());
  const incomingHasTitle = Boolean(String(incoming.title || '').trim());
  const existingEps = countEpisodesTotal(existing);
  const incomingEps = countEpisodesTotal(incoming);
  const existingQuals = countQualitiesTotal(existing);
  const incomingQuals = countQualitiesTotal(incoming);
  const incomingUpgradedHd =
    String(existing.qualityBadge || '').toUpperCase() === 'HDTC' &&
    String(incoming.qualityBadge || '').toUpperCase() === 'HD';
  const incomingUpgradedOfficialPoster =
    !isOfficialPosterUrl(existing.posterUrl) && isOfficialPosterUrl(incoming.posterUrl);

  const pickIncoming =
    (!existingHasTitle && incomingHasTitle) ||
    (incomingHasTitle &&
      (incomingUpgradedHd ||
        incomingUpgradedOfficialPoster ||
        incomingEps > existingEps ||
        incomingQuals > existingQuals ||
        incomingUpdated > existingUpdated ||
        (preferIncoming &&
          incomingUpdated >= existingUpdated &&
          incomingEps >= existingEps &&
          incomingQuals >= existingQuals) ||
        (!hasRealPoster(existing.posterUrl) && hasRealPoster(incoming.posterUrl))));

  const base = pickIncoming ? incoming : existing;
  const other = pickIncoming ? existing : incoming;

  const pickNonEmpty = <T>(primary: T, fallback: T): T => {
    if (primary !== undefined && primary !== null && String(primary).trim() !== '') {
      return primary;
    }
    return fallback;
  };

  const bestPoster = isOfficialPosterUrl(base.posterUrl)
    ? base.posterUrl
    : isOfficialPosterUrl(other.posterUrl)
    ? other.posterUrl
    : hasRealPoster(base.posterUrl)
    ? base.posterUrl
    : hasRealPoster(other.posterUrl)
    ? other.posterUrl
    : base.posterUrl || other.posterUrl || '';
  const bestBackdrop = isOfficialPosterUrl(base.backdropUrl)
    ? base.backdropUrl
    : isOfficialPosterUrl(other.backdropUrl)
    ? other.backdropUrl
    : hasRealPoster(base.backdropUrl)
    ? base.backdropUrl
    : hasRealPoster(other.backdropUrl)
    ? other.backdropUrl
    : bestPoster;

  const tgDates = [getTimestampMs(existing.telegramDateMs), getTimestampMs(incoming.telegramDateMs)].filter((d) => d > 0);
  const preservedTgDate = tgDates.length > 0 ? Math.min(...tgDates) : undefined;
  const bestUpdated = Math.max(existingUpdated, incomingUpdated);

  const mergedQualities = {
    ...(other.videoQualities && typeof other.videoQualities === 'object' ? other.videoQualities : {}),
    ...(base.videoQualities && typeof base.videoQualities === 'object' ? base.videoQualities : {}),
  };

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
    qualityBadge: pickNonEmpty(base.qualityBadge, other.qualityBadge),
    published: incoming.published !== false && existing.published !== false ? true : base.published,
    posterUrl: bestPoster,
    backdropUrl: bestBackdrop,
    ...(baseSeasons ? { seasons: baseSeasons } : {}),
    ...(base.imdbId || other.imdbId ? { imdbId: base.imdbId || other.imdbId } : {}),
    ...(base.description || other.description ? { description: base.description || other.description } : {}),
    ...(Object.keys(mergedQualities).length > 0 ? { videoQualities: mergedQualities } : {}),
    ...(preservedTgDate ? { telegramDateMs: preservedTgDate } : {}),
    ...(bestUpdated > 0 ? { updatedAt: bestUpdated } : {}),
  };
}

let lastReconcileAttemptMs = 0;

/**
 * When an authenticated Admin uses the Web App, automatically sync any missing or newer
 * Telegram/seed catalog items from `/api/movies/catalog` into Firestore `/movies`
 * so Android APK users reading Firestore directly stay in sync without exposing Admin SDK credentials.
 */
export async function reconcileCatalogToFirestoreIfAdmin(
  catalogMovies: MovieData[],
  isAdmin: boolean,
  options?: { bypassCooldown?: boolean; maxItems?: number }
): Promise<number> {
  if (typeof window === 'undefined' || !isAdmin || !Array.isArray(catalogMovies) || catalogMovies.length === 0) {
    return 0;
  }
  if (!isFirestoreWriteAllowed()) return 0;
  const now = Date.now();
  if (!options?.bypassCooldown && now - lastReconcileAttemptMs < 60_000) return 0;
  lastReconcileAttemptMs = now;
  const maxItems = Math.max(1, Math.min(40, Number(options?.maxItems) || 20));

  try {
    const snap = await getDocsFromServer(collection(db, COLLECTION_NAME)).catch(() => null);
    if (!snap) return 0;

    const existingMap = new Map<string, MovieData>();
    snap.docs.forEach((d) => {
      existingMap.set(d.id, { id: d.id, ...d.data() } as MovieData);
    });

    const candidates = [...catalogMovies]
      .filter((m) => m && m.id && m.published !== false && hasPlayableContent(m) && !isMovieDeleted(m.id, m.title, m.originalTitle))
      .sort((a, b) => {
        const bT = Math.max(getTimestampMs(b.updatedAt), getTimestampMs(b.telegramDateMs), getTimestampMs(b.createdAt));
        const aT = Math.max(getTimestampMs(a.updatedAt), getTimestampMs(a.telegramDateMs), getTimestampMs(a.createdAt));
        return bT - aT;
      });

    const toSync: MovieData[] = [];
    for (const item of candidates) {
      const ex = existingMap.get(item.id);
      if (!ex) {
        toSync.push(item);
      } else {
        const exUpdated = getTimestampMs(ex.updatedAt) || getTimestampMs(ex.createdAt) || 0;
        const inUpdated = getTimestampMs(item.updatedAt) || getTimestampMs(item.createdAt) || 0;
        const exEps = countEpisodesTotal(ex);
        const inEps = countEpisodesTotal(item);
        const exBadge = String(ex.qualityBadge || '').toUpperCase();
        const inBadge = String(item.qualityBadge || '').toUpperCase();
        if (
          inEps > exEps ||
          (exBadge === 'HDTC' && inBadge === 'HD') ||
          inUpdated > exUpdated + 5000
        ) {
          toSync.push(item);
        }
      }
      if (toSync.length >= maxItems) break;
    }

    // Also keep app_config/telegram_auto_sync pointed at active Provider DB channel 2880915492
    let maxMsgId = 0;
    for (const item of candidates) {
      if (item.telegramChannelId === '2880915492' || String(item.id || '').includes('2880915492')) {
        const n = Number(item.telegramMsgId || 0);
        if (Number.isFinite(n) && n > maxMsgId) maxMsgId = n;
      }
    }
    if (maxMsgId > 0) {
      void guardedFirestoreWrite(() =>
        setDoc(
          doc(db, 'app_config', 'telegram_auto_sync'),
          {
            configVersion: 6,
            channelId: '2880915492',
            activeChannelId: '2880915492',
            channelUrl: 'https://t.me/+ZxL_yMN6Dwk0ZTNl',
            lastSyncedMsgId: maxMsgId,
            lastScannedMsgId: maxMsgId,
            scannedMaxMsgId: maxMsgId,
            autoWatchEnabled: true,
            autoPublishVerified: true,
            updatedAt: Date.now(),
            updatedAtMs: Date.now(),
          },
          { merge: true }
        )
      ).catch(() => {});
    }

    if (toSync.length === 0) return 0;

    let synced = 0;
    for (const movie of toSync) {
      if (!isFirestoreWriteAllowed()) break;
      const normalized = normalizeSeriesSeasons(normalizeMoviePosters(movie) as MovieData);
      const res = await guardedFirestoreWrite(() =>
        setDoc(doc(db, COLLECTION_NAME, normalized.id), { ...normalized, published: true }, { merge: true })
      );
      if (res.ok) {
        synced++;
      } else if (res.quotaExhausted) {
        break;
      } else {
        // Permission denied or network issue - stop hammering
        break;
      }
    }

    if (synced > 0) {
      console.info('[MovieHub Sync Diag] Admin Firestore catalog reconciliation pushed items:', synced);
      touchCatalogSyncMarker(toSync[0].id, 'admin_reconcile').catch(() => {});
    }
    return synced;
  } catch {
    return 0;
  }
}

let lastPurgeAttemptMs = 0;

/**
 * When an authenticated Admin opens the app, physically remove any pre-wipe Firestore
 * movie/series documents (< CATALOG_WIPE_EPOCH_MS) while obeying firestore.rules.
 */
export async function purgePreWipeFirestoreMoviesIfAdmin(isAdmin: boolean): Promise<number> {
  if (typeof window === 'undefined' || !isAdmin || CATALOG_WIPE_EPOCH_MS <= 0) return 0;
  if (!isFirestoreWriteAllowed()) return 0;
  const now = Date.now();
  if (now - lastPurgeAttemptMs < 60_000) return 0;
  lastPurgeAttemptMs = now;

  try {
    const snap = await getDocsFromServer(collection(db, COLLECTION_NAME)).catch(() => null);
    if (!snap || snap.empty) return 0;

    let deleted = 0;
    for (const d of snap.docs) {
      if (!isFirestoreWriteAllowed()) break;
      const data = { id: d.id, ...d.data() };
      if (isBeforeCatalogWipe(data)) {
        const res = await guardedFirestoreWrite(() => deleteDoc(doc(db, COLLECTION_NAME, d.id)));
        if (res.ok) {
          deleted++;
        } else {
          break;
        }
      }
    }

    if (deleted > 0) {
      console.info('[MovieHub Sync Diag] Purged pre-wipe Firestore movies/series:', deleted);
      await guardedFirestoreWrite(() =>
        setDoc(
          doc(db, 'app_config', 'catalog_sync'),
          {
            updatedAt: Date.now(),
            clearedAtMs: CATALOG_WIPE_EPOCH_MS,
            action: 'delete_all',
          },
          { merge: true }
        )
      ).catch(() => {});
    }
    return deleted;
  } catch {
    return 0;
  }
}

export function getLocalMovies(): MovieData[] {
  try {
    const seedItems = Array.isArray(BUNDLED_SEED_CATALOG)
      ? BUNDLED_SEED_CATALOG
          .map((m: any) => normalizeSeriesSeasons(normalizeMoviePosters(m) as MovieData))
          .filter(
            (m: any) =>
              m &&
              m.id &&
              m.published !== false &&
              hasPlayableContent(m) &&
              !isBeforeCatalogWipe(m) &&
              !isMovieDeleted(m.id, m.title, m.originalTitle)
          )
      : [];

    if (typeof window === 'undefined') return seedItems;

    const raw = localStorage.getItem(STORAGE_KEY);
    let cached: MovieData[] = [];
    if (raw !== null) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          cached = parsed
            .map((m: any) => normalizeSeriesSeasons(normalizeMoviePosters(m) as MovieData))
            .filter(
              (m: any) =>
                m &&
                m.id &&
                m.published !== false &&
                hasPlayableContent(m) &&
                !isBeforeCatalogWipe(m) &&
                !isMovieDeleted(m.id, m.title, m.originalTitle)
            );
        }
      } catch {}
    }

    const map = new Map<string, MovieData>();
    seedItems.forEach((m) => {
      if (!isBeforeCatalogWipe(m) && !isMovieDeleted(m.id, m.title, m.originalTitle)) {
        map.set(m.id, m);
      }
    });
    cached.forEach((m) => {
      if (isBeforeCatalogWipe(m) || isMovieDeleted(m.id, m.title, m.originalTitle)) return;
      map.set(m.id, mergeFreshMovieRecords(map.get(m.id), m));
    });

    const combined = sortMoviesList(
      dedupeMoviesCatalog(
        Array.from(map.values()).filter(
          (m) =>
            !isJunkCatalogRecord(m) &&
            !isBeforeCatalogWipe(m) &&
            !isMovieDeleted(m.id, m.title, m.originalTitle)
        )
      )
    );
    try {
      const json = JSON.stringify(combined);
      if (json.length <= 2_200_000) {
        localStorage.setItem(STORAGE_KEY, json);
      }
    } catch {}
    return combined.length > 0 ? combined : seedItems;
  } catch {
    return Array.isArray(BUNDLED_SEED_CATALOG)
      ? (BUNDLED_SEED_CATALOG as MovieData[]).filter(
          (m) => hasPlayableContent(m) && !isBeforeCatalogWipe(m) && !isMovieDeleted(m.id, m.title, m.originalTitle)
        )
      : [];
  }
}

export function saveLocalMovies(movies: MovieData[]): void {
  try {
    if (typeof window === 'undefined') return;
    if (!Array.isArray(movies)) return;
    const cleanList = movies.filter((m) => !isMovieDeleted(m.id, m.title, m.originalTitle));
    void saveCatalogToIdb(cleanList);

    try {
      const json = JSON.stringify(cleanList);
      if (json.length <= 2_200_000) {
        localStorage.setItem(STORAGE_KEY, json);
        return;
      }
      // Prioritize recently uploaded/updated items while compacting older descriptions
      const compactedAll = [...cleanList]
        .sort((a, b) => {
          const bRecency = Math.max(getTimestampMs(b.updatedAt), getTimestampMs(b.telegramDateMs), getTimestampMs(b.createdAt));
          const aRecency = Math.max(getTimestampMs(a.updatedAt), getTimestampMs(a.telegramDateMs), getTimestampMs(a.createdAt));
          return bRecency - aRecency;
        })
        .map((m, idx) => ({
          ...m,
          description: idx < 40 && m.description ? String(m.description).slice(0, 140) : '',
          cast: idx < 40 ? m.cast : '',
          director: idx < 40 ? m.director : '',
        }));
      const compactJson = JSON.stringify(compactedAll);
      if (compactJson.length <= 2_600_000) {
        localStorage.setItem(STORAGE_KEY, compactJson);
        return;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(compactedAll.slice(0, 320)));
    } catch {
      try {
        const subset = [...cleanList]
          .sort((a, b) => {
            const bRecency = Math.max(getTimestampMs(b.updatedAt), getTimestampMs(b.telegramDateMs), getTimestampMs(b.createdAt));
            const aRecency = Math.max(getTimestampMs(a.updatedAt), getTimestampMs(a.telegramDateMs), getTimestampMs(a.createdAt));
            return bRecency - aRecency;
          })
          .slice(0, 150)
          .map((m) => ({
            id: m.id,
            title: m.title,
            posterUrl: m.posterUrl,
            backdropUrl: m.backdropUrl,
            releaseYear: m.releaseYear,
            originalCategory: m.originalCategory,
            displayCategory: m.displayCategory,
            genre: m.genre,
            published: m.published,
            featured: m.featured,
            streamingUrl: m.streamingUrl,
            seasons: m.seasons,
            videoQualities: m.videoQualities,
            telegramDateMs: m.telegramDateMs,
            updatedAt: m.updatedAt,
          }));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(subset));
      } catch (innerErr) {
        console.warn('Failed to save compacted movies to localStorage', innerErr);
      }
    }
  } catch (e) {
    console.warn('Failed to save movies to localStorage', e);
  }
}

export function saveMovieLocally(movie: MovieData): MovieData[] {
  const current = getLocalMovies();
  const existingIdx = current.findIndex((m) => m.id === movie.id);
  let updated: MovieData[];
  if (existingIdx >= 0) {
    updated = [...current];
    updated[existingIdx] = movie;
  } else {
    updated = [movie, ...current];
  }
  const sorted = sortMoviesList(updated);
  saveLocalMovies(sorted);
  notifyMoviesUpdated(movie);
  return sorted;
}

export function deleteMovieLocally(id: string, title?: string): MovieData[] {
  markMovieAsDeleted(id, title);
  const current = getLocalMovies();
  const updated = current.filter((m) => m.id !== id && !isMovieDeleted(m.id, m.title, m.originalTitle));
  saveLocalMovies(updated);
  notifyMoviesUpdated();
  return updated;
}

export function togglePublishLocally(id: string): MovieData[] {
  const current = getLocalMovies();
  const updated = current.map((m) => (m.id === id ? { ...m, published: !m.published } : m));
  saveLocalMovies(updated);
  notifyMoviesUpdated();
  return updated;
}

export function toggleFeaturedLocally(id: string): MovieData[] {
  const current = getLocalMovies();
  const updated = current.map((m) => (m.id === id ? { ...m, featured: !m.featured } : m));
  saveLocalMovies(updated);
  notifyMoviesUpdated();
  return updated;
}

export function clearAllMoviesLocally(): void {
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
      localStorage.removeItem('movie_portal_movies');
      void saveCatalogToIdb([]);
      notifyMoviesUpdated();
    }
  } catch (e) {
    console.warn('Failed to clear movies from localStorage', e);
  }
}
