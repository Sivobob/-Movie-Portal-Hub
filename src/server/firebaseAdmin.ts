import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const projectId =
  (firebaseConfig as any).projectId ||
  process.env.FIREBASE_PROJECT_ID ||
  'movie-portal-apk';

// Initialize Firebase Admin
const app =
  getApps().length === 0
    ? initializeApp({
        projectId,
        storageBucket: (firebaseConfig as any).storageBucket || undefined,
      })
    : getApp();

const rawDbId = String((firebaseConfig as any).firestoreDatabaseId || '').trim();
const databaseId = rawDbId && rawDbId !== '(default)' ? rawDbId : undefined;

export const adminAuth = getAuth(app);
export const adminDb = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
export default app;

