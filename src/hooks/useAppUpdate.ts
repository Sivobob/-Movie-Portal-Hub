import { useState, useEffect, useCallback, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  RemoteUpdateConfig,
  InstalledAppVersion,
  CURRENT_VERSION_NAME,
  CURRENT_VERSION_CODE,
  getInstalledAppVersion,
  fetchRemoteUpdateConfig,
  subscribeRemoteUpdateConfig,
  normalizeRemoteUpdateConfig,
  pickHigherRemoteUpdateConfig,
  isAppUpdateRequired,
  hasNewerApkRelease,
  OFFICIAL_APK_DIRECT_URL,
} from '../services/appUpdateConfig';
import { recordApkDownloadClick } from '../services/appStatsService';

export interface ApkInstallStatus {
  state: 'idle' | 'downloading' | 'permission_required' | 'installing' | 'error';
  progress: number;
  message: string;
}

export function useAppUpdate() {
  const [remoteConfig, setRemoteConfig] = useState<RemoteUpdateConfig | null>(null);
  const [installedVersion, setInstalledVersion] = useState<InstalledAppVersion>({
    versionName: CURRENT_VERSION_NAME,
    versionCode: CURRENT_VERSION_CODE,
    packageName: 'com.moviebox.stream.app',
    source: 'bundled_fallback',
  });
  const [hasUpdateAvailable, setHasUpdateAvailable] = useState(false);
  const [isMandatoryUpdate, setIsMandatoryUpdate] = useState(false);
  const [installStatus, setInstallStatus] = useState<ApkInstallStatus>({
    state: 'idle',
    progress: 0,
    message: '',
  });
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const remoteConfigRef = useRef<RemoteUpdateConfig | null>(null);
  remoteConfigRef.current = remoteConfig;
  const installedVersionRef = useRef<InstalledAppVersion>(installedVersion);
  installedVersionRef.current = installedVersion;

  const isNativeAndroid =
    Capacitor.isNativePlatform() ||
    Boolean(typeof window !== 'undefined' && (window as any).AndroidPlayerBridge);

  const evaluateUpdateState = useCallback(
    (installed: InstalledAppVersion, remote: RemoteUpdateConfig | null) => {
      const mandatory = Boolean(remote && isAppUpdateRequired(installed, remote) && remote.isMandatory !== false);
      const available = Boolean(remote && (mandatory || hasNewerApkRelease(installed, remote)));
      setIsMandatoryUpdate(mandatory);
      setHasUpdateAvailable(available);
      if (typeof window !== 'undefined') {
        (window as any).__MOVIE_PORTAL_MANDATORY_UPDATE__ = mandatory;
        try {
          (window as any).AndroidPlayerBridge?.setMandatoryUpdateRequired?.(mandatory);
        } catch {}
      }
      return { available, mandatory };
    },
    []
  );

  const syncNativeInstallStatus = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      const bridge = (window as any).AndroidPlayerBridge;
      if (bridge && typeof bridge.getApkUpdateStatus === 'function') {
        const raw = bridge.getApkUpdateStatus();
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (parsed && parsed.state) {
          setInstallStatus((prev) => {
            const nextState = parsed.state as ApkInstallStatus['state'];
            const nextProgress = Number(parsed.progress) || 0;
            const nextMsg = String(parsed.message || '');
            if (
              prev.state === nextState &&
              prev.progress === nextProgress &&
              prev.message === nextMsg
            ) {
              return prev;
            }
            return {
              state: nextState,
              progress: nextProgress,
              message: nextMsg,
            };
          });
        }
      }
    } catch {}
  }, []);

  const checkUpdate = useCallback(async () => {
    setCheckingUpdate(true);
    try {
      const [inst, remote] = await Promise.all([
        getInstalledAppVersion(),
        fetchRemoteUpdateConfig(),
      ]);
      installedVersionRef.current = inst;
      setInstalledVersion(inst);

      let mergedRemote = remote;
      try {
        const bridge = typeof window !== 'undefined' ? (window as any).AndroidPlayerBridge : null;
        if (bridge && typeof bridge.getCachedNativeUpdateConfig === 'function') {
          const cachedRaw = bridge.getCachedNativeUpdateConfig();
          if (cachedRaw) {
            const parsed = JSON.parse(cachedRaw);
            if (parsed?.latestVersion) {
              mergedRemote = pickHigherRemoteUpdateConfig(
                mergedRemote,
                normalizeRemoteUpdateConfig(parsed)
              );
            }
          }
        }
      } catch {}

      if (mergedRemote) {
        remoteConfigRef.current = mergedRemote;
        setRemoteConfig(mergedRemote);
      }
      evaluateUpdateState(inst, mergedRemote);
      syncNativeInstallStatus();
    } catch {
      evaluateUpdateState(installedVersionRef.current, remoteConfigRef.current);
    } finally {
      setCheckingUpdate(false);
    }
  }, [evaluateUpdateState, syncNativeInstallStatus]);

  useEffect(() => {
    if (!isNativeAndroid) {
      if (typeof window !== 'undefined') {
        (window as any).__MOVIE_PORTAL_MANDATORY_UPDATE__ = false;
      }
      return;
    }

    checkUpdate().catch(() => {});

    const unsubFirestore = subscribeRemoteUpdateConfig((cfg) => {
      const merged = pickHigherRemoteUpdateConfig(remoteConfigRef.current, cfg);
      if (merged) {
        remoteConfigRef.current = merged;
        setRemoteConfig(merged);
        evaluateUpdateState(installedVersionRef.current, merged);
      }
    });

    const onNativeConfig = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail || !detail.latestVersion) return;
      const normalized = normalizeRemoteUpdateConfig(detail);
      const merged = pickHigherRemoteUpdateConfig(remoteConfigRef.current, normalized) || normalized;
      remoteConfigRef.current = merged;
      setRemoteConfig(merged);
      evaluateUpdateState(installedVersionRef.current, merged);
    };

    const onResumeSync = () => {
      syncNativeInstallStatus();
      checkUpdate().catch(() => {});
    };

    window.addEventListener('movie_portal_native_update_config', onNativeConfig);
    window.addEventListener('movie_portal_resume_sync', onResumeSync);

    return () => {
      unsubFirestore();
      window.removeEventListener('movie_portal_native_update_config', onNativeConfig);
      window.removeEventListener('movie_portal_resume_sync', onResumeSync);
    };
  }, [isNativeAndroid, checkUpdate, evaluateUpdateState, syncNativeInstallStatus]);

  useEffect(() => {
    if (!isNativeAndroid) return;
    if (
      installStatus.state !== 'downloading' &&
      installStatus.state !== 'installing' &&
      installStatus.state !== 'permission_required'
    ) {
      return;
    }
    const timer = window.setInterval(syncNativeInstallStatus, 250);
    return () => window.clearInterval(timer);
  }, [isNativeAndroid, installStatus.state, syncNativeInstallStatus]);

  const startUpdateDownload = useCallback(async () => {
    const rawUrl = (remoteConfigRef.current?.apkDownloadUrl || OFFICIAL_APK_DIRECT_URL).trim();
    const url = rawUrl || OFFICIAL_APK_DIRECT_URL;
    recordApkDownloadClick('in_app_update').catch(() => {});

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setInstallStatus({
        state: 'error',
        progress: 0,
        message: 'No internet connection. Connect to the internet and tap Retry.',
      });
      return;
    }

    const bridge = typeof window !== 'undefined' ? (window as any).AndroidPlayerBridge : null;

    if (bridge && typeof bridge.downloadAndInstallApk === 'function') {
      setInstallStatus({
        state: 'downloading',
        progress: 2,
        message: 'Starting official APK download inside app...',
      });
      try {
        bridge.downloadAndInstallApk(url);
      } catch {
        setInstallStatus({
          state: 'error',
          progress: 0,
          message: 'Could not start in-app download. Please tap Retry.',
        });
      }
      return;
    }

    setInstallStatus({
      state: 'error',
      progress: 0,
      message: 'In-app update service is only available in the installed Android app.',
    });
  }, []);

  const openUnknownSourcesSettings = useCallback(() => {
    const bridge = typeof window !== 'undefined' ? (window as any).AndroidPlayerBridge : null;
    if (bridge && typeof bridge.openUnknownSourcesSettings === 'function') {
      bridge.openUnknownSourcesSettings();
    }
  }, []);

  const retryInstallDownloadedApk = useCallback(() => {
    const bridge = typeof window !== 'undefined' ? (window as any).AndroidPlayerBridge : null;
    if (bridge && typeof bridge.retryInstallDownloadedApk === 'function') {
      bridge.retryInstallDownloadedApk();
      syncNativeInstallStatus();
      return;
    }
    startUpdateDownload();
  }, [startUpdateDownload, syncNativeInstallStatus]);

  return {
    isNativeAndroid,
    hasUpdateAvailable,
    isMandatoryUpdate,
    remoteConfig,
    installedVersion,
    installStatus,
    checkingUpdate,
    checkUpdate,
    startUpdateDownload,
    openUnknownSourcesSettings,
    retryInstallDownloadedApk,
  };
}
