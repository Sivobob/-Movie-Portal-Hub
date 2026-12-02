import React, { useEffect, useRef } from 'react';

export interface MovieHubIntroProps {
  onComplete: () => void;
  title?: string;
  isSeries?: boolean;
  seasonNumber?: number;
  episodeLabel?: string;
}

// ---------------------------------------------------------------------------
// Original Web Audio API Sound Design for Movie Hub Cinematic Intro
// Matches the cinematic cadence: deep sub-bass swell, signature impact boom,
// and prismatic light ribbon riser. 100% original, zero external network requests.
// ---------------------------------------------------------------------------
class CinematicAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private isDestroyed = false;

  public init() {
    if (this.ctx || typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.9, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
    } catch {}
  }

  public async play() {
    this.init();
    if (!this.ctx || !this.masterGain || this.isDestroyed) return;
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        return;
      }
    }

    const t = this.ctx.currentTime;
    const mg = this.masterGain;

    try {
      // 1. Pre-impact Tension Swell (0.0s – 1.0s)
      const subOsc = this.ctx.createOscillator();
      const subGain = this.ctx.createGain();
      const subFilter = this.ctx.createBiquadFilter();

      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(32, t);
      subOsc.frequency.exponentialRampToValueAtTime(54, t + 0.95);

      subFilter.type = 'lowpass';
      subFilter.frequency.setValueAtTime(75, t);
      subFilter.frequency.exponentialRampToValueAtTime(130, t + 0.95);

      subGain.gain.setValueAtTime(0.0001, t);
      subGain.gain.linearRampToValueAtTime(0.35, t + 0.85);
      subGain.gain.exponentialRampToValueAtTime(0.01, t + 1.05);

      subOsc.connect(subFilter);
      subFilter.connect(subGain);
      subGain.connect(mg);

      subOsc.start(t);
      subOsc.stop(t + 1.1);

      // 2. The Signature Cinematic Impact Boom (strikes at t + 1.0s)
      const hitTime = t + 1.0;

      // Heavy Sub Drop
      const boomOsc = this.ctx.createOscillator();
      const boomGain = this.ctx.createGain();
      boomOsc.type = 'sine';
      boomOsc.frequency.setValueAtTime(140, hitTime);
      boomOsc.frequency.exponentialRampToValueAtTime(36, hitTime + 0.55);

      boomGain.gain.setValueAtTime(0.95, hitTime);
      boomGain.gain.exponentialRampToValueAtTime(0.0001, hitTime + 2.2);

      boomOsc.connect(boomGain);
      boomGain.connect(mg);

      boomOsc.start(hitTime);
      boomOsc.stop(hitTime + 2.3);

      // Crystalline Harmonic Resonance Chord (D5, A5, D6)
      const harmonicFreqs = [587.33, 880.0, 1174.66];
      harmonicFreqs.forEach((freq, idx) => {
        if (!this.ctx) return;
        const bellOsc = this.ctx.createOscillator();
        const bellGain = this.ctx.createGain();

        bellOsc.type = idx === 0 ? 'triangle' : 'sine';
        bellOsc.frequency.setValueAtTime(freq, hitTime);

        const bellVol = 0.14 / (idx + 1);
        bellGain.gain.setValueAtTime(bellVol, hitTime);
        bellGain.gain.exponentialRampToValueAtTime(0.00001, hitTime + 1.9);

        bellOsc.connect(bellGain);
        bellGain.connect(mg);

        bellOsc.start(hitTime);
        bellOsc.stop(hitTime + 2.0);
      });

      // 3. Ribbon Spectrum Light Tunnel Riser & Whoosh (1.2s – 3.2s)
      const bufferSize = this.ctx.sampleRate * 2.2;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      const whiteNoise = this.ctx.createBufferSource();
      whiteNoise.buffer = noiseBuffer;

      const bandpass = this.ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.Q.setValueAtTime(3.8, hitTime + 0.2);
      bandpass.frequency.setValueAtTime(260, hitTime + 0.2);
      bandpass.frequency.exponentialRampToValueAtTime(3400, hitTime + 2.1);

      const noiseGain = this.ctx.createGain();
      noiseGain.gain.setValueAtTime(0.0001, hitTime + 0.2);
      noiseGain.gain.linearRampToValueAtTime(0.28, hitTime + 1.5);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, hitTime + 2.3);

      whiteNoise.connect(bandpass);
      bandpass.connect(noiseGain);
      noiseGain.connect(mg);

      whiteNoise.start(hitTime + 0.2);
      whiteNoise.stop(hitTime + 2.35);
    } catch {}
  }

  public destroy() {
    this.isDestroyed = true;
    try {
      if (this.ctx && this.ctx.state !== 'closed') {
        this.ctx.close().catch(() => {});
      }
    } catch {}
    this.ctx = null;
    this.masterGain = null;
  }
}

// ---------------------------------------------------------------------------
// Prismatic Ribbon Spectrum Definition
// Exact palette from Netflix 2019 identity reference
// ---------------------------------------------------------------------------
const SPECTRUM_COLORS = [
  '#E50914', // Netflix/Movie Hub Pure Crimson
  '#FF1E27', // Bright Ruby
  '#B80D17', // Dark Crimson
  '#FF007F', // Vivid Magenta
  '#E11D48', // Electric Rose
  '#EC4899', // Hot Pink
  '#D946EF', // Fuchsia
  '#8B5CF6', // Royal Violet
  '#7C3AED', // Deep Purple
  '#6366F1', // Indigo
  '#00F0FF', // Electric Cyan
  '#06B6D4', // Deep Cyan
  '#0EA5E9', // Sky Azure
  '#38BDF8', // Light Blue
  '#FFB800', // Golden Amber
  '#F59E0B', // Warm Amber
  '#FBBF24', // Yellow Gold
  '#10B981', // Emerald
  '#34D399', // Mint Green
  '#FFFFFF', // Specular Light
];

interface MicroRibbon {
  // Stroke index on letter M:
  // 0: Left vertical pillar
  // 1: Left diagonal
  // 2: Right diagonal
  // 3: Right vertical pillar
  stroke: 0 | 1 | 2 | 3;
  // Normalized offset across stroke width (-0.5 to 0.5)
  u: number;
  // Normalized offset along stroke length (0 to 1)
  v: number;
  // Base 3D depth in tunnel
  depthZ: number;
  // Extension speed along Z axis
  zSpeed: number;
  // Lateral dispersion angle during camera plunge
  dispersionX: number;
  dispersionY: number;
  // Ribbon visual dimensions
  width: number;
  length: number;
  // Color properties
  color: string;
  initialRed: string;
  alpha: number;
}

export default function MovieHubIntro({
  onComplete,
  title,
  isSeries,
  seasonNumber,
  episodeLabel,
}: MovieHubIntroProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<CinematicAudioEngine | null>(null);
  const completedRef = useRef(false);

  // Initialize and trigger audio
  useEffect(() => {
    const audio = new CinematicAudioEngine();
    audioRef.current = audio;
    audio.play().catch(() => {});

    return () => {
      audio.destroy();
      audioRef.current = null;
    };
  }, []);

  // Main High-Precision Canvas 2D + 3D Perspective Animation Engine
  // Total Duration: 4400ms (4.4 seconds), matching the Netflix 2019 reference timing
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId: number;
    const startTime = performance.now();
    const TOTAL_DURATION_MS = 4400;

    const resizeCanvas = () => {
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.floor(rect.width * dpr);
      canvas.height = Math.floor(rect.height * dpr);
    };
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    // Build 280+ micro-ribbons mapped to the 4 ribbon bars of the letter "M"
    const NUM_RIBBONS = 280;
    const ribbons: MicroRibbon[] = Array.from({ length: NUM_RIBBONS }, (_, i) => {
      const stroke = (i % 4) as 0 | 1 | 2 | 3;
      const spectrumColor = SPECTRUM_COLORS[i % SPECTRUM_COLORS.length];
      const initialRed =
        stroke === 1
          ? '#FF1E27'
          : stroke === 2
          ? '#E50914'
          : stroke === 0
          ? '#B80D17'
          : '#8C060D';

      return {
        stroke,
        u: (Math.random() - 0.5) * 0.96,
        v: Math.random(),
        depthZ: Math.random() * 2400 + 100,
        zSpeed: Math.random() * 0.6 + 0.8,
        dispersionX: (Math.random() - 0.5) * 2.2,
        dispersionY: (Math.random() - 0.5) * 1.8,
        width: Math.random() * 4.5 + 2.0,
        length: Math.random() * 280 + 120,
        color: spectrumColor,
        initialRed,
        alpha: Math.random() * 0.35 + 0.65,
      };
    });

    // Helper: calculate 2D coordinates for an anchor point on the letter "M"
    const getStrokeAnchor = (
      stroke: 0 | 1 | 2 | 3,
      u: number, // Across ribbon width (-0.5 to 0.5)
      v: number, // Along ribbon length (0 to 1)
      cx: number,
      cy: number,
      mW: number,
      mH: number,
      stemW: number
    ) => {
      const top = cy - mH / 2;
      const btm = cy + mH / 2;
      const left = cx - mW / 2;
      const right = cx + mW / 2;
      const apexY = cy + mH * 0.30; // Center apex valley of "M"

      switch (stroke) {
        case 0: { // Left vertical pillar
          const x = left + stemW * 0.5 + u * stemW;
          const y = top + v * (btm - top);
          return { x, y };
        }
        case 1: { // Left diagonal (top-left down to center apex)
          const startX = left + stemW * 0.5;
          const startY = top;
          const endX = cx;
          const endY = apexY;
          const bx = startX + v * (endX - startX);
          const by = startY + v * (endY - startY);
          // Perpendicular offset for ribbon thickness
          const dx = endX - startX;
          const dy = endY - startY;
          const len = Math.hypot(dx, dy) || 1;
          const nx = -dy / len;
          const ny = dx / len;
          return { x: bx + nx * u * stemW, y: by + ny * u * stemW };
        }
        case 2: { // Right diagonal (center apex up to top-right)
          const startX = cx;
          const startY = apexY;
          const endX = right - stemW * 0.5;
          const endY = top;
          const bx = startX + v * (endX - startX);
          const by = startY + v * (endY - startY);
          const dx = endX - startX;
          const dy = endY - startY;
          const len = Math.hypot(dx, dy) || 1;
          const nx = -dy / len;
          const ny = dx / len;
          return { x: bx + nx * u * stemW, y: by + ny * u * stemW };
        }
        case 3: { // Right vertical pillar
          const x = right - stemW * 0.5 + u * stemW;
          const y = top + v * (btm - top);
          return { x, y };
        }
      }
    };

    const renderFrame = (now: number) => {
      const elapsed = now - startTime;

      if (elapsed >= TOTAL_DURATION_MS) {
        if (!completedRef.current) {
          completedRef.current = true;
          onComplete();
        }
        return;
      }

      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2 - h * 0.035;

      // Base letter M dimensions
      const baseSize = Math.min(w * 0.44, h * 0.48, 340);
      const mW = baseSize * 0.95;
      const mH = baseSize * 0.88;
      const stemW = mW * 0.22;

      // 1. Pure cinematic black background
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      // Phase Timing (Netflix 2019 reference timing curve):
      // 0.0s – 1.0s: The monolithic red M stands in darkness, gentle slow push-in
      // 1.0s – 1.6s: Impact boom! M fractures and unfolds into prismatic ribbons
      // 1.6s – 3.2s: Camera plunges FORWARD into the M, ribbons stretch into 3D light corridor
      // 3.2s – 4.0s: Camera breaks through into black; "MOVIE HUB" wordmark gleams
      // 4.0s – 4.4s: Seamless dissolve to black -> instant playback starts
      const tSec = elapsed / 1000;

      // Camera Z-Position:
      // 0 to 1.0s: z = 0 (subtle scale 1.0 -> 1.06)
      // 1.0s to 3.4s: z accelerates from 0 to 2200 (plunging through the letter)
      let camZ = 0;
      let initialPushScale = 1.0;

      if (tSec < 1.0) {
        initialPushScale = 1.0 + tSec * 0.06;
      } else {
        initialPushScale = 1.06;
        const plungeProg = Math.min(1, (tSec - 1.0) / 2.3);
        // Exponential plunge acceleration
        camZ = Math.pow(plungeProg, 2.3) * 2300;
      }

      // Spectrum color blend factor:
      // 0 at t < 1.0s (100% crimson red)
      // 1 at t >= 1.5s (full vibrant prismatic colors)
      const spectrumProg = Math.min(1, Math.max(0, (tSec - 1.0) / 0.5));

      // Perspective camera focal length
      const FOCAL = 700;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(initialPushScale, initialPushScale);
      ctx.translate(-cx, -cy);

      // ---------------------------------------------------------------------
      // PHASE 1: SOLID RED CAPITAL "M" (Visible during 0.0s – 1.5s)
      // ---------------------------------------------------------------------
      const solidFadeOut = Math.max(0, 1 - Math.max(0, (tSec - 1.1) / 0.45));
      if (solidFadeOut > 0) {
        ctx.globalAlpha = solidFadeOut;

        // Ambient Volumetric Red Halo behind M
        const haloRad = Math.max(mW, mH) * 1.25;
        const haloGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, haloRad);
        haloGrad.addColorStop(0, 'rgba(229, 9, 20, 0.22)');
        haloGrad.addColorStop(0.5, 'rgba(184, 13, 23, 0.08)');
        haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = haloGrad;
        ctx.fillRect(cx - haloRad, cy - haloRad, haloRad * 2, haloRad * 2);

        const top = cy - mH / 2;
        const btm = cy + mH / 2;
        const left = cx - mW / 2;
        const right = cx + mW / 2;
        const apexY = cy + mH * 0.30;
        const centerInnerApexY = top + mH * 0.15;

        // Stroke 1: Left Vertical Pillar (Deep Shadow Crimson)
        const gLeftPillar = ctx.createLinearGradient(left, top, left + stemW, btm);
        gLeftPillar.addColorStop(0, '#B80D17');
        gLeftPillar.addColorStop(0.5, '#E50914');
        gLeftPillar.addColorStop(1, '#8C060D');
        ctx.fillStyle = gLeftPillar;
        ctx.beginPath();
        ctx.moveTo(left, top);
        ctx.lineTo(left + stemW, top);
        ctx.lineTo(left + stemW, btm);
        ctx.lineTo(left, btm);
        ctx.closePath();
        ctx.fill();

        // Stroke 4: Right Vertical Pillar
        const gRightPillar = ctx.createLinearGradient(right - stemW, top, right, btm);
        gRightPillar.addColorStop(0, '#D40A13');
        gRightPillar.addColorStop(0.5, '#E50914');
        gRightPillar.addColorStop(1, '#7A040A');
        ctx.fillStyle = gRightPillar;
        ctx.beginPath();
        ctx.moveTo(right - stemW, top);
        ctx.lineTo(right, top);
        ctx.lineTo(right, btm);
        ctx.lineTo(right - stemW, btm);
        ctx.closePath();
        ctx.fill();

        // Stroke 2: Left Diagonal (Radiant Ruby)
        const gLeftDiag = ctx.createLinearGradient(left, top, cx, apexY);
        gLeftDiag.addColorStop(0, '#FF2E36');
        gLeftDiag.addColorStop(0.6, '#E50914');
        gLeftDiag.addColorStop(1, '#99080F');
        ctx.fillStyle = gLeftDiag;
        ctx.beginPath();
        ctx.moveTo(left, top);
        ctx.lineTo(left + stemW * 1.05, top);
        ctx.lineTo(cx + stemW * 0.2, apexY);
        ctx.lineTo(cx - stemW * 0.2, apexY);
        ctx.closePath();
        ctx.fill();

        // Stroke 3: Right Diagonal
        const gRightDiag = ctx.createLinearGradient(cx, apexY, right, top);
        gRightDiag.addColorStop(0, '#CC0810');
        gRightDiag.addColorStop(0.5, '#E50914');
        gRightDiag.addColorStop(1, '#FF2E36');
        ctx.fillStyle = gRightDiag;
        ctx.beginPath();
        ctx.moveTo(cx - stemW * 0.2, apexY);
        ctx.lineTo(cx + stemW * 0.2, apexY);
        ctx.lineTo(right, top);
        ctx.lineTo(right - stemW * 1.05, top);
        ctx.closePath();
        ctx.fill();

        // Center Negative Triangular Space
        ctx.fillStyle = '#000000';
        ctx.beginPath();
        ctx.moveTo(left + stemW, top);
        ctx.lineTo(cx, centerInnerApexY);
        ctx.lineTo(right - stemW, top);
        ctx.closePath();
        ctx.fill();

        // Crisp Beveled Specular Highlights
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.beginPath();
        ctx.moveTo(left, top);
        ctx.lineTo(left, btm);
        ctx.moveTo(right, top);
        ctx.lineTo(right, btm);
        ctx.moveTo(left + stemW, top);
        ctx.lineTo(cx, apexY);
        ctx.lineTo(right - stemW, top);
        ctx.stroke();

        ctx.globalAlpha = 1.0;
      }

      // ---------------------------------------------------------------------
      // PHASE 2 & 3: 3D PRISMATIC RIBBON LIGHT TUNNEL (Netflix 2019 Climax)
      // ---------------------------------------------------------------------
      if (tSec >= 1.0 && tSec <= 3.8) {
        ctx.globalCompositeOperation = 'screen'; // Luminous optical light blending

        // Sort ribbons back-to-front for proper 3D perspective layering
        const sortedRibbons = [...ribbons].sort((a, b) => {
          const zA = a.depthZ - camZ;
          const zB = b.depthZ - camZ;
          return zB - zA;
        });

        sortedRibbons.forEach((ribbon) => {
          // Current Z depth relative to advancing camera
          const relativeZ = ribbon.depthZ - camZ;

          // If ribbon is behind camera, discard or fade out
          if (relativeZ < -150) return;

          // 3D Perspective Projection
          const scale = FOCAL / (FOCAL + Math.max(1, relativeZ));

          // Base anchor on letter "M"
          const anchor = getStrokeAnchor(
            ribbon.stroke,
            ribbon.u,
            ribbon.v,
            cx,
            cy,
            mW,
            mH,
            stemW
          );

          // As camera advances, ribbons stretch outward from center
          const stretchFactor = Math.max(0, (tSec - 1.0) / 1.5);
          const lateralX = ribbon.dispersionX * stretchFactor * mW * 0.45;
          const lateralY = ribbon.dispersionY * stretchFactor * mH * 0.35;

          const projX = cx + (anchor.x - cx + lateralX) * scale;
          const projY = cy + (anchor.y - cy + lateralY) * scale;

          // Ribbon dimensions scaled with perspective
          const rH = ribbon.length * scale * (1 + stretchFactor * 1.5);
          const rW = ribbon.width * scale * (1 + stretchFactor * 0.8);

          // Color transition: pure red -> rich prismatic spectrum
          const ribbonColor = spectrumProg > 0.5 ? ribbon.color : ribbon.initialRed;

          // Fade out as camera approaches/passes the ribbon
          let alpha = ribbon.alpha;
          if (relativeZ < 200) {
            alpha *= Math.max(0, relativeZ / 200);
          }
          // Global tunnel fade out towards phase 4
          if (tSec > 3.0) {
            alpha *= Math.max(0, 1 - (tSec - 3.0) / 0.7);
          }

          if (alpha <= 0.01) return;

          // Luminous vertical light strip with glowing gradient edges
          const grad = ctx.createLinearGradient(projX, projY - rH / 2, projX, projY + rH / 2);
          grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
          grad.addColorStop(0.2, ribbonColor);
          grad.addColorStop(0.5, '#FFFFFF'); // Hot white core
          grad.addColorStop(0.8, ribbonColor);
          grad.addColorStop(1, 'rgba(255, 255, 255, 0)');

          ctx.fillStyle = grad;
          ctx.globalAlpha = Math.min(1, alpha * 1.15);

          // Draw the vertical spectral strip
          ctx.beginPath();
          ctx.rect(projX - rW / 2, projY - rH / 2, rW, rH);
          ctx.fill();
        });

        // Central Impact Flash Flare (1.0s – 1.4s)
        if (tSec >= 1.0 && tSec <= 1.45) {
          const flashProg = (tSec - 1.0) / 0.45;
          const flashAlpha = Math.sin(flashProg * Math.PI) * 0.85;
          const flashRad = mW * (0.5 + flashProg * 1.2);
          const flashGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, flashRad);
          flashGrad.addColorStop(0, `rgba(255, 255, 255, ${flashAlpha})`);
          flashGrad.addColorStop(0.35, `rgba(229, 9, 20, ${flashAlpha * 0.7})`);
          flashGrad.addColorStop(0.7, `rgba(139, 92, 246, ${flashAlpha * 0.3})`);
          flashGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

          ctx.fillStyle = flashGrad;
          ctx.beginPath();
          ctx.arc(cx, cy, flashRad, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1.0;
      }

      ctx.restore();

      // ---------------------------------------------------------------------
      // PHASE 4: "MOVIE HUB" BRAND REVEAL (3.2s – 4.1s)
      // ---------------------------------------------------------------------
      if (tSec >= 3.2 && tSec <= 4.2) {
        const brandProg = Math.min(1, (tSec - 3.2) / 0.55);
        const brandAlpha = brandProg * Math.max(0, 1 - Math.max(0, (tSec - 3.85) / 0.35));

        ctx.save();
        ctx.globalAlpha = brandAlpha;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const fontSize = Math.max(16, Math.min(w * 0.052, 28));
        const letterSpacingPx = Math.floor(fontSize * 0.45);
        ctx.font = `900 ${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;

        // Crimson halo glow behind wordmark
        ctx.shadowColor = 'rgba(229, 9, 20, 0.75)';
        ctx.shadowBlur = 22;
        ctx.fillStyle = '#FFFFFF';

        const brandText = 'MOVIE HUB';
        const chars = brandText.split('');
        const charWidths = chars.map((ch) => ctx.measureText(ch).width);
        const totalW = charWidths.reduce((a, b) => a + b, 0) + (chars.length - 1) * letterSpacingPx;

        let curX = cx - totalW / 2;
        chars.forEach((ch, idx) => {
          ctx.fillText(ch, curX + charWidths[idx] / 2, cy);
          curX += charWidths[idx] + letterSpacingPx;
        });

        // Content subtitle (Episode or Movie title)
        if (title && brandProg > 0.4) {
          ctx.shadowBlur = 0;
          ctx.globalAlpha = brandAlpha * 0.75;
          const subFontSize = Math.max(11, Math.min(w * 0.026, 13));
          ctx.font = `600 ${subFontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';

          const epTag =
            isSeries && seasonNumber !== undefined && episodeLabel
              ? `S${String(seasonNumber).padStart(2, '0')} · E${episodeLabel}`
              : '';
          const displaySub = [epTag, title].filter(Boolean).join(' — ');
          ctx.fillText(displaySub, cx, cy + fontSize * 1.5);
        }

        ctx.restore();
      }

      // ---------------------------------------------------------------------
      // PHASE 5: DISSOLVE TO BLACK (4.1s – 4.4s) -> VIDEO STARTS
      // ---------------------------------------------------------------------
      if (tSec >= 4.05) {
        const exitAlpha = Math.min(1, (tSec - 4.05) / 0.35);
        ctx.fillStyle = `rgba(0, 0, 0, ${exitAlpha})`;
        ctx.fillRect(0, 0, w, h);
      }

      animId = requestAnimationFrame(renderFrame);
    };

    animId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resizeCanvas);
    };
  }, [onComplete, title, isSeries, seasonNumber, episodeLabel]);

  // Trap and absorb 100% of touches, gestures, and clicks so the intro CANNOT be dismissed early
  const absorbEvent = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={containerRef}
      onClick={absorbEvent}
      onMouseDown={absorbEvent}
      onMouseUp={absorbEvent}
      onPointerDown={absorbEvent}
      onPointerUp={absorbEvent}
      onPointerMove={absorbEvent}
      onTouchStart={absorbEvent}
      onTouchMove={absorbEvent}
      onTouchEnd={absorbEvent}
      onContextMenu={absorbEvent}
      className="fixed inset-0 z-[120] w-full h-[100dvh] bg-black text-white flex items-center justify-center overflow-hidden select-none pointer-events-auto touch-none cursor-default"
      aria-label="Movie Hub Cinematic Intro"
      role="region"
    >
      {/* 60fps / 120fps Canvas rendering the monolithic red M unfolding into the prismatic ribbon light corridor */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full block bg-black pointer-events-none"
      />
    </div>
  );
}
