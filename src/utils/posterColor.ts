import { Capacitor } from '@capacitor/core';
import { buildApiUrl, getRemoteTranscodeBackendUrl } from './apiConfig';

export interface MovieThemePalette {
  topFadeRgb: string;   // e.g. "78, 34, 24"
  midBgRgb: string;     // e.g. "52, 22, 16"
  bottomBgRgb: string;  // e.g. "16, 10, 9"
}

export const DEFAULT_MOVIE_PALETTE: MovieThemePalette = {
  topFadeRgb: '34, 34, 40',
  midBgRgb: '20, 20, 24',
  bottomBgRgb: '10, 10, 12',
};

const ALLOWED_PROXY_HOST_RE = /^https?:\/\/([^/]*\.)?(media-amazon\.com|media-imdb\.com|images-amazon\.com|wikimedia\.org|image\.tmdb\.org|images\.unsplash\.com|static\.toiimg\.com|mzstatic\.com|tvmaze\.com|myanimelist\.net)\//i;

const paletteCache = new Map<string, MovieThemePalette>();

function resolveCorsSafeImageUrl(rawUrl?: string | null): string {
  const s = String(rawUrl || '').trim();
  if (!s || s === 'N/A') return '';
  if (s.startsWith('/') || s.startsWith('data:') || s.startsWith('blob:')) return s;

  const isNative = Capacitor.isNativePlatform();
  const remoteBackend = isNative ? getRemoteTranscodeBackendUrl() : '';
  if (ALLOWED_PROXY_HOST_RE.test(s) && (!isNative || remoteBackend)) {
    const proxyPath = `/api/metadata/poster-proxy?url=${encodeURIComponent(s)}`;
    return isNative && remoteBackend ? `${remoteBackend}${proxyPath}` : buildApiUrl(proxyPath);
  }
  return s;
}

export function extractPosterPalette(imageUrl?: string | null): Promise<MovieThemePalette> {
  const raw = String(imageUrl || '').trim();
  if (!raw || raw === 'N/A') return Promise.resolve(DEFAULT_MOVIE_PALETTE);

  const cached = paletteCache.get(raw);
  if (cached) return Promise.resolve(cached);

  const corsUrl = resolveCorsSafeImageUrl(raw);
  if (!corsUrl || typeof document === 'undefined') {
    return Promise.resolve(DEFAULT_MOVIE_PALETTE);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeout = setTimeout(() => resolve(DEFAULT_MOVIE_PALETTE), 3500);

    img.onload = () => {
      clearTimeout(timeout);
      try {
        const canvas = document.createElement('canvas');
        const size = 24;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(DEFAULT_MOVIE_PALETTE);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Score pixels to prefer rich atmospheric cinematic tones while ignoring pure white/black
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let totalWeight = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 180) continue;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (r + g + b) / 3;
          const sat = max > 0 ? (max - min) / max : 0;

          // Ignore washed-out white background & pitch-black pixels
          if (lum > 230 || lum < 18) continue;

          const weight = 0.4 + sat * 2.4;
          sumR += r * weight;
          sumG += g * weight;
          sumB += b * weight;
          totalWeight += weight;
        }

        if (totalWeight <= 0) {
          resolve(DEFAULT_MOVIE_PALETTE);
          return;
        }

        const avgR = sumR / totalWeight;
        const avgG = sumG / totalWeight;
        const avgB = sumB / totalWeight;

        // Normalize into deep rich cinematic gradient stops matching Reference Screenshot 1
        const maxC = Math.max(avgR, avgG, avgB, 1);
        const targetPeak = 92;
        const scale = Math.min(1.15, targetPeak / maxC);

        const topR = Math.max(16, Math.min(115, Math.round(avgR * scale)));
        const topG = Math.max(14, Math.min(100, Math.round(avgG * scale)));
        const topB = Math.max(14, Math.min(105, Math.round(avgB * scale)));

        const midR = Math.max(12, Math.round(topR * 0.62));
        const midG = Math.max(10, Math.round(topG * 0.62));
        const midB = Math.max(12, Math.round(topB * 0.62));

        const botR = Math.max(8, Math.round(topR * 0.24));
        const botG = Math.max(8, Math.round(topG * 0.24));
        const botB = Math.max(9, Math.round(topB * 0.24));

        const palette: MovieThemePalette = {
          topFadeRgb: `${topR}, ${topG}, ${topB}`,
          midBgRgb: `${midR}, ${midG}, ${midB}`,
          bottomBgRgb: `${botR}, ${botG}, ${botB}`,
        };
        paletteCache.set(raw, palette);
        resolve(palette);
      } catch {
        resolve(DEFAULT_MOVIE_PALETTE);
      }
    };

    img.onerror = () => {
      clearTimeout(timeout);
      resolve(DEFAULT_MOVIE_PALETTE);
    };

    img.src = corsUrl;
  });
}
