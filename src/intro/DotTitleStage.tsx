import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildJeeJarvisDotLayout, PositionedDot } from './dotTitleGlyphs';
import { IntroVisualState } from './displayIntroTimeline';

interface DotTitleStageProps {
  visualState: IntroVisualState;
  className?: string;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function mixChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * clamp01(t));
}

/**
 * Pure reference-matched dot title stage:
 * Renders ONLY a #000000 background, the glowing blue dot matrix for "J.A.R.V.I.S.",
 * and the synchronized "Just A Rather Very Intelligent System" subtitle once the first glow shine finishes.
 * No HUD, rings, grids, particles, spheres, or decorative overlays.
 */
export const DotTitleStage: React.FC<DotTitleStageProps> = ({
  visualState,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 1280,
    height: 720,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const layout = useMemo(
    () => buildJeeJarvisDotLayout(size.width, size.height),
    [size.width, size.height]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    canvas.width = Math.max(1, Math.floor(size.width * dpr));
    canvas.height = Math.max(1, Math.floor(size.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Pure black background matching reference video (#000000)
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, size.width, size.height);

    if (visualState.titleOpacity <= 0.002) {
      return;
    }

    const drawDotList = (dots: PositionedDot[], revealProgress: number) => {
      const total = dots.length;
      if (total === 0 || revealProgress <= 0) return;

      const exactCursor = revealProgress * total;

      for (let i = 0; i < total; i++) {
        const dot = dots[i];
        // Smooth per-dot ignition over 1.6 dot steps so dots appear crisply dot-by-dot
        const ignition = clamp01((exactCursor - i) * 0.72 + 0.15);
        if (exactCursor <= i) break;

        // Newly lit dot gets a tiny bright turn-on bloom (matching LED bulb ignition)
        const justLitBoost = ignition < 1 ? (1 - ignition) * 0.25 : 0;

        // Subtle left-to-right sheen strictly during first shine surge
        let sweepBoost = 0;
        if (visualState.sweepX >= 0) {
          const dist = Math.abs(dot.nx - visualState.sweepX);
          if (dist < 0.16) {
            sweepBoost = Math.pow(1 - dist / 0.16, 2) * 0.45;
          }
        }

        const localBoost = clamp01(
          visualState.beatPulse * 0.22 + sweepBoost + justLitBoost
        );
        const surge = visualState.glowSurge;
        const alpha = clamp01(ignition) * visualState.titleOpacity;
        if (alpha <= 0.005) continue;

        // Reference measured halo: RGB(22, 118, 251) -> surge shifts to RGB(14, 214, 249)
        const haloR = mixChannel(22, 14, surge);
        const haloG = mixChannel(118, 214, surge);
        const haloB = mixChannel(251, 249, surge);

        const outerR =
          layout.glowRadius * (1 + surge * 0.65 + localBoost * 0.18);
        const coreR =
          layout.dotRadius * (0.94 + surge * 0.28 + localBoost * 0.12);

        // Soft additive-style blue radial halo
        const grad = ctx.createRadialGradient(
          dot.x,
          dot.y,
          coreR * 0.25,
          dot.x,
          dot.y,
          outerR
        );
        grad.addColorStop(
          0,
          `rgba(205, 254, 255, ${(alpha * (0.92 + surge * 0.08)).toFixed(3)})`
        );
        grad.addColorStop(
          0.26,
          `rgba(${mixChannel(72, 120, surge)}, ${mixChannel(178, 244, surge)}, 255, ${(
            alpha *
            (0.72 + surge * 0.24 + localBoost * 0.16)
          ).toFixed(3)})`
        );
        grad.addColorStop(
          0.55,
          `rgba(${haloR}, ${haloG}, ${haloB}, ${(
            alpha *
            (0.28 + surge * 0.34 + localBoost * 0.12)
          ).toFixed(3)})`
        );
        grad.addColorStop(1, `rgba(${haloR}, ${haloG}, ${haloB}, 0)`);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(dot.x, dot.y, outerR, 0, Math.PI * 2);
        ctx.fill();

        // Crisp luminous dot core (#C6FEFF -> pure white during peak shine)
        const coreG = mixChannel(250, 255, surge);
        const coreRCh = mixChannel(194, 238, Math.max(surge, localBoost));
        ctx.fillStyle = `rgba(${coreRCh}, ${coreG}, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(dot.x, dot.y, coreR, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    ctx.save();
    // Additive blending creates the authentic overlapping LED dot shine without extra VFX
    ctx.globalCompositeOperation = 'lighter';
    drawDotList(layout.row1Dots, visualState.row1Progress);
    drawDotList(layout.row2Dots, visualState.row2Progress);
    ctx.restore();
  }, [layout, size.width, size.height, visualState]);

  const subtitleCombinedOpacity =
    visualState.subtitleOpacity * visualState.titleOpacity;
  const subtitleSpacingPx = Math.max(18, Math.round(layout.letterHeight * 0.28));
  const subtitleTopPx = Math.min(
    Math.max(0, size.height - 44),
    Math.round(layout.row2BottomY + subtitleSpacingPx)
  );
  const subtitleFontSizePx = Math.max(
    12,
    Math.min(20, Math.round(layout.letterHeight * 0.21))
  );
  const shimmerBoost = visualState.subtitleShimmer;
  const glowPrimaryAlpha = (0.42 + shimmerBoost * 0.34).toFixed(3);
  const glowOuterAlpha = (0.22 + shimmerBoost * 0.24).toFixed(3);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label="J.A.R.V.I.S. — Just A Rather Very Intelligent System"
      className={`relative w-full h-full bg-black overflow-hidden select-none ${className}`}
    >
      <canvas ref={canvasRef} className="w-full h-full block" />

      <div
        aria-hidden="true"
        style={{
          top: `${subtitleTopPx}px`,
          opacity: subtitleCombinedOpacity,
          transform: `translate3d(0, ${visualState.subtitleOffsetY.toFixed(2)}px, 0)`,
        }}
        className="absolute inset-x-0 flex justify-center px-6 pointer-events-none"
      >
        <span
          style={{
            fontSize: `${subtitleFontSizePx}px`,
            textShadow: `0 0 ${Math.round(10 + shimmerBoost * 10)}px rgba(14, 214, 249, ${glowPrimaryAlpha}), 0 0 ${Math.round(22 + shimmerBoost * 14)}px rgba(22, 118, 251, ${glowOuterAlpha})`,
          }}
          className="font-display font-medium tracking-[0.18em] text-[#C6FEFF]/95 text-center leading-tight whitespace-nowrap"
        >
          Just A Rather Very Intelligent System
        </span>
      </div>
    </div>
  );
};
