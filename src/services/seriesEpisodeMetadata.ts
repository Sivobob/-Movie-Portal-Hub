import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { buildApiUrl, isUsingLocalNativeBridge } from '../utils/apiConfig';
import { expandEpisodeNumbers, isCompleteSeasonPackEpisode } from '../utils/seriesCompleteness';
import { getEpisodeDisplayLabel } from './movieStorage';

export interface EpisodeMetaEntry {
  season: number;
  number: number;
  sequentialNumber: number;
  title: string;
  thumbnailUrl: string;
  originalThumbnailUrl: string;
  runtimeMin?: number;
  airdate?: string;
  summary?: string;
}

export interface SeriesEpisodeMetaCollection {
  showTitle: string;
  episodes: EpisodeMetaEntry[];
}

const CLIENT_EP_META_CACHE = new Map<string, SeriesEpisodeMetaCollection>();
const INFLIGHT_EP_META = new Map<string, Promise<SeriesEpisodeMetaCollection | null>>();

function cleanSeriesTitleForLookup(raw?: string | null): string {
  return String(raw || '')
    .replace(/\(\d{4}\)/g, '')
    .replace(/\b(?:season\s*\d+|s\d+|hindi|english|dubbed|subbed|4k|1080p|720p|web-dl|hdrip)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isGenericEpisodeTitle(title?: string | null): boolean {
  const clean = String(title || '').trim();
  if (!clean) return true;
  if (/^(?:episode|ep|e)\s*0*\d+(?:\s*[-–—]\s*0*\d+)?$/i.test(clean)) return true;
  if (/^s0*\d+\s*e0*\d+$/i.test(clean)) return true;
  return false;
}

function extractDirectEpisodeThumbnail(ep: any): string {
  if (!ep || typeof ep !== 'object') return '';
  const candidates = [
    ep.thumbnailUrl,
    ep.thumbnail,
    ep.stillUrl,
    ep.still_path,
    ep.imageUrl,
    ep.posterUrl,
    typeof ep.image === 'string' ? ep.image : ep.image?.medium || ep.image?.original,
  ];
  for (const cand of candidates) {
    const str = String(cand || '').trim();
    if (str && str !== 'N/A' && !str.startsWith('data:image/svg+xml')) {
      return str.replace(/^http:\/\//i, 'https://');
    }
  }
  return '';
}

function normalizeTvMazeDirectEpisodes(rawEps: any[]): EpisodeMetaEntry[] {
  const out: EpisodeMetaEntry[] = [];
  rawEps.forEach((ep, idx) => {
    if (!ep) return;
    const thumb = String(ep?.image?.medium || ep?.image?.original || '')
      .trim()
      .replace(/^http:\/\//i, 'https://');
    const origThumb = String(ep?.image?.original || ep?.image?.medium || '')
      .trim()
      .replace(/^http:\/\//i, 'https://');
    const season = Number(ep?.season);
    const number = Number(ep?.number);
    out.push({
      season: Number.isFinite(season) && season > 0 ? Math.floor(season) : 1,
      number: Number.isFinite(number) && number > 0 ? Math.floor(number) : idx + 1,
      sequentialNumber: idx + 1,
      title: String(ep?.name || '').trim(),
      thumbnailUrl: thumb,
      originalThumbnailUrl: origThumb,
      runtimeMin: Number.isFinite(Number(ep?.runtime)) && Number(ep.runtime) > 0 ? Number(ep.runtime) : undefined,
      airdate: String(ep?.airdate || '').trim() || undefined,
      summary: String(ep?.summary || '').replace(/<[^>]+>/g, '').trim() || undefined,
    });
  });
  return out;
}

async function fetchTvMazeDirect(imdbId: string, title: string): Promise<SeriesEpisodeMetaCollection | null> {
  try {
    let showData: any = null;
    let rawEps: any[] = [];
    if (imdbId) {
      const r = await fetch(`https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(imdbId)}`);
      if (r.ok) showData = await r.json();
    }
    if (!showData?.id && title) {
      const r = await fetch(`https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(title)}&embed=episodes`);
      if (r.ok) {
        showData = await r.json();
        if (Array.isArray(showData?._embedded?.episodes)) {
          rawEps = showData._embedded.episodes;
        }
      }
    }
    if (showData?.id && rawEps.length === 0) {
      const r = await fetch(`https://api.tvmaze.com/shows/${encodeURIComponent(String(showData.id))}/episodes`);
      if (r.ok) {
        const json = await r.json();
        if (Array.isArray(json)) rawEps = json;
      }
    }
    if (!showData && rawEps.length === 0) return null;
    return {
      showTitle: String(showData?.name || title),
      episodes: normalizeTvMazeDirectEpisodes(rawEps),
    };
  } catch {
    return null;
  }
}

export async function fetchClientSeriesEpisodeMeta(
  imdbIdRaw?: string | null,
  titleRaw?: string | null
): Promise<SeriesEpisodeMetaCollection | null> {
  const cleanImdb = /^tt\d+$/i.test(String(imdbIdRaw || '').trim())
    ? String(imdbIdRaw).trim().toLowerCase()
    : '';
  const cleanTitle = cleanSeriesTitleForLookup(titleRaw);
  if (!cleanImdb && !cleanTitle) return null;

  const key = `${cleanImdb}::${cleanTitle.toLowerCase()}`;
  const cached = CLIENT_EP_META_CACHE.get(key);
  if (cached) return cached;

  const existing = INFLIGHT_EP_META.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      const useDirectOnly = Capacitor.isNativePlatform() && isUsingLocalNativeBridge();
      if (!useDirectOnly) {
        const qs = new URLSearchParams();
        if (cleanImdb) qs.set('imdbId', cleanImdb);
        if (cleanTitle) qs.set('title', cleanTitle);
        const res = await fetch(buildApiUrl(`/api/metadata/series-episodes?${qs.toString()}`)).catch(() => null);
        if (res && res.ok) {
          const json = await res.json().catch(() => null);
          if (json?.status === 'ok' && json?.data && Array.isArray(json.data.episodes)) {
            const col: SeriesEpisodeMetaCollection = {
              showTitle: String(json.data.showTitle || cleanTitle),
              episodes: json.data.episodes,
            };
            if (col.episodes.length > 0) {
              CLIENT_EP_META_CACHE.set(key, col);
              return col;
            }
          }
        }
      }

      const direct = await fetchTvMazeDirect(cleanImdb, cleanTitle);
      if (direct && direct.episodes.length > 0) {
        CLIENT_EP_META_CACHE.set(key, direct);
        return direct;
      }
      return null;
    } finally {
      INFLIGHT_EP_META.delete(key);
    }
  })();

  INFLIGHT_EP_META.set(key, task);
  return task;
}

export function useSeriesEpisodeMetadata(
  movie: any | null | undefined,
  enabled = true
): {
  episodeMeta: SeriesEpisodeMetaCollection | null;
  isLoadingMeta: boolean;
} {
  const imdbId = String(movie?.imdbId || '').trim();
  const title = String(movie?.title || movie?.originalTitle || '').trim();
  const seasonsCount = Array.isArray(movie?.seasons) ? movie.seasons.length : 0;

  const cacheKey = `${imdbId.toLowerCase()}::${cleanSeriesTitleForLookup(title).toLowerCase()}`;
  const [episodeMeta, setEpisodeMeta] = useState<SeriesEpisodeMetaCollection | null>(
    () => CLIENT_EP_META_CACHE.get(cacheKey) || null
  );
  const [isLoadingMeta, setIsLoadingMeta] = useState(false);

  useEffect(() => {
    if (!enabled || seasonsCount === 0 || (!imdbId && !title)) return;

    const cached = CLIENT_EP_META_CACHE.get(cacheKey);
    if (cached) {
      setEpisodeMeta(cached);
      return;
    }

    // Check if every episode already has both an explicit thumbnail and non-generic title in Firestore
    const allPopulated = (movie?.seasons || []).every((s: any) =>
      (s?.episodes || []).every(
        (ep: any) => Boolean(extractDirectEpisodeThumbnail(ep)) && !isGenericEpisodeTitle(ep?.title)
      )
    );
    if (allPopulated) return;

    let cancelled = false;
    setIsLoadingMeta(true);
    fetchClientSeriesEpisodeMeta(imdbId, title)
      .then((res) => {
        if (!cancelled && res) {
          setEpisodeMeta(res);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingMeta(false);
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, cacheKey, imdbId, title, seasonsCount]);

  return { episodeMeta, isLoadingMeta };
}

export interface ResolvedEpisodeDisplayInfo {
  seasonNumber: number;
  episodeCodeLabel: string; // e.g. "S02 E01"
  episodeNumberLabel: string; // e.g. "01" or "1-4"
  title: string;
  thumbnailUrl: string;
  fallbackBackdropUrl: string;
  durationLabel?: string;
}

export function resolveEpisodeDisplayInfo(params: {
  movie: any;
  seasonsList: any[];
  seasonIndex: number;
  episodeIndex: number;
  episode: any;
  metaCollection: SeriesEpisodeMetaCollection | null;
}): ResolvedEpisodeDisplayInfo {
  const { movie, seasonsList, seasonIndex, episodeIndex, episode, metaCollection } = params;
  const seasonObj = seasonsList[seasonIndex];
  const seasonNumber = Number(seasonObj?.seasonNumber) || seasonIndex + 1;
  const isCompletePack = isCompleteSeasonPackEpisode(episode);
  const epNumLabel = getEpisodeDisplayLabel(episode, episodeIndex, true);
  const sPrefix = `S${String(seasonNumber).padStart(2, '0')}`;
  const episodeCodeLabel = isCompletePack || epNumLabel.toLowerCase() === 'complete'
    ? `${sPrefix} Full Season`
    : `${sPrefix} E${epNumLabel}`;

  const directThumb = extractDirectEpisodeThumbnail(episode);
  const rawStoredTitle = String(episode?.title || '').trim();
  const expanded = expandEpisodeNumbers(episode);
  const startEpNum =
    expanded.length > 0
      ? expanded[0]
      : Number(episode?.episodeNumber) > 0
      ? Math.floor(Number(episode.episodeNumber))
      : episodeIndex + 1;

  let matchedMeta: EpisodeMetaEntry | undefined;
  if (metaCollection && Array.isArray(metaCollection.episodes) && metaCollection.episodes.length > 0) {
    const eps = metaCollection.episodes;
    if (isCompletePack) {
      matchedMeta = eps.find((m) => m.season === seasonNumber && m.number === 1) || eps[0];
    } else {
      // 1. Exact (seasonNumber, episodeNumber) match
      matchedMeta = eps.find((m) => m.season === seasonNumber && m.number === startEpNum);

      // 2. Sequential cumulative index fallback (handles anime/series where TVMaze groups seasons by air year like Naruto Shippuden)
      if (!matchedMeta) {
        let cumulativeBefore = 0;
        for (let si = 0; si < seasonIndex; si++) {
          const prevEps = Array.isArray(seasonsList[si]?.episodes) ? seasonsList[si].episodes : [];
          cumulativeBefore += prevEps.length;
        }
        const absIndex = cumulativeBefore + episodeIndex + 1;
        matchedMeta =
          eps.find((m) => m.sequentialNumber === absIndex) ||
          eps.find((m) => m.number === absIndex);
      }
    }
  }

  let resolvedTitle = rawStoredTitle;
  if (isCompletePack) {
    resolvedTitle = rawStoredTitle || `Season ${seasonNumber}`;
  } else if (expanded.length > 1) {
    // Multi-episode range bundle (e.g., Episodes 1-4)
    if (!rawStoredTitle || isGenericEpisodeTitle(rawStoredTitle)) {
      resolvedTitle = matchedMeta?.title
        ? `${matchedMeta.title} (+${expanded.length - 1} more)`
        : `Episodes ${epNumLabel}`;
    }
  } else if (!rawStoredTitle || isGenericEpisodeTitle(rawStoredTitle)) {
    resolvedTitle = matchedMeta?.title || `Episode ${epNumLabel}`;
  }

  const resolvedThumb =
    directThumb ||
    matchedMeta?.thumbnailUrl ||
    matchedMeta?.originalThumbnailUrl ||
    '';

  const fallbackBackdropUrl = String(movie?.backdropUrl || movie?.posterUrl || '').trim();

  return {
    seasonNumber,
    episodeCodeLabel,
    episodeNumberLabel: epNumLabel,
    title: resolvedTitle,
    thumbnailUrl: resolvedThumb,
    fallbackBackdropUrl,
  };
}
