import { parseDurationToSeconds } from './duration';

export interface EpisodeDurationCandidate {
  durationSec?: number | null;
  duration?: string | number | null;
}

/**
 * Resolves a single episode's real duration in seconds.
 * NEVER falls back to parent series IMDb/series runtime so a 23m episode never displays as 31m.
 */
export function resolveEpisodePlaybackDurationSec(
  episode?: EpisodeDurationCandidate | null,
  probedEpisodeDurationSec?: number | null,
  isInitialOpenedEpisode = false,
  initialDurationProp?: number | null
): number {
  if (episode) {
    if (typeof episode.durationSec === 'number' && Number.isFinite(episode.durationSec) && episode.durationSec > 0) {
      return Math.round(episode.durationSec);
    }
    const parsedEpDur = parseDurationToSeconds(episode.duration);
    if (parsedEpDur > 0) {
      return parsedEpDur;
    }
  }
  if (
    typeof probedEpisodeDurationSec === 'number' &&
    Number.isFinite(probedEpisodeDurationSec) &&
    probedEpisodeDurationSec > 0
  ) {
    return Math.round(probedEpisodeDurationSec);
  }
  if (
    isInitialOpenedEpisode &&
    typeof initialDurationProp === 'number' &&
    Number.isFinite(initialDurationProp) &&
    initialDurationProp > 0
  ) {
    return Math.round(initialDurationProp);
  }
  return 0;
}

export interface RawAutoEpisodeInput {
  episodeNumber?: number;
  episodeLabel?: string;
  title?: string;
  streamUrl: string;
  duration?: string;
  durationSec?: number;
  videoQualities?: Record<string, string>;
  showInNewEpisodes?: boolean;
  newEpisodeEnabledAt?: number;
  createdAt?: number;
  addedAt?: number;
}

export interface NormalizedAutoEpisode {
  episodeNumber: number;
  episodeLabel?: string;
  title: string;
  streamUrl: string;
  videoQualities?: Record<string, string>;
  duration?: string;
  durationSec?: number;
  showInNewEpisodes: boolean;
  newEpisodeEnabledAt?: number;
  createdAt?: number;
  addedAt?: number;
}

/**
 * Normalizes a newly synced/uploaded series episode before Firestore persistence.
 * Ensures newly uploaded episodes NEVER auto-appear under "New Episodes" unless explicitly enabled.
 */
export function normalizeEpisodeForSave(
  ep: RawAutoEpisodeInput,
  fallbackNumber = 1,
  nowMs: number = Date.now()
): NormalizedAutoEpisode {
  const epNum = Math.max(1, Number(ep.episodeNumber) || fallbackNumber);
  const showNew = ep.showInNewEpisodes === true;
  const cleanDurSec =
    typeof ep.durationSec === 'number' && Number.isFinite(ep.durationSec) && ep.durationSec > 0
      ? Math.round(ep.durationSec)
      : 0;
  const cleanDurText = String(ep.duration || '').trim();

  const out: NormalizedAutoEpisode = {
    episodeNumber: epNum,
    title: String(ep.title || '').trim() || `Episode ${epNum}`,
    streamUrl: String(ep.streamUrl || '').trim(),
    showInNewEpisodes: showNew,
  };

  if (ep.episodeLabel && String(ep.episodeLabel).trim()) {
    out.episodeLabel = String(ep.episodeLabel).trim();
  }
  if (ep.videoQualities && typeof ep.videoQualities === 'object') {
    out.videoQualities = { ...ep.videoQualities };
  }
  if (cleanDurText) {
    out.duration = cleanDurText;
  }
  if (cleanDurSec > 0) {
    out.durationSec = cleanDurSec;
  }
  if (showNew) {
    const ts = Number(ep.newEpisodeEnabledAt) > 0 ? Number(ep.newEpisodeEnabledAt) : nowMs;
    out.newEpisodeEnabledAt = ts;
    out.createdAt = Number(ep.createdAt) > 0 ? Number(ep.createdAt) : ts;
    out.addedAt = Number(ep.addedAt) > 0 ? Number(ep.addedAt) : ts;
  }

  return out;
}

export type StreamPlaybackMode = 'direct' | 'remux' | 'transcode';

export interface StreamBuildPlanInput {
  rawUrl: string;
  selectedQuality: string;
  selectedServer?: number;
  videoQualities?: Record<string, string | string[]>;
  recommendedMode: StreamPlaybackMode;
  explicitRecommendedMode?: StreamPlaybackMode;
  streamFallbackMode: StreamPlaybackMode;
  canScaleRemote: boolean;
  isNativePlatform: boolean;
  isIosWeb: boolean;
  userPickedQuality: boolean;
  audioIdx: number;
  durationSec: number;
  startHint: number;
  streamStartOffset: number;
  remoteBaseUrl?: string;
}

export interface StreamBuildPlan {
  sourceUrl: string;
  explicitUrl: string;
  effectiveMode: StreamPlaybackMode;
  needsScaledTranscode: boolean;
  useHlsPipeline: boolean;
  qualityParam: '' | '1080p' | '720p' | '480p' | '360p';
  isTelegram: boolean;
}

function pickQualityServerUrl(rawVal: string | string[] | undefined, serverNum?: number): string {
  if (Array.isArray(rawVal)) {
    const clean = rawVal.map((v) => String(v || '').trim()).filter(Boolean);
    if (clean.length === 0) return '';
    const idx = serverNum && serverNum > 0 ? (serverNum - 1) % clean.length : 0;
    return clean[idx] || clean[0];
  }
  return String(rawVal || '').trim();
}

/**
 * Resolves the authoritative runtime in seconds so switching video qualities
 * (1080p / 720p / 480p / 360p / Auto) or partial/truncated stream headers never
 * shrink a movie/episode's true runtime (e.g. a 2h10m movie dropping to 1h).
 */
export function resolveAuthoritativePlaybackDuration(
  candidateDur: number,
  currentKnownDur: number,
  canonicalFloorDur: number
): number {
  const cleanCand = Number.isFinite(candidateDur) && candidateDur > 0 ? Math.round(candidateDur) : 0;
  const cleanKnown = Number.isFinite(currentKnownDur) && currentKnownDur > 0 ? Math.round(currentKnownDur) : 0;
  const cleanFloor = Number.isFinite(canonicalFloorDur) && canonicalFloorDur > 0 ? Math.round(canonicalFloorDur) : 0;
  const anchor = Math.max(cleanFloor, cleanKnown);

  if (cleanCand <= 0) return anchor;
  if (anchor <= 0) return cleanCand;

  // Never let a truncated/short header or wrong Telegram duration tag shrink a 2m+ title by > 5% (or > 45s)
  if (anchor >= 120 && cleanCand < anchor - Math.max(45, Math.round(anchor * 0.05))) {
    return anchor;
  }
  return cleanCand;
}

/**
 * Determines exact playback mode & quality scaling behavior so:
 * - Selecting 360P/480P/720P without an explicit quality URL forces scaled server transcoding (HLS `.m3u8` with `&quality=360p` etc.)
 * - Selecting 1080P preserves fast `direct` playback if the primary stream is already `direct`-compatible and not already forced into `transcode`.
 * - Selecting an explicit quality URL still honors `remux`/`transcode` fallback or preflight recommendation so MKV/HEVC tiers never stall in raw `direct`.
 * - Selected servers 1..4 route cleanly across HLS, Progressive MP4 Pipe, Safe Software Transcode, and High-Speed Remux/Direct.
 */
export function resolveStreamBuildPlan(input: StreamBuildPlanInput): StreamBuildPlan {
  const trimmed = String(input.rawUrl || '').trim();
  const serverNum = Number(input.selectedServer || 1) || 1;
  const qTier = String(input.selectedQuality || 'Auto').trim().toLowerCase();
  const isExplicitTier = qTier === '1080p' || qTier === '720p' || qTier === '480p' || qTier === '360p';

  const vq = input.videoQualities || {};
  const rawExplicit = isExplicitTier
    ? vq[qTier] || vq[input.selectedQuality] || vq[qTier.toUpperCase()]
    : undefined;
  const trimmedExplicit = pickQualityServerUrl(rawExplicit, serverNum);
  const normRaw = trimmed.replace(/\/+$/, '');
  const normExp = trimmedExplicit.replace(/\/+$/, '');

  const explicitUrl = trimmedExplicit && normExp !== normRaw ? trimmedExplicit : '';

  // True if rawUrl itself IS an explicit lower-tier quality URL while another tier holds a different URL
  const isAlreadyExplicitTierStream =
    Boolean(trimmedExplicit) &&
    normExp === normRaw &&
    Object.entries(vq).some(
      ([k, val]) => k.toLowerCase() !== qTier && pickQualityServerUrl(val) !== trimmedExplicit
    );

  const sourceUrl = String(explicitUrl || trimmed).trim();
  const isTelegram = /t\.me|telegram\.me/i.test(sourceUrl);
  const isDownscaleTier =
    (input.userPickedQuality && (qTier === '360p' || qTier === '480p' || qTier === '720p')) ||
    (qTier === '360p' && input.streamFallbackMode === 'transcode');

  // For user-picked 360p / 480p / 720p with a single source URL (or auto-slow 360p), force server scaled transcode whenever remote backend is available.
  // Auto-detected source height labels (e.g. 720P/480P with userPickedQuality=false) and 1080p keep fast direct playback when compatible.
  const needsScaledTranscode =
    input.canScaleRemote &&
    !explicitUrl &&
    !isAlreadyExplicitTierStream &&
    (isDownscaleTier ||
      (qTier === '1080p' && (input.streamFallbackMode === 'transcode' || (input.userPickedQuality && serverNum === 3))));

  const isIncompatibleNonTgIos =
    input.isIosWeb && !isTelegram && /\.(mkv|avi|flv|wmv|webm)(\?|#|$)/i.test(sourceUrl);

  let effectiveMode: StreamPlaybackMode = explicitUrl
    ? input.streamFallbackMode !== 'direct'
      ? input.streamFallbackMode
      : input.explicitRecommendedMode || 'direct'
    : needsScaledTranscode || isIncompatibleNonTgIos
      ? 'transcode'
      : input.streamFallbackMode;

  // Server 2 on explicit/1080p uses clean remux MP4 compatibility pipe when server pipe is needed or requested
  if (input.userPickedQuality && serverNum === 2 && effectiveMode === 'direct' && isTelegram && input.canScaleRemote) {
    effectiveMode = 'remux';
  }
  // Server 3 acts as safe compatibility transcode fallback when remote backend is available
  if (input.userPickedQuality && serverNum === 3 && input.canScaleRemote && !explicitUrl && isTelegram) {
    effectiveMode = 'transcode';
  }

  const isServerPipe = effectiveMode === 'remux' || effectiveMode === 'transcode';
  const baseRecMode = explicitUrl
    ? input.explicitRecommendedMode || input.recommendedMode
    : input.recommendedMode;
  const isMp4Direct = !baseRecMode || baseRecMode === 'direct';

  // Server 2 routes through progressive MP4 stream pipe (`/api/stream`) while Server 1/3/4 prefer adaptive HLS `.m3u8`
  const preferProgressivePipeForServer2 = input.userPickedQuality && serverNum === 2 && !input.isIosWeb;

  const useHlsPipeline =
    isServerPipe &&
    !preferProgressivePipeForServer2 &&
    (!input.isIosWeb || !isMp4Direct || needsScaledTranscode) &&
    (!input.isNativePlatform || input.canScaleRemote);

  return {
    sourceUrl,
    explicitUrl,
    effectiveMode,
    needsScaledTranscode,
    useHlsPipeline,
    qualityParam: isExplicitTier ? (qTier as '1080p' | '720p' | '480p' | '360p') : '',
    isTelegram,
  };
}
