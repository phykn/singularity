import { readFileSync } from 'node:fs';

// Turns a generated picture into clean pixel art on a true grid. The generator draws
// "pixel-looking" noise on an uneven grid, so the source (or its `crop` cell) is read with
// its own alpha, trimmed to its art (`trim`), and box-averaged down to `width` pixels, which removes the noise.
// Colors are then reduced to `colors` by k-means, with a 4×4 ordered dither when `dither`
// is set; alpha becomes 0 or 255; `outline` draws a one-pixel dark rim around opaque art.
// With `stars`, bright points in the source survive as single crisp pixels (one per point,
// a dim cross for the biggest; one dim pixel within `clear` of the center) at `starLevel` of
// their brightness, for points brighter than `starPeak` (`ceiling` paints out whatever else
// is brighter than it, `despike` whatever stands out from the sky around it), and `only: 'stars'`
// keeps just them on black. `clean` replaces lone pixels with the color most
// of their neighbors share, so clouds read as clusters rather than speckle. Returns a base64
// PNG. `fade` darkens about the last `fade` pixels at the border, along a wavy line, into the
// darkest sky, so an image smaller than the screen ends in its own void.
export async function pixelate(page, source, options) {
  return page.evaluate(
    async ({ data, options }) => {
      const {
        width,
        height: forcedHeight,
        crop,
        colors = 16,
        dither = 0,
        trim = false,
        outline = false,
        stars = false,
        starLevel = 1,
        only,
        clean = false,
        fade = 0,
        clear = 0,
        starPeak = only === 'stars' ? 200 : 170,
        ceiling = 0,
        despike = 0,
      } = options;
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const [cx, cy, sw, sh] = crop ?? [0, 0, image.naturalWidth, image.naturalHeight],
        raw = document.createElement('canvas');
      raw.width = sw;
      raw.height = sh;
      const rawCtx = raw.getContext('2d');
      rawCtx.drawImage(image, cx, cy, sw, sh, 0, 0, sw, sh);
      const src = rawCtx.getImageData(0, 0, sw, sh).data,
        alpha = new Uint8Array(sw * sh);
      for (let i = 0; i < sw * sh; i++) alpha[i] = src[i * 4 + 3];
      let box = [0, 0, sw, sh];
      if (trim) {
        box = [sw, sh, 0, 0];
        for (let i = 0; i < sw * sh; i++)
          if (alpha[i] > 127) {
            const x = i % sw,
              y = Math.floor(i / sw);
            box = [
              Math.min(box[0], x),
              Math.min(box[1], y),
              Math.max(box[2], x + 1),
              Math.max(box[3], y + 1),
            ];
          }
      }
      const [x0, y0, x1, y1] = box,
        w = width,
        h = forcedHeight ?? Math.max(1, Math.round(((y1 - y0) * w) / (x1 - x0))),
        fx = (x1 - x0) / w,
        fy = (y1 - y0) / h;
      // Box average with premultiplied alpha; the brightest source pixel of each cell is kept
      // for stars.
      const rgb = new Float32Array(w * h * 3),
        cover = new Float32Array(w * h),
        peak = new Float32Array(w * h),
        peakColor = new Uint8Array(w * h * 3),
        peakCount = new Uint16Array(w * h);
      const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const ax = x0 + x * fx,
            ay = y0 + y * fy,
            k = y * w + x;
          let r = 0,
            g = 0,
            b = 0,
            a = 0,
            n = 0,
            best = 0,
            bright = 0;
          for (let sy = Math.floor(ay); sy < Math.min(sh, Math.ceil(ay + fy)); sy++)
            for (let sx = Math.floor(ax); sx < Math.min(sw, Math.ceil(ax + fx)); sx++) {
              const i = sy * sw + sx,
                o = alpha[i] / 255,
                l = lum(src[i * 4], src[i * 4 + 1], src[i * 4 + 2]) * o;
              n++;
              a += o;
              r += src[i * 4] * o;
              g += src[i * 4 + 1] * o;
              b += src[i * 4 + 2] * o;
              if (l > 200) bright++;
              if (l > best) {
                best = l;
                peakColor.set([src[i * 4], src[i * 4 + 1], src[i * 4 + 2]], k * 3);
              }
            }
          cover[k] = a / n;
          if (a > 0) rgb.set([r / a, g / a, b / a], k * 3);
          peak[k] = best;
          peakCount[k] = bright;
        }
      // A star is a bright peak well above its cell's average and the brightest among its
      // eight neighbors, so a clump of bright cells becomes one star.
      const starAt = new Map();
      if (stars)
        for (let k = 0; k < w * h; k++) {
          const x = k % w,
            y = Math.floor(k / w),
            avg = lum(rgb[k * 3], rgb[k * 3 + 1], rgb[k * 3 + 2]);
          if (peak[k] <= starPeak || peak[k] - avg <= 60) continue;
          let top = true;
          for (let dy = -1; dy <= 1 && top; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx,
                ny = y + dy,
                j = ny * w + nx;
              if ((dx || dy) && nx >= 0 && ny >= 0 && nx < w && ny < h)
                if (peak[j] > peak[k] || (peak[j] === peak[k] && j < k)) top = false;
            }
          if (top) starAt.set(k, peakCount[k] > fx * fy * 0.3);
        }
      // The source's own stars, halos included, are painted over with the sky around them,
      // so each star shows only as the crisp pixel placed below.
      for (const k of starAt.keys()) {
        const x = k % w,
          y = Math.floor(k / w),
          sky = [0, 0, 0];
        let n = 0;
        for (let dy = -3; dy <= 3; dy++)
          for (let dx = -3; dx <= 3; dx++) {
            const j = (y + dy) * w + x + dx;
            if (
              Math.max(Math.abs(dx), Math.abs(dy)) < 3 ||
              x + dx < 0 ||
              x + dx >= w ||
              j < 0 ||
              j >= w * h
            )
              continue;
            for (let c = 0; c < 3; c++) sky[c] += rgb[j * 3 + c];
            n++;
          }
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const j = (y + dy) * w + x + dx;
            if (n && x + dx >= 0 && x + dx < w && j >= 0 && j < w * h)
              rgb.set(
                sky.map((v) => v / n),
                j * 3,
              );
          }
      }
      // With `ceiling`, whatever is brighter than it (a star's halo the star pass missed) takes
      // the color of the dimmer sky around it, so only the clouds remain.
      if (ceiling) {
        const bright = [];
        for (let k = 0; k < w * h; k++)
          if (lum(rgb[k * 3], rgb[k * 3 + 1], rgb[k * 3 + 2]) > ceiling) bright.push(k);
        for (const k of bright) {
          const x = k % w,
            y = Math.floor(k / w),
            sky = [0, 0, 0];
          let n = 0;
          for (let dy = -4; dy <= 4; dy++)
            for (let dx = -4; dx <= 4; dx++) {
              const j = (y + dy) * w + x + dx;
              if (x + dx < 0 || x + dx >= w || j < 0 || j >= w * h) continue;
              if (lum(rgb[j * 3], rgb[j * 3 + 1], rgb[j * 3 + 2]) > ceiling) continue;
              for (let c = 0; c < 3; c++) sky[c] += rgb[j * 3 + c];
              n++;
            }
          if (n)
            rgb.set(
              sky.map((v) => v / n),
              k * 3,
            );
        }
      }
      // With `despike`, a pixel clearly brighter than the median of the `despike` pixels around
      // it (a star's spike or halo) takes that median's color, twice over, so smooth clouds stay
      // and starlike streaks go.
      for (let pass = 0; despike && pass < 2; pass++) {
        const before = rgb.slice(),
          level = (k) => lum(before[k * 3], before[k * 3 + 1], before[k * 3 + 2]);
        for (let k = 0; k < w * h; k++) {
          const x = k % w,
            y = Math.floor(k / w),
            around = [];
          for (let dy = -despike; dy <= despike; dy += 2)
            for (let dx = -despike; dx <= despike; dx += 2) {
              const nx = x + dx,
                ny = y + dy;
              if (nx >= 0 && ny >= 0 && nx < w && ny < h) around.push(ny * w + nx);
            }
          around.sort((a, b) => level(a) - level(b));
          const median = around[around.length >> 1];
          if (level(k) > level(median) * 1.5 + 4)
            rgb.set(before.subarray(median * 3, median * 3 + 3), k * 3);
        }
      }
      // The fade darkens the picture toward its darkest sky before the palette is chosen, so
      // the clouds thin out through their own colors; a slow two-wave noise bends the border
      // so it never runs as a straight line.
      if (fade) {
        let dark = 0;
        for (let k = 1; k < w * h; k++)
          if (
            lum(rgb[k * 3], rgb[k * 3 + 1], rgb[k * 3 + 2]) <
            lum(rgb[dark * 3], rgb[dark * 3 + 1], rgb[dark * 3 + 2])
          )
            dark = k;
        const sky = [rgb[dark * 3], rgb[dark * 3 + 1], rgb[dark * 3 + 2]];
        for (let k = 0; k < w * h; k++) {
          const x = k % w,
            y = Math.floor(k / w),
            wave =
              0.5 +
              0.3 * Math.sin(x * 0.043 + 1.3) * Math.sin(y * 0.029) +
              0.2 * Math.sin(x * 0.08 - y * 0.06 + 2),
            t = Math.min(
              1,
              Math.max(0, (Math.min(x, y, w - 1 - x, h - 1 - y) - fade * wave) / fade),
            ),
            m = t * t * (3 - 2 * t);
          for (let c = 0; c < 3; c++) rgb[k * 3 + c] = sky[c] + (rgb[k * 3 + c] - sky[c]) * m;
        }
      }
      // Deterministic k-means over the opaque cells, seeded by farthest points so dark
      // backgrounds do not take most of the palette.
      const opaque = [];
      for (let k = 0; k < w * h; k++) if (cover[k] >= 0.5) opaque.push(k);
      const at = (k) => [rgb[k * 3], rgb[k * 3 + 1], rgb[k * 3 + 2]],
        dist = (c, r, g, b) =>
          (c[0] - r) ** 2 * 0.3 + (c[1] - g) ** 2 * 0.59 + (c[2] - b) ** 2 * 0.11,
        mean = [0, 0, 0];
      for (const k of opaque) for (let j = 0; j < 3; j++) mean[j] += rgb[k * 3 + j] / opaque.length;
      const centers = [mean],
        gap = opaque.map((k) => dist(mean, ...at(k)));
      while (centers.length < Math.min(colors, opaque.length)) {
        let far = 0;
        gap.forEach((d, i) => d > gap[far] && (far = i));
        const c = at(opaque[far]);
        centers.push(c);
        opaque.forEach((k, i) => (gap[i] = Math.min(gap[i], dist(c, ...at(k)))));
      }
      const nearest = (r, g, b) => {
        let best = 0,
          least = Infinity;
        centers.forEach((c, i) => {
          const d = dist(c, r, g, b);
          if (d < least) [best, least] = [i, d];
        });
        return best;
      };
      for (let round = 0; round < 16; round++) {
        const sums = centers.map(() => [0, 0, 0, 0]);
        for (const k of opaque) {
          const s = sums[nearest(...at(k))];
          for (let j = 0; j < 3; j++) s[j] += rgb[k * 3 + j];
          s[3]++;
        }
        sums.forEach((s, i) => {
          if (s[3]) centers[i] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
        });
      }
      const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5],
        out = new ImageData(w, h),
        px = out.data;
      for (let k = 0; k < w * h; k++) {
        const x = k % w,
          y = Math.floor(k / w);
        if (only === 'stars') px[k * 4 + 3] = 255;
        if (only === 'stars' || cover[k] < 0.5) continue;
        const threshold = bayer[(y % 4) * 4 + (x % 4)] / 16,
          d = dither * (threshold - 0.5),
          c = centers[nearest(rgb[k * 3] + d, rgb[k * 3 + 1] + d, rgb[k * 3 + 2] + d)];
        px.set([Math.round(c[0]), Math.round(c[1]), Math.round(c[2]), 255], k * 4);
      }
      if (clean) {
        const color = (k) => (px[k * 4] << 16) | (px[k * 4 + 1] << 8) | px[k * 4 + 2],
          before = Array.from({ length: w * h }, (_, k) => (px[k * 4 + 3] ? color(k) : -1));
        for (let y = 1; y < h - 1; y++)
          for (let x = 1; x < w - 1; x++) {
            const k = y * w + x,
              counts = new Map();
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++)
                if (dx || dy) {
                  const c = before[k + dy * w + dx];
                  counts.set(c, (counts.get(c) ?? 0) + 1);
                }
            if ((counts.get(before[k]) ?? 0) > 1) continue;
            const [top, n] = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a));
            if (n >= 4 && top >= 0)
              px.set([(top >> 16) & 255, (top >> 8) & 255, top & 255, 255], k * 4);
          }
      }
      const set = (x, y, c, f) => {
        if (x < 0 || y < 0 || x >= w || y >= h) return;
        const i = (y * w + x) * 4;
        for (let j = 0; j < 3; j++) px[i + j] = Math.max(px[i + j], Math.round(c[j] * f));
        px[i + 3] = 255;
      };
      // A `starLevel` of 0 only paints the source's stars out, leaving them to another layer.
      for (const [k, big] of starLevel ? starAt : []) {
        const x = k % w,
          y = Math.floor(k / w),
          c = [...peakColor.slice(k * 3, k * 3 + 3)].map((v) => Math.min(255, v * starLevel));
        // Inside `clear` pixels of the center, where the orbit runs, a star is one dim pixel,
        // so nothing in the sky looks like a mark on the field.
        const near = Math.hypot(x - w / 2, y - h / 2) < clear;
        set(x, y, near ? c.map((v) => v * 0.5) : c, 1);
        if (big && !near)
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ])
            set(x + dx, y + dy, c, 0.45);
      }
      const pad = outline ? 1 : 0,
        canvas = document.createElement('canvas');
      canvas.width = w + pad * 2;
      canvas.height = h + pad * 2;
      const ctx = canvas.getContext('2d');
      ctx.putImageData(out, pad, pad);
      if (outline) {
        const W = canvas.width,
          H = canvas.height,
          all = ctx.getImageData(0, 0, W, H),
          q = all.data,
          solid = (x, y) => x >= 0 && y >= 0 && x < W && y < H && q[(y * W + x) * 4 + 3] === 255,
          edge = [];
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++)
            if (
              !solid(x, y) &&
              (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))
            )
              edge.push((y * W + x) * 4);
        for (const i of edge) q.set([12, 14, 22, 255], i);
        ctx.putImageData(all, 0, 0);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    },
    { data: readFileSync(source).toString('base64'), options },
  );
}

// Places pixelated pieces centered in equal `cell`-pixel squares of one strip.
export async function strip(page, pieces, cell) {
  return page.evaluate(
    async ({ pieces, cell }) => {
      const canvas = document.createElement('canvas');
      canvas.width = cell * pieces.length;
      canvas.height = cell;
      const ctx = canvas.getContext('2d');
      for (const [i, data] of pieces.entries()) {
        const image = new Image();
        image.src = 'data:image/png;base64,' + data;
        await image.decode();
        ctx.drawImage(
          image,
          i * cell + Math.floor((cell - image.width) / 2),
          Math.floor((cell - image.height) / 2),
        );
      }
      return canvas.toDataURL('image/png').split(',')[1];
    },
    { pieces, cell },
  );
}
