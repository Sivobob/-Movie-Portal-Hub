import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bookmark, Film, Play, Search, Trash2 } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useAuth } from '../context/AuthContext';
import { useMovies } from '../context/MoviesContext';
import {
  addToMyList,
  fetchMyList,
  MyListItem,
  removeFromMyList,
  saveWatchProgress,
} from '../services/userWatchService';
import { getEpisodeDisplayLabel, getMovieReleaseYear } from '../services/movieStorage';
import { parseDurationToSeconds } from '../utils/duration';
import { resolveEpisodePlaybackDurationSec } from '../utils/playerHelpers';
import PosterImage from './PosterImage';
import MovieDetailsModal from './MovieDetailsModal';
import VideoPlayerModal from './VideoPlayerModal';

export default function MyListPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { movies } = useMovies();
  const uid = user?.uid || 'guest_user';

  const [listItems, setListItems] = useState<MyListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedMovie, setSelectedMovie] = useState<any | null>(null);
  const [playingMovie, setPlayingMovie] = useState<any | null>(null);
  const [activeSeasonIndex, setActiveSeasonIndex] = useState(0);
  const [activeEpisodeIndex, setActiveEpisodeIndex] = useState(0);

  const selectedMovieRef = useRef(selectedMovie);
  const playingMovieRef = useRef(playingMovie);

  useEffect(() => {
    selectedMovieRef.current = selectedMovie;
  }, [selectedMovie]);

  useEffect(() => {
    playingMovieRef.current = playingMovie;
  }, [playingMovie]);

  const loadList = async () => {
    setLoading(true);
    try {
      const items = await fetchMyList(uid);
      setListItems(items);
    } catch {
      setListItems([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadList();
    const onUpdated = () => {
      fetchMyList(uid)
        .then(setListItems)
        .catch(() => {});
    };
    window.addEventListener('mp_mylist_updated', onUpdated);
    return () => window.removeEventListener('mp_mylist_updated', onUpdated);
  }, [uid]);

  const myListIds = useMemo(
    () => new Set(listItems.map((i) => i.movieId)),
    [listItems]
  );

  const resolvedItems = useMemo(() => {
    return listItems.map((item) => {
      const liveMatch = movies.find(
        (m) => m.id === item.movieId || (m.imdbId && m.imdbId === item.movieId)
      );
      return {
        item,
        movie: liveMatch || item.movieData || item,
      };
    });
  }, [listItems, movies]);

  const handleRemove = async (e: React.MouseEvent, movieId: string) => {
    e.stopPropagation();
    await removeFromMyList(uid, movieId);
    setListItems((prev) => prev.filter((item) => item.movieId !== movieId));
  };

  const handleToggleMyList = async (movie: any) => {
    const movieId = movie.id || movie.imdbId;
    if (!movieId) return;
    if (myListIds.has(movieId)) {
      await removeFromMyList(uid, movieId);
      setListItems((prev) => prev.filter((x) => x.movieId !== movieId));
    } else {
      await addToMyList(uid, movie);
      loadList();
    }
  };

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
        setActiveEpisodeIndex(eIdx);
        const epDurationSec = resolveEpisodePlaybackDurationSec(ep);
        if (epDurationSec > 0 || resumeTime > 0) {
          saveWatchProgress(uid, movie, resumeTime, epDurationSec, sIdx, eIdx).catch(() => {});
        }
        const sLabel = String(season.seasonNumber || sIdx + 1).padStart(2, '0');
        const eLabel = getEpisodeDisplayLabel(ep, eIdx, true);
        setPlayingMovie({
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
        });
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
      setPlayingMovie({
        ...movie,
        streamingUrl: movieStream,
        language: audioLanguage || movie.language,
        currentTime: resumeTime,
        initialDuration: movieDurationSec,
      });
    } else {
      setSelectedMovie(movie);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[#07070b] text-white px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[calc(6.5rem+env(safe-area-inset-bottom))] select-none">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between gap-3 py-3 mb-4 border-b border-white/[0.06]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#e50914]/15 border border-[#e50914]/35 flex items-center justify-center text-[#ef4444] flex-shrink-0">
              <Bookmark size={18} />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-black tracking-tight text-white">
                My List
              </h1>
              <p className="text-[11px] text-neutral-400">
                {resolvedItems.length} saved {resolvedItems.length === 1 ? 'title' : 'titles'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/search')}
            aria-label="Search"
            className="w-10 h-10 rounded-full bg-white/[0.06] hover:bg-white/10 flex items-center justify-center text-white cursor-pointer"
          >
            <Search size={19} />
          </button>
        </div>

        {loading ? (
          <div className="py-24 text-center">
            <div className="w-8 h-8 border-2 border-[#e50914] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-xs text-neutral-400">Loading your saved list...</p>
          </div>
        ) : resolvedItems.length === 0 ? (
          <div className="py-24 px-4 text-center">
            <Film className="mx-auto mb-3 text-neutral-700" size={44} />
            <h2 className="text-lg font-bold text-white mb-1">Your List is Empty</h2>
            <p className="text-xs text-neutral-400 max-w-xs mx-auto mb-5">
              Tap &ldquo;My List&rdquo; on any movie or series to save it here for quick access.
            </p>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="px-5 py-2.5 rounded-full bg-[#e50914] hover:bg-red-600 text-white text-xs font-bold cursor-pointer"
            >
              Explore Movies &amp; Series
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4">
            {resolvedItems.map(({ item, movie }) => {
              const year = getMovieReleaseYear(movie);
              const isSeries = Boolean(movie?.seasons && movie.seasons.length > 0);
              return (
                <div
                  key={item.movieId}
                  onClick={() => {
                    setActiveSeasonIndex(0);
                    setActiveEpisodeIndex(0);
                    setSelectedMovie(movie);
                  }}
                  className="group flex flex-col cursor-pointer"
                >
                  <div className="relative aspect-[2/3] rounded-xl overflow-hidden bg-[#12121a] border border-white/10 group-hover:border-[#ef4444]/60 shadow-lg">
                    <PosterImage
                      posterUrl={movie.posterUrl || item.posterUrl}
                      backdropUrl={movie.backdropUrl}
                      title={movie.title || item.title}
                      year={year}
                      width={420}
                      alt={movie.title || item.title}
                      isSeries={isSeries}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <button
                      type="button"
                      onClick={(e) => handleRemove(e, item.movieId)}
                      aria-label="Remove from My List"
                      className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/75 border border-white/15 text-neutral-300 hover:text-red-400 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleWatchNow(movie);
                      }}
                      aria-label={`Play ${movie.title || item.title}`}
                      className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-[#e50914] text-white flex items-center justify-center shadow-lg opacity-90 hover:scale-110 transition-transform cursor-pointer"
                    >
                      <Play size={14} fill="white" className="ml-0.5" />
                    </button>
                  </div>
                  <h3 className="mt-1.5 text-xs font-bold text-white truncate">
                    {movie.title || item.title}
                  </h3>
                  <p className="text-[11px] text-neutral-400 truncate">
                    {year > 0 ? String(year) : item.displayCategory || (isSeries ? 'Series' : 'Movie')}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <AnimatePresence>
        {selectedMovie && !playingMovie && (
          <MovieDetailsModal
            key={`mylist-details-${selectedMovie.id || selectedMovie.imdbId || selectedMovie.title}`}
            isOpen={Boolean(selectedMovie)}
            movie={selectedMovie}
            onClose={() => setSelectedMovie(null)}
            onWatchNow={(m, sIdx, eIdx, lang) => handleWatchNow(m, sIdx, eIdx, lang)}
            allMovies={movies}
            userId={uid}
            isSavedInMyList={myListIds.has(selectedMovie.id || selectedMovie.imdbId)}
            onToggleMyList={handleToggleMyList}
            onSelectMovie={(m) => {
              setActiveSeasonIndex(0);
              setActiveEpisodeIndex(0);
              setSelectedMovie(m);
            }}
            initialSeasonIndex={activeSeasonIndex}
            initialEpisodeIndex={activeEpisodeIndex}
          />
        )}
      </AnimatePresence>

      {playingMovie && (
        <VideoPlayerModal
          isOpen={Boolean(playingMovie)}
          onClose={() => setPlayingMovie(null)}
          title={playingMovie.title}
          videoUrl={playingMovie.streamingUrl || ''}
          videoQualities={playingMovie.videoQualities}
          category={playingMovie.displayCategory}
          posterUrl={playingMovie.posterUrl}
          movie={playingMovie.movie || playingMovie}
          seasonIndex={playingMovie.seasonIndex ?? 0}
          episodeIndex={playingMovie.episodeIndex ?? 0}
          language={playingMovie.language || playingMovie.movie?.language}
          initialDuration={playingMovie.initialDuration || playingMovie.duration || 0}
          initialTime={playingMovie.currentTime || 0}
          initialQuality={playingMovie.selectedQuality}
          initialServer={playingMovie.selectedServer}
          onEpisodeChange={(sIdx, eIdx) => {
            setActiveSeasonIndex(sIdx);
            setActiveEpisodeIndex(eIdx);
          }}
          onProgress={(curr, dur) => {
            const m = playingMovie.movie || playingMovie;
            saveWatchProgress(
              uid,
              m,
              curr,
              dur,
              activeSeasonIndex,
              activeEpisodeIndex
            ).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
