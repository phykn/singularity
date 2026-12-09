import Phaser from 'phaser';
import { particleArt, particlePalettes } from '../art/particles.ts';
import { damageNumberSeconds } from '../game/Game.ts';
import { CENTER, clamp } from '../game/geometry.ts';
import type { Point } from '../game/geometry.ts';
import type { DamageNumber } from '../game/types.ts';

// Images reused frame to frame; whatever a frame does not draw is hidden.
export class SpritePool {
  private readonly images: Phaser.GameObjects.Image[] = [];
  private readonly add: Phaser.GameObjects.GameObjectFactory;
  private used = 0;
  private visible = 0;

  constructor(add: Phaser.GameObjects.GameObjectFactory) {
    this.add = add;
  }
  begin(): void {
    this.used = 0;
  }
  end(): void {
    for (let i = this.used; i < this.visible; i++)
      this.images[i].setActive(false).setVisible(false);
    this.visible = this.used;
  }
  draw(
    point: Point,
    key: string,
    scale = 1,
    alpha = 1,
    depth = 0.5,
    frame?: number,
    rotation = 0,
    scaleY = scale,
  ) {
    const image = (this.images[this.used++] ??= this.add.image(point.x, point.y, key));
    if (image.texture.key !== key || (frame !== undefined && Number(image.frame.name) !== frame))
      image.setTexture(key, frame);
    return image
      .setPosition(Math.round(point.x), Math.round(point.y))
      .setScale(scale, scaleY)
      .setAlpha(alpha)
      .setDepth(depth)
      .setRotation(rotation)
      .setTint(0xffffff)
      .setTintMode(0)
      .setBlendMode(0)
      .setActive(true)
      .setVisible(true);
  }
}

const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// Fills (or refills) a texture with one color whose alpha steps in sixths. Wide washes (the
// vignette and the alarm) are ordered-dithered between steps so they never band; small
// lights keep clean concentric steps, so a glow reads as crisp rings, not as noise. Lights are
// painted at the size they are drawn, never scaled, so they stay on the art pixel grid.
export function paintLight(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  alpha: (x: number, y: number) => number,
  shade = 255,
  dither = true,
): void {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const texture = scene.textures.createCanvas(key, width, height)!,
    ctx = texture.getContext(),
    image = ctx.createImageData(width, height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4,
        level = alpha(x, y) * 6 + (dither ? bayer[(y % 4) * 4 + (x % 4)] / 16 - 0.5 : 0);
      image.data.fill(shade, i, i + 3);
      image.data[i + 3] = Math.round((clamp(Math.round(level), 0, 6) / 6) * 255);
    }
  ctx.putImageData(image, 0, 0);
  texture.refresh();
}

// A round additive light `radius` art pixels across its half, painted once per radius.
export function glowTexture(scene: Phaser.Scene, radius: number): string {
  const r = Math.max(2, Math.min(144, Math.round(radius))),
    key = `glow-${r}`;
  if (!scene.textures.exists(key))
    paintLight(
      scene,
      key,
      r * 2,
      r * 2,
      (x, y) => {
        const d = Math.hypot(x + 0.5 - r, y + 0.5 - r) / r;
        return d >= 1 ? 0 : d < 0.25 ? 0.6 - d * 0.6 : 0.45 * (1 - (d - 0.25) / 0.75);
      },
      255,
      false,
    );
  return key;
}

// How far each frame of a sprite sheet reaches from its center, in pixels.
export function spriteRadii(scene: Phaser.Scene, key: string): number[] {
  const texture = scene.textures.get(key),
    source = texture.getSourceImage() as CanvasImageSource & { width: number; height: number },
    canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0);
  const pixels = ctx.getImageData(0, 0, source.width, source.height).data;
  return texture
    .getFrameNames()
    .map(Number)
    .sort((a, b) => a - b)
    .map((name) => {
      const frame = texture.get(name),
        middleX = frame.cutWidth / 2,
        middleY = frame.cutHeight / 2;
      let reach = 1;
      for (let y = 0; y < frame.cutHeight; y++)
        for (let x = 0; x < frame.cutWidth; x++)
          if (pixels[((frame.cutY + y) * source.width + frame.cutX + x) * 4 + 3] > 0)
            reach = Math.max(reach, Math.hypot(x + 0.5 - middleX, y + 0.5 - middleY));
      return reach;
    });
}

export function createParticleTextures(scene: Phaser.Scene): void {
  for (const [key, rows] of Object.entries(particleArt)) {
    const texture = scene.textures.createCanvas(key, rows[0].length, rows.length)!,
      ctx = texture.getContext(),
      palette = particlePalettes[key as keyof typeof particleArt];
    rows.forEach((row, y) =>
      [...row].forEach((char, x) => {
        if (char === '.') return;
        ctx.fillStyle = palette[Number(char)];
        ctx.fillRect(x, y, 1, 1);
      }),
    );
    texture.refresh();
  }
}

// 3x5 digits, each glyph one string read row by row.
const small = [
  '111101101101111',
  '010110010010111',
  '111001111100111',
  '111001111001111',
  '101101111001001',
  '111100111001111',
  '111100111101111',
  '111001010010010',
  '111101111101111',
  '111101111001111',
  '000000111000000',
];
const fonts = {
  crit: { glyphs: small, width: 3, glyph: 2, color: '#ffda96' },
  normal: { glyphs: small, width: 3, glyph: 1, color: '#dcecf2' },
  low: { glyphs: small, width: 3, glyph: 1, color: '#8fbccb' },
};
type Font = keyof typeof fonts;

// Integer damage labels in hand-drawn 3x5 pixel digits with a one-pixel dark outline, one art
// pixel per font pixel and two for crits, which take their own color. Hits on one spot in one
// moment merge into one number; at most three crits and only the newest routine hit show, so
// the field never fills with numbers. Labels that would overlap stack upward, and all stay
// inside the arena (`reach` canvas pixels either side of `centerX`).
export class DamageLabels {
  private readonly texts: Phaser.GameObjects.BitmapText[] = [];
  private readonly add: Phaser.GameObjects.GameObjectFactory;

  constructor(scene: Phaser.Scene) {
    this.add = scene.add;
    for (const [key, { glyphs, width, glyph: dot, color }] of Object.entries(fonts)) {
      const height = glyphs[0].length / width,
        cell = { width: width * dot + 2, height: height * dot + 2 },
        canvas = document.createElement('canvas'),
        ctx = canvas.getContext('2d')!;
      canvas.width = cell.width * glyphs.length;
      canvas.height = cell.height;
      glyphs.forEach((glyph, i) => {
        const lit = (p: number) => glyph[p] === '1';
        ctx.fillStyle = '#080a0e';
        for (let p = 0; p < glyph.length; p++)
          if (lit(p))
            for (const [dx, dy] of [
              [-1, 0],
              [1, 0],
              [0, -1],
              [0, 1],
              [1, 1],
            ])
              ctx.fillRect(
                i * cell.width + 1 + (p % width) * dot + dx,
                1 + Math.floor(p / width) * dot + dy,
                dot,
                dot,
              );
        ctx.fillStyle = color;
        for (let p = 0; p < glyph.length; p++)
          if (lit(p))
            ctx.fillRect(
              i * cell.width + 1 + (p % width) * dot,
              1 + Math.floor(p / width) * dot,
              dot,
              dot,
            );
      });
      scene.textures.addCanvas(`damage-${key}`, canvas);
      // Phaser declares font data; Parse returns its cache entry.
      const entry = Phaser.GameObjects.RetroFont.Parse(scene, {
        image: `damage-${key}`,
        width: cell.width,
        height: cell.height,
        chars: '0123456789-',
        charsPerRow: 11,
        'offset.x': 0,
        'offset.y': 0,
        'spacing.x': 0,
        'spacing.y': 0,
        lineSpacing: 0,
      }) as unknown as { data: Phaser.Types.GameObjects.BitmapText.BitmapFontData };
      entry.data.size = cell.height;
      for (const glyph of Object.values(entry.data.chars))
        Object.assign(glyph, { xAdvance: width * dot + 2 });
      scene.cache.bitmapFont.add(`damage-${key}`, entry);
    }
  }

  draw(
    numbers: readonly DamageNumber[],
    now: number,
    // The arena's top and bottom rows: labels stay between them, clear of the HUD.
    top: number,
    bottom: number,
    centerX: number,
    centerY: number,
    scale: number,
    reach: number,
    // The electron's canvas point: labels keep clear of it so the player stays in sight.
    electron?: { x: number; y: number },
  ): void {
    const merged: { x: number; y: number; born: number; value: number; crit: boolean }[] = [];
    for (const n of numbers.slice(-40)) {
      const x = centerX + (n.x - CENTER.x) * scale,
        y = centerY + (n.y - CENTER.y) * scale,
        same = merged.find(
          (m) =>
            Math.abs(m.born - n.born) < 0.12 && Math.abs(m.x - x) < 18 && Math.abs(m.y - y) < 18,
        );
      if (same) {
        same.value += n.value;
        same.crit ||= !!n.crit;
      } else merged.push({ x, y, born: n.born, value: n.value, crit: !!n.crit });
    }
    const shown = [
        ...merged.filter((n) => !n.crit).slice(-1),
        ...merged.filter((n) => n.crit).slice(-3),
      ].sort((a, b) => b.born - a.born),
      placed: { x: number; y: number; w: number; h: number }[] = [];
    let used = 0;
    for (const damage of shown) {
      // A hit outside the arena has no label rather than one pinned to its edge.
      if (Math.abs(damage.x - centerX) > reach + 6) continue;
      const age = now - damage.born,
        left = damageNumberSeconds - age,
        label = String(Math.round(damage.value)),
        // White for a hit, gold only for a crit, a cool blue for a graze.
        font: Font = damage.crit ? 'crit' : damage.value > 2 ? 'normal' : 'low',
        { glyphs, width, glyph } = fonts[font],
        size = (glyphs[0].length / width) * glyph + 2,
        w = label.length * (width * glyph + 2),
        x = Math.round(clamp(damage.x, centerX - reach + w / 2, centerX + reach - w / 2));
      let y = Math.round(clamp(damage.y - 5 - age * 16, top + size, bottom));
      // Rise above every label in the way; a label with no room left is dropped.
      let free = false;
      for (let tries = 0; tries < 7 && y >= top + size; tries++) {
        const hit = placed.find(
          (p) => Math.abs(p.x - x) * 2 < p.w + w + 4 && y > p.y - p.h && y - size < p.y,
        );
        const covers =
            electron &&
            Math.abs(electron.x - x) * 2 < w + 18 &&
            y > electron.y - 9 &&
            y - size < electron.y + 9,
          blocker = hit ?? (covers ? { y: electron.y + 9, h: 18 } : undefined);
        if (!blocker) {
          free = true;
          break;
        }
        y = blocker.y - blocker.h;
      }
      if (!free) continue;
      placed.push({ x, y, w, h: size });
      const key = `damage-${font}`,
        text = (this.texts[used++] ??= this.add
          .bitmapText(0, 0, key, '', size)
          .setOrigin(0.5, 1)
          // Above the electron's dark backing (1.85), below its glow and sprite.
          .setDepth(1.87));
      if (text.font !== key) text.setFont(key, size);
      text
        .setText(label)
        .setPosition(x, y)
        // The last moments blink out instead of fading, so no half-transparent pixels show.
        .setVisible(left > 0.3 || Math.floor(left * 16) % 2 === 0)
        .setActive(true);
    }
    for (const text of this.texts.slice(used))
      if (text.visible) text.setActive(false).setVisible(false);
  }
}
