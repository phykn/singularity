import type { PixelPen } from './pen.ts';
import { AMBER, BLUE, WHITE, skillColors } from '../art/palette.ts';
import { particleColors } from '../art/particles.ts';
import { CENTER, clamp, orbit } from '../game/geometry.ts';
import type { Point } from '../game/geometry.ts';
import { rarityIds } from '../game/rules.ts';
import type { BossKind, ParticleKind } from '../game/rules.ts';
import type { Effect } from '../game/types.ts';

// How far from the center, in world units, a pierce line reaches.
const PIERCE_REACH = 180;

const effectRows = { hit: 0, impact: 1, burst: 2 } as const;
export type BeamId =
  'basic' | 'chain' | 'pierce' | 'strike' | 'spark' | 'charge' | 'trail' | 'return';
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// Points are world coordinates; glow sizes and contact radii are screen pixels.
export type Painter = {
  sprite(
    id: keyof typeof effectRows,
    point: Point,
    progress: number,
    color: number,
    alpha: number,
    // A kill pop; only one shows per neighborhood.
    pop?: boolean,
  ): void;
  beam(
    id: BeamId,
    from: Point,
    to: Point,
    progress: number,
    color: number,
    alpha: number,
    strength: number,
  ): void;
  contact(point: Point, color: number, alpha: number, radius: number): void;
  // A brightened particle held in place until its delayed pop.
  particle(kind: ParticleKind, point: Point, boss?: BossKind): void;
  // A soft additive light `size` screen pixels across.
  glow(point: Point, color: number, alpha: number, size: number): void;
};
type Anchors = { electron: Point; satellites: readonly Point[]; orbit: number };

export const effectFrame = (id: keyof typeof effectRows, progress: number) =>
  effectRows[id] * 4 + Math.min(3, Math.floor(Math.max(0, progress) * 4));

// How many of each kind stay on screen, newest first; bolts count by the skill that threw them,
// and a field ring thrown by another skill (the Capacitor's discharge) shows only its newest.
const boltSources = ['chain', 'burst', 'fission', 'spark'];
const limits: Record<string, number> = {
  primary: 12,
  chain: 8,
  pierce: 3,
  burst: 6,
  strike: 3,
  trail: 5,
  charge: 1,
  field: 8,
  ring: 1,
  surge: 1,
  return: 10,
  fission: 6,
  spark: 6,
  kill: 10,
  level: 2,
  upgrade: 1,
  absorb: 4,
  convert: 4,
};
export function visibleEffects(effects: readonly Effect[]): Effect[] {
  const counts: Record<string, number> = {},
    shown: Effect[] = [];
  for (let i = effects.length - 1; i >= 0; i--) {
    const fx = effects[i],
      key =
        fx.kind === 'field' && fx.source !== 'field'
          ? 'ring'
          : fx.kind !== 'bolt'
            ? fx.kind
            : boltSources.includes(fx.source ?? '')
              ? fx.source!
              : 'primary';
    counts[key] = (counts[key] ?? 0) + 1;
    if (counts[key] <= limits[key]) shown.push(fx);
  }
  return shown.reverse();
}

function stroke(
  g: PixelPen,
  points: Point[],
  width: number,
  ink: number,
  alpha: number,
  scale: number,
) {
  g.lineStyle(Math.max(1, Math.round(width)) / scale, ink, alpha);
  g.beginPath();
  g.moveTo(points[0].x, points[0].y);
  for (const p of points.slice(1)) g.lineTo(p.x, p.y);
  g.strokePath();
}
// A pixel circle `width` screen pixels thick.
function ring(
  g: PixelPen,
  center: Point,
  radius: number,
  ink: number,
  alpha: number,
  scale: number,
  width = 2,
) {
  if (radius > 0) g.lineStyle(width / scale, ink, alpha).strokeCircle(center.x, center.y, radius);
}
// Small square shards around a point in the effect's color, a little off an even spread.
function shards(
  g: PixelPen,
  center: Point,
  count: number,
  reach: (i: number) => number,
  turn: number,
  ink: number,
  alpha: number,
  pixel: number,
) {
  for (let i = 0; i < count; i++) {
    const angle = ((i + Math.sin(i * 7.3 + turn) * 0.25) * Math.PI * 2) / count + turn;
    g.fillStyle(ink, alpha);
    g.fillRect(
      center.x + Math.cos(angle) * reach(i) - pixel / 2,
      center.y + Math.sin(angle) * reach(i) - pixel / 2,
      pixel,
      pixel,
    );
  }
}
function dot(g: PixelPen, x: number, y: number, ink: number, alpha: number, scale: number) {
  g.fillStyle(ink, alpha);
  g.fillRect(x - 1 / scale, y - 1 / scale, 2 / scale, 2 / scale);
}

// One effect's frame: where its ends are now, how far through its life it is and how it looks.
type Frame = {
  g: PixelPen;
  fx: Effect;
  paint: Painter;
  a: Anchors;
  time: number;
  scale: number;
  from: Point;
  to: Point;
  t: number;
  alpha: number;
  ink: number;
  // Beam strength from damage, and the brightness that goes with it.
  power: number;
  light: number;
  clock: number;
};

const lerpPoint = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

function drawBolt({ g, fx, paint, scale, from, to, t, alpha, ink, power, light, clock }: Frame) {
  const strike = fx.kind === 'strike',
    // Thunderstrike's links between its impacts are thin sparks, under the strikes themselves.
    link = !strike && fx.source === 'strike',
    id: BeamId = strike
      ? 'strike'
      : link || fx.source === 'charge' || fx.source === 'spark'
        ? link
          ? 'spark'
          : (fx.source as BeamId)
        : ['chain', 'burst', 'fission'].includes(fx.source ?? '')
          ? 'chain'
          : 'basic';
  // A strike is a short stub falling onto its target, not a column across the arena.
  const stub = Math.hypot(from.x - to.x, from.y - to.y),
    top = strike && stub > 50 ? lerpPoint(to, from, 50 / stub) : from;
  paint.beam(
    id,
    top,
    to,
    clock,
    ink,
    light * (strike ? Math.min(1, alpha * 1.6) : link ? alpha * 0.5 : alpha),
    link ? 1 : power,
  );
  if (fx.source === 'charge') paint.contact(from, ink, alpha, 9.6);
  if (!strike) return paint.sprite(fx.source === 'charge' ? 'impact' : 'hit', to, t, ink, alpha);
  // Thunderstrike lands hard: a wider bolt, a flash and shards across its splash.
  paint.sprite('impact', to, t, ink, alpha);
  if (t < 0.25) paint.contact(to, WHITE, (1 - t / 0.25) * 0.9, 12);
  ring(g, to, fx.radius * (0.2 + 0.4 * clamp(t / 0.6)), ink, alpha * 0.6, scale, 1);
  const reach = fx.radius * (0.3 + 0.5 * clamp(t / 0.7));
  shards(
    g,
    to,
    4,
    (i) => reach * (i % 2 ? 0.8 : 1),
    (fx.targetId ?? 0) * 0.7,
    ink,
    alpha,
    2 / scale,
  );
}

// Overclock's current along the orbit behind the electron.
function drawTrail({ g, fx, paint, a, scale, ink, power, light, clock }: Frame) {
  const arc = fx.arc;
  if (!arc || arc.sweep <= 0) return;
  const steps = Math.max(1, Math.ceil(arc.sweep / 0.15)),
    angle = (i: number) => arc.start + (arc.sweep * i) / steps;
  for (let i = 0; i < steps; i++)
    paint.beam(
      'trail',
      orbit(angle(i), a.orbit),
      orbit(angle(i + 1), a.orbit),
      clock + i * 0.07,
      ink,
      light,
      power,
    );
  for (const edge of [angle(0), angle(steps)])
    stroke(
      g,
      [orbit(edge, a.orbit - 2 / scale), orbit(edge, a.orbit + 2 / scale)],
      1,
      WHITE,
      0.85,
      scale,
    );
}

// A delayed pop holds its particle bright until its turn, then dissolves it into shards.
function drawKill({ g, fx, paint, time, scale, from }: Frame) {
  const delay = fx.delay ?? 0,
    local = (time - fx.born - delay) / (fx.life - delay);
  if (local < 0) {
    if (fx.particle) paint.particle(fx.particle, from, fx.boss);
    return;
  }
  // A pop matches what died: a white flash and four shards for a plain particle, a heavy
  // impact for a dense one and the full breaking ring and glow only for a giant. Shards never
  // dim: they start white, take the particle's color, then drop out one by one, so a pop
  // leaves no haze.
  const color = fx.particle ? particleColors[fx.particle] : BLUE,
    big = fx.radius > 30,
    small = fx.radius < 10,
    travel = fx.radius * 0.5 + (4 + fx.radius * 0.8) * (1 - (1 - local) ** 2),
    count = big ? 14 : small ? 4 : 6;
  if (!small) paint.sprite(big ? 'burst' : 'impact', from, local, color, 1, true);
  else if (local < 0.15) dot(g, from.x, from.y, WHITE, 1, scale);
  if (big && local < 0.5) paint.glow(from, color, 0.18 * (1 - local * 2), 40 + fx.radius * 0.6);
  shards(
    g,
    from,
    Math.ceil(count * Math.min(1, 1.6 * (1 - local))),
    (i) => travel * (i % 3 ? 1 : 0.7),
    fx.born * 7,
    local < 0.2 ? WHITE : color,
    1,
    2 / scale,
  );
}

const draw: Record<Effect['kind'], (frame: Frame) => void> = {
  bolt: drawBolt,
  strike: drawBolt,
  trail: drawTrail,
  kill: drawKill,
  pierce: ({ paint, from, to, alpha, ink, power, light, clock }) =>
    paint.beam('pierce', from, to, clock, ink, light * alpha, power),
  // The field ring opens to its reach and fades there.
  field: ({ g, fx, scale, from, t, alpha, ink }) => {
    const wave = lerp(fx.radius * 0.4, fx.radius, clamp(t / 0.85)),
      rank = Math.max(1, Math.min(5, fx.rank));
    // Another skill's discharge ring is a faint pulse, never a second orbit.
    ring(g, from, wave, ink, alpha * (fx.source === 'field' ? 0.7 : 0.3), scale, 1);
    if (fx.source !== 'field') return;
    shards(
      g,
      from,
      6,
      (i) => wave * (i % 2 ? 0.9 : 1),
      fx.born,
      ink,
      alpha * 0.85,
      (rank > 2 ? 2 : 1) / scale,
    );
  },
  // The Capacitor's glow; its width carries how full it is.
  charge: ({ fx, paint, from, alpha, ink }) =>
    paint.contact(from, ink, alpha * clamp(fx.width) * 0.3, 10),
  surge: ({ paint, from, t, ink }) => {
    if (t < 0.15) paint.contact(from, ink, (1 - t / 0.15) * 0.7, 9.6);
  },
  return: ({ g, paint, scale, from, to, t, alpha, ink, power, light, clock }) => {
    const travel = clamp(t / 0.7);
    paint.beam('return', from, to, clock, ink, alpha * light, power);
    dot(g, lerp(from.x, to.x, travel), lerp(from.y, to.y, travel), WHITE, alpha, scale);
    if (t >= 0.65) paint.contact(to, ink, (1 - t) / 0.35, (22 + Math.min(power, 3) * 2) / 2.5);
  },
  upgrade: ({ g, fx, scale, from, t, alpha, ink }) => {
    const strength = clamp(fx.rank / 5) + rarityIds.indexOf(fx.rarity) * 0.06;
    if (fx.source === 'range') ring(g, from, fx.radius, ink, alpha * 0.22, scale, 1);
    else if (fx.source === 'recover')
      ring(g, from, fx.radius * (1 + t * 0.6), ink, alpha * 0.65, scale, 1);
    else ring(g, from, (9 + t * (16 + strength * 8)) / scale, ink, alpha * 0.65, scale, 1);
  },
  // A missed particle falls into the core.
  absorb: ({ g, scale, from, t, alpha }) => {
    const q = Math.min(1, t * 2);
    dot(g, lerp(from.x, CENTER.x, q), lerp(from.y, CENTER.y, q), AMBER, alpha, scale);
  },
  convert: ({ g, fx, scale, from, t, alpha }) =>
    ring(g, from, fx.radius * (0.3 + 0.7 * t), particleColors.muon, alpha * 0.7, scale, 1),
  level: ({ g, fx, scale, from, t, alpha, ink }) =>
    ring(g, from, fx.radius * (0.25 + 0.75 * t), ink, alpha * 0.6, scale, 1),
};

export function drawEffect(
  g: PixelPen,
  fx: Effect,
  time: number,
  scale: number,
  paint: Painter,
  a: Anchors,
): void {
  const t = clamp((time - fx.born) / fx.life);
  if (t >= 1) return;
  // A pierce line ends where particles arrive, a little past the spawn circle, not at the
  // edge of the canvas.
  const within = (start: Point, end: Point): Point => {
    const dx = end.x - start.x,
      dy = end.y - start.y,
      fx0 = start.x - CENTER.x,
      fy0 = start.y - CENTER.y,
      a2 = dx * dx + dy * dy,
      b = fx0 * dx + fy0 * dy,
      c = fx0 * fx0 + fy0 * fy0 - PIERCE_REACH * PIERCE_REACH,
      root = b * b - a2 * c;
    if (!a2 || root < 0) return end;
    const t = clamp((-b + Math.sqrt(root)) / a2);
    return { x: start.x + dx * t, y: start.y + dy * t };
  };
  const anchored = (anchor: Effect['anchor'], fallback: Point) =>
      typeof anchor === 'number'
        ? (a.satellites[anchor] ?? fallback)
        : anchor === 'electron'
          ? a.electron
          : fallback,
    from = anchored(fx.anchor, fx.from),
    // A pierce line keeps its direction from wherever its start is now.
    to =
      fx.endAnchor !== undefined
        ? anchored(fx.endAnchor, fx.to)
        : fx.kind === 'pierce'
          ? within(from, { x: from.x + fx.to.x - fx.from.x, y: from.y + fx.to.y - fx.from.y })
          : fx.to,
    power = Math.max(1, Math.min(10, Math.ceil(fx.damage / 10)));
  draw[fx.kind]({
    g,
    fx,
    paint,
    a,
    time,
    scale,
    from,
    to,
    t,
    alpha: Math.pow(1 - t, 0.7),
    ink: fx.source ? skillColors[fx.source] : fx.kind === 'trail' ? skillColors.overclock : BLUE,
    power,
    light: 0.7 + 0.22 * (fx.damage / (fx.damage + 10)),
    clock: time + fx.born * 3 + (fx.kind === 'strike' ? ((fx.targetId ?? 0) % 4) / 12 : 0),
  });
}
