import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { ArrowLeft, ExternalLink, Loader2, X } from 'lucide-react';
import { buildApiUrl, getRemoteTranscodeBackendUrl } from '../utils/apiConfig';

export interface CastMemberItem {
  name: string;
  character?: string;
  photoUrl?: string;
}

export interface CrewMemberItem {
  name: string;
  role: string;
  photoUrl?: string;
}

export interface PersonBioDetails {
  name: string;
  photoUrl: string;
  summary: string;
  description: string;
  wikiUrl?: string;
}

const ALLOWED_PROXY_HOST_RE = /^https?:\/\/([^/]*\.)?(media-amazon\.com|media-imdb\.com|images-amazon\.com|wikimedia\.org|image\.tmdb\.org|images\.unsplash\.com|static\.toiimg\.com|mzstatic\.com|tvmaze\.com|myanimelist\.net)\//i;

export function PersonAvatar({
  name,
  photoUrl,
  className = 'w-full h-full',
}: {
  name: string;
  photoUrl?: string;
  className?: string;
}) {
  const candidates = useMemo(() => {
    const list: string[] = [];
    const raw = String(photoUrl || '').trim();
    if (raw) {
      list.push(raw);
      const isNative = Capacitor.isNativePlatform();
      const remoteBackend = isNative ? getRemoteTranscodeBackendUrl() : '';
      if (ALLOWED_PROXY_HOST_RE.test(raw) && (!isNative || remoteBackend)) {
        const proxyPath = `/api/metadata/poster-proxy?url=${encodeURIComponent(raw)}`;
        list.push(isNative && remoteBackend ? `${remoteBackend}${proxyPath}` : buildApiUrl(proxyPath));
      }
    }
    return list;
  }, [photoUrl]);

  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(0);
  }, [photoUrl]);

  const activeSrc = idx < candidates.length ? candidates[idx] : '';

  if (!activeSrc) {
    return (
      <div
        className={`${className} bg-[#181818] flex items-end justify-center overflow-hidden select-none`}
        aria-label={name}
      >
        <svg viewBox="0 0 100 100" className="w-[78%] h-[78%] text-[#363636]" fill="currentColor">
          <circle cx="50" cy="36" r="20" />
          <path d="M14 96 C14 70 30 58 50 58 C70 58 86 70 86 96 Z" />
        </svg>
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={name}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className={`${className} object-cover object-top`}
      onError={() => setIdx((prev) => prev + 1)}
    />
  );
}

export function PersonDetailsModal({
  person,
  onClose,
}: {
  person: { name: string; subtitle?: string; photoUrl?: string } | null;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [details, setDetails] = useState<PersonBioDetails | null>(null);

  useEffect(() => {
    if (!person?.name) {
      setDetails(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setDetails(null);

    const endpoint = buildApiUrl(`/api/metadata/person?name=${encodeURIComponent(person.name)}`);
    fetch(endpoint)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json?.status === 'ok' && json?.data) {
          setDetails(json.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [person?.name]);

  if (!person) return null;

  const displayPhoto = details?.photoUrl || person.photoUrl || '';

  const content = (
    <div
      className="fixed inset-0 z-[125] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#121214] border-t sm:border border-white/15 rounded-t-[28px] sm:rounded-[24px] p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-white shadow-2xl max-h-[82dvh] flex flex-col"
      >
        <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-4 sm:hidden" />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-16 h-16 rounded-full overflow-hidden flex-shrink-0 border border-white/15 bg-[#181818]">
              <PersonAvatar name={person.name} photoUrl={displayPhoto} />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg font-bold text-white leading-tight truncate">{person.name}</h3>
              {person.subtitle && (
                <p className="text-xs font-medium text-neutral-300 mt-0.5 truncate">
                  {person.subtitle}
                </p>
              )}
              {details?.description && (
                <p className="text-[11px] text-neutral-400 mt-0.5 line-clamp-1">
                  {details.description}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white flex-shrink-0 cursor-pointer"
            aria-label="Close person details"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-4 overflow-y-auto flex-1 pr-1">
          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-neutral-400">
              <Loader2 size={16} className="animate-spin" />
              <span>Loading biography...</span>
            </div>
          ) : details?.summary ? (
            <div className="space-y-3">
              <p className="text-[13px] sm:text-sm text-neutral-200 leading-relaxed">
                {details.summary}
              </p>
              {details.wikiUrl && (
                <a
                  href={details.wikiUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/80 hover:text-white underline underline-offset-4"
                >
                  <span>Read full profile</span>
                  <ExternalLink size={12} />
                </a>
              )}
            </div>
          ) : (
            <p className="text-xs text-neutral-400 py-4">
              {person.subtitle
                ? `Credited as ${person.subtitle}.`
                : 'Additional biography details are not available for this person.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}

interface CastCrewPageProps {
  isOpen: boolean;
  onClose: () => void;
  movieTitle: string;
  cast: CastMemberItem[];
  crew: CrewMemberItem[];
  initialTab?: 'cast' | 'crew';
}

export default function CastCrewPage({
  isOpen,
  onClose,
  movieTitle,
  cast,
  crew,
  initialTab = 'cast',
}: CastCrewPageProps) {
  const [activeTab, setActiveTab] = useState<'cast' | 'crew'>(initialTab);
  const [selectedPerson, setSelectedPerson] = useState<{
    name: string;
    subtitle?: string;
    photoUrl?: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(cast.length === 0 && crew.length > 0 ? 'crew' : initialTab);
      setSelectedPerson(null);
    }
  }, [isOpen, initialTab, cast.length, crew.length]);

  if (!isOpen) return null;

  const activeList = activeTab === 'cast' ? cast : crew;

  const pageContent = (
    <div className="fixed inset-0 z-[105] bg-black text-white flex flex-col select-none animate-in fade-in duration-150">
      {/* Top Bar */}
      <div className="pt-[max(0.75rem,env(safe-area-inset-top))] px-3 sm:px-5 pb-3 flex items-center justify-between bg-black sticky top-0 z-20">
        <button
          type="button"
          onClick={onClose}
          className="w-10 h-10 -ml-1 rounded-full hover:bg-white/10 active:scale-90 flex items-center justify-center text-white transition-all cursor-pointer flex-shrink-0"
          aria-label="Back to movie details"
        >
          <ArrowLeft size={22} />
        </button>

        <h1 className="text-[15px] sm:text-base font-bold text-white truncate px-3 text-center flex-1">
          {movieTitle}
        </h1>

        <div className="w-10 flex-shrink-0" />
      </div>

      {/* Tabs: Cast (N) | Crew (M) */}
      <div className="px-4 sm:px-6 pt-1 pb-4 flex items-center gap-3 bg-black">
        <button
          type="button"
          onClick={() => setActiveTab('cast')}
          className={`px-4 py-1.5 rounded-full text-[13px] sm:text-sm transition-all cursor-pointer ${
            activeTab === 'cast'
              ? 'border border-white/45 bg-white/[0.05] text-white font-semibold'
              : 'border border-transparent text-neutral-300 hover:text-white font-medium'
          }`}
        >
          Cast ({cast.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('crew')}
          className={`px-4 py-1.5 rounded-full text-[13px] sm:text-sm transition-all cursor-pointer ${
            activeTab === 'crew'
              ? 'border border-white/45 bg-white/[0.05] text-white font-semibold'
              : 'border border-transparent text-neutral-300 hover:text-white font-medium'
          }`}
        >
          Crew ({crew.length})
        </button>
      </div>

      {/* Scrollable 3-Column Grid */}
      <div className="flex-1 overflow-y-auto overscroll-y-contain touch-pan-y px-3 sm:px-6 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto">
          {activeList.length === 0 ? (
            <div className="py-20 text-center text-sm text-neutral-400">
              No {activeTab} information available for this title yet.
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-x-3 sm:gap-x-5 gap-y-6">
              {activeList.map((item, index) => {
                const subText =
                  activeTab === 'cast'
                    ? (item as CastMemberItem).character || ''
                    : (item as CrewMemberItem).role || '';

                return (
                  <button
                    key={`${activeTab}-${item.name}-${index}`}
                    type="button"
                    onClick={() =>
                      setSelectedPerson({
                        name: item.name,
                        subtitle: subText,
                        photoUrl: item.photoUrl,
                      })
                    }
                    className="flex flex-col items-center text-center group cursor-pointer focus:outline-none"
                  >
                    <div className="w-full aspect-square rounded-full overflow-hidden bg-[#181818] border border-white/[0.06] group-hover:border-white/30 transition-all shadow-md">
                      <PersonAvatar
                        name={item.name}
                        photoUrl={item.photoUrl}
                        className="w-full h-full group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <p className="mt-2 text-[12px] sm:text-[13px] font-semibold text-white leading-snug line-clamp-2 px-0.5">
                      {item.name}
                    </p>
                    {subText && (
                      <p className="mt-0.5 text-[11px] text-neutral-400 leading-snug line-clamp-2 px-0.5">
                        {subText}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <PersonDetailsModal
        person={selectedPerson}
        onClose={() => setSelectedPerson(null)}
      />
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(pageContent, document.body) : pageContent;
}
