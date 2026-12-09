import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { launchBrowser } from './launch.mjs';
import { effectArtwork, effectShades } from '../assets/effect-art/sprites.mjs';
import { coreArtwork, particleArtwork } from '../assets/particle-art/sprites.mjs';
import { packIcons } from './icon-packing.mjs';
import { pixelate, strip } from './pixel.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  if (!process.argv.includes('--effects')) {
    // Order follows src/art/skills.ts: stats, recover, 16 skills, 8 pacts, then 16 evolutions.
    const skill = (cell) => ['assets/icon-art/skill-source.png', 4, 4, cell];
    const statPact = (cell) => ['assets/icon-art/stat-pact-source.png', 5, 2, cell];
    const face = (cell) => ['assets/icon-art/interface-source.png', 7, 2, cell];
    const sources = [
      face(0), // power
      face(1), // rate
      face(2), // range
      statPact(0), // crit
      face(4), // recover
      // Both skill sheets follow the skill order in design/rules.json.
      ...Array.from({ length: 16 }, (_, i) => skill(i)),
      ...Array.from({ length: 8 }, (_, i) => statPact(i + 2)),
      ...Array.from({ length: 16 }, (_, i) => ['assets/icon-art/evolution-source.png', 4, 4, i]),
    ];
    const layers = new Map();
    sources.forEach(([path, columns, rows, cell], destination) => {
      const layer = layers.get(path) ?? { path, columns, rows, cells: [] };
      layer.cells.push([cell, destination]);
      layers.set(path, layer);
    });
    const png = await packIcons(page, [...layers.values()], 8, 6);
    const buffer = Buffer.from(png, 'base64');
    assert.equal(buffer.readUInt32BE(16), 256);
    assert.equal(buffer.readUInt32BE(20), 192);
    writeFileSync('src/art/assets/skills.png', buffer);
    console.log(`Packed ${sources.length} generated icons into the 256×192 transparent atlas.`);
    const controls = await packIcons(
      page,
      [
        {
          path: 'assets/icon-art/interface-source.png',
          columns: 7,
          rows: 2,
          cells: Array.from({ length: 8 }, (_, i) => [i + 5, i]),
        },
      ],
      4,
      2,
    );
    writeFileSync('src/art/assets/controls.png', Buffer.from(controls, 'base64'));
    console.log('Packed 8 generated controls into the 128×64 transparent atlas.');
    // Giants are trimmed and fitted into 72-pixel cells through scripts/pixel.mjs.
    const bosses = [];
    for (let i = 0; i < 5; i++)
      bosses.push(
        await pixelate(page, 'assets/boss-art/middle-source.png', {
          crop: [i * 512, 0, 512, 512],
          trim: true,
          width: 36,
          colors: 14,
          outline: true,
        }),
      );
    bosses.push(
      await pixelate(page, 'assets/boss-art/final-source.png', {
        trim: true,
        width: 45,
        colors: 16,
        outline: true,
      }),
    );
    writeFileSync(
      'src/art/assets/bosses.png',
      Buffer.from(await strip(page, bosses, 72), 'base64'),
    );
    console.log('Pixelated 6 giants into 72-pixel cells.');
    // The backdrop layers become clean pixel art on a
    // true grid (scripts/pixel.mjs). The backdrop is cut to 480×960, a little over the canvas on a
    // phone, so its clouds stay on screen, and fades into its void at the border; the game draws every layer at one art pixel.
    const art = [
      [
        'backdrop-art/nebula',
        'nebula',
        {
          crop: [48, 0, 672, 1344],
          width: 480,
          height: 960,
          colors: 8,
          dither: 1,
          clean: true,
          fade: 84,
          stars: true,
          starLevel: 0,
          starPeak: 110,
          ceiling: 60,
          despike: 12,
        },
      ],
      [
        'backdrop-art/dust',
        'dust',
        {
          crop: [48, 0, 672, 1344],
          width: 480,
          height: 960,
          stars: true,
          starLevel: 0.5,
          clear: 180,
          only: 'stars',
        },
      ],
    ];
    for (const [source, output, options] of art) {
      const png = await pixelate(page, `assets/${source}-source.png`, options);
      writeFileSync(`src/art/assets/${output}.png`, Buffer.from(png, 'base64'));
    }
    console.log('Pixelated the backdrop.');
    // Browser tab icon, home screen icons and the link preview image.
    mkdirSync('public', { recursive: true });
    for (const [source, width, height, output] of [
      ['assets/icon-art/app-icon-source.png', 32, 32, 'public/favicon.png'],
      ['assets/icon-art/app-icon-source.png', 180, 180, 'public/apple-touch-icon.png'],
      ['assets/icon-art/app-icon-source.png', 512, 512, 'public/icon-512.png'],
      ['assets/icon-art/share-source.png', 1200, 630, 'public/share.png'],
    ]) {
      const png = await page.evaluate(
        async ({ data, width, height }) => {
          const image = new Image();
          image.src = 'data:image/png;base64,' + data;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(image, 0, 0, width, height);
          return canvas.toDataURL('image/png').split(',')[1];
        },
        { data: readFileSync(source).toString('base64'), width, height },
      );
      writeFileSync(output, Buffer.from(png, 'base64'));
    }
    console.log('Scaled the app icon to 32, 180 and 512 pixels and the 1200×630 share image.');
  }
  // Hand-built sheets: pixels carry an effect shade index or their own color.
  for (const sheet of [...effectArtwork(), particleArtwork(), coreArtwork()]) {
    const png = await page.evaluate(
      async ({ sheet: { width, height, pixels }, shades }) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        for (const [x, y, shade] of pixels) {
          ctx.fillStyle = typeof shade === 'string' ? shade : shades[shade];
          ctx.fillRect(x, y, 1, 1);
        }
        return canvas.toDataURL('image/png').split(',')[1];
      },
      { sheet, shades: effectShades },
    );
    writeFileSync(sheet.output, Buffer.from(png, 'base64'));
    console.log(`Painted ${sheet.output} (${sheet.width}×${sheet.height}) in native pixels.`);
  }
} finally {
  await browser.close();
}
