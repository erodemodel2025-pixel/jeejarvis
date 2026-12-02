import React, { useEffect, useRef } from 'react';
import { ThemePreference, VoiceState } from '../types';

interface SpaceHudBackgroundProps {
  voiceState?: VoiceState;
  theme?: ThemePreference;
  isOffline?: boolean;
  reducedMotion?: boolean;
}

interface DriftParticle {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  alpha: number;
  phase: number;
}

export const SpaceHudBackground: React.FC<SpaceHudBackgroundProps> = ({
  voiceState = 'idle',
  theme = 'dark',
  isOffline = false,
  reducedMotion = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const voiceRef = useRef<VoiceState>(voiceState);
  const offlineRef = useRef<boolean>(isOffline);

  useEffect(() => {
    voiceRef.current = voiceState;
  }, [voiceState]);

  useEffect(() => {
    offlineRef.current = isOffline;
  }, [isOffline]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const osReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const isStatic = reducedMotion || osReduced;

    const widthMobile = typeof window !== 'undefined' ? window.innerWidth < 640 : false;
    const lowHardware =
      typeof navigator !== 'undefined' &&
      typeof navigator.hardwareConcurrency === 'number' &&
      navigator.hardwareConcurrency <= 4;
    const particleCount = isStatic ? 24 : widthMobile || lowHardware ? 32 : 58;

    let vw = window.innerWidth;
    let vh = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      vw = window.innerWidth;
      vh = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.floor(vw * dpr));
      canvas.height = Math.max(1, Math.floor(vh * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const particles: DriftParticle[] = Array.from({ length: particleCount }, (_, i) => {
      // Deterministic pseudo-random distribution for crisp starfield without jarring jumps
      const seedA = Math.sin(i * 12.9898 + 1.23) * 43758.5453;
      const seedB = Math.sin(i * 78.233 + 4.56) * 23421.631;
      const fx = seedA - Math.floor(seedA);
      const fy = seedB - Math.floor(seedB);
      return {
        x: fx * vw,
        y: fy * vh,
        r: 0.75 + ((i * 7) % 10) * 0.14,
        vx: (fx - 0.5) * 8,
        vy: -4 - (fy * 8),
        alpha: 0.14 + ((i * 13) % 10) * 0.032,
        phase: i * 0.47,
      };
    });

    let rafId = 0;
    let lastTs = performance.now();
    let t = 0;

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      if (!isStatic) t += dt;

      ctx.clearRect(0, 0, vw, vh);

      const curVoice = voiceRef.current;
      const curOffline = offlineRef.current;
      const cx = vw * 0.5;
      const cy = vh * 0.36;

      // Choose restrained state-aware hue
      let glowRgb = theme === 'dark' ? '56, 189, 248' : '2, 132, 199';
      let ringOpacity = theme === 'dark' ? 0.075 : 0.055;
      let driftSpeed = 1.0;

      if (curOffline || curVoice === 'error') {
        glowRgb = '245, 158, 11';
        ringOpacity = theme === 'dark' ? 0.08 : 0.05;
        driftSpeed = 0.6;
      } else if (curVoice === 'listening' || curVoice === 'speechDetected' || curVoice === 'endpointPending') {
        glowRgb = '34, 211, 238';
        ringOpacity = theme === 'dark' ? 0.12 : 0.08;
        driftSpeed = 1.35;
      } else if (curVoice === 'thinking' || curVoice === 'processing' || curVoice === 'searching') {
        glowRgb = '96, 165, 250';
        ringOpacity = theme === 'dark' ? 0.11 : 0.07;
        driftSpeed = 1.5;
      } else if (curVoice === 'speaking' || curVoice === 'generating_voice') {
        glowRgb = '56, 189, 248';
        ringOpacity = theme === 'dark' ? 0.11 : 0.07;
        driftSpeed = 1.2;
      }

      // Soft ambient backdrop aura around orb focal zone (never opaque, keeps orb razor-sharp)
      const auraRadius = Math.max(240, Math.min(vw, vh) * 0.56);
      const auraGrad = ctx.createRadialGradient(cx, cy, 12, cx, cy, auraRadius);
      auraGrad.addColorStop(0, `rgba(${glowRgb}, ${theme === 'dark' ? 0.11 : 0.08})`);
      auraGrad.addColorStop(0.45, `rgba(${glowRgb}, ${theme === 'dark' ? 0.035 : 0.025})`);
      auraGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = auraGrad;
      ctx.fillRect(0, 0, vw, vh);

      // Faint futuristic telemetry arcs (very subtle architectural framing)
      const arcRadius = Math.max(165, Math.min(vw, vh) * 0.27);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = `rgba(${glowRgb}, ${ringOpacity})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, arcRadius, t * 0.12, t * 0.12 + Math.PI * 1.15);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, arcRadius * 1.24, -t * 0.08 + 1.2, -t * 0.08 + Math.PI * 1.1);
      ctx.stroke();
      ctx.restore();

      // Slow-drifting deep-space micro-particles
      const dotBaseColor = theme === 'dark' ? '186, 230, 253' : '14, 116, 144';
      for (const p of particles) {
        if (!isStatic) {
          p.x += p.vx * dt * driftSpeed;
          p.y += p.vy * dt * driftSpeed;
          if (p.y < -10) p.y = vh + 10;
          if (p.y > vh + 10) p.y = -10;
          if (p.x < -10) p.x = vw + 10;
          if (p.x > vw + 10) p.x = -10;
        }
        const twinkle = isStatic ? 1 : 0.72 + 0.28 * Math.sin(t * 1.4 + p.phase);
        ctx.fillStyle = `rgba(${dotBaseColor}, ${(p.alpha * twinkle).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!isStatic) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    window.addEventListener('resize', resize);
    if (isStatic) {
      drawFrame(performance.now());
    } else {
      rafId = requestAnimationFrame(drawFrame);
    }

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [theme, reducedMotion]);

  return (
    <div
      className="fixed inset-0 pointer-events-none overflow-hidden z-0"
      style={{
        background:
          theme === 'dark'
            ? 'radial-gradient(ellipse 85% 65% at 50% 34%, #091427 0%, #050914 55%, #03050b 100%)'
            : 'radial-gradient(ellipse 85% 65% at 50% 34%, #eef6ff 0%, #f8fafc 60%, #f1f5f9 100%)',
      }}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
};
