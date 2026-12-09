# Effect artwork

Run `npm run build:art` to paint `src/art/assets/effects.png` from `sprites.mjs`: four frames for each of three 32×32 rows (Hit, Heavy Impact and the kill Burst) in solid native pixels and a small neutral palette. The renderer tints them with the skill color and draws them at one art pixel.

Weapon beams have no atlas. `Scene.drawBeam` (`src/render/Scene.ts`) draws each one as pixel lightning on the canvas grid: a jagged path re-cut twenty times a second, a white and pale-skill-color core inside a deeper halo of the skill color, forks off its bends and a white spark where it lands. Lances (Pierce, Return) bend less. A fading beam never dims: it cools to a thin broken trace and is gone. Repeat, multi, chain and satellite growth shows through actual shots, recipients, connections and bodies, never through decoration.
