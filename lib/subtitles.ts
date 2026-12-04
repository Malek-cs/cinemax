import zlib from 'zlib';

// Arabic subtitles from the OpenSubtitles REST API (no API key needed),
// converted to WebVTT so external players (VidLink's sub_file) can load them.

const API = 'https://rest.opensubtitles.org/search';
const USER_AGENT = process.env.OPENSUBTITLES_USER_AGENT || 'TemporaryUserAgent';
const TIMEOUT_MS = 12000;

const HIT_TTL_MS = 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE = 200;
const cache = new Map<string, { vtt: string | null; at: number }>();

interface OpenSubtitlesResult {
  SubFormat?: string;
  SubEncoding?: string;
  SubDownloadLink?: string;
  SubDownloadsCnt?: string;
  SubHearingImpaired?: string;
}

export interface SubtitleQuery {
  imdbId: string; // tt1234567
  season?: number;
  episode?: number;
}

async function fetchWithTimeout(url: string): Promise<Response> {
  return fetch(url, {
    headers: { 'User-Agent': USER_AGENT, 'X-User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  });
}

function decode(raw: Buffer, encoding?: string): string {
  // Many Arabic subtitles are Windows-1256; try strict UTF-8 first.
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch {
    const label = encoding?.toUpperCase().startsWith('CP')
      ? `windows-${encoding.slice(2)}`
      : encoding || 'windows-1256';
    try {
      return new TextDecoder(label).decode(raw);
    } catch {
      return new TextDecoder('windows-1256').decode(raw);
    }
  }
}

// Cues that are adverts for subtitle sites rather than dialogue.
const AD_PATTERN = /osdb\.link|opensubtitles|subscene|yify|https?:\/\/|www\.|\.(com|org|net|link)\b/i;
const ARABIC = /[؀-ۿ]/;

export function srtToVtt(srt: string): string {
  const blocks = srt.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
  const cues: string[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const timeIndex = lines.findIndex((l) => l.includes('-->'));
    if (timeIndex === -1) continue;

    const match = lines[timeIndex].match(
      /(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})/
    );
    if (!match) continue;
    const time = `${match[1].replace(',', '.')} --> ${match[2].replace(',', '.')}`;

    const text = lines
      .slice(timeIndex + 1)
      .map((l) =>
        l
          .replace(/\{\\[^}]*\}/g, '') // ASS tags such as {\an8}
          .replace(/<\/?font[^>]*>/gi, '') // <font> is not valid in WebVTT
          .trim()
      )
      .filter(Boolean);
    if (text.length === 0 || AD_PATTERN.test(text.join(' '))) continue;

    // U+202B (right-to-left embedding) keeps punctuation on the correct side.
    cues.push(`${time}\n${text.map((l) => (ARABIC.test(l) ? `‫${l}` : l)).join('\n')}`);
  }

  return `WEBVTT\n\n${cues.join('\n\n')}\n`;
}

async function search(query: SubtitleQuery): Promise<OpenSubtitlesResult[]> {
  const imdb = query.imdbId.replace(/^tt/, '');
  const path =
    query.season && query.episode
      ? `/episode-${query.episode}/imdbid-${imdb}/season-${query.season}/sublanguageid-ara`
      : `/imdbid-${imdb}/sublanguageid-ara`;

  const res = await fetchWithTimeout(API + path);
  if (!res.ok) return [];
  const data = await res.json().catch(() => []);
  return Array.isArray(data) ? data : [];
}

async function download(result: OpenSubtitlesResult): Promise<string | null> {
  if (!result.SubDownloadLink) return null;
  const res = await fetchWithTimeout(result.SubDownloadLink);
  if (!res.ok) return null;
  const raw = zlib.gunzipSync(Buffer.from(await res.arrayBuffer()));
  const text = decode(raw, result.SubEncoding);

  const vtt = result.SubFormat === 'vtt' ? text : srtToVtt(text);
  // Require a reasonable number of Arabic cues, so wrong-language files are skipped.
  const cueCount = (vtt.match(/-->/g) || []).length;
  return cueCount >= 20 && ARABIC.test(vtt) ? vtt : null;
}

/** Best Arabic subtitle for a movie or episode as WebVTT, or null when none is found. */
export async function getArabicSubtitle(query: SubtitleQuery): Promise<string | null> {
  const key = `${query.imdbId}:${query.season ?? ''}:${query.episode ?? ''}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.vtt ? HIT_TTL_MS : MISS_TTL_MS)) return hit.vtt;

  let vtt: string | null = null;
  try {
    const candidates = (await search(query))
      .filter((r) => r.SubFormat === 'srt' || r.SubFormat === 'vtt')
      .sort(
        (a, b) =>
          Number(a.SubHearingImpaired === '1') - Number(b.SubHearingImpaired === '1') ||
          Number(b.SubDownloadsCnt || 0) - Number(a.SubDownloadsCnt || 0)
      );

    for (const candidate of candidates.slice(0, 3)) {
      vtt = await download(candidate).catch(() => null);
      if (vtt) break;
    }
  } catch (error) {
    console.error('Arabic subtitle lookup failed:', error);
    return null; // do not cache network errors
  }

  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value as string);
  cache.set(key, { vtt, at: Date.now() });
  return vtt;
}
