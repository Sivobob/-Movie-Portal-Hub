import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  X,
  KeyRound,
  LogOut,
  Download,
  Smartphone,
  Search,
  Bell,
  Share,
  PlusSquare,
  Copy,
  Check,
  ExternalLink,
  Settings,
  Film,
  Sparkles,
} from 'lucide-react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { useMovies } from '../context/MoviesContext';
import PosterImage from './PosterImage';
import { getTimestampMs } from '../services/movieStorage';
import {
  isNativeAndroid,
  isInstalledPhoneApp,
  isIOSDevice,
  isIOSThirdPartyOrInApp,
  getIOSVersionNumber,
  downloadOfficialApk,
  downloadIOSProfile,
  OFFICIAL_APK_DOWNLOAD_URL,
  getIOSProfileDownloadUrl,
} from '../utils/platform';
import { CURRENT_VERSION_NAME } from '../services/appUpdateConfig';

const SEEN_HEADER_NOTIFS_KEY = 'mp_header_seen_notif_ids_v1';

interface NotificationEntry {
  id: string;
  movieId: string;
  title: string;
  releaseYear?: string | number;
  category?: string;
  qualityBadge?: string;
  language?: string;
  posterUrl?: string;
  backdropUrl?: string;
  createdAtMs: number;
  subtitle?: string;
}

function readSeenNotifIds(): string[] {
  try {
    const raw = localStorage.getItem(SEEN_HEADER_NOTIFS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function writeSeenNotifIds(ids: string[]): void {
  try {
    localStorage.setItem(SEEN_HEADER_NOTIFS_KEY, JSON.stringify(ids.slice(-150)));
  } catch {}
}

export default function Header() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { movies } = useMovies();

  const isAndroid = isNativeAndroid();
  const isIOS = isIOSDevice();
  const isIOSNonSafari = isIOSThirdPartyOrInApp();
  const iosVersion = getIOSVersionNumber();

  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showNotifSheet, setShowNotifSheet] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const [showIOSInstallModal, setShowIOSInstallModal] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [showPasswordText, setShowPasswordText] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [isSuccessUnlocked, setIsSuccessUnlocked] = useState(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [announcementItems, setAnnouncementItems] = useState<NotificationEntry[]>([]);
  const [seenIds, setSeenIds] = useState<string[]>(() => readSeenNotifIds());

  const isUnlockedSession =
    typeof window !== 'undefined' &&
    localStorage.getItem('admin_unlocked_session') === '20180020511';

  useEffect(() => {
    const qMirror = doc(db, 'admins', 'latest_release_notification');
    const unsub = onSnapshot(
      qMirror,
      { includeMetadataChanges: false },
      (snap) => {
        if (!snap.exists()) return;
        const d: any = snap.data() || {};
        const parsedList: NotificationEntry[] = [];
        try {
          const parsed = JSON.parse(String(d.itemsJson || '[]'));
          if (Array.isArray(parsed)) {
            for (const entry of parsed) {
              if (!entry || (!entry.id && !entry.movieId)) continue;
              const id = String(entry.id || entry.movieId);
              parsedList.push({
                id,
                movieId: String(entry.movieId || entry.id || ''),
                title: String(entry.title || 'New Release'),
                releaseYear: entry.releaseYear,
                category: entry.category,
                qualityBadge: entry.qualityBadge,
                language: entry.language,
                posterUrl: entry.posterUrl,
                backdropUrl: entry.backdropUrl,
                createdAtMs: getTimestampMs(entry.createdAtMs || entry.createdAt) || Date.now(),
                subtitle: String(entry.message || entry.genre || 'Just added to Movie Portal'),
              });
            }
          }
        } catch {}

        if (parsedList.length === 0 && d.latestId) {
          parsedList.push({
            id: String(d.latestId),
            movieId: String(d.movieId || d.latestId),
            title: String(d.title || 'New Release'),
            releaseYear: d.releaseYear,
            category: d.category,
            qualityBadge: d.qualityBadge,
            language: d.language,
            posterUrl: d.posterUrl,
            backdropUrl: d.backdropUrl,
            createdAtMs: Number(d.createdAtMs) || Date.now(),
            subtitle: String(d.message || 'Available to stream now'),
          });
        }

        parsedList.sort((a, b) => b.createdAtMs - a.createdAtMs);
        setAnnouncementItems(parsedList.slice(0, 15));
      },
      () => {}
    );
    return () => unsub();
  }, []);

  const notifications = useMemo<NotificationEntry[]>(() => {
    if (announcementItems.length > 0) {
      return announcementItems;
    }
    return [...movies]
      .filter((m) => m && m.published !== false)
      .sort((a, b) => {
        const aTime = Math.max(
          getTimestampMs(a.telegramDateMs) || 0,
          getTimestampMs(a.createdAt) || 0,
          getTimestampMs(a.updatedAt) || 0
        );
        const bTime = Math.max(
          getTimestampMs(b.telegramDateMs) || 0,
          getTimestampMs(b.createdAt) || 0,
          getTimestampMs(b.updatedAt) || 0
        );
        return bTime - aTime;
      })
      .slice(0, 8)
      .map((m) => ({
        id: `catalog_${m.id}`,
        movieId: m.id,
        title: m.title,
        releaseYear: m.releaseYear,
        category: m.displayCategory || m.originalCategory,
        qualityBadge: m.qualityBadge,
        language: m.language,
        posterUrl: m.posterUrl,
        backdropUrl: m.backdropUrl,
        createdAtMs:
          Math.max(
            getTimestampMs(m.telegramDateMs) || 0,
            getTimestampMs(m.createdAt) || 0,
            getTimestampMs(m.updatedAt) || 0
          ) || Date.now(),
        subtitle: m.genre || m.displayCategory || 'Available to watch now',
      }));
  }, [announcementItems, movies]);

  const unreadCount = useMemo(() => {
    const seenSet = new Set(seenIds);
    return notifications.filter((item) => !seenSet.has(item.id)).length;
  }, [notifications, seenIds]);

  const markAllNotificationsRead = () => {
    if (notifications.length === 0) return;
    const merged = Array.from(new Set([...seenIds, ...notifications.map((n) => n.id)]));
    writeSeenNotifIds(merged);
    setSeenIds(merged);
  };

  const handleOpenNotifications = () => {
    setShowNotifSheet(true);
  };

  const handleNotificationItemClick = (item: NotificationEntry) => {
    const merged = Array.from(new Set([...seenIds, item.id]));
    writeSeenNotifIds(merged);
    setSeenIds(merged);
    setShowNotifSheet(false);

    const targetId = item.movieId || item.id.replace(/^catalog_/, '');
    if (targetId) {
      try {
        sessionStorage.setItem('mp_pending_open_movie_id', targetId);
      } catch {}
      if (location.pathname !== '/') {
        navigate('/');
      }
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('movie_portal_open_movie', { detail: targetId }));
      }, 60);
    }
  };

  const handleSettingsClick = () => {
    setPasswordError('');
    setAdminPassword('');
    setShowSettingsModal(true);
  };

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');

    if (adminPassword.trim() === '20180020511') {
      localStorage.setItem('admin_unlocked_session', '20180020511');
      setIsSuccessUnlocked(true);
      setTimeout(() => {
        setShowSettingsModal(false);
        setIsSuccessUnlocked(false);
        setAdminPassword('');
        navigate('/admin');
      }, 350);
    } else {
      setPasswordError('Invalid admin password. Please try again.');
    }
  };

  const handleLockAdminSession = () => {
    localStorage.removeItem('admin_unlocked_session');
    setShowSettingsModal(false);
    navigate('/');
  };

  const [isInstalled, setIsInstalled] = useState(() => isInstalledPhoneApp());
  useEffect(() => {
    setIsInstalled(isInstalledPhoneApp());
  }, []);

  const [showTopHeader, setShowTopHeader] = useState(true);
  const hideTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!isAndroid) return;
    const rootEl = document.getElementById('root');
    const handleScroll = () => {
      setShowTopHeader(true);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      hideTimerRef.current = setTimeout(() => {
        const scrollTop =
          window.scrollY || document.documentElement.scrollTop || (rootEl ? rootEl.scrollTop : 0);
        if (scrollTop > 70) {
          setShowTopHeader(false);
        }
      }, 3500);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    rootEl?.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      rootEl?.removeEventListener('scroll', handleScroll);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [isAndroid]);

  const startLogoLongPress = () => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      handleSettingsClick();
    }, 650);
  };

  const cancelLogoLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const displayTitle = user?.displayName || user?.email?.split('@')[0] || 'User';
  const avatarInitial = displayTitle.charAt(0).toUpperCase();

  const settingsModal = showSettingsModal ? (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={() => setShowSettingsModal(false)}
    >
      <div
        className="bg-[#12101b] border border-purple-500/25 rounded-3xl max-w-sm w-full p-5 sm:p-6 shadow-2xl relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setShowSettingsModal(false)}
          className="absolute top-4 right-4 text-neutral-400 hover:text-white p-1.5 rounded-full bg-white/10 hover:bg-white/15 transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X size={16} />
        </button>

        <div className="flex items-center gap-3 mb-5 pr-8">
          <div className="w-11 h-11 rounded-2xl bg-purple-500/15 border border-purple-500/35 flex items-center justify-center text-purple-400 shadow-md flex-shrink-0">
            <KeyRound size={22} />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-black text-white uppercase tracking-tight">App Settings</h3>
            <p className="text-[11px] text-neutral-400 truncate">Admin Panel Access</p>
          </div>
        </div>

        {isUnlockedSession ? (
          <div className="space-y-4">
            <div className="p-3 bg-black/50 border border-emerald-500/30 rounded-2xl flex items-center gap-2.5 text-xs text-emerald-400 font-medium">
              <ShieldCheck size={18} className="text-emerald-400 flex-shrink-0" />
              <span>Admin mode is currently active.</span>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setShowSettingsModal(false);
                  navigate('/admin');
                }}
                className="w-full bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-500 hover:to-purple-500 text-white font-bold text-xs py-3 px-4 rounded-xl shadow-lg shadow-purple-600/25 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95 uppercase tracking-wider"
              >
                <ShieldCheck size={16} />
                <span>Open Admin Dashboard</span>
              </button>

              <button
                type="button"
                onClick={handleLockAdminSession}
                className="w-full bg-white/10 hover:bg-white/15 text-red-400 font-bold text-xs py-2.5 px-4 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut size={14} />
                <span>Lock / Exit Admin Session</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <p className="text-xs text-neutral-300 leading-relaxed">
              Enter the administrator password to access movie management, uploads, and edit settings:
            </p>

            <div>
              <label className="block text-[11px] font-bold text-neutral-400 uppercase tracking-wider mb-1.5">
                Admin Password
              </label>
              <div className="relative">
                <input
                  type={showPasswordText ? 'text' : 'password'}
                  value={adminPassword}
                  onChange={(e) => {
                    setAdminPassword(e.target.value);
                    setPasswordError('');
                  }}
                  placeholder="Enter password..."
                  autoFocus
                  className="w-full bg-black/60 border border-white/15 focus:border-purple-500 rounded-xl px-3.5 py-3 pr-10 text-xs text-white placeholder-neutral-500 focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswordText(!showPasswordText)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white p-1"
                  tabIndex={-1}
                >
                  {showPasswordText ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {passwordError && (
                <p className="mt-1.5 text-[11px] text-red-400 font-semibold">{passwordError}</p>
              )}
              {isSuccessUnlocked && (
                <p className="mt-1.5 text-[11px] text-emerald-400 font-semibold">
                  Password verified! Unlocking admin...
                </p>
              )}
            </div>

            <button
              type="submit"
              className="w-full bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-500 hover:to-purple-500 text-white font-bold text-xs py-3 px-4 rounded-xl shadow-lg shadow-purple-600/25 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95 uppercase tracking-wider"
            >
              <Lock size={15} />
              <span>Unlock Admin Panel</span>
            </button>
          </form>
        )}
      </div>
    </div>
  ) : null;

  if (
    location.pathname === '/downloads' ||
    location.pathname === '/me' ||
    location.pathname === '/settings' ||
    location.pathname === '/search' ||
    location.pathname === '/admin'
  ) {
    return <>{!isInstalled && settingsModal}</>;
  }

  return (
    <>
      <header
        className={`sticky top-0 left-0 right-0 z-40 w-full bg-[#06060b]/95 backdrop-blur-xl border-b border-white/[0.06] transition-all duration-300 ${
          isAndroid && !showTopHeader
            ? '-translate-y-full opacity-0 pointer-events-none'
            : 'translate-y-0 opacity-100'
        }`}
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 px-3.5 sm:px-6 py-2.5 pt-[max(0.65rem,env(safe-area-inset-top))]">
          {/* Brand Logo: Purple Rounded Play Icon + Movie Portal + Tagline */}
          <button
            type="button"
            onClick={() => navigate('/')}
            onDoubleClick={handleSettingsClick}
            onTouchStart={startLogoLongPress}
            onTouchEnd={cancelLogoLongPress}
            onTouchCancel={cancelLogoLongPress}
            className="flex items-center gap-2.5 sm:gap-3 min-w-0 cursor-pointer active:scale-[0.98] transition-transform text-left"
            aria-label="Movie Portal Home"
          >
            <div className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center flex-shrink-0 drop-shadow-[0_4px_14px_rgba(147,51,234,0.55)]">
              <svg viewBox="0 0 40 40" className="w-full h-full" fill="none" aria-hidden="true">
                <defs>
                  <linearGradient id="mpLogoGrad" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#c084fc" />
                    <stop offset="50%" stopColor="#9333ea" />
                    <stop offset="100%" stopColor="#6d28d9" />
                  </linearGradient>
                </defs>
                <path
                  d="M11.2 6.8C8.9 5.4 6 7.1 6 9.8V30.2C6 32.9 8.9 34.6 11.2 33.2L31.4 21.6C33.8 20.2 33.8 16.8 31.4 15.4L11.2 6.8Z"
                  fill="url(#mpLogoGrad)"
                />
              </svg>
            </div>

            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5 leading-none">
                <span className="text-[20px] sm:text-[23px] font-extrabold tracking-tight text-white">
                  Movie
                </span>
                <span className="text-[20px] sm:text-[23px] font-extrabold tracking-tight text-[#a855f7]">
                  Portal
                </span>
              </div>
              <p className="text-[10px] sm:text-[11px] font-medium text-neutral-400 tracking-wide mt-0.5 truncate">
                Watch • Enjoy • Anytime
              </p>
            </div>
          </button>

          {/* Right Header Controls: Search + Notifications + Circular Profile Avatar */}
          <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => navigate('/search')}
              aria-label="Search movies and series"
              className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
            >
              <Search size={22} className="stroke-[2.1]" />
            </button>

            <button
              type="button"
              onClick={handleOpenNotifications}
              aria-label="Notifications"
              className="relative w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
            >
              <Bell size={22} className="stroke-[2.1]" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-extrabold flex items-center justify-center leading-none ring-2 ring-[#06060b] tabular-nums">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => navigate('/me')}
              aria-label="User profile"
              className="ml-0.5 w-10 h-10 rounded-full p-[2px] bg-gradient-to-tr from-[#7c3aed] to-[#c084fc] hover:scale-105 active:scale-95 transition-transform cursor-pointer flex-shrink-0 shadow-md shadow-purple-900/40"
            >
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={displayTitle}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-cover bg-[#13101d]"
                />
              ) : (
                <div className="w-full h-full rounded-full bg-[#161224] flex items-center justify-center text-sm font-bold text-purple-300">
                  {avatarInitial}
                </div>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Notifications Sheet */}
      {showNotifSheet && (
        <div
          className="fixed inset-0 z-[90] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowNotifSheet(false)}
        >
          <div
            className="w-full max-w-md bg-[#110e1a] border border-purple-500/25 rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 text-white shadow-2xl max-h-[82dvh] flex flex-col pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-500/35 flex items-center justify-center text-purple-400">
                  <Bell size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white leading-tight">Notifications</h3>
                  <p className="text-[11px] text-neutral-400">
                    {unreadCount > 0 ? `${unreadCount} new release updates` : 'Latest releases on Movie Portal'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllNotificationsRead}
                    className="px-2.5 py-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 text-purple-300 text-[11px] font-semibold cursor-pointer"
                  >
                    Mark read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowNotifSheet(false)}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-neutral-300 cursor-pointer"
                  aria-label="Close notifications"
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto py-3 space-y-2.5">
              {notifications.length === 0 ? (
                <div className="py-12 text-center text-neutral-400">
                  <Sparkles size={28} className="mx-auto mb-2 text-purple-400/50" />
                  <p className="text-sm font-medium">No notifications yet</p>
                  <p className="text-xs text-neutral-500 mt-1">
                    New movies and web series uploads will appear here.
                  </p>
                </div>
              ) : (
                notifications.map((item) => {
                  const isUnread = !seenIds.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNotificationItemClick(item)}
                      className={`w-full p-2.5 rounded-2xl border flex items-center gap-3 text-left transition-colors cursor-pointer ${
                        isUnread
                          ? 'bg-purple-500/10 border-purple-500/35 hover:bg-purple-500/15'
                          : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="w-12 h-16 rounded-xl overflow-hidden bg-black flex-shrink-0 border border-white/10">
                        {item.posterUrl ? (
                          <PosterImage
                            posterUrl={item.posterUrl}
                            backdropUrl={item.backdropUrl}
                            title={item.title}
                            width={240}
                            alt={item.title}
                            compactFallback
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-neutral-500">
                            <Film size={18} />
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-sm font-bold text-white truncate">{item.title}</p>
                          {isUnread && (
                            <span className="w-2 h-2 rounded-full bg-purple-400 flex-shrink-0" />
                          )}
                        </div>
                        <p className="text-xs text-neutral-400 truncate mt-0.5">
                          {[item.releaseYear, item.qualityBadge, item.language]
                            .filter((x) => x && String(x).toUpperCase() !== 'NONE')
                            .join(' • ') || item.category || 'New Release'}
                        </p>
                        {item.subtitle && (
                          <p className="text-[11px] text-purple-300/90 truncate mt-0.5">
                            {item.subtitle}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="pt-3 border-t border-white/[0.08] flex items-center gap-2">
              {!isInstalled && (
                isIOS ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNotifSheet(false);
                      setShowIOSInstallModal(true);
                    }}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Download size={14} />
                    <span>Get iPhone App</span>
                  </button>
                ) : (
                  <a
                    href={OFFICIAL_APK_DOWNLOAD_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      downloadOfficialApk(e);
                      setShowNotifSheet(false);
                      setShowInstallGuide(true);
                    }}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 no-underline cursor-pointer"
                  >
                    <Download size={14} />
                    <span>Get Android App (v{CURRENT_VERSION_NAME})</span>
                  </a>
                )
              )}

              <button
                type="button"
                onClick={() => {
                  setShowNotifSheet(false);
                  navigate('/settings');
                }}
                className="py-2.5 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-neutral-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Settings size={14} />
                <span>Preferences</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {settingsModal}

      {showInstallGuide && !isInstalled && !isIOS && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowInstallGuide(false)}
        >
          <div
            className="w-full max-w-sm bg-[#12101b] border border-purple-500/40 rounded-2xl p-5 text-white shadow-2xl space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone size={18} className="text-purple-400" />
                <h3 className="font-black text-sm uppercase tracking-wide text-purple-300">
                  APK Downloading...
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowInstallGuide(false)}
                className="p-1 text-neutral-400 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-neutral-300 leading-relaxed">
              If your phone shows an <strong className="text-red-400">&quot;Invalid Package&quot;</strong> or parse error when installing the APK, you can install the app instantly without APKs:
            </p>
            <ul className="text-xs text-neutral-300 space-y-2 bg-black/50 border border-white/10 rounded-xl p-3">
              <li>
                <strong className="text-purple-300">Instant Web/PWA Install:</strong> Tap your browser menu (<span className="text-white font-semibold">⋮</span>) and select <span className="text-white font-semibold">&quot;Install App&quot;</span> or <span className="text-white font-semibold">&quot;Add to Home Screen&quot;</span>.
              </li>
              <li>
                <strong className="text-purple-300">Alternative (Xiaomi/Redmi):</strong> If using APK, tap Settings, tick <span className="text-white font-semibold">&quot;I&apos;m aware of possible risks&quot;</span>, wait 10s, and tap OK.
              </li>
            </ul>
            <button
              type="button"
              onClick={() => setShowInstallGuide(false)}
              className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs py-2.5 rounded-xl uppercase tracking-wider cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}

      {showIOSInstallModal && !isInstalled && (
        <div
          className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowIOSInstallModal(false)}
        >
          <div
            className="w-full max-w-md bg-[#12101b] border border-purple-500/40 rounded-t-3xl sm:rounded-3xl p-5 text-white shadow-2xl space-y-4 max-h-[88dvh] overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/apple-touch-icon.png"
                  alt="Movie Portal"
                  className="w-12 h-12 rounded-2xl object-contain border border-white/15 bg-black flex-shrink-0 shadow-md"
                />
                <div className="min-w-0">
                  <h3 className="font-black text-base tracking-tight text-white">
                    Download Movie Portal for iPhone
                  </h3>
                  <p className="text-[11px] text-neutral-400">
                    Works on all iPhones &amp; all iOS versions (iOS 12 &ndash; iOS 18+)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSInstallModal(false)}
                className="p-1.5 rounded-full bg-white/10 text-neutral-400 hover:text-white cursor-pointer flex-shrink-0"
                aria-label="Close"
              >
                <X size={17} />
              </button>
            </div>

            {isIOSNonSafari && (
              <div className="bg-purple-500/10 border border-purple-400/30 rounded-2xl p-3 space-y-2">
                <p className="text-xs text-purple-100 leading-relaxed">
                  For direct iPhone app installation, open this link in <strong className="text-white">Safari</strong> (or use <strong className="text-white">Share &rarr; Add to Home Screen</strong> on iOS 16.4+).
                </p>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      navigator.clipboard.writeText(window.location.origin);
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 2500);
                    } catch {}
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedLink ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} className="text-purple-400" />}
                  <span>{copiedLink ? 'Link Copied! Paste in Safari' : 'Copy Movie Portal Link for Safari'}</span>
                </button>
              </div>
            )}

            <div className="bg-black/40 border border-white/10 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-purple-300">
                  Method 1: Direct iPhone Download
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-purple-500/20 text-purple-300">
                  Safari
                </span>
              </div>
              <div className="flex gap-2">
                <a
                  href={getIOSProfileDownloadUrl()}
                  onClick={(e) => downloadIOSProfile(e)}
                  className="flex-1 bg-purple-600 hover:bg-purple-500 active:scale-95 text-white font-bold text-xs py-3 px-4 rounded-xl flex items-center justify-center gap-2 uppercase tracking-wider shadow-lg shadow-purple-600/25 no-underline cursor-pointer"
                >
                  <Download size={15} className="stroke-[2.5]" />
                  <span>Download iPhone App</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      const fullUrl = window.location.origin + getIOSProfileDownloadUrl();
                      navigator.clipboard.writeText(fullUrl);
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 2500);
                    } catch {}
                  }}
                  className="px-3.5 py-3 rounded-xl bg-white/10 hover:bg-white/15 text-purple-300 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                  title="Copy Direct Profile Link"
                >
                  {copiedLink ? <Check size={16} className="text-emerald-400" /> : <Copy size={16} />}
                </button>
              </div>
              <ol className="text-[11px] text-neutral-300 space-y-1 pl-1 leading-relaxed">
                <li>
                  1. Tap <strong className="text-white">Allow</strong> when iPhone asks to download the profile.
                </li>
                <li>
                  2. Open iPhone <strong className="text-white">Settings</strong> &rarr; tap <strong className="text-white">Profile Downloaded</strong> (or <span className="text-white font-semibold">General &rarr; {iosVersion && iosVersion < 15 ? 'Profile' : 'VPN & Device Management'}</span>) &rarr; tap <strong className="text-white">Install</strong>.
                </li>
              </ol>
            </div>

            <div className="bg-black/40 border border-white/10 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-emerald-400">
                  Method 2: Instant 1-Tap Setup
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
                  All iOS
                </span>
              </div>
              <div className="space-y-2 text-xs text-neutral-300">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center text-sky-400 flex-shrink-0">
                    <Share size={15} />
                  </div>
                  <p>
                    1. Tap the <strong className="text-white">Share</strong> icon at the bottom (or top) of Safari.
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center text-emerald-400 flex-shrink-0">
                    <PlusSquare size={15} />
                  </div>
                  <p>
                    2. Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center text-purple-400 flex-shrink-0">
                    <ExternalLink size={15} />
                  </div>
                  <p>
                    3. Tap <strong className="text-white">Add</strong> &mdash; launch <strong className="text-white">Movie Portal</strong> fullscreen from your Home Screen!
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowIOSInstallModal(false)}
              className="w-full bg-white/10 hover:bg-white/15 text-white font-bold text-xs py-2.5 rounded-xl uppercase tracking-wider cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}
