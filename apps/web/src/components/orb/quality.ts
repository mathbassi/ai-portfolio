export interface QualityLevel {
  /** Upper bound for the device pixel ratio. */
  dpr: number;
  /** Share of the particle budget that is drawn. */
  density: number;
}

export interface QualityProfile {
  /** Side of the square texture particles live in: the budget is side². */
  side: number;
  /** Sphere diameter (CSS px) from which the whole budget is drawn. */
  fullSize: number;
  levels: readonly QualityLevel[];
}

export function detectProfile(): QualityProfile {
  const mobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
  const weak = (navigator.hardwareConcurrency || 4) <= 4;
  const dpr = Math.min(devicePixelRatio || 1, mobile ? 1.5 : 1.75);
  const steps = [dpr, Math.min(dpr, 1.25), 1].filter((v, i, all) => i === 0 || v < all[i - 1]!);
  return {
    side: mobile ? (weak ? 128 : 160) : weak ? 192 : 272,
    fullSize: mobile ? 300 : 460,
    levels: [
      ...steps.map((value) => ({ dpr: value, density: 1 })),
      { dpr: Math.min(dpr, 1), density: 0.65 },
      { dpr: Math.min(dpr, 0.85), density: 0.4 },
    ],
  };
}

const WINDOW = 1.5;
const STRIKES = 2;

/** Reports `true` once the frame rate has stayed below the floor for consecutive windows. */
export function createFrameMonitor(minFps: number) {
  let time = 0;
  let frames = 0;
  let strikes = 0;
  return (dt: number): boolean => {
    if (dt > 0.25) return false; // tab switch or a one-off stall, not sustained load
    time += dt;
    frames++;
    if (time < WINDOW) return false;
    strikes = frames / time < minFps ? strikes + 1 : 0;
    time = 0;
    frames = 0;
    if (strikes < STRIKES) return false;
    strikes = 0;
    return true;
  };
}
