import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Cast,
  Play,
  Bookmark,
  CheckCircle2,
  MoreVertical,
  ChevronRight,
  ChevronDown,
  Star,
  Film,
  Tv,
  Volume2,
  Check,
  X,
  Trash2,
  Loader2,
} from 'lucide-react';
import DownloadOptionsModal from './DownloadOptionsModal';
import CastCrewPage, {
  CastMemberItem,
  CrewMemberItem,
  PersonAvatar,
  PersonDetailsModal,
} from './CastCrewPage';
import TVCastModal from './TVCastModal';
import PosterImage from './PosterImage';
import { Capacitor } from '@capacitor/core';
import { abortLocalBridgeStreams, buildApiUrl, isUsingLocalNativeBridge } from '../utils/apiConfig';
import { useDownloads } from '../hooks/useDownloads';
import { useAuth } from '../context/AuthContext';
import {
  addToMyList,
  removeFromMyList,
  isMovieWatchedByUser,
  setMovieWatchedByUser,
  fetchMovieReviews,
  saveUserReview,
  deleteUserReview,
  UserReviewItem,
} from '../services/userWatchService';
import { getAppPreferences } from '../services/userPreferencesService';
import {
  fetchStreamInfo,
  formatHumanDuration,
  parseDurationToSeconds,
} from '../utils/duration';
import { resolveEpisodePlaybackDurationSec } from '../utils/playerHelpers';
import { isEpisodeNewActive, getEpisodeDisplayLabel } from '../services/movieStorage';
import {
  DEFAULT_MOVIE_PALETTE,
  extractPosterPalette,
  MovieThemePalette,
} from '../utils/posterColor';
import type { EnrichedMovieMetadata } from '../server/movieEnrichment';

interface MovieDetailsModalProps {
  movie: any | null;
  isOpen: boolean;
  onClose: () => void;
  onWatchNow: (movie: any, seasonIndex?: number, episodeIndex?: number, audioLanguage?: string) => void;
  allMovies?: any[];
  userId?: string;
  isSavedInMyList?: boolean;
  onToggleMyList?: (movie: any) => void;
  onSelectMovie?: (movie: any) => void;
  initialSeasonIndex?: number;
  initialEpisodeIndex?: number;
}

function TomatoIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="13.5" r="8.5" fill="#FA320A" />
      <path
        d="M12 5.5C10.5 3.5 8 3 6.5 4.2C8.3 5 9.6 5.8 10.3 6.5C8.5 6.4 6.8 7 5.5 8.2C7.4 8 9.2 8.2 10.6 8.9C11.4 7.7 12.6 7.7 13.4 8.9C14.8 8.2 16.6 8 18.5 8.2C17.2 7 15.5 6.4 13.7 6.5C14.4 5.8 15.7 5 17.5 4.2C16 3 13.5 3.5 12 5.5Z"
        fill="#2B9348"
      />
    </svg>
  );
}

function PopcornIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6.5 10H17.5L16 21H8L6.5 10Z" fill="#E53935" />
      <path d="M9.5 10L10.2 21M14.5 10L13.8 21" stroke="#FFF" strokeWidth="1.6" />
      <circle cx="8.5" cy="8" r="2.6" fill="#FFD54F" />
      <circle cx="12" cy="6.8" r="2.8" fill="#FFE082" />
      <circle cx="15.5" cy="8" r="2.6" fill="#FFD54F" />
    </svg>
  );
}

function ReviewBubbleIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      <polygon
        points="12 6.8 13.2 9.3 16 9.7 14 11.6 14.5 14.4 12 13.1 9.5 14.4 10 11.6 8 9.7 10.8 9.3 12 6.8"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}

function formatReviewDate(ms: number): string {
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export default function MovieDetailsModal({
  movie,
  isOpen,
  onClose,
  onWatchNow,
  userId: propUserId,
  isSavedInMyList = false,
  onToggleMyList,
  initialSeasonIndex = 0,
  initialEpisodeIndex = 0,
}: MovieDetailsModalProps) {
  const { user } = useAuth();
  const effectiveUserId = propUserId || user?.uid || 'guest_user';
  const defaultReviewerName =
    user?.displayName ||
    (user?.email ? user.email.split('@')[0] : '') ||
    'Viewer';

  const [activeSeasonIndex, setActiveSeasonIndex] = useState(initialSeasonIndex);
  const [selectedEpisodeIdx, setSelectedEpisodeIdx] = useState<number>(initialEpisodeIndex);
  const [isSeasonDropdownOpen, setIsSeasonDropdownOpen] = useState(false);
  const [isAudioDropdownOpen, setIsAudioDropdownOpen] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState<string>(
    () => getAppPreferences().preferredLanguage || 'Hindi'
  );
  const [localSavedInList, setLocalSavedInList] = useState<boolean>(isSavedInMyList);
  const [isWatched, setIsWatched] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const heroPosterLayerRef = useRef<HTMLDivElement | null>(null);
  const heroTitleRef = useRef<HTMLDivElement | null>(null);
  const stickyHeaderBgRef = useRef<HTMLDivElement | null>(null);
  const stickyTitleRef = useRef<HTMLDivElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);

  const [probedMovieDurationSec, setProbedMovieDurationSec] = useState<number>(0);
  const [probedEpisodeDurations, setProbedEpisodeDurations] = useState<Record<string, number>>({});
  const [palette, setPalette] = useState<MovieThemePalette>(DEFAULT_MOVIE_PALETTE);
  const [enriched, setEnriched] = useState<EnrichedMovieMetadata | null>(null);
  const [isEnriching, setIsEnriching] = useState(false);
  const [isSynopsisExpanded, setIsSynopsisExpanded] = useState(false);

  // Nested UI overlays
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [showCastCrewPage, setShowCastCrewPage] = useState(false);
  const [showTVCastModal, setShowTVCastModal] = useState(false);
  const [showAgeAdvisory, setShowAgeAdvisory] = useState(false);
  const [selectedPerson, setSelectedPerson] = useState<{
    name: string;
    subtitle?: string;
    photoUrl?: string;
  } | null>(null);

  // Ratings & Reviews state
  const [reviews, setReviews] = useState<UserReviewItem[]>([]);
  const [showReviewSheet, setShowReviewSheet] = useState(false);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState<string>('');
  const [reviewerNameInput, setReviewerNameInput] = useState<string>(defaultReviewerName);
  const [isSavingReview, setIsSavingReview] = useState(false);

  const { activeDownloads, startDownload } = useDownloads();

  const seasonsList = Array.isArray(movie?.seasons) ? movie.seasons : [];
  const isSeries = Boolean(
    seasonsList.length > 0 ||
      movie?.contentType === 'series' ||
      String(movie?.displayCategory || '').toLowerCase().includes('series') ||
      String(movie?.originalCategory || '').toLowerCase().includes('series')
  );
  const hasRealSeasons = isSeries && seasonsList.length > 0;
  const movieId = movie?.id || movie?.imdbId || '';

  useEffect(() => {
    setLocalSavedInList(isSavedInMyList);
  }, [isSavedInMyList, movie?.id]);

  const applyHeroScrollTransforms = useCallback((scrollTop: number) => {
    const safeTop = Math.max(0, scrollTop);
    const collapseDist = 260;
    const progress = Math.min(1, safeTop / collapseDist);

    if (heroPosterLayerRef.current) {
      const parallaxY = Math.min(safeTop * 0.42, 145);
      const scale = 1 - progress * 0.05;
      const posterOpacity = 1 - Math.pow(progress, 1.15) * 0.92;
      heroPosterLayerRef.current.style.transform = `translate3d(0, ${parallaxY.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
      heroPosterLayerRef.current.style.opacity = posterOpacity.toFixed(3);
    }

    if (heroTitleRef.current) {
      const titleFade = Math.min(1, progress / 0.65);
      heroTitleRef.current.style.transform = `translate3d(0, ${(-titleFade * 12).toFixed(2)}px, 0)`;
      heroTitleRef.current.style.opacity = (1 - titleFade).toFixed(3);
    }

    const headerProgress = Math.max(0, Math.min(1, (progress - 0.52) / 0.38));
    if (stickyHeaderBgRef.current) {
      stickyHeaderBgRef.current.style.opacity = headerProgress.toFixed(3);
    }
    if (stickyTitleRef.current) {
      stickyTitleRef.current.style.opacity = headerProgress.toFixed(3);
      stickyTitleRef.current.style.transform = `translate3d(0, ${((1 - headerProgress) * 8).toFixed(2)}px, 0)`;
    }
  }, []);

  const handleDetailsScroll = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const el = scrollContainerRef.current;
      if (!el) return;
      applyHeroScrollTransforms(el.scrollTop);
    });
  }, [applyHeroScrollTransforms]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, []);

  // Reset state on movie change
  useEffect(() => {
    if (movie) {
      const maxSIdx = Math.max(0, (movie.seasons?.length || 1) - 1);
      const clampedSeasonIdx = Math.max(0, Math.min(initialSeasonIndex, maxSIdx));
      const targetSeason = movie.seasons?.[clampedSeasonIdx];
      const maxEIdx = Math.max(0, (targetSeason?.episodes?.length || 1) - 1);
      const clampedEpIdx = Math.max(0, Math.min(initialEpisodeIndex, maxEIdx));
      setActiveSeasonIndex(clampedSeasonIdx);
      setSelectedEpisodeIdx(clampedEpIdx);
      setIsSeasonDropdownOpen(false);
      setIsAudioDropdownOpen(false);
      setProbedMovieDurationSec(0);
      setProbedEpisodeDurations({});
      setShowDownloadModal(false);
      setShowCastCrewPage(false);
      setShowTVCastModal(false);
      setShowReviewSheet(false);
      setShowAgeAdvisory(false);
      setSelectedPerson(null);
      setIsSynopsisExpanded(false);
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      applyHeroScrollTransforms(0);
    }
  }, [movie?.id, initialSeasonIndex, initialEpisodeIndex, applyHeroScrollTransforms]);

  // Lock body scroll while open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  // Extract poster color palette for seamless artwork-matched background gradient
  useEffect(() => {
    if (!isOpen || !movie) return;
    let cancelled = false;
    const artSrc = movie.posterUrl || movie.backdropUrl;
    extractPosterPalette(artSrc).then((pal) => {
      if (!cancelled) setPalette(pal);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, movie?.id, movie?.posterUrl, movie?.backdropUrl]);

  // Fetch dynamic movie metadata (Cast & Crew, Age Rating, IMDb / RT / Metacritic)
  useEffect(() => {
    if (!isOpen || !movie) return;
    let cancelled = false;
    setEnriched(null);
    setIsEnriching(true);

    const params = new URLSearchParams();
    if (movie.imdbId) params.set('imdbId', String(movie.imdbId));
    if (movie.title) params.set('title', String(movie.title));
    if (movie.releaseYear) params.set('year', String(movie.releaseYear));
    params.set('type', isSeries ? 'series' : String(movie.contentType || 'movie'));
    if (movie.cast) params.set('cast', String(movie.cast));
    if (movie.director) params.set('director', String(movie.director));

    fetch(buildApiUrl(`/api/metadata/enrich-movie?${params.toString()}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json?.status === 'ok' && json?.data) {
          setEnriched(json.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsEnriching(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, movie?.id, movie?.imdbId, movie?.title]);

  // Load Watched state & User Reviews
  useEffect(() => {
    if (!isOpen || !movieId) return;
    let cancelled = false;

    isMovieWatchedByUser(effectiveUserId, movieId)
      .then((val) => {
        if (!cancelled) setIsWatched(val);
      })
      .catch(() => {});

    fetchMovieReviews(effectiveUserId, movieId)
      .then((list) => {
        if (cancelled) return;
        // Also merge any embedded reviews attached directly to movie document if present
        const embedded: UserReviewItem[] = Array.isArray(movie?.reviews)
          ? movie.reviews.map((r: any, idx: number) => ({
              id: r.id || `seed_${idx}`,
              movieId,
              userId: r.userId || `critic_${idx}`,
              reviewerName: String(r.reviewerName || r.author || 'Reviewer'),
              rating: Math.max(1, Math.min(5, Number(r.rating || 4))),
              comment: String(r.comment || r.text || ''),
              createdAtMs: Number(r.createdAtMs || 0),
            }))
          : [];
        const combined = [...list];
        for (const emb of embedded) {
          if (!combined.some((x) => x.id === emb.id)) {
            combined.push(emb);
          }
        }
        setReviews(combined);
        const myExisting = list.find((r) => r.userId === effectiveUserId);
        if (myExisting) {
          setReviewRating(myExisting.rating);
          setReviewComment(myExisting.comment);
          setReviewerNameInput(myExisting.reviewerName);
        } else {
          setReviewRating(5);
          setReviewComment('');
          setReviewerNameInput(defaultReviewerName);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isOpen, effectiveUserId, movieId]);

  const showToast = (msg: string) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToastMessage(msg);
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 2600);
  };

  // Real available languages
  const availableLanguages = useMemo(() => {
    const fallback = ['Original Audio'];
    const rawLang = movie?.language || enriched?.language || '';
    if (rawLang && typeof rawLang === 'string') {
      const parts = rawLang
        .split(/[,/|]/)
        .map((s: string) => s.trim())
        .filter(Boolean);
      if (parts.length > 0) return parts;
    }
    return fallback;
  }, [movie?.language, enriched?.language]);

  useEffect(() => {
    if (availableLanguages.length === 0) return;
    const prefLang = getAppPreferences().preferredLanguage;
    const matchedPref = availableLanguages.find(
      (l) => l.toLowerCase() === String(prefLang || '').toLowerCase()
    );
    if (matchedPref) {
      setSelectedLanguage(matchedPref);
    } else if (!availableLanguages.includes(selectedLanguage)) {
      setSelectedLanguage(availableLanguages[0]);
    }
  }, [availableLanguages]);

  // Prefetch real stream-info duration for accurate runtime
  useEffect(() => {
    if (!isOpen || !movie) return;
    let cancelled = false;

    if (!hasRealSeasons) {
      const candidateUrl =
        movie.streamingUrl ||
        movie.videoQualities?.['1080p'] ||
        movie.videoQualities?.['720p'] ||
        movie.videoQualities?.['480p'] ||
        '';
      if (candidateUrl) {
        fetchStreamInfo(candidateUrl, { timeoutMs: 8000 }).then((info) => {
          const sec = Number(info?.durationSec || 0);
          if (!cancelled && Number.isFinite(sec) && sec > 0) {
            setProbedMovieDurationSec(Math.round(sec));
          }
        });
      }
      return () => {
        cancelled = true;
      };
    }

    if (Capacitor.isNativePlatform() && isUsingLocalNativeBridge()) {
      return () => {
        cancelled = true;
      };
    }

    const activeSeasonObj = seasonsList[activeSeasonIndex] || seasonsList[0];
    const eps: any[] = activeSeasonObj?.episodes || [];
    const probeEpisodes = async () => {
      const curEpIdx = selectedEpisodeIdx;
      const ordered = [
        ...(eps[curEpIdx] ? [eps[curEpIdx]] : []),
        ...eps.slice(0, 10).filter((_, idx) => idx !== curEpIdx),
      ];
      for (const ep of ordered) {
        if (cancelled) break;
        const url = String(ep?.streamUrl || '').trim();
        if (!url || !/t\.me|telegram\.me/i.test(url)) continue;
        const isSelectedEp = ep === eps[curEpIdx];
        const hasStoredDur =
          (typeof ep?.durationSec === 'number' && ep.durationSec > 0) ||
          parseDurationToSeconds(ep?.duration) > 0;
        if (hasStoredDur && !isSelectedEp) continue;

        const info = await fetchStreamInfo(url, { timeoutMs: 8000 });
        const sec = Number(info?.durationSec || 0);
        if (!cancelled && Number.isFinite(sec) && sec > 0) {
          const rounded = Math.round(sec);
          setProbedEpisodeDurations((prev) => (prev[url] === rounded ? prev : { ...prev, [url]: rounded }));
        }
      }
    };
    probeEpisodes();

    return () => {
      cancelled = true;
    };
  }, [isOpen, movie?.id, hasRealSeasons, activeSeasonIndex]);

  // Build Cast & Crew lists dynamically from enriched data + local movie fallback
  const castList: CastMemberItem[] = useMemo(() => {
    if (enriched?.cast && enriched.cast.length > 0) {
      return enriched.cast;
    }
    if (movie?.cast && typeof movie.cast === 'string') {
      return movie.cast
        .split(/[,/|]/)
        .map((n: string) => n.trim())
        .filter(Boolean)
        .map((name: string) => ({ name, character: '', photoUrl: '' }));
    }
    return [];
  }, [enriched?.cast, movie?.cast]);

  const crewList: CrewMemberItem[] = useMemo(() => {
    if (enriched?.crew && enriched.crew.length > 0) {
      return enriched.crew;
    }
    if (movie?.director && typeof movie.director === 'string') {
      return movie.director
        .split(',')
        .map((n: string) => n.trim())
        .filter(Boolean)
        .map((name: string) => ({ name, role: 'Director', photoUrl: '' }));
    }
    return [];
  }, [enriched?.crew, movie?.director]);

  if (!isOpen || !movie) return null;

  const safeSeasonIndex =
    seasonsList.length > 0 ? Math.min(activeSeasonIndex, seasonsList.length - 1) : 0;
  const currentSeason = seasonsList[safeSeasonIndex] || seasonsList[0];
  const episodeList: any[] = Array.isArray(currentSeason?.episodes) ? currentSeason.episodes : [];
  const primaryEpIdx = hasRealSeasons && episodeList[selectedEpisodeIdx] ? selectedEpisodeIdx : 0;
  const currentEpisodeObj = hasRealSeasons ? episodeList[primaryEpIdx] : null;

  const knownMovieDurationSec =
    (typeof movie.duration === 'number' && movie.duration > 0 ? movie.duration : 0) ||
    parseDurationToSeconds(movie.runtime || enriched?.runtime) ||
    probedMovieDurationSec;
  const formattedMovieDuration = formatHumanDuration(
    movie.runtime || enriched?.runtime,
    knownMovieDurationSec
  );

  const rawStreamUrl = hasRealSeasons
    ? String(
        currentEpisodeObj?.streamUrl ||
          currentEpisodeObj?.videoQualities?.['720p'] ||
          currentEpisodeObj?.videoQualities?.['1080p'] ||
          ''
      ).trim()
    : String(
        movie.streamingUrl ||
          movie.videoQualities?.['720p'] ||
          movie.videoQualities?.['1080p'] ||
          ''
      ).trim();

  const enrichMovieWithResolvedDuration = (sIdx = safeSeasonIndex, eIdx = 0) => {
    if (!movie) return movie;
    if (!hasRealSeasons) {
      return knownMovieDurationSec > 0 && !(movie.duration > 0)
        ? { ...movie, duration: knownMovieDurationSec }
        : movie;
    }
    const season = seasonsList[sIdx];
    const ep = season?.episodes?.[eIdx];
    const epUrl = String(ep?.streamUrl || '').trim();
    const probedSec = epUrl ? probedEpisodeDurations[epUrl] || 0 : 0;
    const epSec = probedSec > 0 ? probedSec : resolveEpisodePlaybackDurationSec(ep, probedSec);
    if (epSec > 0 && ep && (!ep.durationSec || (probedSec > 0 && Math.abs(probedSec - ep.durationSec) >= 15))) {
      const updatedSeasons = seasonsList.map((s: any, si: number) =>
        si !== sIdx
          ? s
          : {
              ...s,
              episodes: (s.episodes || []).map((eItem: any, ei: number) =>
                ei === eIdx ? { ...eItem, durationSec: epSec } : eItem
              ),
            }
      );
      return { ...movie, seasons: updatedSeasons };
    }
    return movie;
  };

  const handleToggleList = async () => {
    if (onToggleMyList) {
      onToggleMyList(movie);
      setLocalSavedInList((prev) => !prev);
      showToast(localSavedInList ? 'Removed from Watchlist' : 'Added to Watchlist');
      return;
    }
    if (!effectiveUserId || !movieId) return;
    if (localSavedInList) {
      await removeFromMyList(effectiveUserId, movieId);
      setLocalSavedInList(false);
      showToast('Removed from Watchlist');
    } else {
      await addToMyList(effectiveUserId, movie);
      setLocalSavedInList(true);
      showToast('Added to Watchlist');
    }
  };

  const handleToggleWatched = async () => {
    if (!movieId) return;
    const next = !isWatched;
    setIsWatched(next);
    await setMovieWatchedByUser(effectiveUserId, movie, next).catch(() => {});
    showToast(next ? 'Marked as Watched' : 'Removed Watched status');
  };

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movieId) return;
    setIsSavingReview(true);
    try {
      const saved = await saveUserReview(effectiveUserId, movieId, {
        rating: reviewRating,
        comment: reviewComment,
        reviewerName: reviewerNameInput,
      });
      setReviews((prev) => {
        const others = prev.filter((r) => r.userId !== saved.userId);
        return [saved, ...others];
      });
      setShowReviewSheet(false);
      showToast('Rating & review saved!');
    } finally {
      setIsSavingReview(false);
    }
  };

  const handleDeleteOwnReview = async () => {
    if (!movieId) return;
    await deleteUserReview(effectiveUserId, movieId);
    setReviews((prev) => prev.filter((r) => r.userId !== effectiveUserId));
    setReviewComment('');
    setShowReviewSheet(false);
    showToast('Review deleted');
  };

  const startPlayback = (sIdx = safeSeasonIndex, eIdx = primaryEpIdx) => {
    abortLocalBridgeStreams();
    const enrichedMovie = enrichMovieWithResolvedDuration(sIdx, eIdx);
    onWatchNow(
      {
        ...enrichedMovie,
        ...(!hasRealSeasons && !enrichedMovie?.streamingUrl && rawStreamUrl
          ? { streamingUrl: rawStreamUrl }
          : {}),
      },
      sIdx,
      eIdx,
      selectedLanguage
    );
  };

  const displayYear = movie.releaseYear || enriched?.releaseYear || '';
  const displayGenre = String(movie.genre || enriched?.genre || movie.displayCategory || '')
    .split(/[,/|]/)
    .map((g: string) => g.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(', ');
  const displayLanguage = availableLanguages.slice(0, 2).join(', ');
  const displayDirector = movie.director || enriched?.director || '';
  const displaySynopsis = String(movie.description || enriched?.description || '').trim();

  const ageRatingCode = String(movie.ageRating || enriched?.ageRating || '').trim();
  const ageChipLabel = String(movie.ageLabel || enriched?.ageLabel || (ageRatingCode ? `Rated ${ageRatingCode}` : '')).trim();
  const ageAdvisoryText = String(enriched?.ageAdvisory || (ageRatingCode ? `Rated ${ageRatingCode}` : '')).trim();

  const imdbScore =
    enriched?.ratings?.imdb ||
    (typeof movie.rating === 'number' && movie.rating > 0 ? Number(movie.rating).toFixed(1) : '');
  const rtScore = enriched?.ratings?.rottenTomatoes || movie.rottenTomatoesRating || '';
  const metacriticScore = enriched?.ratings?.metacritic || '';
  const seriesScore = enriched?.ratings?.seriesScore || '';

  const activeDownloadForTitle = activeDownloads.find(
    (d) => d.movieId === movieId && d.status !== 'error'
  );

  // Compute overall review average when user reviews exist, otherwise map IMDb/10 -> 5 stars
  const userReviewAverage = useMemo(() => {
    if (reviews.length === 0) return null;
    const total = reviews.reduce((acc, r) => acc + (Number(r.rating) || 0), 0);
    return (total / reviews.length).toFixed(1);
  }, [reviews]);

  const overallFiveStarScore = userReviewAverage
    ? Number(userReviewAverage)
    : imdbScore
    ? Math.min(5, Math.max(0.5, Number((parseFloat(imdbScore) / 2).toFixed(1))))
    : null;

  const selectedSeasonLabel = `Season ${String(
    currentSeason?.seasonNumber || safeSeasonIndex + 1
  ).padStart(2, '0')}`;
  const selectedEpLabel = currentEpisodeObj
    ? getEpisodeDisplayLabel(currentEpisodeObj, primaryEpIdx, true)
    : '01';

  const hasBannerSource = Boolean(movie.posterUrl || movie.backdropUrl);

  const modalContent = (
    <div className="fixed inset-0 z-[90] w-full h-[100dvh] overflow-hidden select-none">
      {/* Subtle Backdrop Dimmer Preserving Home Underneath */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.25, ease: 'easeOut' }}
        aria-hidden="true"
        className="absolute inset-0 bg-black/70 pointer-events-none"
      />

      {/* Animated Slide-Up Details Shell */}
      <motion.div
        initial={{ opacity: 0, y: 52, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 44, scale: 0.99 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full h-[100dvh] text-white flex flex-col overflow-hidden"
        style={{
          background: `linear-gradient(180deg, rgb(${palette.topFadeRgb}) 0%, rgb(${palette.midBgRgb}) 52%, rgb(${palette.bottomBgRgb}) 100%)`,
          willChange: 'transform, opacity',
        }}
        onClick={() => {
          if (isSeasonDropdownOpen) setIsSeasonDropdownOpen(false);
          if (isAudioDropdownOpen) setIsAudioDropdownOpen(false);
        }}
      >
        {/* Toast Notification */}
        {toastMessage && (
          <div className="fixed top-[max(1.25rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[140] bg-[#18181b]/95 border border-white/15 text-white text-xs sm:text-sm font-semibold px-4 py-2.5 rounded-full shadow-2xl flex items-center gap-2 backdrop-blur-md">
            <CheckCircle2 size={16} className="text-[#00d664]" />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* Pinned Sticky Top Navigation Header (fades in smoothly as poster collapses) */}
        <header className="absolute inset-x-0 top-0 z-40 pointer-events-none">
          <div
            ref={stickyHeaderBgRef}
            className="absolute inset-0 backdrop-blur-xl border-b border-white/10 shadow-lg"
            style={{
              opacity: 0,
              backgroundColor: `rgba(${palette.topFadeRgb}, 0.92)`,
              willChange: 'opacity',
            }}
          />
          <div className="relative z-10 max-w-2xl mx-auto px-4 pt-[max(0.9rem,env(safe-area-inset-top))] pb-2.5 flex items-center justify-between gap-3">
            {/* Top-Left Back Button */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className="pointer-events-auto w-10 h-10 rounded-full bg-black/35 hover:bg-black/60 active:scale-90 text-white flex items-center justify-center backdrop-blur-md border border-white/15 shadow-lg transition-all cursor-pointer flex-shrink-0"
              aria-label="Back"
            >
              <ArrowLeft size={20} />
            </button>

            {/* Collapsing Hero Sticky Title */}
            <div
              ref={stickyTitleRef}
              className="flex-1 min-w-0 text-center px-1"
              style={{
                opacity: 0,
                transform: 'translate3d(0, 8px, 0)',
                willChange: 'transform, opacity',
              }}
            >
              <span className="block text-[15px] sm:text-base font-bold text-white truncate drop-shadow-sm">
                {movie.title}
              </span>
            </div>

            {/* Top-Right Cast Button */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowTVCastModal(true);
              }}
              className="pointer-events-auto w-10 h-10 rounded-full bg-black/35 hover:bg-black/60 active:scale-90 text-white flex items-center justify-center backdrop-blur-md border border-white/15 shadow-lg transition-all cursor-pointer flex-shrink-0"
              aria-label="Cast to TV"
            >
              <Cast size={19} />
            </button>
          </div>
        </header>

        {/* Scrollable Main Page */}
        <div
          ref={scrollContainerRef}
          onScroll={handleDetailsScroll}
          style={{ WebkitOverflowScrolling: 'touch' }}
          className="overflow-y-auto overscroll-y-contain touch-pan-y flex-1 w-full pb-[calc(2.5rem+env(safe-area-inset-bottom))]"
        >
          <div className="w-full max-w-2xl mx-auto">
            {/* 1. COLLAPSING HERO POSTER & BACKGROUND WITH GRADIENT */}
            <div className="relative w-full h-[420px] sm:h-[490px] overflow-hidden">
              <div
                ref={heroPosterLayerRef}
                className="w-full h-full origin-top"
                style={{ willChange: 'transform, opacity' }}
              >
                {hasBannerSource ? (
                  <PosterImage
                    posterUrl={movie.posterUrl || movie.backdropUrl}
                    backdropUrl={movie.backdropUrl}
                    title={movie.title}
                    year={movie.releaseYear}
                    width={1080}
                    alt={movie.title}
                    loading="eager"
                    isSeries={hasRealSeasons}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-neutral-900 text-neutral-700">
                    {hasRealSeasons ? <Tv size={56} /> : <Film size={56} />}
                  </div>
                )}
              </div>

              {/* Top vignette for Back & Cast buttons */}
              <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/50 via-black/20 to-transparent pointer-events-none" />

              {/* Bottom seamless artwork-to-background gradient fade matching Screenshot 1 */}
              <div
                className="absolute inset-x-0 bottom-0 h-56 pointer-events-none"
                style={{
                  background: `linear-gradient(to top, rgb(${palette.topFadeRgb}) 0%, rgba(${palette.topFadeRgb}, 0.88) 28%, rgba(${palette.topFadeRgb}, 0.45) 64%, rgba(${palette.topFadeRgb}, 0) 100%)`,
                }}
              />

              {/* Movie Title anchored at lower artwork fade */}
              <div
                ref={heroTitleRef}
                className="absolute inset-x-0 bottom-2 px-5 z-20 text-center"
                style={{ willChange: 'transform, opacity' }}
              >
                <h1 className="text-[28px] sm:text-4xl font-black tracking-tight text-white leading-tight drop-shadow-[0_3px_14px_rgba(0,0,0,0.8)]">
                  {movie.title}
                </h1>
              </div>
            </div>

            {/* 2. MOVIE INFORMATION: Year, Duration, Genre, Language, Age Rating, IMDb, RT, Other Ratings */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.34, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="px-4 sm:px-6 pt-1.5 text-center space-y-2.5">
            <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 text-[12.5px] sm:text-[13px] text-white/85 font-medium">
              {displayYear && <span>{displayYear}</span>}
              {hasRealSeasons ? (
                <span>
                  {seasonsList.length} Season{seasonsList.length > 1 ? 's' : ''}
                </span>
              ) : (
                formattedMovieDuration && <span>{formattedMovieDuration}</span>
              )}
              {displayGenre && <span className="text-white/90">{displayGenre}</span>}
              {displayLanguage && <span className="text-white/75">{displayLanguage}</span>}
              {ageRatingCode && (
                <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded border border-white/30 bg-white/[0.06] text-[10.5px] font-bold text-white/90 leading-none">
                  {ageRatingCode}
                </span>
              )}
            </div>

            {/* Ratings & Age Chip Row */}
            {(ageChipLabel || imdbScore || rtScore || metacriticScore || seriesScore) && (
              <div className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-2 pt-0.5">
                {ageChipLabel && (
                  <button
                    type="button"
                    onClick={() => setShowAgeAdvisory((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/12 hover:bg-white/18 border border-white/15 text-[11.5px] font-medium text-white transition-colors cursor-pointer"
                  >
                    <CheckCircle2 size={13} className="text-white/90" />
                    <span>{ageChipLabel}</span>
                    <ChevronRight size={13} className="text-white/70" />
                  </button>
                )}

                {imdbScore && (
                  <div className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-white">
                    <span className="px-1.5 py-[1px] rounded-[3px] bg-[#F5C518] text-black text-[10px] font-black tracking-tight leading-tight">
                      IMDb
                    </span>
                    <span>{imdbScore}</span>
                  </div>
                )}

                {rtScore && (
                  <div className="inline-flex items-center gap-1 text-[13px] font-semibold text-white">
                    <TomatoIcon size={15} />
                    <span>{rtScore}</span>
                  </div>
                )}

                {metacriticScore && (
                  <div className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-white">
                    <PopcornIcon size={15} />
                    <span>{metacriticScore}%</span>
                  </div>
                )}

                {!imdbScore && seriesScore && (
                  <div className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-white">
                    <span className="px-1.5 py-[1px] rounded-[3px] bg-emerald-400 text-black text-[10px] font-black leading-tight">
                      TV
                    </span>
                    <span>{seriesScore}</span>
                  </div>
                )}
              </div>
            )}

            {/* Expandable Age Advisory Notice */}
            {showAgeAdvisory && ageAdvisoryText && (
              <div className="mx-auto max-w-md mt-2 p-2.5 rounded-xl bg-black/40 border border-white/15 text-xs text-white/85 text-left">
                <span className="font-bold text-white">{ageRatingCode}: </span>
                {ageAdvisoryText}
              </div>
            )}

            {/* 3. FULL-WIDTH WHITE WATCH NOW BUTTON */}
            <div className="pt-2.5">
              <button
                type="button"
                onClick={() => startPlayback(safeSeasonIndex, primaryEpIdx)}
                className="w-full bg-white hover:bg-neutral-100 active:scale-[0.985] text-black font-bold text-[15px] py-3.5 px-6 rounded-full flex items-center justify-center gap-2.5 shadow-xl transition-all cursor-pointer"
              >
                <Play size={16} className="fill-black text-black" />
                <span>
                  {hasRealSeasons
                    ? `Watch Now • S${String(
                        currentSeason?.seasonNumber || safeSeasonIndex + 1
                      ).padStart(2, '0')} E${selectedEpLabel}`
                    : 'Watch Now'}
                </span>
              </button>

              {/* Quality Badge Underneath Watch Now Button */}
              {(() => {
                const qualText = [
                  movie?.qualityBadge,
                  movie?.sourceFileName,
                  movie?.sourceCaption,
                  movie?.title,
                  movie?.description,
                ].filter(Boolean).join(' ').toLowerCase();

                const isFullPrint = /full[\s._-]*print|fullprint|holl[\s._-]*print|hollywood[\s._-]*print|hdtc|hdts|tsrip|cam/i.test(qualText);
                const badgeLabel = isFullPrint ? 'HOLL PRINT' : /4k|uhd|2160p/i.test(qualText) ? '4K' : /1080p|fhd/i.test(qualText) ? 'HD' : 'HD';

                return (
                  <div className="flex items-center justify-center pt-2.5 pb-0.5">
                    <span className={`text-[11px] font-extrabold px-3.5 py-1 rounded-md tracking-wider uppercase shadow-md ${
                      isFullPrint
                        ? 'bg-amber-500/25 text-amber-300 border border-amber-500/50'
                        : 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/50'
                    }`}>
                      {badgeLabel}
                    </span>
                  </div>
                );
              })()}
            </div>

            {/* 4. FOUR CIRCULAR ACTION BUTTONS: Add to Watchlist | Rate & Review | Mark as Watched | More */}
            <div className="grid grid-cols-4 gap-1.5 pt-4 pb-1">
              {/* 1. Add to Watchlist */}
              <button
                type="button"
                onClick={handleToggleList}
                className="flex flex-col items-center justify-start gap-1.5 py-1 group cursor-pointer"
              >
                <div
                  className={`w-12 h-12 rounded-full flex items-center justify-center border transition-all group-active:scale-90 ${
                    localSavedInList
                      ? 'bg-white text-black border-white'
                      : 'bg-white/12 hover:bg-white/18 text-white border-white/15'
                  }`}
                >
                  <Bookmark
                    size={20}
                    className={localSavedInList ? 'fill-black text-black' : 'text-white'}
                  />
                </div>
                <span className="text-[11px] font-medium text-white/85 leading-tight text-center">
                  {localSavedInList ? 'Watchlisted' : 'Add to Watchlist'}
                </span>
              </button>

              {/* 2. Rate & Review */}
              <button
                type="button"
                onClick={() => setShowReviewSheet(true)}
                className="flex flex-col items-center justify-start gap-1.5 py-1 group cursor-pointer"
              >
                <div className="w-12 h-12 rounded-full bg-white/12 hover:bg-white/18 text-white border border-white/15 flex items-center justify-center transition-all group-active:scale-90">
                  <ReviewBubbleIcon size={20} />
                </div>
                <span className="text-[11px] font-medium text-white/85 leading-tight text-center">
                  Rate &amp; Review
                </span>
              </button>

              {/* 3. Mark as Watched */}
              <button
                type="button"
                onClick={handleToggleWatched}
                className="flex flex-col items-center justify-start gap-1.5 py-1 group cursor-pointer"
              >
                <div
                  className={`w-12 h-12 rounded-full flex items-center justify-center border transition-all group-active:scale-90 ${
                    isWatched
                      ? 'bg-[#00d664] text-black border-[#00d664]'
                      : 'bg-white/12 hover:bg-white/18 text-white border-white/15'
                  }`}
                >
                  <CheckCircle2
                    size={20}
                    className={isWatched ? 'text-black stroke-[2.3]' : 'text-white'}
                  />
                </div>
                <span className="text-[11px] font-medium text-white/85 leading-tight text-center">
                  {isWatched ? 'Watched' : 'Mark as Watched'}
                </span>
              </button>

              {/* 4. More (Opens Bottom-Sheet Download Menu) */}
              <button
                type="button"
                onClick={() => setShowDownloadModal(true)}
                className="flex flex-col items-center justify-start gap-1.5 py-1 group cursor-pointer relative"
              >
                <div className="w-12 h-12 rounded-full bg-white/12 hover:bg-white/18 text-white border border-white/15 flex items-center justify-center transition-all group-active:scale-90">
                  {activeDownloadForTitle ? (
                    <Loader2 size={20} className="text-amber-300 animate-spin" />
                  ) : (
                    <MoreVertical size={20} />
                  )}
                </div>
                <span className="text-[11px] font-medium text-white/85 leading-tight text-center">
                  {activeDownloadForTitle ? `${activeDownloadForTitle.progress}%` : 'More'}
                </span>
              </button>
            </div>
          </div>

          {/* 5. MOVIE DESCRIPTION & DIRECTOR */}
          {(displaySynopsis || displayDirector) && (
            <div className="px-4 sm:px-6 pt-5 text-left space-y-2">
              {displaySynopsis && (
                <div>
                  <p
                    className={`text-[13.5px] sm:text-sm text-white/90 leading-relaxed ${
                      !isSynopsisExpanded && displaySynopsis.length > 220 ? 'line-clamp-3' : ''
                    }`}
                    onClick={() => {
                      if (displaySynopsis.length > 220) {
                        setIsSynopsisExpanded((prev) => !prev);
                      }
                    }}
                  >
                    {displaySynopsis}
                  </p>
                  {displaySynopsis.length > 220 && (
                    <button
                      type="button"
                      onClick={() => setIsSynopsisExpanded((prev) => !prev)}
                      className="mt-1 text-xs font-semibold text-white/65 hover:text-white cursor-pointer"
                    >
                      {isSynopsisExpanded ? 'Show less' : 'Read more'}
                    </button>
                  )}
                </div>
              )}

              {displayDirector && (
                <p className="text-[12.5px] sm:text-[13px] text-white/60 font-medium">
                  Directed by {displayDirector}
                </p>
              )}
            </div>
          )}

          {/* Series Season & Episode Selector (kept strictly before Cast & Crew so page ends after Ratings & Reviews) */}
          {isSeries && (
            <div className="px-4 sm:px-6 pt-5 space-y-3">
              <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Tv size={16} className="text-white/90" />
                  <h2 className="text-[15px] sm:text-base font-bold text-white">
                    Episodes
                  </h2>
                </div>

                {hasRealSeasons && (
                  <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    {availableLanguages.length > 1 && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setIsAudioDropdownOpen((prev) => !prev);
                            setIsSeasonDropdownOpen(false);
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white cursor-pointer"
                        >
                          <Volume2 size={13} className="text-white/75" />
                          <span>{selectedLanguage}</span>
                          <ChevronDown size={13} />
                        </button>

                        {isAudioDropdownOpen && (
                          <div className="absolute right-0 top-full mt-1.5 w-40 max-h-56 overflow-y-auto bg-[#16161a] border border-white/15 rounded-xl shadow-2xl z-40 py-1">
                            {availableLanguages.map((lang) => (
                              <button
                                key={lang}
                                type="button"
                                onClick={() => {
                                  setSelectedLanguage(lang);
                                  setIsAudioDropdownOpen(false);
                                  showToast(`Audio set to ${lang}`);
                                }}
                                className={`w-full px-3 py-2 text-left text-xs font-semibold flex items-center justify-between cursor-pointer ${
                                  selectedLanguage === lang
                                    ? 'bg-white/10 text-white'
                                    : 'text-neutral-300 hover:bg-white/5'
                                }`}
                              >
                                <span>{lang}</span>
                                {selectedLanguage === lang && <Check size={13} />}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => {
                          setIsSeasonDropdownOpen((prev) => !prev);
                          setIsAudioDropdownOpen(false);
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white cursor-pointer"
                      >
                        <span>{selectedSeasonLabel}</span>
                        <ChevronDown size={13} />
                      </button>

                      {isSeasonDropdownOpen && (
                        <div className="absolute right-0 top-full mt-1.5 w-44 max-h-60 overflow-y-auto bg-[#16161a] border border-white/15 rounded-xl shadow-2xl z-40 py-1">
                          {seasonsList.map((season: any, idx: number) => {
                            const sNum = season.seasonNumber || idx + 1;
                            return (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => {
                                  setActiveSeasonIndex(idx);
                                  setSelectedEpisodeIdx(0);
                                  setIsSeasonDropdownOpen(false);
                                }}
                                className={`w-full px-3.5 py-2 text-left text-xs font-semibold flex items-center justify-between cursor-pointer ${
                                  safeSeasonIndex === idx
                                    ? 'bg-white/10 text-white'
                                    : 'text-neutral-300 hover:bg-white/5'
                                }`}
                              >
                                <span>Season {String(sNum).padStart(2, '0')}</span>
                                <span className="text-[11px] text-neutral-400">
                                  {season.episodes?.length || 0} EP
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {hasRealSeasons && episodeList.length > 0 && (
                <div className="space-y-2">
                  {episodeList.map((ep: any, eIdx: number) => {
                    const epNumLabel = getEpisodeDisplayLabel(ep, eIdx, true);
                    const isSelected = primaryEpIdx === eIdx;
                    const epUrl = String(ep?.streamUrl || '').trim();
                    const probedEpSec = epUrl ? probedEpisodeDurations[epUrl] || 0 : 0;
                    const epDurationSec =
                      probedEpSec > 0 ? probedEpSec : resolveEpisodePlaybackDurationSec(ep, probedEpSec);
                    const epHumanDuration =
                      epDurationSec > 0
                        ? formatHumanDuration(null, epDurationSec)
                        : formatHumanDuration(ep?.duration, 0);
                    const isNew = isEpisodeNewActive(ep);

                    return (
                      <div
                        key={eIdx}
                        onClick={() => setSelectedEpisodeIdx(eIdx)}
                        className={`w-full rounded-xl p-2.5 border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                          isSelected
                            ? 'bg-white/15 border-white/40'
                            : 'bg-black/25 border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div
                            className={`min-w-[38px] h-9 px-2 rounded-lg text-xs font-extrabold flex items-center justify-center flex-shrink-0 ${
                              isSelected ? 'bg-white text-black' : 'bg-white/10 text-white/85'
                            }`}
                          >
                            E{epNumLabel}
                          </div>
                          <div className="min-w-0 flex-1 text-left">
                            <div className="flex items-center gap-2">
                              <p className="text-xs sm:text-sm font-bold text-white truncate">
                                {ep?.title?.trim() || `Episode ${epNumLabel}`}
                              </p>
                              {isNew && (
                                <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-red-600 text-white flex-shrink-0">
                                  NEW
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-white/60 mt-0.5 truncate">
                              S{String(currentSeason?.seasonNumber || safeSeasonIndex + 1).padStart(2, '0')} • E{epNumLabel}
                              {epHumanDuration ? ` • ${epHumanDuration}` : ''}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedEpisodeIdx(eIdx);
                            startPlayback(safeSeasonIndex, eIdx);
                          }}
                          className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 cursor-pointer ${
                            isSelected ? 'bg-white text-black' : 'bg-white/15 text-white hover:bg-white/25'
                          }`}
                          aria-label={`Play Episode ${epNumLabel}`}
                        >
                          <Play size={14} className="fill-current ml-0.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 6. CAST & CREW HORIZONTAL CAROUSEL */}
          <div className="pt-6">
            <button
              type="button"
              onClick={() => setShowCastCrewPage(true)}
              className="px-4 sm:px-6 flex items-center gap-2 group cursor-pointer text-left"
            >
              <h2 className="text-[17px] sm:text-lg font-bold text-white tracking-tight">
                Cast &amp; Crew
              </h2>
              <ChevronRight
                size={18}
                className="text-white/80 group-hover:translate-x-0.5 transition-transform"
              />
            </button>

            <div className="mt-3.5 px-4 sm:px-6 flex items-start gap-4 overflow-x-auto scrollbar-none touch-pan-x pb-1">
              {isEnriching && castList.length === 0 ? (
                <div className="flex items-center gap-4 py-2">
                  {[0, 1, 2].map((skeleton) => (
                    <div key={skeleton} className="w-24 sm:w-28 flex-shrink-0 flex flex-col items-center">
                      <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-white/10 animate-pulse" />
                      <div className="w-16 h-3 mt-2 rounded bg-white/10 animate-pulse" />
                    </div>
                  ))}
                </div>
              ) : castList.length > 0 ? (
                castList.slice(0, 15).map((actor, idx) => (
                  <button
                    key={`${actor.name}-${idx}`}
                    type="button"
                    onClick={() =>
                      setSelectedPerson({
                        name: actor.name,
                        subtitle: actor.character,
                        photoUrl: actor.photoUrl,
                      })
                    }
                    className="w-24 sm:w-28 flex-shrink-0 flex flex-col items-center text-center group cursor-pointer"
                  >
                    <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden bg-black/30 border border-white/10 group-hover:border-white/35 shadow-lg transition-all">
                      <PersonAvatar
                        name={actor.name}
                        photoUrl={actor.photoUrl}
                        className="w-full h-full group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <p className="mt-2 text-xs sm:text-[13px] font-semibold text-white leading-snug line-clamp-1 w-full">
                      {actor.name}
                    </p>
                    {actor.character && (
                      <p className="mt-0.5 text-[11px] text-white/60 leading-snug line-clamp-1 w-full">
                        {actor.character}
                      </p>
                    )}
                  </button>
                ))
              ) : (
                <button
                  type="button"
                  onClick={() => setShowCastCrewPage(true)}
                  className="text-xs text-white/65 hover:text-white py-2 cursor-pointer"
                >
                  Tap to view full cast &amp; crew credits
                </button>
              )}
            </div>
          </div>

          {/* 7. RATINGS & REVIEWS (ABSOLUTE END OF MOVIE DETAILS PAGE — NOTHING BELOW THIS) */}
          <div className="px-4 sm:px-6 pt-7 pb-4">
            <button
              type="button"
              onClick={() => setShowReviewSheet(true)}
              className="w-full flex items-center justify-between group cursor-pointer text-left"
            >
              <div className="flex items-center gap-2">
                <h2 className="text-[17px] sm:text-lg font-bold text-white tracking-tight">
                  Ratings &amp; Reviews
                </h2>
                <ChevronRight
                  size={18}
                  className="text-white/80 group-hover:translate-x-0.5 transition-transform"
                />
              </div>
              <span className="text-xs font-semibold text-white/75 group-hover:text-white">
                Write a Review
              </span>
            </button>

            {/* Overall Rating Summary */}
            <div className="mt-3 p-3.5 rounded-2xl bg-black/30 border border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="text-2xl sm:text-3xl font-black text-white tabular-nums">
                  {overallFiveStarScore ? overallFiveStarScore.toFixed(1) : '—'}
                </div>
                <div>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((star) => {
                      const filled = overallFiveStarScore ? star <= Math.round(overallFiveStarScore) : false;
                      return (
                        <Star
                          key={star}
                          size={14}
                          className={
                            filled
                              ? 'text-[#F5C518] fill-[#F5C518]'
                              : 'text-white/25'
                          }
                        />
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-white/65 mt-0.5">
                    {reviews.length > 0
                      ? `${reviews.length} viewer review${reviews.length > 1 ? 's' : ''}`
                      : imdbScore
                      ? `Based on IMDb ${imdbScore}/10`
                      : 'No viewer ratings yet'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowReviewSheet(true)}
                className="px-3.5 py-1.5 rounded-full bg-white/12 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white cursor-pointer"
              >
                Rate Title
              </button>
            </div>

            {/* User Review Cards */}
            {reviews.length > 0 ? (
              <div className="mt-3 space-y-2.5">
                {reviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="p-3.5 rounded-2xl bg-black/25 border border-white/10 space-y-2 text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center text-xs font-bold text-white flex-shrink-0">
                          {rev.reviewerName.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-[13px] font-bold text-white truncate">
                            {rev.reviewerName}
                          </p>
                          {rev.createdAtMs > 0 && (
                            <p className="text-[10.5px] text-white/55">
                              {formatReviewDate(rev.createdAtMs)}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 flex-shrink-0">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            size={12}
                            className={
                              s <= rev.rating
                                ? 'text-[#F5C518] fill-[#F5C518]'
                                : 'text-white/20'
                            }
                          />
                        ))}
                      </div>
                    </div>

                    {rev.comment && (
                      <p className="text-xs sm:text-[13px] text-white/85 leading-relaxed">
                        {rev.comment}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowReviewSheet(true)}
                className="mt-3 w-full p-4 rounded-2xl bg-black/20 hover:bg-black/30 border border-white/10 text-center transition-colors cursor-pointer"
              >
                <p className="text-xs text-white/75 font-medium">
                  No user reviews yet. Tap to rate and share your thoughts on {movie.title}.
                </p>
              </button>
            )}
              </div>
            </motion.div>
          </div>
        </div>

      {/* Screen 2: Full Cast & Crew Page */}
      <CastCrewPage
        isOpen={showCastCrewPage}
        onClose={() => setShowCastCrewPage(false)}
        movieTitle={movie.title || 'Cast & Crew'}
        cast={castList}
        crew={crewList}
      />

      {/* Screen 3: More Button Bottom-Sheet Download Menu */}
      <DownloadOptionsModal
        isOpen={showDownloadModal}
        onClose={() => setShowDownloadModal(false)}
        movie={movie}
        initialSeasonIndex={safeSeasonIndex}
        initialEpisodeIndex={primaryEpIdx}
        audioLanguage={selectedLanguage}
        onConfirmDownload={(opts) => startDownload(opts)}
        onViewDownloads={() => {
          setShowDownloadModal(false);
          onClose();
          window.dispatchEvent(new CustomEvent('movie_portal_open_downloads'));
        }}
      />

      {/* Rate & Review Composer Bottom Sheet */}
      {showReviewSheet && (
        <div
          className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowReviewSheet(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveReview}
            className="w-full max-w-md bg-[#141418] border-t sm:border border-white/15 rounded-t-[28px] sm:rounded-[24px] p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-4 text-white shadow-2xl"
          >
            <div className="w-10 h-1 rounded-full bg-white/20 mx-auto sm:hidden" />

            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-white truncate">
                  Rate &amp; Review
                </h3>
                <p className="text-xs text-neutral-400 truncate">{movie.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowReviewSheet(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
                aria-label="Close review modal"
              >
                <X size={16} />
              </button>
            </div>

            {/* Interactive Star Picker */}
            <div className="flex items-center justify-center gap-2 py-2">
              {[1, 2, 3, 4, 5].map((starVal) => (
                <button
                  key={starVal}
                  type="button"
                  onClick={() => setReviewRating(starVal)}
                  className="p-1.5 rounded-full hover:scale-110 transition-transform cursor-pointer"
                  aria-label={`Rate ${starVal} stars`}
                >
                  <Star
                    size={30}
                    className={
                      starVal <= reviewRating
                        ? 'text-[#F5C518] fill-[#F5C518]'
                        : 'text-neutral-600'
                    }
                  />
                </button>
              ))}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-neutral-400 mb-1">
                Your Name
              </label>
              <input
                type="text"
                value={reviewerNameInput}
                onChange={(e) => setReviewerNameInput(e.target.value)}
                placeholder="Viewer"
                maxLength={50}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-white/40"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-neutral-400 mb-1">
                Review Comment
              </label>
              <textarea
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Share what you liked or disliked..."
                rows={3}
                maxLength={600}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-white/40 resize-none"
              />
            </div>

            <div className="flex items-center gap-2 pt-1">
              {reviews.some((r) => r.userId === effectiveUserId) && (
                <button
                  type="button"
                  onClick={handleDeleteOwnReview}
                  className="px-3.5 py-3 rounded-full bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 size={14} />
                  <span>Delete</span>
                </button>
              )}
              <button
                type="submit"
                disabled={isSavingReview}
                className="flex-1 py-3 px-5 rounded-full bg-white hover:bg-neutral-200 text-black text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {isSavingReview && <Loader2 size={15} className="animate-spin" />}
                <span>Submit Review</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Person Details Modal (from horizontal Cast carousel) */}
      <PersonDetailsModal
        person={selectedPerson}
        onClose={() => setSelectedPerson(null)}
      />

      {/* Cast to TV Modal (from top-right Cast button) */}
      <TVCastModal
        isOpen={showTVCastModal}
        onClose={() => setShowTVCastModal(false)}
        title={movie.title || 'Movie'}
        videoUrl={rawStreamUrl}
        poster={movie.posterUrl || movie.backdropUrl}
      />
      </motion.div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
