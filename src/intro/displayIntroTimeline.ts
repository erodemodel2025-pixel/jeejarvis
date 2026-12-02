/**
 * Display Intro Audio-Synced Timeline Configuration
 * ------------------------------------------------
 * Intro duration: 20 seconds
 * Audio source duration: 28.656 seconds
 *
 * Timeline:
 * 0.0  - 4.0s   JEE reveal
 * 4.0  - 8.0s   JARVIS reveal
 * 8.0  - 11.0s  Glow surge
 * 11.0 - 14.0s  Subtitle reveal
 * 14.0 - 18.0s  Title hold
 * 18.0 - 19.5s  Title and audio fade
 * 18.5 - 20.0s  Orb transition
 */

export const DISPLAY_INTRO_AUDIO_SRC =
  '/assets/aistudio/Super_Star_Rajini_Intro_Theme_Music_4201e944.mp3';

export const DISPLAY_INTRO_AUDIO_DURATION_SEC = 28.656;
export const DISPLAY_INTRO_WAITING_TIMEOUT_MS = 30_000;

export const DISPLAY_INTRO_FIRST_SHINE_END_SEC = 11.0;
export const DISPLAY_INTRO_SUBTITLE_REVEAL_END_SEC = 14.0;

export const DISPLAY_INTRO_AUDIO_FADE_START_SEC = 18.0;
export const DISPLAY_INTRO_TITLE_FADE_START_SEC = 18.0;
export const DISPLAY_INTRO_ORB_FADE_START_SEC = 18.5;
export const DISPLAY_INTRO_TITLE_FADE_END_SEC = 19.5;
export const DISPLAY_INTRO_TOTAL_END_SEC = 20.0;

export type IntroPhase =
  | 'waiting'
  | 'row1_reveal'
  | 'row2_reveal'
  | 'rhythm_accent'
  | 'glow_surge_1'
  | 'subtitle_reveal'
  | 'sustain'
  | 'glow_surge_2'
  | 'final_hold'
  | 'title_fade_out'
  | 'orb_transition'
  | 'complete';

export interface IntroTimelineEvent {
  id: string;
  label: string;
  startSec: number;
  endSec: number;
  audioCue: string;
  visualAction: string;
  easing:
    | 'linear'
    | 'easeOutCubic'
    | 'easeInOutSine'
    | 'pulseDecay'
    | 'bellCurve';
  audioClockDependent: boolean;
}

export const DISPLAY_INTRO_TIMELINE: IntroTimelineEvent[] = [
  {
    id: 'audio_start',
    label: 'Audio Lead-In',
    startSec: 0.0,
    endSec: 0.5,
    audioCue: 'Opening music lead-in',
    visualAction: 'Pure black screen prepares the first glowing blue dot',
    easing: 'linear',
    audioClockDependent: true,
  },
  {
    id: 'row1_reveal',
    label: 'Row 1 Dot Reveal (JEE)',
    startSec: 0.5,
    endSec: 4.0,
    audioCue: 'Opening rhythm',
    visualAction: 'Letters J - E - E illuminate dot-by-dot from left to right',
    easing: 'linear',
    audioClockDependent: true,
  },
  {
    id: 'row2_reveal',
    label: 'Row 2 Dot Reveal (JARVIS)',
    startSec: 4.0,
    endSec: 8.0,
    audioCue: 'Rhythmic buildup',
    visualAction: 'Letters J - A - R - V - I - S illuminate dot-by-dot',
    easing: 'linear',
    audioClockDependent: true,
  },
  {
    id: 'glow_surge_1',
    label: 'Cyan/Blue Shine Surge',
    startSec: 8.0,
    endSec: 11.0,
    audioCue: 'Music buildup and glow peak',
    visualAction: 'Blue and cyan glow intensifies and settles',
    easing: 'bellCurve',
    audioClockDependent: true,
  },
  {
    id: 'subtitle_reveal',
    label: 'Subtitle Reveal',
    startSec: 11.0,
    endSec: 14.0,
    audioCue: 'Music continues',
    visualAction: 'A JEE Assistant glides downward into place',
    easing: 'easeOutCubic',
    audioClockDependent: true,
  },
  {
    id: 'final_hold',
    label: 'Title and Subtitle Hold',
    startSec: 14.0,
    endSec: 18.0,
    audioCue: 'Music continues',
    visualAction: 'Title and subtitle remain visible',
    easing: 'easeInOutSine',
    audioClockDependent: true,
  },
  {
    id: 'title_fade_out',
    label: 'Title and Audio Fade Out',
    startSec: 18.0,
    endSec: 19.5,
    audioCue: 'Music fades out',
    visualAction: 'Title and subtitle fade into black',
    easing: 'easeInOutSine',
    audioClockDependent: true,
  },
  {
    id: 'orb_fade_in',
    label: 'Orb Interface Fade In',
    startSec: 18.5,
    endSec: 20.0,
    audioCue: 'Clean handoff',
    visualAction: 'Interactive JEE JARVIS orb fades in',
    easing: 'easeOutCubic',
    audioClockDependent: false,
  },
];

// Beat accents for the 20-second intro.
// These are evenly distributed timing anchors, not newly measured audio transients.
const RHYTHM_ACCENT_BEATS_SEC = [
  1.0,
  2.0,
  3.0,
  4.5,
  5.5,
  6.5,
  7.5,
  8.5,
  9.5,
  10.5,
  12.0,
  13.0,
  15.0,
  16.0,
  17.0,
];

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeInOutSine(x: number): number {
  const t = clamp01(x);
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

function easeOutCubic(x: number): number {
  const t = clamp01(x);
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Smooth asymmetric bell:
 * fast rise, gentle settle.
 */
function computeGlowBell(
  t: number,
  start: number,
  peak: number,
  end: number
): number {
  if (t <= start || t >= end) return 0;

  if (t <= peak) {
    return easeOutCubic(
      (t - start) / Math.max(0.01, peak - start)
    );
  }

  return 1 - easeInOutSine(
    (t - peak) / Math.max(0.01, end - peak)
  );
}

/**
 * Beat-aligned step + smooth progress.
 */
function computeSteppedRevealProgress(
  t: number,
  startSec: number,
  endSec: number,
  beatAnchors: number[]
): number {
  if (t <= startSec) return 0;
  if (t >= endSec) return 1;

  const linear =
    (t - startSec) / Math.max(0.01, endSec - startSec);

  let beatBoost = 0;

  for (const b of beatAnchors) {
    const dt = t - b;

    if (dt >= 0 && dt < 0.24) {
      beatBoost += 0.018 * Math.exp(-dt * 9);
    }
  }

  return clamp01(linear + beatBoost * (1 - linear));
}

export interface IntroVisualState {
  timeSec: number;
  phase: IntroPhase;
  row1Progress: number;
  row2Progress: number;
  beatPulse: number;
  glowSurge: number;
  sweepX: number;
  firstShineComplete: boolean;
  subtitleOpacity: number;
  subtitleOffsetY: number;
  subtitleShimmer: number;
  audioFadeMultiplier: number;
  titleOpacity: number;
  orbOpacity: number;
  activeEventIds: string[];
}

export function evaluateIntroVisualState(
  rawTimeSec: number,
  reducedMotion: boolean = false
): IntroVisualState {
  const t = Math.max(0, rawTimeSec);

  const activeEventIds = DISPLAY_INTRO_TIMELINE
    .filter((ev) => t >= ev.startSec && t <= ev.endSec)
    .map((ev) => ev.id);

  // Audio fade: 18.0s -> 19.5s
  const audioFadeMultiplier =
    t <= DISPLAY_INTRO_AUDIO_FADE_START_SEC
      ? 1
      : clamp01(
          1 -
            easeInOutSine(
              (t - DISPLAY_INTRO_AUDIO_FADE_START_SEC) /
                (DISPLAY_INTRO_TITLE_FADE_END_SEC -
                  DISPLAY_INTRO_AUDIO_FADE_START_SEC)
            )
        );

  // Reduced motion mode
  if (reducedMotion) {
    let titleOpacity = 0;

    if (t < 0.75) {
      titleOpacity = easeOutCubic(t / 0.75);
    } else if (t < DISPLAY_INTRO_TITLE_FADE_START_SEC) {
      titleOpacity = 1;
    } else if (t < DISPLAY_INTRO_TITLE_FADE_END_SEC) {
      titleOpacity =
        1 -
        easeInOutSine(
          (t - DISPLAY_INTRO_TITLE_FADE_START_SEC) /
            (DISPLAY_INTRO_TITLE_FADE_END_SEC -
              DISPLAY_INTRO_TITLE_FADE_START_SEC)
        );
    }

    const firstShineComplete = t >= 11.0;

    const subtitleOpacity =
      !firstShineComplete
        ? 0
        : t < 12.5
          ? easeOutCubic((t - 11.0) / 1.5)
          : 1;

    const orbOpacity =
      t >= DISPLAY_INTRO_ORB_FADE_START_SEC
        ? easeOutCubic(
            (t - DISPLAY_INTRO_ORB_FADE_START_SEC) /
              (DISPLAY_INTRO_TOTAL_END_SEC -
                DISPLAY_INTRO_ORB_FADE_START_SEC)
          )
        : 0;

    return {
      timeSec: t,
      phase:
        t >= DISPLAY_INTRO_TOTAL_END_SEC
          ? 'complete'
          : t >= DISPLAY_INTRO_ORB_FADE_START_SEC
            ? 'orb_transition'
            : t >= DISPLAY_INTRO_TITLE_FADE_START_SEC
              ? 'title_fade_out'
              : t >= 11.0 && t < 14.0
                ? 'subtitle_reveal'
                : 'final_hold',
      row1Progress: 1,
      row2Progress: 1,
      beatPulse: 0,
      glowSurge: 0,
      sweepX: -1,
      firstShineComplete,
      subtitleOpacity: clamp01(subtitleOpacity),
      subtitleOffsetY: 0,
      subtitleShimmer: 0,
      audioFadeMultiplier,
      titleOpacity: clamp01(titleOpacity),
      orbOpacity: clamp01(orbOpacity),
      activeEventIds,
    };
  }

  // JEE reveal: 0.5s -> 4.0s
  const row1Progress = computeSteppedRevealProgress(
    t,
    0.5,
    4.0,
    [1.0, 2.0, 3.0]
  );

  // JARVIS reveal: 4.0s -> 8.0s
  const row2Progress = computeSteppedRevealProgress(
    t,
    4.0,
    8.0,
    [4.5, 5.5, 6.5, 7.5]
  );

  // Decay pulse on each timing anchor
  let beatPulse = 0;

  for (const b of RHYTHM_ACCENT_BEATS_SEC) {
    const dt = t - b;

    if (dt >= 0 && dt < 0.36) {
      const val = Math.exp(-dt * 9.0);

      if (val > beatPulse) {
        beatPulse = val;
      }
    }
  }

  // Glow surge: 8.0s -> 11.0s
  const glowSurge = clamp01(
    computeGlowBell(t, 8.0, 9.5, 11.0)
  );

  const firstShineComplete = t >= 11.0;

  // Left-to-right shine sweep
  let sweepX = -1;

  if (t >= 8.0 && t <= 11.0) {
    sweepX = clamp01((t - 8.0) / 3.0);
  }

  // Subtitle reveal: 11.0s -> 14.0s
  let subtitleOpacity = 0;
  let subtitleOffsetY = -11;
  let subtitleShimmer = 0;

  if (firstShineComplete) {
    const subDur =
      DISPLAY_INTRO_SUBTITLE_REVEAL_END_SEC -
      DISPLAY_INTRO_FIRST_SHINE_END_SEC;

    const subLinear = clamp01(
      (t - DISPLAY_INTRO_FIRST_SHINE_END_SEC) / subDur
    );

    const subEased = easeOutCubic(subLinear);

    subtitleOpacity = subEased;
    subtitleOffsetY = -11 * (1 - subEased);

    subtitleShimmer =
      subLinear < 1
        ? Math.sin(subLinear * Math.PI) * 0.65
        : 0;
  }

  // Title fade: 18.0s -> 19.5s
  let titleOpacity = 1;

  if (t < 0.5) {
    titleOpacity = 0;
  } else if (
    t >= DISPLAY_INTRO_TITLE_FADE_START_SEC &&
    t <= DISPLAY_INTRO_TITLE_FADE_END_SEC
  ) {
    titleOpacity =
      1 -
      easeInOutSine(
        (t - DISPLAY_INTRO_TITLE_FADE_START_SEC) /
          (DISPLAY_INTRO_TITLE_FADE_END_SEC -
            DISPLAY_INTRO_TITLE_FADE_START_SEC)
      );
  } else if (t > DISPLAY_INTRO_TITLE_FADE_END_SEC) {
    titleOpacity = 0;
  }

  // Orb fade: 18.5s -> 20.0s
  const orbOpacity =
    t >= DISPLAY_INTRO_ORB_FADE_START_SEC
      ? clamp01(
          easeOutCubic(
            (t - DISPLAY_INTRO_ORB_FADE_START_SEC) /
              (DISPLAY_INTRO_TOTAL_END_SEC -
                DISPLAY_INTRO_ORB_FADE_START_SEC)
          )
        )
      : 0;

  // Current intro phase
  let phase: IntroPhase = 'row1_reveal';

  if (t >= DISPLAY_INTRO_TOTAL_END_SEC) {
    phase = 'complete';
  } else if (t >= DISPLAY_INTRO_ORB_FADE_START_SEC) {
    phase = 'orb_transition';
  } else if (t >= DISPLAY_INTRO_TITLE_FADE_START_SEC) {
    phase = 'title_fade_out';
  } else if (t >= 14.0) {
    phase = 'final_hold';
  } else if (t >= 11.0) {
    phase = 'subtitle_reveal';
  } else if (t >= 8.0) {
    phase = 'glow_surge_1';
  } else if (t >= 4.0) {
    phase = 'row2_reveal';
  }

  return {
    timeSec: t,
    phase,
    row1Progress,
    row2Progress,
    beatPulse: clamp01(beatPulse),
    glowSurge,
    sweepX,
    firstShineComplete,
    subtitleOpacity: clamp01(subtitleOpacity),
    subtitleOffsetY,
    subtitleShimmer: clamp01(subtitleShimmer),
    audioFadeMultiplier,
    titleOpacity: clamp01(titleOpacity),
    orbOpacity: clamp01(orbOpacity),
    activeEventIds,
  };
}