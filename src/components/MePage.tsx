import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import {
  Bookmark,
  ThumbsUp,
  Settings,
  ChevronRight,
  X,
  Trash2,
  Film,
  LogOut,
  CheckCircle2,
  User as UserIcon,
  Shield,
  MessageSquare,
  Star,
  KeyRound,
  Mail,
  Eye,
  EyeOff,
  AlertCircle,
  RefreshCw,
  Download,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  getLinkedProviderLabels,
  hasPasswordProvider,
  loginWithGoogle,
} from '../services/authService';
import {
  fetchMyList,
  removeFromMyList,
  addToMyList,
  fetchMyLikes,
  removeFromMyLikes,
  fetchMyReviews,
  deleteUserReview,
  saveWatchProgress,
  MyListItem,
  MyLikeItem,
  UserReviewItem,
} from '../services/userWatchService';
import { getLocalMovies, getEpisodeDisplayLabel } from '../services/movieStorage';
import PosterImage from './PosterImage';
import { parseDurationToSeconds } from '../utils/duration';
import { resolveEpisodePlaybackDurationSec } from '../utils/playerHelpers';
import { AnimatePresence } from 'motion/react';
import MovieDetailsModal from './MovieDetailsModal';
import VideoPlayerModal from './VideoPlayerModal';

type MeSheet = 'none' | 'my_list' | 'my_likes' | 'my_reviews' | 'my_profile' | 'my_account';

export default function MePage() {
  const navigate = useNavigate();
  const {
    user,
    handleLogout,
    updateProfileName,
    changePassword,
    sendVerificationEmail,
    refreshCurrentUser,
  } = useAuth();
  const uid = user?.uid || 'guest_user';

  const [myList, setMyList] = useState<MyListItem[]>([]);
  const [myLikes, setMyLikes] = useState<MyLikeItem[]>([]);
  const [myReviews, setMyReviews] = useState<UserReviewItem[]>([]);

  const [activeSheet, setActiveSheet] = useState<MeSheet>('none');
  const [authBusy, setAuthBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // My Profile state
  const [profileNameInput, setProfileNameInput] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // My Account & Change Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);

  const [selectedMovie, setSelectedMovie] = useState<any | null>(null);
  const [playingMovie, setPlayingMovie] = useState<any | null>(null);
  const [activeSeasonIndex, setActiveSeasonIndex] = useState(0);

  const selectedMovieRef = useRef(selectedMovie);
  const playingMovieRef = useRef(playingMovie);
  const activeSheetRef = useRef(activeSheet);
  const ignoringPopstateRef = useRef(0);
  const ignoreResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    selectedMovieRef.current = selectedMovie;
  }, [selectedMovie]);

  useEffect(() => {
    playingMovieRef.current = playingMovie;
  }, [playingMovie]);

  useEffect(() => {
    activeSheetRef.current = activeSheet;
  }, [activeSheet]);

  useEffect(() => {
    setProfileNameInput(user?.displayName || user?.email?.split('@')[0] || '');
  }, [user?.displayName, user?.email]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2600);
  };

  const refreshUserCollections = async () => {
    const [listRes, likesRes, reviewsRes] = await Promise.all([
      fetchMyList(uid).catch(() => []),
      fetchMyLikes(uid).catch(() => []),
      fetchMyReviews(uid).catch(() => []),
    ]);
    setMyList(listRes);
    setMyLikes(likesRes);
    setMyReviews(reviewsRes);
  };

  useEffect(() => {
    refreshUserCollections();
  }, [uid]);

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

  const openMovieDetails = (movie: any) => {
    setActiveSeasonIndex(0);
    selectedMovieRef.current = movie;
    setSelectedMovie(movie);
    if (window.history.state?.appModal !== 'movie_detail') {
      try {
        window.history.pushState({ ...(window.history.state || {}), appModal: 'movie_detail' }, '');
      } catch {}
    }
  };

  const closePlayer = () => {
    if (!playingMovieRef.current) return;
    playingMovieRef.current = null;
    setPlayingMovie(null);
    refreshUserCollections();
    if (window.history.state?.appModal === 'player') {
      popHistoryEntrySilently();
    }
  };

  const closeMovieDetails = () => {
    if (!selectedMovieRef.current) return;
    selectedMovieRef.current = null;
    setSelectedMovie(null);
    refreshUserCollections();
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
      if (activeSheetRef.current !== 'none') {
        setActiveSheet('none');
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
            if (activeSheetRef.current !== 'none') {
              setActiveSheet('none');
              return;
            }
            navigate('/');
          });
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (ignoreResetTimerRef.current) clearTimeout(ignoreResetTimerRef.current);
      if (backListener && typeof backListener.remove === 'function') {
        backListener.remove();
      }
    };
  }, [navigate]);

  const handleWatchNow = (
    movie: any,
    seasonIndex = 0,
    episodeIndex = 0,
    audioLanguage?: string
  ) => {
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
        setActiveSeasonIndex(sIdx);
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
      openMovieDetails(movie);
    }
  };

  const handleLoginClick = async () => {
    setAuthBusy(true);
    try {
      const res: any = await loginWithGoogle();
      if (res?.cancelled) {
        showToast('Sign-in cancelled');
      } else if (res?.user || res?.sessionUser) {
        showToast('Signed in successfully');
        setTimeout(() => refreshUserCollections(), 300);
      } else if (res?.errorMessage) {
        showToast(res.errorMessage);
      }
    } catch {
      showToast('Could not complete sign-in');
    } finally {
      setAuthBusy(false);
    }
  };

  const resolveLiveMovie = (item: any) => {
    const localMovies = getLocalMovies();
    const match = localMovies.find(
      (m) => m.id === item.movieId || (m.imdbId && m.imdbId === item.movieId)
    );
    return match || item.movieData || item;
  };

  const allLocalMovies = getLocalMovies().filter((m: any) => m.published !== false);
  const providerLabels = getLinkedProviderLabels(user);
  const supportsPasswordChange = hasPasswordProvider(user);
  const displayTitle =
    user?.displayName || user?.email?.split('@')[0] || 'Account';
  const avatarInitial = displayTitle.charAt(0).toUpperCase();

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    const trimmed = profileNameInput.trim();
    if (!trimmed) {
      setProfileError('Please enter a display name.');
      return;
    }
    setProfileBusy(true);
    try {
      const res = await updateProfileName(trimmed);
      if (res.errorMessage) {
        setProfileError(res.errorMessage);
      } else {
        showToast('Profile updated');
        setActiveSheet('none');
      }
    } catch {
      setProfileError('Could not update profile.');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setPasswordBusy(true);
    try {
      const res = await changePassword(currentPassword, newPassword);
      if (res.errorMessage) {
        setPasswordError(res.errorMessage);
      } else {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmNewPassword('');
        setPasswordSuccess('Password updated successfully.');
        showToast('Password updated');
      }
    } catch {
      setPasswordError('Could not update password. Please try again.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleSendVerification = async () => {
    setVerifyBusy(true);
    try {
      const res = await sendVerificationEmail();
      if (res.errorMessage) {
        showToast(res.errorMessage);
      } else {
        showToast('Verification email sent');
      }
    } finally {
      setVerifyBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[#111317] text-white px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom))] select-none">
      {toastMsg && (
        <div className="fixed top-[max(1rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[120] bg-[#1e222b] border border-white/15 text-white text-xs font-semibold px-4 py-2 rounded-full shadow-2xl flex items-center gap-2">
          <CheckCircle2 size={14} className="text-[#00d664]" />
          <span>{toastMsg}</span>
        </div>
      )}

      <div className="max-w-lg mx-auto space-y-5 pt-2">
        {/* Top Account Header Card */}
        <div className="flex items-center justify-between gap-3 py-2">
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={displayTitle}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover border border-white/15 flex-shrink-0 bg-[#1b1e24]"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-[#1b1e24] border border-white/15 flex items-center justify-center text-base font-bold text-[#00d664] flex-shrink-0">
                {avatarInitial}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <h1 className="text-xl sm:text-2xl font-bold text-white truncate">
                {user ? displayTitle : 'Sign in to your account'}
              </h1>
              <p className="mt-0.5 text-xs text-neutral-400 truncate">
                {user?.email || 'Not signed in'}
                {providerLabels.length > 0 ? ` · ${providerLabels.join(' / ')}` : ''}
              </p>
            </div>
          </div>

          {user ? (
            <button
              type="button"
              onClick={async () => {
                await handleLogout();
                navigate('/login', { replace: true });
              }}
              className="flex-shrink-0 min-h-[44px] px-4 py-2 rounded-xl bg-[#232730] hover:bg-[#2c313c] border border-white/10 text-neutral-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer active:scale-95"
            >
              <LogOut size={14} />
              <span>Logout</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleLoginClick}
              disabled={authBusy}
              className="flex-shrink-0 min-h-[44px] px-5 py-2 rounded-xl bg-[#00d664] hover:bg-[#00bf59] disabled:opacity-60 text-black text-sm font-bold cursor-pointer active:scale-95 transition-all"
            >
              {authBusy ? 'Wait...' : 'Log in'}
            </button>
          )}
        </div>

        {/* Menu Group 1: Watchlist, Likes, Reviews */}
        <div className="bg-[#1b1e24] rounded-2xl border border-white/[0.06] divide-y divide-white/[0.06] overflow-hidden shadow-lg">
          <button
            type="button"
            onClick={() => setActiveSheet('my_list')}
            className="w-full min-h-[56px] px-4 py-4 flex items-center justify-between hover:bg-white/[0.03] active:bg-white/[0.05] transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-3.5">
              <Bookmark size={20} className="text-neutral-200 stroke-[1.9]" />
              <span className="text-sm sm:text-[15px] font-medium text-white">My Watchlist</span>
            </div>
            <div className="flex items-center gap-2 text-neutral-400">
              <span className="text-xs sm:text-sm font-medium tabular-nums">{myList.length}</span>
              <ChevronRight size={17} />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveSheet('my_likes')}
            className="w-full min-h-[56px] px-4 py-4 flex items-center justify-between hover:bg-white/[0.03] active:bg-white/[0.05] transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-3.5">
              <ThumbsUp size={20} className="text-neutral-200 stroke-[1.9]" />
              <span className="text-sm sm:text-[15px] font-medium text-white">My Likes</span>
            </div>
            <div className="flex items-center gap-2 text-neutral-400">
              <span className="text-xs sm:text-sm font-medium tabular-nums">{myLikes.length}</span>
              <ChevronRight size={17} />
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('/downloads')}
            className="w-full min-h-[56px] px-4 py-4 flex items-center justify-between hover:bg-white/[0.03] active:bg-white/[0.05] transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-3.5">
              <Download size={20} className="text-neutral-200 stroke-[1.9]" />
              <span className="text-sm sm:text-[15px] font-medium text-white">Downloads</span>
            </div>
            <ChevronRight size={17} className="text-neutral-400" />
          </button>

          <button
            type="button"
            onClick={() => {
              refreshUserCollections();
              setActiveSheet('my_reviews');
            }}
            className="w-full min-h-[56px] px-4 py-4 flex items-center justify-between hover:bg-white/[0.03] active:bg-white/[0.05] transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-3.5">
              <MessageSquare size={20} className="text-neutral-200 stroke-[1.9]" />
              <span className="text-sm sm:text-[15px] font-medium text-white">My Reviews</span>
            </div>
            <div className="flex items-center gap-2 text-neutral-400">
              <span className="text-xs sm:text-sm font-medium tabular-nums">{myReviews.length}</span>
              <ChevronRight size={17} />
            </div>
          </button>
        </div>

        {/* Menu Group 2: Account Management & Settings */}
        <div className="bg-[#1b1e24] rounded-2xl border border-white/[0.06] divide-y divide-white/[0.06] overflow-hidden shadow-lg">
          <button
            type="button"
            onClick={() => {
              setProfileError(null);
              setProfileNameInput(user?.displayName || user?.email?.split('@')[0] || '');
              setActiveSheet('my_profile');
            }}
            className="w-full min-h-[56px] px-4 py-4 flex items-center justify-between hover:bg-white/[0.03] active:bg-white/[0.05] transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-3.5">
              <UserIcon size={20} className="text-neutral-200 stroke-[1.9]" />
              <span className="text-sm sm:text-[15px] font-medium text-white">My Profile</span>
            </div>
            <ChevronRight size={17} className="text-neutral-400" />
          </button>

          <button
            type="button"
            onClick={() => {
              setPasswordError(null);
              setPasswordSuccess(null);
              setCurrentPassword('');
              setNewPassword('');
              setConfirmNewPassword('');
              setActiveSheet('my_account');
            }}
            className="w-full min-h-[56px] px-4 py-4 flex items-center justify-between hover:bg-white/[0.03] active:bg-white/[0.05] transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-3.5">
              <Shield size={20} className="text-neutral-200 stroke-[1.9]" />
              <span className="text-sm sm:text-[15px] font-medium text-white">My Account</span>
            </div>
            <ChevronRight size={17} className="text-neutral-400" />
          </button>

          <button
            type="button"
            onClick={() => navigate('/settings')}
            className="w-full min-h-[56px] px-4 py-4 flex items-center justify-between hover:bg-white/[0.03] active:bg-white/[0.05] transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-3.5">
              <Settings size={20} className="text-neutral-200 stroke-[1.9]" />
              <span className="text-sm sm:text-[15px] font-medium text-white">Settings</span>
            </div>
            <ChevronRight size={17} className="text-neutral-400" />
          </button>
        </div>
      </div>

      {/* SHEET MODAL FOR WATCHLIST / LIKES / REVIEWS / PROFILE / ACCOUNT */}
      {activeSheet !== 'none' && (
        <div className="fixed inset-0 z-[75] bg-[#111317] flex flex-col overflow-hidden animate-in fade-in duration-150">
          <header className="px-4 py-3.5 pt-[max(0.85rem,env(safe-area-inset-top))] border-b border-white/[0.08] flex items-center justify-between bg-[#16191f]">
            <div className="flex items-center gap-2.5">
              <h2 className="text-base sm:text-lg font-bold text-white">
                {activeSheet === 'my_list' && 'My Watchlist'}
                {activeSheet === 'my_likes' && 'My Likes'}
                {activeSheet === 'my_reviews' && 'My Reviews'}
                {activeSheet === 'my_profile' && 'My Profile'}
                {activeSheet === 'my_account' && 'My Account'}
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveSheet('none')}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/15 text-white cursor-pointer"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto p-4 pb-[max(2rem,env(safe-area-inset-bottom))]">
            {/* MY WATCHLIST SHEET */}
            {activeSheet === 'my_list' && (
              myList.length === 0 ? (
                <div className="py-20 text-center text-neutral-400">
                  <Film size={40} className="mx-auto mb-3 opacity-30" />
                  <p className="text-sm font-medium">Your watchlist is empty</p>
                  <p className="text-xs text-neutral-500 mt-1">
                    Tap &quot;Add to Watchlist&quot; on any movie or series to save it here.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 max-w-2xl mx-auto">
                  {myList.map((item) => {
                    const movieObj = resolveLiveMovie(item);
                    return (
                      <div key={item.movieId} className="space-y-1.5 group">
                        <div
                          onClick={() => openMovieDetails(movieObj)}
                          className="relative aspect-[2/3] rounded-lg overflow-hidden bg-[#1a1d24] border border-white/[0.06] cursor-pointer"
                        >
                          <PosterImage
                            posterUrl={movieObj.posterUrl || item.posterUrl}
                            backdropUrl={movieObj.backdropUrl}
                            title={item.title}
                            width={500}
                            alt={item.title}
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              await removeFromMyList(uid, item.movieId);
                              setMyList((prev) => prev.filter((x) => x.movieId !== item.movieId));
                            }}
                            className="absolute top-1.5 right-1.5 w-8 h-8 rounded-full bg-black/75 text-neutral-300 hover:text-red-400 flex items-center justify-center cursor-pointer"
                            title="Remove"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                        <p className="text-xs text-neutral-200 font-medium truncate">{item.title}</p>
                      </div>
                    );
                  })}
                </div>
              )
            )}

            {/* MY LIKES SHEET */}
            {activeSheet === 'my_likes' && (
              myLikes.length === 0 ? (
                <div className="py-20 text-center text-neutral-400">
                  <ThumbsUp size={40} className="mx-auto mb-3 opacity-30" />
                  <p className="text-sm font-medium">No liked titles yet</p>
                  <p className="text-xs text-neutral-500 mt-1">
                    Tap &quot;Like&quot; on any movie or series to save it here.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 max-w-2xl mx-auto">
                  {myLikes.map((item) => {
                    const movieObj = resolveLiveMovie(item);
                    return (
                      <div key={item.movieId} className="space-y-1.5">
                        <div
                          onClick={() => openMovieDetails(movieObj)}
                          className="relative aspect-[2/3] rounded-lg overflow-hidden bg-[#1a1d24] border border-white/[0.06] cursor-pointer"
                        >
                          <PosterImage
                            posterUrl={movieObj.posterUrl || item.posterUrl}
                            backdropUrl={movieObj.backdropUrl}
                            title={item.title}
                            width={500}
                            alt={item.title}
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              await removeFromMyLikes(uid, item.movieId);
                              setMyLikes((prev) => prev.filter((x) => x.movieId !== item.movieId));
                            }}
                            className="absolute top-1.5 right-1.5 w-8 h-8 rounded-full bg-black/75 text-neutral-300 hover:text-red-400 flex items-center justify-center cursor-pointer"
                            title="Unlike"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                        <p className="text-xs text-neutral-200 font-medium truncate">{item.title}</p>
                      </div>
                    );
                  })}
                </div>
              )
            )}

            {/* MY REVIEWS SHEET */}
            {activeSheet === 'my_reviews' && (
              myReviews.length === 0 ? (
                <div className="py-20 text-center text-neutral-400">
                  <MessageSquare size={40} className="mx-auto mb-3 opacity-30" />
                  <p className="text-sm font-medium">No reviews yet</p>
                  <p className="text-xs text-neutral-500 mt-1">
                    Open any movie and tap &quot;Rate &amp; Review&quot; to share your thoughts.
                  </p>
                </div>
              ) : (
                <div className="max-w-lg mx-auto space-y-3">
                  {myReviews.map((review) => {
                    const movieObj = resolveLiveMovie({ movieId: review.movieId });
                    const movieTitle = movieObj?.title || 'Movie';
                    const dateLabel = review.createdAtMs
                      ? new Date(review.createdAtMs).toLocaleDateString()
                      : '';
                    return (
                      <div
                        key={review.id || review.movieId}
                        onClick={() => {
                          if (movieObj && movieObj.title) {
                            openMovieDetails(movieObj);
                          }
                        }}
                        className="bg-[#1b1e24] border border-white/[0.08] rounded-2xl p-3.5 flex items-start gap-3 cursor-pointer hover:bg-white/[0.04] transition-colors"
                      >
                        <div className="w-14 aspect-[2/3] rounded-lg overflow-hidden bg-black flex-shrink-0 border border-white/10">
                          {movieObj?.posterUrl ? (
                            <PosterImage
                              posterUrl={movieObj.posterUrl}
                              backdropUrl={movieObj.backdropUrl}
                              title={movieTitle}
                              width={300}
                              alt={movieTitle}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-neutral-500">
                              <Film size={18} />
                            </div>
                          )}
                        </div>

                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-bold text-white truncate">{movieTitle}</h3>
                            <button
                              type="button"
                              aria-label="Delete review"
                              onClick={async (e) => {
                                e.stopPropagation();
                                await deleteUserReview(uid, review.movieId);
                                setMyReviews((prev) =>
                                  prev.filter((r) => r.movieId !== review.movieId)
                                );
                                showToast('Review removed');
                              }}
                              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-red-400 hover:bg-white/5 cursor-pointer flex-shrink-0"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>

                          <div className="flex items-center gap-2 text-xs text-neutral-400">
                            <span className="inline-flex items-center gap-1 text-amber-400 font-semibold tabular-nums">
                              <Star size={12} className="fill-amber-400" />
                              {review.rating}/5
                            </span>
                            {dateLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{dateLabel}</span>
                              </>
                            )}
                          </div>

                          {review.comment && (
                            <p className="text-xs text-neutral-300 leading-relaxed line-clamp-3">
                              {review.comment}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            )}

            {/* MY PROFILE SHEET */}
            {activeSheet === 'my_profile' && (
              <div className="max-w-lg mx-auto space-y-5">
                <div className="bg-[#1b1e24] border border-white/[0.08] rounded-2xl p-5 flex items-center gap-4">
                  {user?.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={displayTitle}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 rounded-full object-cover border border-white/15 flex-shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-full bg-[#111317] border border-white/15 flex items-center justify-center text-xl font-bold text-[#00d664] flex-shrink-0">
                      {avatarInitial}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-white truncate">{displayTitle}</h3>
                    <p className="text-xs text-neutral-400 truncate mt-0.5">{user?.email}</p>
                    <p className="text-xs text-neutral-500 mt-1">
                      Signed in with {providerLabels.join(', ') || 'Firebase'}
                    </p>
                  </div>
                </div>

                <form
                  onSubmit={handleSaveProfile}
                  className="bg-[#1b1e24] border border-white/[0.08] rounded-2xl p-5 space-y-4"
                >
                  <div>
                    <label
                      htmlFor="profile-display-name"
                      className="block text-xs font-medium text-neutral-300 mb-1.5"
                    >
                      Display Name
                    </label>
                    <input
                      id="profile-display-name"
                      type="text"
                      value={profileNameInput}
                      onChange={(e) => setProfileNameInput(e.target.value)}
                      placeholder="Your name"
                      maxLength={80}
                      className="w-full h-12 bg-[#111317] border border-white/15 focus:border-[#00d664] rounded-xl px-4 text-sm text-white placeholder-neutral-500 focus:outline-none transition-colors"
                    />
                  </div>

                  {profileError && (
                    <p className="text-xs text-red-400 font-medium">{profileError}</p>
                  )}

                  <button
                    type="submit"
                    disabled={profileBusy}
                    className="w-full min-h-[48px] rounded-xl bg-[#00d664] hover:bg-[#00bf59] disabled:opacity-60 text-black font-bold text-sm cursor-pointer transition-colors"
                  >
                    {profileBusy ? 'Saving...' : 'Save Profile'}
                  </button>
                </form>
              </div>
            )}

            {/* MY ACCOUNT & CHANGE PASSWORD SHEET */}
            {activeSheet === 'my_account' && (
              <div className="max-w-lg mx-auto space-y-5">
                <div className="bg-[#1b1e24] border border-white/[0.08] rounded-2xl divide-y divide-white/[0.06] overflow-hidden">
                  <div className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-neutral-400">Account Email</p>
                      <p className="text-sm font-medium text-white truncate mt-0.5">
                        {user?.email || 'Not set'}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold flex-shrink-0 ${
                        user?.emailVerified ? 'text-[#00d664]' : 'text-amber-400'
                      }`}
                    >
                      {user?.emailVerified ? 'Verified' : 'Not Verified'}
                    </span>
                  </div>

                  <div className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-neutral-400">Sign-In Provider</p>
                      <p className="text-sm font-medium text-white mt-0.5">
                        {providerLabels.join(', ') || 'Firebase Auth'}
                      </p>
                    </div>
                    <span className="text-xs text-neutral-500 font-mono truncate max-w-[140px]">
                      {uid}
                    </span>
                  </div>

                  {!user?.emailVerified && user?.email && (
                    <div className="p-4 flex items-center justify-between gap-3 bg-amber-500/5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Mail size={16} className="text-amber-400 flex-shrink-0" />
                        <p className="text-xs text-neutral-300">
                          Verify your email address to secure your account.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <button
                          type="button"
                          onClick={handleSendVerification}
                          disabled={verifyBusy}
                          className="min-h-[38px] px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-black font-bold text-xs cursor-pointer disabled:opacity-60"
                        >
                          {verifyBusy ? 'Sending...' : 'Send Link'}
                        </button>
                        <button
                          type="button"
                          onClick={() => refreshCurrentUser()}
                          aria-label="Refresh verification status"
                          className="min-w-[38px] min-h-[38px] rounded-lg bg-white/10 hover:bg-white/15 text-white flex items-center justify-center cursor-pointer"
                        >
                          <RefreshCw size={14} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Change Password Section */}
                <div className="bg-[#1b1e24] border border-white/[0.08] rounded-2xl p-5 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <KeyRound size={18} className="text-[#00d664]" />
                    <h3 className="text-sm sm:text-base font-bold text-white">Change Password</h3>
                  </div>

                  {supportsPasswordChange ? (
                    <form onSubmit={handleChangePasswordSubmit} className="space-y-3.5">
                      <div>
                        <label
                          htmlFor="account-current-pw"
                          className="block text-xs font-medium text-neutral-300 mb-1.5"
                        >
                          Current Password
                        </label>
                        <div className="relative">
                          <input
                            id="account-current-pw"
                            type={showCurrentPw ? 'text' : 'password'}
                            autoComplete="current-password"
                            value={currentPassword}
                            onChange={(e) => setCurrentPassword(e.target.value)}
                            placeholder="Enter current password"
                            className="w-full h-12 bg-[#111317] border border-white/15 focus:border-[#00d664] rounded-xl pl-4 pr-12 text-sm text-white placeholder-neutral-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowCurrentPw((p) => !p)}
                            aria-label={showCurrentPw ? 'Hide password' : 'Show password'}
                            className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-neutral-400 hover:text-white cursor-pointer"
                          >
                            {showCurrentPw ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="account-new-pw"
                          className="block text-xs font-medium text-neutral-300 mb-1.5"
                        >
                          New Password
                        </label>
                        <div className="relative">
                          <input
                            id="account-new-pw"
                            type={showNewPw ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="At least 6 characters"
                            className="w-full h-12 bg-[#111317] border border-white/15 focus:border-[#00d664] rounded-xl pl-4 pr-12 text-sm text-white placeholder-neutral-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPw((p) => !p)}
                            aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                            className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-neutral-400 hover:text-white cursor-pointer"
                          >
                            {showNewPw ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="account-confirm-pw"
                          className="block text-xs font-medium text-neutral-300 mb-1.5"
                        >
                          Confirm New Password
                        </label>
                        <input
                          id="account-confirm-pw"
                          type="password"
                          autoComplete="new-password"
                          value={confirmNewPassword}
                          onChange={(e) => setConfirmNewPassword(e.target.value)}
                          placeholder="Re-enter new password"
                          className="w-full h-12 bg-[#111317] border border-white/15 focus:border-[#00d664] rounded-xl px-4 text-sm text-white placeholder-neutral-500 focus:outline-none"
                        />
                      </div>

                      {passwordError && (
                        <div className="flex items-start gap-2 text-xs text-red-400">
                          <AlertCircle size={15} className="flex-shrink-0 mt-0.5" />
                          <span>{passwordError}</span>
                        </div>
                      )}

                      {passwordSuccess && (
                        <div className="flex items-start gap-2 text-xs text-[#00d664]">
                          <CheckCircle2 size={15} className="flex-shrink-0 mt-0.5" />
                          <span>{passwordSuccess}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={passwordBusy}
                        className="w-full min-h-[48px] rounded-xl bg-[#00d664] hover:bg-[#00bf59] disabled:opacity-60 text-black font-bold text-sm cursor-pointer transition-colors"
                      >
                        {passwordBusy ? 'Updating Password...' : 'Update Password'}
                      </button>
                    </form>
                  ) : (
                    <p className="text-xs text-neutral-400 leading-relaxed">
                      You signed in using Google ({user?.email}). Your password and security settings are managed directly by your Google Account.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Movie Details Modal */}
      <AnimatePresence>
        {selectedMovie && !playingMovie && (
          <MovieDetailsModal
            key={selectedMovie.id || selectedMovie.imdbId || selectedMovie.title}
            isOpen={Boolean(selectedMovie)}
            movie={selectedMovie}
            onClose={closeMovieDetails}
            onWatchNow={(m, sIdx, eIdx, lang) => handleWatchNow(m, sIdx, eIdx, lang)}
            allMovies={allLocalMovies}
            userId={uid}
            isSavedInMyList={Boolean(
              selectedMovie &&
                myList.some((x) => x.movieId === (selectedMovie.id || selectedMovie.imdbId))
            )}
            onToggleMyList={async (m) => {
              const movieId = m.id || m.imdbId;
              if (!movieId) return;
              const exists = myList.some((x) => x.movieId === movieId);
              if (exists) {
                await removeFromMyList(uid, movieId);
              } else {
                await addToMyList(uid, m);
              }
              refreshUserCollections();
            }}
            onSelectMovie={(m) => {
              setActiveSeasonIndex(0);
              selectedMovieRef.current = m;
              setSelectedMovie(m);
            }}
            initialSeasonIndex={activeSeasonIndex}
          />
        )}
      </AnimatePresence>

      {/* Video Player Modal */}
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
          movie={playingMovie.movie || playingMovie}
          seasonIndex={playingMovie.seasonIndex ?? 0}
          episodeIndex={playingMovie.episodeIndex ?? 0}
          language={playingMovie.language}
          initialDuration={playingMovie.initialDuration || playingMovie.duration || 0}
          initialTime={playingMovie.currentTime || 0}
          initialQuality={playingMovie.selectedQuality}
          initialServer={playingMovie.selectedServer}
          onEpisodeChange={(sIdx) => setActiveSeasonIndex(sIdx)}
          onProgress={(curr, dur) => {
            const m = playingMovie.movie || playingMovie;
            if (m?.id) saveWatchProgress(uid, m, curr, dur).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
