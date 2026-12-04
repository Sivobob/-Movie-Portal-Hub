import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  X,
  KeyRound,
  LogOut,
  Search,
} from 'lucide-react';
import { isNativeAndroid, isInstalledPhoneApp } from '../utils/platform';
import { useAuth } from '../context/AuthContext';
import {
  hasAdminAccess,
  unlockAdminWithPasscode,
  clearStoredAdminSessionToken,
} from '../utils/adminSession';

export default function Header() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAdmin } = useAuth();

  const isAndroid = isNativeAndroid();

  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [showPasswordText, setShowPasswordText] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [isSuccessUnlocked, setIsSuccessUnlocked] = useState(false);
  const [verifyingPasscode, setVerifyingPasscode] = useState(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isUnlockedSession = hasAdminAccess(isAdmin);

  const handleSettingsClick = () => {
    setPasswordError('');
    setAdminPassword('');
    setShowSettingsModal(true);
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifyingPasscode) return;
    setPasswordError('');
    setVerifyingPasscode(true);

    const result = await unlockAdminWithPasscode(adminPassword);
    setVerifyingPasscode(false);

    if (result.ok) {
      setIsSuccessUnlocked(true);
      setTimeout(() => {
        setShowSettingsModal(false);
        setIsSuccessUnlocked(false);
        setAdminPassword('');
        navigate('/admin');
      }, 350);
    } else {
      setPasswordError(result.error || 'Invalid admin passcode. Please try again.');
    }
  };

  const handleLockAdminSession = () => {
    clearStoredAdminSessionToken();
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

  const settingsModal = showSettingsModal ? (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={() => setShowSettingsModal(false)}
    >
      <div
        className="bg-[#0d0d10] border border-white/15 rounded-3xl max-w-sm w-full p-5 sm:p-6 shadow-2xl relative"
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
          <div className="w-11 h-11 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-white shadow-md flex-shrink-0">
            <KeyRound size={22} />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-black text-white uppercase tracking-tight">App Settings</h3>
            <p className="text-[11px] text-neutral-400 truncate">Admin Panel Access</p>
          </div>
        </div>

        {isUnlockedSession ? (
          <div className="space-y-4">
            <div className="p-3 bg-black/60 border border-white/15 rounded-2xl flex items-center gap-2.5 text-xs text-white font-medium">
              <ShieldCheck size={18} className="text-white flex-shrink-0" />
              <span>Admin mode is currently active.</span>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setShowSettingsModal(false);
                  navigate('/admin');
                }}
                className="w-full bg-white hover:bg-neutral-200 text-black font-bold text-xs py-3 px-4 rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95 uppercase tracking-wider"
              >
                <ShieldCheck size={16} />
                <span>Open Admin Dashboard</span>
              </button>

              <button
                type="button"
                onClick={handleLockAdminSession}
                className="w-full bg-white/10 hover:bg-white/15 text-neutral-300 font-bold text-xs py-2.5 px-4 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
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
                  className="w-full bg-black/70 border border-white/15 focus:border-white rounded-xl px-3.5 py-3 pr-10 text-xs text-white placeholder-neutral-500 focus:outline-none transition-colors"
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
                <p className="mt-1.5 text-[11px] text-neutral-300 font-semibold">{passwordError}</p>
              )}
              {isSuccessUnlocked && (
                <p className="mt-1.5 text-[11px] text-white font-semibold">
                  Password verified! Unlocking admin...
                </p>
              )}
            </div>

            <button
              type="submit"
              className="w-full bg-white hover:bg-neutral-200 text-black font-bold text-xs py-3 px-4 rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95 uppercase tracking-wider"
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
    location.pathname === '/my-list' ||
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
        className={`sticky top-0 left-0 right-0 z-40 w-full bg-black/95 backdrop-blur-xl transition-all duration-300 ${
          isAndroid && !showTopHeader
            ? '-translate-y-full opacity-0 pointer-events-none'
            : 'translate-y-0 opacity-100'
        }`}
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 px-4 sm:px-6 py-2.5 pt-[max(0.6rem,env(safe-area-inset-top))]">
          {/* Monochrome Glossy Silver-White M Logo + Movie Hub Branding */}
          <button
            type="button"
            onClick={() => navigate('/')}
            onDoubleClick={handleSettingsClick}
            onTouchStart={startLogoLongPress}
            onTouchEnd={cancelLogoLongPress}
            onTouchCancel={cancelLogoLongPress}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer active:scale-[0.98] transition-transform text-left"
            aria-label="Movie Hub Home"
          >
            <div className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center flex-shrink-0">
              <svg viewBox="0 0 40 40" className="w-full h-full" fill="none" aria-hidden="true">
                <defs>
                  <linearGradient id="mhSilverLeft" x1="5" y1="7" x2="14" y2="33" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="100%" stopColor="#a1a1aa" />
                  </linearGradient>
                  <linearGradient id="mhSilverDiag" x1="6" y1="7" x2="34" y2="30" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="50%" stopColor="#e4e4e7" />
                    <stop offset="100%" stopColor="#71717a" />
                  </linearGradient>
                  <linearGradient id="mhSilverRight" x1="28" y1="7" x2="35" y2="33" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#e4e4e7" />
                    <stop offset="100%" stopColor="#52525b" />
                  </linearGradient>
                </defs>
                <path
                  d="M5 31.5C5 32.8 6.1 33.8 7.4 33.8C8.6 33.8 9.6 33.1 10.1 32L12.6 19.5L18.4 27.6C19.2 28.7 20.8 28.7 21.6 27.6L27.4 19.5L29.9 32C30.4 33.1 31.4 33.8 32.6 33.8C33.9 33.8 35 32.8 35 31.5L31.4 9.5C31 7.6 28.6 7 27.3 8.5L20 18.6L12.7 8.5C11.4 7 9 7.6 8.6 9.5L5 31.5Z"
                  fill="url(#mhSilverDiag)"
                />
                <path
                  d="M5 31.5L8.6 9.5C8.8 8.3 9.7 7.6 10.7 7.6C11.5 7.6 12.2 8 12.7 8.5L12.6 19.5L10.1 32C9.6 33.1 8.6 33.8 7.4 33.8C6.1 33.8 5 32.8 5 31.5Z"
                  fill="url(#mhSilverLeft)"
                />
                <path
                  d="M35 31.5L31.4 9.5C31.2 8.3 30.3 7.6 29.3 7.6C28.5 7.6 27.8 8 27.3 8.5L27.4 19.5L29.9 32C30.4 33.1 31.4 33.8 32.6 33.8C33.9 33.8 35 32.8 35 31.5Z"
                  fill="url(#mhSilverRight)"
                />
              </svg>
            </div>

            <span className="text-[19px] sm:text-[21px] font-bold text-white tracking-tight whitespace-nowrap">
              Movie Hub
            </span>
          </button>

          {/* Right Header Controls: Search Icon + Circular M Profile Icon */}
          <div className="flex items-center gap-2.5 flex-shrink-0">
            <button
              type="button"
              onClick={() => navigate('/search')}
              aria-label="Search movies and series"
              className="w-10 h-10 rounded-full flex items-center justify-center text-white hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
            >
              <Search size={21} className="stroke-[2]" />
            </button>

            <button
              type="button"
              onClick={() => navigate('/me')}
              aria-label="Profile"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#1a1a1f] hover:bg-[#27272e] border border-white/15 flex items-center justify-center text-neutral-200 font-bold text-sm active:scale-95 transition-all cursor-pointer"
            >
              M
            </button>
          </div>
        </div>
      </header>

      {settingsModal}
    </>
  );
}
