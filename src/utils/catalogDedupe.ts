export const EXTRA_CHANNEL_PREFIX_RE =
  /^(?:@[a-z0-9_]+[}\]]?\s*|[\[(](?:toonworld4all|deadtoons|raretoons|boimovies|runningmovieshd|streamershub|bullmovieess|akatsuki_media|eliteflix_official)[\])]\s*|Toonworld4all|DeadToons(?:\s+India)?|RareToons(?:\s+India)?|TG\s+Villa\s+Original|Netflix\s+Villa\s+Original|Villa\s+Original|Latest\s+Movies\s+Reborn|MishriMoviesHD|RunningMoviesHD|Moviezstuffofficial1|ScreenTimeBD\d*|ClipmateZone|Highway100Bittu|OlaMovies|HBMoviesFUN|SheikuCinemas|MRxFlix|Fibwatch\s*\.?\s*Com|CinephilesWBMF|cinemaa\s+boxoffice|Theprofffesorr|StarkMV|TG\s+FILMFEVE|TG\s+RShowOriginal|Tg\s+Movies\s+1stOnTG|Tg\s+Movies\s+HD|Tg\s+1stOnTG|1stOnTG|Solo\s+HDT|MoviesCounter|www\s+HTPMovies\s+(?:one|xyz|com|in)|www\s+TamilBlasters\s+(?:bond|art|one|com|in|xyz)|TamilBlasters(?:\s+bond)?|Filmy4cab(?:\s+in)?|Telegram\s+Official|1337xHD\s+Shop|Aditya\s+Case\s+Files|Enterr10\s+Bangla|ofmovie|Boimovies|Gmovies|Hub|cineverse|xyz|app)\s*[-:|]?\s*/i;

export function stripChannelPrefixesForTitle(rawTitle?: string | null): string {
  let s = String(rawTitle || '').trim();
  if (!s) return '';
  for (let i = 0; i < 5; i++) {
    const prev = s;
    s = s.replace(EXTRA_CHANNEL_PREFIX_RE, '').trim();
    s = s.replace(/^(?:MOVIE|Telegram)(?=[A-Z][a-z])/, '').trim();
    s = s.replace(/^Telegram\s+(?=Storeys\b)/i, '').trim();
    s = s.replace(/^None\s+(?=[A-Z])/i, '').trim();
    s = s.replace(/^team\s+(?=The\b)/i, '').trim();
    s = s.replace(/^Hevc\s+(?=[A-Z])/i, '').trim();
    s = s.replace(/^Tg\s+(?=[A-Z])/i, '').trim();
    s = s.replace(/^Join\s+(?:Media)?(?=[A-Z])/i, '').trim();
    s = s.replace(/\s*[–—-]\s*TG\s+RShowOfficial$/i, '').trim();
    if (s === prev) break;
  }

  // Strip duplicate repeated title (e.g. "Tule Ana Bhalobasha Tule Ana Bhalobasha" -> "Tule Ana Bhalobasha")
  const words = s.split(/\s+/);
  if (words.length >= 4 && words.length % 2 === 0) {
    const half = words.length / 2;
    const firstHalf = words.slice(0, half).join(' ').toLowerCase();
    const secondHalf = words.slice(half).join(' ').toLowerCase();
    if (firstHalf === secondHalf) {
      s = words.slice(0, half).join(' ');
    }
  }

  s = s.replace(/^SIC\s+Headquarters\s+/i, '');
  if (/^Hell\s+House\s+LLC$/i.test(s)) s = 'Hell House LLC: The Carmichael Manor';

  // Remove Wikipedia disambiguation suffixes at end
  s = s.replace(/\s*\((?:film|tv\s*series|character|miniseries|\d{4}\s+film)\)\s*$/i, '').trim();
  // Remove trailing quality/rip/language tags left from filenames
  s = s.replace(/\s+(?:576p|480p|720p|1080p|2160p|PreDVDRip|JIOTV|HDRip|WEBRip|WEB-DL|Hin\s+Eng|Dual\s+Audio|HQ)\b.*$/i, '').trim();
  // Strip FFmpeg/segment timestamps like "-00 24 23 931-01 27 46 042-00 00 00 000-01"
  s = s.replace(/-\d{2}[\s.]\d{2}[\s.]\d{2}[\s.]\d{3}(?:[-–—\s.\d]*)?$/i, '').trim();
  // Strip truncated trailing unclosed brackets/parens like " (20", " (200", " (1", " [01-09", " ("
  s = s.replace(/\s*[\[(]\s*(?:(?:19|20)?\d{0,2}|[0-9-]+)?\s*$/, '').trim();
  // If an unclosed "(" remains with a word inside (e.g. "Keertiman (Ghilli"), close it cleanly
  if (/\([^)]+$/.test(s) && !/\)/.test(s.slice(s.lastIndexOf('(')))) {
    s = `${s})`;
  }
  return s.replace(/^[-:|–—\s]+|[-:|–—\s]+$/g, '').trim();
}

export function isJunkCatalogRecord(m: any): boolean {
  if (!m || !m.id) return true;
  const rawTitle = String(m.title || '').trim();
  if (!rawTitle || rawTitle === 'undefined' || rawTitle === 'null') return true;
  if (/^[0-9a-f]{24,64}(?:\s+video\s+dashinit)?$/i.test(rawTitle)) return true;
  if (/MoviezPaid/i.test(rawTitle) || /^[A-Za-z0-9+/=_-]{16,}MoviezPaid/i.test(rawTitle)) return true;
  if (/^Combined[\s_]+Episodes$/i.test(rawTitle)) return true;
  if (/^RunningMoviesHD$/i.test(rawTitle)) return true;
  if (/^Telegram\s+Official$/i.test(rawTitle) && !/Rudra_Avatar/i.test(String(m.sourceFileName || ''))) return true;
  if (/^UNCUT\s+\d+p\b/i.test(rawTitle)) return true;
  if (/\bsample\s+\d+s\b/i.test(rawTitle) || /\bsample\s+mandaadi\b/i.test(rawTitle)) return true;
  if (/^(?:ttyy|hhg|bhvv|vvvv|hbb|th)(?:\s+part\s*0?\d+)?$/i.test(rawTitle)) return true;
  if (/\bMatch\s+Highlights\b/i.test(String(m.sourceFileName || m.sourceCaption || rawTitle))) return true;
  if (/\b\d+(?:st|nd|rd|th)\s+(?:T20I|ODI|Test)\s+Highlights\b/i.test(rawTitle)) return true;
  if (/\bTour\s+of\b.+\bHighlights\b/i.test(rawTitle)) return true;

  // Filter short non-movie music videos
  const dur = Number(m.duration || 0);
  if (
    dur > 0 &&
    dur < 600 &&
    !(Array.isArray(m.seasons) && m.seasons.length > 0) &&
    /^(?:A\s*R\s*Rahman|Pritam|Alka\s+Yagnik|Udit\s+Narayan|Kumar\s+Sanu|B\.?\s*Praak|DJ\s+Snake|Luis\s+Fonsi|Daddy\s+Yankee|Arijit\s+Singh|Mithoon|Jeet\s+Gannguli|Bobby\s+Imran|Amit\s+Trivedi|Javed\s+Mohsin|Vishal\s+Chandrashekar|Shreya\s+Ghoshal|Neha\s+Kakkar|Badshah|Yo\s+Yo\s+Honey\s+Singh|Himesh\s+Reshammiya|Atif\s+Aslam|Sonu\s+Nigam|Armaan\s+Malik|Jubin\s+Nautiyal|Darshan\s+Raval|KK\b)/i.test(
      rawTitle
    )
  ) {
    return true;
  }

  // Filter out raw camera dumps, audio track releases, and non-movie codes
  if (/^km\s*20\d{4,8}/i.test(rawTitle) || /^km\s+\d+/i.test(rawTitle)) return true;
  if (/^Studio\s+Dub$/i.test(rawTitle)) return true;
  if (/^LVR$/i.test(rawTitle)) return true;
  if (/^(?:1041|418|404)$/i.test(rawTitle)) return true;
  if (/^(?:FMSP|MSBA|MM)$/i.test(rawTitle)) return true;

  return false;
}

export function canonicalMovieTitleKey(rawTitle?: string | null): string {
  let t = stripChannelPrefixesForTitle(rawTitle);
  if (!t) return '';
  if (/^PRJPSKMHD$/i.test(t)) t = 'Projapati';
  else if (/^IMKSKMHD$/i.test(t)) t = 'Idhe Maa Katha';
  else if (/^KLJTSKMHD$/i.test(t)) t = 'Kali Jotta';
  else if (/^JUBL3SKMHD$/i.test(t)) t = 'Jubilee';
  else if (/^I2015Hin550$/i.test(t)) t = 'I';
  else if (/^CapTAMErICA$/i.test(t) || /^Captain America The First Avenger 201$/i.test(t)) {
    t = 'Captain America The First Avenger';
  } else if (/^EastofEden/i.test(t)) {
    t = 'East of Eden';
  } else if (/^Couple Friendly Romancesouth movie/i.test(t)) {
    t = 'Couple Friendly';
  } else if (/^A Marvel Television Special Presentation The(?:\s+Punisher|\s+part\d+)?$/i.test(t)) {
    t = 'The Punisher Special Presentation';
  } else if (/^Kung Fu Panda Legends Of Awesomeness/i.test(t)) {
    t = 'Kung Fu Panda Legends of Awesomeness';
  } else if (/^Agent Kim Reactivated/i.test(t)) {
    t = 'Agent Kim Reactivated';
  } else if (/^Nagabandham\b/i.test(t)) {
    t = 'Nagabandham The Secret Treasure';
  } else if (/^23 000 (?:Leben|Lives)$/i.test(t)) {
    t = '23 000 Lives';
  } else if (/^Saandrithazh\s+Sakkhi$/i.test(t) || /^Saandrithazh$/i.test(t)) {
    t = 'Saandrithazh';
  } else if (/^Varissu$/i.test(t)) {
    t = 'Varisu';
  } else if (/^vira Simha Redy$/i.test(t)) {
    t = 'Veera Simha Reddy';
  }

  return t
    .toLowerCase()
    .replace(/\((?:tv\s*series|film|movie|series|\d{4})\)/gi, ' ')
    .replace(/\baka\b.*$/i, '')
    .replace(/['’`:.,!?()[\]\-_]+/g, ' ')
    .replace(/\bpart\s+i\b/gi, 'part 1')
    .replace(
      /\b(?:240p|360p|480p|540p|720p|1080p|2160p|4k|hd|web\s*dl|webrip|nf|amzn|h264|x264|aac20|aac|hevc|mkv|mp4|vootkids|jhs|part\s*0\d+|s\d+\s*e\d+|s\d+)\b/gi,
      ' '
    )
    .replace(/\bviii\b/g, '8')
    .replace(/\bvii\b/g, '7')
    .replace(/\bvi\b/g, '6')
    .replace(/\biv\b/g, '4')
    .replace(/\biii\b/g, '3')
    .replace(/\bii\b/g, '2')
    .replace(/\bix\b/g, '9')
    .replace(/&/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSeriesLike(m: any): boolean {
  const cat = String(m?.originalCategory || m?.displayCategory || '').toLowerCase();
  return (
    String(m?.id || '').includes('_series_') ||
    cat.includes('series') ||
    (Array.isArray(m?.seasons) && m.seasons.length > 0)
  );
}

function countEpisodes(m: any): number {
  if (!Array.isArray(m?.seasons)) return 0;
  return m.seasons.reduce((acc: number, s: any) => acc + (Array.isArray(s?.episodes) ? s.episodes.length : 0), 0);
}

function isRealPoster(url?: string | null): boolean {
  const s = String(url || '').trim();
  if (!s || s === 'N/A') return false;
  if (s.startsWith('data:image/svg+xml')) return false;
  if (s.includes('images.unsplash.com/photo-1489599849927')) return false;
  return /^https?:\/\//i.test(s) || s.startsWith('/posters/');
}

function scoreRecordQuality(m: any): number {
  let score = 0;
  const rawTitle = String(m?.title || '');
  const stripped = stripChannelPrefixesForTitle(rawTitle);
  if (rawTitle && stripped === rawTitle && !/\b(?:240p|part0\d{2}|vootkids|skmhd)\b/i.test(rawTitle)) {
    score += 40;
  }
  if (/^tt\d+$/i.test(String(m?.imdbId || '').trim())) score += 35;
  const poster = String(m?.posterUrl || '').trim();
  if (/^https?:\/\//i.test(poster) && !poster.includes('images.unsplash.com/photo-1489599849927')) {
    score += 30;
  } else if (poster.startsWith('/posters/')) {
    score += 12;
  }
  if (String(m?.description || '').trim()) score += 8;
  if (String(m?.qualityBadge || '').toUpperCase() === 'HD') score += 15;
  if (String(m?.qualityBadge || '').toUpperCase() === '4K') score += 18;
  score += Math.min(40, countEpisodes(m) * 3);
  return score;
}

function mergeTwoRecords<T extends Record<string, any>>(a: T, b: T): T {
  const winner = scoreRecordQuality(a) >= scoreRecordQuality(b) ? a : b;
  const loser = winner === a ? b : a;

  const pickNonEmpty = (x: any, y: any) =>
    x !== undefined && x !== null && String(x).trim() !== '' ? x : y;

  const bestPoster = isRealPoster(winner.posterUrl)
    ? /^https?:\/\//i.test(String(winner.posterUrl))
      ? winner.posterUrl
      : isRealPoster(loser.posterUrl) && /^https?:\/\//i.test(String(loser.posterUrl))
      ? loser.posterUrl
      : winner.posterUrl
    : isRealPoster(loser.posterUrl)
    ? loser.posterUrl
    : winner.posterUrl || loser.posterUrl || '';

  const bestBackdrop = isRealPoster(winner.backdropUrl)
    ? winner.backdropUrl
    : isRealPoster(loser.backdropUrl)
    ? loser.backdropUrl
    : bestPoster;

  const mergedQualities: Record<string, string> = {
    ...(loser.videoQualities && typeof loser.videoQualities === 'object' ? loser.videoQualities : {}),
    ...(winner.videoQualities && typeof winner.videoQualities === 'object' ? winner.videoQualities : {}),
  };

  let mergedSeasons = Array.isArray(winner.seasons) ? winner.seasons : [];
  if (Array.isArray(loser.seasons) && loser.seasons.length > 0) {
    const seasonMap = new Map<number, any[]>();
    for (const src of [mergedSeasons, loser.seasons]) {
      for (const s of src) {
        const sNum = Number(s?.seasonNumber) || 1;
        const eps = seasonMap.get(sNum) || [];
        for (const ep of Array.isArray(s?.episodes) ? s.episodes : []) {
          const epUrl = String(ep?.streamUrl || '').trim();
          const epNum = Number(ep?.episodeNumber || 0);
          const dup = eps.some(
            (e: any) =>
              (epUrl && String(e?.streamUrl || '').trim() === epUrl) ||
              (epNum > 0 && Number(e?.episodeNumber) === epNum && String(e?.episodeLabel || '') === String(ep?.episodeLabel || ''))
          );
          if (!dup) eps.push(ep);
        }
        seasonMap.set(sNum, eps);
      }
    }
    mergedSeasons = Array.from(seasonMap.entries())
      .sort((x, y) => x[0] - y[0])
      .map(([seasonNumber, episodes]) => ({
        seasonNumber,
        episodes: episodes.sort((x, y) => Number(x?.episodeNumber || 0) - Number(y?.episodeNumber || 0)),
      }));
  }

  const bestBadge =
    String(winner.qualityBadge || '').toUpperCase() === 'HD' || String(loser.qualityBadge || '').toUpperCase() === 'HD'
      ? 'HD'
      : winner.qualityBadge || loser.qualityBadge;

  const minTgDate =
    Number(winner.telegramDateMs || 0) > 0 && Number(loser.telegramDateMs || 0) > 0
      ? Math.min(Number(winner.telegramDateMs), Number(loser.telegramDateMs))
      : Number(winner.telegramDateMs || loser.telegramDateMs || 0) || undefined;

  return {
    ...loser,
    ...winner,
    title: stripChannelPrefixesForTitle(winner.title) || winner.title || loser.title,
    originalTitle: stripChannelPrefixesForTitle(winner.originalTitle) || winner.originalTitle || loser.originalTitle,
    imdbId: /^tt\d+$/i.test(String(winner.imdbId || ''))
      ? winner.imdbId
      : /^tt\d+$/i.test(String(loser.imdbId || ''))
      ? loser.imdbId
      : pickNonEmpty(winner.imdbId, loser.imdbId),
    description: pickNonEmpty(winner.description, loser.description),
    director: pickNonEmpty(winner.director, loser.director),
    cast: pickNonEmpty(winner.cast, loser.cast),
    genre: pickNonEmpty(winner.genre, loser.genre),
    language: pickNonEmpty(winner.language, loser.language),
    runtime: pickNonEmpty(winner.runtime, loser.runtime),
    streamingUrl: pickNonEmpty(winner.streamingUrl, loser.streamingUrl),
    posterUrl: bestPoster,
    backdropUrl: bestBackdrop,
    videoQualities: mergedQualities,
    ...(mergedSeasons.length > 0 ? { seasons: mergedSeasons } : {}),
    ...(bestBadge ? { qualityBadge: bestBadge } : {}),
    ...(minTgDate ? { telegramDateMs: minTgDate } : {}),
  };
}

function areRecordsDuplicate(a: any, b: any): boolean {
  if (String(a.id) === String(b.id)) return true;

  const keyA = canonicalMovieTitleKey(a.title);
  const keyB = canonicalMovieTitleKey(b.title);
  const imdbA = /^tt\d+$/i.test(String(a.imdbId || '').trim()) ? String(a.imdbId).trim().toLowerCase() : '';
  const imdbB = /^tt\d+$/i.test(String(b.imdbId || '').trim()) ? String(b.imdbId).trim().toLowerCase() : '';

  const yearA = Number(a.releaseYear || 0);
  const yearB = Number(b.releaseYear || 0);
  const seriesA = isSeriesLike(a);
  const seriesB = isSeriesLike(b);

  // Same valid IMDb ID -> duplicate as long as titles aren't clearly different Chhota Bheem / unrelated films
  if (imdbA && imdbB && imdbA === imdbB) {
    if (!keyA || !keyB || keyA === keyB || keyA.includes(keyB) || keyB.includes(keyA)) {
      return true;
    }
    if (seriesA && seriesB) return true;
    // Note: if two completely different movies accidentally got the same IMDb ID (e.g., Banjara Masti vs Nawadir Ke Shehzaade), don't merge!
    const wordsA = new Set(keyA.split(' ').filter((w) => w.length >= 3));
    const wordsB = keyB.split(' ').filter((w) => w.length >= 3);
    const shared = wordsB.filter((w) => wordsA.has(w)).length;
    if (shared >= Math.max(1, Math.min(wordsA.size, wordsB.length) - 1)) {
      return true;
    }
    return false;
  }

  if (!keyA || !keyB || keyA.length < 1) return false;
  if (keyA !== keyB) return false;

  // Both have different valid IMDb IDs and years differ -> distinct remakes (e.g. Mirage 2019 vs 2025, Wrong Turn 2003 vs 2021)
  if (imdbA && imdbB && imdbA !== imdbB) {
    if (yearA && yearB && Math.abs(yearA - yearB) > 1) return false;
  }

  if (seriesA || seriesB) {
    // Obsession (2023 series) vs Obsession (2026 movie) are different!
    if (seriesA !== seriesB && yearA && yearB && Math.abs(yearA - yearB) > 1) return false;
    return true;
  }

  // Pinky Beauty Parlour had a 2016 festival premiere and 2023 theatrical release -> same film unless conflicting IMDb IDs
  if (keyA === 'pinky beauty parlour' && !(imdbA && imdbB && imdbA !== imdbB)) return true;

  if (!yearA || !yearB || yearA === 2026 || yearB === 2026) return true;
  return Math.abs(yearA - yearB) <= 2;
}

export function dedupeMoviesCatalog<T extends Record<string, any>>(items: T[]): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const filtered = items.filter((m) => !isJunkCatalogRecord(m));

  const out: T[] = [];
  const byImdb = new Map<string, number[]>();
  const byTitleKey = new Map<string, number[]>();

  for (const item of filtered) {
    const imdb = /^tt\d+$/i.test(String(item.imdbId || '').trim())
      ? String(item.imdbId).trim().toLowerCase()
      : '';
    const tKey = canonicalMovieTitleKey(item.title);

    const candidateIndices = new Set<number>();
    if (imdb && byImdb.has(imdb)) {
      for (const idx of byImdb.get(imdb)!) candidateIndices.add(idx);
    }
    if (tKey && byTitleKey.has(tKey)) {
      for (const idx of byTitleKey.get(tKey)!) candidateIndices.add(idx);
    }

    let matchedIdx = -1;
    for (const idx of candidateIndices) {
      if (areRecordsDuplicate(out[idx], item)) {
        matchedIdx = idx;
        break;
      }
    }

    if (matchedIdx >= 0) {
      out[matchedIdx] = mergeTwoRecords(out[matchedIdx], item);
      const mergedImdb = /^tt\d+$/i.test(String(out[matchedIdx].imdbId || '').trim())
        ? String(out[matchedIdx].imdbId).trim().toLowerCase()
        : '';
      if (mergedImdb) {
        const arr = byImdb.get(mergedImdb) || [];
        if (!arr.includes(matchedIdx)) {
          arr.push(matchedIdx);
          byImdb.set(mergedImdb, arr);
        }
      }
    } else {
      const idx = out.length;
      const cleanTitle = stripChannelPrefixesForTitle(item.title) || item.title;
      const cleanOrig = stripChannelPrefixesForTitle(item.originalTitle) || item.originalTitle || cleanTitle;
      out.push({
        ...item,
        title: cleanTitle,
        originalTitle: cleanOrig,
      });
      if (imdb) {
        const arr = byImdb.get(imdb) || [];
        arr.push(idx);
        byImdb.set(imdb, arr);
      }
      if (tKey) {
        const arr = byTitleKey.get(tKey) || [];
        arr.push(idx);
        byTitleKey.set(tKey, arr);
      }
    }
  }

  return out;
}
