import React, { useEffect, useState } from 'react';
import {
  Download,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  X,
} from 'lucide-react';
import { useAppUpdate } from '../hooks/useAppUpdate';

export default function UpdateNotification() {
  const {
    isNativeAndroid,
    hasUpdateAvailable,
    isMandatoryUpdate,
    remoteConfig,
    installedVersion,
    installStatus,
    startUpdateDownload,
    openUnknownSourcesSettings,
    retryInstallDownloadedApk,
  } = useAppUpdate();

  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);

  const latestVersion = String(remoteConfig?.latestVersion || '').trim();
  const isActiveUpdateFlow = installStatus.state !== 'idle';
  const isDismissed =
    !isMandatoryUpdate &&
    !isActiveUpdateFlow &&
    Boolean(latestVersion && dismissedVersion === latestVersion);

  const shouldShow =
    isNativeAndroid &&
    hasUpdateAvailable &&
    Boolean(remoteConfig) &&
    !isDismissed;

  useEffect(() => {
    try {
      const bridge = typeof window !== 'undefined' ? (window as any).AndroidPlayerBridge : null;
      if (bridge && typeof bridge.notifyWebUpdateModalState === 'function') {
        bridge.notifyWebUpdateModalState(shouldShow);
      }
    } catch {}
    return () => {
      try {
        const bridge = typeof window !== 'undefined' ? (window as any).AndroidPlayerBridge : null;
        if (bridge && typeof bridge.notifyWebUpdateModalState === 'function') {
          bridge.notifyWebUpdateModalState(false);
        }
      } catch {}
    };
  }, [shouldShow]);

  if (!shouldShow || !remoteConfig) {
    return null;
  }

  const pct = Math.max(0, Math.min(100, Number(installStatus.progress) || 0));
  const isDownloading = installStatus.state === 'downloading';
  const isPermissionRequired = installStatus.state === 'permission_required';
  const isInstalling = installStatus.state === 'installing';
  const isError = installStatus.state === 'error';

  return (
    <div
      className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md select-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="movie-portal-update-title"
    >
      <div className="relative w-full max-w-sm rounded-3xl bg-[#0e0b16] border border-purple-500/35 shadow-[0_24px_80px_rgba(147,51,234,0.35)] overflow-hidden text-white">
        {/* Top purple ambient glow */}
        <div className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-64 h-40 rounded-full bg-purple-600/30 blur-3xl" />

        {!isMandatoryUpdate && !isDownloading && (
          <button
            type="button"
            onClick={() => setDismissedVersion(latestVersion)}
            aria-label="Close update popup"
            className="absolute top-3.5 right-3.5 z-10 w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-neutral-300 transition-colors cursor-pointer"
          >
            <X size={16} />
          </button>
        )}

        <div className="relative p-6 space-y-5">
          {/* App Branding + Badge */}
          <div className="flex flex-col items-center text-center space-y-3">
            <div className="relative">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-purple-600/30 to-fuchsia-600/20 border border-purple-400/40 p-1.5 shadow-lg shadow-purple-700/30">
                <img
                  src="/assets/icons/master_icon.png"
                  alt="Movie Portal"
                  className="w-full h-full rounded-xl object-contain bg-black"
                />
              </div>
              <span className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-full bg-gradient-to-tr from-purple-600 to-fuchsia-500 border-2 border-[#0e0b16] flex items-center justify-center shadow-md">
                <Sparkles size={13} className="text-white" />
              </span>
            </div>

            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-purple-500/20 text-purple-200 border border-purple-400/30">
                {isMandatoryUpdate ? 'Required App Update' : 'New Update Ready'}
              </span>
              <h2
                id="movie-portal-update-title"
                className="text-xl font-black tracking-tight text-white pt-1"
              >
                Update Movie Portal
              </h2>
            </div>

            {/* Version Comparison Pill */}
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs font-semibold">
              <span className="text-neutral-400 font-mono">
                v{installedVersion.versionName}
              </span>
              <ArrowRight size={13} className="text-purple-400" />
              <span className="text-purple-300 font-mono font-bold">
                v{remoteConfig.latestVersion}
              </span>
            </div>
          </div>

          {/* Release Message */}
          <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-3.5">
            <p className="text-xs text-neutral-300 leading-relaxed text-center">
              {remoteConfig.updateMessage}
            </p>
          </div>

          {/* Live Download / Permission / Install Status */}
          {isActiveUpdateFlow && (
            <div className="rounded-2xl bg-black/50 border border-purple-500/25 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span
                  className={
                    isError
                      ? 'text-red-400 flex items-center gap-1.5'
                      : isPermissionRequired
                        ? 'text-amber-300 flex items-center gap-1.5'
                        : 'text-purple-300 flex items-center gap-1.5'
                  }
                >
                  {isDownloading && <RefreshCw size={12} className="animate-spin" />}
                  {isInstalling && <CheckCircle2 size={13} className="text-emerald-400" />}
                  {isPermissionRequired && <ShieldAlert size={13} />}
                  {isError && <AlertTriangle size={13} />}
                  <span>
                    {isDownloading
                      ? 'Downloading Inside App...'
                      : isPermissionRequired
                        ? 'Install Permission Needed'
                        : isInstalling
                          ? 'Ready to Install'
                          : 'Update Notice'}
                  </span>
                </span>
                {pct > 0 && (
                  <span className="font-mono text-white">{pct}%</span>
                )}
              </div>

              {isDownloading && (
                <div className="w-full h-2.5 bg-white/10 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-purple-600 via-fuchsia-500 to-purple-400 transition-all duration-200 rounded-full"
                    style={{ width: `${Math.max(4, pct)}%` }}
                  />
                </div>
              )}

              {installStatus.message && (
                <p className="text-[11px] text-neutral-300 leading-snug">
                  {installStatus.message}
                </p>
              )}
            </div>
          )}

          {/* Action Buttons — Strictly In-App Download & Install */}
          <div className="space-y-2.5">
            {isPermissionRequired ? (
              <>
                <button
                  type="button"
                  onClick={openUnknownSourcesSettings}
                  className="w-full py-3.5 px-4 rounded-2xl bg-amber-400 hover:bg-amber-300 text-black font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 transition-all active:scale-[0.98] cursor-pointer"
                >
                  <ShieldAlert size={16} />
                  <span>Allow Install Permission</span>
                </button>
                <button
                  type="button"
                  onClick={retryInstallDownloadedApk}
                  className="w-full py-3 px-4 rounded-2xl bg-purple-600/25 hover:bg-purple-600/35 border border-purple-400/40 text-purple-100 font-bold text-xs flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer"
                >
                  <CheckCircle2 size={15} />
                  <span>Permission Enabled — Install Now</span>
                </button>
              </>
            ) : isInstalling ? (
              <button
                type="button"
                onClick={retryInstallDownloadedApk}
                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-purple-600/35 transition-all active:scale-[0.98] cursor-pointer"
              >
                <Download size={16} />
                <span>Tap to Install Update</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isDownloading}
                onClick={isError ? retryInstallDownloadedApk : startUpdateDownload}
                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 disabled:opacity-65 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-purple-600/35 transition-all active:scale-[0.98] cursor-pointer"
              >
                {isDownloading ? (
                  <>
                    <RefreshCw size={16} className="animate-spin" />
                    <span>Downloading ({pct}%)</span>
                  </>
                ) : isError ? (
                  <>
                    <RefreshCw size={16} />
                    <span>Retry In-App Update</span>
                  </>
                ) : (
                  <>
                    <Download size={16} />
                    <span>Update Now</span>
                  </>
                )}
              </button>
            )}

            {!isMandatoryUpdate && !isDownloading && (
              <button
                type="button"
                onClick={() => setDismissedVersion(latestVersion)}
                className="w-full py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-neutral-300 text-xs font-semibold transition-colors cursor-pointer"
              >
                Remind Me Later
              </button>
            )}

            <p className="text-[10px] text-center text-neutral-500">
              Downloads &amp; installs directly inside Movie Portal
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
