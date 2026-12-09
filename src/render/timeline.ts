import { BLUE, VIOLET } from '../art/palette.ts';
import { clamp, orbit } from '../game/geometry.ts';
import type { Game } from '../game/Game.ts';

// Shared by the scene, the HUD and sound: pure stages of the ending and of crossing into endless.
export const singularitySilenceSeconds = 0.15;

// In portrait the orbit sits a little above the middle, low enough that the space under it
// is not left empty and high enough to clear the card panel; a tall, narrow column (a
// tablet's) lets the arena grow to half its height rather than stay as wide as the column.
export function arenaViewport(width: number, height: number) {
  const portrait = height > width,
    scale = Math.min(portrait ? Math.max(width, height / 2) : width, height) / 360;
  return { scale, centerY: portrait ? Math.max(170 * scale + 8, height * 0.46) : height / 2 };
}

// How many art pixels now stand where one did when an art pixel was one and a half world
// units: pixel-sized marks, lights and offsets drawn by hand multiply by it.
export const DETAIL = 1.5;

// The scene draws at art resolution, one canvas pixel per art pixel, and the browser
// upscales the canvas once by `px` whole device pixels. An art pixel is about one world unit
// of the arena wide. `unit` is CSS pixels per canvas pixel; the canvas rounds up to cover the
// window and its container clips the overshoot.
export function pixelFrame(
  width: number,
  height: number,
  arenaWidth: number,
  arenaHeight: number,
  density: number,
) {
  const px = Math.max(
      1,
      Math.round((arenaViewport(arenaWidth, arenaHeight).scale * 1.5 * density) / DETAIL),
    ),
    unit = px / density;
  // The browser rounds a CSS size to 1/64 pixel, so a canvas `n * unit` wide drifts by a
  // device pixel somewhere across the screen unless that size is whole: the canvas grows in
  // steps of `step` pixels, the fewest that make a whole number of CSS pixels.
  let step = 1;
  while (step < 64 && Math.abs(step * unit - Math.round(step * unit)) > 1e-6) step++;
  if (step === 64) step = 1;
  const fit = (size: number) => Math.max(1, Math.ceil(size / unit / step)) * step;
  return { unit, width: fit(width), height: fit(height) };
}

export function endingFrame(game: Game) {
  if (!['collapse', 'ending', 'result'].includes(game.phase)) return null;
  const success = game.outcome === 'success',
    collapsing = game.phase === 'collapse',
    p = game.phase === 'result' ? 1 : clamp(game.phaseProgress),
    t = game.rules.time;
  const f = {
    stage: '',
    success,
    radius: 0,
    angle: game.angle,
    absorb: 0,
    core: 1,
    hole: 0,
    glow: 0,
    hud: 1,
    flash: 0,
    fracture: 0,
  };
  const contactAngle = game.angle + Math.PI * 2.6,
    contactRadius = Math.min(game.radius, game.core * 0.92);
  if (success && collapsing) {
    const still = 1 - singularitySilenceSeconds / t.collisionSeconds,
      q = clamp((p - 0.34) / (still - 0.34));
    f.stage = p < 0.34 ? 'accelerate' : p < still ? 'compress' : 'silence';
    f.radius = game.radius * (1 - 0.06 * clamp(p / 0.34)) * (1 - q) ** 2;
    f.core = (1 - q) ** 2;
    f.angle += Math.PI * (p < 0.34 ? 0.8 * (p / 0.34) ** 2 : 0.8 + q * 5.5);
    f.absorb = q;
    f.hud = 1 - 0.78 * clamp(p / 0.88);
  } else if (success) {
    const s = p * t.successEndingSeconds;
    f.stage = s < 0.4 ? 'formation' : s < 2.1 ? 'settle' : 'quiet';
    f.hole = s < 0.4 ? [2, 5, 10, 17, 24][Math.min(4, Math.floor(s / 0.08))] : 24;
    f.glow = (1 - clamp((s - 0.08) / 0.8)) ** 2;
    f.hud = 0.22;
    f.absorb = 1;
    f.flash = 1 - clamp(s / 0.12);
  } else if (collapsing) {
    const q = clamp((p - 0.25) / 0.75);
    f.stage = p < 0.25 ? 'unstable' : 'spiral';
    f.radius = game.radius + (contactRadius - game.radius) * q ** 1.5;
    f.angle += Math.PI * (p * 1.2 + q * q * 1.4);
    f.fracture = clamp((p - 0.15) / 0.25);
    f.absorb = clamp((p - 0.5) / 0.5);
  } else {
    const s = p * t.failureEndingSeconds;
    f.stage = s < 0.2 ? 'impact' : 'empty';
    f.flash = 1 - clamp(s / 0.2);
    f.fracture = 1;
    f.absorb = 1;
  }
  return {
    ...f,
    contact: success ? null : orbit(contactAngle, contactRadius),
    contactFrom: success
      ? null
      : orbit(contactAngle, game.radius + game.rules.orbit.electronRadius * 2),
    contactAngle,
    electron: collapsing && f.stage !== 'silence' ? orbit(f.angle, f.radius) : null,
    quiet: f.stage === 'silence' || f.stage === 'quiet' || f.stage === 'empty',
  };
}
export type EndingFrame = NonNullable<ReturnType<typeof endingFrame>>;

export function beyondFrame(game: Game, reducedMotion = false) {
  if (game.phase !== 'crossing') return null;
  const radius = game.rules.orbit.radius,
    t = Math.min(game.phaseTicks / game.rules.time.tickRate, game.rules.time.beyondSeconds);
  const contract = clamp((t - 0.2) / 0.55),
    trail = clamp((t - 1.6) / 0.65),
    expand = clamp((t - 0.9) / 1.5),
    ease = 1 - (1 - expand) ** 3,
    blend = clamp((t - 1.05) / 0.95);
  const channel = (shift: number) =>
    Math.round(
      ((BLUE >> shift) & 255) + (((VIOLET >> shift) & 255) - ((BLUE >> shift) & 255)) * blend,
    );
  return {
    stage:
      t < 0.2 ? 'depart' : t < 0.75 ? 'contract' : t < 0.9 ? 'quiet' : t < 1.45 ? 'open' : 'orbit',
    ring: reducedMotion ? radius : radius * ease,
    core: reducedMotion ? 0 : 24 * (1 - contract) ** 2,
    alpha: reducedMotion ? clamp((t - 0.9) / 0.6) : 1,
    electron: clamp((t - 1.05) / 0.4),
    angle: game.angle - (reducedMotion ? 0 : (1 - ease) * Math.PI),
    color: (channel(16) << 16) | (channel(8) << 8) | channel(0),
    opacity: 0.8 - 0.48 * clamp((t - 1.45) / 0.95),
    point: contract * (1 - clamp((t - 0.9) / 0.35)),
    trail: trail * trail * (3 - 2 * trail),
    dust: clamp(expand / 0.12) * (1 - expand) * 0.35,
    expand,
  };
}
