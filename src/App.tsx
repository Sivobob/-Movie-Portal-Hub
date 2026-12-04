import React, { Suspense, lazy, useState, useEffect, useCallback } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link, useNavigate, useLocation } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { SplashScreen as CapacitorSplashScreen } from '@capacitor/splash-screen';
import { StatusBar } from '@capacitor/status-bar';
import { handleRedirectResult } from './services/authService';
import { useAuth } from './context/AuthContext';
import SplashScreen from './components/SplashScreen';
import HomePage from './components/HomePage';
import Header from './components/Header';
import UpdateNotification from './components/UpdateNotification';
import { ShieldCheck, ArrowLeft } from 'lucide-react';
import { registerActiveDeviceInstall } from './services/appStatsService';
import { CURRENT_VERSION_NAME } from './services/appUpdateConfig';
import {
  ensureAndroidStreamBridge,
  probeWorkingBackendUrl,
  syncLiveAppOriginToFirestoreIfPublished,
} from './utils/apiConfig';
import AndroidBottomNav from './components/AndroidBottomNav';
import ReleaseNotificationBridge from './components/ReleaseNotificationBridge';
import DownloadNotificationBar from './components/DownloadNotificationBar';
import { syncAppPreferencesFromFirestore } from './services/userPreferencesService';
import { MoviesProvider } from './context/MoviesContext';
import OnboardingScreen from './components/OnboardingScreen';
import { hasAdminAccess, unlockAdminWithPasscode } from './utils/adminSession';
import { startLiveDeploySync } from './utils/liveDeploySync';

const AdminDashboard = lazy(() => import('./components/AdminDashboard'));
const SearchPage = lazy(() => import('./components/SearchPage'));
const DownloadsPage = lazy(() => import('./components/DownloadsPage'));
const MyListPage = lazy(() => import('./components/MyListPage'));
const MePage = lazy(() => import('./components/MePage'));
const SettingsPage = lazy(() => import('./components/SettingsPage'));
const LoginPage = lazy(() => import('./components/LoginPage'));

function RouteLoadingFallback() {
  return (
    <div className="min-h-[60vh] w-full flex items-center justify-center bg-black text-white">
      <div className="w-8 h-8 border-2 border-white/20 border-t-yellow-400 rounded-full animate-spin" />
    </div>
  );
}

function AdminRoute({ children }: { children: React.ReactElement }) {
  const { isAdmin, loading } = useAuth();
  const [unlocked, setUnlocked] = useState(() => hasAdminAccess(isAdmin));
  const [passwordInput, setPasswordInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (hasAdminAccess(isAdmin)) {
      setUnlocked(true);
    }
  }, [isAdmin]);

  if (loading) {
    return <RouteLoadingFallback />;
  }

  if (unlocked || hasAdminAccess(isAdmin)) {
    return children;
  }

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg('');
    const result = await unlockAdminWithPasscode(passwordInput);
    setSubmitting(false);
    if (result.ok) {
      setPasswordInput('');
      setUnlocked(true);
    } else {
      setErrorMsg(result.error || 'Incorrect admin passcode. Please try again.');
    }
  };

  return (
    <div className="min-h-screen bg-black text-white flex items-center justify-center p-4">
      <div className="max-w-sm w-full bg-neutral-900 border border-neutral-800 rounded-3xl p-6 text-center shadow-2xl">
        <div className="w-14 h-14 bg-yellow-400/10 border border-yellow-500/30 rounded-2xl flex items-center justify-center text-yellow-400 mx-auto mb-4">
          <ShieldCheck size={32} />
        </div>
        <h2 className="text-lg font-black uppercase text-white mb-1 tracking-tight">Admin Authentication</h2>
        <p className="text-xs text-gray-400 mb-5 leading-relaxed">
          Sign in with an authorized administrator account or enter the server passcode to access movie management:
        </p>

        <form onSubmit={handleUnlock} className="space-y-3 mb-5">
          <input
            type="password"
            value={passwordInput}
            onChange={(e) => {
              setPasswordInput(e.target.value);
              setErrorMsg('');
            }}
            placeholder="Enter admin passcode..."
            autoFocus
            className="w-full bg-neutral-950 border border-neutral-700 focus:border-yellow-400 rounded-xl px-3.5 py-3 text-xs text-white placeholder-gray-500 focus:outline-none transition-colors text-center font-mono tracking-widest"
          />

          {errorMsg && (
            <p className="text-[11px] text-red-400 font-semibold">{errorMsg}</p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-yellow-400 hover:bg-yellow-500 disabled:opacity-60 text-black font-black text-xs py-3 px-4 rounded-xl shadow-lg shadow-yellow-400/20 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95 uppercase tracking-wider"
          >
            <ShieldCheck size={16} />
            <span>{submitting ? 'Verifying...' : 'Unlock Dashboard'}</span>
          </button>
        </form>

        <Link to="/" className="inline-flex items-center gap-1.5 text-xs text-yellow-400 hover:text-yellow-300 font-bold transition-colors">
          <ArrowLeft size={14} />
          <span>Return to Movie Hub</span>
        </Link>
      </div>
    </div>
  );
}

function AuthenticatedAppShell() {
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    syncAppPreferencesFromFirestore(user?.uid).catch(() => {});
  }, [user?.uid]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() && isAdmin && user) {
      syncLiveAppOriginToFirestoreIfPublished(true).catch(() => {});
    }
  }, [user, isAdmin]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    probeWorkingBackendUrl(true).catch(() => {});
    const onNetRestored = () => {
      probeWorkingBackendUrl(true).catch(() => {});
    };
    window.addEventListener('online', onNetRestored);
    window.addEventListener('movie_portal_network_restored', onNetRestored);
    return () => {
      window.removeEventListener('online', onNetRestored);
      window.removeEventListener('movie_portal_network_restored', onNetRestored);
    };
  }, []);

  useEffect(() => {
    const onOpenDownloads = () => {
      navigate('/downloads');
    };
    window.addEventListener('movie_portal_open_downloads', onOpenDownloads);
    return () => {
      window.removeEventListener('movie_portal_open_downloads', onOpenDownloads);
    };
  }, [navigate]);

  return (
    <MoviesProvider>
      <div className="min-h-[100dvh] w-full max-w-full overflow-x-clip bg-black flex flex-col select-none">
        <Header />
        <ReleaseNotificationBridge />
        <DownloadNotificationBar />
        <main className="flex-1 w-full flex flex-col">
          <Suspense fallback={<RouteLoadingFallback />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/downloads" element={<DownloadsPage />} />
              <Route path="/my-list" element={<MyListPage />} />
              <Route path="/me" element={<MePage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route
                path="/admin"
                element={
                  <AdminRoute>
                    <AdminDashboard />
                  </AdminRoute>
                }
              />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/login" element={<Navigate to="/" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
        <AndroidBottomNav />
      </div>
    </MoviesProvider>
  );
}

function UnauthenticatedFlow() {
  const [hasPressedGetStarted, setHasPressedGetStarted] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  if (!hasPressedGetStarted) {
    return (
      <OnboardingScreen
        onGetStarted={() => {
          setHasPressedGetStarted(true);
          navigate('/login', { replace: true });
        }}
      />
    );
  }

  const attempted = `${location.pathname}${location.search || ''}`;
  return (
    <>
      <UpdateNotification />
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="*"
            element={
              <Navigate
                to="/login"
                replace
                state={attempted && attempted !== '/' ? { from: attempted } : undefined}
              />
            }
          />
        </Routes>
      </Suspense>
    </>
  );
}

function AppContent() {
  const { user, loading } = useAuth();
  const [splashFinished, setSplashFinished] = useState(false);
  const handleSplashFinish = useCallback(() => {
    setSplashFinished(true);
  }, []);

  if (!splashFinished || loading) {
    return <SplashScreen onFinish={handleSplashFinish} />;
  }

  if (!user) {
    return <UnauthenticatedFlow />;
  }

  return (
    <>
      <UpdateNotification />
      <AuthenticatedAppShell />
    </>
  );
}

export default function App() {
  useEffect(() => {
    const stopLiveDeploySync = startLiveDeploySync();
    handleRedirectResult().catch(() => {});
    registerActiveDeviceInstall(CURRENT_VERSION_NAME).catch(() => {});

    // Hide native static splash and top status bar immediately for immersive MOVIE BOX launch
    if (Capacitor.isNativePlatform()) {
      CapacitorSplashScreen.hide().catch(() => {});
      ensureAndroidStreamBridge().catch(() => {});
      try {
        StatusBar.hide().catch(() => {});
        StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
      } catch (e) {
        console.warn('StatusBar configuration notice:', e);
      }
    } else {
      syncLiveAppOriginToFirestoreIfPublished().catch(() => {});
    }

    return () => {
      stopLiveDeploySync();
    };
  }, []);

  return (
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  );
}
