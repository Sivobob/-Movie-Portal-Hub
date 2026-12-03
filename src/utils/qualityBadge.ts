export type QualityBadgeValue = '4K' | '1080p' | '720p' | 'HD' | 'HDTC' | 'SD' | 'NONE';

export const HOLLYWOOD_PRINT_RE =
  /(?:^|[^a-z0-9])(?:v\d+[\s._-]*)?(?:hdtc(?:[\s._-]*rip)?|hd[\s._-]*tc|tcrip|tc[\s._-]*rip|tc|hdts(?:[\s._-]*rip)?|hd[\s._-]*ts|tsrip|ts[\s._-]*rip|ts|hdcam|hd[\s._-]*cam|camrip|cam[\s._-]*rip|cam|predvd|pre[\s._-]*dvd|prehd|pre[\s._-]*hd|pre[\s._-]*ts|dvdscr|dvd[\s._-]*scr|telesync|telecine|hq[\s._-]*rip|hqrip|s[\s._-]*print|sprint|1xbet|cinevood|cinevoo|cinewood|cinvood|holl[\s._-]*print(?:ed)?|hollywood[\s._-]*print(?:ed)?|hall[\s._-]*print|hall[\s._-]*cam|theatre[\s._-]*print|theater[\s._-]*print)(?=$|[^a-z0-9])|(?:[\[(]line[\])]|(?:^|[^a-z0-9])line[\s._-]*(?:audio|dub|rip)(?=$|[^a-z0-9])|(?:480p|720p|1080p|2160p|hevc|x264|x265|hdtc|hdts|tsrip|tc|cam|rip|hindi|eng(?:lish)?|japanese|jap|sub)[\s._-]+line(?=$|[^a-z0-9]))/i;

export function isHollywoodPrintText(text?: unknown): boolean {
  const s = String(text || '')
    .trim()
    .replace(/\.(mkv|mp4|avi|mov|webm|m4v|ts|flv|wmv|mpg|mpeg)(?=$|\s|\|)/gi, '');
  if (!s) return false;
  return HOLLYWOOD_PRINT_RE.test(s);
}

export function normalizeQualityBadge(value?: unknown): 'HD' | 'HDTC' | '4K' | 'NONE' {
  const raw = String(value || '').trim().toUpperCase();
  if (!raw || raw === 'NONE' || raw === 'NO BADGE') return 'NONE';
  if (
    raw === 'HDTC' ||
    raw === 'HOLL PRINT' ||
    raw === 'HOLL_PRINT' ||
    raw === 'HOLLYWOOD PRINT' ||
    raw === 'HOLLYWOOD_PRINT' ||
    isHollywoodPrintText(raw)
  ) {
    return 'HDTC';
  }
  if (raw === '4K' || raw === '2160P' || raw === 'UHD') {
    return '4K';
  }
  if (raw === 'HD' || raw === 'FHD' || raw === '1080P' || raw === '720P') {
    return 'HD';
  }
  return 'NONE';
}

export function isHollywoodPrintMovie(
  movie?: {
    qualityBadge?: unknown;
    printType?: unknown;
    sourceFileName?: unknown;
    sourceCaption?: unknown;
    title?: unknown;
    originalTitle?: unknown;
    description?: unknown;
  } | null
): boolean {
  if (!movie) return false;
  const normBadge = normalizeQualityBadge(movie.qualityBadge);
  if (normBadge === 'HDTC') return true;
  if (normalizeQualityBadge(movie.printType) === 'HDTC') return true;
  const sourceText = [movie.sourceFileName, movie.sourceCaption].filter(Boolean).join(' ');
  if (sourceText && isHollywoodPrintText(sourceText)) return true;
  if (normBadge === 'HD' || normBadge === '4K') return false;
  return isHollywoodPrintText(
    [
      movie.qualityBadge,
      movie.printType,
      movie.title,
      movie.originalTitle,
      movie.description,
    ]
      .filter(Boolean)
      .join(' ')
  );
}

export function getQualityTierRank(item?: any): number {
  if (isHollywoodPrintMovie(item)) return 1;
  const text = typeof item === 'string'
    ? item
    : [
        item?.qualityBadge,
        item?.quality,
        item?.sourceFileName,
        item?.sourceCaption,
        item?.title,
      ].filter(Boolean).join(' ');
  const s = text.toLowerCase();
  if (isHollywoodPrintText(s)) return 1;
  if (/\b(?:2160p|4k|uhd)\b/.test(s)) return 5;
  if (/\b(?:1080p|fhd|full[\s._-]*hd)\b/.test(s)) return 4;
  if (/\b720p\b/.test(s)) return 3;
  if (/\b(?:480p|360p|sd|dvdrip|webrip)\b/.test(s)) return 2;
  const norm = normalizeQualityBadge(item?.qualityBadge);
  if (norm === '4K') return 5;
  if (norm === 'HD') return 3.5;
  return 3;
}

/**
 * Returns the label shown directly below the Watch Now button:
 * - "Holl Print" for HDTC / CineVood / CAM / HDTS / PreDVD / Hall & Holl Print releases
 * - "4K", "HD 1080p", "HD 720p", "HD" for clean releases
 */
export function getWatchNowQualityLabel(movie?: any): string {
  if (normalizeQualityBadge(movie?.qualityBadge) === 'HD') return 'HD';
  if (normalizeQualityBadge(movie?.qualityBadge) === '4K') return '4K';
  if (isHollywoodPrintMovie(movie)) return 'Holl Print';
  const qualText = [
    movie?.qualityBadge,
    movie?.sourceFileName,
    movie?.sourceCaption,
    movie?.title,
  ].filter(Boolean).join(' ').toLowerCase();

  if (/\b(?:4k|uhd|2160p)\b/i.test(qualText)) return '4K';
  if (/\b(?:1080p|fhd)\b/i.test(qualText)) return 'HD 1080p';
  if (/\b720p\b/i.test(qualText)) return 'HD 720p';
  return 'HD';
}

export type PrintUpgradeDecision =
  | 'replace_holl_print_with_hd'
  | 'upgrade_quality_tier'
  | 'skip_holl_print_on_hd'
  | 'merge_same_tier';

export function getQualityUpgradeDecision(
  existingMovie: any,
  incomingBadgeOrQuality: any
): PrintUpgradeDecision {
  const existingRank = getQualityTierRank(existingMovie);
  const incomingRank = getQualityTierRank(incomingBadgeOrQuality);

  // 1. Hall Print -> Clean HD / 720p / 1080p / 4K
  if (existingRank === 1 && incomingRank >= 2) {
    return 'replace_holl_print_with_hd';
  }

  // 2. Incoming Hall Print onto existing Clean HD -> Strictly skip/drop
  if (existingRank >= 3 && incomingRank === 1) {
    return 'skip_holl_print_on_hd';
  }

  // 3. Resolution Upgrade: SD -> HD, 720p -> 1080p, 1080p -> 4K
  if (incomingRank > existingRank) {
    return 'upgrade_quality_tier';
  }

  return 'merge_same_tier';
}

export function getVisibleQualityBadge(
  movie?: any
): 'HOLL PRINT' | '4K' | '1080p' | '720p' | 'HD' | null {
  if (!movie) return null;
  if (isHollywoodPrintMovie(movie)) return 'HOLL PRINT';
  const s = [
    movie?.qualityBadge,
    movie?.quality,
    movie?.sourceFileName,
    movie?.sourceCaption,
    movie?.title,
  ].filter(Boolean).join(' ').toLowerCase();

  if (/\b(?:4k|uhd|2160p)\b/i.test(s)) return '4K';
  if (/\b(?:1080p|fhd)\b/i.test(s)) return '1080p';
  if (/\b720p\b/i.test(s)) return '720p';
  if (normalizeQualityBadge(movie?.qualityBadge) === 'HD') return 'HD';
  return 'HD';
}
