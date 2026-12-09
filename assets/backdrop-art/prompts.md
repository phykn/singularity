# Backdrop art

Generated on 2026-12-09 with the local gen-image MCP (Qwen-Image-2.1 Viggle Turbo, 6 steps). `npm run build:art` turns each source into the runtime file named below with `scripts/pixel.mjs` (box average to a true grid, k-means palette, stars re-placed as single pixels at reduced brightness, a wavy darkening fade at the border). The core is hand-built in `assets/particle-art/sprites.mjs`.

| Source              | Size     | Seed       | Runtime file                             |
| ------------------- | -------- | ---------- | ---------------------------------------- |
| `nebula-source.png` | 768×1344 | 1520396849 | `src/art/assets/nebula.png`, far layer   |
| `dust-source.png`   | 768×1344 | 794292138  | `src/art/assets/dust.png`, additive near |

One earlier nebula (seed 80089000) was rejected: its stars clustered in the middle of the arena, where particles need a quiet background.

## nebula-source

```text
Pixel art deep space backdrop for a dark sci-fi arcade game, portrait. Near-black navy void. Wispy nebula clouds in deep teal at the top left and muted magenta-violet at the bottom right, framing the edges, the middle of the image stays dark and empty. Dithered pixel gradients, crisp 1-pixel and 2-pixel stars scattered evenly, a few slightly larger twinkling cross-shaped stars. Low contrast, moody, atmospheric. No planets, no text, no frame, no characters. Clean 16-bit pixel art.
```

## dust-source

```text
Pixel art overlay layer on a pure solid black background: only scattered tiny glowing space dust motes and small pixel stars in pale cyan, soft lavender and white, a few faint thin wisps of cosmic dust, evenly spread across the whole portrait image, lots of empty black space between them. Nothing else. No nebula clouds, no planets, no text, no frame. Crisp 16-bit pixel art.
```
