import type Phaser from 'phaser';
import type { Rhythm } from '../session/rhythm.ts';
import type { Point } from '../game/geometry.ts';
import { WHITE, BLUE, GOLD } from '../art/palette.ts';

const turn = Math.PI * 2;
const INK = 0x080a0e;
const CREAM = 0xfff1c0;

// 7x7 judgment marks.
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
    // A one-pixel arc; `dithered` keeps only the pixels on one screen checkerboard, so the
    // pattern stays even along every direction of the arc.
    arc = (
      r: number,
      start: number,
      end: number,
      color: number,
      alpha: number,
      dithered = false,
      from = { x: cx, y: cy },
    ) => {
      const seen = new Set<number>(),
        steps = Math.max(1, Math.ceil(Math.abs(end - start) * r * 1.5));
      g.fillStyle(color, alpha);
      for (let i = 0; i <= steps; i++) {
        const p = at(start + ((end - start) * i) / steps, r, from),
          key = p.y * 8192 + p.x;
        if (seen.has(key) || (dithered && (p.x + p.y) % 2)) continue;
        seen.add(key);
        g.fillRect(p.x, p.y, 1, 1);
      }
    },
    // A straight one-pixel tick (Bresenham) across the band at `angle`.
    tick = (angle: number, color: number, alpha: number) => {
      const a = at(angle, radius - 2),
        b = at(angle, radius + 5),
        dx = Math.abs(b.x - a.x),
        dy = -Math.abs(b.y - a.y),
        sx = a.x < b.x ? 1 : -1,
        sy = a.y < b.y ? 1 : -1;
      let { x, y } = a,
        err = dx + dy;
      g.fillStyle(color, alpha);
      for (;;) {
        g.fillRect(x, y, 1, 1);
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
    // A slim band just outside the orbit marks the accepted segment: two pixels of the
    // electron's cyan while it waits (a hue no particle or orbit state takes), brighter as the
    // electron nears, and three pixels of gold while open. Its thirds fill cream as the beats
    // in a row land, and a tick closes each end.
    // A dark backing keeps the band readable over a red or amber orbit and a crowd.
    for (let r = radius; r <= radius + 6; r++) arc(r, a - half, a + half, 0x000000, 0.6);
    const third = (2 * half) / 3,
      gap = 1 / (radius + 3);
    for (let i = 0; i < 3; i++) {
      const from = a - half + third * i + (i ? gap : 0),
        to = a - half + third * (i + 1) - (i < 2 ? gap : 0),
        lit = i < rhythm.hits;
      for (let r = radius + 2; r <= radius + (open || lit ? 4 : 3); r++)
        arc(
          r,
          from,
          to,
          lit ? CREAM : open ? GOLD : BLUE,
          open || lit ? 1 : approaching ? 0.85 : 0.6,
        );
    }
    for (const edge of [-1, 1])
      tick(a + edge * half, open ? WHITE : BLUE, open ? 1 : approaching ? 0.8 : 0.45);
  }
  const age = rhythm.feedbackAge / 1000;
  if (rhythm.feedback === 'complete' && age < 0.65) {
    const fade = 1 - age / 0.65;
    if (!reducedMotion) {
      const reach = Math.round(radius + (extent - radius) * Math.min(1, age / 0.24));
      arc(reach, 0, turn, WHITE, fade * 0.85);
      arc(reach - 1, 0, turn, WHITE, fade * 0.5, true);
      arc(Math.max(0, reach - 6), 0, turn, BLUE, fade * 0.65);
    }
    arc(radius, 0, turn, BLUE, fade);
    arc(radius + 1, 0, turn, BLUE, fade * 0.6, true);
  }
  if (rhythm.feedback && age < 0.65) {
    // The judgment stands outside the orbit, clear of the electron, and blinks out.
    const left = 0.65 - age;
    if (left < 0.2 && Math.floor(left * 20) % 2) return;
    const p = at(rhythm.judgmentAngle, radius + 14),
      mark = rhythm.feedback === 'miss' ? marks.miss : marks.hit,
      color = rhythm.feedback === 'miss' ? 0xf27883 : 0x91ffe2,
      lit = (x: number, y: number) => mark[y]?.[x] === '#';
    g.fillStyle(INK, 1);
    for (let y = -1; y <= 7; y++)
      for (let x = -1; x <= 7; x++)
        if (!lit(x, y) && (lit(x - 1, y) || lit(x + 1, y) || lit(x, y - 1) || lit(x, y + 1)))
          g.fillRect(p.x - 3 + x, p.y - 3 + y, 1, 1);
    // A hit sends a ring out from the mark.
    if (rhythm.feedback !== 'miss' && !reducedMotion && age < 0.3)
      arc(Math.round(6 + age * 30), 0, turn, color, 1 - age / 0.3, false, p);
    g.fillStyle(color, 1);
    for (let y = 0; y < 7; y++)
      for (let x = 0; x < 7; x++) if (lit(x, y)) g.fillRect(p.x - 3 + x, p.y - 3 + y, 1, 1);
  }
}
