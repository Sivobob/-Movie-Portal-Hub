import React, { useEffect, useRef, useState, useCallback } from 'react';
import { FastForward, Volume2, VolumeX } from 'lucide-react';

export interface MovieHubIntroProps {
  onComplete: () => void;
  title?: string;
  isSeries?: boolean;
  seasonNumber?: number;
  episodeLabel?: string;
}

// ---------------------------------------------------------------------------
// Synthesized Cinematic Audio Engine (Original Web Audio API Sound Design)
// Generates deep sub-bass cinema swell, prismatic ribbon riser, and heavy impact boom.
// 100% original, zero external assets, no copyrighted audio.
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
      this.masterGain.gain.setValueAtTime(0.85, this.ctx.currentTime);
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
      // 1. Deep Sub-bass Cinematic Swell (0.0s - 2.0s)
      const subOsc = this.ctx.createOscillator();
      const subGain = this.ctx.createGain();
      const subFilter = this.ctx.createBiquadFilter();

      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(34, t);
      subOsc.frequency.exponentialRampToValueAtTime(56, t + 1.8);

      subFilter.type = 'lowpass';
      subFilter.frequency.setValueAtTime(80, t);
      subFilter.frequency.exponentialRampToValueAtTime(140, t + 1.8);

      subGain.gain.setValueAtTime(0.0001, t);
      subGain.gain.linearRampToValueAtTime(0.38, t + 1.6);
      subGain.gain.exponentialRampToValueAtTime(0.01, t + 2.1);

      subOsc.connect(subFilter);
      subFilter.connect(subGain);
      subGain.connect(mg);

      subOsc.start(t);
      subOsc.stop(t + 2.2);

      // 2. Chromatic Light Ribbons Whoosh / Riser (0.8s - 2.0s)
      const bufferSize = this.ctx.sampleRate * 1.5;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      const whiteNoise = this.ctx.createBufferSource();
      whiteNoise.buffer = noiseBuffer;

      const bandpass = this.ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.Q.setValueAtTime(4.5, t + 0.6);
      bandpass.frequency.setValueAtTime(320, t + 0.6);
      bandpass.frequency.exponentialRampToValueAtTime(3200, t + 1.95);

      const noiseGain = this.ctx.createGain();
      noiseGain.gain.setValueAtTime(0.0001, t + 0.6);
      noiseGain.gain.linearRampToValueAtTime(0.24, t + 1.8);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, t + 2.1);

      whiteNoise.connect(bandpass);
      bandpass.connect(noiseGain);
      noiseGain.connect(mg);

      whiteNoise.start(t + 0.6);
      whiteNoise.stop(t + 2.15);

      // 3. Signature Movie Hub Logo Fusion Impact Boom (hits at exactly 2.0s)
      const hitTime = t + 2.0;

      // Heavy Sub Impact Body
      const boomOsc = this.ctx.createOscillator();
      const boomGain = this.ctx.createGain();
      boomOsc.type = 'sine';
      boomOsc.frequency.setValueAtTime(130, hitTime);
      boomOsc.frequency.exponentialRampToValueAtTime(38, hitTime + 0.45);

      boomGain.gain.setValueAtTime(0.85, hitTime);
      boomGain.gain.exponentialRampToValueAtTime(0.0001, hitTime + 1.8);

      boomOsc.connect(boomGain);
      boomGain.connect(mg);

      boomOsc.start(hitTime);
      boomOsc.stop(hitTime + 1.9);

      // Metallic / Crystalline Resonance Ring
      const bellFreqs = [587.33, 880.0, 1174.66]; // D5, A5, D6 harmonic chord
      bellFreqs.forEach((freq, idx) => {
        if (!this.ctx) return;
        const bellOsc = this.ctx.createOscillator();
        const bellGain = this.ctx.createGain();

        bellOsc.type = idx === 0 ? 'triangle' : 'sine';
        bellOsc.frequency.setValueAtTime(freq, hitTime);

        const bellVol = 0.12 / (idx + 1);
        bellGain.gain.setValueAtTime(bellVol, hitTime);
        bellGain.gain.exponentialRampToValueAtTime(0.00001, hitTime + 1.6);

        bellOsc.connect(bellGain);
        bellGain.connect(mg);

        bellOsc.start(hitTime);
        bellOsc.stop(hitTime + 1.7);
      });
    } catch {}
  }

  public setMuted(muted: boolean) {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(muted ? 0 : 0.85, this.ctx.currentTime);
    }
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
// Ribbon / Light Strip Definition
// ---------------------------------------------------------------------------
interface LightRibbon {
  x: number; // Normalized -1 to 1
  y: number;
  z: number; // 3D depth
  length: number;
  width: number;
  speed: number;
  color: string;
  glowColor: string;
  targetStroke: 0 | 1 | 2 | 3; // 0: Left pillar, 1: Left diag, 2: Right diag, 3: Right pillar
  targetProgress: number; // 0 to 1 along the stroke
  driftAngle: number;
  alpha: number;
}

const PRISMATIC_PALETTE = [
  { color: '#E50914', glow: 'rgba(229, 9, 20, 0.75)' },    // Cinematic Crimson
  { color: '#FF1E27', glow: 'rgba(255, 30, 39, 0.8)' },    // Ruby Red
  { color: '#EC4899', glow: 'rgba(236, 72, 153, 0.7)' },   // Hot Magenta
  { color: '#8B5CF6', glow: 'rgba(139, 92, 246, 0.7)' },   // Deep Violet
  { color: '#06B6D4', glow: 'rgba(6, 182, 212, 0.7)' },    // Electric Cyan
  { color: '#38BDF8', glow: 'rgba(56, 189, 248, 0.65)' },  // Sky Azure
  { color: '#F59E0B', glow: 'rgba(245, 158, 11, 0.7)' },   // Warm Amber Gold
  { color: '#10B981', glow: 'rgba(16, 185, 129, 0.6)' },   // Emerald Shimmer
  { color: '#D946EF', glow: 'rgba(217, 70, 239, 0.7)' },   // Fuchsia
];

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
  const [isMuted, setIsMuted] = useState(false);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const completedRef = useRef(false);

  const finishIntro = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    setIsFadingOut(true);
    setTimeout(() => {
      onComplete();
    }, 280);
  }, [onComplete]);

  // Audio initialization
  useEffect(() => {
    const audio = new CinematicAudioEngine();
    audioRef.current = audio;
    audio.play().catch(() => {});

    return () => {
      audio.destroy();
      audioRef.current = null;
    };
  }, []);

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = !isMuted;
    setIsMuted(next);
    audioRef.current?.setMuted(next);
  };

  // Main Canvas Animation Loop (4.2 seconds)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId: number;
    const startTime = performance.now();
    const TOTAL_DURATION_MS = 4300; // 4.3s duration matching Netflix reference

    // Setup High-DPI canvas resolution
    const resizeCanvas = () => {
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.floor(rect.width * dpr);
      canvas.height = Math.floor(rect.height * dpr);
    };
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    // Generate 54 dynamic light ribbons with spectrum colors
    const ribbons: LightRibbon[] = Array.from({ length: 54 }, (_, i) => {
      const p = PRISMATIC_PALETTE[i % PRISMATIC_PALETTE.length];
      return {
        x: (Math.random() - 0.5) * 2.8,
        y: (Math.random() - 0.5) * 2.2,
        z: Math.random() * 900 + 100,
        length: Math.random() * 220 + 140,
        width: Math.random() * 5 + 2.5,
        speed: Math.random() * 320 + 260,
        color: p.color,
        glowColor: p.glow,
        targetStroke: (i % 4) as 0 | 1 | 2 | 3,
        targetProgress: Math.random(),
        driftAngle: Math.random() * Math.PI * 2,
        alpha: Math.random() * 0.45 + 0.55,
      };
    });

    // Helper: calculate 2D coordinate on the capital letter "M"
    // The "M" geometry is composed of 4 key segments:
    // Left stem, Left-down diagonal, Right-up diagonal, Right stem
    const getMStrokePoint = (
      stroke: 0 | 1 | 2 | 3,
      prog: number,
      cx: number,
      cy: number,
      mW: number,
      mH: number,
      stemW: number
    ) => {
      const top = cy - mH / 2;
      const btm = cy + mH / 2;
      const left = cx - mW / 2 + stemW / 2;
      const right = cx + mW / 2 - stemW / 2;
      const apexY = cy + mH * 0.32; // Central valley of "M"

      switch (stroke) {
        case 0: // Left vertical stem (top to bottom)
          return { x: left, y: top + prog * (btm - top) };
        case 1: // Left diagonal (top-left to center apex)
          return {
            x: left + prog * (cx - left),
            y: top + prog * (apexY - top),
          };
        case 2: // Right diagonal (center apex to top-right)
          return {
            x: cx + prog * (right - cx),
            y: apexY + prog * (top - apexY),
          };
        case 3: // Right vertical stem (top to bottom)
          return { x: right, y: top + prog * (btm - top) };
      }
    };

    const renderFrame = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / TOTAL_DURATION_MS);

      if (progress >= 1) {
        finishIntro();
        return;
      }

      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2 - h * 0.035; // Center slightly elevated for typography space

      // Dimensions of the Letter "M" (responsive, cinematic)
      const baseSize = Math.min(w * 0.42, h * 0.46, 320);
      const mW = baseSize * 0.94;
      const mH = baseSize * 0.88;
      const stemW = mW * 0.22;

      // 1. Pure cinematic black background with subtle deep radial vignette
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      // Phase boundaries (seconds):
      // 0.0s - 2.0s: Light ribbons surge and stream toward the screen
      // 2.0s - 2.6s: Convergence & Logo Fusion Impact (with specular flash)
      // 2.6s - 3.6s: Glowing solid "M" + "MOVIE HUB" wordmark reveal
      // 3.6s - 4.3s: Camera glide-in & dissolve into movie
      const ribbonConvergenceProgress = Math.min(1, Math.max(0, (elapsed - 600) / 1400));
      const fusionProgress = Math.min(1, Math.max(0, (elapsed - 1950) / 450));
      const brandRevealProgress = Math.min(1, Math.max(0, (elapsed - 2350) / 750));
      const finalZoomProgress = Math.min(1, Math.max(0, (elapsed - 3500) / 800));

      // Global Camera Scale (Smooth push-in effect at climax)
      const cameraScale = 1 + Math.pow(finalZoomProgress, 1.8) * 0.18;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(cameraScale, cameraScale);
      ctx.translate(-cx, -cy);

      // Ambient Central Glow behind M (awakens with ribbons)
      if (elapsed > 400) {
        const glowIntensity = Math.min(1, (elapsed - 400) / 1800);
        const rad = Math.max(mW, mH) * (1.1 + glowIntensity * 0.35);
        const bgGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        bgGlow.addColorStop(0, `rgba(229, 9, 20, ${0.14 * glowIntensity})`);
        bgGlow.addColorStop(0.5, `rgba(139, 92, 246, ${0.06 * glowIntensity})`);
        bgGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = bgGlow;
        ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
      }

      // ---------------------------------------------------------------------
      // 2. DRAW LIGHT RIBBONS / SPECTRUM STRIPS
      // ---------------------------------------------------------------------
      ctx.globalCompositeOperation = 'lighter'; // Additive blending for vivid light energy

      ribbons.forEach((ribbon, idx) => {
        // Perspective 3D calculation
        const zProg = Math.max(0, 1 - ribbonConvergenceProgress);
        const curZ = ribbon.z * zProg;
        const persp = 600 / (600 + Math.max(1, curZ));

        // Start coordinate from deep space
        const startX = cx + ribbon.x * w * 0.6 * persp;
        const startY = cy + ribbon.y * h * 0.5 * persp;

        // Target anchor point on letter "M"
        const targetPt = getMStrokePoint(
          ribbon.targetStroke,
          ribbon.targetProgress,
          cx,
          cy,
          mW,
          mH,
          stemW
        );

        // Smooth cubic blend from space onto the "M" geometry
        const ease = ribbonConvergenceProgress * ribbonConvergenceProgress * (3 - 2 * ribbonConvergenceProgress);
        const curX = startX + (targetPt.x - startX) * ease;
        const curY = startY + (targetPt.y - startY) * ease;

        // Vertical ribbon strip height & width scaling
        const rHeight = ribbon.length * (0.4 + 0.6 * persp);
        const rWidth = ribbon.width * (0.8 + 0.5 * persp);

        // Fade ribbons out after the logo fuses into solid M at ~2.3s
        const fadeAfterFusion = Math.max(0, 1 - Math.max(0, (elapsed - 2100) / 500));
        const ribbonAlpha = ribbon.alpha * Math.min(1, elapsed / 500) * fadeAfterFusion;

        if (ribbonAlpha <= 0.01) return;

        // Vertical gradient ribbon with glowing ends
        const ribbonGrad = ctx.createLinearGradient(curX, curY - rHeight / 2, curX, curY + rHeight / 2);
        ribbonGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
        ribbonGrad.addColorStop(0.2, ribbon.glowColor);
        ribbonGrad.addColorStop(0.5, ribbon.color);
        ribbonGrad.addColorStop(0.8, ribbon.glowColor);
        ribbonGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');

        ctx.fillStyle = ribbonGrad;
        ctx.globalAlpha = ribbonAlpha;

        // Draw curved vertical light trail
        ctx.beginPath();
        const curveOffset = Math.sin(elapsed * 0.003 + ribbon.driftAngle) * (1 - ease) * 35;
        ctx.moveTo(curX - rWidth / 2, curY - rHeight / 2);
        ctx.quadraticCurveTo(curX + curveOffset, curY, curX - rWidth / 2, curY + rHeight / 2);
        ctx.lineTo(curX + rWidth / 2, curY + rHeight / 2);
        ctx.quadraticCurveTo(curX + curveOffset + rWidth, curY, curX + rWidth / 2, curY - rHeight / 2);
        ctx.closePath();
        ctx.fill();
      });

      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;

      // ---------------------------------------------------------------------
      // 3. DRAW THE MONOLITHIC CINEMATIC CAPITAL "M"
      // ---------------------------------------------------------------------
      if (fusionProgress > 0) {
        const mAlpha = fusionProgress;
        ctx.globalAlpha = mAlpha;

        const top = cy - mH / 2;
        const btm = cy + mH / 2;
        const left = cx - mW / 2;
        const right = cx + mW / 2;
        const apexY = cy + mH * 0.32;
        const centerInnerApexY = top + mH * 0.16;

        // Outer & inner coordinate points for geometric bevelled "M"
        // Stroke 1: Left Vertical Pillar
        const leftPillarGrad = ctx.createLinearGradient(left, top, left + stemW, btm);
        leftPillarGrad.addColorStop(0, '#B30B13');
        leftPillarGrad.addColorStop(0.5, '#E50914');
        leftPillarGrad.addColorStop(1, '#8C060D');

        // Stroke 2: Left Diagonal
        const leftDiagGrad = ctx.createLinearGradient(left, top, cx, apexY);
        leftDiagGrad.addColorStop(0, '#FF2E36');
        leftDiagGrad.addColorStop(0.6, '#E50914');
        leftDiagGrad.addColorStop(1, '#99080F');

        // Stroke 3: Right Diagonal
        const rightDiagGrad = ctx.createLinearGradient(cx, apexY, right, top);
        rightDiagGrad.addColorStop(0, '#CC0810');
        rightDiagGrad.addColorStop(0.5, '#E50914');
        rightDiagGrad.addColorStop(1, '#FF2E36');

        // Stroke 4: Right Vertical Pillar
        const rightPillarGrad = ctx.createLinearGradient(right - stemW, top, right, btm);
        rightPillarGrad.addColorStop(0, '#D40A13');
        rightPillarGrad.addColorStop(0.6, '#E50914');
        rightPillarGrad.addColorStop(1, '#7A040A');

        // Draw Left Vertical Pillar
        ctx.fillStyle = leftPillarGrad;
        ctx.beginPath();
        ctx.moveTo(left, top);
        ctx.lineTo(left + stemW, top);
        ctx.lineTo(left + stemW, btm);
        ctx.lineTo(left, btm);
        ctx.closePath();
        ctx.fill();

        // Draw Right Vertical Pillar
        ctx.fillStyle = rightPillarGrad;
        ctx.beginPath();
        ctx.moveTo(right - stemW, top);
        ctx.lineTo(right, top);
        ctx.lineTo(right, btm);
        ctx.lineTo(right - stemW, btm);
        ctx.closePath();
        ctx.fill();

        // Draw Left Diagonal Folding Toward Apex
        ctx.fillStyle = leftDiagGrad;
        ctx.beginPath();
        ctx.moveTo(left, top);
        ctx.lineTo(left + stemW * 1.05, top);
        ctx.lineTo(cx + stemW * 0.2, apexY);
        ctx.lineTo(cx - stemW * 0.2, apexY);
        ctx.closePath();
        ctx.fill();

        // Draw Right Diagonal Rising from Apex
        ctx.fillStyle = rightDiagGrad;
        ctx.beginPath();
        ctx.moveTo(cx - stemW * 0.2, apexY);
        ctx.lineTo(cx + stemW * 0.2, apexY);
        ctx.lineTo(right, top);
        ctx.lineTo(right - stemW * 1.05, top);
        ctx.closePath();
        ctx.fill();

        // Center Triangle Negative Cutout
        ctx.fillStyle = '#000000';
        ctx.beginPath();
        ctx.moveTo(left + stemW, top);
        ctx.lineTo(cx, centerInnerApexY);
        ctx.lineTo(right - stemW, top);
        ctx.closePath();
        ctx.fill();

        // Specular Edge Bevel Highlights (1.5px luminous lines)
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.beginPath();
        ctx.moveTo(left, top);
        ctx.lineTo(left, btm);
        ctx.moveTo(right, top);
        ctx.lineTo(right, btm);
        ctx.moveTo(left + stemW, top);
        ctx.lineTo(cx, apexY);
        ctx.lineTo(right - stemW, top);
        ctx.stroke();

        // -------------------------------------------------------------------
        // 4. SPECULAR LIGHT SWEEP (LENS GLEAM) ACROSS THE "M"
        // -------------------------------------------------------------------
        const gleamProg = Math.min(1, Math.max(0, (elapsed - 2000) / 950));
        if (gleamProg > 0 && gleamProg < 1) {
          const gleamX = left - mW * 0.2 + (mW * 1.4) * gleamProg;
          const gleamGrad = ctx.createLinearGradient(gleamX - 45, top, gleamX + 45, btm);
          gleamGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
          gleamGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.65)');
          gleamGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');

          ctx.save();
          // Clip to letter M area
          ctx.beginPath();
          ctx.rect(left - 10, top - 10, mW + 20, mH + 20);
          ctx.clip();
          ctx.fillStyle = gleamGrad;
          ctx.fillRect(gleamX - 60, top - 20, 120, mH + 40);
          ctx.restore();
        }

        // -------------------------------------------------------------------
        // 5. CENTRAL LOGO IMPACT FLASH FLARE (at ~2.0s)
        // -------------------------------------------------------------------
        const flashProg = Math.min(1, Math.max(0, (elapsed - 1980) / 520));
        if (flashProg > 0 && flashProg < 1) {
          const flashAlpha = Math.sin(flashProg * Math.PI);
          const flashRad = mW * (0.4 + flashProg * 0.6);
          const flashGrad = ctx.createRadialGradient(cx, apexY, 0, cx, apexY, flashRad);
          flashGrad.addColorStop(0, `rgba(255, 255, 255, ${flashAlpha * 0.85})`);
          flashGrad.addColorStop(0.3, `rgba(255, 70, 70, ${flashAlpha * 0.6})`);
          flashGrad.addColorStop(0.7, `rgba(139, 92, 246, ${flashAlpha * 0.25})`);
          flashGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

          ctx.fillStyle = flashGrad;
          ctx.beginPath();
          ctx.arc(cx, apexY, flashRad, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.globalAlpha = 1;
      }

      ctx.restore();

      // ---------------------------------------------------------------------
      // 6. BRAND TYPOGRAPHY: "M O V I E   H U B"
      // ---------------------------------------------------------------------
      if (brandRevealProgress > 0) {
        const textAlpha = Math.min(1, brandRevealProgress * 1.25);
        ctx.save();
        ctx.globalAlpha = textAlpha;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const textY = cy + mH * 0.64;
        const fontSize = Math.max(14, Math.min(w * 0.046, 26));

        // Expanding letter-spacing effect
        const letterSpacingPx = Math.floor(fontSize * (0.35 + (1 - brandRevealProgress) * 0.2));
        ctx.font = `900 ${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;

        // Subtle crimson drop shadow
        ctx.shadowColor = 'rgba(229, 9, 20, 0.65)';
        ctx.shadowBlur = 18;
        ctx.fillStyle = '#FFFFFF';

        // Render letter-spaced "M O V I E   H U B"
        const brandText = 'MOVIE HUB';
        const chars = brandText.split('');
        const charWidths = chars.map((ch) => ctx.measureText(ch).width);
        const totalTextWidth =
          charWidths.reduce((a, b) => a + b, 0) + (chars.length - 1) * letterSpacingPx;

        let curCharX = cx - totalTextWidth / 2;
        chars.forEach((ch, idx) => {
          ctx.fillText(ch, curCharX + charWidths[idx] / 2, textY);
          curCharX += charWidths[idx] + letterSpacingPx;
        });

        // Optional Quiet Subtitle for Episode or Feature Movie
        if (title && brandRevealProgress > 0.4) {
          const subAlpha = Math.min(1, (brandRevealProgress - 0.4) * 1.8);
          ctx.shadowBlur = 0;
          ctx.globalAlpha = subAlpha * 0.75;
          const subFontSize = Math.max(11, Math.min(w * 0.026, 13));
          ctx.font = `600 ${subFontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';

          const epTag =
            isSeries && seasonNumber !== undefined && episodeLabel
              ? `S${String(seasonNumber).padStart(2, '0')} · E${episodeLabel}`
              : '';
          const displaySub = [epTag, title].filter(Boolean).join(' — ');
          ctx.fillText(displaySub, cx, textY + fontSize * 1.55);
        }

        ctx.restore();
      }

      // Smooth Exit Dissolve (from 3.85s to 4.3s)
      if (elapsed > 3850) {
        const exitAlpha = Math.min(1, (elapsed - 3850) / 450);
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
  }, [finishIntro, title, isSeries, seasonNumber, episodeLabel]);

  return (
    <div
      ref={containerRef}
      onClick={finishIntro}
      className={`fixed inset-0 z-[120] w-full h-[100dvh] bg-black text-white flex items-center justify-center overflow-hidden select-none cursor-pointer transition-opacity duration-300 ${
        isFadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100 pointer-events-auto'
      }`}
      aria-label="Movie Hub Cinematic Intro"
      role="region"
    >
      {/* 60fps / 120fps Canvas rendering the prismatic ribbons and letter "M" reveal */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full block bg-black pointer-events-none"
      />

      {/* Top Floating Controls: Mute/Unmute & Skip Intro */}
      <div
        className="absolute top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] z-30 flex items-center gap-2 pointer-events-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Audio Toggle Button */}
        <button
          type="button"
          onClick={toggleMute}
          aria-label={isMuted ? 'Unmute intro' : 'Mute intro'}
          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-white flex items-center justify-center backdrop-blur-md border border-white/15 transition-all cursor-pointer"
        >
          {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>

        {/* Skip Intro Button */}
        <button
          type="button"
          onClick={finishIntro}
          aria-label="Skip intro"
          className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-white/90 hover:text-white text-xs font-bold flex items-center gap-1.5 backdrop-blur-md border border-white/15 transition-all cursor-pointer shadow-lg"
        >
          <span>Skip</span>
          <FastForward size={13} className="fill-current" />
        </button>
      </div>

      {/* Discreet bottom tap indicator */}
      <div className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 pointer-events-none">
        <p className="text-[10px] uppercase tracking-widest text-white/40 font-semibold">
          Tap anywhere to skip
        </p>
      </div>
    </div>
  );
}
