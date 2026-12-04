import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import MovieCard from './MovieCard';
import {
  Play,
  Film,
  ChevronRight,
  ArrowLeft,
  Star,
  MoreVertical,
  Trash2,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import VideoPlayerModal from './VideoPlayerModal';
import MovieDetailsModal from './MovieDetailsModal';
import { useAuth } from '../context/AuthContext';
import { useMovies } from '../context/MoviesContext';
import {
  addToMyList,
  removeFromMyList,
  fetchMyList,
  fetchWatchHistory,
  removeWatchHistoryItem,
  saveWatchProgress,
  WatchHistoryItem,
} from '../services/userWatchService';
import {
  getEpisodeDisplayLabel,
  getMovieReleaseYear,
  getNewEpisodesWithin24h,
  getTimestampMs,
  isEpisodeNewActive,
  NEW_EPISODE_WINDOW_MS,
  RecentEpisodeItem,
  sortMoviesList,
} from '../services/movieStorage';
import PosterImage from './PosterImage';
import { parseDurationToSeconds } from '../utils/duration';
import { resolveEpisodePlaybackDurationSec } from '../utils/playerHelpers';
import { getAppPreferences, isMatureContent } from '../services/userPreferencesService';

const slideVariants = {
  enter: (direction: number) => ({
    x: direction > 0 ? '100%' : '-100%',
    opacity: 0.35,
  }),
  center: {
    x: 0,
    opacity: 1,
    zIndex: 1,
  },
  exit: (direction: number) => ({
    x: direction > 0 ? '-100%' : '100%',
    opacity: 0.35,
    zIndex: 0,
  }),
};

function isSeriesContent(m: any): boolean {
  if (!m) return false;
  return Boolean(
    m.displayCategory === 'Series' ||
      m.displayCategory === 'Anime' ||
      m.originalCategory === 'Anime Series' ||
      m.originalCategory === 'Web Series' ||
      m.originalCategory === 'Anime' ||
      m.contentType === 'anime' ||
      (Array.isArray(m.seasons) && m.seasons.length > 0)
  );
}

function getLatestActivityMs(m: any): number {
  return Math.max(
    getTimestampMs(m?.telegramDateMs) || 0,
    getTimestampMs(m?.createdAt) || 0,
    getTimestampMs(m?.updatedAt) || 0
  );
}

function formatImdbRating(val: any): string | null {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num.toFixed(1);
}

interface FreshEpisodeEntry extends RecentEpisodeItem {
  isNew: boolean;
}

export default function HomePage() {
  const { user } = useAuth();
  const { movies: rawMovies, isLoading } = useMovies();
  const [familyMode, setFamilyMode] = useState<boolean>(() => getAppPreferences().familyMode);

  useEffect(() => {
    const onPrefs = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail && typeof detail.familyMode === 'boolean') {
        setFamilyMode(detail.familyMode);
      } else {
        setFamilyMode(getAppPreferences().familyMode);
      }
    };
    window.addEventListener('mp_preferences_updated', onPrefs);
    return () => window.removeEventListener('mp_preferences_updated', onPrefs);
  }, []);

  const movies = useMemo(
    () =>
      (familyMode ? rawMovies.filter((m) => !isMatureContent(m)) : rawMovies).filter(
        (m) => m && m.published !== false
      ),
    [rawMovies, familyMode]
  );

  const [searchParams, setSearchParams] = useSearchParams();
  const category = searchParams.get('category');

  const setCategory = (cat: string | null, replace = false) => {
    if (cat) {
      setSearchParams({ category: cat }, { replace });
    } else {
      setSearchParams({}, { replace });
    }
  };

  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [selectedMovie, setSelectedMovie] = useState<any | null>(null);
  const [activeSeasonIndex, setActiveSeasonIndex] = useState(0);
  const [activeEpisodeIndex, setActiveEpisodeIndex] = useState(0);
  const [playingMovie, setPlayingMovie] = useState<any | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [myListIds, setMyListIds] = useState<Set<string>>(new Set());
  const [watchHistory, setWatchHistory] = useState<WatchHistoryItem[]>([]);
  const [openHistoryMenuId, setOpenHistoryMenuId] = useState<string | null>(null);

  useEffect(() => {
    if (!openHistoryMenuId) return;
    const closeMenu = () => setOpenHistoryMenuId(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, [openHistoryMenuId]);

  const featuredMovies = useMemo(() => {
    if (movies.length === 0) return [];
    const nowMs = Date.now();
    const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

    const filtered = movies.filter((m) => {
      const year = Number(getMovieReleaseYear(m)) || 0;
      if (year !== 2026) return false;

      const activityMs = getLatestActivityMs(m);
      const ageMs = nowMs - activityMs;
      // If added/published within 48 hours or timestamp is recent
      return ageMs <= TWO_DAYS_MS || ageMs < 0;
    });

    const pool = filtered.length > 0 ? filtered : movies.filter((m) => Number(getMovieReleaseYear(m)) === 2026);
    const finalPool = pool.length > 0 ? pool : movies;

    const ranked = [...finalPool].sort((a, b) => {
      const aFeat = a.featured ? 1 : 0;
      const bFeat = b.featured ? 1 : 0;
      if (bFeat !== aFeat) return bFeat - aFeat;

      const viewsDiff = (Number(b.viewsCount) || 0) - (Number(a.viewsCount) || 0);
      if (viewsDiff !== 0) return viewsDiff;

      const timeDiff = getLatestActivityMs(b) - getLatestActivityMs(a);
      if (timeDiff !== 0) return timeDiff;

      return getMovieReleaseYear(b) - getMovieReleaseYear(a);
    });
    return ranked.slice(0, 5);
  }, [movies]);

  const categoryRef = useRef(category);
  const selectedMovieRef = useRef(selectedMovie);
  const playingMovieRef = useRef(playingMovie);
  const activeSeasonIndexRef = useRef(0);
  const activeEpisodeIndexRef = useRef(0);
  const ignoringPopstateRef = useRef(0);
  const ignoreResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    categoryRef.current = category;
  }, [category]);

  useEffect(() => {
    selectedMovieRef.current = selectedMovie;
  }, [selectedMovie]);

  useEffect(() => {
    playingMovieRef.current = playingMovie;
  }, [playingMovie]);

  useEffect(() => {
    try {
      window.scrollTo({ top: 0, behavior: 'auto' });
      document.getElementById('root')?.scrollTo({ top: 0, behavior: 'auto' });
    } catch {}
  }, [category]);

  const loadUserHistory = useCallback(() => {
    const uid = user?.uid || 'guest_user';
    fetchMyList(uid)
      .then((list) => {
        const ids = new Set(list.map((item) => item.movieId));
        setMyListIds(ids);
      })
      .catch(() => {});

    fetchWatchHistory(uid)
      .then((items) => {
        setWatchHistory(Array.isArray(items) ? items : []);
      })
      .catch(() => {});
  }, [user?.uid]);

  useEffect(() => {
    loadUserHistory();
  }, [loadUserHistory, playingMovie]);

  useEffect(() => {
    const onWatchUpdate = () => {
      const uid = user?.uid || 'guest_user';
      fetchWatchHistory(uid)
        .then((items) => setWatchHistory(Array.isArray(items) ? items : []))
        .catch(() => {});
    };
    const onMyListUpdate = () => {
      const uid = user?.uid || 'guest_user';
      fetchMyList(uid)
        .then((list) => setMyListIds(new Set(list.map((item) => item.movieId))))
        .catch(() => {});
    };
    window.addEventListener('mp_watch_history_updated', onWatchUpdate);
    window.addEventListener('mp_mylist_updated', onMyListUpdate);
    return () => {
      window.removeEventListener('mp_watch_history_updated', onWatchUpdate);
      window.removeEventListener('mp_mylist_updated', onMyListUpdate);
    };
  }, [user?.uid]);

  const popHistoryEntrySilently = () => {
    ignoringPopstateRef.current += 1;
    if (ignoreResetTimerRef.current) clearTimeout(ignoreResetTimerRef.current);
    ignoreResetTimerRef.current = setTimeout(() => {
      ignoringPopstateRef.current = 0;
    }, 500);
    try {
      window.history.back();
    } catch {
      ignoringPopstateRef.current = Math.max(0, ignoringPopstateRef.current - 1);
    }
  };

  const closePlayer = () => {
    if (!playingMovieRef.current) return;
    playingMovieRef.current = null;
    setPlayingMovie(null);
    if (window.history.state?.appModal === 'player') {
      popHistoryEntrySilently();
    }
  };

  const closeMovieDetails = () => {
    if (!selectedMovieRef.current) return;
    selectedMovieRef.current = null;
    setSelectedMovie(null);
    if (window.history.state?.appModal === 'movie_detail') {
      popHistoryEntrySilently();
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      if (ignoringPopstateRef.current > 0) {
        ignoringPopstateRef.current -= 1;
        if (ignoringPopstateRef.current === 0 && ignoreResetTimerRef.current) {
          clearTimeout(ignoreResetTimerRef.current);
          ignoreResetTimerRef.current = null;
        }
        return;
      }
      if (playingMovieRef.current) {
        playingMovieRef.current = null;
        setPlayingMovie(null);
        return;
      }
      if (selectedMovieRef.current) {
        selectedMovieRef.current = null;
        setSelectedMovie(null);
        return;
      }
    };

    window.addEventListener('popstate', handlePopState);

    let backListener: any = null;
    if (Capacitor.isNativePlatform()) {
      import('@capacitor/app')
        .then(({ App: CapApp }) => {
          backListener = CapApp.addListener('backButton', () => {
            if (typeof window !== 'undefined' && (window as any).__MOVIE_PORTAL_MANDATORY_UPDATE__) {
              return;
            }
            if (playingMovieRef.current) {
              closePlayer();
              return;
            }
            if (selectedMovieRef.current) {
              closeMovieDetails();
              return;
            }
            if (categoryRef.current) {
              setCategory(null, true);
              return;
            }

            try {
              CapApp.exitApp();
            } catch {}
          });
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (ignoreResetTimerRef.current) {
        clearTimeout(ignoreResetTimerRef.current);
      }
      if (backListener && typeof backListener.remove === 'function') {
        backListener.remove();
      }
    };
  }, []);

  useEffect(() => {
    if (movies.length === 0) return;

    const openMovieById = (rawId: string | null | undefined) => {
      const targetId = String(rawId || '').trim();
      if (!targetId) return;
      const match = movies.find(
        (m) => m.id === targetId || (m.imdbId && m.imdbId === targetId)
      );
      if (match) {
        try {
          sessionStorage.removeItem('mp_pending_open_movie_id');
        } catch {}
        playingMovieRef.current = null;
        setPlayingMovie(null);
        handleMovieClick(match);
      }
    };

    try {
      const pendingId = sessionStorage.getItem('mp_pending_open_movie_id');
      if (pendingId) {
        openMovieById(pendingId);
      }
    } catch {}

    const handleOpenEvent = (e: Event) => {
      const detailId = (e as CustomEvent)?.detail;
      if (detailId) {
        openMovieById(String(detailId));
      }
    };
    window.addEventListener('movie_portal_open_movie', handleOpenEvent);
    return () => {
      window.removeEventListener('movie_portal_open_movie', handleOpenEvent);
    };
  }, [movies]);

  useEffect(() => {
    const onDirectUpsert = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      const title = String(detail?.title || '').trim();
      if (title) {
        showToast(`New Upload Added: ${title}`);
      }
    };
    window.addEventListener('telegram_direct_movie_upsert', onDirectUpsert);
    return () => {
      window.removeEventListener('telegram_direct_movie_upsert', onDirectUpsert);
    };
  }, []);

  const resolvedSelectedMovie = useMemo(() => {
    if (!selectedMovie) return null;
    const live = movies.find(
      (m) => m.id === selectedMovie.id || (selectedMovie.imdbId && m.imdbId === selectedMovie.imdbId)
    );
    if (!live) return selectedMovie;
    return selectedMovie.currentTime ? { ...live, currentTime: selectedMovie.currentTime } : live;
  }, [selectedMovie, movies]);

  const resolvedPlayingParentMovie = useMemo(() => {
    if (!playingMovie) return undefined;
    const candidate = playingMovie.movie || (playingMovie.seasons ? playingMovie : null);
    if (!candidate) return undefined;
    return (
      movies.find(
        (m) => m.id === candidate.id || (candidate.imdbId && m.imdbId === candidate.imdbId)
      ) || candidate
    );
  }, [playingMovie, movies]);

  useEffect(() => {
    if (featuredMovies.length > 0 && activeSlideIndex >= featuredMovies.length) {
      setActiveSlideIndex(0);
    }
  }, [featuredMovies.length, activeSlideIndex]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const [slideDirection, setSlideDirection] = useState<number>(1);
  const [isUserInteracting, setIsUserInteracting] = useState(false);
  const [isSwiping, setIsSwiping] = useState(false);
  const touchStartPosRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const isSwipingRef = useRef(false);
  const interactionTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleInteractionStart = () => {
    setIsUserInteracting(true);
    if (interactionTimeoutRef.current) {
      clearTimeout(interactionTimeoutRef.current);
    }
  };

  const handleInteractionEnd = () => {
    if (interactionTimeoutRef.current) {
      clearTimeout(interactionTimeoutRef.current);
    }
    interactionTimeoutRef.current = setTimeout(() => {
      setIsUserInteracting(false);
    }, 3500);
  };

  useEffect(() => {
    if (category !== null) return;
    if (featuredMovies.length <= 1) return;
    if (isUserInteracting) return;

    const interval = setInterval(() => {
      setSlideDirection(1);
      setActiveSlideIndex((prev) => (prev + 1) % featuredMovies.length);
    }, 4500);

    return () => clearInterval(interval);
  }, [category, featuredMovies.length, isUserInteracting, activeSlideIndex]);

  const handleManualSwipe = (direction: 'left' | 'right') => {
    if (featuredMovies.length <= 1) return;
    handleInteractionStart();
    if (direction === 'left') {
      setSlideDirection(1);
      setActiveSlideIndex((prev) => (prev + 1) % featuredMovies.length);
    } else {
      setSlideDirection(-1);
      setActiveSlideIndex((prev) => (prev - 1 + featuredMovies.length) % featuredMovies.length);
    }
    handleInteractionEnd();
  };

  const handleTouchStart = (e: React.TouchEvent | React.MouseEvent) => {
    e.stopPropagation();
    const clientX = 'touches' in e ? e.touches[0].clientX : (e as React.MouseEvent).clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : (e as React.MouseEvent).clientY;
    touchStartPosRef.current = { x: clientX, y: clientY, time: Date.now() };
    isSwipingRef.current = false;
    setIsSwiping(false);
    handleInteractionStart();
  };

  const handleTouchMove = (e: React.TouchEvent | React.MouseEvent) => {
    e.stopPropagation();
    if (!touchStartPosRef.current) return;
    const clientX = 'touches' in e ? e.touches[0].clientX : (e as React.MouseEvent).clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : (e as React.MouseEvent).clientY;
    const diffX = clientX - touchStartPosRef.current.x;
    const diffY = clientY - touchStartPosRef.current.y;

    if (Math.abs(diffX) > 10 || Math.abs(diffY) > 10) {
      isSwipingRef.current = true;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent | React.MouseEvent) => {
    e.stopPropagation();
    if (touchStartPosRef.current) {
      const clientX =
        'changedTouches' in e ? e.changedTouches[0].clientX : (e as React.MouseEvent).clientX;
      const clientY =
        'changedTouches' in e ? e.changedTouches[0].clientY : (e as React.MouseEvent).clientY;
      const diffX = clientX - touchStartPosRef.current.x;
      const diffY = clientY - touchStartPosRef.current.y;
      const elapsedTime = Date.now() - touchStartPosRef.current.time;

      const isHorizontal = Math.abs(diffX) > Math.abs(diffY);
      const isQuickSwipe = elapsedTime < 350 && Math.abs(diffX) >= 20;
      const isLongSwipe = Math.abs(diffX) >= 30;

      if (isHorizontal && (isQuickSwipe || isLongSwipe)) {
        isSwipingRef.current = true;
        setIsSwiping(true);
        if (diffX < 0) {
          handleManualSwipe('left');
        } else {
          handleManualSwipe('right');
        }
      } else if (Math.abs(diffY) > 10 || Math.abs(diffX) > 10) {
        isSwipingRef.current = true;
        setIsSwiping(true);
      }
    }
    touchStartPosRef.current = null;
    handleInteractionEnd();

    setTimeout(() => {
      isSwipingRef.current = false;
      setIsSwiping(false);
    }, 120);
  };

  const currentFeatured =
    featuredMovies.length > 0 ? featuredMovies[activeSlideIndex] || featuredMovies[0] : null;

  // Continue Watching derived from real watchHistory + live movies
  const continueWatchingItems = useMemo(() => {
    if (!watchHistory || watchHistory.length === 0) return [];
    const seen = new Set<string>();
    const results: Array<{
      movieId: string;
      movie: any;
      title: string;
      posterUrl: string;
      backdropUrl?: string;
      progressPct: number;
      currentTime: number;
      duration: number;
      seasonIndex: number;
      episodeIndex: number;
      isSeriesItem: boolean;
      episodeSubtitle: string;
      updatedAtMs: number;
    }> = [];

    for (const item of watchHistory) {
      if (!item || !item.movieId || seen.has(item.movieId)) continue;
      const liveMatch = movies.find(
        (m) => m.id === item.movieId || (m.imdbId && m.imdbId === item.movieId)
      );
      const movieObj = liveMatch || item.movieData;
      if (!movieObj || movieObj.published === false) continue;

      const dur =
        Number(item.duration) > 0
          ? Number(item.duration)
          : (typeof movieObj.duration === 'number' && movieObj.duration > 0
              ? movieObj.duration
              : parseDurationToSeconds(movieObj.runtime)) || 0;
      const curr = Math.max(0, Number(item.currentTime) || 0);
      const rawPct =
        Number(item.progress) > 0
          ? Number(item.progress)
          : dur > 0 && curr > 0
          ? (curr / dur) * 100
          : 0;

      if (rawPct <= 0 && curr <= 0) continue;
      if (rawPct >= 98) continue;

      const sIdx = typeof item.seasonIndex === 'number' ? item.seasonIndex : 0;
      const eIdx = typeof item.episodeIndex === 'number' ? item.episodeIndex : 0;
      const isSeriesItem = Boolean(Array.isArray(movieObj.seasons) && movieObj.seasons.length > 0);
      let episodeSubtitle = '';
      if (isSeriesItem) {
        const season = movieObj.seasons[sIdx] || movieObj.seasons[0];
        const eps = Array.isArray(season?.episodes) ? season.episodes : [];
        const ep = eps[eIdx] || eps[0];
        const sNum = Number(season?.seasonNumber) || sIdx + 1;
        const eLabel = ep ? getEpisodeDisplayLabel(ep, eIdx, false) : String(eIdx + 1);
        episodeSubtitle = `S${sNum} • E${eLabel}`;
      } else {
        const yr = getMovieReleaseYear(movieObj);
        episodeSubtitle = yr > 0 ? String(yr) : movieObj.displayCategory || 'Movie';
      }

      const progressPct = Math.max(1, Math.min(99, Math.round(rawPct)));
      seen.add(item.movieId);
      results.push({
        movieId: item.movieId,
        movie: { ...movieObj, currentTime: curr },
        title: movieObj.title || item.title || 'Untitled',
        posterUrl: movieObj.posterUrl || item.posterUrl || '',
        backdropUrl: movieObj.backdropUrl || item.backdropUrl || movieObj.posterUrl || '',
        progressPct,
        currentTime: curr,
        duration: dur,
        seasonIndex: sIdx,
        episodeIndex: eIdx,
        isSeriesItem,
        episodeSubtitle,
        updatedAtMs: getTimestampMs(item.updatedAt) || 0,
      });
    }

    return results.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }, [watchHistory, movies]);

  const {
    trendingNowMovies,
    popularMovies,
    latestMovies,
    popularSeries,
    freshEpisodes,
    actionMovies,
    comedyMovies,
    romanceMovies,
    thrillerHorrorMovies,
    dramaMovies,
  } = useMemo(() => {
    const nonSeries = movies.filter((m) => !isSeriesContent(m));
    const seriesList = movies.filter((m) => isSeriesContent(m));

    const trendingSorted = [...movies].sort((a, b) => {
      const viewsDiff = (Number(b.viewsCount) || 0) - (Number(a.viewsCount) || 0);
      if (viewsDiff !== 0) return viewsDiff;
      const featDiff = (b.featured ? 1 : 0) - (a.featured ? 1 : 0);
      if (featDiff !== 0) return featDiff;
      const timeDiff = getLatestActivityMs(b) - getLatestActivityMs(a);
      if (timeDiff !== 0) return timeDiff;
      return getMovieReleaseYear(b) - getMovieReleaseYear(a);
    });

    const popularMoviesSorted = [...nonSeries].sort((a, b) => {
      const aScore = (Number(a.rating) || 0) * 15 + (Number(a.viewsCount) || 0);
      const bScore = (Number(b.rating) || 0) * 15 + (Number(b.viewsCount) || 0);
      if (bScore !== aScore) return bScore - aScore;
      const yearDiff = getMovieReleaseYear(b) - getMovieReleaseYear(a);
      if (yearDiff !== 0) return yearDiff;
      return getLatestActivityMs(b) - getLatestActivityMs(a);
    });

    const latestMoviesSorted = [...nonSeries].sort((a, b) => {
      const timeDiff = getLatestActivityMs(b) - getLatestActivityMs(a);
      if (timeDiff !== 0) return timeDiff;
      const yearDiff = getMovieReleaseYear(b) - getMovieReleaseYear(a);
      if (yearDiff !== 0) return yearDiff;
      return String(a.title || '').localeCompare(String(b.title || ''));
    });

    const popularSeriesSorted = [...seriesList].sort((a, b) => {
      const aScore = (Number(a.viewsCount) || 0) + (Number(a.rating) || 0) * 10;
      const bScore = (Number(b.viewsCount) || 0) + (Number(b.rating) || 0) * 10;
      if (bScore !== aScore) return bScore - aScore;
      const timeDiff = getLatestActivityMs(b) - getLatestActivityMs(a);
      if (timeDiff !== 0) return timeDiff;
      return getMovieReleaseYear(b) - getMovieReleaseYear(a);
    });

    // Build Fresh Episodes from real series in Firestore / Telegram sync
    const nowMs = Date.now();
    const flaggedEpisodes: FreshEpisodeEntry[] = getNewEpisodesWithin24h(movies, nowMs).map(
      (item) => ({
        ...item,
        isNew: true,
      })
    );
    const seenEpKeys = new Set(flaggedEpisodes.map((e) => e.key));

    // Supplement with latest episodes from all real series if needed
    const fallbackEpisodes: FreshEpisodeEntry[] = [];
    for (const sMovie of popularSeriesSorted) {
      if (!Array.isArray(sMovie.seasons) || sMovie.seasons.length === 0) continue;
      // Pick latest season and its latest episodes
      for (let sIdx = sMovie.seasons.length - 1; sIdx >= 0; sIdx--) {
        const season = sMovie.seasons[sIdx];
        const eps = Array.isArray(season?.episodes) ? season.episodes : [];
        if (eps.length === 0) continue;
        const seasonNum = Number(season.seasonNumber) || sIdx + 1;

        for (let eIdx = eps.length - 1; eIdx >= 0; eIdx--) {
          const ep = eps[eIdx];
          const stream = String(
            ep?.streamUrl ||
              ep?.videoQualities?.['720p'] ||
              ep?.videoQualities?.['1080p'] ||
              ep?.videoQualities?.['480p'] ||
              ep?.videoQualities?.['360p'] ||
              ''
          ).trim();
          if (!stream) continue;

          const epNum = Number(ep.episodeNumber) || eIdx + 1;
          const key = `${sMovie.id}_s${seasonNum}_e${epNum}_${eIdx}`;
          if (seenEpKeys.has(key)) continue;

          const addedAtMs =
            getTimestampMs(ep.newEpisodeEnabledAt) ||
            getTimestampMs(ep.addedAt) ||
            getTimestampMs(ep.createdAt) ||
            getLatestActivityMs(sMovie) ||
            0;
          const resolvedLabel = getEpisodeDisplayLabel(ep, eIdx, true);
          const isNew =
            isEpisodeNewActive(ep, nowMs) ||
            ep.showInNewEpisodes === true ||
            (addedAtMs > 0 && nowMs - addedAtMs < NEW_EPISODE_WINDOW_MS * 7);

          fallbackEpisodes.push({
            key,
            movie: sMovie,
            seasonIndex: sIdx,
            episodeIndex: eIdx,
            seasonNumber: seasonNum,
            episodeNumber: epNum,
            episodeLabel: ep.episodeLabel || resolvedLabel,
            episodeTitle: ep.title?.trim() || `Episode ${resolvedLabel}`,
            duration: ep.duration,
            addedAtMs,
            isNew: isNew || fallbackEpisodes.length < 6,
          });
          seenEpKeys.add(key);
          // Limit to 2 newest episodes per series so the carousel shows rich variety across series
          break;
        }
      }
    }

    fallbackEpisodes.sort((a, b) => {
      if (b.addedAtMs !== a.addedAtMs) return b.addedAtMs - a.addedAtMs;
      if (b.seasonNumber !== a.seasonNumber) return b.seasonNumber - a.seasonNumber;
      return b.episodeNumber - a.episodeNumber;
    });

    const combinedFreshEpisodes = [...flaggedEpisodes, ...fallbackEpisodes].slice(0, 20);

    const getByGenre = (genreKeyword: string) => {
      const kw = genreKeyword.toLowerCase();
      return movies.filter((m) => {
        const g = String(m.genre || '').toLowerCase();
        const cat = String(m.displayCategory || '').toLowerCase();
        const orig = String(m.originalCategory || '').toLowerCase();
        return g.includes(kw) || cat.includes(kw) || orig.includes(kw);
      });
    };

    const thriller = getByGenre('thriller');
    const horror = getByGenre('horror');
    const action = getByGenre('action');
    const adventure = getByGenre('adventure');
    const romance = getByGenre('romance');
    const romantic = getByGenre('romantic');

    return {
      trendingNowMovies: trendingSorted,
      popularMovies: popularMoviesSorted,
      latestMovies: latestMoviesSorted,
      popularSeries: popularSeriesSorted,
      freshEpisodes: combinedFreshEpisodes,
      actionMovies: Array.from(
        new Map([...action, ...adventure].map((m) => [m.id, m])).values()
      ),
      comedyMovies: getByGenre('comedy'),
      romanceMovies: Array.from(
        new Map([...romance, ...romantic].map((m) => [m.id, m])).values()
      ),
      thrillerHorrorMovies: Array.from(
        new Map([...thriller, ...horror].map((m) => [m.id, m])).values()
      ),
      dramaMovies: getByGenre('drama'),
    };
  }, [movies]);

  const categoryMovies = useMemo(() => {
    if (!category) return [];
    switch (category) {
      case 'Trending':
        return trendingNowMovies;
      case 'Popular':
        return popularMovies;
      case 'Latest':
        return latestMovies;
      case 'Movies':
        return sortMoviesList(movies.filter((m) => !isSeriesContent(m)));
      case 'Series':
        return popularSeries;
      case 'Action':
        return actionMovies;
      case 'Comedy':
        return comedyMovies;
      case 'Romance':
        return romanceMovies;
      case 'Thriller & Horror':
        return thrillerHorrorMovies;
      case 'Drama':
        return dramaMovies;
      default:
        return sortMoviesList(movies.filter((m) => m.displayCategory === category));
    }
  }, [
    category,
    movies,
    trendingNowMovies,
    popularMovies,
    latestMovies,
    popularSeries,
    actionMovies,
    comedyMovies,
    romanceMovies,
    thrillerHorrorMovies,
    dramaMovies,
  ]);

  const categoryFilterChips = useMemo(
    () => [
      { label: 'All Movies', value: 'Movies' },
      { label: 'Trending Now', value: 'Trending' },
      { label: 'Popular Movies', value: 'Popular' },
      { label: 'Latest Movies', value: 'Latest' },
      { label: 'Popular Web Series', value: 'Series' },
      { label: 'Action & Adventure', value: 'Action' },
      { label: 'Comedy Movies', value: 'Comedy' },
      { label: 'Romantic Movies', value: 'Romance' },
      { label: 'Thriller & Horror', value: 'Thriller & Horror' },
      { label: 'Drama Movies', value: 'Drama' },
    ],
    []
  );

  const homeCategorySections = useMemo(
    () => [
      { key: 'Trending', title: 'Trending Now', items: trendingNowMovies },
      { key: 'Popular', title: 'Popular Movies', items: popularMovies },
      { key: 'Latest', title: 'Latest Movies', items: latestMovies },
      { key: 'Series', title: 'Popular Web Series', items: popularSeries },
      { key: 'Action', title: 'Action & Adventure', items: actionMovies },
      { key: 'Comedy', title: 'Comedy Movies', items: comedyMovies },
      { key: 'Romance', title: 'Romantic Movies', items: romanceMovies },
      { key: 'Thriller & Horror', title: 'Thriller & Horror', items: thrillerHorrorMovies },
      { key: 'Drama', title: 'Drama Movies', items: dramaMovies },
    ],
    [
      trendingNowMovies,
      popularMovies,
      latestMovies,
      popularSeries,
      actionMovies,
      comedyMovies,
      romanceMovies,
      thrillerHorrorMovies,
      dramaMovies,
    ]
  );

  const handleMovieClick = (movie: any, seasonIndex = 0, episodeIndex = 0) => {
    setActiveSeasonIndex(seasonIndex);
    setActiveEpisodeIndex(episodeIndex);
    selectedMovieRef.current = movie;
    setSelectedMovie(movie);
    if (window.history.state?.appModal !== 'movie_detail') {
      try {
        window.history.pushState({ ...(window.history.state || {}), appModal: 'movie_detail' }, '');
      } catch {}
    }
  };

  const handleWatchNow = (
    movie: any,
    seasonIndex = 0,
    episodeIndex = 0,
    audioLanguage?: string
  ) => {
    const uid = user?.uid || 'guest_user';
    const resumeTime = movie.currentTime || 0;
    const movieDurationSec =
      (typeof movie.duration === 'number' && movie.duration > 0 ? movie.duration : 0) ||
      parseDurationToSeconds(movie.runtime);

    const pushPlayerHistory = () => {
      if (window.history.state?.appModal !== 'player') {
        try {
          window.history.pushState({ ...(window.history.state || {}), appModal: 'player' }, '');
        } catch {}
      }
    };

    if (movie.seasons && movie.seasons.length > 0) {
      let sIdx = Math.max(0, Math.min(seasonIndex, movie.seasons.length - 1));
      let season = movie.seasons[sIdx];
      let episodes = season?.episodes || [];
      let eIdx = Math.max(0, Math.min(episodeIndex, Math.max(0, episodes.length - 1)));
      let ep = episodes[eIdx];

      const getEpStream = (episode: any) =>
        String(
          episode?.streamUrl ||
            episode?.videoQualities?.['720p'] ||
            episode?.videoQualities?.['1080p'] ||
            episode?.videoQualities?.['480p'] ||
            episode?.videoQualities?.['360p'] ||
            ''
        ).trim();

      const hasExplicitServerPick = Boolean(movie?.selectedQuality || movie?.selectedServer);
      const explicitSelectedStream = hasExplicitServerPick ? String(movie?.streamingUrl || '').trim() : '';
      let epStream = explicitSelectedStream || getEpStream(ep);

      if (!epStream) {
        for (let si = 0; si < movie.seasons.length; si++) {
          const eps = movie.seasons[si]?.episodes || [];
          const ei = eps.findIndex((candidate: any) => Boolean(getEpStream(candidate)));
          if (ei >= 0) {
            sIdx = si;
            season = movie.seasons[si];
            eIdx = ei;
            ep = eps[ei];
            epStream = getEpStream(ep);
            break;
          }
        }
      }

      if (ep && epStream) {
        activeSeasonIndexRef.current = sIdx;
        activeEpisodeIndexRef.current = eIdx;
        setActiveSeasonIndex(sIdx);
        setActiveEpisodeIndex(eIdx);
        const epDurationSec = resolveEpisodePlaybackDurationSec(ep);
        if (epDurationSec > 0 || resumeTime > 0) {
          saveWatchProgress(uid, movie, resumeTime, epDurationSec, sIdx, eIdx).catch(() => {});
        }
        pushPlayerHistory();
        const sLabel = String(season.seasonNumber || sIdx + 1).padStart(2, '0');
        const eLabel = getEpisodeDisplayLabel(ep, eIdx, true);
        const nextPlaying = {
          title: `${movie.title} - S${sLabel}E${eLabel}: ${ep.title}`,
          streamingUrl: epStream,
          videoQualities: ep.videoQualities,
          displayCategory: movie.displayCategory,
          posterUrl: movie.posterUrl,
          movie,
          seasonIndex: sIdx,
          episodeIndex: eIdx,
          language: audioLanguage || movie.language,
          currentTime: resumeTime,
          initialDuration: epDurationSec,
          selectedQuality: movie.selectedQuality,
          selectedServer: movie.selectedServer,
        };
        playingMovieRef.current = nextPlaying;
        setPlayingMovie(nextPlaying);
        return;
      }
    }

    const movieStream = String(
      movie.streamingUrl ||
        movie.videoQualities?.['720p'] ||
        movie.videoQualities?.['1080p'] ||
        movie.videoQualities?.['480p'] ||
        movie.videoQualities?.['360p'] ||
        ''
    ).trim();

    if (movieStream) {
      if (movieDurationSec > 0 || resumeTime > 0) {
        saveWatchProgress(uid, movie, resumeTime, movieDurationSec).catch(() => {});
      }
      pushPlayerHistory();
      const nextPlaying = {
        ...movie,
        streamingUrl: movieStream,
        language: audioLanguage || movie.language,
        currentTime: resumeTime,
        initialDuration: movieDurationSec,
      };
      playingMovieRef.current = nextPlaying;
      setPlayingMovie(nextPlaying);
    } else {
      handleMovieClick(movie);
    }
  };

  const toggleMyList = async (e: React.MouseEvent, movie: any) => {
    e.stopPropagation();
    const uid = user?.uid || 'guest_user';
    const movieId = movie.id || movie.imdbId;
    if (!movieId) return;
    if (myListIds.has(movieId)) {
      await removeFromMyList(uid, movieId);
      setMyListIds((prev) => {
        const next = new Set(prev);
        next.delete(movieId);
        return next;
      });
      showToast(`Removed "${movie.title}" from My List`);
    } else {
      await addToMyList(uid, movie);
      setMyListIds((prev) => new Set(prev).add(movieId));
      showToast(`Added "${movie.title}" to My List`);
    }
  };

  const featuredMetaLine = useMemo(() => {
    if (!currentFeatured) return '';
    const yr = getMovieReleaseYear(currentFeatured);
    const rawGenre = String(currentFeatured.genre || '').trim();
    const genreParts = rawGenre
      ? rawGenre
          .split(/[,/|·•]+/)
          .map((s: string) => s.trim())
          .filter(Boolean)
          .slice(0, 2)
      : [currentFeatured.displayCategory || currentFeatured.originalCategory || ''].filter(Boolean);

    return [yr > 0 ? String(yr) : '', ...genreParts].filter(Boolean).join('  •  ');
  }, [currentFeatured]);

  const featuredDescription = useMemo(() => {
    if (!currentFeatured) return '';
    const extra = currentFeatured as unknown as Record<string, unknown>;
    return String(
      currentFeatured.description ||
        extra.synopsis ||
        extra.overview ||
        extra.plot ||
        ''
    ).trim();
  }, [currentFeatured]);

  const categoryTitleLabel = useMemo(() => {
    switch (category) {
      case 'ContinueWatching':
        return 'Continue Watching';
      case 'FreshEpisodes':
        return 'Fresh Episodes';
      case 'Trending':
        return 'Trending Now';
      case 'Popular':
        return 'Popular Movies';
      case 'Latest':
        return 'Latest Movies';
      case 'Series':
        return 'Popular Web Series';
      case 'Action':
        return 'Action & Adventure';
      case 'Comedy':
        return 'Comedy Movies';
      case 'Romance':
        return 'Romantic Movies';
      case 'Thriller & Horror':
        return 'Thriller & Horror';
      case 'Drama':
        return 'Drama Movies';
      case 'Movies':
        return 'All Movies';
      default:
        return category || 'Browse';
    }
  }, [category]);

  return (
    <div className="relative flex-1 w-full max-w-full bg-black text-white flex flex-col select-none touch-pan-y pt-0 pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
      {toastMessage && (
        <div className="fixed top-[max(4.5rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[120] bg-neutral-900/95 border border-white/25 text-white text-xs font-bold px-4 py-2.5 rounded-full shadow-2xl backdrop-blur-md max-w-[90vw] truncate">
          {toastMessage}
        </div>
      )}

      {category ? (
        <div className="flex-grow pt-3 max-w-7xl mx-auto w-full touch-pan-y">
          <div className="px-4 sm:px-6 mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setCategory(null)}
                aria-label="Back to Home"
                className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-white flex-shrink-0 cursor-pointer transition-colors"
              >
                <ArrowLeft size={18} />
              </button>
              <h1 className="text-white font-serif italic font-bold text-xl sm:text-2xl tracking-tight truncate">
                {categoryTitleLabel}
              </h1>
            </div>
          </div>

          {category !== 'ContinueWatching' && category !== 'FreshEpisodes' && (
            <div className="px-4 sm:px-6 mb-4 flex items-center gap-2 overflow-x-auto scrollbar-none pb-1">
              {categoryFilterChips.map((chip) => {
                const isActive = category === chip.value;
                return (
                  <button
                    key={chip.value}
                    type="button"
                    onClick={() => setCategory(chip.value)}
                    className={`px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap flex-shrink-0 transition-all cursor-pointer border ${
                      isActive
                        ? 'bg-white border-white text-black shadow-lg'
                        : 'bg-white/[0.06] border-white/15 text-neutral-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          )}

          {category === 'ContinueWatching' ? (
            continueWatchingItems.length === 0 ? (
              <div className="py-24 px-4 text-center">
                <Play className="mx-auto mb-3 text-neutral-600" size={40} />
                <h2 className="text-lg font-bold text-white mb-1">Nothing In Progress</h2>
                <p className="text-xs text-neutral-400 max-w-xs mx-auto">
                  Start watching any movie or episode to resume from your saved position here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 px-4 sm:px-6 pb-8">
                {continueWatchingItems.map((item) => (
                  <div
                    key={item.movieId}
                    onClick={() =>
                      handleWatchNow(item.movie, item.seasonIndex, item.episodeIndex)
                    }
                    className="group cursor-pointer rounded-xl overflow-hidden bg-black border border-white/15 hover:border-white/40 transition-colors"
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-black">
                      <PosterImage
                        posterUrl={item.backdropUrl || item.posterUrl}
                        backdropUrl={item.posterUrl}
                        title={item.title}
                        width={600}
                        alt={item.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/35 to-transparent" />
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const uid = user?.uid || 'guest_user';
                          await removeWatchHistoryItem(uid, item.movieId);
                          setWatchHistory((prev) =>
                            prev.filter((w) => w.movieId !== item.movieId)
                          );
                        }}
                        aria-label="Remove from history"
                        className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-black/75 border border-white/20 text-neutral-300 hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>

                      <div className="absolute inset-x-3 bottom-2.5 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                          <div className="w-8 h-8 rounded-full bg-black/50 border border-white/85 flex items-center justify-center text-white">
                            <Play size={14} fill="white" className="ml-0.5" />
                          </div>
                          <span className="text-xs font-bold text-white tabular-nums">
                            {item.progressPct}%
                          </span>
                        </div>

                        <div className="w-full h-[2.5px] bg-white/30 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-white rounded-full"
                            style={{ width: `${item.progressPct}%` }}
                          />
                        </div>

                        <div className="min-w-0 pt-0.5">
                          <h3 className="text-sm font-bold text-white truncate">{item.title}</h3>
                          <p className="text-[11px] text-neutral-300 truncate">{item.episodeSubtitle}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : category === 'FreshEpisodes' ? (
            freshEpisodes.length === 0 ? (
              <div className="py-24 px-4 text-center">
                <Film className="mx-auto mb-3 text-neutral-600" size={40} />
                <h2 className="text-lg font-bold text-white mb-1">No Episodes Available</h2>
                <p className="text-xs text-neutral-400 max-w-xs mx-auto">
                  New series episodes synced from Telegram will appear here automatically.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 px-4 sm:px-6 pb-8">
                {freshEpisodes.map((epItem) => {
                  const epLabel =
                    epItem.episodeLabel ||
                    String(epItem.episodeNumber).padStart(2, '0');
                  return (
                    <div
                      key={epItem.key}
                      onClick={() =>
                        handleMovieClick(
                          epItem.movie,
                          epItem.seasonIndex,
                          epItem.episodeIndex
                        )
                      }
                      className="relative aspect-[16/10] rounded-xl overflow-hidden bg-black border border-white/15 hover:border-white/40 cursor-pointer group shadow-xl"
                    >
                      <PosterImage
                        posterUrl={epItem.movie.backdropUrl || epItem.movie.posterUrl}
                        backdropUrl={epItem.movie.posterUrl}
                        title={epItem.movie.title}
                        width={600}
                        alt={epItem.movie.title}
                        isSeries
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/35 to-black/15" />
                      <div className="absolute bottom-3 left-3 right-14 min-w-0">
                        <h3 className="text-sm font-bold text-white truncate">
                          {epItem.movie.title}
                        </h3>
                        <p className="text-xs text-neutral-300 truncate mt-0.5">
                          S{epItem.seasonNumber} &bull; E{epLabel}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleWatchNow(
                            epItem.movie,
                            epItem.seasonIndex,
                            epItem.episodeIndex
                          );
                        }}
                        aria-label={`Play ${epItem.movie.title} S${epItem.seasonNumber} E${epLabel}`}
                        className="absolute bottom-3 right-3 w-9 h-9 rounded-full bg-black/65 hover:bg-white hover:text-black border border-white/75 flex items-center justify-center text-white transition-colors cursor-pointer"
                      >
                        <Play size={15} fill="currentColor" className="ml-0.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )
          ) : categoryMovies.length === 0 ? (
            <div className="py-24 px-4 text-center">
              <Film className="mx-auto mb-3 text-neutral-600" size={44} />
              <h2 className="text-xl font-bold text-white tracking-tight mb-1">
                No {categoryTitleLabel} Found
              </h2>
              <p className="text-xs text-neutral-400 max-w-xs mx-auto">
                No titles have been uploaded to this category yet.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4 px-4 sm:px-6 pb-8">
              {categoryMovies.map((movie, idx) => (
                <MovieCard
                  key={movie.id}
                  movie={movie}
                  loading={idx < 12 ? 'eager' : 'lazy'}
                  onClick={() => handleMovieClick(movie)}
                />
              ))}
            </div>
          )}
        </div>
      ) : isLoading && movies.length === 0 ? (
        <div className="max-w-7xl mx-auto w-full space-y-6 px-3.5 sm:px-6 pt-1">
          <div className="w-full h-[290px] sm:h-[380px] rounded-[20px] bg-neutral-900/70 border border-white/10 animate-pulse" />
          <div className="space-y-3">
            <div className="w-44 h-5 rounded bg-white/10 animate-pulse" />
            <div className="flex gap-3 overflow-hidden">
              {[0, 1].map((n) => (
                <div key={n} className="w-[184px] flex-shrink-0">
                  <div className="aspect-video rounded-xl bg-neutral-900/70 border border-white/10 animate-pulse" />
                </div>
              ))}
            </div>
          </div>
          <div className="space-y-3">
            <div className="w-36 h-5 rounded bg-white/10 animate-pulse" />
            <div className="flex gap-2.5 overflow-hidden">
              {[0, 1, 2, 3].map((n) => (
                <div key={n} className="w-[104px] flex-shrink-0">
                  <div className="aspect-[2/3] rounded-xl bg-neutral-900/70 border border-white/10 animate-pulse" />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : movies.length === 0 ? (
        <div className="relative flex-1 min-h-[60dvh] flex flex-col items-center justify-center p-6 text-center">
          <Film size={44} className="text-neutral-600 mb-3" />
          <h2 className="text-xl font-bold text-white tracking-tight mb-1">No Content Found</h2>
          <p className="text-xs text-neutral-400 max-w-sm">
            Please upload movies or series in the Admin panel.
          </p>
        </div>
      ) : (
        <div className="flex flex-col w-full">
          {/* HERO FEATURED PORTRAIT POSTER SLIDER */}
          {currentFeatured && (
            <section className="relative w-full max-w-7xl mx-auto px-3.5 sm:px-6 pt-1">
              <div
                onClick={() => {
                  if (!isSwiping && !isSwipingRef.current) {
                    handleMovieClick(currentFeatured);
                  }
                }}
                className="relative w-full rounded-[22px] overflow-hidden border border-white/15 bg-black select-none touch-pan-y shadow-2xl cursor-pointer"
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                onMouseDown={handleTouchStart}
                onMouseMove={handleTouchMove}
                onMouseUp={handleTouchEnd}
              >
                {/* Subtle Ambient Monochrome Glow Behind Poster */}
                <div className="absolute inset-0 pointer-events-none overflow-hidden">
                  <PosterImage
                    posterUrl={currentFeatured.posterUrl || currentFeatured.backdropUrl}
                    backdropUrl={currentFeatured.backdropUrl}
                    title={currentFeatured.title}
                    year={currentFeatured.releaseYear}
                    width={600}
                    alt=""
                    loading="eager"
                    className="w-full h-full object-cover scale-110 blur-2xl opacity-20"
                  />
                  <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/75 to-black" />
                </div>

                {/* Full-Width Prominent 2:3 Portrait Poster + Clean Metadata Below */}
                <div className="relative z-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-8 p-1.5 sm:p-5 pb-7 sm:pb-9">
                  {/* Large Full-Area 2:3 Portrait Poster Frame (Original Ratio, Uncropped & Unstretched) */}
                  <div className="order-1 sm:order-2 relative w-full sm:w-[300px] md:w-[340px] aspect-[2/3] flex-shrink-0 rounded-[16px] overflow-hidden bg-black">
                    <AnimatePresence initial={false} custom={slideDirection}>
                      <motion.div
                        key={currentFeatured.id || activeSlideIndex}
                        custom={slideDirection}
                        variants={slideVariants}
                        initial="enter"
                        animate="center"
                        exit="exit"
                        transition={{
                          x: { type: 'tween', ease: [0.22, 1, 0.36, 1], duration: 0.32 },
                          opacity: { duration: 0.22 },
                        }}
                        className="absolute inset-0 w-full h-full bg-black flex items-center justify-center"
                      >
                        <PosterImage
                          posterUrl={currentFeatured.posterUrl || currentFeatured.backdropUrl}
                          backdropUrl={currentFeatured.backdropUrl}
                          title={currentFeatured.title}
                          year={currentFeatured.releaseYear}
                          width={900}
                          alt={currentFeatured.title}
                          isSeries={isSeriesContent(currentFeatured)}
                          loading="eager"
                          className="w-full h-full object-contain"
                        />
                      </motion.div>
                    </AnimatePresence>
                  </div>

                  {/* Movie/Series Title, Year, Genre & Description Below Poster */}
                  <div className="order-2 sm:order-1 flex-1 min-w-0 w-full flex flex-col items-center sm:items-start text-center sm:text-left px-2.5 sm:px-3">
                    <h1 className="text-xl sm:text-4xl md:text-[42px] font-black tracking-tight text-white uppercase leading-[1.05] drop-shadow-2xl line-clamp-2 max-w-xl">
                      {currentFeatured.title}
                    </h1>

                    {featuredMetaLine && (
                      <p className="text-xs sm:text-sm text-neutral-300 font-medium mt-1 truncate max-w-full">
                        {featuredMetaLine}
                      </p>
                    )}

                    {featuredDescription && (
                      <p className="text-[11px] sm:text-sm text-neutral-400 leading-snug mt-1 line-clamp-2 max-w-md">
                        {featuredDescription}
                      </p>
                    )}
                  </div>
                </div>

                {/* Carousel Indicators at Bottom */}
                {featuredMovies.length > 1 && (
                  <div className="absolute bottom-2.5 inset-x-0 z-20 flex items-center justify-center gap-1.5">
                    {featuredMovies.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        aria-label={`Show featured slide ${idx + 1}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSlideDirection(idx > activeSlideIndex ? 1 : -1);
                          setActiveSlideIndex(idx);
                        }}
                        className={`h-1.5 rounded-full transition-all cursor-pointer ${
                          idx === activeSlideIndex
                            ? 'w-5 bg-white'
                            : 'w-1.5 bg-white/35 hover:bg-white/60'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* SECTION 1: Continue Watching */}
          <section className="mt-4 max-w-7xl mx-auto w-full px-3.5 sm:px-6">
            <div className="flex items-center justify-between gap-3 mb-2.5">
              <h2 className="font-serif italic font-bold text-[19px] sm:text-2xl text-white tracking-tight truncate">
                Continue Watching
              </h2>
              {continueWatchingItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCategory('ContinueWatching')}
                  className="text-xs sm:text-sm font-medium text-neutral-200 hover:text-white flex items-center gap-0.5 whitespace-nowrap flex-shrink-0 cursor-pointer transition-colors"
                >
                  <span>See All</span>
                  <ChevronRight size={15} className="stroke-[2.2]" />
                </button>
              )}
            </div>

            {continueWatchingItems.length === 0 ? (
              <div className="rounded-xl bg-[#0a0a0d] border border-white/15 px-4 py-3.5 text-xs text-neutral-400">
                Start watching any movie or episode and your saved playback progress will appear here.
              </div>
            ) : (
              <div className="flex items-start gap-2.5 sm:gap-4 overflow-x-auto pb-1.5 scrollbar-none touch-pan-x touch-pan-y">
                {continueWatchingItems.slice(0, 15).map((item) => {
                  const isMenuOpen = openHistoryMenuId === item.movieId;
                  return (
                    <div
                      key={item.movieId}
                      onClick={() =>
                        handleWatchNow(item.movie, item.seasonIndex, item.episodeIndex)
                      }
                      className="relative flex-shrink-0 w-[172px] min-[390px]:w-[182px] sm:w-[235px] cursor-pointer group"
                    >
                      <div className="relative aspect-video rounded-xl overflow-hidden bg-black border border-white/15 group-hover:border-white/45 shadow-lg transition-colors">
                        <PosterImage
                          posterUrl={item.backdropUrl || item.posterUrl}
                          backdropUrl={item.posterUrl}
                          title={item.title}
                          width={480}
                          alt={item.title}
                          loading="eager"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/45 via-55% to-transparent" />

                        <div className="absolute inset-x-2.5 bottom-2 flex flex-col gap-1.5">
                          <div className="flex items-center justify-between">
                            <div className="w-8 h-8 rounded-full bg-black/50 border border-white/85 flex items-center justify-center text-white group-hover:bg-white group-hover:text-black transition-colors">
                              <Play size={13} fill="currentColor" className="ml-0.5" />
                            </div>
                            <span className="text-xs font-bold text-white tabular-nums drop-shadow">
                              {item.progressPct}%
                            </span>
                          </div>

                          <div className="w-full h-[2.5px] bg-white/30 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-white rounded-full"
                              style={{ width: `${item.progressPct}%` }}
                            />
                          </div>

                          <div className="flex items-end justify-between gap-1.5 min-w-0">
                            <div className="min-w-0">
                              <h3 className="text-xs sm:text-[13px] font-bold text-white truncate leading-tight">
                                {item.title}
                              </h3>
                              <p className="text-[10px] sm:text-[11px] text-neutral-300 truncate leading-tight mt-0.5">
                                {item.episodeSubtitle}
                              </p>
                            </div>

                            <button
                              type="button"
                              aria-label={`Options for ${item.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenHistoryMenuId(isMenuOpen ? null : item.movieId);
                              }}
                              className="w-6 h-6 rounded-full flex items-center justify-center text-neutral-300 hover:text-white hover:bg-white/15 flex-shrink-0 cursor-pointer"
                            >
                              <MoreVertical size={15} />
                            </button>
                          </div>
                        </div>
                      </div>

                      {isMenuOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-2 bottom-9 z-30 w-40 rounded-xl bg-[#111115] border border-white/20 shadow-2xl py-1 overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setOpenHistoryMenuId(null);
                              handleMovieClick(item.movie, item.seasonIndex, item.episodeIndex);
                            }}
                            className="w-full text-left px-3 py-2 text-xs text-white hover:bg-white/10 transition-colors cursor-pointer"
                          >
                            View Details
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setOpenHistoryMenuId(null);
                              const uid = user?.uid || 'guest_user';
                              await removeWatchHistoryItem(uid, item.movieId);
                              setWatchHistory((prev) =>
                                prev.filter((w) => w.movieId !== item.movieId)
                              );
                            }}
                            className="w-full text-left px-3 py-2 text-xs text-neutral-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                          >
                            Remove from list
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* EXACT CATEGORY ROWS FROM SCREEN RECORDING IN IDENTICAL ORDER */}
          {homeCategorySections.map((section) => {
            if (!section.items || section.items.length === 0) return null;
            return (
              <section key={section.key} className="mt-5 max-w-7xl mx-auto w-full px-3.5 sm:px-6">
                <div className="flex items-center justify-between gap-3 mb-2.5">
                  <h2 className="font-serif italic font-bold text-[19px] sm:text-2xl text-white tracking-tight truncate">
                    {section.title}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setCategory(section.key)}
                    className="text-xs sm:text-sm font-medium text-neutral-200 hover:text-white flex items-center gap-0.5 whitespace-nowrap flex-shrink-0 cursor-pointer transition-colors"
                  >
                    <span>See All</span>
                    <ChevronRight size={15} className="stroke-[2.2]" />
                  </button>
                </div>

                <div className="flex items-start gap-2.5 sm:gap-3.5 overflow-x-auto pb-1.5 scrollbar-none touch-pan-x touch-pan-y">
                  {section.items.slice(0, 15).map((movie, idx) => {
                    const ratingLabel = formatImdbRating(movie.rating);
                    const isSeries = isSeriesContent(movie);
                    const releaseYear = getMovieReleaseYear(movie);
                    return (
                      <div
                        key={movie.id}
                        onClick={() => handleMovieClick(movie)}
                        className="flex-shrink-0 w-[100px] min-[390px]:w-[106px] sm:w-[142px] md:w-[158px] cursor-pointer group"
                      >
                        <div className="relative aspect-[2/3] rounded-xl overflow-hidden bg-black border border-white/15 group-hover:border-white/45 shadow-lg transition-colors">
                          <PosterImage
                            posterUrl={movie.posterUrl}
                            backdropUrl={movie.backdropUrl}
                            title={movie.title}
                            year={movie.releaseYear}
                            width={420}
                            alt={movie.title}
                            isSeries={isSeries}
                            loading={section.key === 'Trending' && idx < 6 ? 'eager' : 'lazy'}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/55 via-38% to-transparent" />

                          <div className="absolute inset-x-1.5 bottom-2 flex flex-col items-center text-center gap-1">
                            <h3 className="text-[11px] sm:text-xs font-bold text-white line-clamp-2 leading-tight drop-shadow">
                              {movie.title}
                            </h3>
                            {ratingLabel ? (
                              <div className="flex items-center justify-center gap-1">
                                <Star size={11} className="fill-[#facc15] text-[#facc15]" />
                                <span className="text-[11px] font-bold text-white tabular-nums drop-shadow">
                                  {ratingLabel}
                                </span>
                              </div>
                            ) : releaseYear > 0 ? (
                              <span className="text-[10px] font-medium text-neutral-300 tabular-nums drop-shadow">
                                {releaseYear}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          <div className="h-4" />
        </div>
      )}

      {/* Existing Movie & Series Details Modal (Preserved) */}
      <AnimatePresence>
        {resolvedSelectedMovie && !playingMovie && (
          <MovieDetailsModal
            key={`details-${resolvedSelectedMovie.id || resolvedSelectedMovie.imdbId || 'current'}`}
            isOpen={Boolean(resolvedSelectedMovie)}
            movie={resolvedSelectedMovie}
            onClose={closeMovieDetails}
            onWatchNow={(m, sIdx, eIdx, lang) => handleWatchNow(m, sIdx, eIdx, lang)}
            allMovies={movies}
            userId={user?.uid || 'guest_user'}
            isSavedInMyList={Boolean(
              resolvedSelectedMovie &&
                myListIds.has(resolvedSelectedMovie.id || resolvedSelectedMovie.imdbId)
            )}
            onToggleMyList={(m) => toggleMyList({ stopPropagation: () => {} } as any, m)}
            onSelectMovie={(m) => {
              setActiveSeasonIndex(0);
              setActiveEpisodeIndex(0);
              selectedMovieRef.current = m;
              setSelectedMovie(m);
            }}
            initialSeasonIndex={activeSeasonIndex}
            initialEpisodeIndex={activeEpisodeIndex}
          />
        )}
      </AnimatePresence>

      {/* Existing In-App Video Player Modal (Preserved) */}
      {playingMovie && (
        <VideoPlayerModal
          isOpen={Boolean(playingMovie)}
          onClose={closePlayer}
          manageHistory={false}
          title={playingMovie.title}
          videoUrl={playingMovie.streamingUrl || ''}
          videoQualities={playingMovie.videoQualities}
          category={playingMovie.displayCategory}
          posterUrl={playingMovie.posterUrl}
          movie={resolvedPlayingParentMovie}
          seasonIndex={playingMovie.seasonIndex ?? 0}
          episodeIndex={playingMovie.episodeIndex ?? 0}
          language={playingMovie.language || playingMovie.movie?.language}
          initialDuration={playingMovie.initialDuration || playingMovie.duration || 0}
          initialTime={playingMovie.currentTime || 0}
          initialQuality={playingMovie.selectedQuality}
          initialServer={playingMovie.selectedServer}
          onEpisodeChange={(sIdx, eIdx) => {
            activeSeasonIndexRef.current = sIdx;
            activeEpisodeIndexRef.current = eIdx;
            setActiveSeasonIndex(sIdx);
            setActiveEpisodeIndex(eIdx);
          }}
          onProgress={(curr, dur) => {
            const uid = user?.uid || 'guest_user';
            const m = playingMovie.movie || playingMovie;
            saveWatchProgress(
              uid,
              m,
              curr,
              dur,
              activeSeasonIndexRef.current,
              activeEpisodeIndexRef.current
            ).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
