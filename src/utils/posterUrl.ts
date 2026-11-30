/**
 * Upgrades low-resolution IMDb/OMDb/TMDB/Unsplash poster URLs to crisp high-definition
 * variants without cropping or distortion.
 */
export function upgradePosterUrl(rawUrl?: string | null, targetWidth = 1080): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let url = rawUrl.trim();
  if (!url || url === 'N/A') return '';

  // Upgrade insecure Amazon/IMDb CDN URLs to HTTPS
  if (/^http:\/\/([^/]*\.)?(media-amazon\.com|media-imdb\.com|images-amazon\.com)/i.test(url)) {
    url = url.replace(/^http:\/\//i, 'https://');
  }

  // Amazon / IMDb CDN (m.media-amazon.com, ia.media-imdb.com, etc.)
  // Examples:
  //   ..._V1_SX300.jpg
  //   ..._V1_QL75_UX380_CR0,0,380,562_.jpg
  //   ..._V1_.jpg (which can be 15MB+ 6000px raw images)
  if (/(media-amazon\.com|media-imdb\.com|images-amazon\.com)/i.test(url) || /\._V1/i.test(url)) {
    const hdSuffix = `._V1_QL90_UX${targetWidth}_.jpg`;
    if (/\._V1[^/]*\.(jpg|jpeg|png|webp)(\?.*)?$/i.test(url)) {
      return url.replace(/\._V1[^/]*\.(jpg|jpeg|png|webp)(\?.*)?$/i, hdSuffix);
    }
    if (/(@+)\.(jpg|jpeg|png|webp)(\?.*)?$/i.test(url)) {
      return url.replace(/(@+)\.(jpg|jpeg|png|webp)(\?.*)?$/i, `$1${hdSuffix}`);
    }
  }

  // TMDB CDN (upgrade w200/w300/w342/w500 to crisp HD w780 or original)
  if (/image\.tmdb\.org\/t\/p\/(w\d+|original)\//i.test(url)) {
    const tmdbSize = targetWidth >= 1200 ? 'original' : 'w780';
    return url.replace(/\/t\/p\/(w\d+|original)\//i, `/t/p/${tmdbSize}/`);
  }

  // Unsplash fallback URLs
  if (/images\.unsplash\.com/i.test(url)) {
    let updated = url;
    if (/[?&]w=\d+/i.test(updated)) {
      updated = updated.replace(/([?&])w=\d+/i, `$1w=${Math.max(targetWidth, 1080)}`);
    }
    if (/[?&]q=\d+/i.test(updated)) {
      updated = updated.replace(/([?&])q=\d+/i, '$1q=90');
    }
    return updated;
  }

  return url;
}

export function sanitizeDisplayTitle(rawTitle?: string | null, sourceFileName?: string | null): string {
  const s = String(rawTitle || '').trim();
  if (!s || s.startsWith('{') || s.includes('update_id') || s.includes('video/') || s.includes('application/') || s.includes('tg_series_') || s.length > 100) {
    if (sourceFileName) {
      const clean = sourceFileName.replace(/\.(mkv|mp4|avi|mov|webm|m4v|ts|flv|wmv|mpg|mpeg)$/i, '').replace(/[._-]+/g, ' ').trim();
      if (clean && !clean.startsWith('{')) return clean;
    }
    return 'Featured Movie';
  }
  return s;
}

export function normalizeMoviePosters<T extends Record<string, any>>(movie: T): T {
  if (!movie) return movie;
  const cleanedTitle = sanitizeDisplayTitle(movie.title, movie.sourceFileName);
  const cleanedOriginalTitle = sanitizeDisplayTitle(movie.originalTitle, movie.sourceFileName);
  const titleLower = String(cleanedTitle || cleanedOriginalTitle || '').toLowerCase();
  const isDemonSlayer = titleLower.includes('demon slayer') || titleLower.includes('kimetsu no yaiba');

  const demonSlayerPoster = 'https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?w=800&q=80';

  const rawPoster = isDemonSlayer
    ? demonSlayerPoster
    : (movie.posterUrl && movie.posterUrl !== 'N/A' && !String(movie.posterUrl).startsWith('data:image/svg+xml'))
    ? movie.posterUrl
    : 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=800&q=80';

  const hdPoster = upgradePosterUrl(rawPoster, 1080) || rawPoster;
  const hdBackdrop = upgradePosterUrl(movie.backdropUrl || rawPoster, 1200) || hdPoster;
  
  const resolvedReleaseYear = isDemonSlayer ? 2026 : (Number(movie.releaseYear) || 2026);

  return {
    ...movie,
    title: cleanedTitle,
    originalTitle: cleanedOriginalTitle,
    releaseYear: resolvedReleaseYear,
    posterUrl: hdPoster,
    backdropUrl: hdBackdrop,
    viewsCount: Math.max(0, Math.floor(Number(movie.viewsCount || 0) || 0)),
  };
}
