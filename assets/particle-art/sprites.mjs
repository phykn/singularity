// The six particles, hand-built on a 16x16 grid to the giants' standard: one shared dark
// outline, light from the upper left, four shades and a specular pixel. Each shape is a test of
// a cell's offset from the center; shading comes from a sphere normal over the shape.
const OUTLINE = '#04050c';
// Sizes follow the rules (small particles 5 world units across, dense ones 8, about two
// thirds of an art pixel per unit), so a crowd stays a field of fine points.
const shapes = [
  // Quark: the smallest, a faceted rose gem.
  {
    colors: ['#54283a', '#8a3e50', '#c4657a', '#f4b0b8'],
    parts: [{ x: 0, y: 0, rx: 3.2, ry: 3.2, gem: true }],
  },
  // Proton: an orange ball.
  {
    colors: ['#5a3418', '#9a5a26', '#d98b45', '#f8cf98'],
    parts: [{ x: 0, y: 0, rx: 3, ry: 3 }],
  },
  // Muon: a violet ellipse, lying along the x axis.
  {
    colors: ['#3a2c58', '#62509a', '#9a86d4', '#dcd2f6'],
    parts: [{ x: 0, y: 0, rx: 3.8, ry: 2.2 }],
  },
  // Neutron: a small bone-grey ball with its corners cut (any wider and four pixels square
  // fill to a tile), warm so it never reads as the cyan electron and smaller than the proton.
  {
    colors: ['#3a342c', '#6e6456', '#a89a84', '#e6dcc8'],
    parts: [{ x: 0, y: 0, rx: 2, ry: 2 }],
  },
  // Neutrino: a pale silver ring with an empty middle, a ghost apart from the cyan electron.
  {
    colors: ['#3a3e4c', '#6c7284', '#a8aebe', '#eceff6'],
    parts: [{ x: 0, y: 0, rx: 3.3, ry: 3.3 }],
    hole: 1.5,
  },
  // Meson: a rose and a lime dot touching.
  {
    colors: ['#54283a', '#8a3e50', '#c4657a', '#f4b0b8'],
    parts: [
      { x: -2, y: 0, rx: 2, ry: 2 },
      { x: 2, y: 0, rx: 2, ry: 2, colors: ['#3c5020', '#6a8a34', '#a6cc5c', '#e0f4a8'] },
    ],
  },
];

// The second row holds each particle far back in a crowd: the same silhouette with no
// highlight, its body and shadow tones kept in hue at about half value and mixed toward the
// backdrop's navy rather than grey. The third row is each particle's dark outline alone: the
// game lays every outline under every body, so overlapping particles never cut into each other.
const DUSK = [22, 28, 62];
const toward = (hex) => {
  const n = parseInt(hex.slice(1), 16),
    rgb = [n >> 16, (n >> 8) & 255, n & 255],
    c = rgb.map((v, i) => Math.round(v * 0.55 + DUSK[i] * 0.4));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
};

const light = (() => {
  const v = [-0.55, -0.65, 0.52],
    n = Math.hypot(...v);
  return v.map((c) => c / n);
})();

export function particleArtwork() {
  const pixels = [];
  shapes.forEach((shape, frame) => {
    const color = new Map(),
      dim = new Map();
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const dx = x - 7.5,
          dy = y - 7.5;
        for (const part of shape.parts) {
          const nx = (dx - part.x) / part.rx,
            ny = (dy - part.y) / part.ry,
            d = part.gem ? (Math.abs(nx) + Math.abs(ny)) ** 2 : nx * nx + ny * ny;
          if (d > 1 || (shape.hole && Math.hypot(dx, dy) < shape.hole)) continue;
          const nz = Math.sqrt(1 - d),
            lit = nx * light[0] + ny * light[1] + nz * light[2],
            ramp = part.colors ?? shape.colors;
          dim.set(y * 16 + x, toward(lit > 0.2 ? ramp[2] : ramp[0]));
          color.set(
            y * 16 + x,
            lit > 0.97
              ? '#fffbef'
              : lit > 0.8
                ? ramp[3]
                : lit > 0.35
                  ? ramp[2]
                  : lit > -0.1
                    ? ramp[1]
                    : ramp[0],
          );
          break;
        }
      }
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const fill = color.get(y * 16 + x),
          edge =
            !fill &&
            [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ].some(([ox, oy]) => {
              const nx = x + ox,
                ny = y + oy;
              return nx >= 0 && ny >= 0 && nx < 16 && ny < 16 && color.has(ny * 16 + nx);
            });
        if (fill) pixels.push([frame * 16 + x, y, fill]);
        if (fill) pixels.push([frame * 16 + x, y + 16, dim.get(y * 16 + x)]);
        if (fill || edge) pixels.push([frame * 16 + x, y + 32, OUTLINE]);
      }
  });
  return { output: 'src/art/assets/particles.png', width: 96, height: 48, pixels };
}

// The core: a nucleus of proton and neutron balls packed on a sphere, in nineteen sizes 12 to
// 48 pixels wide, each centered in a 52-pixel cell. The balls keep one size band, so a heavier
// core reads as more nucleons, not as a bigger blur, and they share the particles' light.
const nucleons = [
  ['#4a1e28', '#7e3440', '#b85c64', '#e8949a'],
  ['#20283a', '#3e4a5e', '#6a7a90', '#a8b8cc'],
];

export function coreArtwork() {
  const pixels = [];
  for (let frame = 0; frame < 19; frame++) {
    const R = 6 + frame,
      r = Math.min(4.6, 2.4 + R * 0.1),
      shell = R - r,
      count = Math.max(4, Math.round(2.4 * (shell / r) ** 2 + 3)),
      balls = [];
    // Fibonacci points on the shell, over a ball as wide as the shell that fills their gaps in shadow.
    for (let i = 0; i < count; i++) {
      const y = 1 - (2 * (i + 0.5)) / count,
        ring = Math.sqrt(1 - y * y),
        a = i * 2.399963;
      balls.push({
        x: Math.cos(a) * ring * shell,
        y: y * shell,
        z: Math.sin(a) * ring * shell,
        r,
        kind: i % 2,
      });
    }
    balls.push({ x: 0, y: 0, z: 0, r: shell, kind: 1 });
    const color = new Map();
    for (let y = 0; y < 52; y++)
      for (let x = 0; x < 52; x++) {
        const dx = x - 25.5,
          dy = y - 25.5;
        let best = null,
          top = -Infinity;
        for (const b of balls) {
          const d = ((dx - b.x) ** 2 + (dy - b.y) ** 2) / (b.r * b.r);
          if (d > 1) continue;
          const z = b.z + b.r * Math.sqrt(1 - d);
          if (z > top) [top, best] = [z, { b, d }];
        }
        if (!best) continue;
        const { b, d } = best,
          nx = (dx - b.x) / b.r,
          ny = (dy - b.y) / b.r,
          nz = Math.sqrt(1 - d),
          // Balls toward the back sit in shadow.
          lit =
            nx * light[0] +
            ny * light[1] +
            nz * light[2] -
            0.35 * (1 - (b.z + shell) / (2 * shell || 1)) -
            (b.r === r ? 0 : 0.5),
          ramp = nucleons[b.kind];
        color.set(
          y * 52 + x,
          lit > 0.92
            ? '#fffbef'
            : lit > 0.7
              ? ramp[3]
              : lit > 0.3
                ? ramp[2]
                : lit > -0.15
                  ? ramp[1]
                  : ramp[0],
        );
      }
    for (let y = 0; y < 52; y++)
      for (let x = 0; x < 52; x++) {
        const fill = color.get(y * 52 + x),
          edge =
            !fill &&
            [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ].some(([ox, oy]) => color.has((y + oy) * 52 + x + ox));
        if (fill || edge) pixels.push([frame * 52 + x, y, fill ?? OUTLINE]);
      }
  }
  return { output: 'src/art/assets/core.png', width: 988, height: 52, pixels };
}
