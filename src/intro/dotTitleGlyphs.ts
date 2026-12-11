/**
 * Reference-Style Stroke-Aligned Dot Glyph Matrix for "J.A.R.V.I.S."
 * ---------------------------------------------------------------
 * Modeled directly on the reference video's round glowing blue LED dot letters
 * (~18–26 stroke-placed dots per uppercase glyph, crisp rounded corners and
 * evenly spaced stems/bars). Coordinates are normalized to [0..1] x [0..1] in
 * natural left-to-right reveal order.
 */

export interface DotPoint {
  x: number;
  y: number;
}

export interface PositionedDot {
  x: number;
  y: number;
  nx: number; // normalized horizontal position across stage [0..1]
  row: 1 | 2;
  letterIndex: number;
  dotIndex: number;
  orderIndex: number;
}

// Each letter is defined on a 0..1 width by 0..1 height box in draw-reveal order
const GLYPH_DOTS: Record<string, DotPoint[]> = {
  J: [
    { x: 0.25, y: 0.0 },
    { x: 0.5, y: 0.0 },
    { x: 0.75, y: 0.0 },
    { x: 1.0, y: 0.0 },
    { x: 0.72, y: 0.2 },
    { x: 0.72, y: 0.4 },
    { x: 0.72, y: 0.6 },
    { x: 0.7, y: 0.8 },
    { x: 0.54, y: 0.96 },
    { x: 0.3, y: 1.0 },
    { x: 0.08, y: 0.9 },
    { x: 0.0, y: 0.7 },
  ],
  E: [
    { x: 0.0, y: 0.0 },
    { x: 0.0, y: 0.2 },
    { x: 0.0, y: 0.4 },
    { x: 0.0, y: 0.6 },
    { x: 0.0, y: 0.8 },
    { x: 0.0, y: 1.0 },
    { x: 0.25, y: 0.0 },
    { x: 0.5, y: 0.0 },
    { x: 0.75, y: 0.0 },
    { x: 1.0, y: 0.0 },
    { x: 0.25, y: 0.5 },
    { x: 0.5, y: 0.5 },
    { x: 0.75, y: 0.5 },
    { x: 0.25, y: 1.0 },
    { x: 0.5, y: 1.0 },
    { x: 0.75, y: 1.0 },
    { x: 1.0, y: 1.0 },
  ],
  A: [
    { x: 0.0, y: 1.0 },
    { x: 0.1, y: 0.8 },
    { x: 0.2, y: 0.6 },
    { x: 0.3, y: 0.4 },
    { x: 0.4, y: 0.2 },
    { x: 0.5, y: 0.0 },
    { x: 0.3, y: 0.65 },
    { x: 0.5, y: 0.65 },
    { x: 0.7, y: 0.65 },
    { x: 0.6, y: 0.2 },
    { x: 0.7, y: 0.4 },
    { x: 0.8, y: 0.6 },
    { x: 0.9, y: 0.8 },
    { x: 1.0, y: 1.0 },
  ],
  R: [
    { x: 0.0, y: 0.0 },
    { x: 0.0, y: 0.2 },
    { x: 0.0, y: 0.4 },
    { x: 0.0, y: 0.6 },
    { x: 0.0, y: 0.8 },
    { x: 0.0, y: 1.0 },
    { x: 0.25, y: 0.0 },
    { x: 0.5, y: 0.0 },
    { x: 0.76, y: 0.03 },
    { x: 0.96, y: 0.14 },
    { x: 1.0, y: 0.3 },
    { x: 0.92, y: 0.45 },
    { x: 0.72, y: 0.51 },
    { x: 0.48, y: 0.51 },
    { x: 0.24, y: 0.51 },
    { x: 0.54, y: 0.65 },
    { x: 0.72, y: 0.8 },
    { x: 0.9, y: 0.96 },
    { x: 0.98, y: 1.0 },
  ],
  V: [
    { x: 0.0, y: 0.0 },
    { x: 0.08, y: 0.2 },
    { x: 0.16, y: 0.4 },
    { x: 0.25, y: 0.6 },
    { x: 0.34, y: 0.8 },
    { x: 0.44, y: 0.98 },
    { x: 0.56, y: 0.98 },
    { x: 0.66, y: 0.8 },
    { x: 0.75, y: 0.6 },
    { x: 0.84, y: 0.4 },
    { x: 0.92, y: 0.2 },
    { x: 1.0, y: 0.0 },
  ],
  I: [
    { x: 0.15, y: 0.0 },
    { x: 0.5, y: 0.0 },
    { x: 0.85, y: 0.0 },
    { x: 0.5, y: 0.2 },
    { x: 0.5, y: 0.4 },
    { x: 0.5, y: 0.6 },
    { x: 0.5, y: 0.8 },
    { x: 0.15, y: 1.0 },
    { x: 0.5, y: 1.0 },
    { x: 0.85, y: 1.0 },
  ],
  S: [
    { x: 0.95, y: 0.06 },
    { x: 0.74, y: 0.0 },
    { x: 0.48, y: 0.0 },
    { x: 0.22, y: 0.04 },
    { x: 0.04, y: 0.16 },
    { x: 0.02, y: 0.33 },
    { x: 0.18, y: 0.46 },
    { x: 0.44, y: 0.5 },
    { x: 0.7, y: 0.52 },
    { x: 0.92, y: 0.62 },
    { x: 1.0, y: 0.78 },
    { x: 0.88, y: 0.93 },
    { x: 0.64, y: 1.0 },
    { x: 0.36, y: 1.0 },
    { x: 0.12, y: 0.94 },
    { x: 0.0, y: 0.82 },
  ],
  C: [
    { x: 0.94, y: 0.14 },
    { x: 0.72, y: 0.02 },
    { x: 0.44, y: 0.0 },
    { x: 0.18, y: 0.1 },
    { x: 0.04, y: 0.3 },
    { x: 0.0, y: 0.5 },
    { x: 0.04, y: 0.7 },
    { x: 0.18, y: 0.9 },
    { x: 0.44, y: 1.0 },
    { x: 0.72, y: 0.98 },
    { x: 0.94, y: 0.86 },
  ],
  O: [
    { x: 0.5, y: 0.0 },
    { x: 0.78, y: 0.06 },
    { x: 0.96, y: 0.24 },
    { x: 1.0, y: 0.5 },
    { x: 0.96, y: 0.76 },
    { x: 0.78, y: 0.94 },
    { x: 0.5, y: 1.0 },
    { x: 0.22, y: 0.94 },
    { x: 0.04, y: 0.76 },
    { x: 0.0, y: 0.5 },
    { x: 0.04, y: 0.24 },
    { x: 0.22, y: 0.06 },
  ],
  '.': [
    { x: 0.5, y: 0.92 },
  ],
  ' ': [],
};

// Custom width multipliers per character so "I" and "." balance cleanly
const GLYPH_WIDTH_SCALE: Record<string, number> = {
  I: 0.55,
  J: 0.92,
  E: 0.92,
  A: 1.02,
  R: 0.98,
  V: 1.02,
  S: 0.96,
  C: 0.96,
  O: 1.02,
  '.': 0.24,
  ' ': 0.55,
};

export interface DotTitleLayout {
  row1Dots: PositionedDot[];
  row2Dots: PositionedDot[];
  dotRadius: number;
  glowRadius: number;
  letterHeight: number;
  row2BottomY: number;
}

function layoutWord(
  word: string,
  row: 1 | 2,
  centerX: number,
  topY: number,
  letterHeight: number,
  baseLetterWidth: number,
  letterGap: number,
  stageWidth: number
): PositionedDot[] {
  const chars = word.split('');
  const widths = chars.map((ch) => baseLetterWidth * (GLYPH_WIDTH_SCALE[ch] ?? 1));
  const totalWidth =
    widths.reduce((acc, w) => acc + w, 0) + Math.max(0, chars.length - 1) * letterGap;

  let cursorX = centerX - totalWidth / 2;
  const result: PositionedDot[] = [];
  let orderIndex = 0;

  chars.forEach((ch, letterIndex) => {
    const w = widths[letterIndex];
    const pts = GLYPH_DOTS[ch] ?? [];
    pts.forEach((pt, dotIndex) => {
      const px = cursorX + pt.x * w;
      const py = topY + pt.y * letterHeight;
      result.push({
        x: px,
        y: py,
        nx: Math.max(0, Math.min(1, px / Math.max(1, stageWidth))),
        row,
        letterIndex,
        dotIndex,
        orderIndex: orderIndex++,
      });
    });
    cursorX += w + letterGap;
  });

  return result;
}

/**
 * Computes responsive two-row layout for "JEE" / "JARVIS" proportional to the
 * 1280x720 reference composition (x span ~76% on widescreen, comfortably padded on mobile).
 */
export function buildJeeJarvisDotLayout(
  viewportWidth: number,
  viewportHeight: number
): DotTitleLayout {
  const safeW = Math.max(280, viewportWidth);
  const safeH = Math.max(220, viewportHeight);

  // Target Row 2 ("JARVIS", 6 letters) width = ~78% of width on desktop, ~88% on narrow mobile
  const maxContentW = safeW < 520 ? safeW * 0.88 : Math.min(safeW * 0.78, 980);
  const maxContentH = safeH * 0.56;

  // Row 2 ("J.A.R.V.I.S.") width scale sum ≈ 6.89 + 11 gaps (~0.24 each) ≈ 9.53 * baseW
  const widthBasedBaseW = maxContentW / 9.2;
  // Letter aspect ratio in reference video is roughly height = 1.12 * width; total height = 2 * H + 0.68 * H gap = 2.68 * H
  const heightBasedLetterH = maxContentH / 2.68;
  const letterHeight = Math.min(widthBasedBaseW * 1.16, heightBasedLetterH);
  const baseLetterWidth = letterHeight / 1.14;
  const letterGap = baseLetterWidth * 0.24;
  const rowGap = letterHeight * 0.68;

  const totalBlockHeight = letterHeight * 2 + rowGap;
  const topY1 = Math.max(
    safeH * 0.12,
    (safeH - totalBlockHeight) / 2 - letterHeight * 0.16
  );
  const topY2 = topY1 + letterHeight + rowGap;
  const row2BottomY = topY2 + letterHeight;
  const centerX = safeW / 2;

  const row1Dots = layoutWord(
    'AI CORE',
    1,
    centerX,
    topY1,
    letterHeight,
    baseLetterWidth,
    letterGap * 1.35,
    safeW
  );
  const row2Dots = layoutWord(
    'J.A.R.V.I.S.',
    2,
    centerX,
    topY2,
    letterHeight,
    baseLetterWidth,
    letterGap,
    safeW
  );

  const dotRadius = Math.max(1.9, Math.min(5.2, letterHeight * 0.044));
  const glowRadius = dotRadius * 4.4;

  return {
    row1Dots,
    row2Dots,
    dotRadius,
    glowRadius,
    letterHeight,
    row2BottomY,
  };
}
