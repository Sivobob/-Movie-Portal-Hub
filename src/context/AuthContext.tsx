import { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  AuthActionResult,
  clearLegacySessionStorage,
  ensureAuthPersistence,
  loginWithGoogle as serviceLoginWithGoogle,
  signInWithEmailPassword as serviceSignInWithEmailPassword,
  signUpWithEmailPassword as serviceSignUpWithEmailPassword,
  sendPasswordReset as serviceSendPasswordReset,
  updateUserDisplayName as serviceUpdateUserDisplayName,
  changeUserPassword as serviceChangeUserPassword,
  sendEmailVerificationLink as serviceSendEmailVerificationLink,
  syncUserProfileToFirestore,
  logout as serviceLogout,
} from '../services/authService';

export const AUTHORIZED_ADMIN_EMAILS = [
  'riteshdahiyajaat00@gmail.com',
  'adityaantil260@gmail.com',
  'amandabasladpuriya@gmail.com',
  'movieboxproapk007711@gmail.com',
  'movieboxproapp0011@gmail.com',
];

export function isAuthorizedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.toLowerCase().trim();
  return AUTHORIZED_ADMIN_EMAILS.includes(normalized);
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isAdmin: boolean;
  customClaimAdmin: boolean;
  firestoreAdminDocExists: boolean;
  lastError: string | null;
  domainError: boolean;
  refreshAdminStatus: () => Promise<void>;
  refreshCurrentUser: () => Promise<void>;
  setDomainError: (val: boolean) => void;
  signInWithGoogle: () => Promise<AuthActionResult>;
  signInWithEmailPassword: (email: string, password: string) => Promise<AuthActionResult>;
  signUpWithEmailPassword: (fullName: string, email: string, password: string) => Promise<AuthActionResult>;
  sendPasswordReset: (email: string) => Promise<AuthActionResult>;
  updateProfileName: (displayName: string) => Promise<AuthActionResult>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<AuthActionResult>;
  sendVerificationEmail: () => Promise<AuthActionResult>;
  handleLogout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  isAdmin: false,
  customClaimAdmin: false,
  firestoreAdminDocExists: false,
  lastError: null,
  domainError: false,
  refreshAdminStatus: async () => {},
  refreshCurrentUser: async () => {},
  setDomainError: () => {},
  signInWithGoogle: async () => ({}),
  signInWithEmailPassword: async () => ({}),
  signUpWithEmailPassword: async () => ({}),
  sendPasswordReset: async () => ({}),
  updateProfileName: async () => ({}),
  changePassword: async () => ({}),
  sendVerificationEmail: async () => ({}),
  handleLogout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [customClaimAdmin, setCustomClaimAdmin] = useState(false);
  const [firestoreAdminDocExists, setFirestoreAdminDocExists] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [domainError, setDomainError] = useState(false);
  const [, setProfileRevision] = useState(0);

  const checkUserAdminStatus = async (currentUser: User, forceRefresh = false) => {
    try {
      const emailMatch = isAuthorizedAdminEmail(currentUser.email);
      if (!emailMatch) {
        setIsAdmin(false);
        setCustomClaimAdmin(false);
        setFirestoreAdminDocExists(false);
        setLastError(null);
        return;
      }

      let claimVal = false;
      try {
        const tokenResult = await currentUser.getIdTokenResult(forceRefresh);
        claimVal = !!tokenResult.claims.admin;
      } catch (claimErr: any) {
        console.warn('Could not fetch custom claims:', claimErr);
      }
      setCustomClaimAdmin(claimVal);

      let docExists = false;
      try {
        const adminDoc = await getDoc(doc(db, 'admins', currentUser.uid));
        docExists = adminDoc.exists();
      } catch (fsErr: any) {
        console.warn('Firestore admin doc lookup error:', fsErr);
      }
      setFirestoreAdminDocExists(docExists);

      setIsAdmin(true);
      setLastError(null);
    } catch (err: any) {
      console.error('checkUserAdminStatus error:', err);
      setLastError(err?.message || 'Admin status verification error');
      setIsAdmin(isAuthorizedAdminEmail(currentUser.email));
    }
  };

  const signInWithGoogle = async (): Promise<AuthActionResult> => {
    setLastError(null);
    const res = await serviceLoginWithGoogle();
    if (res.setupType === 'unauthorized-domain') {
      setDomainError(true);
    }
    if (res.errorMessage && !res.cancelled) {
      setLastError(res.errorMessage);
    }
    if (res.user) {
      setUser(res.user);
      await checkUserAdminStatus(res.user);
    }
    return res;
  };

  const signInWithEmailPassword = async (
    email: string,
    password: string
  ): Promise<AuthActionResult> => {
    setLastError(null);
    const res = await serviceSignInWithEmailPassword(email, password);
    if (res.errorMessage) {
      setLastError(res.errorMessage);
    }
    if (res.user) {
      setUser(res.user);
      await checkUserAdminStatus(res.user);
    }
    return res;
  };

  const signUpWithEmailPassword = async (
    fullName: string,
    email: string,
    password: string
  ): Promise<AuthActionResult> => {
    setLastError(null);
    const res = await serviceSignUpWithEmailPassword(fullName, email, password);
    if (res.errorMessage) {
      setLastError(res.errorMessage);
    }
    if (res.user) {
      setUser(res.user);
      await checkUserAdminStatus(res.user);
    }
    return res;
  };

  const sendPasswordReset = async (email: string): Promise<AuthActionResult> => {
    return serviceSendPasswordReset(email);
  };

  const updateProfileName = async (displayName: string): Promise<AuthActionResult> => {
    const res = await serviceUpdateUserDisplayName(displayName);
    if (res.user) {
      setUser(auth.currentUser || res.user);
      setProfileRevision((prev) => prev + 1);
    }
    return res;
  };

  const changePassword = async (
    currentPassword: string,
    newPassword: string
  ): Promise<AuthActionResult> => {
    return serviceChangeUserPassword(currentPassword, newPassword);
  };

  const sendVerificationEmail = async (): Promise<AuthActionResult> => {
    return serviceSendEmailVerificationLink();
  };

  const refreshCurrentUser = async () => {
    if (auth.currentUser) {
      await auth.currentUser.reload().catch(() => {});
      setUser(auth.currentUser);
      setProfileRevision((prev) => prev + 1);
    }
  };

  const handleLogout = async () => {
    try {
      await serviceLogout();
    } catch (e) {
      console.warn('Signout warning:', e);
    }
    setUser(null);
    setIsAdmin(false);
    setCustomClaimAdmin(false);
    setFirestoreAdminDocExists(false);
    setLastError(null);
  };

  const refreshAdminStatus = async () => {
    if (auth.currentUser) {
      await checkUserAdminStatus(auth.currentUser, true);
    }
  };

  useEffect(() => {
    clearLegacySessionStorage();
    ensureAuthPersistence().catch(() => {});

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (currentUser) {
        setUser(currentUser);
        syncUserProfileToFirestore(currentUser).catch(() => {});
        await checkUserAdminStatus(currentUser);
      } else {
        setUser(null);
        setIsAdmin(false);
        setCustomClaimAdmin(false);
        setFirestoreAdminDocExists(false);
        setLastError(null);
      }
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAdmin,
        customClaimAdmin,
        firestoreAdminDocExists,
        lastError,
        domainError,
        refreshAdminStatus,
        refreshCurrentUser,
        setDomainError,
        signInWithGoogle,
        signInWithEmailPassword,
        signUpWithEmailPassword,
        sendPasswordReset,
        updateProfileName,
        changePassword,
        sendVerificationEmail,
        handleLogout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
