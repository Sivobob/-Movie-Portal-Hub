import {
  fetchMetadataDetailInternal,
  InternalMetadataSearchResult,
  searchMetadataInternal,
} from './metadataRouter.ts';
import { upgradePosterUrl } from '../utils/posterUrl.ts';
import {
  AutoMatchedCandidateSummary,
  getTitleSimilarityScore,
  looksGenericTelegramName,
  mergeFinalLanguage,
  ParsedTelegramMovieMeta,
  parseTelegramMovieMeta,
  scoreImdbCandidate,
} from '../utils/telegramTitleParser.ts';

export type { ParsedTelegramMovieMeta, AutoMatchedCandidateSummary };
export { parseTelegramMovieMeta, looksGenericTelegramName };

const posterReachableCache = new Map<string, boolean>();

export async function isReachableImageUrl(url?: string | null): Promise<boolean> {
  const s = String(url || '').trim();
  if (!s || s === 'N/A' || !/^https?:\/\//i.test(s)) return false;
  if (posterReachableCache.has(s)) return posterReachableCache.get(s)!;
  const isTrustedCdn = /^https?:\/\/([^/]*\.)?(media-amazon\.com|media-imdb\.com|images-amazon\.com|image\.tmdb\.org|wikimedia\.org|mzstatic\.com|tvmaze\.com)\//i.test(s);
  try {
    let ok = isTrustedCdn;
    const resp = await fetch(s, {
      method: 'HEAD',
      headers: {
        'User-Agent': 'MoviePortalHub/3.5 (https://github.com/Sivobob/-Movie-Portal-Hub)',
      },
      signal: AbortSignal.timeout(4500),
    }).catch(() => null);
    if (resp && resp.ok) {
      const ct = String(resp.headers.get('content-type') || '').toLowerCase();
      ok = !ct || ct.startsWith('image/');
    } else if (resp && (resp.status === 404 || resp.status === 410)) {
      ok = false;
    } else if (!resp || resp.status === 405 || resp.status === 403) {
      const getResp = await fetch(s, {
        method: 'GET',
        headers: {
          Range: 'bytes=0-128',
          'User-Agent': 'MoviePortalHub/3.5 (https://github.com/Sivobob/-Movie-Portal-Hub)',
        },
        signal: AbortSignal.timeout(4500),
      }).catch(() => null);
      if (getResp && (getResp.ok || getResp.status === 206)) {
        const ct = String(getResp.headers.get('content-type') || '').toLowerCase();
        ok = !ct || ct.startsWith('image/');
      } else if (getResp && (getResp.status === 404 || getResp.status === 410)) {
        ok = false;
      }
    }
    if (posterReachableCache.size > 2000) posterReachableCache.clear();
    posterReachableCache.set(s, ok);
    return ok;
  } catch {
    return isTrustedCdn;
  }
}

export async function searchItunesPoster(
  queryTitle: string,
  parsedYear?: number | null,
  isSeries = false
): Promise<{ posterUrl: string; releaseYear: number } | null> {
  const q = String(queryTitle || '').trim();
  if (!q || q.length < 2) return null;
  try {
    const media = isSeries ? 'tvShow' : 'movie';
    const resp = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=${media}&limit=6`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (!resp.ok) return null;
    const data = await resp.json();
    const list: any[] = Array.isArray(data?.results) ? data.results : [];
    if (list.length === 0) return null;

    let best: { item: any; score: number } | null = null;
    for (const item of list) {
      const title = String(item?.trackName || item?.collectionName || '').trim();
      const art = String(item?.artworkUrl100 || item?.artworkUrl60 || '').trim();
      if (!title || !art) continue;
      const sim = getTitleSimilarityScore(title, q);
      if (sim < 40) continue;
      const itemYear = parseInt(String(item?.releaseDate || '').slice(0, 4), 10) || 0;
      let yScore = 0;
      if (parsedYear && itemYear) {
        const diff = Math.abs(itemYear - parsedYear);
        if (diff === 0) yScore = 30;
        else if (diff === 1) yScore = 15;
        else if (diff > 3) yScore = -30;
      }
      const total = sim + yScore;
      if (total >= 45 && (!best || total > best.score)) {
        best = { item, score: total };
      }
    }
    if (!best) return null;
    const hiRes = String(best.item.artworkUrl100 || best.item.artworkUrl60)
      .replace(/\/\d+x\d+bb\.(jpg|png|webp)$/i, '/1000x1000bb.jpg');
    const yr = parseInt(String(best.item?.releaseDate || '').slice(0, 4), 10) || parsedYear || 0;
    return { posterUrl: hiRes, releaseYear: yr };
  } catch {
    return null;
  }
}

export interface AutoMatchedMovieDraft {
  draftId: string;
  channelId: string;
  channelTitle: string;
  msgId: number;
  msgDateMs?: number;
  sourceMsgIds: number[];
  streamUrl: string;
  videoQualities: Record<string, string>;
  qualityBadge: '4K' | 'HD' | 'HDTC';
  durationSec: number;
  runtime: string;
  sourceFileName: string;
  sourceCaption: string;
  parsedTitle: string;
  parsedYear: number | null;
  imdbId: string;
  title: string;
  originalTitle: string;
  releaseYear: number;
  posterUrl: string;
  backdropUrl: string;
  genre: string;
  description: string;
  director: string;
  cast: string;
  language: string;
  rating: number;
  originalCategory: string;
  matchConfidence: 'high' | 'medium' | 'low';
  confidenceScore: number;
  matchReason: string;
  isSeriesEpisode: boolean;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  episodeLabel?: string;
  episodeTitle?: string;
  alternateMatches: AutoMatchedCandidateSummary[];
}

async function searchTvMazePoster(
  queryTitle: string,
  parsedYear?: number | null
): Promise<{
  title: string;
  posterUrl: string;
  backdropUrl: string;
  releaseYear: number;
  genre: string;
  description: string;
  rating: number;
} | null> {
  const q = String(queryTitle || '').trim();
  if (!q || q.length < 2) return null;
  try {
    const resp = await fetch(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(q)}`, {
      signal: AbortSignal.timeout(3500),
    });
    if (!resp.ok) return null;
    const list: any[] = await resp.json();
    if (!Array.isArray(list) || list.length === 0) return null;

    let best: { item: any; score: number } | null = null;
    for (const entry of list.slice(0, 6)) {
      const s = entry?.show;
      if (!s) continue;
      const img = String(s.image?.original || s.image?.medium || '').trim();
      if (!img) continue;
      const sim = getTitleSimilarityScore(String(s.name || ''), q);
      if (sim < 28) continue;
      const premYear = parseInt(String(s.premiered || '').slice(0, 4), 10) || 0;
      const yearBonus = parsedYear && premYear && Math.abs(premYear - parsedYear) <= 1 ? 25 : 0;
      const total = sim + yearBonus;
      if (!best || total > best.score) best = { item: s, score: total };
    }
    if (!best) return null;
    const sh = best.item;
    const posterUrl = String(sh.image?.original || sh.image?.medium || '').trim();
    const premYear = parseInt(String(sh.premiered || '').slice(0, 4), 10) || parsedYear || new Date().getFullYear();
    const summary = String(sh.summary || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return {
      title: String(sh.name || q).trim(),
      posterUrl,
      backdropUrl: posterUrl,
      releaseYear: premYear,
      genre: Array.isArray(sh.genres) && sh.genres.length > 0 ? sh.genres.slice(0, 2).join(', ') : 'Drama',
      description: summary,
      rating: Number(sh.rating?.average) || 7.8,
    };
  } catch {
    return null;
  }
}

async function tryTvMazeWithFallbacks(cleanTitle: string, parsedYear?: number | null) {
  const base = String(cleanTitle || '').trim();
  if (!base) return null;
  const tvQueries: string[] = [base];
  const cleanWords = base.split(/\s+/).filter(Boolean);
  if (cleanWords.length >= 5) {
    tvQueries.push(cleanWords.slice(0, 5).join(' '), cleanWords.slice(0, 4).join(' '), cleanWords.slice(0, 3).join(' '));
  }
  const strippedC = base.replace(/\s+(?:classic|original|uncut|combined|special)\b$/i, '').trim();
  if (strippedC && strippedC.toLowerCase() !== base.toLowerCase()) tvQueries.push(strippedC);
  if (/\bsirji\b/i.test(base) && cleanWords.length > 1) {
    tvQueries.push(`${cleanWords[0]} Babu`);
  }
  const seen = new Set<string>();
  for (const tq of tvQueries) {
    const key = tq.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const hit = await searchTvMazePoster(tq, parsedYear);
    if (hit?.posterUrl) return hit;
  }
  return null;
}

export async function resolveBestImdbMatch(
  parsed: ParsedTelegramMovieMeta
): Promise<{
  imdbId: string;
  title: string;
  originalTitle: string;
  releaseYear: number;
  posterUrl: string;
  backdropUrl: string;
  genre: string;
  description: string;
  director: string;
  cast: string;
  runtime: string;
  language: string;
  rating: number;
  originalCategory: string;
  matchConfidence: 'high' | 'medium' | 'low';
  confidenceScore: number;
  matchReason: string;
  alternateMatches: AutoMatchedCandidateSummary[];
}> {
  const currentYear = new Date().getFullYear();
  const fallbackYear =
    parsed.year && parsed.year >= 1900 && parsed.year <= currentYear ? parsed.year : 0;

  // 1. Direct IMDb ID in Telegram caption/filename
  if (parsed.explicitImdbId) {
    const detail = await fetchMetadataDetailInternal(parsed.explicitImdbId);
    if (detail.status === 'ok' && detail.data) {
      const d = detail.data;
      const poster = upgradePosterUrl(d.posterUrl, 1080) || d.posterUrl || '';
      const backdrop = upgradePosterUrl(d.backdropUrl || poster, 1280) || poster;
      const rawYear = Number(d.releaseYear) || fallbackYear;
      const clampedYear = rawYear > currentYear ? fallbackYear : rawYear;
      return {
        imdbId: d.imdbId || parsed.explicitImdbId,
        title: d.title || parsed.cleanTitle,
        originalTitle: d.originalTitle || d.title || parsed.cleanTitle,
        releaseYear: clampedYear,
        posterUrl: poster,
        backdropUrl: backdrop,
        genre: d.genre || 'Action',
        description: d.description || '',
        director: d.director || '',
        cast: d.cast || '',
        runtime: d.runtime || '',
        language: mergeFinalLanguage(d.language, parsed),
        rating: d.rating || 8.0,
        originalCategory: d.suggestedCategory || 'Bollywood Movie',
        matchConfidence: poster ? 'high' : 'medium',
        confidenceScore: poster ? 100 : 75,
        matchReason: 'Exact IMDb ID in caption',
        alternateMatches: [],
      };
    }
  }

  // 2. Build clean search queries
  const queriesToTry: string[] = [];
  if (parsed.cleanTitle && !looksGenericTelegramName(parsed.cleanTitle)) {
    // For multi-season series, bare series name finds the IMDb series entry even if caption carries a later season year
    if (parsed.isSeriesEpisode) {
      queriesToTry.push(parsed.cleanTitle);
      if (parsed.year) queriesToTry.push(`${parsed.cleanTitle} ${parsed.year}`);
    } else {
      if (parsed.year) queriesToTry.push(`${parsed.cleanTitle} ${parsed.year}`);
      queriesToTry.push(parsed.cleanTitle);
    }

    // Strip subtitle after ":" or "-" as fallback (e.g. "Pushpa 2: The Rule" -> "Pushpa 2")
    const strippedSub = parsed.cleanTitle.split(/\s*[:\-–]\s*/)[0]?.trim();
    if (strippedSub && strippedSub.length >= 3 && strippedSub.toLowerCase() !== parsed.cleanTitle.toLowerCase()) {
      queriesToTry.push(parsed.year && !parsed.isSeriesEpisode ? `${strippedSub} ${parsed.year}` : strippedSub);
    }

    // Strip "Chapter 1" / "Part 1" / "Vol 1" (e.g. "John Wick Chapter 1" -> "John Wick")
    const strippedCh1 = parsed.cleanTitle.replace(/\s+(?:chapter|part|vol(?:ume)?)\s*(?:1|i)\b$/i, '').trim();
    if (strippedCh1 && strippedCh1.length >= 3 && strippedCh1.toLowerCase() !== parsed.cleanTitle.toLowerCase()) {
      queriesToTry.push(parsed.year && !parsed.isSeriesEpisode ? `${strippedCh1} ${parsed.year}` : strippedCh1);
    }

    // Strip trailing series/edition suffix like "Classic" ("Ben 10 Classic" -> "Ben 10")
    const strippedClassic = parsed.cleanTitle.replace(/\s+(?:classic|original|uncut|combined|special)\b$/i, '').trim();
    if (strippedClassic && strippedClassic.length >= 3 && strippedClassic.toLowerCase() !== parsed.cleanTitle.toLowerCase()) {
      queriesToTry.push(strippedClassic);
    }

    // If very long combined title (e.g. "Kung Fu Panda Legends Of Awesomeness Big bro Po B"), try first 5 and last 2 words
    const titleWords = parsed.cleanTitle.split(/\s+/).filter(Boolean);
    if (titleWords.length >= 6) {
      queriesToTry.push(titleWords.slice(0, 5).join(' '));
      queriesToTry.push(titleWords.slice(0, 3).join(' '));
    } else if (titleWords.length >= 4) {
      const tail2 = titleWords.slice(-2).join(' ');
      if (tail2.length >= 4) queriesToTry.push(parsed.year ? `${tail2} ${parsed.year}` : tail2);
    }
  }

  const allCandidatesMap = new Map<string, AutoMatchedCandidateSummary>();
  let firstImdbExactYearAlias: AutoMatchedCandidateSummary | null = null;
  for (let i = 0; i < queriesToTry.length; i++) {
    const q = queriesToTry[i];
    const searchRes: InternalMetadataSearchResult = await searchMetadataInternal(q);
    for (const item of searchRes.results || []) {
      if (item?.imdbId && !allCandidatesMap.has(item.imdbId)) {
        const mapped: AutoMatchedCandidateSummary = {
          imdbId: item.imdbId,
          title: item.title,
          year: item.year,
          type: item.type,
          posterUrl: upgradePosterUrl(item.posterUrl, 1080) || item.posterUrl || '',
          cast: item.cast,
        };
        allCandidatesMap.set(item.imdbId, mapped);
        if (
          i === 0 &&
          !firstImdbExactYearAlias &&
          parsed.year &&
          Number(item.year) === parsed.year &&
          mapped.posterUrl &&
          String(item.type || '').toLowerCase() !== 'game'
        ) {
          firstImdbExactYearAlias = mapped;
        }
      }
    }
    // Stop early if first query already produced a strong scored match with a poster
    if (allCandidatesMap.size > 0 && i === 0) {
      const topFirst = Array.from(allCandidatesMap.values())
        .map((c) => ({ c, s: scoreImdbCandidate(c, parsed) }))
        .sort((a, b) => b.s - a.s)[0];
      if (topFirst && topFirst.s >= 95 && topFirst.c.posterUrl) {
        break;
      }
    }
  }

  const scoredCandidates = Array.from(allCandidatesMap.values())
    .map((cand) => ({ cand, score: scoreImdbCandidate(cand, parsed) }))
    .sort((a, b) => b.score - a.score);

  let winner = scoredCandidates[0];
  const alternateMatches = scoredCandidates.slice(0, 6).map((x) => x.cand);

  // Accept exact-year top IMDb result ONLY when IMDb itself returned <= 2 tight alias hits for a short title
  // (e.g. Bawandar -> Sandstorm 2000), NEVER when a multi-word title simply had no match and IMDb returned random movies
  let usedEnglishAlias = false;
  if (
    (!winner || winner.score < 25) &&
    firstImdbExactYearAlias &&
    allCandidatesMap.size <= 2 &&
    parsed.cleanTitle.split(/\s+/).filter(Boolean).length <= 3
  ) {
    winner = { cand: firstImdbExactYearAlias, score: 68 };
    usedEnglishAlias = true;
  }

  if (!winner || winner.score < 25) {
    // Fallback to TVMaze ONLY for series / animated / web shows missing from IMDb
    if (parsed.isSeriesEpisode) {
      const tvHit = await tryTvMazeWithFallbacks(parsed.cleanTitle || '', parsed.year);
      if (tvHit?.posterUrl) {
        return {
          imdbId: '',
          title: parsed.cleanTitle || tvHit.title,
          originalTitle: tvHit.title || parsed.cleanTitle,
          releaseYear: tvHit.releaseYear || fallbackYear,
          posterUrl: tvHit.posterUrl,
          backdropUrl: tvHit.backdropUrl,
          genre: tvHit.genre,
          description: tvHit.description,
          director: '',
          cast: '',
          runtime: '',
          language: parsed.languageHint || 'Hindi',
          rating: tvHit.rating,
          originalCategory: 'Web Series',
          matchConfidence: 'medium',
          confidenceScore: 72,
          matchReason: 'Matched HD poster via TVMaze',
          alternateMatches,
        };
      }
    } else if (parsed.cleanTitle) {
      const itunesHit = await searchItunesPoster(parsed.cleanTitle, parsed.year, false);
      if (itunesHit?.posterUrl && (await isReachableImageUrl(itunesHit.posterUrl))) {
        return {
          imdbId: '',
          title: parsed.cleanTitle,
          originalTitle: parsed.cleanTitle,
          releaseYear: itunesHit.releaseYear || fallbackYear,
          posterUrl: itunesHit.posterUrl,
          backdropUrl: itunesHit.posterUrl,
          genre: 'Action',
          description: '',
          director: '',
          cast: '',
          runtime: '',
          language: parsed.languageHint || 'Hindi',
          rating: 7.8,
          originalCategory: 'Hollywood Movie',
          matchConfidence: 'medium',
          confidenceScore: 70,
          matchReason: 'Matched HD poster via iTunes Store',
          alternateMatches,
        };
      }
    }

    return {
      imdbId: '',
      title: parsed.cleanTitle || '',
      originalTitle: parsed.cleanTitle || '',
      releaseYear: fallbackYear,
      posterUrl: '',
      backdropUrl: '',
      genre: parsed.isSeriesEpisode ? 'Drama' : 'Action',
      description: '',
      director: '',
      cast: '',
      runtime: '',
      language: parsed.languageHint || '',
      rating: 7.5,
      originalCategory: parsed.isSeriesEpisode ? 'Web Series' : 'Bollywood Movie',
      matchConfidence: 'low',
      confidenceScore: Math.max(0, winner?.score || 0),
      matchReason: 'Movie not confidently matched on IMDb — using channel poster',
      alternateMatches,
    };
  }

  // 3. Fetch complete IMDb/OMDb/Wikipedia detail for the winning candidate
  const detail = await fetchMetadataDetailInternal(winner.cand.imdbId, winner.cand.title);
  const d = detail.status === 'ok' ? detail.data : undefined;

  let bestPoster =
    upgradePosterUrl(d?.posterUrl || winner.cand.posterUrl, 1080) ||
    d?.posterUrl ||
    winner.cand.posterUrl ||
    '';

  // Reject dead 404 Amazon/IMDb URLs so Wikipedia/iTunes/Telegram fallbacks can supply a working poster
  if (bestPoster && !(await isReachableImageUrl(bestPoster))) {
    const rawFallback = d?.posterUrl || winner.cand.posterUrl || '';
    if (rawFallback !== bestPoster && (await isReachableImageUrl(rawFallback))) {
      bestPoster = rawFallback;
    } else {
      bestPoster = '';
    }
  }

  if (!bestPoster && parsed.cleanTitle) {
    const queryTitle = d?.title || winner.cand.title || parsed.cleanTitle;
    if (parsed.isSeriesEpisode) {
      const tvHit = await tryTvMazeWithFallbacks(queryTitle, parsed.year);
      if (tvHit?.posterUrl) {
        bestPoster = tvHit.posterUrl;
      }
    }
    if (!bestPoster) {
      const itunesHit = await searchItunesPoster(queryTitle, Number(d?.releaseYear || parsed.year) || null, parsed.isSeriesEpisode);
      if (itunesHit?.posterUrl && (await isReachableImageUrl(itunesHit.posterUrl))) {
        bestPoster = itunesHit.posterUrl;
      }
    }
  }
  const bestBackdrop =
    upgradePosterUrl(d?.backdropUrl || bestPoster, 1280) || bestPoster;
  if (usedEnglishAlias && parsed.cleanTitle) {
    if (d) d.title = parsed.cleanTitle;
    winner.cand.title = parsed.cleanTitle;
  }

  const candYearParsed = parseInt(String(winner.cand.year || '').slice(0, 4), 10);
  const detailYearParsed = Number(d?.releaseYear || 0);
  const rawFinalYear =
    detailYearParsed > 0 && detailYearParsed <= currentYear
      ? detailYearParsed
      : Number.isFinite(candYearParsed) && candYearParsed >= 1900 && candYearParsed <= currentYear
      ? candYearParsed
      : fallbackYear;
  const finalYear = rawFinalYear > currentYear ? fallbackYear : rawFinalYear;
  const rawSim = getTitleSimilarityScore(d?.title || winner.cand.title, parsed.cleanTitle);
  const winnerType = String(winner.cand.type || '').toLowerCase();
  const isSeriesYearMatch =
    parsed.isSeriesEpisode &&
    winnerType === 'series' &&
    Boolean(parsed.year && finalYear > 0 && finalYear <= parsed.year && parsed.year - finalYear <= 15);
  const yearMatched = Boolean(
    (parsed.year && finalYear > 0 && Math.abs(finalYear - parsed.year) <= 1) || isSeriesYearMatch
  );
  const hasPoster = Boolean(bestPoster && /^https?:\/\//i.test(bestPoster));

  let matchConfidence: 'high' | 'medium' | 'low' = 'low';
  let matchReason = 'Verify title & poster';

  if (hasPoster && rawSim >= 55 && (yearMatched || (!parsed.year && winner.score >= 82))) {
    matchConfidence = 'high';
    matchReason = yearMatched
      ? `Exact Title + Year (${finalYear}) • Verified Poster`
      : 'Strong Title Match • Verified Poster';
  } else if (hasPoster && winner.score >= 55) {
    matchConfidence = 'medium';
    matchReason = !parsed.year
      ? 'Matched without release year in filename — quick check poster'
      : 'Partial match — verify poster & year';
  } else {
    matchConfidence = 'low';
    matchReason = hasPoster ? 'Low title similarity — verify movie' : 'No poster found on IMDb';
  }

  let suggestedCategory = d?.suggestedCategory || 'Bollywood Movie';
  if (parsed.isSeriesEpisode && suggestedCategory.toLowerCase().includes('movie')) {
    suggestedCategory = suggestedCategory.toLowerCase().includes('anime') ? 'Anime Series' : 'Web Series';
  }

  const resolvedTitleRaw = d?.title || winner.cand.title;
  const resolvedSimWithParsed = getTitleSimilarityScore(resolvedTitleRaw, parsed.cleanTitle);
  const isWorkingOrForeignMismatch =
    Boolean(parsed.cleanTitle) &&
    !looksGenericTelegramName(parsed.cleanTitle) &&
    (/^untitled\b/i.test(resolvedTitleRaw) ||
      /\bproject$/i.test(resolvedTitleRaw) ||
      /^(?:suriya\s+\d+|d\d{2,3})$/i.test(resolvedTitleRaw) ||
      resolvedSimWithParsed < 26);

  const safeTitle = isWorkingOrForeignMismatch ? parsed.cleanTitle : resolvedTitleRaw;
  const safeOriginalTitle = isWorkingOrForeignMismatch
    ? parsed.cleanTitle
    : d?.originalTitle || d?.title || winner.cand.title;

  return {
    imdbId: d?.imdbId || winner.cand.imdbId,
    title: safeTitle,
    originalTitle: safeOriginalTitle,
    releaseYear: finalYear,
    posterUrl: bestPoster,
    backdropUrl: bestBackdrop,
    genre: d?.genre || 'Action',
    description: d?.description || '',
    director: d?.director || '',
    cast: d?.cast || winner.cand.cast || '',
    runtime: d?.runtime || '',
    language: mergeFinalLanguage(d?.language || 'Hindi', parsed),
    rating: Number(d?.rating) || 8.0,
    originalCategory: suggestedCategory,
    matchConfidence,
    confidenceScore: Math.max(0, Math.min(100, winner.score)),
    matchReason,
    alternateMatches,
  };
}
