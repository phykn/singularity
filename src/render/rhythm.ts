import type Phaser from 'phaser';
import type { Rhythm } from '../session/rhythm.ts';
import type { Point } from '../game/geometry.ts';
import { WHITE, BLUE } from '../art/palette.ts';
import { DETAIL } from './timeline.ts';

const turn = Math.PI * 2;
const INK = 0x080a0e;
const CREAM = 0xfff1c0;
const OPEN = 0x5cffb0;
const WAIT = 0x3cbc8a;
const FAR = 0x2a8a64;
const SHADE = 0x164a38;

// 7x7 judgment marks, drawn two canvas pixels to a cell.
const marks = {
  hit: ['......#', '.....##', '#...##.', '##.##..', '.###...', '..#....', '.......'],
  miss: ['#.....#', '##...##', '.##.##.', '..###..', '.##.##.', '##...##', '#.....#'],
};

// The beat gate, its hits and its judgment, drawn in canvas pixels on `g`, which carries no
// transform: `center` is a canvas point and `radius` and `extent` are canvas pixels.
export function drawRhythm(
  g: Phaser.GameObjects.Graphics,
  rhythm: Rhythm,
  center: Point,
  radius: number,
  reducedMotion: boolean,
  extent: number,
): void {
  const cx = Math.round(center.x),
    cy = Math.round(center.y),
    at = (angle: number, r: number, from = { x: cx, y: cy }) => ({
      x: from.x + Math.round(Math.cos(angle) * r),
      y: from.y + Math.round(Math.sin(angle) * r),
    }),
    // A one-pixel arc.
    arc = (
      r: number,
      start: number,
      end: number,
      color: number,
      alpha: number,
      from = { x: cx, y: cy },
    ) => {
      const seen = new Set<number>(),
        steps = Math.max(1, Math.ceil(Math.abs(end - start) * r * 1.5));
      g.fillStyle(color, alpha);
      for (let i = 0; i <= steps; i++) {
        const p = at(start + ((end - start) * i) / steps, r, from),
          key = p.y * 8192 + p.x;
        if (seen.has(key)) continue;
        seen.add(key);
        g.fillRect(p.x, p.y, 1, 1);
      }
    },
    // A solid ring segment: every canvas pixel whose center lies between the two radii and the
    // two angles, so the band has no holes and an even edge.
    band = (
      inner: number,
      outer: number,
      start: number,
      end: number,
      color: number,
      alpha: number,
    ) => {
      const middle = (start + end) / 2,
        half = Math.abs(end - start) / 2,
        reach = Math.ceil(outer) + 1;
      g.fillStyle(color, alpha);
      for (let y = -reach; y <= reach; y++)
        for (let x = -reach; x <= reach; x++) {
          const d = Math.hypot(x + 0.5, y + 0.5);
          if (d < inner || d >= outer + 1) continue;
          const off = Math.atan2(y + 0.5, x + 0.5) - middle;
          if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= half)
            g.fillRect(cx + x, cy + y, 1, 1);
        }
    },
    // A straight two-pixel cap (Bresenham) across the band at `angle`.
    tick = (angle: number, color: number, alpha: number) => {
      const a = at(angle, radius - 3),
        b = at(angle, radius + 15),
        dx = Math.abs(b.x - a.x),
        dy = -Math.abs(b.y - a.y),
        sx = a.x < b.x ? 1 : -1,
        sy = a.y < b.y ? 1 : -1;
      let { x, y } = a,
        err = dx + dy;
      g.fillStyle(color, alpha);
      for (;;) {
        g.fillRect(x, y, 2, 2);
        if (x === b.x && y === b.y) break;
        const e2 = 2 * err;
        if (e2 >= dy) [err, x] = [err + dy, x + sx];
        if (e2 <= dx) [err, y] = [err + dx, y + sy];
      }
    };
  if (rhythm.active) {
    const a = rhythm.gateAngle,
      half = rhythm.windowAngle,
      open = rhythm.open,
      approaching = rhythm.gateAngle - rhythm.angle < Math.PI * 2;
    // A band outside the orbit, clear of the electron's orb and its sparks, brackets the
    // accepted segment, four solid pixels: deep mint while it waits, a step brighter as the
    // electron nears, and bright mint while open, a hue no beam, damage number or particle
    // uses, matching the hit mark. Its thirds fill cream as the beats in a row land. Its outer
    // row is a solid darker tone, so it reads as a rail, and a two-pixel cap at each end
    // crosses the orbit like a goalpost, marking where the electron enters and leaves. A one-pixel dark edge keeps it readable over a red
    // or amber orbit and a crowd.
    const inner = radius + 12,
      outer = radius + 15;
    band(inner - 1, outer + 1, a - half, a + half, 0x000000, 0.8);
    const third = (2 * half) / 3,
      gap = 2 / outer;
    for (let i = 0; i < 3; i++) {
      const from = a - half + third * i + (i ? gap : 0),
        to = a - half + third * (i + 1) - (i < 2 ? gap : 0),
        lit = i < rhythm.hits,
        body = lit ? CREAM : open ? OPEN : approaching ? WAIT : FAR;
      band(inner, outer - 1, from, to, body, 1);
      band(outer, outer, from, to, lit ? 0xb8a060 : SHADE, 1);
    }
    for (const edge of [-1, 1]) tick(a + edge * half, open ? OPEN : approaching ? WAIT : FAR, 1);
  }
  const age = rhythm.feedbackAge / 1000;
  if (rhythm.feedback === 'complete' && age < 0.65) {
    const fade = 1 - age / 0.65;
    if (!reducedMotion) {
      const reach = Math.round(radius + (extent - radius) * Math.min(1, age / 0.24));
      arc(reach, 0, turn, WHITE, fade * 0.85);
      arc(reach - 1, 0, turn, WHITE, fade * 0.5);
      arc(Math.max(0, reach - 9), 0, turn, BLUE, fade * 0.65);
    }
    arc(radius, 0, turn, BLUE, fade);
    arc(radius + 1, 0, turn, BLUE, fade * 0.6);
  }
  if (rhythm.feedback && age < 0.65) {
    // The judgment stands outside the orbit, clear of the electron, and blinks out.
    const left = 0.65 - age;
    if (left < 0.2 && Math.floor(left * 20) % 2) return;
    const p = at(rhythm.judgmentAngle, radius + 14 * DETAIL),
      mark = rhythm.feedback === 'miss' ? marks.miss : marks.hit,
      color = rhythm.feedback === 'miss' ? 0xf27883 : 0x91ffe2,
      lit = (x: number, y: number) => mark[y]?.[x] === '#';
    g.fillStyle(INK, 1);
    for (let y = -1; y <= 7; y++)
      for (let x = -1; x <= 7; x++)
        if (!lit(x, y) && (lit(x - 1, y) || lit(x + 1, y) || lit(x, y - 1) || lit(x, y + 1)))
          g.fillRect(p.x - 7 + x * 2, p.y - 7 + y * 2, 2, 2);
    // A hit sends a ring out from the mark.
    if (rhythm.feedback !== 'miss' && !reducedMotion && age < 0.3)
      arc(Math.round(10 + age * 45), 0, turn, color, 1 - age / 0.3, p);
    g.fillStyle(color, 1);
    for (let y = 0; y < 7; y++)
      for (let x = 0; x < 7; x++) if (lit(x, y)) g.fillRect(p.x - 7 + x * 2, p.y - 7 + y * 2, 2, 2);
  }
}
