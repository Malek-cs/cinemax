// Stream sources ("gateways") shared by the player API and the admin pages.
//
// A gateway is a pair of URL patterns. These placeholders are replaced when a
// stream URL is built:
//   {tmdbId} (or {id})  TMDB id of the movie / series
//   {imdbId}            IMDb id, when known
//   {season} {episode}  season and episode numbers (TV only)
//   {arSubUrl}          URL-encoded link to this site's Arabic subtitles
//                       (/api/subtitles/...vtt), for players with a sub_file option

export interface StreamSource {
  name: string;
  url: string;
}

export interface GatewayPattern {
  name: string;
  moviePattern: string;
  tvPattern: string;
}

export interface StreamParams {
  tmdbId: string | number;
  imdbId?: string | null;
  season?: number;
  episode?: number;
  /** Site origin (https://example.com), needed for {arSubUrl}. */
  origin?: string;
}

const ARABIC_LABEL = encodeURIComponent('العربية');

// The built-in servers, used when no gateway is configured in the database.
// The admin "Stream Gateways" page can copy them into the database.
// Tested 2026-12: no single provider has every title, so keep several.
export const DEFAULT_GATEWAYS: GatewayPattern[] = [
  {
    // VidLink with this site's Arabic subtitles loaded as the default track.
    name: 'VidLink · ترجمة عربية',
    moviePattern: `https://vidlink.pro/movie/{tmdbId}?sub_file={arSubUrl}&sub_label=${ARABIC_LABEL}`,
    tvPattern: `https://vidlink.pro/tv/{tmdbId}/{season}/{episode}?sub_file={arSubUrl}&sub_label=${ARABIC_LABEL}`,
  },
  {
    name: 'VidNest',
    moviePattern: 'https://vidnest.fun/movie/{tmdbId}',
    tvPattern: 'https://vidnest.fun/tv/{tmdbId}/{season}/{episode}',
  },
  {
    name: 'AutoEmbed',
    moviePattern: 'https://autoembed.me/movie/tmdb/{tmdbId}',
    tvPattern: 'https://autoembed.me/tv/tmdb/{tmdbId}-{season}-{episode}',
  },
  {
    // ds_lang=ar makes Arabic the default subtitle track whenever the title
    // has Arabic subtitles available.
    name: 'VidSrc · ترجمة عربية',
    moviePattern: 'https://vidsrc.sh/embed/movie?tmdb={tmdbId}&ds_lang=ar',
    tvPattern:
      'https://vidsrc.sh/embed/tv?tmdb={tmdbId}&season={season}&episode={episode}&ds_lang=ar',
  },
];

/** Path of this site's Arabic subtitle file for a movie or episode. */
export function arabicSubtitlePath(type: 'movie' | 'tv', params: StreamParams): string {
  return type === 'movie'
    ? `/api/subtitles/movie-${params.tmdbId}.vtt`
    : `/api/subtitles/tv-${params.tmdbId}-${params.season ?? 1}-${params.episode ?? 1}.vtt`;
}

/** True when a gateway pattern provides Arabic subtitles. */
export function patternHasArabicSubtitles(pattern: string): boolean {
  return pattern.includes('{arSubUrl}') || /[?&]ds_lang=ar\b/.test(pattern);
}

/**
 * Placeholders a pattern is missing, so that every title gets its own URL:
 * an id ({tmdbId}, {id} or {imdbId}), and {season} and {episode} for TV.
 */
export function missingPlaceholders(pattern: string, type: 'movie' | 'tv'): string[] {
  const missing: string[] = [];
  if (!/\{(tmdbId|id|imdbId)\}/.test(pattern)) missing.push('{tmdbId}');
  if (type === 'tv') {
    if (!pattern.includes('{season}')) missing.push('{season}');
    if (!pattern.includes('{episode}')) missing.push('{episode}');
  }
  return missing;
}

/** The servers the player uses: the active saved ones, or the built-in ones when none is active. */
export function effectiveGateways(saved: (GatewayPattern & { isActive: boolean })[]): GatewayPattern[] {
  const active = saved.filter((g) => g.isActive);
  return active.length > 0 ? active : DEFAULT_GATEWAYS;
}

/** True when a stream URL comes with Arabic subtitles. */
export function hasArabicSubtitles(url: string): boolean {
  return /[?&]ds_lang=ar\b/.test(url) || /api%2Fsubtitles%2F/i.test(url);
}

function replaceAllText(input: string, token: string, value: string): string {
  return input.split(token).join(value);
}

export function buildStreamUrl(
  pattern: string,
  params: StreamParams,
  type: 'movie' | 'tv' = 'movie'
): string {
  const tmdbId = encodeURIComponent(String(params.tmdbId));
  const arSubUrl = encodeURIComponent((params.origin ?? '') + arabicSubtitlePath(type, params));
  const imdbId = encodeURIComponent(params.imdbId ?? '');
  const season = String(params.season ?? 1);
  const episode = String(params.episode ?? 1);

  let url = pattern;
  url = replaceAllText(url, '{tmdbId}', tmdbId);
  url = replaceAllText(url, '{id}', tmdbId);
  url = replaceAllText(url, '{imdbId}', imdbId);
  url = replaceAllText(url, '{season}', season);
  url = replaceAllText(url, '{episode}', episode);
  url = replaceAllText(url, '{arSubUrl}', arSubUrl);
  return url;
}

export function buildSources(
  gateways: GatewayPattern[],
  type: 'movie' | 'tv',
  params: StreamParams
): StreamSource[] {
  return gateways.map((g) => ({
    name: g.name,
    url: buildStreamUrl(type === 'movie' ? g.moviePattern : g.tvPattern, params, type),
  }));
}

// True for http(s) URLs only, so a gateway can never inject javascript: URLs
// into the player iframe.
export function isSafeHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

// Patterns contain placeholders such as {tmdbId}; swap them for sample values
// before validating them as URLs.
export function isValidPattern(pattern: string): boolean {
  if (!pattern || pattern.length > 500) return false;
  return isSafeHttpUrl(
    buildStreamUrl(pattern, { tmdbId: 1, imdbId: 'tt0000001', origin: 'https://example.com' })
  );
}
