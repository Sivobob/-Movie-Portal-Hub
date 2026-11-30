import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const config = firebaseConfig as any;
const projectId = String(config.projectId || 'movie-portal-apk').trim();
const rawDbId = String(config.firestoreDatabaseId || '(default)').trim();
const databaseId = rawDbId && rawDbId !== '(default)' ? rawDbId : undefined;
const app = getApps().length === 0 ? initializeApp({ projectId }) : getApp();
const db = databaseId ? getFirestore(app, databaseId) : getFirestore(app);

async function runRestDelete() {
  console.log('Fetching movies collection via Firestore REST API...');
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${rawDbId || '(default)'}/documents/movies?pageSize=300`;
  const res = await fetch(url);
  if (!res.ok) {
    console.error('Failed to fetch movies via REST:', await res.text());
    return;
  }
  const data = await res.json();
  const docs = Array.isArray(data.documents) ? data.documents : [];
  console.log(`Found ${docs.length} documents in movies collection.`);

  let deleted = 0;
  for (const doc of docs) {
    const name = doc.name; // projects/.../databases/.../documents/movies/DOC_ID
    const fields = doc.fields || {};
    const title = String(fields.title?.stringValue || '').toLowerCase();
    const cat = String(fields.category?.stringValue || '').toLowerCase();
    
    if (title.includes('mushoku') || title.includes('jobless reincarnation') || cat.includes('mushoku')) {
      console.log(`Deleting: ${name} (${fields.title?.stringValue})`);
      const delUrl = `https://firestore.googleapis.com/v1/${name}`;
      const delRes = await fetch(delUrl, { method: 'DELETE' });
      if (delRes.ok) {
        deleted++;
      } else {
        console.error(`Failed to delete ${name}:`, await delRes.text());
      }
    }
  }
  console.log(`Successfully deleted ${deleted} Mushoku Tensei documents.`);
}

runRestDelete().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
