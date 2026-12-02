import {
  signInWithPopup,
  signInWithRedirect,
  signInWithCredential,
  getRedirectResult,
  GoogleAuthProvider,
  EmailAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  updatePassword,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
  setPersistence,
  browserLocalPersistence,
  indexedDBLocalPersistence,
  User,
} from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, db, getFirebaseDiagnosticInfo, handleFirestoreError, OperationType } from '../firebase';
import { isFirestoreWriteAllowed, guardedFirestoreWrite } from './firestoreQuotaService';
import { isNativeAndroid } from '../utils/platform';

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

const LEGACY_AUTH_STORAGE_KEY = 'movie_portal_auth_user';

export interface AndroidSigningFingerprints {
  packageName?: string;
  sha1?: string;
  sha256?: string;
}

export type AuthSetupType =
  | 'unauthorized-domain'
  | 'operation-not-allowed'
  | 'popup-blocked'
  | 'android-sha1'
  | 'sms-region-policy'
  | 'sms-quota'
  | 'billing-not-enabled';

export interface AuthActionResult {
  user?: User;
  cancelled?: boolean;
  redirectStarted?: boolean;
  error?: unknown;
  errorCode?: string;
  errorMessage?: string;
  rawErrorCode?: string;
  rawErrorMessage?: string;
  isSetupIssue?: boolean;
  setupType?: AuthSetupType;
  androidFingerprints?: AndroidSigningFingerprints;
}

export interface LiveAuthorizedDomainsDiagnostic {
  projectId: string;
  authDomain: string;
  runtimeOrigin: string;
  runtimeHostname: string;
  authorizedDomains: string[];
  isCurrentHostAuthorized: boolean | null;
  googleProviderStatus: 'enabled' | 'disabled' | 'unknown';
  emailPasswordProviderStatus: 'enabled' | 'disabled' | 'unchecked';
  fetchError?: string;
}

function matchesFirebaseAuthorizedDomain(expected: string, hostname: string): boolean {
  if (!expected || !hostname) return false;
  const escaped = expected.replace(/\./g, '\\.');
  const re = new RegExp(`^(.+\\.${escaped}|${escaped})$`, 'i');
  return re.test(hostname);
}

export async function fetchLiveAuthorizedDomainsDiagnostic(
  checkEmailProvider = false
): Promise<LiveAuthorizedDomainsDiagnostic> {
  const diag = getFirebaseDiagnosticInfo();
  const apiKey = String((firebaseConfig as any)?.apiKey || '').trim();
  if (!apiKey || typeof fetch === 'undefined') {
    return {
      projectId: diag.projectId,
      authDomain: diag.authDomain,
      runtimeOrigin: diag.runtimeOrigin,
      runtimeHostname: diag.runtimeHostname,
      authorizedDomains: [],
      isCurrentHostAuthorized: null,
      googleProviderStatus: 'unknown',
      emailPasswordProviderStatus: 'unchecked',
      fetchError: 'Missing client Firebase configuration.',
    };
  }
  try {
    const [configRes, googleRes] = await Promise.all([
      fetch(
        `https://www.googleapis.com/identitytoolkit/v3/relyingparty/getProjectConfig?key=${encodeURIComponent(apiKey)}`
      ),
      fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            identifier: 'probe@example.com',
            continueUri: `https://${diag.authDomain || 'localhost'}`,
            providerId: 'google.com',
          }),
        }
      ).catch(() => null),
    ]);

    let googleProviderStatus: 'enabled' | 'disabled' | 'unknown' = 'unknown';
    if (googleRes) {
      try {
        const gJson = await googleRes.json();
        if (googleRes.ok && gJson?.authUri) {
          googleProviderStatus = 'enabled';
        } else if (
          String(gJson?.error?.message || '').includes('OPERATION_NOT_ALLOWED') ||
          String(gJson?.error?.message || '').includes('INVALID_PROVIDER_ID')
        ) {
          googleProviderStatus = 'disabled';
        }
      } catch {}
    }

    let emailPasswordProviderStatus: 'enabled' | 'disabled' | 'unchecked' = 'unchecked';
    if (checkEmailProvider) {
      try {
        const pwRes = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: 'diag-probe-check@example.invalid',
              password: 'DiagnosticProbePassword123!',
              returnSecureToken: false,
            }),
          }
        );
        const pwJson = await pwRes.json().catch(() => ({}));
        const msg = String(pwJson?.error?.message || '');
        if (msg.includes('PASSWORD_LOGIN_DISABLED') || msg.includes('OPERATION_NOT_ALLOWED')) {
          emailPasswordProviderStatus = 'disabled';
        } else if (
          msg.includes('INVALID_LOGIN_CREDENTIALS') ||
          msg.includes('EMAIL_NOT_FOUND') ||
          msg.includes('INVALID_PASSWORD') ||
          pwRes.ok
        ) {
          emailPasswordProviderStatus = 'enabled';
        }
      } catch {}
    }

    if (!configRes.ok) {
      return {
        projectId: diag.projectId,
        authDomain: diag.authDomain,
        runtimeOrigin: diag.runtimeOrigin,
        runtimeHostname: diag.runtimeHostname,
        authorizedDomains: [],
        isCurrentHostAuthorized: null,
        googleProviderStatus,
        emailPasswordProviderStatus,
        fetchError: `Identity Toolkit returned HTTP ${configRes.status}`,
      };
    }

    const json = await configRes.json();
    const list: string[] = Array.isArray(json?.authorizedDomains)
      ? json.authorizedDomains.map((d: any) => String(d))
      : [];
    const matched = list.some((d) =>
      matchesFirebaseAuthorizedDomain(d, diag.runtimeHostname)
    );

    return {
      projectId: diag.projectId,
      authDomain: diag.authDomain,
      runtimeOrigin: diag.runtimeOrigin,
      runtimeHostname: diag.runtimeHostname,
      authorizedDomains: list,
      isCurrentHostAuthorized: matched,
      googleProviderStatus,
      emailPasswordProviderStatus,
    };
  } catch (err: any) {
    return {
      projectId: diag.projectId,
      authDomain: diag.authDomain,
      runtimeOrigin: diag.runtimeOrigin,
      runtimeHostname: diag.runtimeHostname,
      authorizedDomains: [],
      isCurrentHostAuthorized: null,
      googleProviderStatus: 'unknown',
      emailPasswordProviderStatus: 'unchecked',
      fetchError: err?.message || 'Network check failed',
    };
  }
}

export async function ensureAuthPersistence(): Promise<void> {
  try {
    await setPersistence(auth, browserLocalPersistence);
  } catch {
    try {
      await setPersistence(auth, indexedDBLocalPersistence);
    } catch (persistErr) {
      console.warn('Auth persistence notice:', persistErr);
    }
  }
}

export async function syncUserProfileToFirestore(
  firebaseUser: User,
  providerHint?: string
): Promise<void> {
  if (!firebaseUser?.uid || !isFirestoreWriteAllowed()) return;
  const userPath = `users/${firebaseUser.uid}`;
  const userRef = doc(db, 'users', firebaseUser.uid);
  const email = (firebaseUser.email || '').trim().slice(0, 320);
  if (!email) return;

  const displayName = (firebaseUser.displayName || email.split('@')[0] || 'User')
    .trim()
    .slice(0, 120);
  const photoURL = (firebaseUser.photoURL || '').trim().slice(0, 2048);
  const provider = (
    providerHint ||
    firebaseUser.providerData?.[0]?.providerId ||
    'firebase'
  ).slice(0, 64);

  try {
    const existingSnap = await getDoc(userRef);
    if (!existingSnap.exists()) {
      await guardedFirestoreWrite(() =>
        setDoc(userRef, {
          uid: firebaseUser.uid,
          email,
          displayName,
          photoURL,
          provider,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          lastLoginAt: serverTimestamp(),
        })
      );
    } else {
      await guardedFirestoreWrite(() =>
        updateDoc(userRef, {
          uid: firebaseUser.uid,
          email,
          displayName,
          photoURL,
          provider,
          updatedAt: serverTimestamp(),
          lastLoginAt: serverTimestamp(),
        })
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath, false);
  }
}

export function mapFirebaseAuthError(error: any): {
  code: string;
  rawMessage: string;
  message: string;
  cancelled: boolean;
  isSetupIssue: boolean;
  setupType?: AuthSetupType;
} {
  const code = String(error?.code || 'auth/unknown');
  const rawMessage = String(error?.message || 'Unknown Firebase Auth error');
  const diag = getFirebaseDiagnosticInfo();
  const hostname = diag.runtimeHostname || 'this domain';

  if (
    code === 'auth/user-cancelled' ||
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request'
  ) {
    return {
      code,
      rawMessage,
      message: 'Sign-in was cancelled before completion.',
      cancelled: true,
      isSetupIssue: false,
    };
  }

  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      rawMessage,
      message: `Domain "${hostname}" is not authorized in Firebase project "${diag.projectId}". Check that you added it to this exact projectId (not another Firebase project).`,
      cancelled: false,
      isSetupIssue: true,
      setupType: 'unauthorized-domain',
    };
  }

  if (code === 'auth/operation-not-allowed') {
    if (/region|sms unable to be sent|sms_region_policy/i.test(rawMessage)) {
      return {
        code,
        rawMessage,
        message: `SMS delivery to this country/region is blocked by Firebase SMS region policy on project "${diag.projectId}". Enable the region (e.g. India +91) in Firebase Console → Authentication → Settings → SMS region policy.`,
        cancelled: false,
        isSetupIssue: true,
        setupType: 'sms-region-policy',
      };
    }

    if (/billing|blaze|payment|plan/i.test(rawMessage)) {
      return {
        code,
        rawMessage,
        message: `Firebase SMS billing is required on project "${diag.projectId}" to send live SMS verification codes.`,
        cancelled: false,
        isSetupIssue: true,
        setupType: 'billing-not-enabled',
      };
    }

    if (/quota|exceeded/i.test(rawMessage)) {
      return {
        code,
        rawMessage,
        message: 'Daily SMS verification quota exceeded for this Firebase project. Please try again later.',
        cancelled: false,
        isSetupIssue: true,
        setupType: 'sms-quota',
      };
    }

    return {
      code,
      rawMessage,
      message: `This sign-in provider is not enabled on Firebase project "${diag.projectId}".`,
      cancelled: false,
      isSetupIssue: true,
      setupType: 'operation-not-allowed',
    };
  }

  if (code === 'auth/quota-exceeded') {
    return {
      code,
      rawMessage,
      message: 'Daily SMS quota has been exceeded on this Firebase project. Please try again later.',
      cancelled: false,
      isSetupIssue: true,
      setupType: 'sms-quota',
    };
  }

  if (code === 'auth/billing-not-enabled') {
    return {
      code,
      rawMessage,
      message: `SMS verification requires billing/Blaze SMS quota on Firebase project "${diag.projectId}".`,
      cancelled: false,
      isSetupIssue: true,
      setupType: 'billing-not-enabled',
    };
  }

  if (code === 'auth/popup-blocked') {
    return {
      code,
      rawMessage,
      message:
        'The Google sign-in popup was blocked by your browser. Please allow popups for this app and try again.',
      cancelled: false,
      isSetupIssue: false,
      setupType: 'popup-blocked',
    };
  }

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return {
      code,
      rawMessage,
      message: 'Incorrect email or password. Please verify your details and try again.',
      cancelled: false,
      isSetupIssue: false,
    };
  }

  if (code === 'auth/email-already-in-use') {
    return {
      code,
      rawMessage,
      message: 'An account with this email already exists. Switch to Sign In to access it.',
      cancelled: false,
      isSetupIssue: false,
    };
  }

  if (code === 'auth/weak-password') {
    return {
      code,
      rawMessage,
      message: 'Password must be at least 6 characters long.',
      cancelled: false,
      isSetupIssue: false,
    };
  }

  if (code === 'auth/invalid-email') {
    return {
      code,
      rawMessage,
      message: 'Please enter a valid email address.',
      cancelled: false,
      isSetupIssue: false,
    };
  }

  if (code === 'auth/requires-recent-login') {
    return {
      code,
      rawMessage,
      message: 'For your security, please verify your current password or sign in again before changing your password.',
      cancelled: false,
      isSetupIssue: false,
    };
  }

  if (code === 'auth/too-many-requests') {
    return {
      code,
      rawMessage,
      message: 'Too many attempts. Please wait a short while and try again.',
      cancelled: false,
      isSetupIssue: false,
    };
  }

  if (code === 'auth/account-exists-with-different-credential') {
    return {
      code,
      rawMessage,
      message: 'An account already exists for this email with a different sign-in method.',
      cancelled: false,
      isSetupIssue: false,
    };
  }

  if (code === 'auth/network-request-failed') {
    return {
      code,
      rawMessage,
      message: 'Network error. Please check your internet connection and try again.',
      cancelled: false,
      isSetupIssue: false,
    };
  }

  return {
    code,
    rawMessage,
    message: error?.message || 'Authentication could not be completed. Please try again.',
    cancelled: false,
    isSetupIssue: false,
  };
}

export function mapPhoneAuthError(error: any): {
  code: string;
  rawMessage: string;
  message: string;
  isSetupIssue: boolean;
  setupType?: AuthSetupType;
  codeExpired?: boolean;
} {
  const code = String(error?.code || 'auth/unknown');
  const rawMessage = String(error?.message || '');
  const diag = getFirebaseDiagnosticInfo();

  if (code === 'auth/invalid-phone-number' || code === 'auth/missing-phone-number') {
    return {
      code,
      rawMessage,
      message: 'Invalid mobile number format. Please check the 10-digit +91 number and try again.',
      isSetupIssue: false,
    };
  }

  if (code === 'auth/invalid-verification-code') {
    return {
      code,
      rawMessage,
      message: 'Incorrect OTP code. Please check the SMS and try again.',
      isSetupIssue: false,
    };
  }

  if (code === 'auth/code-expired' || code === 'auth/session-expired') {
    return {
      code,
      rawMessage,
      message: 'This OTP has expired. Please request a new OTP.',
      isSetupIssue: false,
      codeExpired: true,
    };
  }

  if (code === 'auth/quota-exceeded') {
    return {
      code,
      rawMessage,
      message: 'Daily SMS quota exceeded on Firebase project. Please try again later.',
      isSetupIssue: true,
      setupType: 'sms-quota',
    };
  }

  if (code === 'auth/billing-not-enabled') {
    return {
      code,
      rawMessage,
      message: `SMS verification requires billing/Blaze SMS quota on Firebase project "${diag.projectId}".`,
      isSetupIssue: true,
      setupType: 'billing-not-enabled',
    };
  }

  if (code === 'auth/too-many-requests') {
    return {
      code,
      rawMessage,
      message: 'Too many OTP requests from this device or number. Please wait a bit before trying again.',
      isSetupIssue: false,
    };
  }

  if (
    code === 'auth/captcha-check-failed' ||
    code === 'auth/missing-client-identifier' ||
    code === 'auth/invalid-app-credential' ||
    code === 'auth/app-not-authorized' ||
    /already been rendered/i.test(rawMessage)
  ) {
    return {
      code,
      rawMessage,
      message:
        code === 'auth/app-not-authorized'
          ? `This app domain is not authorized for Phone Authentication on project "${diag.projectId}".`
          : 'Security verification failed or expired. Please tap Send OTP again.',
      isSetupIssue: code === 'auth/app-not-authorized',
      setupType: code === 'auth/app-not-authorized' ? 'unauthorized-domain' : undefined,
    };
  }

  if (code === 'auth/operation-not-allowed') {
    if (/region|sms unable to be sent|sms_region_policy/i.test(rawMessage)) {
      return {
        code,
        rawMessage,
        message: `SMS delivery to India (+91) is blocked by Firebase SMS region policy on project "${diag.projectId}". Enable India (+91) in Authentication → Settings → SMS region policy.`,
        isSetupIssue: true,
        setupType: 'sms-region-policy',
      };
    }

    if (/billing|blaze|payment|plan/i.test(rawMessage)) {
      return {
        code,
        rawMessage,
        message: `Firebase SMS billing/Blaze plan is required on project "${diag.projectId}" to send live SMS verification codes.`,
        isSetupIssue: true,
        setupType: 'billing-not-enabled',
      };
    }

    if (/quota|exceeded/i.test(rawMessage)) {
      return {
        code,
        rawMessage,
        message: 'Daily SMS quota has been reached for this Firebase project. Please try again later.',
        isSetupIssue: true,
        setupType: 'sms-quota',
      };
    }

    return {
      code,
      rawMessage,
      message: `Phone authentication is not enabled on Firebase project "${diag.projectId}".`,
      isSetupIssue: true,
      setupType: 'operation-not-allowed',
    };
  }

  const mapped = mapFirebaseAuthError(error);
  return {
    code: mapped.code,
    rawMessage: mapped.rawMessage,
    message: mapped.message,
    isSetupIssue: mapped.isSetupIssue,
    setupType: mapped.setupType,
  };
}

export const clearLegacySessionStorage = () => {
  try {
    localStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
  } catch {}
  try {
    sessionStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
  } catch {}
};

export const handleRedirectResult = async (): Promise<User | null> => {
  try {
    const result = await getRedirectResult(auth);
    if (result?.user) {
      await syncUserProfileToFirestore(result.user, 'google.com');
      return result.user;
    }
  } catch (error: any) {
    console.warn('Firebase Redirect Result Notice:', error?.code, error?.message);
  }
  return null;
};

function canUseNativeAndroidGoogleSignIn(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = (window as any).AndroidPlayerBridge;
  return Boolean(
    bridge &&
      typeof bridge.startNativeGoogleSignIn === 'function' &&
      (typeof bridge.hasNativeGoogleSignIn !== 'function' || bridge.hasNativeGoogleSignIn())
  );
}

async function loginWithNativeAndroidGoogle(): Promise<AuthActionResult> {
  const bridge = (window as any).AndroidPlayerBridge;
  const webClientId = String((firebaseConfig as any)?.oAuthClientId || '').trim();

  if (!webClientId) {
    return {
      errorCode: 'auth/missing-oauth-client-id',
      errorMessage: 'Google OAuth Web Client ID is missing in Firebase configuration.',
      isSetupIssue: true,
    };
  }

  return new Promise<AuthActionResult>((resolve) => {
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('movie_portal_native_google_auth', onAuthEvent);
      resolve({
        errorCode: 'auth/timeout',
        errorMessage: 'Google Sign-In timed out. Please try again.',
      });
    }, 90000);

    const onAuthEvent = async (ev: Event) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      window.removeEventListener('movie_portal_native_google_auth', onAuthEvent);

      const detail = (ev as CustomEvent)?.detail || {};
      if (detail.cancelled) {
        resolve({
          cancelled: true,
          errorCode: 'auth/user-cancelled',
          errorMessage: 'Google sign-in was cancelled.',
        });
        return;
      }

      if (!detail.ok || !detail.idToken) {
        let fingerprints: AndroidSigningFingerprints | undefined = detail.fingerprints;
        if (!fingerprints && typeof bridge.getAppSigningFingerprintsJson === 'function') {
          try {
            fingerprints = JSON.parse(bridge.getAppSigningFingerprintsJson());
          } catch {}
        }
        resolve({
          errorCode: detail.code === 10 ? 'auth/android-sha1' : 'auth/native-google-failed',
          errorMessage:
            detail.message || 'Native Android Google Sign-In could not be completed.',
          isSetupIssue: Boolean(detail.setupIssue || detail.code === 10),
          setupType: detail.code === 10 ? 'android-sha1' : undefined,
          androidFingerprints: fingerprints,
        });
        return;
      }

      try {
        await ensureAuthPersistence();
        const credential = GoogleAuthProvider.credential(String(detail.idToken));
        const userCred = await signInWithCredential(auth, credential);
        await syncUserProfileToFirestore(userCred.user, 'google.com');
        resolve({ user: userCred.user });
      } catch (err: any) {
        const mapped = mapFirebaseAuthError(err);
        resolve({
          error: err,
          errorCode: mapped.code,
          errorMessage: mapped.message,
          isSetupIssue: mapped.isSetupIssue,
          setupType: mapped.setupType,
        });
      }
    };

    window.addEventListener('movie_portal_native_google_auth', onAuthEvent);
    try {
      bridge.startNativeGoogleSignIn(webClientId);
    } catch (err: any) {
      if (!settled) {
        settled = true;
        clearTimeout(timeoutId);
        window.removeEventListener('movie_portal_native_google_auth', onAuthEvent);
        resolve({
          error: err,
          errorCode: 'auth/native-bridge-error',
          errorMessage: 'Unable to open native Google Sign-In on this device.',
        });
      }
    }
  });
}

export const loginWithGoogle = async (): Promise<AuthActionResult> => {
  const diag = getFirebaseDiagnosticInfo();
  console.info('[Firebase Google Sign-In Attempt]', {
    runtimeOrigin: diag.runtimeOrigin,
    runtimeHostname: diag.runtimeHostname,
    projectId: diag.projectId,
    authDomain: diag.authDomain,
  });

  // On Android native builds, always use official native Google Sign-In flow (never embedded WebView OAuth)
  if (canUseNativeAndroidGoogleSignIn()) {
    return loginWithNativeAndroidGoogle();
  }

  // Prevent falling back to insecure embedded WebView OAuth if an older APK shell lacks native Google bridge
  if (isNativeAndroid() && Boolean((window as any).AndroidPlayerBridge)) {
    return {
      errorCode: 'auth/native-google-bridge-required',
      rawErrorCode: 'auth/native-google-bridge-required',
      errorMessage:
        'Please install the latest Android app build to use official native Google Sign-In, or sign in with Email & Password below.',
      rawErrorMessage: 'Android bridge lacks native Google Sign-In methods.',
    };
  }

  try {
    await ensureAuthPersistence();
    const result = await signInWithPopup(auth, googleProvider);
    await syncUserProfileToFirestore(result.user, 'google.com');
    return { user: result.user };
  } catch (error: any) {
    const mapped = mapFirebaseAuthError(error);
    const isTopLevelWindow =
      typeof window !== 'undefined' && window.self === window.top && !isNativeAndroid();

    // Only use redirect fallback on top-level mobile/desktop browsers when popup is blocked
    if (
      isTopLevelWindow &&
      (mapped.code === 'auth/popup-blocked' ||
        mapped.code === 'auth/operation-not-supported-in-this-environment')
    ) {
      try {
        await signInWithRedirect(auth, googleProvider);
        return { redirectStarted: true };
      } catch (redirectErr: any) {
        const redirectMapped = mapFirebaseAuthError(redirectErr);
        return {
          cancelled: redirectMapped.cancelled,
          error: redirectErr,
          errorCode: redirectMapped.code,
          rawErrorCode: redirectMapped.code,
          errorMessage: redirectMapped.message,
          rawErrorMessage: redirectMapped.rawMessage,
          isSetupIssue: redirectMapped.isSetupIssue,
          setupType: redirectMapped.setupType,
        };
      }
    }

    console.warn('[Firebase Google Sign-In Error]', {
      runtimeOrigin: diag.runtimeOrigin,
      runtimeHostname: diag.runtimeHostname,
      projectId: diag.projectId,
      authDomain: diag.authDomain,
      errorCode: mapped.code,
      errorMessage: mapped.rawMessage,
    });
    return {
      cancelled: mapped.cancelled,
      error,
      errorCode: mapped.code,
      rawErrorCode: mapped.code,
      errorMessage: mapped.message,
      rawErrorMessage: mapped.rawMessage,
      isSetupIssue: mapped.isSetupIssue,
      setupType: mapped.setupType,
    };
  }
};

export const signInWithEmailPassword = async (
  email: string,
  password: string
): Promise<AuthActionResult> => {
  const diag = getFirebaseDiagnosticInfo();
  try {
    await ensureAuthPersistence();
    const result = await signInWithEmailAndPassword(auth, email.trim(), password);
    await syncUserProfileToFirestore(result.user, 'password');
    return { user: result.user };
  } catch (error: any) {
    const mapped = mapFirebaseAuthError(error);
    console.warn('[Firebase Email Sign-In Error]', {
      runtimeOrigin: diag.runtimeOrigin,
      projectId: diag.projectId,
      authDomain: diag.authDomain,
      errorCode: mapped.code,
      errorMessage: mapped.rawMessage,
    });
    return {
      error,
      errorCode: mapped.code,
      rawErrorCode: mapped.code,
      errorMessage: mapped.message,
      rawErrorMessage: mapped.rawMessage,
      isSetupIssue: mapped.isSetupIssue,
      setupType: mapped.setupType,
    };
  }
};

export const signUpWithEmailPassword = async (
  fullName: string,
  email: string,
  password: string
): Promise<AuthActionResult> => {
  const diag = getFirebaseDiagnosticInfo();
  try {
    await ensureAuthPersistence();
    const result = await createUserWithEmailAndPassword(auth, email.trim(), password);
    const trimmedName = fullName.trim();
    if (trimmedName) {
      try {
        await updateProfile(result.user, { displayName: trimmedName });
      } catch {}
    }
    await syncUserProfileToFirestore(result.user, 'password');
    return { user: result.user };
  } catch (error: any) {
    const mapped = mapFirebaseAuthError(error);
    console.warn('[Firebase Email Sign-Up Error]', {
      runtimeOrigin: diag.runtimeOrigin,
      projectId: diag.projectId,
      authDomain: diag.authDomain,
      errorCode: mapped.code,
      errorMessage: mapped.rawMessage,
    });
    return {
      error,
      errorCode: mapped.code,
      rawErrorCode: mapped.code,
      errorMessage: mapped.message,
      rawErrorMessage: mapped.rawMessage,
      isSetupIssue: mapped.isSetupIssue,
      setupType: mapped.setupType,
    };
  }
};

export const sendPasswordReset = async (email: string): Promise<AuthActionResult> => {
  try {
    await sendPasswordResetEmail(auth, email.trim());
    return {};
  } catch (error: any) {
    const mapped = mapFirebaseAuthError(error);
    return {
      error,
      errorCode: mapped.code,
      rawErrorCode: mapped.code,
      errorMessage: mapped.message,
      rawErrorMessage: mapped.rawMessage,
      isSetupIssue: mapped.isSetupIssue,
      setupType: mapped.setupType,
    };
  }
};

export const updateUserDisplayName = async (
  displayName: string
): Promise<AuthActionResult> => {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return { errorMessage: 'You must be signed in to update your profile.' };
  }
  const cleanName = displayName.trim().slice(0, 120);
  if (!cleanName) {
    return { errorMessage: 'Display name cannot be empty.' };
  }
  try {
    await updateProfile(currentUser, { displayName: cleanName });
    await currentUser.reload().catch(() => {});
    await syncUserProfileToFirestore(auth.currentUser || currentUser);
    return { user: auth.currentUser || currentUser };
  } catch (error: any) {
    const mapped = mapFirebaseAuthError(error);
    return { error, errorCode: mapped.code, errorMessage: mapped.message };
  }
};

export const changeUserPassword = async (
  currentPassword: string,
  newPassword: string
): Promise<AuthActionResult> => {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email) {
    return { errorMessage: 'No active email account found.' };
  }
  if (!hasPasswordProvider(currentUser)) {
    return {
      errorMessage:
        'Password changes are managed through Google for Google Sign-In accounts.',
    };
  }
  if (newPassword.length < 6) {
    return { errorMessage: 'New password must be at least 6 characters long.' };
  }
  try {
    const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
    await reauthenticateWithCredential(currentUser, credential);
    await updatePassword(currentUser, newPassword);
    return { user: currentUser };
  } catch (error: any) {
    const mapped = mapFirebaseAuthError(error);
    return { error, errorCode: mapped.code, errorMessage: mapped.message };
  }
};

export const sendEmailVerificationLink = async (): Promise<AuthActionResult> => {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return { errorMessage: 'You must be signed in first.' };
  }
  try {
    await sendEmailVerification(currentUser);
    return {};
  } catch (error: any) {
    const mapped = mapFirebaseAuthError(error);
    return { error, errorCode: mapped.code, errorMessage: mapped.message };
  }
};

export function hasPasswordProvider(user: User | null | undefined): boolean {
  if (!user || !Array.isArray(user.providerData)) return false;
  return user.providerData.some((p) => p.providerId === 'password');
}

export function getLinkedProviderLabels(user: User | null | undefined): string[] {
  if (!user || !Array.isArray(user.providerData)) return [];
  const labels = user.providerData.map((p) => {
    if (p.providerId === 'google.com') return 'Google';
    if (p.providerId === 'password') return 'Email & Password';
    if (p.providerId === 'phone') return 'Phone';
    return p.providerId;
  });
  return Array.from(new Set(labels));
}

export const logout = async (): Promise<void> => {
  clearLegacySessionStorage();
  try {
    localStorage.removeItem('admin_unlocked_session');
  } catch {}
  try {
    (window as any).AndroidPlayerBridge?.signOutNativeGoogle?.();
  } catch {}
  await signOut(auth);
};
