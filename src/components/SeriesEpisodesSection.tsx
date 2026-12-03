import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Volume2 } from 'lucide-react';
import PosterImage from './PosterImage';
import { isEpisodeNewActive } from '../services/movieStorage';
import {
  resolveEpisodeDisplayInfo,
  useSeriesEpisodeMetadata,
} from '../services/seriesEpisodeMetadata';
import { formatHumanDuration } from '../utils/duration';
import { resolveEpisodePlaybackDurationSec } from '../utils/playerHelpers';

export interface SeriesEpisodesSectionProps {
  movie: any;
  seasonsList: any[];
  /** Index of the season currently active/playing */
  activeSeasonIndex: number;
  /** Index of the episode currently active/playing inside activeSeasonIndex */
  activeEpisodeIndex: number;
  /** Called immediately when user clicks an episode card */
  onSelectEpisode: (seasonIndex: number, episodeIndex: number) => void;
  /** Optional callback when user switches season tab for browsing */
  onBrowseSeasonChange?: (seasonIndex: number) => void;
  /** Optional pre-probed duration cache keyed by episode streamUrl */
  probedEpisodeDurations?: Record<string, number>;
  /** Optional language picker controls (used in Details modal) */
  availableLanguages?: string[];
  selectedLanguage?: string;
  onSelectLanguage?: (lang: string) => void;
  className?: string;
}

export default function SeriesEpisodesSection({
  movie,
  seasonsList,
  activeSeasonIndex,
  activeEpisodeIndex,
  onSelectEpisode,
  onBrowseSeasonChange,
  probedEpisodeDurations,
  availableLanguages,
  selectedLanguage,
  onSelectLanguage,
  className = '',
}: SeriesEpisodesSectionProps) {
  const safeActiveSeasonIdx =
    seasonsList.length > 0 ? Math.max(0, Math.min(activeSeasonIndex, seasonsList.length - 1)) : 0;

  const [browsingSeasonIdx, setBrowsingSeasonIdx] = useState<number>(safeActiveSeasonIdx);
  const [isAudioMenuOpen, setIsAudioMenuOpen] = useState(false);

  const rowScrollRef = useRef<HTMLDivElement | null>(null);
  const seasonTabsRef = useRef<HTMLDivElement | null>(null);
  const activeCardElRef = useRef<HTMLButtonElement | null>(null);
  const activeTabElRef = useRef<HTMLButtonElement | null>(null);

  // Sync browsing season whenever the active playing season changes (e.g. movie switch or Auto-Next season)
  useEffect(() => {
    setBrowsingSeasonIdx(safeActiveSeasonIdx);
  }, [movie?.id, safeActiveSeasonIdx]);

  // Fetch real episode thumbnails & original titles (cached across details/player)
  const { episodeMeta } = useSeriesEpisodeMetadata(movie, seasonsList.length > 0);

  const safeBrowsingSeasonIdx =
    seasonsList.length > 0 ? Math.max(0, Math.min(browsingSeasonIdx, seasonsList.length - 1)) : 0;
  const displayedSeason = seasonsList[safeBrowsingSeasonIdx] || seasonsList[0];
  const episodes: any[] = Array.isArray(displayedSeason?.episodes) ? displayedSeason.episodes : [];

  // Auto-scroll active playing episode card smoothly into horizontal view without affecting vertical scroll
  useEffect(() => {
    const row = rowScrollRef.current;
    const card = activeCardElRef.current;
    if (!row || !card || safeBrowsingSeasonIdx !== safeActiveSeasonIdx) return;

    const timer = setTimeout(() => {
      const targetLeft = Math.max(
        0,
        card.offsetLeft - row.clientWidth / 2 + card.clientWidth / 2
      );
      row.scrollTo({ left: targetLeft, behavior: 'smooth' });
    }, 60);

    return () => clearTimeout(timer);
  }, [safeBrowsingSeasonIdx, safeActiveSeasonIdx, activeEpisodeIndex, episodes.length, movie?.id]);

  // Keep active season pill scrolled into view if there are many seasons (e.g. 18 seasons)
  useEffect(() => {
    const tabsEl = seasonTabsRef.current;
    const tabBtn = activeTabElRef.current;
    if (!tabsEl || !tabBtn) return;

    const targetLeft = Math.max(
      0,
      tabBtn.offsetLeft - tabsEl.clientWidth / 2 + tabBtn.clientWidth / 2
    );
    tabsEl.scrollTo({ left: targetLeft, behavior: 'smooth' });
  }, [safeBrowsingSeasonIdx, seasonsList.length]);

  if (!seasonsList || seasonsList.length === 0) return null;

  return (
    <section
      aria-label="Series Episodes"
      className={`w-full rounded-[20px] sm:rounded-3xl bg-white/[0.04] border border-white/10 backdrop-blur-md p-3.5 sm:p-4 shadow-2xl ${className}`}
    >
      {/* Season Selection Tabs Header */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div
          ref={seasonTabsRef}
          role="tablist"
          aria-label="Seasons"
          className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto scrollbar-none touch-pan-x min-w-0 flex-1"
        >
          {seasonsList.map((season: any, sIdx: number) => {
            const seasonNum = Number(season?.seasonNumber) || sIdx + 1;
            const isTabSelected = sIdx === safeBrowsingSeasonIdx;
            return (
              <button
                key={`season-tab-${seasonNum}-${sIdx}`}
                ref={isTabSelected ? activeTabElRef : undefined}
                type="button"
                role="tab"
                aria-selected={isTabSelected}
                onClick={(e) => {
                  e.stopPropagation();
                  setBrowsingSeasonIdx(sIdx);
                  onBrowseSeasonChange?.(sIdx);
                }}
                className={`px-3.5 py-1.5 rounded-full text-[12px] sm:text-[13px] whitespace-nowrap flex-shrink-0 transition-all cursor-pointer ${
                  isTabSelected
                    ? 'bg-[#2a2a2f] text-white font-semibold shadow-sm border border-white/10'
                    : 'bg-transparent text-white/55 hover:text-white/90 font-medium border border-transparent'
                }`}
              >
                Season {seasonNum}
              </button>
            );
          })}
        </div>

        {/* Optional Audio Language Selector (shown in Details modal when multiple tracks exist) */}
        {availableLanguages && availableLanguages.length > 1 && onSelectLanguage && (
          <div className="relative flex-shrink-0" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setIsAudioMenuOpen((prev) => !prev)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-semibold text-white cursor-pointer"
            >
              <Volume2 size={12} className="text-white/75" />
              <span className="max-w-[78px] truncate">{selectedLanguage}</span>
              <ChevronDown size={12} />
            </button>

            {isAudioMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-40 max-h-52 overflow-y-auto bg-[#16161a] border border-white/15 rounded-xl shadow-2xl z-40 py-1">
                {availableLanguages.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => {
                      onSelectLanguage(lang);
                      setIsAudioMenuOpen(false);
                    }}
                    className={`w-full px-3 py-2 text-left text-xs font-semibold flex items-center justify-between cursor-pointer ${
                      selectedLanguage === lang
                        ? 'bg-white/10 text-white'
                        : 'text-neutral-300 hover:bg-white/5'
                    }`}
                  >
                    <span className="truncate">{lang}</span>
                    {selectedLanguage === lang && <Check size={13} />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Horizontally Scrollable 16:9 Episode Cards Row */}
      {episodes.length === 0 ? (
        <div className="py-6 text-center text-xs text-white/50">
          No episodes available for Season {Number(displayedSeason?.seasonNumber) || safeBrowsingSeasonIdx + 1}.
        </div>
      ) : (
        <div
          ref={rowScrollRef}
          className="flex items-start gap-3 sm:gap-3.5 overflow-x-auto scrollbar-none touch-pan-x pb-0.5"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {episodes.map((ep: any, eIdx: number) => {
            const isPlayingThisEpisode =
              safeBrowsingSeasonIdx === safeActiveSeasonIdx && eIdx === activeEpisodeIndex;
            const info = resolveEpisodeDisplayInfo({
              movie,
              seasonsList,
              seasonIndex: safeBrowsingSeasonIdx,
              episodeIndex: eIdx,
              episode: ep,
              metaCollection: episodeMeta,
            });
            const epUrl = String(ep?.streamUrl || '').trim();
            const probedSec = epUrl && probedEpisodeDurations ? probedEpisodeDurations[epUrl] || 0 : 0;
            const epDurationSec =
              probedSec > 0 ? probedSec : resolveEpisodePlaybackDurationSec(ep, probedSec);
            const epHumanDuration =
              epDurationSec > 0
                ? formatHumanDuration(null, epDurationSec)
                : formatHumanDuration(ep?.duration, 0);
            const isNew = isEpisodeNewActive(ep);

            return (
              <button
                key={`${info.episodeCodeLabel}-${eIdx}`}
                ref={isPlayingThisEpisode ? activeCardElRef : undefined}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectEpisode(safeBrowsingSeasonIdx, eIdx);
                }}
                aria-current={isPlayingThisEpisode ? 'true' : undefined}
                className="flex-shrink-0 w-[154px] min-[390px]:w-[164px] sm:w-[196px] md:w-[210px] text-left group cursor-pointer focus:outline-none"
              >
                {/* 16:9 Landscape Thumbnail Box */}
                <div
                  className={`relative aspect-video w-full rounded-[10px] overflow-hidden bg-[#121216] transition-all duration-150 ${
                    isPlayingThisEpisode
                      ? 'border-2 border-white shadow-[0_0_0_1px_rgba(255,255,255,0.25)]'
                      : 'border border-white/10 group-hover:border-white/35'
                  }`}
                >
                  <PosterImage
                    posterUrl={info.thumbnailUrl || info.fallbackBackdropUrl}
                    backdropUrl={info.fallbackBackdropUrl}
                    title={info.title}
                    year={movie?.releaseYear}
                    width={480}
                    alt={`${info.episodeCodeLabel} - ${info.title}`}
                    loading={eIdx < 6 ? 'eager' : 'lazy'}
                    isSeries
                    compactFallback
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  />

                  {isNew && (
                    <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-red-600/95 text-white text-[9px] font-black uppercase tracking-wider shadow">
                      NEW
                    </span>
                  )}
                </div>

                {/* Metadata Below Thumbnail: S02 E01 (+ subtle duration) and Original Episode Title */}
                <div className="mt-1.5 px-0.5 min-w-0">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[12px] sm:text-[12.5px] font-medium text-white leading-tight tracking-tight">
                      {info.episodeCodeLabel}
                    </span>
                    {epHumanDuration && (
                      <span className="text-[10.5px] font-normal text-white/45 tabular-nums flex-shrink-0">
                        {epHumanDuration}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] sm:text-[11.5px] text-white/55 truncate leading-tight mt-0.5">
                    {info.title}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
