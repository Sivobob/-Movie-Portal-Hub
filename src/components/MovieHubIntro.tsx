import React, { useEffect, useRef } from 'react';

export interface MovieHubIntroProps {
  onComplete: () => void;
  title?: string;
  isSeries?: boolean;
  seasonNumber?: number;
  episodeLabel?: string;
}

// ---------------------------------------------------------------------------
// Web Audio API Sound Design for Movie Hub Cinematic Intro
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

  public resumeIfNeeded() {
    if (this.ctx && this.ctx.state === 'suspended' && !this.isDestroyed) {
      this.ctx.resume().catch(() => {});
    }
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

      // 2. Signature Cinematic Impact Boom (t + 1.0s)
      const hitTime = t + 1.0;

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

      // Crystalline Harmonic Resonance Chord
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

      // 3. Light Streak Forward Rush Whoosh (1.05s – 3.25s)
      const bufferSize = Math.floor(this.ctx.sampleRate * 2.3);
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      const whiteNoise = this.ctx.createBufferSource();
      whiteNoise.buffer = noiseBuffer;

      const bandpass = this.ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.Q.setValueAtTime(3.2, hitTime + 0.1);
      bandpass.frequency.setValueAtTime(220, hitTime + 0.1);
      bandpass.frequency.exponentialRampToValueAtTime(3600, hitTime + 2.15);

      const noiseGain = this.ctx.createGain();
      noiseGain.gain.setValueAtTime(0.0001, hitTime + 0.1);
      noiseGain.gain.linearRampToValueAtTime(0.26, hitTime + 1.4);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, hitTime + 2.25);

      whiteNoise.connect(bandpass);
      bandpass.connect(noiseGain);
      noiseGain.connect(mg);

      whiteNoise.start(hitTime + 0.1);
      whiteNoise.stop(hitTime + 2.3);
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

// Cinematic palette: Red, White, Blue, Purple + subtle accent tones
interface ColorDef {
  rgb: [number, number, number];
  glowRgb: [number, number, number];
}

const STREAK_PALETTE: ColorDef[] = [
  // Crimson / Ruby Red
  { rgb: [245, 22, 36], glowRgb: [229, 9, 20] },
  { rgb: [255, 55, 72], glowRgb: [235, 20, 45] },
  // Pure Specular White / Ice White
  { rgb: [255, 255, 255], glowRgb: [190, 220, 255] },
  { rgb: [240, 246, 255], glowRgb: [130, 185, 255] },
  // Electric / Royal Blue & Cyan
  { rgb: [42, 130, 255], glowRgb: [37, 99, 235] },
  { rgb: [0, 212, 255], glowRgb: [14, 165, 233] },
  // Deep Purple / Violet / Magenta
  { rgb: [158, 76, 255], glowRgb: [124, 58, 237] },
  { rgb: [217, 70, 239], glowRgb: [168, 85, 247] },
  { rgb: [255, 36, 138], glowRgb: [225, 29, 72] },
  // Subtle Warm Amber Accent for depth
  { rgb: [255, 194, 72], glowRgb: [245, 158, 11] },
];

interface PerspectiveStreak {
  // Normalized trajectory vector radiating from upper portal toward viewer
  dirX: number;
  dirY: number;
  // Lateral emitter spread inside upper portal
  emitterOffsetX: number;
  emitterOffsetY: number;
  // Spawn delay & cycle speed along Z axis
  delaySec: number;
  speedZ: number;
  startZ: number;
  beamLengthZ: number;
  baseWidth: number;
  brightness: number;
  color: ColorDef;
  isSideSweep: boolean;
}

interface DepthParticle {
  dirX: number;
  dirY: number;
  emitterOffsetX: number;
  emitterOffsetY: number;
  delaySec: number;
  speedZ: number;
  startZ: number;
  size: number;
  alpha: number;
  twinkleSpeed: number;
  twinklePhase: number;
  color: ColorDef;
}

function rgbaStr(rgb: [number, number, number], a: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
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

  // Store callback and display props in refs so re-renders NEVER restart the intro animation
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const metaRef = useRef({ title, isSeries, seasonNumber, episodeLabel });
  metaRef.current = { title, isSeries, seasonNumber, episodeLabel };

  // Initialize and trigger audio once on mount
  useEffect(() => {
    const audio = new CinematicAudioEngine();
    audioRef.current = audio;
    audio.play().catch(() => {});

    return () => {
      audio.destroy();
      audioRef.current = null;
    };
  }, []);

  // Native capture-phase blocker on intro container so NO touch, swipe, pointer, click, or wheel
  // can ever reach the underlying VideoPlayerModal or interrupt the intro.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const blockEvent = (e: Event) => {
      audioRef.current?.resumeIfNeeded();
      if (e.cancelable) {
        e.preventDefault();
      }
      e.stopPropagation();
      if (typeof (e as any).stopImmediatePropagation === 'function') {
        (e as any).stopImmediatePropagation();
      }
    };

    const events = [
      'touchstart',
      'touchmove',
      'touchend',
      'touchcancel',
      'pointerdown',
      'pointermove',
      'pointerup',
      'pointercancel',
      'mousedown',
      'mouseup',
      'mousemove',
      'click',
      'dblclick',
      'wheel',
      'contextmenu',
    ];

    events.forEach((evt) => {
      el.addEventListener(evt, blockEvent, { capture: true, passive: false });
    });

    return () => {
      events.forEach((evt) => {
        el.removeEventListener(evt, blockEvent, { capture: true });
      });
    };
  }, []);

  // Main Canvas 3D Perspective Animation Engine (runs once per mount, uninterruptible)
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
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    };
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    // Pre-generate 145 3D Perspective Light Streaks emerging from the UPPER PORTION of the screen
    // and rushing FORWARD toward the viewer/camera while keeping the central M unobstructed.
    const NUM_STREAKS = 145;
    const streaks: PerspectiveStreak[] = Array.from({ length: NUM_STREAKS }, (_, i) => {
      // Weighted distribution favoring Red, Blue, Purple, White
      const paletteIdx =
        i % 11 === 0
          ? 2 // Pure White
          : i % 11 === 1 || i % 11 === 5
          ? 0 // Crimson Red
          : i % 11 === 2 || i % 11 === 6
          ? 4 // Electric Blue
          : i % 11 === 3 || i % 11 === 7
          ? 6 // Deep Purple
          : i % STREAK_PALETTE.length;
      const color = STREAK_PALETTE[paletteIdx];

      // Create multi-directional forward fan in the upper hemisphere & flanking corridors
      // Angle 0 = right, -PI/2 = straight up, PI = left.
      // Upper arc (-172 deg to -8 deg) rushes forward & upward toward camera above M!
      // Flanking corridor arcs (-8 to +26 deg, and +154 to +188 deg) sweep cleanly past sides of M!
      const isSideSweep = i % 4 === 0;
      let angle: number;
      if (isSideSweep) {
        const leftSide = i % 8 === 0;
        angle = leftSide
          ? Math.PI + (Math.random() - 0.35) * 0.58 // upper-left to side-left sweep
          : (Math.random() - 0.65) * 0.58; // upper-right to side-right sweep
      } else {
        // Dense upper canopy burst (-168 deg to -12 deg) + slight shallow arc
        const spread = (Math.random() - 0.5) * 2.75; // centered around straight up (-PI/2)
        angle = -Math.PI / 2 + spread;
      }

      const radialSpeedScale = isSideSweep ? 0.55 + Math.random() * 0.75 : 0.38 + Math.random() * 0.85;
      const dirX = Math.cos(angle) * radialSpeedScale;
      const dirY = Math.sin(angle) * radialSpeedScale;

      return {
        dirX,
        dirY,
        emitterOffsetX: (Math.random() - 0.5) * 0.42, // Spread across upper emitter width
        emitterOffsetY: (Math.random() - 0.5) * 0.09,
        delaySec: (i / NUM_STREAKS) * 0.75 + Math.random() * 0.18,
        speedZ: 1450 + Math.random() * 1400,
        startZ: 2150 + Math.random() * 650,
        beamLengthZ: 480 + Math.random() * 680,
        baseWidth: 4.0 + Math.random() * 7.5,
        brightness: 0.72 + Math.random() * 0.28,
        color,
        isSideSweep,
      };
    });

    // Pre-generate 115 3D Depth Particles rushing forward from upper portal
    const NUM_PARTICLES = 115;
    const particles: DepthParticle[] = Array.from({ length: NUM_PARTICLES }, (_, i) => {
      const color = STREAK_PALETTE[i % STREAK_PALETTE.length];
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 3.1;
      const radial = 0.22 + Math.random() * 1.05;
      return {
        dirX: Math.cos(angle) * radial,
        dirY: Math.sin(angle) * radial,
        emitterOffsetX: (Math.random() - 0.5) * 0.5,
        emitterOffsetY: (Math.random() - 0.5) * 0.12,
        delaySec: Math.random() * 1.1,
        speedZ: 1100 + Math.random() * 1500,
        startZ: 1900 + Math.random() * 700,
        size: 1.6 + Math.random() * 3.2,
        alpha: 0.55 + Math.random() * 0.45,
        twinkleSpeed: 6 + Math.random() * 10,
        twinklePhase: Math.random() * Math.PI * 2,
        color,
      };
    });

    // Helper: Draw the exact Phase 1 Monolithic Red M Logo + optional rim glow
    const drawMLogo = (
      cx: number,
      cy: number,
      mW: number,
      mH: number,
      stemW: number,
      alpha: number,
      rimIntensity: number,
      tSec: number
    ) => {
      if (alpha <= 0.005) return;
      ctx.save();
      ctx.globalAlpha = alpha;

      // Ambient Volumetric Red + Subtle Upper-Light Halo behind M
      const haloRad = Math.max(mW, mH) * 1.3;
      const haloGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, haloRad);
      haloGrad.addColorStop(0, `rgba(229, 9, 20, ${(0.24 + rimIntensity * 0.12).toFixed(3)})`);
      haloGrad.addColorStop(0.45, `rgba(145, 22, 68, ${(0.09 + rimIntensity * 0.08).toFixed(3)})`);
      haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = haloGrad;
      ctx.fillRect(cx - haloRad, cy - haloRad, haloRad * 2, haloRad * 2);

      // Subtle dark contrast backing tightly hugging the M silhouette so M pops sharply
      const top = cy - mH / 2;
      const btm = cy + mH / 2;
      const left = cx - mW / 2;
      const right = cx + mW / 2;
      const apexY = cy + mH * 0.3;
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

      // Dynamic Upper Rim Lighting Reflection during the Streak Rush (1.0s – 3.2s)
      if (rimIntensity > 0.01) {
        const pulse = 0.75 + 0.25 * Math.sin(tSec * 6.5);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.lineWidth = 2.4;
        const rimGrad = ctx.createLinearGradient(left, top, right, top + mH * 0.35);
        rimGrad.addColorStop(0, rgbaStr([255, 90, 120], 0.75 * rimIntensity * pulse));
        rimGrad.addColorStop(0.35, rgbaStr([190, 140, 255], 0.85 * rimIntensity * pulse));
        rimGrad.addColorStop(0.65, rgbaStr([100, 200, 255], 0.85 * rimIntensity * pulse));
        rimGrad.addColorStop(1, rgbaStr([255, 255, 255], 0.75 * rimIntensity * pulse));
        ctx.strokeStyle = rimGrad;
        ctx.shadowColor = 'rgba(168, 85, 247, 0.85)';
        ctx.shadowBlur = 14 * rimIntensity;
        ctx.beginPath();
        // Top edges catching light rushing down from upper screen
        ctx.moveTo(left, top);
        ctx.lineTo(left + stemW * 1.05, top);
        ctx.lineTo(cx, apexY);
        ctx.lineTo(right - stemW * 1.05, top);
        ctx.lineTo(right, top);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    };

    const renderFrame = (now: number) => {
      const elapsed = now - startTime;

      if (elapsed >= TOTAL_DURATION_MS) {
        if (!completedRef.current) {
          completedRef.current = true;
          onCompleteRef.current();
        }
        return;
      }

      const w = canvas.width;
      const h = canvas.height;
      const isPortrait = h >= w;
      const cx = w / 2;
      // Place M slightly lower on portrait so upper screen has rich space for 3D light streaks
      const cy = isPortrait ? h * 0.545 : h * 0.505;

      // Base letter M dimensions (identical proportions to Phase 1 reveal)
      const baseSize = Math.min(w * 0.44, h * 0.46, 350);
      const mW = baseSize * 0.95;
      const mH = baseSize * 0.88;
      const stemW = mW * 0.22;

      // Upper screen 3D vanishing point where streaks emerge and rush forward toward viewer
      const vanishX = cx;
      const vanishY = isPortrait ? h * 0.145 : h * 0.13;
      const FOCAL = Math.min(w, h) * 0.92;

      // 1. Pure cinematic black background
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      // Phase Timeline:
      // 0.00s – 1.05s: Exact Phase 1 M logo reveal (slow gentle push-in 1.0 -> 1.06)
      // 1.00s – 3.35s: Upper-screen colorful 3D light streaks + particles rush FORWARD toward camera;
      //                M logo stays crisp, prominent, and UNOBSTRUCTED
      // 3.10s – 3.45s: M & streaks conclude cleanly
      // 3.30s – 4.10s: "MOVIE HUB" wordmark reveal
      // 4.05s – 4.40s: Seamless dissolve to black -> playback starts immediately
      const tSec = elapsed / 1000;

      // Subtle push-in on Phase 1 (identical to existing M reveal)
      let logoScale = 1.0;
      if (tSec < 1.05) {
        logoScale = 1.0 + (tSec / 1.05) * 0.06;
      } else if (tSec < 3.1) {
        // Gentle cinematic breathing scale during streak rush
        logoScale = 1.06 + Math.sin(((tSec - 1.05) / 2.05) * Math.PI) * 0.025;
      } else {
        const exitT = Math.min(1, (tSec - 3.1) / 0.35);
        logoScale = 1.06 + exitT * 0.18;
      }

      const logoAlpha =
        tSec < 3.08
          ? 1.0
          : Math.max(0, 1.0 - (tSec - 3.08) / 0.34);

      const rushEnvelope =
        tSec < 0.98
          ? 0
          : tSec < 1.32
          ? (tSec - 0.98) / 0.34
          : tSec < 2.95
          ? 1.0
          : Math.max(0, 1.0 - (tSec - 2.95) / 0.45);

      // ---------------------------------------------------------------------
      // LAYER A: UPPER PORTION VOLUMETRIC CINEMATIC AURORA & DEPTH LIGHTING
      // ---------------------------------------------------------------------
      if (rushEnvelope > 0.01) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        const pulse = 0.88 + 0.12 * Math.sin(tSec * 5.2);
        const upperGlowRadiusX = w * 0.72;
        const upperGlowRadiusY = h * 0.32;

        // Multi-color upper rift aura (Purple -> Blue -> Red -> White core)
        ctx.save();
        ctx.translate(vanishX, vanishY);
        ctx.scale(1, upperGlowRadiusY / Math.max(1, upperGlowRadiusX));

        const auraGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, upperGlowRadiusX);
        auraGrad.addColorStop(0, rgbaStr([255, 255, 255], 0.42 * rushEnvelope * pulse));
        auraGrad.addColorStop(0.18, rgbaStr([120, 195, 255], 0.36 * rushEnvelope * pulse));
        auraGrad.addColorStop(0.42, rgbaStr([168, 85, 247], 0.28 * rushEnvelope * pulse));
        auraGrad.addColorStop(0.7, rgbaStr([229, 9, 20], 0.18 * rushEnvelope * pulse));
        auraGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = auraGrad;
        ctx.beginPath();
        ctx.arc(0, 0, upperGlowRadiusX, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Lateral blue & red horizon flare wisps in upper portion
        const leftFlare = ctx.createRadialGradient(
          cx - w * 0.26,
          vanishY + h * 0.03,
          0,
          cx - w * 0.26,
          vanishY + h * 0.03,
          w * 0.45
        );
        leftFlare.addColorStop(0, rgbaStr([229, 9, 20], 0.24 * rushEnvelope));
        leftFlare.addColorStop(0.5, rgbaStr([168, 85, 247], 0.1 * rushEnvelope));
        leftFlare.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = leftFlare;
        ctx.fillRect(0, 0, w, h * 0.55);

        const rightFlare = ctx.createRadialGradient(
          cx + w * 0.26,
          vanishY + h * 0.03,
          0,
          cx + w * 0.26,
          vanishY + h * 0.03,
          w * 0.45
        );
        rightFlare.addColorStop(0, rgbaStr([37, 99, 235], 0.24 * rushEnvelope));
        rightFlare.addColorStop(0.5, rgbaStr([56, 189, 248], 0.1 * rushEnvelope));
        rightFlare.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = rightFlare;
        ctx.fillRect(0, 0, w, h * 0.55);

        ctx.restore();
      }

      // ---------------------------------------------------------------------
      // LAYER B: 3D PERSPECTIVE LIGHT STREAKS & PARTICLES RUSHING TOWARD CAMERA
      // Drawn behind the crisp M foreground silhouette so the M is NEVER covered
      // ---------------------------------------------------------------------
      if (rushEnvelope > 0.01) {
        const streakElapsed = tSec - 0.98;
        const unitSpan = Math.max(w, h) * 0.95;

        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        // 1. Render 3D Perspective Light Streaks rushing forward toward viewer
        for (let i = 0; i < streaks.length; i++) {
          const s = streaks[i];
          const localT = streakElapsed - s.delaySec;
          if (localT <= 0) continue;

          // Wrap smoothly once during middle rush so density stays rich, then clear cleanly before 3.35s
          const rawDist = localT * s.speedZ;
          const totalTravel = s.startZ + s.beamLengthZ + 260;
          const loopIdx = Math.floor(rawDist / totalTravel);
          // Do not respawn new loops after 2.35s so beams rush past camera and clear naturally
          if (loopIdx > 0 && tSec > 2.35) continue;

          const zHead = s.startZ - (rawDist % totalTravel);
          // Exponential forward acceleration feel near camera
          const accelProgress = Math.max(0, 1 - zHead / s.startZ);
          const zHeadAccel = zHead - Math.pow(accelProgress, 2.2) * 320;
          const zTail = zHeadAccel + s.beamLengthZ * (1 + accelProgress * 0.85);

          if (zTail < 15) continue; // Already passed behind camera

          const clampedZHead = Math.max(18, zHeadAccel);
          const clampedZTail = Math.max(clampedZHead + 20, zTail);

          const scaleHead = FOCAL / (FOCAL + clampedZHead);
          const scaleTail = FOCAL / (FOCAL + clampedZTail);

          // Emitter anchor inside upper screen area
          const ox = vanishX + s.emitterOffsetX * w;
          const oy = vanishY + s.emitterOffsetY * h;

          // World X/Y grows with (startZ - z) so streaks emerge in upper area and fan outward toward camera
          const travelHead = Math.max(20, s.startZ - clampedZHead + 180);
          const travelTail = Math.max(10, s.startZ - clampedZTail + 180);

          const hx = ox + s.dirX * travelHead * scaleHead * 0.52 * (unitSpan / 800);
          const hy = oy + s.dirY * travelHead * scaleHead * 0.52 * (unitSpan / 800);
          const tx = ox + s.dirX * travelTail * scaleTail * 0.52 * (unitSpan / 800);
          const ty = oy + s.dirY * travelTail * scaleTail * 0.52 * (unitSpan / 800);

          const dx = hx - tx;
          const dy = hy - ty;
          const segLen = Math.hypot(dx, dy);
          if (segLen < 2) continue;

          // Perpendicular unit vector for tapered 3D beam polygon
          const nx = -dy / segLen;
          const ny = dx / segLen;

          // Perspective-expanded half widths (thin distant tail -> broad approaching beam)
          const wTail = Math.max(0.5, s.baseWidth * scaleTail * 0.38);
          const wHead = Math.max(1.4, s.baseWidth * scaleHead * (1.55 + accelProgress * 1.4));

          // Smooth depth fade-in from portal & fade-out right before clipping past lens
          const spawnFade = Math.min(1, accelProgress * 4.5);
          const nearClipFade = clampedZHead < 130 ? Math.max(0, clampedZHead / 130) : 1;
          const alpha = s.brightness * rushEnvelope * spawnFade * nearClipFade;
          if (alpha <= 0.015) continue;

          // Pass 1: Wide outer bloom + motion blur envelope
          const bloomMult = 2.7;
          const outerGrad = ctx.createLinearGradient(tx, ty, hx, hy);
          outerGrad.addColorStop(0, rgbaStr(s.color.glowRgb, 0));
          outerGrad.addColorStop(0.35, rgbaStr(s.color.glowRgb, alpha * 0.24));
          outerGrad.addColorStop(0.85, rgbaStr(s.color.rgb, alpha * 0.42));
          outerGrad.addColorStop(1, rgbaStr([255, 255, 255], alpha * 0.18));

          ctx.fillStyle = outerGrad;
          ctx.beginPath();
          ctx.moveTo(tx - nx * wTail * bloomMult, ty - ny * wTail * bloomMult);
          ctx.lineTo(tx + nx * wTail * bloomMult, ty + ny * wTail * bloomMult);
          ctx.lineTo(hx + nx * wHead * bloomMult, hy + ny * wHead * bloomMult);
          ctx.lineTo(hx - nx * wHead * bloomMult, hy - ny * wHead * bloomMult);
          ctx.closePath();
          ctx.fill();

          // Pass 2: Saturated luminous 3D light beam core
          const coreGrad = ctx.createLinearGradient(tx, ty, hx, hy);
          coreGrad.addColorStop(0, rgbaStr(s.color.rgb, 0));
          coreGrad.addColorStop(0.28, rgbaStr(s.color.rgb, alpha * 0.65));
          coreGrad.addColorStop(0.75, rgbaStr(s.color.rgb, alpha * 0.95));
          coreGrad.addColorStop(0.94, rgbaStr([255, 255, 255], alpha));
          coreGrad.addColorStop(1, rgbaStr([255, 255, 255], alpha * 0.3));

          ctx.fillStyle = coreGrad;
          ctx.beginPath();
          ctx.moveTo(tx - nx * wTail, ty - ny * wTail);
          ctx.lineTo(tx + nx * wTail, ty + ny * wTail);
          ctx.lineTo(hx + nx * wHead, hy + ny * wHead);
          ctx.lineTo(hx - nx * wHead, hy - ny * wHead);
          ctx.closePath();
          ctx.fill();

          // Pass 3: Hot specular leading edge filament
          const filTail = wTail * 0.4;
          const filHead = wHead * 0.42;
          const filGrad = ctx.createLinearGradient(
            tx + dx * 0.45,
            ty + dy * 0.45,
            hx,
            hy
          );
          filGrad.addColorStop(0, rgbaStr([255, 255, 255], 0));
          filGrad.addColorStop(0.65, rgbaStr([255, 255, 255], alpha * 0.85));
          filGrad.addColorStop(1, rgbaStr([255, 255, 255], alpha * 0.25));

          ctx.fillStyle = filGrad;
          ctx.beginPath();
          ctx.moveTo(tx + dx * 0.45 - nx * filTail, ty + dy * 0.45 - ny * filTail);
          ctx.lineTo(tx + dx * 0.45 + nx * filTail, ty + dy * 0.45 + ny * filTail);
          ctx.lineTo(hx + nx * filHead, hy + ny * filHead);
          ctx.lineTo(hx - nx * filHead, hy - ny * filHead);
          ctx.closePath();
          ctx.fill();
        }

        // 2. Render Cinematic 3D Depth Particles emerging from upper portal
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          const localT = streakElapsed - p.delaySec;
          if (localT <= 0) continue;

          const totalTravel = p.startZ + 220;
          const rawDist = localT * p.speedZ;
          const loopIdx = Math.floor(rawDist / totalTravel);
          if (loopIdx > 0 && tSec > 2.45) continue;

          const z = Math.max(20, p.startZ - (rawDist % totalTravel));
          const accel = Math.max(0, 1 - z / p.startZ);
          const scale = FOCAL / (FOCAL + z);

          const ox = vanishX + p.emitterOffsetX * w;
          const oy = vanishY + p.emitterOffsetY * h;
          const travel = Math.max(15, p.startZ - z + 150);

          const px = ox + p.dirX * travel * scale * 0.56 * (unitSpan / 800);
          const py = oy + p.dirY * travel * scale * 0.56 * (unitSpan / 800);

          // Skip particles inside the central M silhouette bounding box so M stays spotless
          const insideMZone =
            Math.abs(px - cx) < mW * 0.52 &&
            py > cy - mH * 0.5 &&
            py < cy + mH * 0.5;
          if (insideMZone) continue;

          const twinkle = 0.65 + 0.35 * Math.sin(tSec * p.twinkleSpeed + p.twinklePhase);
          const pAlpha =
            p.alpha *
            rushEnvelope *
            twinkle *
            Math.min(1, accel * 4) *
            (z < 120 ? z / 120 : 1);

          if (pAlpha <= 0.02) continue;

          const rad = Math.max(0.8, p.size * scale * (1.2 + accel * 1.8));
          const pGrad = ctx.createRadialGradient(px, py, 0, px, py, rad * 3.2);
          pGrad.addColorStop(0, rgbaStr([255, 255, 255], pAlpha));
          pGrad.addColorStop(0.35, rgbaStr(p.color.rgb, pAlpha * 0.85));
          pGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

          ctx.fillStyle = pGrad;
          ctx.beginPath();
          ctx.arc(px, py, rad * 3.2, 0, Math.PI * 2);
          ctx.fill();
        }

        // Brief Impact Pulse Bloom in upper screen at t = 1.0s – 1.48s
        if (tSec >= 1.0 && tSec <= 1.5) {
          const flashProg = (tSec - 1.0) / 0.5;
          const flashAlpha = Math.sin(flashProg * Math.PI) * 0.72;
          const flashRad = w * (0.28 + flashProg * 0.55);
          const flashGrad = ctx.createRadialGradient(vanishX, vanishY, 0, vanishX, vanishY, flashRad);
          flashGrad.addColorStop(0, rgbaStr([255, 255, 255], flashAlpha));
          flashGrad.addColorStop(0.3, rgbaStr([96, 165, 250], flashAlpha * 0.75));
          flashGrad.addColorStop(0.6, rgbaStr([168, 85, 247], flashAlpha * 0.48));
          flashGrad.addColorStop(0.85, rgbaStr([229, 9, 20], flashAlpha * 0.24));
          flashGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

          ctx.fillStyle = flashGrad;
          ctx.beginPath();
          ctx.arc(vanishX, vanishY, flashRad, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }

      // ---------------------------------------------------------------------
      // LAYER C: FOREGROUND CRISP RED "M" LOGO (Always Clear & Unobstructed!)
      // ---------------------------------------------------------------------
      if (logoAlpha > 0.005) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(logoScale, logoScale);
        ctx.translate(-cx, -cy);

        // Soft protective dark vignette tight around M center so streaks framing M never wash it out
        if (rushEnvelope > 0.05) {
          const shieldRad = Math.max(mW, mH) * 0.85;
          const shield = ctx.createRadialGradient(cx, cy, mW * 0.15, cx, cy, shieldRad);
          shield.addColorStop(0, rgbaStr([0, 0, 0], 0.72 * rushEnvelope * logoAlpha));
          shield.addColorStop(0.6, rgbaStr([0, 0, 0], 0.38 * rushEnvelope * logoAlpha));
          shield.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = shield;
          ctx.beginPath();
          ctx.arc(cx, cy, shieldRad, 0, Math.PI * 2);
          ctx.fill();
        }

        drawMLogo(cx, cy, mW, mH, stemW, logoAlpha, rushEnvelope, tSec);
        ctx.restore();
      }

      // ---------------------------------------------------------------------
      // LAYER D: "MOVIE HUB" WORDMARK REVEAL (3.25s – 4.15s)
      // ---------------------------------------------------------------------
      if (tSec >= 3.25 && tSec <= 4.2) {
        const brandProg = Math.min(1, (tSec - 3.25) / 0.45);
        const brandAlpha = brandProg * Math.max(0, 1 - Math.max(0, (tSec - 3.85) / 0.35));

        ctx.save();
        ctx.globalAlpha = brandAlpha;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const fontSize = Math.max(18, Math.min(w * 0.054, 30));
        const letterSpacingPx = Math.floor(fontSize * 0.42);
        ctx.font = `900 ${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;

        ctx.shadowColor = 'rgba(229, 9, 20, 0.8)';
        ctx.shadowBlur = 24;
        ctx.fillStyle = '#FFFFFF';

        const brandText = 'MOVIE HUB';
        const chars = brandText.split('');
        const charWidths = chars.map((ch) => ctx.measureText(ch).width);
        const totalW = charWidths.reduce((a, b) => a + b, 0) + (chars.length - 1) * letterSpacingPx;

        let curX = cx - totalW / 2;
        chars.forEach((ch, idx) => {
          ctx.fillText(ch, curX + charWidths[idx] / 2, h * 0.5);
          curX += charWidths[idx] + letterSpacingPx;
        });

        const { title: mTitle, isSeries: mIsSeries, seasonNumber: mSeason, episodeLabel: mEp } = metaRef.current;
        if (mTitle && brandProg > 0.35) {
          ctx.shadowBlur = 0;
          ctx.globalAlpha = brandAlpha * 0.78;
          const subFontSize = Math.max(11, Math.min(w * 0.026, 13));
          ctx.font = `600 ${subFontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';

          const epTag =
            mIsSeries && mSeason !== undefined && mEp
              ? `S${String(mSeason).padStart(2, '0')} · E${mEp}`
              : '';
          const displaySub = [epTag, mTitle].filter(Boolean).join(' — ');
          ctx.fillText(displaySub, cx, h * 0.5 + fontSize * 1.55);
        }

        ctx.restore();
      }

      // ---------------------------------------------------------------------
      // LAYER E: DISSOLVE TO BLACK (4.05s – 4.40s) -> VIDEO STARTS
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
  }, []);

  // Synthetic React handlers as an additional layer of gesture blocking
  const absorbEvent = (e: React.SyntheticEvent) => {
    audioRef.current?.resumeIfNeeded();
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={containerRef}
      onClick={absorbEvent}
      onDoubleClick={absorbEvent}
      onMouseDown={absorbEvent}
      onMouseUp={absorbEvent}
      onMouseMove={absorbEvent}
      onPointerDown={absorbEvent}
      onPointerUp={absorbEvent}
      onPointerMove={absorbEvent}
      onPointerCancel={absorbEvent}
      onTouchStart={absorbEvent}
      onTouchMove={absorbEvent}
      onTouchEnd={absorbEvent}
      onTouchCancel={absorbEvent}
      onWheel={absorbEvent}
      onContextMenu={absorbEvent}
      className="fixed inset-0 z-[120] w-full h-[100dvh] bg-black text-white flex items-center justify-center overflow-hidden select-none pointer-events-auto touch-none cursor-default"
      aria-label="Movie Hub Cinematic Intro"
      role="region"
    >
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full block bg-black pointer-events-none"
      />
    </div>
  );
}
