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
  }

  const allCandidatesMap = new Map<string, AutoMatchedCandidateSummary>();
  for (let i = 0; i < queriesToTry.length; i++) {
    const q = queriesToTry[i];
    const searchRes: InternalMetadataSearchResult = await searchMetadataInternal(q);
    for (const item of searchRes.results || []) {
      if (item?.imdbId && !allCandidatesMap.has(item.imdbId)) {
        allCandidatesMap.set(item.imdbId, {
          imdbId: item.imdbId,
          title: item.title,
          year: item.year,
          type: item.type,
          posterUrl: upgradePosterUrl(item.posterUrl, 1080) || item.posterUrl || '',
          cast: item.cast,
        });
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

  const winner = scoredCandidates[0];
  const alternateMatches = scoredCandidates.slice(0, 6).map((x) => x.cand);

  if (!winner || winner.score < 25) {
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
      matchReason: 'Movie not confidently matched on IMDb — pick poster manually',
      alternateMatches,
    };
  }

  // 3. Fetch complete IMDb/OMDb/Wikipedia detail for the winning candidate
  const detail = await fetchMetadataDetailInternal(winner.cand.imdbId, winner.cand.title);
  const d = detail.status === 'ok' ? detail.data : undefined;

  const bestPoster =
    upgradePosterUrl(d?.posterUrl || winner.cand.posterUrl, 1080) ||
    d?.posterUrl ||
    winner.cand.posterUrl ||
    '';
  const bestBackdrop =
    upgradePosterUrl(d?.backdropUrl || bestPoster, 1280) || bestPoster;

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

  return {
    imdbId: d?.imdbId || winner.cand.imdbId,
    title: d?.title || winner.cand.title,
    originalTitle: d?.originalTitle || d?.title || winner.cand.title,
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
