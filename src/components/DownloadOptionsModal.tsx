import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import {
  X,
  Download,
  CheckCircle2,
  Tv,
  HardDrive,
  AlertCircle,
  ArrowRight,
  Loader2,
  Check,
  Subtitles,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Film,
  Layers,
  ShieldAlert,
} from 'lucide-react';
import { upgradePosterUrl } from '../utils/posterUrl';
import { isEpisodeNewActive, getEpisodeDisplayLabel } from '../services/movieStorage';
import { StartDownloadParams, useDownloads } from '../hooks/useDownloads';
import {
  buildApiUrl,
  getRemoteTranscodeBackendUrl,
  probeWorkingBackendUrl,
} from '../utils/apiConfig';
import { parseDurationToSeconds } from '../utils/duration';
import {
  buildQualitySizeEstimates,
  formatVideoSizeLabel,
  QualitySizeEstimate,
  VideoQualityTier,
} from '../utils/videoQuality';
import { getOfflineVideoPlayableUrl } from '../services/offlineStorage';

export interface DownloadQualityOption {
  id: string;
  tier: VideoQualityTier | 'original';
  optionTitle: string;
  subtitleLabel: string;
  sizeLabel: string;
  sizeMb: number;
  url: string;
  isDedicated: boolean;
}

export interface SubtitleTrackOption {
  id: number;
  lang: string;
  label: string;
  codec: string;
  forced?: boolean;
  externalUrl?: string;
}

interface ProbedStreamMeta {
  fileSize: number;
  durationSec: number;
  width: number;
  height: number;
  isTelegram: boolean;
  qualityEstimates: QualitySizeEstimate[];
  subtitleTracks: SubtitleTrackOption[];
  probeFailed?: boolean;
}

interface DownloadOptionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  movie: any;
  initialSeasonIndex?: number;
  initialEpisodeIndex?: number;
  audioLanguage?: string;
  onConfirmDownload: (options: StartDownloadParams) => void | Promise<any>;
  onViewDownloads?: () => void;
}

const DISALLOWED_PROVIDER_RE = /(?:^|\/\/|\.)(youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com|twitch\.tv|netflix\.com|primevideo\.com|amazon\.com|hotstar\.com|jiohotstar\.com|jiocinema\.com|sonyliv\.com|zee5\.com|hulu\.com|disneyplus\.com)/i;
const BITMAP_SUBTITLE_CODEC_RE = /^(hdmv_pgs_subtitle|pgs|dvd_subtitle|vobsub|dvb_subtitle|xsub)$/i;

function checkDownloadAuthorization(rawUrl: string): { allowed: boolean; reason?: string } {
  const url = String(rawUrl || '').trim();
  if (!url) {
    return {
      allowed: false,
      reason: 'No video stream source is available for this title.',
    };
  }
  if (DISALLOWED_PROVIDER_RE.test(url)) {
    return {
      allowed: false,
      reason: 'Downloading is unavailable because the external streaming provider does not permit offline downloads.',
    };
  }
  if (/\/embed\//i.test(url) && !/t\.me|telegram\.me/i.test(url)) {
    return {
      allowed: false,
      reason: 'This embedded player source does not permit direct file downloading.',
    };
  }
  return { allowed: true };
}

function triggerFileSaveFromUrl(href: string, filename: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export default function DownloadOptionsModal({
  isOpen,
  onClose,
  movie,
  initialSeasonIndex = 0,
  initialEpisodeIndex = 0,
  audioLanguage,
  onConfirmDownload,
  onViewDownloads,
}: DownloadOptionsModalProps) {
  const {
    getDownloadMatch,
    cancelActiveDownload,
    pauseActiveDownload,
    resumeActiveDownload,
    downloads,
  } = useDownloads();

  const seasonsList: any[] = Array.isArray(movie?.seasons) ? movie.seasons : [];
  const isSeries = seasonsList.length > 0;

  const [selectedSeasonIdx, setSelectedSeasonIdx] = useState<number>(initialSeasonIndex);
  const [selectedEpisodeIdx, setSelectedEpisodeIdx] = useState<number>(initialEpisodeIndex);
  const [isStartingQualityId, setIsStartingQualityId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmBanner, setConfirmBanner] = useState<string | null>(null);
  const [isProbing, setIsProbing] = useState(false);
  const [probeTick, setProbeTick] = useState(0);
  const [subDownloadState, setSubDownloadState] = useState<
    Record<string, { status: 'downloading' | 'completed' | 'error'; message?: string }>
  >({});
  const [showSubtitlePicker, setShowSubtitlePicker] = useState(false);
  const [isExportingFile, setIsExportingFile] = useState(false);

  const streamProbeCacheRef = useRef<Map<string, ProbedStreamMeta>>(new Map());
  const prevActiveStatusRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen || !movie) return;
    const maxS = Math.max(0, seasonsList.length - 1);
    const safeS = Math.max(0, Math.min(initialSeasonIndex, maxS));
    const eps = Array.isArray(seasonsList[safeS]?.episodes) ? seasonsList[safeS].episodes : [];
    const maxE = Math.max(0, eps.length - 1);
    setSelectedSeasonIdx(safeS);
    setSelectedEpisodeIdx(Math.max(0, Math.min(initialEpisodeIndex, maxE)));
    setActionError(null);
    setConfirmBanner(null);
    setIsStartingQualityId(null);
    setShowSubtitlePicker(false);
  }, [isOpen, movie?.id, initialSeasonIndex, initialEpisodeIndex]);

  const safeSeasonIdx = isSeries ? Math.max(0, Math.min(selectedSeasonIdx, seasonsList.length - 1)) : 0;
  const currentSeason = isSeries ? seasonsList[safeSeasonIdx] : null;
  const episodes: any[] = Array.isArray(currentSeason?.episodes) ? currentSeason.episodes : [];
  const safeEpisodeIdx = episodes.length > 0 ? Math.max(0, Math.min(selectedEpisodeIdx, episodes.length - 1)) : 0;
  const currentEpisode = episodes[safeEpisodeIdx] || null;

  const currentSeasonNumber = Number(currentSeason?.seasonNumber || safeSeasonIdx + 1);
  const currentEpisodeNumber = Number(currentEpisode?.episodeNumber || safeEpisodeIdx + 1);
  const currentEpDisplay = currentEpisode
    ? getEpisodeDisplayLabel(currentEpisode, safeEpisodeIdx, true)
    : '';
  const seasonEpisodeLabel =
    isSeries && currentEpisode
      ? `S${String(currentSeasonNumber).padStart(2, '0')}E${currentEpDisplay}`
      : undefined;

  const downloadTitle = useMemo(() => {
    if (!movie) return '';
    if (isSeries && currentEpisode) {
      const epTitle = currentEpisode.title ? `: ${currentEpisode.title}` : '';
      return `${movie.title} - ${seasonEpisodeLabel}${epTitle}`;
    }
    return movie.title || 'Untitled';
  }, [movie, isSeries, currentEpisode, seasonEpisodeLabel]);

  const rawQualitiesMap: Record<string, string> = useMemo(
    () => ((isSeries ? currentEpisode?.videoQualities : movie?.videoQualities) || {}),
    [isSeries, currentEpisode, movie]
  );

  const primaryStreamUrl = useMemo(() => {
    if (!movie) return '';
    return String(
      (isSeries ? currentEpisode?.streamUrl : movie.streamingUrl) ||
        rawQualitiesMap['1080p'] ||
        rawQualitiesMap['720p'] ||
        rawQualitiesMap['480p'] ||
        movie.streamingUrl ||
        ''
    ).trim();
  }, [movie, isSeries, currentEpisode, rawQualitiesMap]);

  const authCheck = useMemo(() => checkDownloadAuthorization(primaryStreamUrl), [primaryStreamUrl]);

  const metadataDurationSec = useMemo(() => {
    if (!movie) return 0;
    if (isSeries && currentEpisode) {
      if (typeof currentEpisode.durationSec === 'number' && currentEpisode.durationSec > 0) {
        return currentEpisode.durationSec;
      }
      if (typeof currentEpisode.duration === 'number' && currentEpisode.duration > 0) {
        return currentEpisode.duration;
      }
      const parsedEp = parseDurationToSeconds(currentEpisode.duration || currentEpisode.runtime);
      if (parsedEp > 0) return parsedEp;
    }
    if (typeof movie.duration === 'number' && movie.duration > 0) return movie.duration;
    return parseDurationToSeconds(movie.runtime);
  }, [movie, isSeries, currentEpisode]);

  // Probe stream size, resolution, quality estimates, and real subtitle tracks
  useEffect(() => {
    if (!isOpen || !primaryStreamUrl || !authCheck.allowed) {
      setIsProbing(false);
      return;
    }
    if (streamProbeCacheRef.current.has(primaryStreamUrl)) {
      setIsProbing(false);
      return;
    }

    let cancelled = false;
    setIsProbing(true);

    const runProbe = async () => {
      try {
        let endpoint = '';
        if (Capacitor.isNativePlatform()) {
          await probeWorkingBackendUrl().catch(() => null);
          const remoteBase = getRemoteTranscodeBackendUrl();
          if (remoteBase) {
            endpoint = `${remoteBase}/api/telegram/stream-info?url=${encodeURIComponent(primaryStreamUrl)}`;
          }
        } else {
          endpoint = buildApiUrl(`/api/telegram/stream-info?url=${encodeURIComponent(primaryStreamUrl)}`);
        }

        if (!endpoint) {
          if (!cancelled) setIsProbing(false);
          return;
        }

        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 11000);
        const res = await fetch(endpoint, { cache: 'no-store', signal: ctrl.signal }).finally(() =>
          clearTimeout(timer)
        );
        if (!res.ok) {
          if (!cancelled) {
            streamProbeCacheRef.current.set(primaryStreamUrl, {
              fileSize: 0,
              durationSec: metadataDurationSec || 0,
              width: 0,
              height: 0,
              isTelegram: /t\.me|telegram\.me/i.test(primaryStreamUrl),
              qualityEstimates: [],
              subtitleTracks: [],
              probeFailed: true,
            });
            setProbeTick((t) => t + 1);
            setIsProbing(false);
          }
          return;
        }
        const data = await res.json();
        if (cancelled) return;

        const meta: ProbedStreamMeta = {
          fileSize: Number(data?.fileSize) || 0,
          durationSec: Number(data?.durationSec) || metadataDurationSec || 0,
          width: Number(data?.width) || 0,
          height: Number(data?.height) || 0,
          isTelegram: Boolean(data?.isTelegram || /t\.me|telegram\.me/i.test(primaryStreamUrl)),
          qualityEstimates: Array.isArray(data?.qualityEstimates) ? data.qualityEstimates : [],
          subtitleTracks: Array.isArray(data?.subtitleTracks)
            ? data.subtitleTracks.map((t: any, i: number) => ({
                id: typeof t.id === 'number' ? t.id : i,
                lang: String(t.lang || 'und'),
                label: String(t.label || t.lang || `Track ${i + 1}`),
                codec: String(t.codec || 'sub'),
                forced: Boolean(t.forced),
              }))
            : [],
        };
        streamProbeCacheRef.current.set(primaryStreamUrl, meta);
        setProbeTick((t) => t + 1);
      } catch {
      } finally {
        if (!cancelled) setIsProbing(false);
      }
    };

    runProbe();
    return () => {
      cancelled = true;
    };
  }, [isOpen, primaryStreamUrl, metadataDurationSec, authCheck.allowed]);

  const probedMeta = primaryStreamUrl ? streamProbeCacheRef.current.get(primaryStreamUrl) : undefined;

  // Build available download options strictly from real available sources & resolutions
  const downloadOptions = useMemo<DownloadQualityOption[]>(() => {
    if (!movie || !primaryStreamUrl || !authCheck.allowed) return [];

    const sourceHeight = probedMeta?.height || 0;
    const fileSizeBytes = probedMeta?.fileSize || 0;
    const durationSec = probedMeta?.durationSec || metadataDurationSec || 0;
    const isTelegramSource = probedMeta?.isTelegram || /t\.me|telegram\.me/i.test(primaryStreamUrl);
    const hasProbeData = Boolean(probedMeta && (fileSizeBytes > 0 || durationSec > 0));

    const estimates: QualitySizeEstimate[] =
      probedMeta?.qualityEstimates && probedMeta.qualityEstimates.length > 0 && hasProbeData
        ? probedMeta.qualityEstimates
        : buildQualitySizeEstimates({
            fileSizeBytes,
            durationSec,
            sourceHeight,
          });

    const getEstForTier = (tier: VideoQualityTier) => estimates.find((e) => e.tier === tier);

    const options: DownloadQualityOption[] = [];

    // 1. Download Movie (Original / Master file)
    const origSizeMb = fileSizeBytes > 0 ? Math.max(1, Math.round(fileSizeBytes / (1024 * 1024))) : 0;
    const origSizeLabel = fileSizeBytes > 0 ? formatVideoSizeLabel(fileSizeBytes, true) : '';
    const origResLabel = sourceHeight >= 2100 ? '4K UHD' : sourceHeight >= 1000 ? '1080p' : sourceHeight >= 680 ? '720p' : sourceHeight > 0 ? `${sourceHeight}p` : 'Original';

    options.push({
      id: 'movie',
      tier: 'original',
      optionTitle: isSeries ? 'Download Episode' : 'Download Movie',
      subtitleLabel: origSizeLabel ? `${origResLabel} • Original Source` : 'Original Source Quality',
      sizeLabel: origSizeLabel,
      sizeMb: origSizeMb,
      url: primaryStreamUrl,
      isDedicated: true,
    });

    const has480Dedicated = Boolean(String(rawQualitiesMap['480p'] || '').trim());
    const has720Dedicated = Boolean(String(rawQualitiesMap['720p'] || '').trim());
    const has1080Dedicated = Boolean(String(rawQualitiesMap['1080p'] || '').trim());

    // Show 480p if dedicated 480p URL exists OR backend can transcode stream (>=480p or Telegram/direct media)
    const canOffer480 = has480Dedicated || isTelegramSource || sourceHeight === 0 || sourceHeight >= 460;
    if (canOffer480) {
      const est = getEstForTier('480p');
      const dedUrl = String(rawQualitiesMap['480p'] || '').trim();
      options.push({
        id: '480p',
        tier: '480p',
        optionTitle: 'Download in 480p',
        subtitleLabel: 'Standard Definition • Data Saver',
        sizeLabel: est && est.sizeBytes > 0 ? est.sizeLabel : '',
        sizeMb: est?.sizeMb || 0,
        url: dedUrl || primaryStreamUrl,
        isDedicated: Boolean(dedUrl && dedUrl !== primaryStreamUrl),
      });
    }

    // Show 720p ONLY if dedicated 720p URL exists OR source resolution >= 680p (or unknown Telegram source)
    const canOffer720 = has720Dedicated || sourceHeight >= 680 || (isTelegramSource && sourceHeight === 0);
    if (canOffer720) {
      const est = getEstForTier('720p');
      const dedUrl = String(rawQualitiesMap['720p'] || '').trim();
      options.push({
        id: '720p',
        tier: '720p',
        optionTitle: 'Download in 720p',
        subtitleLabel: 'High Definition (HD)',
        sizeLabel: est && est.sizeBytes > 0 ? est.sizeLabel : '',
        sizeMb: est?.sizeMb || 0,
        url: dedUrl || primaryStreamUrl,
        isDedicated: Boolean(dedUrl && dedUrl !== primaryStreamUrl),
      });
    }

    // Show 1080p ONLY if dedicated 1080p URL exists OR source height >= 980p
    const canOffer1080 = has1080Dedicated || sourceHeight >= 980;
    if (canOffer1080) {
      const est = getEstForTier('1080p');
      const dedUrl = String(rawQualitiesMap['1080p'] || '').trim();
      options.push({
        id: '1080p',
        tier: '1080p',
        optionTitle: 'Download in 1080p',
        subtitleLabel: 'Full High Definition (FHD)',
        sizeLabel: est && est.sizeBytes > 0 ? est.sizeLabel : '',
        sizeMb: est?.sizeMb || 0,
        url: dedUrl || primaryStreamUrl,
        isDedicated: Boolean(dedUrl && dedUrl !== primaryStreamUrl),
      });
    }

    return options;
  }, [movie, primaryStreamUrl, authCheck.allowed, probedMeta, metadataDurationSec, isSeries, rawQualitiesMap, probeTick]);

  // Real available subtitle tracks (embedded text tracks + any external movie.subtitles)
  const availableSubtitles = useMemo<SubtitleTrackOption[]>(() => {
    const list: SubtitleTrackOption[] = [];
    const extSubs = isSeries ? currentEpisode?.subtitles : movie?.subtitles;
    if (Array.isArray(extSubs)) {
      extSubs.forEach((s: any, idx: number) => {
        if (s?.url) {
          list.push({
            id: 1000 + idx,
            lang: String(s.lang || s.language || 'en'),
            label: String(s.label || s.language || `Subtitle ${idx + 1}`),
            codec: 'webvtt',
            externalUrl: String(s.url),
          });
        }
      });
    }
    if (probedMeta?.subtitleTracks) {
      for (const tr of probedMeta.subtitleTracks) {
        list.push(tr);
      }
    }
    return list;
  }, [probedMeta, movie?.subtitles, currentEpisode?.subtitles, isSeries]);

  const textSubtitles = useMemo(
    () => availableSubtitles.filter((t) => !BITMAP_SUBTITLE_CODEC_RE.test(t.codec)),
    [availableSubtitles]
  );

  const movieId = movie?.id || movie?.imdbId;
  const currentMatch = getDownloadMatch(
    movieId,
    primaryStreamUrl,
    isSeries ? currentSeasonNumber : undefined,
    isSeries ? currentEpisodeNumber : undefined
  );

  // Detect live completion transition to show confirmation message cleanly
  useEffect(() => {
    const currStatus = currentMatch.active?.status || (currentMatch.completed ? 'completed' : null);
    if (prevActiveStatusRef.current === 'downloading' && currentMatch.completed && !currentMatch.active) {
      setConfirmBanner(`"${downloadTitle}" downloaded successfully to offline storage.`);
    }
    prevActiveStatusRef.current = currStatus;
  }, [currentMatch.active, currentMatch.completed, downloadTitle]);

  if (!isOpen || !movie) return null;

  const posterSrc =
    upgradePosterUrl(movie.posterUrl || movie.backdropUrl, 700) ||
    movie.posterUrl ||
    movie.backdropUrl ||
    '';

  const handleTriggerVideoDownload = async (opt: DownloadQualityOption) => {
    setActionError(null);
    setConfirmBanner(null);
    if (!authCheck.allowed || !opt.url) {
      setActionError(authCheck.reason || 'Download unavailable for this source.');
      return;
    }

    setIsStartingQualityId(opt.id);
    try {
      await onConfirmDownload({
        movieId,
        title: downloadTitle,
        posterUrl: posterSrc,
        videoUrl: opt.url,
        quality: opt.id === 'movie' ? 'Original' : opt.id.toUpperCase(),
        qualityTier: opt.isDedicated && opt.tier !== 'original' ? 'original' : opt.tier,
        releaseYear: Number(movie.releaseYear) || new Date().getFullYear(),
        originalCategory: movie.displayCategory || movie.originalCategory || (isSeries ? 'Series' : 'Movies'),
        estimatedSizeMb: opt.sizeMb,
        seasonNumber: isSeries ? currentSeasonNumber : undefined,
        episodeNumber: isSeries ? currentEpisodeNumber : undefined,
        seasonEpisodeLabel,
      });
    } catch (err: any) {
      setActionError(err?.message || 'Failed to initiate download.');
    } finally {
      setIsStartingQualityId(null);
    }
  };

  const handleDownloadSubtitleTrack = async (track: SubtitleTrackOption) => {
    const key = String(track.id);
    setActionError(null);
    setConfirmBanner(null);
    setSubDownloadState((prev) => ({ ...prev, [key]: { status: 'downloading' } }));

    const cleanMovieSlug = String(downloadTitle || movie.title || 'movie')
      .replace(/[^a-zA-Z0-9._ -]/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 60);
    const langSlug = String(track.lang || track.label || 'sub').replace(/[^a-zA-Z0-9_-]/g, '');
    const filename = `${cleanMovieSlug}.${langSlug}.vtt`;

    try {
      const targetUrl = track.externalUrl
        ? track.externalUrl
        : buildApiUrl(
            `/api/telegram/subtitles.vtt?url=${encodeURIComponent(primaryStreamUrl)}&trackIdx=${track.id}&lang=${encodeURIComponent(track.lang)}&download=1&filename=${encodeURIComponent(filename)}`
          );

      const res = await fetch(targetUrl);
      if (!res.ok) {
        throw new Error(`Subtitle server returned HTTP ${res.status}`);
      }
      const subStatus = res.headers.get('X-Subtitle-Status');
      if (subStatus === 'bitmap_unsupported') {
        throw new Error('This subtitle track is image-based (PGS/VobSub) and cannot be saved as text.');
      }
      const text = await res.text();
      if (!text || (!text.includes('-->') && subStatus === 'empty')) {
        throw new Error('No subtitle cues were found inside this track.');
      }

      const blob = new Blob([text], { type: 'text/vtt;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      triggerFileSaveFromUrl(blobUrl, filename);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 8000);

      setSubDownloadState((prev) => ({
        ...prev,
        [key]: { status: 'completed', message: `Saved ${filename}` },
      }));
      setConfirmBanner(`Subtitles (${track.label}) downloaded as ${filename}.`);
    } catch (err: any) {
      const msg = err?.message || 'Could not download subtitle track.';
      setSubDownloadState((prev) => ({
        ...prev,
        [key]: { status: 'error', message: msg },
      }));
      setActionError(msg);
    }
  };

  const handleSaveOfflineFileToDevice = async () => {
    const completedItem =
      currentMatch.completed ||
      downloads.find((d) => d.movieId === movieId);
    if (!completedItem) return;

    setIsExportingFile(true);
    setActionError(null);
    try {
      const playableUrl = await getOfflineVideoPlayableUrl(completedItem.offlineKey || completedItem.id, completedItem.localUri);
      if (!playableUrl) {
        setActionError('Offline video file is currently stored in app vault. Open Downloads to play.');
        return;
      }
      const cleanName = `${String(completedItem.title || 'movie').replace(/[^a-zA-Z0-9._ -]/g, '_')}.mp4`;
      triggerFileSaveFromUrl(playableUrl, cleanName);
      setConfirmBanner(`Saved "${cleanName}" to your device Downloads folder.`);
    } catch (err: any) {
      setActionError(err?.message || 'Unable to export offline file.');
    } finally {
      setIsExportingFile(false);
    }
  };

  const activeDl = currentMatch.active;
  const completedDl = currentMatch.completed;

  const modalContent = (
    <div
      className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-sm flex items-end justify-center"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[#141418] border-t border-x border-white/15 rounded-t-[28px] max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl animate-in slide-in-from-bottom duration-200"
      >
        {/* Bottom-Sheet Drag Handle & Header */}
        <div className="pt-2.5 pb-3.5 px-5 border-b border-white/[0.08] bg-[#111115]">
          <div className="w-10 h-1 rounded-full bg-white/25 mx-auto mb-3" />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-14 rounded-lg overflow-hidden bg-neutral-900 border border-white/10 flex-shrink-0">
                {posterSrc ? (
                  <img
                    src={posterSrc}
                    alt={movie.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-neutral-600">
                    <Film size={16} />
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-white truncate">
                  {downloadTitle}
                </h3>
                <p className="text-xs text-neutral-400 truncate mt-0.5">
                  Download Options {audioLanguage ? `• ${audioLanguage}` : ''}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center flex-shrink-0 cursor-pointer"
              aria-label="Close download menu"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-5 overflow-y-auto overscroll-y-contain space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {/* Confirmation / Error Feedback */}
          {confirmBanner && (
            <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs flex items-start gap-2.5">
              <CheckCircle2 size={16} className="flex-shrink-0 mt-0.5" />
              <span className="leading-relaxed">{confirmBanner}</span>
            </div>
          )}

          {actionError && (
            <div className="p-3 rounded-2xl bg-red-500/15 border border-red-500/40 text-red-300 text-xs flex items-start gap-2.5">
              <AlertCircle size={16} className="flex-shrink-0 mt-0.5" />
              <span className="leading-relaxed">{actionError}</span>
            </div>
          )}

          {/* Series Season & Episode Selector */}
          {isSeries && (
            <div className="bg-white/[0.04] border border-white/[0.08] rounded-2xl p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
                  <Tv size={14} className="text-white/80" />
                  <span>Select Episode</span>
                </span>
                {seasonEpisodeLabel && (
                  <span className="text-[11px] font-bold text-white/80">{seasonEpisodeLabel}</span>
                )}
              </div>

              {seasonsList.length > 1 && (
                <div className="flex gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
                  {seasonsList.map((s: any, idx: number) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setSelectedSeasonIdx(idx);
                        setSelectedEpisodeIdx(0);
                        setActionError(null);
                      }}
                      className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer ${
                        safeSeasonIdx === idx
                          ? 'bg-white text-black'
                          : 'bg-white/10 text-neutral-300 hover:bg-white/15'
                      }`}
                    >
                      Season {s.seasonNumber || idx + 1}
                    </button>
                  ))}
                </div>
              )}

              {episodes.length > 0 && (
                <div className="flex gap-2 overflow-x-auto scrollbar-none pb-0.5">
                  {episodes.map((ep: any, eIdx: number) => {
                    const epNumLabel = getEpisodeDisplayLabel(ep, eIdx, true);
                    const isSel = safeEpisodeIdx === eIdx;
                    const isNew = isEpisodeNewActive(ep);
                    return (
                      <button
                        key={eIdx}
                        type="button"
                        onClick={() => {
                          setSelectedEpisodeIdx(eIdx);
                          setActionError(null);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 border cursor-pointer ${
                          isSel
                            ? 'bg-white text-black border-white'
                            : 'bg-white/[0.05] text-neutral-300 border-white/10 hover:border-white/25'
                        }`}
                      >
                        <span>E{epNumLabel}</span>
                        {isNew && (
                          <span className="text-[9px] font-black px-1 rounded bg-red-600 text-white">
                            NEW
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Active Download Progress / Failed / Completed Status Card */}
          {activeDl && (
            <div className="bg-white/[0.06] border border-white/15 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">
                    {activeDl.status === 'error'
                      ? 'Download Failed'
                      : activeDl.status === 'paused'
                      ? `Paused (${activeDl.quality})`
                      : activeDl.status === 'completed'
                      ? 'Download Completed'
                      : `Downloading ${activeDl.quality}`}
                  </p>
                  <p className="text-[11px] text-neutral-400 mt-0.5 truncate">
                    {activeDl.status === 'error'
                      ? activeDl.errorMessage || 'Download interrupted'
                      : `${activeDl.progress}% • ${activeDl.speed}${activeDl.eta ? ` • ${activeDl.eta}` : ''}`}
                  </p>
                </div>
                <span className="text-sm font-black text-white tabular-nums">
                  {activeDl.progress}%
                </span>
              </div>

              <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    activeDl.status === 'error'
                      ? 'bg-red-500'
                      : activeDl.status === 'completed'
                      ? 'bg-emerald-400'
                      : 'bg-white'
                  }`}
                  style={{ width: `${Math.max(2, activeDl.progress)}%` }}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-0.5">
                {activeDl.status === 'downloading' && (
                  <button
                    type="button"
                    onClick={() => pauseActiveDownload(activeDl.id)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Pause size={13} />
                    <span>Pause</span>
                  </button>
                )}
                {activeDl.status === 'paused' && (
                  <button
                    type="button"
                    onClick={() => resumeActiveDownload(activeDl.id)}
                    className="px-3 py-1.5 rounded-lg bg-white text-black text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play size={13} className="fill-black" />
                    <span>Resume</span>
                  </button>
                )}
                {activeDl.status === 'error' && (
                  <button
                    type="button"
                    onClick={() => resumeActiveDownload(activeDl.id)}
                    className="px-3 py-1.5 rounded-lg bg-white text-black text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw size={13} />
                    <span>Retry</span>
                  </button>
                )}
                {activeDl.status !== 'completed' && (
                  <button
                    type="button"
                    onClick={() => cancelActiveDownload(activeDl.id)}
                    className="px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-xs font-semibold text-red-300 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 size={13} />
                    <span>Cancel</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {!activeDl && completedDl && (
            <div className="bg-emerald-500/12 border border-emerald-500/35 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CheckCircle2 size={18} className="text-emerald-400 flex-shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">
                      Downloaded ({completedDl.quality || 'Offline Ready'})
                    </p>
                    <p className="text-[11px] text-emerald-300/90 truncate">
                      {completedDl.fileSize ? `${completedDl.fileSize} • ` : ''}Saved in offline storage
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isExportingFile}
                  onClick={handleSaveOfflineFileToDevice}
                  className="flex-1 py-2 px-3 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isExportingFile ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                  <span>Save File to Device</span>
                </button>
                {onViewDownloads && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onViewDownloads();
                    }}
                    className="py-2 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <span>Downloads</span>
                    <ArrowRight size={13} />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Unauthorized / Unavailable Explanation OR Real Download Menu Items */}
          {!authCheck.allowed ? (
            <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 flex items-start gap-3">
              <ShieldAlert size={20} className="text-amber-400 flex-shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-white">Downloads Unavailable</p>
                <p className="text-xs text-neutral-300 leading-relaxed">{authCheck.reason}</p>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {isProbing && (
                <div className="flex items-center gap-2 text-[11px] text-neutral-400 px-1 pb-1">
                  <Loader2 size={12} className="animate-spin" />
                  <span>Checking available file sizes &amp; subtitle tracks...</span>
                </div>
              )}

              {/* Video Download Items (Download Movie, 480p, 720p, 1080p when available) */}
              {downloadOptions.map((opt) => {
                const isStarting = isStartingQualityId === opt.id;
                const isBusy = Boolean(activeDl && activeDl.status === 'downloading');
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isStarting || isBusy}
                    onClick={() => handleTriggerVideoDownload(opt)}
                    className="w-full p-3.5 rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] active:scale-[0.99] disabled:opacity-55 border border-white/[0.08] flex items-center justify-between gap-3 transition-all cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-white flex-shrink-0">
                        {isStarting ? (
                          <Loader2 size={18} className="animate-spin" />
                        ) : (
                          <Download size={18} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">
                          {opt.optionTitle}
                        </p>
                        <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                          {opt.subtitleLabel}
                        </p>
                      </div>
                    </div>

                    <div className="text-right flex-shrink-0">
                      {opt.sizeLabel ? (
                        <span className="text-xs font-bold text-white/90 block">
                          {opt.sizeLabel}
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium text-neutral-400 block">
                          Stream File
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}

              {/* 5. Download Subtitles Option */}
              <div className="rounded-2xl bg-white/[0.05] border border-white/[0.08] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowSubtitlePicker((prev) => !prev)}
                  className="w-full p-3.5 hover:bg-white/[0.05] flex items-center justify-between gap-3 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-white flex-shrink-0">
                      <Subtitles size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white">Download Subtitles</p>
                      <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                        {isProbing
                          ? 'Checking subtitle tracks...'
                          : textSubtitles.length > 0
                          ? `${textSubtitles.length} WebVTT subtitle track${textSubtitles.length > 1 ? 's' : ''} available`
                          : availableSubtitles.length > 0
                          ? 'Bitmap subtitles only (not exportable as .vtt)'
                          : 'No subtitle tracks found in this stream'}
                      </p>
                    </div>
                  </div>

                  <span className="text-xs font-semibold text-neutral-300 flex-shrink-0">
                    {showSubtitlePicker ? 'Hide' : 'Select'}
                  </span>
                </button>

                {showSubtitlePicker && (
                  <div className="px-3.5 pb-3.5 pt-1 border-t border-white/[0.06] space-y-2">
                    {isProbing ? (
                      <div className="py-3 flex items-center gap-2 text-xs text-neutral-400">
                        <Loader2 size={14} className="animate-spin" />
                        <span>Inspecting video stream for subtitle tracks...</span>
                      </div>
                    ) : textSubtitles.length === 0 ? (
                      <p className="text-xs text-neutral-400 py-2 leading-relaxed">
                        {availableSubtitles.length > 0
                          ? 'Embedded subtitles are bitmap-based (PGS/VobSub), so they cannot be downloaded as separate text subtitle files.'
                          : 'No downloadable subtitle tracks are provided with this video source.'}
                      </p>
                    ) : (
                      textSubtitles.map((track) => {
                        const st = subDownloadState[String(track.id)];
                        return (
                          <div
                            key={track.id}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-black/35 border border-white/[0.06]"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-white truncate">
                                {track.label}
                              </p>
                              <p className="text-[10px] text-neutral-400 uppercase">
                                {track.lang} • WebVTT (.vtt)
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={st?.status === 'downloading'}
                              onClick={() => handleDownloadSubtitleTrack(track)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 flex-shrink-0 cursor-pointer ${
                                st?.status === 'completed'
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                                  : 'bg-white text-black hover:bg-neutral-200 disabled:opacity-60'
                              }`}
                            >
                              {st?.status === 'downloading' ? (
                                <>
                                  <Loader2 size={12} className="animate-spin" />
                                  <span>Saving...</span>
                                </>
                              ) : st?.status === 'completed' ? (
                                <>
                                  <Check size={12} />
                                  <span>Saved</span>
                                </>
                              ) : (
                                <>
                                  <Download size={12} />
                                  <span>Download .VTT</span>
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Storage Location Info + Quick Link to Downloads */}
          <div className="pt-1 flex items-center justify-between gap-2 text-[11px] text-neutral-400">
            <span className="flex items-center gap-1.5 truncate">
              <HardDrive size={13} className="text-neutral-400 flex-shrink-0" />
              <span className="truncate">Stored in app offline storage &amp; device downloads</span>
            </span>
            {onViewDownloads && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewDownloads();
                }}
                className="text-white font-semibold hover:underline flex items-center gap-1 flex-shrink-0 cursor-pointer"
              >
                <Layers size={12} />
                <span>Manage</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
