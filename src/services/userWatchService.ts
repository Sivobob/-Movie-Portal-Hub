import { collection, doc, getDocs, getDoc, setDoc, deleteDoc, addDoc, serverTimestamp, query, orderBy } from 'firebase/firestore';
import { db } from '../firebase';

export interface WatchHistoryItem {
  movieId: string;
  title: string;
  posterUrl: string;
  backdropUrl?: string;
  streamingUrl: string;
  progress: number; // 0 to 100 percentage
  duration?: number;
  currentTime?: number;
  seasonIndex?: number;
  episodeIndex?: number;
  episodeTitle?: string;
  displayCategory?: string;
  updatedAt?: any;
  movieData?: any;
}

export interface MyListItem {
  movieId: string;
  title: string;
  posterUrl: string;
  displayCategory?: string;
  addedAt?: any;
  movieData?: any;
}

import {
  isFirestoreWriteAllowed,
  checkAndHandleQuotaError,
  guardedFirestoreWrite,
} from './firestoreQuotaService';

export async function saveWatchProgress(
  userId: string,
  movie: any,
  currentTime: number,
  duration: number,
  seasonIndex?: number,
  episodeIndex?: number
) {
  if (!userId || !movie) return;
  const movieId = movie.id || movie.imdbId || 'unknown';
  const progress = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const resolvedSeasonIdx = typeof seasonIndex === 'number' ? seasonIndex : (typeof movie.seasonIndex === 'number' ? movie.seasonIndex : undefined);
  const resolvedEpisodeIdx = typeof episodeIndex === 'number' ? episodeIndex : (typeof movie.episodeIndex === 'number' ? movie.episodeIndex : undefined);

  const payload: Record<string, any> = {
    movieId,
    title: movie.title || 'Untitled',
    posterUrl: movie.posterUrl || movie.backdropUrl || '',
    backdropUrl: movie.backdropUrl || movie.posterUrl || '',
    streamingUrl: movie.streamingUrl || movie.seasons?.[0]?.episodes?.[0]?.streamUrl || '',
    progress,
    currentTime,
    duration,
    displayCategory: movie.displayCategory || movie.originalCategory || 'Movie',
    updatedAt: serverTimestamp(),
    movieData: movie,
  };
  if (typeof resolvedSeasonIdx === 'number') payload.seasonIndex = resolvedSeasonIdx;
  if (typeof resolvedEpisodeIdx === 'number') payload.episodeIndex = resolvedEpisodeIdx;

  if (isFirestoreWriteAllowed()) {
    const ref = doc(db, 'users', userId, 'watch_history', movieId);
    await guardedFirestoreWrite(() => setDoc(ref, payload, { merge: true }));
  }

  // Also save locally as fallback
  try {
    const localKey = `movie_portal_history_${userId}`;
    const existing = JSON.parse(localStorage.getItem(localKey) || '[]');
    const filtered = existing.filter((item: any) => item.movieId !== movieId);
    filtered.unshift({ ...payload, updatedAt: Date.now() });
    localStorage.setItem(localKey, JSON.stringify(filtered.slice(0, 20)));
    window.dispatchEvent(new CustomEvent('mp_watch_history_updated'));
  } catch (e) {}
}

export async function fetchWatchHistory(userId: string): Promise<WatchHistoryItem[]> {
  if (!userId) return [];
  let remoteItems: WatchHistoryItem[] = [];
  if (isFirestoreWriteAllowed()) {
    try {
      const ref = collection(db, 'users', userId, 'watch_history');
      const q = query(ref, orderBy('updatedAt', 'desc'));
      const snap = await getDocs(q);
      if (!snap.empty) {
        remoteItems = snap.docs.map((d) => d.data() as WatchHistoryItem);
      }
    } catch (e) {
      checkAndHandleQuotaError(e);
    }
  }

  let localItems: WatchHistoryItem[] = [];
  try {
    const localKey = `movie_portal_history_${userId}`;
    const parsed = JSON.parse(localStorage.getItem(localKey) || '[]');
    if (Array.isArray(parsed)) localItems = parsed;
  } catch (e) {}

  if (remoteItems.length === 0) return localItems;
  if (localItems.length === 0) return remoteItems;

  const merged = new Map<string, WatchHistoryItem>();
  for (const item of localItems) {
    if (item?.movieId) merged.set(item.movieId, item);
  }
  for (const item of remoteItems) {
    if (item?.movieId) merged.set(item.movieId, item);
  }
  return Array.from(merged.values());
}

export async function removeWatchHistoryItem(userId: string, movieId: string) {
  if (!userId || !movieId) return;
  if (isFirestoreWriteAllowed()) {
    const ref = doc(db, 'users', userId, 'watch_history', movieId);
    await guardedFirestoreWrite(() => deleteDoc(ref));
  }

  try {
    const localKey = `movie_portal_history_${userId}`;
    const existing = JSON.parse(localStorage.getItem(localKey) || '[]');
    const filtered = existing.filter((item: any) => item.movieId !== movieId);
    localStorage.setItem(localKey, JSON.stringify(filtered));
    window.dispatchEvent(new CustomEvent('mp_watch_history_updated'));
  } catch (e) {}
}

export async function addToMyList(userId: string, movie: any) {
  if (!userId || !movie) return;
  const movieId = movie.id || movie.imdbId || 'unknown';
  const payload = {
    movieId,
    title: movie.title || 'Untitled',
    posterUrl: movie.posterUrl || movie.backdropUrl || '',
    displayCategory: movie.displayCategory || movie.originalCategory || 'Movie',
    addedAt: serverTimestamp(),
    movieData: movie,
  };

  if (isFirestoreWriteAllowed()) {
    const ref = doc(db, 'users', userId, 'my_list', movieId);
    await guardedFirestoreWrite(() => setDoc(ref, payload, { merge: true }));
  }

  try {
    const localKey = `movie_portal_mylist_${userId}`;
    const existing = JSON.parse(localStorage.getItem(localKey) || '[]');
    if (!existing.some((item: any) => item.movieId === movieId)) {
      existing.unshift(payload);
      localStorage.setItem(localKey, JSON.stringify(existing));
    }
    window.dispatchEvent(new CustomEvent('mp_mylist_updated'));
  } catch (e) {}
}

export async function removeFromMyList(userId: string, movieId: string) {
  if (!userId || !movieId) return;
  if (isFirestoreWriteAllowed()) {
    const ref = doc(db, 'users', userId, 'my_list', movieId);
    await guardedFirestoreWrite(() => deleteDoc(ref));
  }

  try {
    const localKey = `movie_portal_mylist_${userId}`;
    const existing = JSON.parse(localStorage.getItem(localKey) || '[]');
    const filtered = existing.filter((item: any) => item.movieId !== movieId);
    localStorage.setItem(localKey, JSON.stringify(filtered));
    window.dispatchEvent(new CustomEvent('mp_mylist_updated'));
  } catch (e) {}
}

export async function fetchMyList(userId: string): Promise<MyListItem[]> {
  if (!userId) return [];
  if (isFirestoreWriteAllowed()) {
    try {
      const ref = collection(db, 'users', userId, 'my_list');
      const snap = await getDocs(ref);
      if (!snap.empty) {
        return snap.docs.map((d) => d.data() as MyListItem);
      }
    } catch (e) {
      checkAndHandleQuotaError(e);
    }
  }

  try {
    const localKey = `movie_portal_mylist_${userId}`;
    return JSON.parse(localStorage.getItem(localKey) || '[]');
  } catch (e) {
    return [];
  }
}

export async function saveUserRating(userId: string, movieId: string, rating: number) {
  if (!userId || !movieId) return;
  const payload = {
    movieId,
    rating,
    updatedAt: serverTimestamp(),
  };

  if (isFirestoreWriteAllowed()) {
    const ref = doc(db, 'users', userId, 'ratings', movieId);
    await guardedFirestoreWrite(() => setDoc(ref, payload, { merge: true }));
  }

  try {
    localStorage.setItem(`movie_rating_${userId}_${movieId}`, String(rating));
  } catch (e) {}
}

export async function getUserRating(userId: string, movieId: string): Promise<number | null> {
  if (!userId || !movieId) return null;
  if (isFirestoreWriteAllowed()) {
    try {
      const ref = doc(db, 'users', userId, 'ratings', movieId);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        return (snap.data() as any).rating ?? null;
      }
    } catch (e) {
      checkAndHandleQuotaError(e);
    }
  }

  try {
    const val = localStorage.getItem(`movie_rating_${userId}_${movieId}`);
    return val ? Number(val) : null;
  } catch (e) {
    return null;
  }
}

export async function submitContentReport(
  userId: string,
  reportData: {
    movieId: string;
    movieTitle: string;
    reason: string;
    details?: string;
  }
) {
  const payload = {
    ...reportData,
    userId: userId || 'anonymous',
    createdAt: serverTimestamp(),
    status: 'pending',
  };

  if (isFirestoreWriteAllowed()) {
    await guardedFirestoreWrite(() => addDoc(collection(db, 'reports'), payload));
  }

  try {
    const existing = JSON.parse(localStorage.getItem('movie_portal_reports') || '[]');
    existing.unshift({ ...payload, createdAt: new Date().toISOString() });
    localStorage.setItem('movie_portal_reports', JSON.stringify(existing.slice(0, 30)));
  } catch (e) {}
}

export interface MyLikeItem {
  movieId: string;
  title: string;
  posterUrl: string;
  displayCategory?: string;
  likedAt?: any;
  movieData?: any;
}

export async function addToMyLikes(userId: string, movie: any) {
  if (!userId || !movie) return;
  const movieId = movie.id || movie.imdbId || 'unknown';
  const payload = {
    movieId,
    title: movie.title || 'Untitled',
    posterUrl: movie.posterUrl || movie.backdropUrl || '',
    displayCategory: movie.displayCategory || movie.originalCategory || 'Movie',
    likedAt: serverTimestamp(),
    movieData: movie,
  };

  if (isFirestoreWriteAllowed()) {
    const ref = doc(db, 'users', userId, 'likes', movieId);
    await guardedFirestoreWrite(() => setDoc(ref, payload, { merge: true }));
  }

  try {
    const localKey = `movie_portal_likes_${userId}`;
    const existing = JSON.parse(localStorage.getItem(localKey) || '[]');
    if (!existing.some((item: any) => item.movieId === movieId)) {
      existing.unshift(payload);
      localStorage.setItem(localKey, JSON.stringify(existing));
    }
  } catch (e) {}
}

export async function removeFromMyLikes(userId: string, movieId: string) {
  if (!userId || !movieId) return;
  if (isFirestoreWriteAllowed()) {
    const ref = doc(db, 'users', userId, 'likes', movieId);
    await guardedFirestoreWrite(() => deleteDoc(ref));
  }

  try {
    const localKey = `movie_portal_likes_${userId}`;
    const existing = JSON.parse(localStorage.getItem(localKey) || '[]');
    const filtered = existing.filter((item: any) => item.movieId !== movieId);
    localStorage.setItem(localKey, JSON.stringify(filtered));
  } catch (e) {}
}

export async function fetchMyLikes(userId: string): Promise<MyLikeItem[]> {
  if (!userId) return [];
  if (isFirestoreWriteAllowed()) {
    try {
      const ref = collection(db, 'users', userId, 'likes');
      const snap = await getDocs(ref);
      if (!snap.empty) {
        return snap.docs.map((d) => d.data() as MyLikeItem);
      }
    } catch (e) {
      checkAndHandleQuotaError(e);
    }
  }

  try {
    const localKey = `movie_portal_likes_${userId}`;
    return JSON.parse(localStorage.getItem(localKey) || '[]');
  } catch (e) {
    return [];
  }
}

export async function clearWatchHistory(userId: string) {
  if (!userId) return;
  if (isFirestoreWriteAllowed()) {
    await guardedFirestoreWrite(async () => {
      const ref = collection(db, 'users', userId, 'watch_history');
      const snap = await getDocs(ref);
      await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
    });
  }

  try {
    localStorage.removeItem(`movie_portal_history_${userId}`);
  } catch (e) {}
}

export async function isMovieWatchedByUser(userId: string, movieId: string): Promise<boolean> {
  if (!userId || !movieId) return false;
  if (isFirestoreWriteAllowed()) {
    try {
      const ref = doc(db, 'users', userId, 'user_watched', movieId);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        return Boolean((snap.data() as any)?.watched ?? true);
      }
    } catch (e) {
      checkAndHandleQuotaError(e);
    }
  }

  try {
    const localKey = `movie_portal_user_watched_${userId}`;
    const list = JSON.parse(localStorage.getItem(localKey) || '[]');
    return Array.isArray(list) && list.includes(movieId);
  } catch {
    return false;
  }
}

export async function setMovieWatchedByUser(
  userId: string,
  movie: any,
  watched: boolean
): Promise<void> {
  if (!userId || !movie) return;
  const movieId = movie.id || movie.imdbId || 'unknown';
  if (!movieId || movieId === 'unknown') return;

  if (isFirestoreWriteAllowed()) {
    const ref = doc(db, 'users', userId, 'user_watched', movieId);
    if (watched) {
      await guardedFirestoreWrite(() =>
        setDoc(
          ref,
          {
            movieId,
            title: movie.title || 'Untitled',
            watched: true,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        )
      );
    } else {
      await guardedFirestoreWrite(() => deleteDoc(ref));
    }
  }

  try {
    const localKey = `movie_portal_user_watched_${userId}`;
    const existing = JSON.parse(localStorage.getItem(localKey) || '[]');
    const arr = Array.isArray(existing) ? existing.filter((id: string) => id !== movieId) : [];
    if (watched) arr.unshift(movieId);
    localStorage.setItem(localKey, JSON.stringify(arr.slice(0, 500)));
  } catch {}
}

export interface UserReviewItem {
  id: string;
  movieId: string;
  userId: string;
  reviewerName: string;
  rating: number; // 1 to 5 stars
  comment: string;
  createdAtMs: number;
}

export async function saveUserReview(
  userId: string,
  movieId: string,
  data: { rating: number; comment: string; reviewerName: string }
): Promise<UserReviewItem> {
  const safeRating = Math.max(1, Math.min(5, Math.round(Number(data.rating) || 5)));
  const cleanName = String(data.reviewerName || 'Viewer').trim() || 'Viewer';
  const cleanComment = String(data.comment || '').trim();
  const nowMs = Date.now();

  const reviewItem: UserReviewItem = {
    id: `${userId}_${movieId}`,
    movieId,
    userId,
    reviewerName: cleanName,
    rating: safeRating,
    comment: cleanComment,
    createdAtMs: nowMs,
  };

  if (userId && movieId) {
    if (isFirestoreWriteAllowed()) {
      const ref = doc(db, 'users', userId, 'reviews', movieId);
      await guardedFirestoreWrite(() =>
        setDoc(
          ref,
          {
            ...reviewItem,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        )
      );
    }
    await saveUserRating(userId, movieId, safeRating).catch(() => {});

    try {
      const localKey = `movie_portal_reviews_${movieId}`;
      const existing = JSON.parse(localStorage.getItem(localKey) || '[]');
      const filtered = Array.isArray(existing)
        ? existing.filter((r: any) => r.userId !== userId)
        : [];
      filtered.unshift(reviewItem);
      localStorage.setItem(localKey, JSON.stringify(filtered.slice(0, 50)));
    } catch {}
  }

  return reviewItem;
}

export async function deleteUserReview(userId: string, movieId: string): Promise<void> {
  if (!userId || !movieId) return;
  if (isFirestoreWriteAllowed()) {
    const ref = doc(db, 'users', userId, 'reviews', movieId);
    await guardedFirestoreWrite(() => deleteDoc(ref));
  }
  try {
    const localKey = `movie_portal_reviews_${movieId}`;
    const existing = JSON.parse(localStorage.getItem(localKey) || '[]');
    const filtered = Array.isArray(existing)
      ? existing.filter((r: any) => r.userId !== userId)
      : [];
    localStorage.setItem(localKey, JSON.stringify(filtered));
  } catch {}
}

export async function fetchMovieReviews(userId: string, movieId: string): Promise<UserReviewItem[]> {
  if (!movieId) return [];
  const mergedMap = new Map<string, UserReviewItem>();

  try {
    const localKey = `movie_portal_reviews_${movieId}`;
    const localList = JSON.parse(localStorage.getItem(localKey) || '[]');
    if (Array.isArray(localList)) {
      for (const item of localList) {
        if (item && item.userId) {
          mergedMap.set(item.userId, item);
        }
      }
    }
  } catch {}

  if (userId && isFirestoreWriteAllowed()) {
    try {
      const ref = doc(db, 'users', userId, 'reviews', movieId);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const d = snap.data() as any;
        const createdAtMs =
          typeof d.createdAtMs === 'number'
            ? d.createdAtMs
            : d.updatedAt?.toMillis?.() || Date.now();
        mergedMap.set(userId, {
          id: d.id || `${userId}_${movieId}`,
          movieId,
          userId,
          reviewerName: String(d.reviewerName || 'Viewer'),
          rating: Number(d.rating || 5),
          comment: String(d.comment || ''),
          createdAtMs,
        });
      }
    } catch (e) {
      checkAndHandleQuotaError(e);
    }
  }

  return Array.from(mergedMap.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function fetchMyReviews(userId: string): Promise<UserReviewItem[]> {
  if (!userId) return [];
  const merged = new Map<string, UserReviewItem>();

  if (isFirestoreWriteAllowed()) {
    try {
      const ref = collection(db, 'users', userId, 'reviews');
      const snap = await getDocs(ref);
      for (const d of snap.docs) {
        const data = d.data() as any;
        const movieId = String(data.movieId || d.id || '').trim();
        if (!movieId) continue;
        const createdAtMs =
          typeof data.createdAtMs === 'number'
            ? data.createdAtMs
            : data.updatedAt?.toMillis?.() || Date.now();
        merged.set(movieId, {
          id: data.id || `${userId}_${movieId}`,
          movieId,
          userId,
          reviewerName: String(data.reviewerName || 'Viewer'),
          rating: Number(data.rating || 5),
          comment: String(data.comment || ''),
          createdAtMs,
        });
      }
    } catch (e) {
      checkAndHandleQuotaError(e);
    }
  }

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith('movie_portal_reviews_')) continue;
      const list = JSON.parse(localStorage.getItem(key) || '[]');
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (item && item.userId === userId && item.movieId && !merged.has(item.movieId)) {
          merged.set(item.movieId, item);
        }
      }
    }
  } catch {}

  return Array.from(merged.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
}

