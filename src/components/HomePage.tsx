import React, { useState, useEffect, useRef, useMemo } from 'react';
import MovieCard from './MovieCard';
import {
  Play,
  Film,
  Info,
  Flame,
  ChevronRight,
  ArrowLeft,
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
  saveWatchProgress,
} from '../services/userWatchService';
import {
  getEpisodeDisplayLabel,
  getMovieReleaseYear,
  getTimestampMs,
  sortMoviesList,
} from '../services/movieStorage';
import PosterImage from './PosterImage';
import { parseDurationToSeconds } from '../utils/duration';
import { resolveEpisodePlaybackDurationSec } from '../utils/playerHelpers';
import { getAppPreferences, isMatureContent } from '../services/userPreferencesService';
import { getWatchNowQualityLabel, normalizeQualityBadge } from '../utils/qualityBadge';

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

  const featuredMovies = useMemo(() => {
    if (movies.length === 0) return [];
    const ranked = [...movies].sort((a, b) => {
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

  const loadUserHistory = () => {
    const uid = user?.uid || 'guest_user';
    fetchMyList(uid)
      .then((list) => {
        const ids = new Set(list.map((item) => item.movieId));
        setMyListIds(ids);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadUserHistory();
  }, [user, playingMovie]);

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

  const {
    trendingNowMovies,
    popularMovies,
    latestMovies,
    popularSeries,
    actionMovies,
    suspenseMovies,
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

    return {
      trendingNowMovies: trendingSorted,
      popularMovies: popularMoviesSorted,
      latestMovies: latestMoviesSorted,
      popularSeries: popularSeriesSorted,
      actionMovies: getByGenre('action'),
      suspenseMovies: getByGenre('suspense'),
      comedyMovies: getByGenre('comedy'),
      romanceMovies: getByGenre('romance'),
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
      case 'Bollywood':
        return sortMoviesList(
          movies.filter(
            (m) =>
              m.displayCategory === 'Bollywood' ||
              m.originalCategory === 'Bollywood Movie' ||
              m.originalCategory === 'South Indian Movie'
          )
        );
      case 'Hollywood':
        return sortMoviesList(
          movies.filter(
            (m) => m.displayCategory === 'Hollywood' || m.originalCategory === 'Hollywood Movie'
          )
        );
      case 'Action':
        return actionMovies;
      case 'Suspense':
        return suspenseMovies;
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
    suspenseMovies,
    comedyMovies,
    romanceMovies,
    thrillerHorrorMovies,
    dramaMovies,
  ]);

  const categoryFilterChips = useMemo(
    () => [
      { label: 'All Movies', value: 'Movies' },
      { label: 'Trending', value: 'Trending' },
      { label: 'Popular', value: 'Popular' },
      { label: 'Latest', value: 'Latest' },
      { label: 'Bollywood', value: 'Bollywood' },
      { label: 'Hollywood', value: 'Hollywood' },
      { label: 'Web Series', value: 'Series' },
    ],
    []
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

      let epStream = getEpStream(ep);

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
        setActiveSeasonIndex(sIdx);
        setActiveEpisodeIndex(eIdx);
        const epDurationSec = resolveEpisodePlaybackDurationSec(ep);
        if (epDurationSec > 0 || resumeTime > 0) {
          saveWatchProgress(uid, movie, resumeTime, epDurationSec).catch(() => {});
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

  const renderHorizontalSection = (
    title: string,
    items: any[],
    seeAllCategory: string,
    eagerFirst = false
  ) => {
    if (!items || items.length === 0) return null;

    return (
      <section className="mt-6 max-w-7xl mx-auto w-full px-3.5 sm:px-6">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-1 h-5 rounded-full bg-gradient-to-b from-[#a855f7] to-[#7c3aed] flex-shrink-0" />
            <h2 className="text-lg sm:text-xl font-extrabold text-gray-900 tracking-tight truncate">
              {title}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setCategory(seeAllCategory)}
            className="text-xs sm:text-sm font-semibold text-[#a855f7] hover:text-purple-300 flex items-center gap-0.5 whitespace-nowrap flex-shrink-0 min-h-[36px] px-1 cursor-pointer transition-colors"
          >
            <span>See All</span>
            <ChevronRight size={15} className="stroke-[2.4]" />
          </button>
        </div>

        <div className="flex items-start gap-3 sm:gap-4 overflow-x-auto pb-2 scrollbar-none touch-pan-x touch-pan-y">
          {items.slice(0, 20).map((movie, idx) => {
            const releaseYear = movie?.releaseYear || movie?.year;
            const isSeries = isSeriesContent(movie);
            return (
              <div
                key={movie.id}
                onClick={() => handleMovieClick(movie)}
                className="flex-shrink-0 w-[114px] sm:w-[144px] md:w-[162px] cursor-pointer group"
              >
                <div className="relative aspect-[2/3] rounded-xl overflow-hidden bg-[#12101a] border border-white/10 group-hover:border-purple-500/60 shadow-lg shadow-black/60 transition-colors">
                  <PosterImage
                    posterUrl={movie.posterUrl}
                    backdropUrl={movie.backdropUrl}
                    title={movie.title}
                    year={releaseYear}
                    width={420}
                    alt={movie.title}
                    isSeries={isSeries}
                    loading={eagerFirst && idx < 6 ? 'eager' : 'lazy'}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                </div>
                <div className="mt-1.5 px-0.5 min-w-0">
                  <h3 className="text-xs sm:text-[13px] font-bold text-gray-900 truncate group-hover:text-purple-700 transition-colors leading-snug">
                    {movie.title}
                  </h3>
                  <p className="text-[11px] font-medium text-neutral-600 truncate mt-0.5">
                    {releaseYear ? String(releaseYear) : movie.displayCategory || (isSeries ? 'Series' : 'Movie')}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  const featuredQualityLabel = useMemo(() => {
    if (!currentFeatured) return 'HD';
    const explicit = normalizeQualityBadge(currentFeatured.qualityBadge);
    if (explicit !== 'NONE') return explicit;
    return getWatchNowQualityLabel(currentFeatured) === 'Holl Print' ? 'HDTC' : 'HD';
  }, [currentFeatured]);

  const featuredMetaLine = useMemo(() => {
    if (!currentFeatured) return '';
    const rawGenre = String(currentFeatured.genre || '').trim();
    const genreParts = rawGenre
      ? rawGenre
          .split(/[,/|·•]+/)
          .map((s: string) => s.trim())
          .filter(Boolean)
          .slice(0, 2)
      : [currentFeatured.displayCategory || currentFeatured.originalCategory || 'Movie'];
    const yr = getMovieReleaseYear(currentFeatured);
    return [...genreParts, yr > 0 ? String(yr) : ''].filter(Boolean).join(' • ');
  }, [currentFeatured]);

  const categoryTitleLabel = useMemo(() => {
    switch (category) {
      case 'Trending':
        return 'Trending Now';
      case 'Popular':
        return 'Popular Movies';
      case 'Latest':
        return 'Latest Movies';
      case 'Series':
        return 'Popular Web Series';
      case 'Movies':
        return 'All Movies';
      default:
        return category || 'Browse';
    }
  }, [category]);

  return (
    <div className="relative flex-1 w-full max-w-full bg-[#F8F9FA] text-gray-900 flex flex-col select-none touch-pan-y pt-0 pb-[calc(6rem+env(safe-area-inset-bottom))]">
      {toastMessage && (
        <div className="fixed top-[max(4.5rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[120] bg-neutral-900/95 border border-purple-500/50 text-white text-xs font-bold px-4 py-2.5 rounded-full shadow-2xl backdrop-blur-md max-w-[90vw] truncate">
          {toastMessage}
        </div>
      )}

      {category ? (
        <div className="flex-grow pt-3 max-w-7xl mx-auto w-full touch-pan-y">
          <div className="px-3.5 sm:px-6 mb-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setCategory(null)}
                aria-label="Back to Home"
                className="w-10 h-10 rounded-full bg-neutral-200 hover:bg-purple-600 hover:text-white border border-neutral-300 flex items-center justify-center text-neutral-800 flex-shrink-0 cursor-pointer transition-colors"
              >
                <ArrowLeft size={18} />
              </button>
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-1 h-5 rounded-full bg-gradient-to-b from-[#a855f7] to-[#7c3aed] flex-shrink-0" />
                <h1 className="text-gray-900 font-extrabold text-lg sm:text-2xl tracking-tight truncate">
                  {categoryTitleLabel}
                </h1>
              </div>
            </div>
          </div>

          {/* Purple Category Filter Chips */}
          <div className="px-3.5 sm:px-6 mb-4 flex items-center gap-2 overflow-x-auto scrollbar-none pb-1">
            {categoryFilterChips.map((chip) => {
              const isActive = category === chip.value;
              return (
                <button
                  key={chip.value}
                  type="button"
                  onClick={() => setCategory(chip.value)}
                  className={`px-4 py-2.5 rounded-2xl text-xs font-bold whitespace-nowrap flex-shrink-0 transition-all cursor-pointer border shadow-sm ${
                    isActive
                      ? 'bg-gradient-to-r from-[#7c3aed] to-[#9333ea] border-purple-400/50 text-white shadow-purple-600/30'
                      : 'bg-neutral-900 border-neutral-800 text-neutral-200 hover:bg-neutral-800 hover:text-white'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {categoryMovies.length === 0 ? (
            <div className="py-24 px-4 text-center">
              <Film className="mx-auto mb-3 text-purple-600/50" size={44} />
              <h2 className="text-xl font-bold text-gray-900 tracking-tight mb-1">
                No {categoryTitleLabel} Found
              </h2>
              <p className="text-xs text-neutral-600 max-w-xs mx-auto">
                No titles have been uploaded to this category yet.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4 px-3.5 sm:px-6 pb-8">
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
        <div className="max-w-7xl mx-auto w-full px-3.5 sm:px-6 pt-3 space-y-6">
          <div className="w-full h-[230px] sm:h-[340px] rounded-2xl sm:rounded-3xl bg-[#12101b] border border-white/10 animate-pulse" />
          <div className="space-y-3">
            <div className="w-36 h-5 rounded bg-white/10 animate-pulse" />
            <div className="flex gap-3 overflow-hidden">
              {[0, 1, 2, 3, 4].map((n) => (
                <div key={n} className="w-[114px] sm:w-[144px] flex-shrink-0 space-y-2">
                  <div className="aspect-[2/3] rounded-xl bg-[#12101b] animate-pulse" />
                  <div className="h-3 w-4/5 rounded bg-white/10 animate-pulse" />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : movies.length === 0 ? (
        <div className="relative flex-1 min-h-[60dvh] flex flex-col items-center justify-center p-6 text-center">
          <Film size={44} className="text-purple-600/50 mb-3" />
          <h2 className="text-xl font-bold text-gray-900 tracking-tight mb-1">No Content Found</h2>
          <p className="text-xs text-neutral-600 max-w-sm">
            Please upload movies or series in the Admin panel.
          </p>
        </div>
      ) : (
        <div className="flex flex-col w-full">
          {/* Cinematic Featured Banner */}
          {currentFeatured && (
            <div className="max-w-7xl mx-auto w-full px-3.5 sm:px-6 pt-3">
              <div
                className="relative w-full h-[240px] sm:h-[340px] md:h-[400px] lg:h-[440px] rounded-2xl sm:rounded-3xl overflow-hidden border border-white/10 bg-[#100c1b] shadow-[0_18px_50px_rgba(124,58,237,0.18)] select-none touch-pan-y"
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                onMouseDown={handleTouchStart}
                onMouseMove={handleTouchMove}
                onMouseUp={handleTouchEnd}
              >
                <AnimatePresence initial={false} custom={slideDirection}>
                  <motion.div
                    key={currentFeatured.id || activeSlideIndex}
                    custom={slideDirection}
                    variants={slideVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{
                      x: { type: 'tween', ease: [0.22, 1, 0.36, 1], duration: 0.35 },
                      opacity: { duration: 0.25 },
                    }}
                    className="absolute inset-0 will-change-transform cursor-pointer touch-pan-y"
                    onClick={() => {
                      if (!isSwiping && !isSwipingRef.current) {
                        handleMovieClick(currentFeatured);
                      }
                    }}
                  >
                    <PosterImage
                      posterUrl={currentFeatured.backdropUrl || currentFeatured.posterUrl}
                      backdropUrl={currentFeatured.posterUrl}
                      title={currentFeatured.title}
                      year={currentFeatured.releaseYear}
                      width={1200}
                      alt={currentFeatured.title}
                      loading="eager"
                      className="absolute inset-0 w-full h-full object-cover object-center sm:object-right-top brightness-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-r from-[#07050d] via-[#07050d]/80 via-45% to-transparent" />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#07050d]/95 via-transparent to-[#07050d]/25" />
                  </motion.div>
                </AnimatePresence>

                {/* Left-Aligned Hero Metadata & Buttons */}
                <div className="relative z-10 h-full flex flex-col justify-end p-4 sm:p-7 md:p-9 max-w-[82%] sm:max-w-[58%] pointer-events-none">
                  {/* Trending & Quality Badges */}
                  <div className="flex items-center gap-2 mb-2">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-600/85 border border-red-400/35 text-white text-[11px] font-bold shadow">
                      <Flame size={12} className="fill-amber-300 text-amber-300" />
                      <span>Trending</span>
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-black/65 border border-white/20 text-neutral-100 text-[11px] font-bold backdrop-blur-sm">
                      {featuredQualityLabel}
                    </span>
                  </div>

                  {/* Movie Title */}
                  <h1 className="text-2xl sm:text-4xl lg:text-5xl font-black tracking-tight text-white leading-[1.05] drop-shadow-xl line-clamp-2">
                    {currentFeatured.title}
                  </h1>

                  {/* Genre & Release Year */}
                  {featuredMetaLine && (
                    <p className="text-xs sm:text-sm text-neutral-200 font-medium mt-1.5 truncate">
                      {featuredMetaLine}
                    </p>
                  )}

                  {/* Synopsis */}
                  {currentFeatured.description && (
                    <p className="text-[11px] sm:text-sm text-neutral-300/90 leading-snug mt-1.5 line-clamp-2 max-w-md">
                      {currentFeatured.description}
                    </p>
                  )}

                  {/* Watch Now + Info Details Buttons */}
                  <div className="flex items-center gap-2.5 mt-3.5 sm:mt-5 pointer-events-auto">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleWatchNow(currentFeatured);
                      }}
                      className="min-h-[40px] sm:min-h-[44px] px-4 sm:px-6 rounded-full bg-gradient-to-r from-[#7c3aed] to-[#9333ea] hover:from-[#8b5cf6] hover:to-[#a855f7] text-white font-bold text-xs sm:text-sm flex items-center gap-2 shadow-[0_8px_24px_rgba(147,51,234,0.45)] active:scale-95 transition-all cursor-pointer"
                    >
                      <Play size={15} fill="white" />
                      <span>Watch Now</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMovieClick(currentFeatured);
                      }}
                      aria-label="Details"
                      title="Movie Details"
                      className="w-[40px] h-[40px] sm:w-[44px] sm:h-[44px] rounded-full bg-[#161124]/80 hover:bg-[#231a3a] border-2 border-[#8b5cf6] text-white flex items-center justify-center backdrop-blur-sm active:scale-95 transition-all cursor-pointer"
                    >
                      <Info size={18} />
                    </button>
                  </div>
                </div>
              </div>

              {/* Carousel Pagination Dots Below Banner */}
              {featuredMovies.length > 1 && (
                <div className="flex items-center justify-center gap-1.5 mt-3">
                  {featuredMovies.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      aria-label={`Show featured slide ${idx + 1}`}
                      onClick={() => {
                        setSlideDirection(idx > activeSlideIndex ? 1 : -1);
                        setActiveSlideIndex(idx);
                      }}
                      className={`h-1.5 rounded-full transition-all cursor-pointer ${
                        idx === activeSlideIndex
                          ? 'w-6 bg-[#8b5cf6]'
                          : 'w-1.5 bg-neutral-300 hover:bg-neutral-400'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Quick Category Chips Bar matching reference design */}
          <div className="max-w-7xl mx-auto w-full px-3.5 sm:px-6 mt-4 mb-2">
            <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-1">
              {categoryFilterChips.map((chip) => (
                <button
                  key={chip.value}
                  type="button"
                  onClick={() => setCategory(chip.value)}
                  className="px-4 py-2.5 rounded-2xl bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-bold whitespace-nowrap flex-shrink-0 border border-neutral-800 shadow-sm transition-all cursor-pointer flex items-center gap-1.5"
                >
                  <span>{chip.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Primary Horizontal Scrollable Rows */}
          {renderHorizontalSection('Trending Now', trendingNowMovies, 'Trending', true)}
          {renderHorizontalSection('Popular Movies', popularMovies, 'Popular', true)}
          {renderHorizontalSection('Latest Movies', latestMovies, 'Latest', false)}
          {renderHorizontalSection('Popular Web Series', popularSeries, 'Series', false)}

          {/* Preserved Genre Rows */}
          {renderHorizontalSection('Action & Adventure', actionMovies, 'Action', false)}
          {renderHorizontalSection('Suspenseful Movies', suspenseMovies, 'Suspense', false)}
          {renderHorizontalSection('Comedy Movies', comedyMovies, 'Comedy', false)}
          {renderHorizontalSection('Romantic Movies', romanceMovies, 'Romance', false)}
          {renderHorizontalSection('Thriller & Horror', thrillerHorrorMovies, 'Thriller & Horror', false)}
          {renderHorizontalSection('Drama Movies', dramaMovies, 'Drama', false)}

          <div className="h-6" />
        </div>
      )}

      {/* Existing Movie & Series Details Modal */}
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

      {/* Existing In-App Video Player Modal */}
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
          onEpisodeChange={(sIdx, eIdx) => {
            setActiveSeasonIndex(sIdx);
            setActiveEpisodeIndex(eIdx);
          }}
          onProgress={(curr, dur) => {
            const uid = user?.uid || 'guest_user';
            const m = playingMovie.movie || playingMovie;
            saveWatchProgress(uid, m, curr, dur).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
