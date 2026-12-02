import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getStorage } from 'firebase/storage';
import {
  Firestore,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  hydrateFirestoreQuotaStatus,
  isFirestoreWriteAllowed,
  isQuotaErrorLike,
  markFirestoreQuotaExhausted,
} from './services/firestoreQuotaService';

const app = initializeApp(firebaseConfig);

// Initialize Firestore with long-polling transport and memory-first cache
// to avoid WebChannel failures and prevent stale mutation retry loops when quota is exceeded.
const config = firebaseConfig as any;
const rawDatabaseId = String(config.firestoreDatabaseId || '').trim();
const databaseId: string | undefined =
  rawDatabaseId && rawDatabaseId !== '(default)' ? rawDatabaseId : undefined;

// Cleanup any old failed Firestore IndexedDB mutation queues from previous sessions (never delete Firebase Auth persistence!)
if (typeof window !== 'undefined' && window.indexedDB && !isFirestoreWriteAllowed()) {
  try {
    if (window.indexedDB.databases) {
      window.indexedDB.databases().then((dbs) => {
        dbs.forEach((d) => {
          const dbName = String(d.name || '');
          const lower = dbName.toLowerCase();
          if (
            dbName &&
            lower.startsWith('firestore') &&
            !lower.includes('auth') &&
            !lower.includes('localstorage')
          ) {
            try { window.indexedDB.deleteDatabase(dbName); } catch {}
          }
        });
      }).catch(() => {});
    }
  } catch {}
}

function createFirestoreInstance(): Firestore {
  const isBrowser = typeof window !== 'undefined';
  const transportSettings = isBrowser
    ? { experimentalForceLongPolling: true, ignoreUndefinedProperties: true }
    : { ignoreUndefinedProperties: true };

  if (isBrowser) {
    // When quota is exhausted, always use memoryLocalCache so that failed writes are not persisted
    // into IndexedDB to replay repeatedly across page refreshes.
    try {
      return databaseId
        ? initializeFirestore(
            app,
            {
              ...transportSettings,
              localCache: memoryLocalCache(),
            },
            databaseId
          )
        : initializeFirestore(app, {
            ...transportSettings,
            localCache: memoryLocalCache(),
          });
    } catch {
      return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
    }
  }

  try {
    return databaseId
      ? initializeFirestore(app, transportSettings, databaseId)
      : initializeFirestore(app, transportSettings);
  } catch {
    return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  }
}

export const firebaseApp = app;

export function getFirebaseDiagnosticInfo() {
  return {
    runtimeOrigin: typeof window !== 'undefined' ? window.location.origin : 'server',
    runtimeHostname: typeof window !== 'undefined' ? window.location.hostname : 'server',
    projectId: String(app.options.projectId || (firebaseConfig as any).projectId || ''),
    authDomain: String(app.options.authDomain || (firebaseConfig as any).authDomain || ''),
    firestoreDatabaseId: String((firebaseConfig as any).firestoreDatabaseId || '(default)'),
    storageBucket: String(app.options.storageBucket || (firebaseConfig as any).storageBucket || ''),
    appId: String(app.options.appId || (firebaseConfig as any).appId || ''),
  };
}

if (typeof window !== 'undefined') {
  const diag = getFirebaseDiagnosticInfo();
  console.info('[Firebase Auth Diagnostics]', {
    runtimeOrigin: diag.runtimeOrigin,
    runtimeHostname: diag.runtimeHostname,
    projectId: diag.projectId,
    authDomain: diag.authDomain,
    firestoreDatabaseId: diag.firestoreDatabaseId,
    storageBucket: diag.storageBucket,
  });
}

export const db: Firestore = createFirestoreInstance();

export const auth = getAuth(app);

export const storage = getStorage(app);

// Validate Firestore connectivity on startup only if write quota is normal
async function testConnection() {
  if (typeof window === 'undefined') return;
  if (navigator.onLine === false) return;
  await hydrateFirestoreQuotaStatus().catch(() => true);
  if (!isFirestoreWriteAllowed()) return;
  try {
    await getDocFromServer(doc(db, 'app_config', 'connection')).catch(() => {});
  } catch {}
}
testConnection();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

export function handleFirestoreError(
  error: unknown, 
  operationType: OperationType, 
  path: string | null,
  shouldThrow: boolean = false
) {
  const errMsg = error instanceof Error ? error.message : String(error);
  if (isQuotaErrorLike(error)) {
    markFirestoreQuotaExhausted(error);
    return;
  }

  const errInfo: FirestoreErrorInfo = {
    error: errMsg,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.warn('[Firestore Notice]', JSON.stringify(errInfo));
  if (shouldThrow) {
    throw new Error(JSON.stringify(errInfo));
  }
}

