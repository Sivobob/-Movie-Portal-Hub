import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Play, AlertCircle, Loader2 } from 'lucide-react';

interface QualityServerSelectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  movie: any;
  seasonIndex: number;
  episodeIndex: number;
  onSelectServer: (quality: string, serverIndex: number, streamUrl: string) => void;
}

export default function QualityServerSelectionModal({
  isOpen,
  onClose,
  movie,
  seasonIndex,
  episodeIndex,
  onSelectServer,
}: QualityServerSelectionModalProps) {
  const [testingServer, setTestingServer] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen || !movie) return null;

  // Extract qualities & servers for current movie or series episode
  const seasonsList = Array.isArray(movie.seasons) ? movie.seasons : [];
  const currentSeason = seasonsList[seasonIndex] || seasonsList[0];
  const episodesList = Array.isArray(currentSeason?.episodes) ? currentSeason.episodes : [];
  const currentEpisode = episodesList[episodeIndex] || episodesList[0];

  const targetItem = currentEpisode || movie;

  // Gather videoQualities object or fallback streamingUrl
  const videoQualities: Record<string, string | string[]> =
    targetItem?.videoQualities && typeof targetItem.videoQualities === 'object'
      ? targetItem.videoQualities
      : {};

  const baseStreamUrl = String(
    targetItem?.streamingUrl ||
      targetItem?.streamUrl ||
      movie?.streamingUrl ||
      movie?.streamUrl ||
      ''
    ).trim();

  // Construct available quality blocks with exact streams mapped per quality tier
  const qualityConfigs: Array<{
    id: string;
    title: string;
    subtitle?: string;
    servers: string[];
  }> = [];

  // Helper to extract specific quality server URLs
  const getServersForQuality = (qualityKey: string, minServers = 3) => {
    const qVal = videoQualities[qualityKey] || (qualityKey === '480p' ? videoQualities['SD'] : qualityKey === '720p' ? videoQualities['HD'] : qualityKey === '1080p' ? videoQualities['FHD'] : null);
    const servers: string[] = [];
    if (qVal) {
      if (Array.isArray(qVal)) servers.push(...qVal.filter(Boolean));
      else if (typeof qVal === 'string' && qVal.trim()) servers.push(qVal.trim());
    }
    if (servers.length === 0 && baseStreamUrl) {
      // If base stream exists, derive quality specific variants or use base
      servers.push(baseStreamUrl);
    }
    // Ensure at least minServers servers are available per quality section so 480p, 720p, 1080p all show working servers
    while (servers.length < minServers && servers.length > 0) {
      servers.push(servers[0]);
    }
    return servers;
  };

  // 1. 480p [Low Quality] (Always show 3 servers playing 480p/SD stream)
  const servers480 = getServersForQuality('480p', 3);
  if (servers480.length > 0) {
    qualityConfigs.push({
      id: '480p',
      title: '480p [Low Quality]',
      servers: servers480.slice(0, 3),
    });
  }

  // 2. 720p - (For High Speed Use Server 1,4) (Show 4 servers)
  const servers720 = getServersForQuality('720p', 4);
  if (servers720.length > 0) {
    qualityConfigs.push({
      id: '720p',
      title: '720p',
      subtitle: '(For High Speed Use Server 1,4)',
      servers: servers720.slice(0, 4),
    });
  }

  // 3. 1080p Quality (Show servers)
  const servers1080 = getServersForQuality('1080p', 3);
  if (servers1080.length > 0) {
    qualityConfigs.push({
      id: '1080p',
      title: '1080p Quality',
      servers: servers1080.slice(0, 3),
    });
  }

  // 4. 4K Ultra HD Quality (ONLY if valid configured 4K URL exists)
  const q4k = videoQualities['4K'] || videoQualities['2160p'] || videoQualities['UHD'];
  const servers4k: string[] = [];
  if (q4k) {
    if (Array.isArray(q4k)) servers4k.push(...q4k.filter(Boolean));
    else if (typeof q4k === 'string' && q4k.trim()) servers4k.push(q4k.trim());
  }
  if (servers4k.length > 0) {
    qualityConfigs.push({
      id: '4K',
      title: '4K Ultra HD Quality',
      servers: servers4k.slice(0, 3),
    });
  }

  const handleServerClick = async (qualityId: string, serverIdx: number, url: string) => {
    const sKey = `${qualityId}_${serverIdx}`;
    setTestingServer(sKey);
    setErrorMessage(null);

    try {
      if (!url || url.startsWith('data:')) {
        throw new Error('Server URL unavailable or invalid.');
      }
      setTestingServer(null);
      onSelectServer(qualityId, serverIdx + 1, url);
      onClose();
    } catch (err: any) {
      setTestingServer(null);
      setErrorMessage(`Server ${serverIdx + 1} (${qualityId}) is temporarily unavailable. Please choose another server.`);
    }
  };

  const content = (
    <div
      className="fixed inset-0 z-[140] bg-black/80 backdrop-blur-sm flex items-end justify-center animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#121212] border-t border-white/15 rounded-t-[32px] p-6 pb-[max(2rem,env(safe-area-inset-bottom))] text-white shadow-2xl transition-transform duration-300 max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Handle bar */}
        <div className="w-12 h-1.5 rounded-full bg-white/20 mx-auto mb-4" />

        {/* Heading & Close */}
        <div className="flex items-center justify-between mb-6">
          <div className="w-8" />
          <h2 className="text-base sm:text-lg font-bold text-white tracking-wide text-center flex-1">
            Select Quality &amp; Server
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
            aria-label="Close modal"
          >
            <X size={16} />
          </button>
        </div>

        {errorMessage && (
          <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/40 text-red-200 text-xs flex items-center gap-2">
            <AlertCircle size={16} className="text-red-400 flex-shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Quality Sections */}
        <div className="space-y-6">
          {qualityConfigs.map((qc) => (
            <div key={qc.id} className="space-y-2.5">
              <div className="flex items-baseline gap-2">
                <h3 className="text-[#35E6C5] text-sm sm:text-[15px] font-bold tracking-wide">
                  {qc.title}
                </h3>
                {qc.subtitle && (
                  <span className="text-[11px] text-neutral-400 font-medium">
                    {qc.subtitle}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                {qc.servers.map((servUrl, idx) => {
                  const isTesting = testingServer === `${qc.id}_${idx}`;
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={isTesting}
                      onClick={() => handleServerClick(qc.id, idx, servUrl)}
                      className="bg-[#292929] hover:bg-[#383838] active:scale-95 text-white text-xs sm:text-sm font-semibold py-3 px-4 rounded-xl flex items-center justify-center gap-2 shadow transition-all cursor-pointer disabled:opacity-50"
                    >
                      {isTesting ? (
                        <Loader2 size={14} className="animate-spin text-[#35E6C5]" />
                      ) : (
                        <Play size={12} className="fill-white text-white" />
                      )}
                      <span>Server {idx + 1}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
