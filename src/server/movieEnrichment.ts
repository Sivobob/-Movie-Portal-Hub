import { upgradePosterUrl } from '../utils/posterUrl.ts';

export interface EnrichedCastMember {
  name: string;
  character: string;
  photoUrl: string;
}

export interface EnrichedCrewMember {
  name: string;
  role: string;
  photoUrl: string;
}

export interface EnrichedRatings {
  imdb?: string;
  rottenTomatoes?: string;
  metacritic?: string;
  seriesScore?: string;
  malScore?: string;
}

export interface EnrichedMovieMetadata {
  imdbId: string;
  title: string;
  releaseYear?: number;
  runtime?: string;
  genre?: string;
  language?: string;
  ageRating?: string;
  ageLabel?: string;
  ageAdvisory?: string;
  director?: string;
  description?: string;
  posterUrl?: string;
  ratings: EnrichedRatings;
  cast: EnrichedCastMember[];
  crew: EnrichedCrewMember[];
}

export interface PersonDetailData {
  name: string;
  photoUrl: string;
  summary: string;
  description: string;
  wikiUrl?: string;
}

const ENRICH_CACHE = new Map<string, { data: EnrichedMovieMetadata; storedAt: number }>();
const PERSON_CACHE = new Map<string, { data: PersonDetailData; storedAt: number }>();
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

function getOmdbApiKey(): string {
  const custom = process.env.OMDB_API_KEY || process.env.VITE_OMDB_API_KEY;
  return custom && custom.trim().length > 0 ? custom.trim() : 'trilogy';
}

function normalizeNameKey(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function mapAgeRatingInfo(rawRated?: string | null): {
  ageRating: string;
  ageLabel: string;
  ageAdvisory: string;
} {
  const code = String(rawRated || '').trim().toUpperCase();
  if (!code || code === 'N/A' || code === 'NOT RATED' || code === 'UNRATED') {
    return { ageRating: '', ageLabel: '', ageAdvisory: '' };
  }
  if (code === 'G' || code === 'TV-G' || code === 'U') {
    return { ageRating: code, ageLabel: 'All Ages', ageAdvisory: 'Suitable for all audiences.' };
  }
  if (code === 'PG' || code === 'TV-PG' || code === 'TV-Y7') {
    return {
      ageRating: code,
      ageLabel: 'age 8+',
      ageAdvisory: 'Parental guidance suggested for younger children.',
    };
  }
  if (code === 'PG-13' || code === '12A' || code === '12' || code === 'UA' || code === 'U/A 13+') {
    return {
      ageRating: code,
      ageLabel: 'age 13+',
      ageAdvisory: 'Parents strongly cautioned; some material may be inappropriate for children under 13.',
    };
  }
  if (code === 'TV-14' || code === '14+' || code === '15') {
    return {
      ageRating: code,
      ageLabel: 'age 14+',
      ageAdvisory: 'Contains intense action, strong language, or mature themes unsuitable for children under 14.',
    };
  }
  if (code === 'R' || code === 'TV-MA' || code === '18' || code === 'A' || code === 'NC-17') {
    return {
      ageRating: code,
      ageLabel: code === 'R' ? 'age 17+' : 'age 18+',
      ageAdvisory: 'Restricted to mature audiences due to strong violence, language, or adult themes.',
    };
  }
  return {
    ageRating: code,
    ageLabel: code,
    ageAdvisory: `Official classification: ${code}`,
  };
}

function normalizeCommonsImage(url: string): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (trimmed.includes('Special:FilePath/')) {
    const https = trimmed.replace(/^http:\/\//i, 'https://');
    return https.includes('?') ? https : `${https}?width=400`;
  }
  return trimmed.replace(/^http:\/\//i, 'https://');
}

const WIKI_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'MoviePortalHub/3.5 (https://github.com/Sivobob/-Movie-Portal-Hub)',
};

function stripNestedTemplates(input: string): string {
  let out = String(input || '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^/]*\/>/gi, '')
    .replace(/<sup[^>]*>[\s\S]*?<\/sup>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  // Repeatedly strip innermost {{...}} templates so nested templates like {{lang-zh|...}} disappear cleanly
  for (let pass = 0; pass < 6; pass++) {
    const next = out.replace(/\{\{(?:nowrap|small|abbr)\s*\|([^}|]+)\}\}/gi, '$1').replace(/\{\{[^{}]*\}\}/g, '');
    if (next === out) break;
    out = next;
  }
  return out.replace(/\{\{|\}\}/g, '');
}

function cleanWikiText(raw: string): string {
  return stripNestedTemplates(raw)
    .replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, '$1')
    .replace(/''+/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitWikiListField(raw: string): string[] {
  if (!raw) return [];
  const prep = String(raw || '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^/]*\/>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\{\{\s*(?:Plainlist|Plain list|Unbulleted list|Ubl|Indented plainlist|Flatlist|Hlist)\s*\|?/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n');

  const cleaned = stripNestedTemplates(prep)
    .replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, '$1')
    .replace(/''+/g, '')
    .replace(/^\s*[*•|]+\s*/gm, '');

  return cleaned
    .split(/\n|,|\|/)
    .map((s) => s.replace(/\([^)]*\)/g, '').trim())
    .filter(
      (s) =>
        s.length > 2 &&
        !s.endsWith(':') &&
        !s.includes(':') &&
        !/^[),.;:!?'"-]/.test(s) &&
        !/^(?:unknown|various|none|n\/a|songs?|score|soundtrack|background score|music|lyrics)$/i.test(s)
    );
}

function extractInfoboxField(wikitext: string, fieldName: string): string {
  const regex = new RegExp(
    `\\|\\s*${fieldName}\\s*=\\s*([\\s\\S]*?)(?=\\n\\s*\\|\\s*[a-zA-Z0-9_]+\\s*=|\\n\\s*\\}\\}|$)`,
    'i'
  );
  const m = wikitext.match(regex);
  return m ? m[1].trim() : '';
}

function parseCastSectionWikitext(wikitext: string): Array<{ name: string; character: string }> {
  const results: Array<{ name: string; character: string }> = [];
  const seen = new Set<string>();
  const normalized = String(wikitext || '')
    .replace(/\{\{\s*(?:castlist|cast list|col-begin|col-break|col-end|div col|div col end|columns-list|plainlist|unbulleted list|ubl)[^|\n]*\|?/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n');

  const lines = normalized.split('\n');
  for (const rawLine of lines) {
    const line = rawLine.replace(/^\s*[*#:;|]+\s*/, '').trim();
    if (
      !line ||
      line.startsWith('=') ||
      line.startsWith('}}') ||
      line.startsWith('{|') ||
      line.startsWith('|-') ||
      line.startsWith('|}') ||
      line.startsWith('!') ||
      /wikitable|class=|colspan=|rowspan=/i.test(line) ||
      line.startsWith('[[File:') ||
      line.startsWith('[[Image:')
    ) {
      continue;
    }

    const strippedLine = cleanWikiText(line).replace(/\(\s*,*\s*\)/g, '').trim();
    if (!strippedLine || /^[),.;:!?\-"']/.test(strippedLine)) continue;

    // Match patterns: "Actor as Character" or "Actor – Character"
    const sepMatch = strippedLine.match(/^(.+?)\s+(?:as|–|—|-|:)\s+(.+)$/i);
    const actorRaw = sepMatch ? sepMatch[1] : strippedLine;
    const charRaw = sepMatch ? sepMatch[2] : '';

    // Avoid matching full narrative prose sentences that aren't cast bullets
    if (!sepMatch && !rawLine.trim().startsWith('*') && strippedLine.split(/\s+/).length > 5) {
      continue;
    }
    if (sepMatch && actorRaw.split(/\s+/).length > 6) {
      continue;
    }

    const actor = actorRaw.replace(/[,.;:]+$/, '').trim();
    const character = charRaw
      .split(',')[0]
      .replace(/\[.*?\]/g, '')
      .replace(/\(\s*\)/g, '')
      .replace(/[.,;]+$/, '')
      .trim();

    if (!actor || actor.length < 3 || actor.length > 55) continue;
    if (/^[),.;:!?'"-]/.test(actor) || actor.endsWith(':')) continue;
    if (/^(?:cast|main cast|supporting|cameo|voice|voices|references|see also|notes|uncredited)$/i.test(actor)) continue;
    const key = normalizeNameKey(actor);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    results.push({
      name: actor,
      character: character.slice(0, 70),
    });
    if (results.length >= 60) break;
  }
  return results;
}

async function fetchWikipediaPersonThumbnails(names: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const uniqueNames = Array.from(new Set(names.map((n) => n.trim()).filter(Boolean))).slice(0, 70);
  if (uniqueNames.length === 0) return map;

  const chunks: string[][] = [];
  for (let i = 0; i < uniqueNames.length; i += 45) {
    chunks.push(uniqueNames.slice(i, i + 45));
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const titlesParam = chunk.join('|');
        const url =
          `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(titlesParam)}` +
          `&prop=pageimages&piprop=thumbnail&pithumbsize=400&pilicense=any&redirects=1&origin=*&format=json`;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5000);
        const res = await fetch(url, {
          signal: ctrl.signal,
          headers: WIKI_HEADERS,
        }).finally(() => clearTimeout(timer));
        if (!res.ok) return;
        const json = await res.json();

        const normMap = new Map<string, string>();
        for (const n of json?.query?.normalized || []) {
          normMap.set(n.to, n.from);
        }
        const redirectMap = new Map<string, string>();
        for (const r of json?.query?.redirects || []) {
          redirectMap.set(r.to, normMap.get(r.from) || r.from);
        }

        const pages = Object.values(json?.query?.pages || {}) as any[];
        for (const page of pages) {
          const thumb = String(page?.thumbnail?.source || '')
            .replace(/[?&]utm_[^&]+/g, '')
            .trim();
          if (!thumb) continue;
          const pageTitle = String(page?.title || '').trim();
          const originalName = redirectMap.get(pageTitle) || normMap.get(pageTitle) || pageTitle;
          map.set(normalizeNameKey(pageTitle), thumb);
          map.set(normalizeNameKey(originalName), thumb);
        }
      } catch {}
    })
  );

  return map;
}

async function fetchWikidataByImdb(imdbId: string): Promise<{
  cast: EnrichedCastMember[];
  crew: EnrichedCrewMember[];
} | null> {
  if (!/^tt\d+$/i.test(imdbId)) return null;
  const sparql = `
SELECT ?roleType ?personLabel ?charLabel ?img ?ord WHERE {
  ?film wdt:P345 "${imdbId}" .
  {
    ?film p:P161 ?stmt .
    ?stmt ps:P161 ?person .
    BIND("cast" AS ?roleType)
    OPTIONAL { ?stmt pq:P453 ?char . }
    OPTIONAL { ?stmt pq:P1545 ?ord . }
    OPTIONAL { ?person wdt:P18 ?img . }
  } UNION {
    VALUES (?prop ?roleType) {
      (wdt:P57 "Director")
      (wdt:P58 "Writer")
      (wdt:P162 "Producer")
      (wdt:P86 "Music Composer")
      (wdt:P344 "Cinematographer")
      (wdt:P1040 "Editor")
    }
    ?film ?prop ?person .
    OPTIONAL { ?person wdt:P18 ?img . }
  }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
LIMIT 90
  `.trim();

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5500);
    const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        Accept: 'application/sparql-results+json',
        'User-Agent': 'MoviePortalHub/3.5 (https://github.com/Sivobob/-Movie-Portal-Hub)',
      },
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const json = await res.json();
    const rows = Array.isArray(json?.results?.bindings) ? json.results.bindings : [];

    const castRaw: Array<EnrichedCastMember & { ord: number }> = [];
    const castSeen = new Set<string>();
    const crewMap = new Map<string, { name: string; roles: Set<string>; photoUrl: string }>();

    for (const row of rows) {
      const roleType = String(row.roleType?.value || '').trim();
      const name = String(row.personLabel?.value || '').trim();
      if (!name || /^Q\d+$/.test(name)) continue;
      const photoUrl = normalizeCommonsImage(row.img?.value || '');

      if (roleType === 'cast') {
        const key = normalizeNameKey(name);
        if (!key || castSeen.has(key)) continue;
        castSeen.add(key);
        const charRaw = String(row.charLabel?.value || '').trim();
        const character = /^Q\d+$/.test(charRaw) ? '' : charRaw;
        const ord = parseInt(String(row.ord?.value || '9999'), 10);
        castRaw.push({
          name,
          character,
          photoUrl,
          ord: Number.isFinite(ord) ? ord : 9999,
        });
      } else if (roleType) {
        const key = normalizeNameKey(name);
        if (!key) continue;
        const existing = crewMap.get(key);
        if (existing) {
          existing.roles.add(roleType);
          if (!existing.photoUrl && photoUrl) existing.photoUrl = photoUrl;
        } else {
          crewMap.set(key, { name, roles: new Set([roleType]), photoUrl });
        }
      }
    }

    castRaw.sort((a, b) => a.ord - b.ord);
    const cast: EnrichedCastMember[] = castRaw.map(({ name, character, photoUrl }) => ({
      name,
      character,
      photoUrl,
    }));
    const crew: EnrichedCrewMember[] = Array.from(crewMap.values()).map((c) => ({
      name: c.name,
      role: Array.from(c.roles).join(' / '),
      photoUrl: c.photoUrl,
    }));

    return { cast, crew };
  } catch {
    return null;
  }
}

async function fetchWikipediaRichCastAndCrew(
  title: string,
  year?: string | number
): Promise<{
  cast: EnrichedCastMember[];
  crew: EnrichedCrewMember[];
  rottenTomatoes?: string;
  runtime?: string;
  description?: string;
  director?: string;
} | null> {
  const cleanTitle = String(title || '').replace(/\(\d{4}\)/g, '').trim();
  if (!cleanTitle) return null;

  try {
    const yearStr = year ? String(year).slice(0, 4) : '';
    const searchQ = yearStr ? `${cleanTitle} ${yearStr} film OR series` : `${cleanTitle} film OR series`;
    const searchUrl =
      `https://en.wikipedia.org/w/api.php?action=query&generator=search` +
      `&gsrsearch=${encodeURIComponent(searchQ)}&gsrlimit=6` +
      `&prop=description|extracts&exintro=1&explaintext=1&exchars=400&origin=*&format=json`;

    const ctrl1 = new AbortController();
    const timer1 = setTimeout(() => ctrl1.abort(), 5000);
    const searchRes = await fetch(searchUrl, {
      signal: ctrl1.signal,
      headers: WIKI_HEADERS,
    }).finally(() => clearTimeout(timer1));
    if (!searchRes.ok) return null;

    const searchData = await searchRes.json();
    const pages = Object.values(searchData?.query?.pages || {}) as any[];
    if (pages.length === 0) return null;

    const titleWords = cleanTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((w) => w.length >= 2);

    let bestPage: any = null;
    let bestScore = -1;
    for (const p of pages) {
      const pTitle = String(p.title || '');
      const pDesc = String(p.description || '');
      const pExt = String(p.extract || '');
      const combined = `${pTitle} ${pDesc} ${pExt.slice(0, 220)}`.toLowerCase();
      if (/^(list of|soundtrack|discography|characters in)/i.test(pTitle)) continue;
      const isMedia = /\b(film|movie|television series|tv series|web series|miniseries|anime)\b/i.test(combined);
      if (!isMedia) continue;

      let score = 0;
      const pTitleLow = pTitle.toLowerCase();
      for (const w of titleWords) {
        if (pTitleLow.includes(w)) score += 3;
      }
      if (yearStr && combined.includes(yearStr)) score += 4;
      if (pTitleLow.replace(/\s*\([^)]*\)/g, '').trim() === cleanTitle.toLowerCase()) score += 5;
      if (score > bestScore) {
        bestScore = score;
        bestPage = p;
      }
    }

    if (!bestPage?.title) return null;
    const pageTitle = String(bestPage.title);

    // Fetch sections & section 0 infobox in parallel
    const [sectionsJson, sec0Json] = await Promise.all([
      fetch(
        `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(pageTitle)}&prop=sections&origin=*&format=json`,
        { headers: WIKI_HEADERS }
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(
        `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(pageTitle)}&section=0&prop=wikitext&origin=*&format=json`,
        { headers: WIKI_HEADERS }
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);

    const sections: any[] = Array.isArray(sectionsJson?.parse?.sections) ? sectionsJson.parse.sections : [];
    const castSec = sections.find((s) => /^(cast|voice cast|cast and characters|starring)$/i.test(String(s.line || '').trim()));
    const receptionSec = sections.find((s) => /^(reception|critical response|critical reception|reviews)$/i.test(String(s.line || '').trim()));

    const [castSecJson, receptionSecJson] = await Promise.all([
      castSec?.index
        ? fetch(
            `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(pageTitle)}&section=${encodeURIComponent(castSec.index)}&prop=wikitext&origin=*&format=json`,
            { headers: WIKI_HEADERS }
          )
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null),
      receptionSec?.index
        ? fetch(
            `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(pageTitle)}&section=${encodeURIComponent(receptionSec.index)}&prop=wikitext&origin=*&format=json`,
            { headers: WIKI_HEADERS }
          )
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const infoboxWikitext = String(sec0Json?.parse?.wikitext?.['*'] || '');
    const castWikitext = String(castSecJson?.parse?.wikitext?.['*'] || '');
    const receptionWikitext = String(receptionSecJson?.parse?.wikitext?.['*'] || '');

    // Extract RT percentage if present in reception wikitext
    let rottenTomatoes: string | undefined;
    if (receptionWikitext) {
      const rtMatch = receptionWikitext.match(/Rotten Tomatoes[^.]{0,160}?\b(\d{1,3})%/i);
      if (rtMatch) {
        const pct = parseInt(rtMatch[1], 10);
        if (pct >= 0 && pct <= 100) rottenTomatoes = `${pct}%`;
      }
    }

    // Parse cast
    const castItems: Array<{ name: string; character: string }> = castWikitext
      ? parseCastSectionWikitext(castWikitext)
      : [];

    const infoboxStars = splitWikiListField(extractInfoboxField(infoboxWikitext, 'starring'));
    const seenCast = new Set(castItems.map((c) => normalizeNameKey(c.name)));
    for (const star of infoboxStars) {
      const k = normalizeNameKey(star);
      if (k && !seenCast.has(k)) {
        seenCast.add(k);
        castItems.push({ name: star, character: '' });
      }
    }

    // Parse crew from infobox
    const crewMap = new Map<string, { name: string; roles: Set<string> }>();
    const addCrewRole = (fieldNames: string[], roleLabel: string) => {
      for (const f of fieldNames) {
        const names = splitWikiListField(extractInfoboxField(infoboxWikitext, f));
        for (const n of names) {
          const k = normalizeNameKey(n);
          if (!k) continue;
          const existing = crewMap.get(k);
          if (existing) existing.roles.add(roleLabel);
          else crewMap.set(k, { name: n, roles: new Set([roleLabel]) });
        }
      }
    };

    addCrewRole(['director'], 'Director');
    addCrewRole(['writer', 'screenplay'], 'Writer');
    addCrewRole(['story'], 'Story');
    addCrewRole(['producer'], 'Producer');
    addCrewRole(['music', 'composer'], 'Music Composer');
    addCrewRole(['cinematography'], 'Cinematographer');
    addCrewRole(['editing'], 'Editor');

    const directors = splitWikiListField(extractInfoboxField(infoboxWikitext, 'director'));
    const rawRuntime = extractInfoboxField(infoboxWikitext, 'runtime');
    const rtM = rawRuntime.match(/(\d{2,3})\s*(?:min|minutes)/i);

    return {
      cast: castItems.map((c) => ({ ...c, photoUrl: '' })),
      crew: Array.from(crewMap.values()).map((c) => ({
        name: c.name,
        role: Array.from(c.roles).join(' / '),
        photoUrl: '',
      })),
      rottenTomatoes,
      runtime: rtM ? `${rtM[1]} min` : undefined,
      description: String(bestPage.extract || '').trim() || undefined,
      director: directors.length > 0 ? directors.join(', ') : undefined,
    };
  } catch {
    return null;
  }
}

async function fetchTvMazeDetails(title: string): Promise<{
  cast: EnrichedCastMember[];
  crew: EnrichedCrewMember[];
  score?: string;
  runtime?: string;
  genre?: string;
  description?: string;
  language?: string;
} | null> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);
    const res = await fetch(
      `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(title)}&embed[]=cast&embed[]=crew`,
      { signal: ctrl.signal, headers: { Accept: 'application/json' } }
    ).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const data = await res.json();
    const castArr = Array.isArray(data?._embedded?.cast) ? data._embedded.cast : [];
    const crewArr = Array.isArray(data?._embedded?.crew) ? data._embedded.crew : [];

    const cast: EnrichedCastMember[] = [];
    const seenC = new Set<string>();
    for (const c of castArr) {
      const name = String(c?.person?.name || '').trim();
      const k = normalizeNameKey(name);
      if (!name || !k || seenC.has(k)) continue;
      seenC.add(k);
      cast.push({
        name,
        character: String(c?.character?.name || '').trim(),
        photoUrl: String(c?.person?.image?.medium || c?.person?.image?.original || '').trim(),
      });
    }

    const crewMap = new Map<string, { name: string; roles: Set<string>; photoUrl: string }>();
    for (const cr of crewArr) {
      const name = String(cr?.person?.name || '').trim();
      const role = String(cr?.type || '').trim();
      const k = normalizeNameKey(name);
      if (!name || !role || !k) continue;
      const photo = String(cr?.person?.image?.medium || cr?.person?.image?.original || '').trim();
      const ex = crewMap.get(k);
      if (ex) {
        ex.roles.add(role);
        if (!ex.photoUrl && photo) ex.photoUrl = photo;
      } else {
        crewMap.set(k, { name, roles: new Set([role]), photoUrl: photo });
      }
    }

    const summary = String(data?.summary || '').replace(/<[^>]+>/g, '').trim();
    const ratingVal = Number(data?.rating?.average || 0);
    return {
      cast,
      crew: Array.from(crewMap.values()).map((x) => ({
        name: x.name,
        role: Array.from(x.roles).join(' / '),
        photoUrl: x.photoUrl,
      })),
      score: ratingVal > 0 ? ratingVal.toFixed(1) : undefined,
      runtime: data?.averageRuntime ? `${data.averageRuntime} min` : undefined,
      genre: Array.isArray(data?.genres) && data.genres.length > 0 ? data.genres.join(', ') : undefined,
      description: summary || undefined,
      language: data?.language || undefined,
    };
  } catch {
    return null;
  }
}

export interface SeriesEpisodeMetaItem {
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

export interface SeriesEpisodesMetadataResult {
  showTitle: string;
  showId?: number;
  imdbId?: string;
  episodes: SeriesEpisodeMetaItem[];
}

const SERIES_EPISODES_CACHE = new Map<
  string,
  { data: SeriesEpisodesMetadataResult; storedAt: number }
>();

export async function fetchSeriesEpisodesMetadata(params: {
  imdbId?: string;
  title?: string;
}): Promise<SeriesEpisodesMetadataResult> {
  const rawImdb = String(params.imdbId || '').trim();
  const cleanImdb = /^tt\d+$/i.test(rawImdb) ? rawImdb.toLowerCase() : '';
  const cleanTitle = String(params.title || '').replace(/\(\d{4}\)/g, '').trim();
  if (!cleanImdb && !cleanTitle) {
    return { showTitle: '', episodes: [] };
  }

  const cacheKey = `${cleanImdb}::${cleanTitle.toLowerCase()}`;
  const cached = SERIES_EPISODES_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.storedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  const normalizeTvMazeEpisodes = (rawEps: any[]): SeriesEpisodeMetaItem[] => {
    const out: SeriesEpisodeMetaItem[] = [];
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
  };

  let showData: any = null;
  let episodesRaw: any[] = [];

  try {
    if (cleanImdb) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const lookupRes = await fetch(
        `https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(cleanImdb)}`,
        { signal: ctrl.signal, headers: { Accept: 'application/json' } }
      ).finally(() => clearTimeout(timer));
      if (lookupRes.ok) {
        showData = await lookupRes.json();
      }
    }

    if (!showData?.id && cleanTitle) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5500);
      const searchRes = await fetch(
        `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(cleanTitle)}&embed=episodes`,
        { signal: ctrl.signal, headers: { Accept: 'application/json' } }
      ).finally(() => clearTimeout(timer));
      if (searchRes.ok) {
        showData = await searchRes.json();
        if (Array.isArray(showData?._embedded?.episodes)) {
          episodesRaw = showData._embedded.episodes;
        }
      }
    }

    if (showData?.id && episodesRaw.length === 0) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6000);
      const epRes = await fetch(
        `https://api.tvmaze.com/shows/${encodeURIComponent(String(showData.id))}/episodes`,
        { signal: ctrl.signal, headers: { Accept: 'application/json' } }
      ).finally(() => clearTimeout(timer));
      if (epRes.ok) {
        const json = await epRes.json();
        if (Array.isArray(json)) episodesRaw = json;
      }
    }
  } catch {}

  const result: SeriesEpisodesMetadataResult = {
    showTitle: String(showData?.name || cleanTitle),
    showId: showData?.id ? Number(showData.id) : undefined,
    imdbId: cleanImdb || showData?.externals?.imdb || undefined,
    episodes: normalizeTvMazeEpisodes(episodesRaw),
  };

  SERIES_EPISODES_CACHE.set(cacheKey, { data: result, storedAt: Date.now() });
  return result;
}

export async function enrichMovieMetadata(params: {
  imdbId?: string;
  title?: string;
  year?: string | number;
  type?: string;
  fallbackCast?: string;
  fallbackDirector?: string;
}): Promise<EnrichedMovieMetadata> {
  const rawImdb = String(params.imdbId || '').trim();
  const cleanImdb = /^tt\d+$/i.test(rawImdb) ? rawImdb.toLowerCase() : '';
  const cleanTitle = String(params.title || '').replace(/\(\d{4}\)/g, '').trim();
  const yearNum = parseInt(String(params.year || '').slice(0, 4), 10);
  const yearStr = Number.isFinite(yearNum) && yearNum >= 1900 ? String(yearNum) : '';
  const contentType = String(params.type || '').toLowerCase();

  const cacheKey = `${cleanImdb}::${cleanTitle.toLowerCase()}::${yearStr}::${contentType}`;
  const cached = ENRICH_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.storedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  const omdbKey = getOmdbApiKey();
  const fetchOmdb = async () => {
    const urls: string[] = [];
    if (cleanImdb) {
      urls.push(`https://www.omdbapi.com/?apikey=${encodeURIComponent(omdbKey)}&i=${encodeURIComponent(cleanImdb)}&plot=full`);
    }
    if (cleanTitle) {
      if (yearStr) {
        urls.push(
          `https://www.omdbapi.com/?apikey=${encodeURIComponent(omdbKey)}&t=${encodeURIComponent(cleanTitle)}&y=${encodeURIComponent(yearStr)}&plot=full`
        );
      }
      urls.push(
        `https://www.omdbapi.com/?apikey=${encodeURIComponent(omdbKey)}&t=${encodeURIComponent(cleanTitle)}&plot=full`
      );
    }
    for (const u of urls) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5000);
        const r = await fetch(u, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
        if (!r.ok) continue;
        const j = await r.json();
        if (j && j.Response === 'True') return j;
      } catch {}
    }
    return null;
  };

  const isSeriesType = contentType.includes('series') || contentType.includes('tv');

  // Run OMDb, Wikipedia, Wikidata (if imdbId known), TVMaze (if series) in parallel
  const [omdbData, wikiData, directWikidata, tvMazeData] = await Promise.all([
    fetchOmdb(),
    cleanTitle ? fetchWikipediaRichCastAndCrew(cleanTitle, yearStr) : Promise.resolve(null),
    cleanImdb ? fetchWikidataByImdb(cleanImdb) : Promise.resolve(null),
    isSeriesType && cleanTitle ? fetchTvMazeDetails(cleanTitle) : Promise.resolve(null),
  ]);

  const resolvedImdbId = cleanImdb || (omdbData?.imdbID ? String(omdbData.imdbID).toLowerCase() : '');
  const wikidataData =
    directWikidata || (resolvedImdbId && !cleanImdb ? await fetchWikidataByImdb(resolvedImdbId) : null);

  // Extract ratings
  const ratings: EnrichedRatings = {};
  if (omdbData?.imdbRating && omdbData.imdbRating !== 'N/A') {
    ratings.imdb = String(omdbData.imdbRating).trim();
  }
  if (Array.isArray(omdbData?.Ratings)) {
    for (const r of omdbData.Ratings) {
      const src = String(r?.Source || '');
      const val = String(r?.Value || '').trim();
      if (!val || val === 'N/A') continue;
      if (src.includes('Rotten Tomatoes')) ratings.rottenTomatoes = val;
      else if (src.includes('Metacritic')) ratings.metacritic = val.split('/')[0];
      else if (src.includes('Internet Movie Database') && !ratings.imdb) {
        ratings.imdb = val.split('/')[0];
      }
    }
  }
  if (!ratings.rottenTomatoes && wikiData?.rottenTomatoes) {
    ratings.rottenTomatoes = wikiData.rottenTomatoes;
  }
  if (!ratings.metacritic && omdbData?.Metascore && omdbData.Metascore !== 'N/A') {
    ratings.metacritic = String(omdbData.Metascore).trim();
  }
  if (tvMazeData?.score) {
    ratings.seriesScore = tvMazeData.score;
  }

  // Age rating
  const ageInfo = mapAgeRatingInfo(omdbData?.Rated);

  // Merge Cast: Wikipedia Cast section (best character ordering) + Wikidata + TVMaze + OMDb Actors + fallbackCast
  const castMap = new Map<string, EnrichedCastMember>();
  const addCastList = (items: Array<{ name: string; character?: string; photoUrl?: string }>) => {
    for (const item of items) {
      const name = String(item.name || '').trim();
      const key = normalizeNameKey(name);
      if (!name || !key || name.length < 2) continue;
      const existing = castMap.get(key);
      if (existing) {
        if (!existing.character && item.character) existing.character = item.character;
        if (!existing.photoUrl && item.photoUrl) existing.photoUrl = item.photoUrl;
      } else {
        castMap.set(key, {
          name,
          character: String(item.character || '').trim(),
          photoUrl: String(item.photoUrl || '').trim(),
        });
      }
    }
  };

  if (isSeriesType && tvMazeData?.cast && tvMazeData.cast.length > 0) {
    addCastList(tvMazeData.cast);
  }
  if (wikiData?.cast) addCastList(wikiData.cast);
  if (wikidataData?.cast) addCastList(wikidataData.cast);
  if (!isSeriesType && tvMazeData?.cast) addCastList(tvMazeData.cast);
  if (omdbData?.Actors && omdbData.Actors !== 'N/A') {
    addCastList(
      String(omdbData.Actors)
        .split(',')
        .map((n) => ({ name: n.trim(), character: '', photoUrl: '' }))
    );
  }
  if (params.fallbackCast) {
    addCastList(
      String(params.fallbackCast)
        .split(/[,/|]/)
        .map((n) => ({ name: n.trim(), character: '', photoUrl: '' }))
    );
  }

  // Merge Crew: Wikidata + Wikipedia Infobox + TVMaze + OMDb Director/Writer + fallbackDirector
  const crewMap = new Map<string, { name: string; roles: Set<string>; photoUrl: string }>();
  const addCrewItem = (nameRaw: string, roleRaw: string, photoRaw = '') => {
    const name = String(nameRaw || '').replace(/\([^)]*\)/g, '').trim();
    const role = String(roleRaw || '').trim();
    const key = normalizeNameKey(name);
    if (!name || !role || !key || /^n\/a$/i.test(name)) return;
    const ex = crewMap.get(key);
    if (ex) {
      role
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((r) => ex.roles.add(r));
      if (!ex.photoUrl && photoRaw) ex.photoUrl = photoRaw;
    } else {
      crewMap.set(key, {
        name,
        roles: new Set(
          role
            .split('/')
            .map((s) => s.trim())
            .filter(Boolean)
        ),
        photoUrl: photoRaw,
      });
    }
  };

  for (const c of wikidataData?.crew || []) addCrewItem(c.name, c.role, c.photoUrl);
  for (const c of wikiData?.crew || []) addCrewItem(c.name, c.role, c.photoUrl);
  for (const c of tvMazeData?.crew || []) addCrewItem(c.name, c.role, c.photoUrl);
  if (omdbData?.Director && omdbData.Director !== 'N/A') {
    String(omdbData.Director)
      .split(',')
      .forEach((d) => addCrewItem(d, 'Director'));
  }
  if (omdbData?.Writer && omdbData.Writer !== 'N/A') {
    String(omdbData.Writer)
      .split(',')
      .forEach((w) => addCrewItem(w, 'Writer'));
  }
  if (params.fallbackDirector) {
    String(params.fallbackDirector)
      .split(',')
      .forEach((d) => addCrewItem(d, 'Director'));
  }

  const mergedCast = Array.from(castMap.values());
  const mergedCrew: EnrichedCrewMember[] = Array.from(crewMap.values()).map((c) => ({
    name: c.name,
    role: Array.from(c.roles).join(' / '),
    photoUrl: c.photoUrl,
  }));

  // Fetch Wikipedia portrait thumbnails for all cast & crew members missing photos
  const namesNeedingPhotos = [
    ...mergedCast.filter((c) => !c.photoUrl).map((c) => c.name),
    ...mergedCrew.filter((c) => !c.photoUrl).map((c) => c.name),
  ];
  if (namesNeedingPhotos.length > 0) {
    const thumbMap = await fetchWikipediaPersonThumbnails(namesNeedingPhotos);
    for (const c of mergedCast) {
      if (!c.photoUrl) {
        c.photoUrl = thumbMap.get(normalizeNameKey(c.name)) || '';
      }
    }
    for (const cr of mergedCrew) {
      if (!cr.photoUrl) {
        cr.photoUrl = thumbMap.get(normalizeNameKey(cr.name)) || '';
      }
    }
  }

  // Also include crew roles inside cast entries? No, keep Cast & Crew cleanly separated matching tabs.
  const director =
    (omdbData?.Director && omdbData.Director !== 'N/A' ? String(omdbData.Director) : '') ||
    wikiData?.director ||
    params.fallbackDirector ||
    '';

  const result: EnrichedMovieMetadata = {
    imdbId: resolvedImdbId,
    title: omdbData?.Title || cleanTitle,
    releaseYear:
      (omdbData?.Year && parseInt(String(omdbData.Year).slice(0, 4), 10)) ||
      (Number.isFinite(yearNum) ? yearNum : undefined),
    runtime:
      (omdbData?.Runtime && omdbData.Runtime !== 'N/A' ? omdbData.Runtime : '') ||
      wikiData?.runtime ||
      tvMazeData?.runtime ||
      undefined,
    genre:
      (omdbData?.Genre && omdbData.Genre !== 'N/A' ? omdbData.Genre : '') ||
      tvMazeData?.genre ||
      undefined,
    language:
      (omdbData?.Language && omdbData.Language !== 'N/A' ? omdbData.Language : '') ||
      tvMazeData?.language ||
      undefined,
    ageRating: ageInfo.ageRating || undefined,
    ageLabel: ageInfo.ageLabel || undefined,
    ageAdvisory: ageInfo.ageAdvisory || undefined,
    director: director || undefined,
    description:
      (omdbData?.Plot && omdbData.Plot !== 'N/A' ? omdbData.Plot : '') ||
      tvMazeData?.description ||
      wikiData?.description ||
      undefined,
    posterUrl:
      omdbData?.Poster && omdbData.Poster !== 'N/A'
        ? upgradePosterUrl(omdbData.Poster, 1080)
        : undefined,
    ratings,
    cast: mergedCast,
    crew: mergedCrew,
  };

  ENRICH_CACHE.set(cacheKey, { data: result, storedAt: Date.now() });
  return result;
}

export async function fetchPersonDetail(name: string): Promise<PersonDetailData> {
  const clean = String(name || '').trim();
  const key = normalizeNameKey(clean);
  if (!clean || !key) {
    return { name: clean, photoUrl: '', summary: '', description: '' };
  }

  const cached = PERSON_CACHE.get(key);
  if (cached && Date.now() - cached.storedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  try {
    const url =
      `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(clean)}` +
      `&prop=pageimages|description|extracts|info&inprop=url&exintro=1&explaintext=1&exchars=750` +
      `&piprop=thumbnail&pithumbsize=500&pilicense=any&redirects=1&origin=*&format=json`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: WIKI_HEADERS,
    }).finally(() => clearTimeout(timer));

    if (res.ok) {
      const json = await res.json();
      const pages = Object.values(json?.query?.pages || {}) as any[];
      const page = pages.find((p) => p && p.missing === undefined);
      if (page) {
        const result: PersonDetailData = {
          name: String(page.title || clean),
          photoUrl: String(page.thumbnail?.source || '').replace(/[?&]utm_[^&]+/g, ''),
          summary: String(page.extract || '').trim(),
          description: String(page.description || '').trim(),
          wikiUrl: String(page.fullurl || ''),
        };
        PERSON_CACHE.set(key, { data: result, storedAt: Date.now() });
        return result;
      }
    }
  } catch {}

  return { name: clean, photoUrl: '', summary: '', description: '' };
}
