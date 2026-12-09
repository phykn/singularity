// The six particles, hand-built on a 24x24 grid (one pixel per world unit): a dark outline
// tinted toward each particle's hue, light from the upper left in five shades with a white
// specular glint, so each one reads as a crisp, solid token rather than a flat blob. Each shape
// is a test of a cell's offset from the center; shading comes from a sphere normal over it.
const CELL = 24;
// Sizes follow the rules (small particles 5 world units across, dense ones 8); the art is a
// little over that, so a crowd stays a field of fine points that are still easy to tell apart.
const shapes = [
  // Quark: the smallest, a faceted rose gem whose four faces catch the light differently.
  {
    colors: ['#3e1426', '#7a2c46', '#c2506e', '#f08aa2', '#ffd2dc'],
    parts: [{ x: 0, y: 0, rx: 4.6, ry: 4.6, gem: true }],
  },
  // Proton: an orange ball.
  {
    colors: ['#4a2408', '#8c4a16', '#d6802c', '#f8b45e', '#ffe6bc'],
    parts: [{ x: 0, y: 0, rx: 4.5, ry: 4.5 }],
  },
  // Muon: a violet capsule, lying along the x axis.
  {
    colors: ['#2c2058', '#5a46a8', '#9480e8', '#c4b8ff', '#f2eeff'],
    parts: [{ x: 0, y: 0, rx: 5.6, ry: 3.2 }],
  },
  // Neutron: a small bone-grey rounded block, warm so it never reads as the cyan electron, and
  // square where the proton is round, so the two never read as one species.
  {
    colors: ['#2c2820', '#5c5446', '#9a8e78', '#d2c6ae', '#fbf4e4'],
    parts: [{ x: 0, y: 0, rx: 3.6, ry: 3.6, square: true }],
  },
  // Neutrino: a pale silver ring with an empty middle, a ghost apart from the cyan electron.
  {
    colors: ['#2a2e3c', '#545a6e', '#8e94a8', '#c8cede', '#ffffff'],
    parts: [{ x: 0, y: 0, rx: 4.8, ry: 4.8 }],
    hole: 2.2,
  },
  // Meson: a rose and a lime ball touching.
  {
    colors: ['#3e1426', '#7a2c46', '#c2506e', '#f08aa2', '#ffd2dc'],
    parts: [
      { x: -2.8, y: 0, rx: 3, ry: 3 },
      {
        x: 2.8,
        y: 0,
        rx: 3,
        ry: 3,
        colors: ['#24320e', '#4e6c20', '#88b23c', '#bce274', '#f0ffcc'],
      },
    ],
  },
];

// A color scaled toward black.
const darken = (hex, weight) => {
  const n = parseInt(hex.slice(1), 16);
  return (
    '#' +
    [n >> 16, (n >> 8) & 255, n & 255]
      .map((v) =>
        Math.round(v * weight)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
};

const light = (() => {
  const v = [-0.55, -0.65, 0.52],
    n = Math.hypot(...v);
  return v.map((c) => c / n);
})();

export function particleArtwork() {
  const pixels = [],
    middle = CELL / 2 - 0.5;
  shapes.forEach((shape, frame) => {
    const color = new Map(),
      dim = new Map(),
      // Which ramp each pixel came from, for the outline's tint.
      deep = new Map();
    for (let y = 0; y < CELL; y++)
      for (let x = 0; x < CELL; x++) {
        const dx = x - middle,
          dy = y - middle;
        for (const part of shape.parts) {
          const nx = (dx - part.x) / part.rx,
            ny = (dy - part.y) / part.ry,
            d = part.gem
              ? (Math.abs(nx) + Math.abs(ny)) ** 2
              : part.square
                ? Math.cbrt(nx ** 6 + ny ** 6)
                : nx * nx + ny * ny;
          if (d > 1 || (shape.hole && Math.hypot(dx, dy) < shape.hole)) continue;
          const ramp = part.colors ?? shape.colors;
          // A gem's faces are flat: each quadrant takes one tone by how it faces the light.
          const lit = part.gem
            ? (Math.sign(nx || -1) * light[0] + Math.sign(ny || -1) * light[1]) * 0.7 +
              0.35 -
              d * 0.25
            : nx * light[0] + ny * light[1] + Math.sqrt(1 - d) * light[2];
          const i = y * CELL + x;
          deep.set(i, ramp[0]);
          // The second row holds each particle far back in a crowd: the same silhouette and
          // hue one step down in value, its highlight kept, so it recedes without turning into
          // a stain.
          dim.set(i, lit > 0.78 ? ramp[3] : lit > 0.45 ? ramp[2] : lit > -0.35 ? ramp[1] : ramp[0]);
          color.set(
            i,
            lit > 0.95
              ? '#ffffff'
              : lit > 0.78
                ? ramp[4]
                : lit > 0.45
                  ? ramp[3]
                  : lit > 0.05
                    ? ramp[2]
                    : lit > -0.35
                      ? ramp[1]
                      : ramp[0],
          );
          break;
        }
      }
    for (let y = 0; y < CELL; y++)
      for (let x = 0; x < CELL; x++) {
        const i = y * CELL + x,
          fill = color.get(i),
          near = !fill
            ? [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
              ]
                .map(([ox, oy]) => (y + oy) * CELL + x + ox)
                .find((j) => color.has(j))
            : undefined,
          // The outline is near black with a trace of the particle's own deepest tone, dark
          // enough that touching particles stay apart.
          edge = near === undefined ? undefined : darken(deep.get(near), 0.25);
        if (fill || edge) {
          pixels.push([frame * CELL + x, y, fill ?? edge]);
          pixels.push([frame * CELL + x, y + CELL, dim.get(i) ?? edge]);
        }
      }
  });
  return {
    output: 'src/art/assets/particles.png',
    width: CELL * shapes.length,
    height: CELL * 2,
    pixels,
  };
}

// The core: a nucleus of proton and neutron balls packed on a sphere, in twenty-eight sizes 18
// to 72 pixels wide, each centered in a 78-pixel cell. The balls keep one size band, so a heavier
// core reads as more nucleons, not as a bigger blur, and they share the particles' light. They
// are gold and cool blue, hues apart from the rose quarks and orange protons that reach it.
const nucleons = [
  ['#4a3a0e', '#8a6c1a', '#d2aa30', '#fff09a'],
  ['#14243e', '#2a4672', '#4a78b0', '#90c0f0'],
];

const CORE = 78,
  CORE_FRAMES = 28;

export function coreArtwork() {
  const pixels = [];
  for (let frame = 0; frame < CORE_FRAMES; frame++) {
    const R = 9 + frame,
      r = Math.min(6.9, 3.6 + R * 0.1),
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
    for (let y = 0; y < CORE; y++)
      for (let x = 0; x < CORE; x++) {
        const dx = x - (CORE / 2 - 0.5),
          dy = y - (CORE / 2 - 0.5);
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
          y * CORE + x,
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
    for (let y = 0; y < CORE; y++)
      for (let x = 0; x < CORE; x++) {
        const fill = color.get(y * CORE + x),
          edge =
            !fill &&
            [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ].some(([ox, oy]) => color.has((y + oy) * CORE + x + ox));
        if (fill || edge) pixels.push([frame * CORE + x, y, fill ?? '#04050c']);
      }
  }
  return { output: 'src/art/assets/core.png', width: CORE * CORE_FRAMES, height: CORE, pixels };
}
