import type { ParticleKind } from '../game/rules.ts';
import type { BossKind } from '../game/rules.ts';

// The electron is drawn in code. Digits index the palette: 1 rim, 2 shade, 3 body, 4 highlight,
// 5 outline.
type Cell = (dx: number, dy: number) => string;

function draw(cell: Cell): string[] {
  return Array.from({ length: 16 }, (_, y) =>
    Array.from({ length: 16 }, (_, x) => cell(x - 7.5, y - 7.5)).join(''),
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

const sphere = (diameter: number) => draw((dx, dy) => ball(dx, dy, diameter / 2));

// The player's electron: a white-hot ball in a dark one-pixel outline with four spark points,
// so it never reads as one of the round particles around it.
const electron = draw((dx, dy) => {
  const distance = Math.hypot(dx, dy);
  if (distance <= 3.5) return ball(dx, dy, 3.5);
  if (distance <= 4.5) return '5';
  return Math.min(Math.abs(dx), Math.abs(dy)) < 1 && distance <= 6 ? '4' : '.';
});
export const particleArt = { electron, electronSurge: electron, satellite: sphere(4) };

export const particlePalettes: Record<keyof typeof particleArt, string[]> = {
  electron: ['', '#4fc6e6', '#8fe6f7', '#d2f8ff', '#ffffff', '#081a26'],
  electronSurge: ['', '#c8932e', '#f0c35a', '#ffe9a8', '#ffffff', '#24160a'],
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
  muon: 0x9a86d4,
  neutron: 0xa89a84,
  neutrino: 0xa8aebe,
  meson: 0xa6cc5c,
};
