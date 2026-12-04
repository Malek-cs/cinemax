'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import EmbedPlayer from './EmbedPlayer';
import EpisodeSelector from './EpisodeSelector';
import { saveToWatchHistory } from '@/lib/watchHistory';
import type { Series } from '@/lib/types';

interface WatchClientProps {
  tmdbId: string;
  imdbId?: string;
  type: 'movie' | 'tv';
  title: string;
  posterPath?: string | null;
  backdropPath?: string | null;
  series?: Series;
  initialSeason?: number;
  initialEpisode?: number;
}

export default function WatchClient({
  tmdbId,
  imdbId,
  type,
  title,
  posterPath,
  backdropPath,
  series,
  initialSeason = 1,
  initialEpisode = 1,
}: WatchClientProps) {
  const [season, setSeason] = useState(initialSeason);
  const [episode, setEpisode] = useState(initialEpisode);
  const { data: session } = useSession();

  // Track if we already saved this specific item to avoid repeated writes on re-render
  const savedKey = useRef<string>('');

  useEffect(() => {
    const key = `${tmdbId}-${type}-${season}-${episode}-${session?.user?.email ?? ''}`;
    if (savedKey.current === key) return;
    savedKey.current = key;

    saveToWatchHistory(
      {
        id: parseInt(tmdbId, 10),
        type,
        title,
        posterPath: posterPath ?? null,
        backdropPath: backdropPath ?? null,
        season: type === 'tv' ? season : undefined,
        episode: type === 'tv' ? episode : undefined,
        watchedAt: Date.now(),
      },
      session?.user?.email ?? undefined
    );
  }, [tmdbId, type, title, posterPath, backdropPath, season, episode, session]);

  const selectEpisode = useCallback(
    (s: number, e: number) => {
      setSeason(s);
      setEpisode(e);
      // تحديث الرابط حتى تبقى الحلقة نفسها بعد إعادة تحميل الصفحة أو مشاركتها
      window.history.replaceState(null, '', `/watch/${tmdbId}?type=tv&season=${s}&episode=${e}`);
    },
    [tmdbId]
  );

  function handleEpisodeSelect(s: number, e: number) {
    selectEpisode(s, e);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // الحلقة التالية: في نفس الموسم، أو الحلقة الأولى من الموسم التالي
  const seasons = (series?.seasons ?? []).filter((s) => s.season_number > 0);
  const currentSeasonInfo = seasons.find((s) => s.season_number === season);
  const nextSeasonInfo = seasons.find((s) => s.season_number === season + 1);
  let next: { season: number; episode: number } | null = null;
  if (type === 'tv') {
    if (currentSeasonInfo && episode < currentSeasonInfo.episode_count) {
      next = { season, episode: episode + 1 };
    } else if (nextSeasonInfo && nextSeasonInfo.episode_count > 0) {
      next = { season: season + 1, episode: 1 };
    }
  }

  const nextSeason = next?.season;
  const nextEpisode = next?.episode;
  const handleNextEpisode = useCallback(() => {
    if (nextSeason && nextEpisode) selectEpisode(nextSeason, nextEpisode);
  }, [nextSeason, nextEpisode, selectEpisode]);

  return (
    <div className="space-y-4">
      {/* Now playing label for series */}
      {type === 'tv' && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-gray-400">يشاهد الآن:</span>
          <span className="text-white font-semibold">
            {title} — الموسم {season} · الحلقة {episode}
          </span>
        </div>
      )}

      <EmbedPlayer
        tmdbId={tmdbId}
        imdbId={imdbId}
        type={type}
        season={season}
        episode={episode}
        title={title}
        nextEpisodeLabel={next ? `الموسم ${next.season} · الحلقة ${next.episode}` : null}
        onNextEpisode={next ? handleNextEpisode : undefined}
      />

      {type === 'tv' && seasons.length > 0 && (
        <EpisodeSelector
          seriesId={tmdbId}
          seasons={series?.seasons ?? []}
          currentSeason={season}
          currentEpisode={episode}
          onSelect={handleEpisodeSelect}
        />
      )}
    </div>
  );
}
