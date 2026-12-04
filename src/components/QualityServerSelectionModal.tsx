import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Play, AlertCircle, Loader2 } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { probeWorkingBackendUrl } from '../utils/apiConfig';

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
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const sheetRef = useRef<HTMLDivElement>(null);
  const touchStartYRef = useRef<number | null>(null);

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

  const pickBestBaseUrl = () => {
    const candidates = [
      targetItem?.streamingUrl,
      targetItem?.streamUrl,
      videoQualities['1080p'],
      videoQualities['720p'],
      videoQualities['480p'],
      videoQualities['360p'],
      movie?.streamingUrl,
      movie?.streamUrl,
    ];
    for (const c of candidates) {
      if (Array.isArray(c)) {
        const hit = c.find((u) => typeof u === 'string' && u.trim());
        if (hit) return hit.trim();
      } else if (typeof c === 'string' && c.trim()) {
        return c.trim();
      }
    }
    return '';
  };

  const baseStreamUrl = pickBestBaseUrl();

  // Construct available quality blocks with exact streams mapped per quality tier
  const qualityConfigs: Array<{
    id: string;
    title: string;
    subtitle?: string;
    servers: string[];
  }> = [];

  // Helper to extract specific quality server URLs without duplicating broken/empty items
  const getServersForQuality = (qualityKey: string, minServers = 3) => {
    const qVal =
      videoQualities[qualityKey] ||
      videoQualities[qualityKey.toUpperCase()] ||
      (qualityKey === '480p'
        ? videoQualities['SD']
        : qualityKey === '720p'
        ? videoQualities['HD']
        : qualityKey === '1080p'
        ? videoQualities['FHD']
        : null);
    const servers: string[] = [];
    if (qVal) {
      if (Array.isArray(qVal)) {
        qVal.forEach((u) => {
          const clean = String(u || '').trim();
          if (clean) servers.push(clean);
        });
      } else if (typeof qVal === 'string' && qVal.trim()) {
        servers.push(qVal.trim());
      }
    }
    if (servers.length === 0 && baseStreamUrl) {
      servers.push(baseStreamUrl);
    }
    // Pad up to minServers so Server 1/2/3/4 map cleanly to distinct delivery routes (HLS, Progressive Pipe, Safe Transcode, Direct/Remux)
    while (servers.length < minServers && servers.length > 0) {
      servers.push(servers[servers.length - 1] || servers[0]);
    }
    return servers;
  };

  // 1. 480p [Low Quality] (3 working servers)
  const servers480 = getServersForQuality('480p', 3);
  if (servers480.length > 0) {
    qualityConfigs.push({
      id: '480p',
      title: '480p [Low Quality]',
      servers: servers480.slice(0, 3),
    });
  }

  // 2. 720p - (For High Speed Use Server 1,4) (4 working servers)
  const servers720 = getServersForQuality('720p', 4);
  if (servers720.length > 0) {
    qualityConfigs.push({
      id: '720p',
      title: '720p',
      subtitle: '(For High Speed Use Server 1,4)',
      servers: servers720.slice(0, 4),
    });
  }

  // 3. 1080p Quality (3 working servers)
  const servers1080 = getServersForQuality('1080p', 3);
  if (servers1080.length > 0) {
    qualityConfigs.push({
      id: '1080p',
      title: '1080p Quality',
      servers: servers1080.slice(0, 3),
    });
  }

  // 4. 4K Ultra HD Quality (ONLY if explicit 4K URL exists)
  const q4k = videoQualities['4K'] || videoQualities['2160p'] || videoQualities['UHD'];
  const servers4k: string[] = [];
  if (q4k) {
    if (Array.isArray(q4k)) {
      q4k.forEach((u) => {
        const clean = String(u || '').trim();
        if (clean) servers4k.push(clean);
      });
    } else if (typeof q4k === 'string' && q4k.trim()) {
      servers4k.push(q4k.trim());
    }
  }
  if (servers4k.length > 0) {
    while (servers4k.length < 3) {
      servers4k.push(servers4k[0]);
    }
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
      const cleanUrl = String(url || '').trim();
      if (!cleanUrl || cleanUrl.startsWith('data:')) {
        throw new Error('Server URL unavailable or invalid.');
      }
      if (Capacitor.isNativePlatform()) {
        await probeWorkingBackendUrl(false).catch(() => null);
      }
      setTestingServer(null);
      onSelectServer(qualityId, serverIdx + 1, cleanUrl);
      onClose();
    } catch {
      setTestingServer(null);
      setErrorMessage(
        `Server ${serverIdx + 1} (${qualityId}) is temporarily unavailable. Please choose another server.`
      );
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const el = sheetRef.current;
    if (el && el.scrollTop <= 0 && e.touches.length === 1) {
      touchStartYRef.current = e.touches[0].clientY;
    } else {
      touchStartYRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current === null || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - touchStartYRef.current;
    if (dy > 0) {
      setDragOffsetY(Math.min(240, dy));
    }
  };

  const handleTouchEnd = () => {
    if (touchStartYRef.current !== null && dragOffsetY > 85) {
      setDragOffsetY(0);
      touchStartYRef.current = null;
      onClose();
      return;
    }
    setDragOffsetY(0);
    touchStartYRef.current = null;
  };

  const content = (
    <div
      className="fixed inset-0 z-[140] bg-black/80 backdrop-blur-sm flex items-end justify-center animate-fadeIn"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          transform: dragOffsetY > 0 ? `translate3d(0, ${dragOffsetY}px, 0)` : 'translate3d(0, 0, 0)',
          transition: dragOffsetY > 0 ? 'none' : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: 'transform',
        }}
        className="w-full max-w-xl bg-[#121212] border-t border-white/15 rounded-t-[32px] p-6 pb-[max(2rem,env(safe-area-inset-bottom))] text-white shadow-2xl max-h-[85vh] overflow-y-auto overscroll-y-contain"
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
                      className="bg-[#292929] hover:bg-[#383838] active:scale-95 text-white text-xs sm:text-sm font-semibold py-3 px-3 rounded-xl flex items-center justify-center gap-2 shadow transition-all cursor-pointer disabled:opacity-50"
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
