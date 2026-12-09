export const effectShades = ['', '#61727d', '#a9bac4', '#f1fcff', '#644425', '#e8c27d', '#f1fcff'];

// Native pixel artwork: solid cells, shared centers, and no blur or stray texture.
function sheet(width, height, cellWidth, cellHeight) {
  const pixels = new Map();
  return {
    width,
    height,
    pixels,
    frame(col, row) {
      const pixel = (x, y, shade = 3) => {
        if (x < 0 || y < 0 || x >= cellWidth || y >= cellHeight) return;
        const px = col * cellWidth + x,
          py = row * cellHeight + y;
        pixels.set(py * width + px, [px, py, shade]);
      };
      const line = (x, y, toX, toY, shade = 3, thick = false) => {
        const dx = Math.abs(toX - x),
          dy = -Math.abs(toY - y);
        const sx = x < toX ? 1 : -1,
          sy = y < toY ? 1 : -1;
        let error = dx + dy;
        for (;;) {
          pixel(x, y, shade);
          if (thick) pixel(x, y + 1, shade === 3 ? 2 : shade);
          if (x === toX && y === toY) break;
          const twice = error * 2;
          if (twice >= dy) {
            error += dy;
            x += sx;
          }
          if (twice <= dx) {
            error += dx;
            y += sy;
          }
        }
      };
      return { pixel, line };
    },
  };
}

// A one-pixel circle, or every `gap`th stretch of it left out to break it up.
function circle(pixel, radius, shade, gap = 0) {
  const steps = Math.max(8, Math.round(radius * 8));
  for (let i = 0; i < steps; i++) {
    if (gap && Math.floor((i / steps) * 12) % gap === 0) continue;
    const angle = (i / steps) * Math.PI * 2;
    pixel(
      16 + Math.round(Math.cos(angle) * radius),
      16 + Math.round(Math.sin(angle) * radius),
      shade,
    );
  }
}
function disc(pixel, radius, shade) {
  for (let y = -radius; y <= radius; y++)
    for (let x = -radius; x <= radius; x++)
      if (x * x + y * y <= radius * radius + radius) pixel(16 + x, 16 + y, shade);
}
// Points at `radius` in `count` even directions, turned by `turn` of a step.
function sparks(pixel, count, radius, shade, turn = 0, arm = 0) {
  for (let i = 0; i < count; i++) {
    const angle = ((i + turn) / count) * Math.PI * 2,
      cos = Math.cos(angle),
      sin = Math.sin(angle);
    for (let r = radius - arm; r <= radius; r++)
      pixel(
        16 + Math.round(cos * r),
        16 + Math.round(sin * r),
        r === radius ? shade : Math.max(1, shade - 1),
      );
  }
}

// Hit, heavy impact and the kill burst, four frames each. Shades step down frame by frame
// (white, light, dark), so effects fade in solid pixels rather than by transparency.
export function effectArtwork() {
  const effects = sheet(128, 96, 32, 32);
  const hit = (f) => effects.frame(f, 0).pixel,
    impact = (f) => effects.frame(f, 1).pixel,
    burst = (f) => effects.frame(f, 2).pixel;
  // Hit: a small star that flips to a cross and scatters.
  disc(hit(0), 1, 3);
  sparks(hit(0), 4, 3, 3, 0, 2);
  hit(1)(16, 16, 3);
  sparks(hit(1), 4, 4, 2, 0.5, 2);
  circle(hit(2), 3, 2, 2);
  sparks(hit(3), 4, 5, 1, 0.5);
  // Impact: a bright core, a ring and spokes that run out.
  disc(impact(0), 2, 3);
  sparks(impact(0), 4, 5, 2, 0, 2);
  disc(impact(1), 1, 3);
  circle(impact(1), 4, 3);
  sparks(impact(1), 8, 7, 2, 0, 1);
  circle(impact(2), 6, 2, 3);
  sparks(impact(2), 8, 9, 2, 0.5);
  circle(impact(3), 8, 1, 2);
  // Kill burst: a flash, a ring breaking up and sparks flying out.
  disc(burst(0), 3, 3);
  circle(burst(0), 5, 2);
  disc(burst(1), 2, 2);
  circle(burst(1), 6, 3);
  sparks(burst(1), 8, 9, 3, 0.5, 1);
  circle(burst(2), 9, 2, 2);
  sparks(burst(2), 8, 12, 2, 0.5, 1);
  circle(burst(3), 12, 1, 3);
  sparks(burst(3), 8, 14, 1, 0.5);
  return [
    {
      output: 'src/art/assets/effects.png',
      width: effects.width,
      height: effects.height,
      pixels: [...effects.pixels.values()],
    },
  ];
}
