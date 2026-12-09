import type { ParticleKind } from '../game/rules.ts';
import type { BossKind } from '../game/rules.ts';

// The electron and satellites are drawn in code. Digits index the palette: 1 rim, 2 shade,
// 3 body, 4 highlight, 5 outline.
type Cell = (dx: number, dy: number) => string;

function draw(cell: Cell, size = 24): string[] {
  const middle = size / 2 - 0.5;
  return Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => cell(x - middle, y - middle)).join(''),
  );
}

function ball(dx: number, dy: number, radius: number): string {
  const distance = Math.hypot(dx, dy);
  if (distance > radius) return '.';
  if (distance > radius - 1) return '1';
  if (dx < -radius * 0.1 && dx > -radius * 0.65 && dy < -radius * 0.15 && dy > -radius * 0.7)
    return '4';
  return Math.hypot(dx + radius * 0.25, dy + radius * 0.3) > radius * 0.78 ? '2' : '3';
}

const sphere = (diameter: number) => draw((dx, dy) => ball(dx, dy, diameter / 2), 12);

// The player's electron: a white-hot orb, its middle burning white through a cyan body, in a
// dark one-pixel outline, so it stays the brightest, cleanest point on the field. The crackle
// around it is drawn live.
const electron = draw((dx, dy) => {
  const distance = Math.hypot(dx, dy);
  if (distance <= 1.6) return '4';
  if (distance <= 2.8) return '3';
  if (distance <= 4.2) return distance <= 3.6 && dx + dy < 0 ? '3' : '2';
  if (distance <= 5.2) return '1';
  return distance <= 6.2 ? '5' : '.';
});
export const particleArt = { electron, electronSurge: electron, satellite: sphere(6) };

export const particlePalettes: Record<keyof typeof particleArt, string[]> = {
  electron: ['', '#2aa6d2', '#6edff7', '#c6f7ff', '#ffffff', '#123c50'],
  electronSurge: ['', '#c08622', '#f0c35a', '#ffecb0', '#ffffff', '#24160a'],
  satellite: ['', '#296175', '#499ab0', '#91dceb', '#e4fcff'],
};

// Frames in src/art/assets/particles.png (16px) and bosses.png (48px), packed by
// `npm run build:art` from assets/particle-art/sprites.mjs and assets/boss-art.
export const particleFrames: Record<ParticleKind, number> = {
  quark: 0,
  proton: 1,
  muon: 2,
  neutron: 3,
  neutrino: 4,
  meson: 5,
};
export const bossFrames: Record<BossKind, number> = {
  gluon: 0,
  w: 1,
  z: 2,
  tau: 3,
  top: 4,
  higgs: 5,
};
// Body colours of each sprite, used for pops and shards.
export const particleColors: Record<ParticleKind, number> = {
  quark: 0xc4657a,
  proton: 0xd98b45,
  muon: 0xa894ec,
  neutron: 0xa89a84,
  neutrino: 0xa8aebe,
  meson: 0xa6cc5c,
};
