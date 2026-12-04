import { isHollywoodPrintText } from './qualityBadge.ts';
import { stripChannelPrefixesForTitle } from './catalogDedupe.ts';

export interface ParsedTelegramMovieMeta {
  rawFileName: string;
  rawCaption: string;
  explicitImdbId: string | null;
  cleanTitle: string;
  groupKey: string;
  year: number | null;
  quality: '4K' | '1080p' | '720p' | '480p' | '360p' | '';
  languageHint: string;
  isHindiDubbed: boolean;
  isSeriesEpisode: boolean;
  seasonNumber: number | null;
  episodeNumber: number | null;
  episodeLabel: string;
  episodeTitle: string;
  isSampleOrClip: boolean;
  isHollywoodPrint: boolean;
}

export interface AutoMatchedCandidateSummary {
  imdbId: string;
  title: string;
  year: number | string;
  type: string;
  posterUrl: string;
  cast?: string;
}

const RELEASE_CUTOFF_RE =
  /\b(?:360p|480p|540p|576p|720p|1080p|2160p|4k|uhd|fhd|hdrip|hd[\s._-]*cam|hdcam|hdts(?:[\s._-]*rip)?|hdtc(?:[\s._-]*rip)?|ts[\s._-]*rip|tsrip|tc[\s._-]*rip|tcrip|v\d+[\s._-]*hdtc|tc|hq[\s._-]*rip|hqrip|prehd|pre[\s._-]*hd|predvd(?:rip)?|s[\s._-]*print|sprint|1xbet|telesync|telecine|predvd|camrip|cam|dvdscr|dvdrip|holl[\s._-]*print(?:ed)?|hollywood[\s._-]*print(?:ed)?|hall[\s._-]*print|cinevood|cinevoo|cinewood|cinvood|ds4k|chaupal|kableone|uplay|jiotv|moviezpaid|missproviderbot|providerbotz?|ipapkornbot\d*|skymovies?hd|skymovi|extraflix|4khdhub|eonmovies|hsubs?|web[\s._-]*dl|webdl|web[\s._-]*rip|webrip|bluray|bdrip|brrip|x264|x265|h[\s._-]*264|h[\s._-]*265|hevc|avc|av1|10bit|8bit|hi10p|aac|aac2|aac5|ac3|eac3|dd5[\s._-]*1|ddp5[\s._-]*1|dd2[\s._-]*0|dts|atmos|truehd|esub|esubs|msub|msubs|hc[\s._-]*sub|hc[\s._-]*esub|dual[\s._-]*audio|multi[\s._-]*audio|full[\s._-]+(?:hindi|dubbed|hd|movie)|hindi[\s._-]*dubbed|org[\s._-]*hindi|original[\s._-]*hindi|uncut|unrated|extended|remastered|imax|nf|amzn|dsnp|kone|sliv|hotstar|zee5|jiocinema|sonyliv|mxplayer|voot|moviesmod|vegamovies|filmyzilla|filmy4wap|hdhub4u|katmoviehd|mkvcinemas|bolly4u|bollyflix|dotmovies|hdmovie2|movies4u|pagalworld|worldfree4u|khatrimaza|toonworld4all|deadtoons|raretoons|tamilblasters|streamershub|enterr10\s+bangla|yify|rarbg|psa|flux|ntb|evo|syncopy|watch[\s._-]+online|free[\s._-]+download|download[\s._-]+now)\b/i;

const SERIES_EP_RE =
  /(?:^|[\s._\-\[(])(?:S\d{1,2}[\s._-]*E\d{1,4}|S\d{1,2}|Season[\s._-]*\d{1,2}(?:[\s._-]*(?:Ep|Episode)[\s._-]*\d{1,4})?|Episodes?[\s._-]*['’`,]*\s*[:\-–—=|]?\s*\d{1,4}|Epi?(?:sodes?)?\.?[\s._(-]*\d{1,4}|E0*\d{1,3}(?:[\s._-]*[-–—][\s._-]*E?0*\d{1,3})?|\d{1,2}x\d{1,4})(?:$|[\s._\-\])])|(?<=[^\r\n\s][ \t._\-|(\[]+)Session[ \t._-]*\d{1,2}(?=$|[\r\n \t._\-\]|)])|(?:^|[\s._\-\[(])Session[ \t]*['’`,]*[ \t]*[:\-–—=|][ \t]*\d{1,2}(?=$|[\r\n \t._\-\]|)])/i;

const SERIES_CUTOFF_RE =
  /(?:^|[\s._\-\[(])(?:S0?\d{1,2}(?:[\s._-]*E0?\d{1,4})+|S0?\d{1,2}|(?:Season|Session)[\s._-]*\d{1,2}|Episodes?[\s._-]*\d{1,4}|Epi?(?:sodes?)?\.?[\s._(-]*\d{1,4}|E0*\d{1,4}(?:[\s._-]*[-–—][\s._-]*E?0*\d{1,4})?|\d{1,2}x\d{1,4}|-\s*\d{1,4}\s*\(\s*(?:Season|Session)|\d{1,4}\s*\(\s*(?:Season|Session))\b/i;

const SERIES_EP_MASK_RE =
  /\b(?:S0?\d{1,2}(?:[\s._-]*E0?\d{1,4}(?:[\s._-]*[-–—][\s._-]*E?0?\d{1,4})?)?|(?:Episodes?|Epi|Eps?)\s*['’`,]*\s*[:\-–—=|]?\s*\(?\s*0*\d{1,4}(?:\s*[-–—]\s*0*\d{1,4})?\s*\)?|E0*\d{1,4}(?:\s*[-–—]\s*E?0*\d{1,4})?|0*\d{1,2}x0*\d{1,4})\b/gi;

const PROMO_LINE_RE =
  /(?:join\s+@|join\s+our|join\s+channel|channel\s*[:\-–—]|powered\s+by|uploaded\s+by|upload\s+by|shared\s+by|share\s*&|subscribe|t\.me\/|https?:\/\/|download\s+link|request\s+here|feedback|backup\s+channel|follow\s+us|telegram\.me|watch\s+online|click\s+here|more\s+movies|visit\s+our|copyright|dmca|disclaimer)/i;

const NON_TITLE_META_LINE_RE =
  /^(?:imdb(?:\s+rating)?|tmdb|rotten\s*tomatoes|rating|score|genre|genres|story(?:\s*line)?|plot|synopsis|overview|about|summary|tagline|cast|starring|star\s*cast|actors?|actress|director|directed\s+by|writer|written\s+by|music(?:\s+by)?|producer|produced\s+by|language|languages|audio(?:\s*tracks?)?|tracks?|voice|subtitle|subtitles|subs?|quality|format|resolution|codec|bitrate|size|file\s*size|duration|runtime|release(?:\s*(?:date|year))?|released|year|country|ott|platform|network|studio|banner|note|warning|info|screens?(?:hots?)?|links?|watch(?:\s+online)?|download|telegram|channel|backup|bot|credit|credits|uploaded(?:\s*by)?|posted(?:\s*by)?|source|rip|encoder?|episodes?(?:\s*(?:title|name))?|eps?|seasons?|sessions?|status|part|mime[\s_-]*type|file[\s_-]*(?:id|unique[\s_-]*id|size|name)|chat[\s_-]*id|channel[\s_-]*id|msg[\s_-]*id|message[\s_-]*id|document[\s_-]*id)\s*['’`,]*\s*[:\-–—=|]/i;

const EXPLICIT_TITLE_LABEL_RE =
  /^(?:movie\s*(?:name|title)?|web\s*series|anime(?:\s*series)?|series\s*(?:name|title)?|show\s*(?:name|title)?|film\s*(?:name|title)?|title|name)\s*(?:['’`,]*\s*[:\-–—=|]|['’`]\s+)\s*(.+)$/i;

const EXPLICIT_YEAR_LINE_RE =
  /^(?:release\s*)?(?:year|released|release\s*date)\s*['’`,]*\s*[:\-–—=|]\s*.*?((?:19|20)\d{2})\b/i;

const INLINE_META_CUTOFF_RE =
  /\s+(?:imdb(?:\s*rating)?|rating|genre|genres|story(?:\s*line)?|plot|synopsis|summary|cast|starring|star\s*cast|actors?|director|directed\s+by|language|languages|audio(?:\s*tracks?)?|voice|quality|resolution|duration|runtime|release\s*(?:date|year)|year|subtitles?|subs?|size|download|watch\s+online|uploaded\s*by|join\s+@?|episodes?|seasons?|sessions?|mime[\s_-]*type|file[\s_-]*id|chat[\s_-]*id|msg[\s_-]*id|message[\s_-]*id)\s*(?:['’`,]*\s*[:\-–—=|]|['’`,]\s+(?=\d|hindi|english|tamil|telugu|dubbed|dual|multi))/i;

const TRAILING_LANG_SEASON_RE =
  /\b(?:s\d{1,2}(?:[\s._-]*e\d{1,4})+|s0?\d{1,2}|e0?\d{1,4}|ep\.?\s*0*\d{1,4}|(?:season|session)\s*\d{1,2}|episodes?\s*\d{1,4}|hindi|english|tamil|telugu|malayalam|kannada|punjabi|bengali|marathi|japanese|korean|dubbed|subbed|multi|dual)\b/gi;

const ONLY_LANG_QUALITY_TOKENS_RE =
  /^(?:hindi|english|tamil|telugu|malayalam|kannada|punjabi|bengali|marathi|gujarati|bhojpuri|odia|japanese|korean|chinese|spanish|french|dual|multi|audio|dubbed|subbed|org|original|esub|esubs|msub|360p|480p|540p|720p|1080p|2160p|4k|uhd|fhd|hd|combined|complete|webrip|webdl|hdrip|bluray|hevc|x264|x265|10bit|and|\s|,|\.|\/|-)+$/i;

const MIME_TYPE_RE = /(?:^|[\s[(_|])(?:video|audio|application|image)\/[a-z0-9.+-]+(?=$|[\s\]_),.|_-])/gi;
const TG_JSON_BLOB_RE =
  /\{[^{}]*"(?:file_id|file_unique_id|mime_type|message_id|chat_id|channel_id|chat|video|document|file_name|width|height)"[^{}]*\}/gi;
const TG_TECH_FIELD_RE =
  /(?:^|[\s[(_|])(?:chat_id|channel_id|msg_id|message_id|file_id|file_unique_id|document_id|update_id|mime_type)\s*[:=]\s*[^\s,\]}"']+/gi;
const TG_NUMERIC_CHAT_ID_RE = /(?:^|[\s[(_|])-\s*100\d{5,}(?=$|[\s\]_),.|_-])/g;

export function stripDecorativeSymbols(input: string): string {
  const smallCapsMap: Record<string, string> = {
    'ᴀ': 'a', 'ʙ': 'b', 'ᴄ': 'c', 'ᴅ': 'd', 'ᴇ': 'e', 'ꜰ': 'f', 'ɢ': 'g', 'ʜ': 'h',
    'ɪ': 'i', 'ᴊ': 'j', 'ᴋ': 'k', 'ʟ': 'l', 'ᴍ': 'm', 'ɴ': 'n', 'ᴏ': 'o', 'ᴘ': 'p',
    'ǫ': 'q', 'ʀ': 'r', 'ѕ': 's', 'ᴛ': 't', 'ᴜ': 'u', 'ᴠ': 'v', 'ᴡ': 'w', 'ʏ': 'y', 'ᴢ': 'z',
  };
  return String(input || '')
    .normalize('NFKD')
    .replace(/[ᴀ-ᴢ]/g, (ch) => smallCapsMap[ch] || ch)
    .replace(
      /[\u{1F000}-\u{1FAFF}\u{2190}-\u{2BFF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}\u{2022}\u{2023}\u{2043}\u{2500}-\u{257F}★☆⭐🎬📺🔥✨👉👇━═─│┃•●◆◇■□▪▫»«›‹➤➜➞➣‼️⁉️❗❕💫🌟〽️✦]+/gu,
      ' '
    )
    .replace(/(?:^|\s)(?:>>|<<|--+)(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripFileExtension(name: string): string {
  return String(name || '').replace(/\.(mkv|mp4|avi|mov|webm|m4v|ts|flv|wmv|mpg|mpeg|srt|ass|vtt)$/i, '');
}

function stripTechnicalNoise(input: string): string {
  return String(input || '')
    .replace(TG_JSON_BLOB_RE, ' ')
    .replace(TG_TECH_FIELD_RE, ' ')
    .replace(TG_NUMERIC_CHAT_ID_RE, ' ')
    .replace(MIME_TYPE_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitGluedReleaseTokens(input: string): string {
  let s = String(input || '').trim();
  if (!s) return s;
  // Separate glued extension like "EonMoviesCommkv" -> "EonMoviesCom.mkv"
  s = s.replace(/(?<![.\s])(mkv|mp4|avi|webm|m4v)$/i, '.$1');
  // FIRST split glued quality tags ("E141080pNFWEBDL" -> "E14 1080p NFWEBDL") so greedy E\d{1,4} cannot swallow 1080/540/720
  s = s.replace(/([A-Za-z0-9])((?:360|480|540|720|1080|2160)p)/gi, '$1 $2');
  s = s.replace(/((?:360|480|540|720|1080|2160)p)([A-Za-z])/gi, '$1 $2');
  // Insert spaces around glued S01E14 / S01E09E16 / S01 tags
  s = s.replace(/([A-Za-z])(S\d{1,2}(?:E\d{1,4})+)/gi, '$1 $2');
  s = s.replace(/([A-Za-z])(S\d{1,2})(?=(?:\s*(?:360|480|540|720|1080|2160)p|NF|AMZN|WEB|HD))/gi, '$1 $2');
  s = s.replace(/(S\d{1,2}(?:E\d{1,4})*)(\d{3,4}p|NF|AMZN|WEB|HD|Hindi|English)/gi, '$1 $2');
  // If string had virtually no separators (e.g. "EastofEdenS01E01..."), split CamelCase words
  if (!/[\s._-]/.test(s) && /[a-z][A-Z]/.test(s)) {
    s = s.replace(/([a-z])([A-Z])/g, '$1 $2');
    s = s.replace(/\b(East)(of)\b/gi, '$1 $2');
  }
  return s;
}

export function cleanSingleTitleLine(rawLine: string): {
  title: string;
  year: number | null;
  hasExplicitLabel: boolean;
} {
  let preClean = String(rawLine || '').trim();
  preClean = preClean.replace(/https?:\/\/\S+/gi, ' ').replace(/t\.me\/\S+/gi, ' ');
  // Strip @channel mentions before decorative emoji stripping so "@Highway100Bittu🇮🇳Title" never glues username to title
  preClean = preClean.replace(/@[a-zA-Z0-9]+(?:_[a-zA-Z0-9]{1,16})?(?=[^\x00-\x7F])/g, ' ');
  let text = stripTechnicalNoise(stripFileExtension(splitGluedReleaseTokens(preClean)));
  text = stripDecorativeSymbols(text);

  text = text.replace(/https?:\/\/\S+/gi, ' ');
  text = text.replace(/t\.me\/\S+/gi, ' ');
  text = text.replace(
    /[\[(][^\]\)]*(?:@|~|tg\b|join|channel|club|media|movies|entertainment|bobfiles|cinehub|moviezpaid|moviezxstreamz|filmy|extra|vegamovies|hdhub4u|mkvcinemas|katmovie|bolly4u|bollyflix|toonworld4all|deadtoons|raretoons|boimovies|streamershub|bullmovieess|provider|bot)[^\]\)]*[\])]/gi,
    ' '
  );
  text = text.replace(
    /@[a-zA-Z0-9]+(?:_(?:ofmovies?|movies?|bot|official|channel|provider|hub|club|hd|vip|4u|world|flix|media|files|tv|pro|com|in|ocean|entertainment|india))?(?=[_\s\-.:|\]\)]|$)/gi,
    ' '
  );
  text = text.replace(/@[a-zA-Z0-9]{2,}(?:_[a-zA-Z0-9]{2,18})?(?=[\s\-.:|\]\)]|$)/g, ' ');
  text = text.replace(/@[a-zA-Z0-9]{2,}(?=_)/g, ' ');
  text = text.replace(/(?:^|\s)#[^\s]+/g, ' ');
  text = text.replace(/\b(?:moviezpaid(?:moviezpaid)?|missproviderbot|providerbotz?|ipapkornbot\d*)\b/gi, ' ');
  text = text.replace(/\b\d+(?:\.\d+)?\s*(?:gb|mb|kb)\b/gi, ' ');

  text = text
    .replace(
      /^(?:www\.)?(?:[a-z0-9-]+\.)+(?:com|in|net|org|xyz|club|lifestyle|site|live|hd|vip|cc|to|me|link|pro|shop|fun|top|world|info|mov|tv|rodeo|pw|ws|nl|pk|sbs|lol|bio|cam|buzz|guru|store|online|space|click|stream|watch|cloud|co)\s*[:\-–—~|_\s]+/i,
      ''
    )
    .trim();

  text = text.replace(/[._|]+/g, ' ');
  text = text.replace(/\s+/g, ' ').trim();

  for (let pass = 0; pass < 4; pass++) {
    const before = text;
    text = text
      .replace(
        /^(?:join\s+(?:us|our|now|channel)\b(?:\s+on\s+telegram)?(?:\s+[a-z0-9]{2,24})?\s*[:\-–—~|]*\s*)/i,
        ''
      )
      .replace(/^(?:tg\s*[~:|\-–—]+\s*(?:cinehub\s+media|moviesclubxyz\d*|bobfiles|providerbotz?)?\s*)/i, '')
      .replace(
        /^(?:tg|dvdwoall|m4uhd|kmmovies|moviesmod|vegamovies|hdhub4u|rd|themoviesboss|cinehub\s+media|bobfiles|dm\s+entertainment|7hitmovies(?:\s+lifestyle)?|toonworld4all|deadtoons|raretoons|enterr10\s+bangla)\s*[:\-–—~|\s]+/i,
        ''
      )
      .replace(
        /^(?:www\s+)?(?:1tamilmv|extramovies|filmy4cab|filmycab|filmyzilla|filmy4wap|filmymeet|filmywap|moviezxstreamz|fhd\s*movies|hdhub4u|4khdhub|moviesmod|vegamovies|katmoviehd|mkvcinemas|bolly4u|bollyflix|dotmovies|skymovieshd|extraflix|worldfree4u|khatrimaza|movies4u|hdmovie2|ssrmovies|uhdmovies|9xmovies|jalshamoviez|pagalmovies|tamilrockers|tamilblasters|isaimini|moviesda|kuttymovies|desiremovies|9xflix|mlwbd|hdfriday|foujimovies|southfreak|coolmoviez|mp4moviez|pagalworld|moviesverse|allmovieshub|toonworld4all)(?:\s+(?:com|in|net|org|xyz|pro|shop|live|vip|cc|to|me|info|site|club|co|uk|tv|ws|nl|rodeo|pw|bond|art))?\b[\s\-–—:~|]*/i,
        ''
      )
      .replace(
        /^(?:themoviesboss|cinehub\s+media|moviesclubxyz\d*|bobfiles|dm\s+entertainment|entertainment|streamershub|villa\s+original)\s+(?=[a-z0-9])/i,
        ''
      )
      .replace(/^[\s\-–—:~|]+/, '')
      .trim();
    text = stripChannelPrefixesForTitle(text);
    if (text === before) break;
  }

  // Strip leading list numbering ONLY when formatted as "1. Movie", "01 - Movie", or echoed "1 Dr no 1 (1962)"
  if (/\b(?:19|20)\d{2}\b/.test(text)) {
    text = text.replace(/^\d{1,2}\s*[.)\-–—:]\s+(?=[A-Za-z]{2,})/, '').trim();
    text = text.replace(/^(\d{1,2})\s+(.{2,}?)\s+\1(?=\s|$)/, '$2').trim();
  }

  let hasExplicitLabel = false;
  const labelMatch = text.match(EXPLICIT_TITLE_LABEL_RE);
  if (labelMatch) {
    hasExplicitLabel = true;
    text = labelMatch[1].trim();
  }

  const inlineMetaMatch = text.match(INLINE_META_CUTOFF_RE);
  if (inlineMetaMatch && typeof inlineMetaMatch.index === 'number' && inlineMetaMatch.index > 1) {
    text = text.slice(0, inlineMetaMatch.index).trim();
  }

  text = text.replace(/^\[[^\]]{2,40}\]\s*[:\-–—~]*\s*/g, '').trim();

  const maxValidYear = new Date().getFullYear();
  let detectedYear: number | null = null;

  // 0. Handle alternate title + year inside parens e.g. "Keertiman (Ghilli 2004)" -> "Keertiman (Ghilli)"
  const altYearParen = text.match(/^(.*?)\(([^()]{2,40}?)\s+((?:19|20)\d{2})\s*\)/);
  if (altYearParen) {
    const yr = parseInt(altYearParen[3], 10);
    if (yr >= 1940 && yr <= maxValidYear) {
      detectedYear = yr;
      text = `${altYearParen[1].trim()} (${altYearParen[2].trim()})`.trim();
    }
  }

  // 1. Prefer explicitly bracketed release year e.g. (2024) or [2024]
  if (!detectedYear) {
    const bracketYears = Array.from(text.matchAll(/[\[(]\s*((?:19|20)\d{2})\s*[\])]/g));
    for (const m of bracketYears) {
      const yr = parseInt(m[1], 10);
      if (yr >= 1940 && yr <= maxValidYear) {
        detectedYear = yr;
        const idx = m.index ?? -1;
        if (idx > 1) {
          text = text.slice(0, idx).trim();
        } else if (idx >= 0) {
          text = `${text.slice(0, idx)} ${text.slice(idx + m[0].length)}`.trim();
        }
        break;
      }
    }
  }

  // 2. Fallback: unbracketed 4-digit year ONLY AFTER masking series episode numbers (so "Episode 2001" / "E1999" is never confused with a release year)
  if (!detectedYear) {
    const maskedForYearSearch = text.replace(SERIES_EP_MASK_RE, (m) => ' '.repeat(m.length));
    const yearMatches = Array.from(maskedForYearSearch.matchAll(/\b((?:19|20)\d{2})\b/g));
    for (let i = yearMatches.length - 1; i >= 0; i--) {
      const m = yearMatches[i];
      const idx = m.index ?? 0;
      const yr = parseInt(m[1], 10);
      if (idx > 2 && yr >= 1940 && yr <= maxValidYear) {
        detectedYear = yr;
        text = text.slice(0, idx).trim();
        break;
      }
    }
  }

  // 3. Cut at series markers (S02 E01 / Season 2 / Ep 01 / E01) before general release tags
  const seriesCut = text.match(SERIES_CUTOFF_RE);
  if (seriesCut && typeof seriesCut.index === 'number' && seriesCut.index > 1) {
    text = text.slice(0, seriesCut.index);
  }

  // 4. Cut at release / quality / codec / source tags
  const cutoffMatch = text.match(RELEASE_CUTOFF_RE);
  if (cutoffMatch && typeof cutoffMatch.index === 'number' && cutoffMatch.index > 1) {
    text = text.slice(0, cutoffMatch.index);
  }

  const wordsAfterStrip = text.replace(TRAILING_LANG_SEASON_RE, ' ').replace(/\s+/g, ' ').trim();
  if (wordsAfterStrip.length >= 2) {
    text = wordsAfterStrip;
  }

  text = text
    .replace(/[\[(]\s*[\])]/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*(?:dubbed|hindi|english|tamil|telugu|dual|audio|esub|480p|720p|1080p|4k|rip|cam)[^)]*\)/gi, ' ')
    .replace(
      /\b(?:full\s+movie|hindi\s+movie|south\s+movie|english\s+movie|new\s+movie|bollywood\s+movie|hollywood\s+movie|bollywood|hollywood|web\s+series|complete\s+series|complete\s+season|all\s+episodes|watch\s+online|free\s+download|download\s+now)\b/gi,
      ' '
    )
    .replace(/\s*[\[(]\s*(?:(?:19|20)?\d{0,2}|[0-9-]+)?\s*$/, '')
    .replace(/^[\s!#*~=–—\-:;,./\\"{}]+|[\s!#*~=–—\-:;,./\\"{}]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (text.split(/\s+/).length >= 3) {
    text = text.replace(/\s+(?:480|576|720|1080|2160)$/i, '').trim();
  }
  text = stripChannelPrefixesForTitle(text);

  return { title: text, year: detectedYear, hasExplicitLabel };
}

export function parseSeriesSeasonEpisode(rawText: string): {
  seasonNumber: number | null;
  hasExplicitSeason: boolean;
  episodeNumber: number | null;
  episodeLabel: string;
  episodeTitle: string;
} {
  const norm = stripDecorativeSymbols(stripTechnicalNoise(splitGluedReleaseTokens(String(rawText || '')))).replace(/[._|]+/g, ' ');
  let seasonNumber: number | null = null;
  let hasExplicitSeason = false;
  let episodeNumber: number | null = null;
  let episodeLabel = '';

  const seRangeMatch = norm.match(
    /\bS0*(\d{1,2})\s*[-–—]?\s*E0*(\d{1,4})\s*(?:[-–—]|\s+(?=E?0*\d{1,2}\b))\s*E?0*(\d{1,4})\b/i
  );
  const validSeRange =
    seRangeMatch &&
    parseInt(seRangeMatch[2], 10) > 0 &&
    parseInt(seRangeMatch[3], 10) > parseInt(seRangeMatch[2], 10) &&
    parseInt(seRangeMatch[3], 10) - parseInt(seRangeMatch[2], 10) <= 50 &&
    parseInt(seRangeMatch[3], 10) < 1000
      ? seRangeMatch
      : null;
  const seSingle = norm.match(/\bS0*(\d{1,2})\s*[-–—]?\s*E0*(\d{1,4})\b/i);
  const xMatch = norm.match(/\b0*(\d{1,2})x0*(\d{1,4})\b/i);
  const preSeasonEp = norm.match(/\b0*(\d{1,4})\s*[-–—]?\s*\(\s*(?:Season|Session)\s*0*(\d{1,2})\b/i);
  const seasonWord =
    norm.match(/\b(?:Season\s*['’`,]*\s*[:\-–—=|]?\s*|S\s*(?=\d))0*(\d{1,2})\b/i) ||
    norm.match(/(?<=[^\r\n\s][ \t._\-|(\[]+)Session[ \t._-]*0*(\d{1,2})\b/i) ||
    norm.match(/\bSession\s*['’`,]*\s*[:\-–—=|]\s*0*(\d{1,2})\b/i);
  const epRangeMatch = norm.match(
    /\b(?:Episodes?|Epi|Eps?)\s*['’`,]*\s*[:\-–—=|]?\s*\(?\s*0*(\d{1,4})\s*(?:-|–|—|\bto\b|\s+(?=0*\d{1,3}\b))\s*0*(\d{1,4})\s*\)?/i
  );
  const validEpRange =
    epRangeMatch &&
    parseInt(epRangeMatch[1], 10) > 0 &&
    parseInt(epRangeMatch[2], 10) > parseInt(epRangeMatch[1], 10) &&
    parseInt(epRangeMatch[2], 10) - parseInt(epRangeMatch[1], 10) <= 150 &&
    parseInt(epRangeMatch[2], 10) < 1000
      ? epRangeMatch
      : null;
  const epWord = norm.match(/\b(?:Episodes?|Epi|Eps?)\s*['’`,]*\s*[:\-–—=|]?\s*\(?\s*0*(\d{1,4})\s*\)?/i);
  const standaloneEpRangeMatch = norm.match(
    /(?:^|[\s\-\[(])E0*(\d{1,3})\s*(?:[-–—]|\s+(?=E?0*\d{1,2}\b))\s*E?0*(\d{1,3})(?:$|[\s\-\]])/i
  );
  const validStandaloneEpRange =
    standaloneEpRangeMatch &&
    parseInt(standaloneEpRangeMatch[1], 10) > 0 &&
    parseInt(standaloneEpRangeMatch[2], 10) > parseInt(standaloneEpRangeMatch[1], 10) &&
    parseInt(standaloneEpRangeMatch[2], 10) - parseInt(standaloneEpRangeMatch[1], 10) <= 50
      ? standaloneEpRangeMatch
      : null;
  const standaloneEpSingle = norm.match(/(?:^|[\s\-\[(])E0*(\d{1,4})(?:$|[\s\-\]])/i);

  if (validSeRange) {
    seasonNumber = parseInt(validSeRange[1], 10);
    hasExplicitSeason = true;
    const eStart = parseInt(validSeRange[2], 10);
    const eEnd = parseInt(validSeRange[3], 10);
    episodeNumber = eStart;
    if (eEnd > eStart) episodeLabel = `${eStart}-${eEnd}`;
  } else if (seSingle && parseInt(seSingle[2], 10) > 0) {
    seasonNumber = parseInt(seSingle[1], 10);
    hasExplicitSeason = true;
    episodeNumber = parseInt(seSingle[2], 10);
  } else if (xMatch && parseInt(xMatch[2], 10) > 0) {
    seasonNumber = parseInt(xMatch[1], 10);
    hasExplicitSeason = true;
    episodeNumber = parseInt(xMatch[2], 10);
  } else if (preSeasonEp && parseInt(preSeasonEp[1], 10) > 0) {
    seasonNumber = parseInt(preSeasonEp[2], 10);
    hasExplicitSeason = true;
    episodeNumber = parseInt(preSeasonEp[1], 10);
  } else {
    if (seasonWord) {
      seasonNumber = parseInt(seasonWord[1], 10);
      hasExplicitSeason = true;
    } else if (seSingle) {
      seasonNumber = parseInt(seSingle[1], 10);
      hasExplicitSeason = true;
    }
    if (validEpRange) {
      const eStart = parseInt(validEpRange[1], 10);
      const eEnd = parseInt(validEpRange[2], 10);
      episodeNumber = eStart;
      if (eEnd > eStart) episodeLabel = `${eStart}-${eEnd}`;
    } else if (epWord && parseInt(epWord[1], 10) > 0) {
      episodeNumber = parseInt(epWord[1], 10);
    } else if (validStandaloneEpRange) {
      const eStart = parseInt(validStandaloneEpRange[1], 10);
      const eEnd = parseInt(validStandaloneEpRange[2], 10);
      episodeNumber = eStart;
      if (eEnd > eStart) episodeLabel = `${eStart}-${eEnd}`;
    } else if (standaloneEpSingle && parseInt(standaloneEpSingle[1], 10) > 0) {
      episodeNumber = parseInt(standaloneEpSingle[1], 10);
    }
  }

  if (episodeNumber !== null && episodeNumber <= 0) {
    episodeNumber = null;
    episodeLabel = '';
  }

  if (episodeNumber !== null && seasonNumber === null) {
    seasonNumber = 1;
  }

  if (
    seasonNumber !== null &&
    episodeNumber === null &&
    /\b(?:complete|combined|all[\s._-]*episodes?|full[\s._-]*season)\b/i.test(norm)
  ) {
    episodeNumber = 1;
    episodeLabel = 'Complete';
  }

  const episodeTitle =
    episodeLabel === 'Complete'
      ? 'Complete Season'
      : episodeLabel
      ? `Episodes ${episodeLabel}`
      : episodeNumber !== null
      ? `Episode ${episodeNumber}`
      : '';

  return { seasonNumber, hasExplicitSeason, episodeNumber, episodeLabel, episodeTitle };
}

export function detectQualityTag(
  text: string,
  width = 0,
  height = 0
): '4K' | '1080p' | '720p' | '480p' | '360p' | '' {
  const lower = text.toLowerCase();
  if (/\b(?:2160p|4k|uhd)\b/.test(lower)) return '4K';
  if (/\b(?:1080p|fhd)\b/.test(lower)) return '1080p';
  if (/\b720p\b/.test(lower)) return '720p';
  if (/\b480p\b/.test(lower)) return '480p';
  if (/\b360p\b/.test(lower)) return '360p';

  const maxDim = Math.max(width || 0, height || 0);
  if (maxDim >= 3400 || height >= 2000) return '4K';
  if (maxDim >= 1700 || height >= 950) return '1080p';
  if (maxDim >= 1150 || height >= 680) return '720p';
  if (maxDim >= 700 || height >= 440) return '480p';
  if (maxDim > 0) return '360p';
  return '';
}

export function detectLanguageHint(text: string): { languageHint: string; isHindiDubbed: boolean } {
  const lower = text.toLowerCase();
  const isDual = /\b(?:dual[\s._-]*audio|multi[\s._-]*audio)\b/.test(lower);
  const hasHindi = /\bhindi\b/.test(lower);
  const isHindiDubbed = /\bhindi[\s._-]*dub(?:bed)?\b/.test(lower) || (hasHindi && isDual);

  const langs: string[] = [];
  if (hasHindi) langs.push('Hindi');
  if (/\benglish\b/.test(lower)) langs.push('English');
  if (/\btamil\b/.test(lower)) langs.push('Tamil');
  if (/\btelugu\b/.test(lower)) langs.push('Telugu');
  if (/\bmalayalam\b/.test(lower)) langs.push('Malayalam');
  if (/\bkannada\b/.test(lower)) langs.push('Kannada');
  if (/\bpunjabi\b/.test(lower)) langs.push('Punjabi');
  if (/\bbengali\b/.test(lower)) langs.push('Bengali');
  if (/\bmarathi\b/.test(lower)) langs.push('Marathi');
  if (/\bjapanese\b/.test(lower)) langs.push('Japanese');
  if (/\bkorean\b/.test(lower)) langs.push('Korean');

  if (langs.length === 0 && isDual) {
    return { languageHint: 'Hindi, English', isHindiDubbed: true };
  }
  return {
    languageHint: langs.join(', '),
    isHindiDubbed,
  };
}

export function normalizeTitleKey(title: string): string {
  return String(title || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bpart\s+ii\b/g, 'part 2')
    .replace(/\bpart\s+iii\b/g, 'part 3')
    .replace(/\bpart\s+iv\b/g, 'part 4')
    .replace(/\s+ii$/g, ' 2')
    .replace(/\s+iii$/g, ' 3')
    .replace(/\s+iv$/g, ' 4')
    .trim();
}

export function looksGenericTelegramName(name: string): boolean {
  const raw = String(name || '').trim();
  if (!raw) return true;
  if (/^[0-9a-f]{24,64}$/i.test(raw)) return true;
  if (/MoviezPaid/i.test(raw) || /^[A-Za-z0-9+/=_-]{16,}MoviezPaid/i.test(raw)) return true;
  if (/^(?:combined[\s_]+episodes|runningmovieshd|telegram\s+official|uncut\s+\d+p|ttyy|hhg)$/i.test(raw)) return true;
  const clean = normalizeTitleKey(raw);
  if (!clean || clean.length < 2) return true;
  if (/^\d{1,2}$/.test(clean)) return true;
  if (/^100\d{5,}$/.test(clean)) return true;
  if (/^[0-9a-f]{24,64}$/i.test(clean.replace(/\s+/g, ''))) return true;
  if (ONLY_LANG_QUALITY_TOKENS_RE.test(clean)) return true;
  if (clean === 'session') return true;
  return /^(?:vid|video|img|document|doc|file|movie|telegram|tg|episode|episodes|season|msg|mp4|mkv|avi|webm|mime|type|year|title|name|unknown|untitled)\s*\d*$/i.test(
    clean
  );
}

export function parseTelegramMovieMeta(
  fileName: string,
  caption: string,
  width = 0,
  height = 0,
  durationSec = 0,
  sizeBytes = 0
): ParsedTelegramMovieMeta {
  const safeFileName = String(fileName || '');
  const safeCaption = String(caption || '');

  const rawLines = safeCaption
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const maxValidYear = new Date().getFullYear();
  let explicitCaptionYear: number | null = null;
  let explicitImdbId: string | null = null;
  const seasonEpisodeLines: string[] = [];
  const metaAttrLines: string[] = [];

  for (const rawLine of rawLines) {
    const plain = stripDecorativeSymbols(stripTechnicalNoise(rawLine));
    if (!plain) continue;

    if (!explicitCaptionYear) {
      const yMatch = plain.match(EXPLICIT_YEAR_LINE_RE);
      if (yMatch) {
        const yr = parseInt(yMatch[1], 10);
        if (yr >= 1940 && yr <= maxValidYear) explicitCaptionYear = yr;
      }
    }

    if (!explicitImdbId && (EXPLICIT_TITLE_LABEL_RE.test(plain) || /^imdb\b/i.test(plain))) {
      const im = plain.match(/\b(tt\d{6,10})\b/i);
      if (im) explicitImdbId = im[1].toLowerCase();
    }

    if (/^(?:seasons?|sessions?|episodes?|eps?)\s*['’`,]*\s*[:\-–—=]/i.test(plain)) {
      seasonEpisodeLines.push(plain);
    } else if (
      /^(?:language|languages|audio(?:\s*tracks?)?|voice|quality|resolution)\s*['’`,]*\s*[:\-–—=|]/i.test(plain)
    ) {
      metaAttrLines.push(plain);
    }
  }

  if (!explicitImdbId && safeFileName) {
    const im = safeFileName.match(/\b(tt\d{6,10})\b/i);
    if (im) explicitImdbId = im[1].toLowerCase();
  }

  const combinedForClipCheck = `${safeFileName}\n${safeCaption}`;
  const isMusicClip =
    durationSec > 0 &&
    durationSec < 600 &&
    /(?:arijit\s+singh|alka\s+yagnik|udit\s+narayan|kumar\s+sanu|shreya\s+ghoshal|a\.?\s*r\.?\s*rahman|b\.?\s*praak|dj\s+snake|luis\s+fonsi|daddy\s+yankee|jeet\s+gannguli|amit\s+trivedi|pritam\b|mithoon\b|\bfeat\.?\b|\(from\s+[^)]+\)|\bfrom\s+[A-Z])/i.test(
      combinedForClipCheck
    );
  const isSampleOrClip =
    /\b(?:sample|trailer|teaser|promo|intro[\s._-]*clip|match[\s._-]+highlights|\d+(?:st|nd|rd|th)[\s._-]+(?:t20i|odi|test)[\s._-]+highlights)\b/i.test(
      combinedForClipCheck
    ) ||
    isMusicClip ||
    (durationSec > 0 && durationSec < 60 && sizeBytes > 0 && sizeBytes < 5 * 1024 * 1024);

  const captionLines = rawLines.filter((l) => {
    const cleanedTech = stripTechnicalNoise(l);
    if (!cleanedTech) return false;
    const plain = stripDecorativeSymbols(cleanedTech);
    if (!plain || plain.length < 2) return false;
    if (/^\s*\{.*\}\s*$/.test(l.trim())) return false;
    if (/^[\s\-_=*~.,:;!?/\\|]+$/.test(plain)) return false;
    if (/^(?:#[^\s]+\s*)+$/.test(plain)) return false;
    if (
      PROMO_LINE_RE.test(plain) &&
      !/\b(?:19|20)\d{2}\b|\b(?:480p|720p|1080p|2160p|hdrip|web[\s._-]*dl|hdtc|hdts|tsrip|bluray)\b/i.test(plain)
    ) {
      return false;
    }
    if (/^(?:http|@|visit|follow|share|download\s+link|click\s+here)/i.test(plain)) return false;
    if (NON_TITLE_META_LINE_RE.test(plain)) return false;
    if (ONLY_LANG_QUALITY_TOKENS_RE.test(plain)) return false;
    if (/^[\[(]?\s*(?:19|20)\d{2}\s*[\])]?$/.test(plain)) return false;

    const isMediaReleaseLine =
      SERIES_EP_RE.test(plain) ||
      /\b(?:480p|720p|1080p|2160p|4k|hdrip|web[\s._-]*dl|bluray|hevc|x264|x265|hindi|audio|dual|complete)\b/i.test(
        plain
      );

    if (
      !EXPLICIT_TITLE_LABEL_RE.test(plain) &&
      !isMediaReleaseLine &&
      (plain.length > 85 || plain.split(/\s+/).length > 12) &&
      !/^\s*.{2,45}[\[(]\s*(?:19|20)\d{2}\s*[\])]/.test(plain)
    ) {
      return false;
    }
    return true;
  });

  const candidates: Array<{
    title: string;
    year: number | null;
    hasExplicitLabel: boolean;
    fromCaption: boolean;
    lineIdx: number;
    rawLine: string;
  }> = [];

  for (let i = 0; i < Math.min(captionLines.length, 6); i++) {
    const parsedLine = cleanSingleTitleLine(captionLines[i]);
    if (parsedLine.title && !looksGenericTelegramName(parsedLine.title)) {
      candidates.push({
        title: parsedLine.title,
        year: parsedLine.year,
        hasExplicitLabel: parsedLine.hasExplicitLabel,
        fromCaption: true,
        lineIdx: i,
        rawLine: captionLines[i],
      });
    }
  }

  const parsedFile = cleanSingleTitleLine(safeFileName);
  if (parsedFile.title && !looksGenericTelegramName(parsedFile.title)) {
    candidates.push({
      title: parsedFile.title,
      year: parsedFile.year,
      hasExplicitLabel: parsedFile.hasExplicitLabel,
      fromCaption: false,
      lineIdx: 99,
      rawLine: safeFileName,
    });
  }

  candidates.sort((a, b) => {
    const scoreCand = (c: typeof a) => {
      let s = 0;
      if (looksGenericTelegramName(c.title)) s -= 100;
      if (c.hasExplicitLabel) s += 45;
      if (c.year) s += 25;
      if (c.title.length >= 2 && c.title.length <= 65) s += 14;
      else if (c.title.length > 85) s -= 30;
      if (c.fromCaption) s += Math.max(2, 12 - c.lineIdx * 2);
      return s;
    };
    return scoreCand(b) - scoreCand(a);
  });

  const best = candidates[0] || { title: '', year: null, rawLine: '', fromCaption: false };

  let adjacentYear: number | null = null;
  if (rawLines.length >= 2) {
    const secondPlain = stripDecorativeSymbols(rawLines[1]);
    const adjMatch = secondPlain.match(/^[\[(]?\s*((?:19|20)\d{2})\s*[\])]?$/);
    if (adjMatch) {
      const yr = parseInt(adjMatch[1], 10);
      if (yr >= 1940 && yr <= maxValidYear) adjacentYear = yr;
    }
  }

  const fallbackYear = best.year || explicitCaptionYear || adjacentYear || parsedFile.year || null;

  const captionSeriesText = [best.fromCaption ? best.rawLine : '', ...seasonEpisodeLines]
    .filter(Boolean)
    .join('\n');
  const focusedMetaText = [best.rawLine, ...seasonEpisodeLines, ...metaAttrLines, safeFileName]
    .filter(Boolean)
    .join('\n');
  const seriesDetectionText = [captionSeriesText, safeFileName].filter(Boolean).join('\n');

  const isSeriesEpisode = SERIES_EP_RE.test(seriesDetectionText);
  const quality = detectQualityTag(focusedMetaText, width, height);
  const { languageHint, isHindiDubbed } = detectLanguageHint(focusedMetaText);

  const capEp = captionSeriesText ? parseSeriesSeasonEpisode(captionSeriesText) : null;
  const fileEp = safeFileName ? parseSeriesSeasonEpisode(safeFileName) : null;

  let finalEpisodeNumber =
    capEp && capEp.episodeNumber !== null ? capEp.episodeNumber : fileEp?.episodeNumber ?? null;

  let finalEpisodeLabel =
    capEp && capEp.episodeLabel
      ? capEp.episodeLabel
      : capEp && capEp.episodeNumber !== null
      ? ''
      : fileEp?.episodeLabel || '';

  let finalSeasonNumber: number | null = null;
  if (capEp?.hasExplicitSeason && capEp.seasonNumber !== null) {
    finalSeasonNumber = capEp.seasonNumber;
  } else if (fileEp?.hasExplicitSeason && fileEp.seasonNumber !== null) {
    finalSeasonNumber = fileEp.seasonNumber;
  } else if (capEp?.seasonNumber !== null && capEp?.seasonNumber !== undefined) {
    finalSeasonNumber = capEp.seasonNumber;
  } else if (fileEp?.seasonNumber !== null && fileEp?.seasonNumber !== undefined) {
    finalSeasonNumber = fileEp.seasonNumber;
  }

  const finalIsSeries = isSeriesEpisode || finalEpisodeNumber !== null;
  if (!finalIsSeries) {
    finalSeasonNumber = null;
  } else if (finalEpisodeNumber !== null && finalSeasonNumber === null) {
    finalSeasonNumber = 1;
  }

  if (
    finalIsSeries &&
    finalEpisodeNumber === null &&
    (durationSec >= 5400 ||
      /\b(?:complete|combined|all[\s._-]*episodes?|full[\s._-]*season)\b/i.test(seriesDetectionText))
  ) {
    finalEpisodeNumber = 1;
    finalEpisodeLabel = 'Complete';
    if (finalSeasonNumber === null) finalSeasonNumber = 1;
  }

  const finalEpisodeTitle =
    finalEpisodeLabel === 'Complete'
      ? 'Complete Season'
      : finalEpisodeLabel
      ? `Episodes ${finalEpisodeLabel}`
      : finalEpisodeNumber !== null
      ? `Episode ${finalEpisodeNumber}`
      : '';

  const cleanTitle = best.title || '';
  const normalizedGroupTitle = normalizeTitleKey(cleanTitle).replace(/\s+/g, '');
  const splitPartMatch = safeFileName.match(
    /(?:^|[.\s_-])part0*(\d{1,3})\.(?:mkv|mp4|avi|mov|webm|m4v)$|(?:^|[.\s_-])(?:cd|disc)0*([1-9])(?:\b|[._-])/i
  );
  const splitPartNum = splitPartMatch ? Number(splitPartMatch[1] || splitPartMatch[2] || 0) : 0;
  const splitSuffix = splitPartNum > 0 ? `-splitp${splitPartNum}` : '';
  const groupKey =
    finalIsSeries && normalizedGroupTitle
      ? `${normalizedGroupTitle}-s${finalSeasonNumber || 1}-e${finalEpisodeNumber || 0}${
          finalEpisodeLabel ? `-${finalEpisodeLabel}` : ''
        }`
      : explicitImdbId
      ? `imdb-${explicitImdbId}${splitSuffix}`
      : normalizedGroupTitle
      ? `${normalizedGroupTitle}${fallbackYear ? `-${fallbackYear}` : ''}${splitSuffix}`
      : '';

  const isHollywoodPrint = isHollywoodPrintText(`${safeCaption}\n${safeFileName}`);

  return {
    rawFileName: safeFileName,
    rawCaption: safeCaption,
    explicitImdbId,
    cleanTitle,
    groupKey,
    year: fallbackYear,
    quality,
    languageHint,
    isHindiDubbed,
    isSeriesEpisode: finalIsSeries,
    seasonNumber: finalSeasonNumber,
    episodeNumber: finalEpisodeNumber,
    episodeLabel: finalEpisodeLabel,
    episodeTitle: finalEpisodeTitle,
    isSampleOrClip,
    isHollywoodPrint,
  };
}

export function getTitleSimilarityScore(candidateTitle: string, queryTitle: string): number {
  const cNorm = normalizeTitleKey(candidateTitle);
  const qNorm = normalizeTitleKey(queryTitle);
  if (!cNorm || !qNorm) return 0;
  if (cNorm === qNorm) return 65;

  const cCompact = cNorm.replace(/\s+/g, '');
  const qCompact = qNorm.replace(/\s+/g, '');
  if (cCompact === qCompact) return 62;

  const stopWords = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'to', 'part', 'chapter', 'movie']);
  const cTokens = cNorm.split(/\s+/).filter((t) => t.length > 0);
  const qTokens = qNorm.split(/\s+/).filter((t) => t.length > 0);
  const cSig = cTokens.filter((t) => !stopWords.has(t));
  const qSig = qTokens.filter((t) => !stopWords.has(t));
  const useC = cSig.length > 0 ? cSig : cTokens;
  const useQ = qSig.length > 0 ? qSig : qTokens;

  let matchedQ = 0;
  for (const qt of useQ) {
    if (useC.includes(qt)) {
      matchedQ += 1;
    } else if (qt.length >= 4) {
      // Allow 1-character spelling variant like "bhai" vs "bhau" or "goldfingur" vs "goldfinger"
      const nearHit = useC.some((ct) => {
        if (Math.abs(ct.length - qt.length) > 1 || ct.length < 4) return false;
        let diff = 0;
        for (let i = 0, j = 0; i < qt.length && j < ct.length; ) {
          if (qt[i] === ct[j]) { i++; j++; }
          else {
            diff++;
            if (diff > 1) return false;
            if (qt.length > ct.length) i++;
            else if (ct.length > qt.length) j++;
            else { i++; j++; }
          }
        }
        return true;
      });
      if (nearHit) matchedQ += 0.85;
    }
  }
  const qCoverage = useQ.length > 0 ? matchedQ / useQ.length : 0;
  const cCoverage = useC.length > 0 ? matchedQ / useC.length : 0;
  const harmonic = qCoverage + cCoverage > 0 ? (2 * qCoverage * cCoverage) / (qCoverage + cCoverage) : 0;

  const qNums: string[] = qNorm.match(/\b(?:2|3|4|5|6|ii|iii|iv)\b/g) || [];
  const cNums: string[] = cNorm.match(/\b(?:2|3|4|5|6|ii|iii|iv)\b/g) || [];
  let sequelPenalty = 0;
  if (qNums.length > 0) {
    const hasMatchNum = qNums.some((n) => cNums.includes(n));
    if (!hasMatchNum) sequelPenalty = -28;
  } else if (cNums.length > 0) {
    sequelPenalty = -10;
  }

  let bonus = 0;
  if (cNorm.startsWith(qNorm) || qNorm.startsWith(cNorm)) bonus += 10;

  return Math.round(harmonic * 52 + bonus + sequelPenalty);
}

export function scoreImdbCandidate(
  candidate: AutoMatchedCandidateSummary,
  parsed: ParsedTelegramMovieMeta
): number {
  const titleSim = getTitleSimilarityScore(candidate.title, parsed.cleanTitle);
  if (titleSim < 18) return -100;
  let score = titleSim;

  const candYearNum = parseInt(String(candidate.year || '').slice(0, 4), 10);
  const typeLower = String(candidate.type || 'movie').toLowerCase();
  if (parsed.year && Number.isFinite(candYearNum)) {
    const diff = Math.abs(candYearNum - parsed.year);
    if (diff === 0) {
      score += 45;
    } else if (diff === 1) {
      score += 20;
    } else if (
      parsed.isSeriesEpisode &&
      typeLower === 'series' &&
      candYearNum <= parsed.year &&
      parsed.year - candYearNum <= 15
    ) {
      score += 25;
    } else if (diff === 2) {
      score += 0;
    } else {
      score -= 35;
    }
  } else if (Number.isFinite(candYearNum) && candYearNum >= 1950) {
    if (candYearNum >= 2000) score += 8;
  }

  if (candidate.posterUrl && candidate.posterUrl !== 'N/A' && /^https?:\/\//i.test(candidate.posterUrl)) {
    score += 20;
  } else {
    score -= 55;
  }

  if (typeLower === 'game') {
    score -= 70;
  } else if (!parsed.isSeriesEpisode) {
    if (typeLower === 'movie') score += 12;
    else if (typeLower === 'series') score -= 12;
  } else {
    if (typeLower === 'series') score += 22;
    else if (typeLower === 'movie') score -= 14;
  }

  return score;
}

export function mergeFinalLanguage(omdbLang: string, parsed: ParsedTelegramMovieMeta): string {
  const hint = parsed.languageHint;
  if (!hint) return omdbLang || 'Hindi';
  if (parsed.isHindiDubbed) {
    const hintParts = hint.split(',').map((s) => s.trim()).filter(Boolean);
    if (!hintParts.some((s) => s.toLowerCase() === 'hindi')) {
      hintParts.unshift('Hindi');
    }
    return hintParts.join(', ');
  }
  if (hint.toLowerCase().includes('hindi') && omdbLang && !omdbLang.toLowerCase().includes('hindi')) {
    return `${hint}, ${omdbLang}`;
  }
  return hint || omdbLang || 'Hindi';
}
