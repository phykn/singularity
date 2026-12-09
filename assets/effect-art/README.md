# Effect artwork

Run `npm run build:art` to paint `src/art/assets/effects.png` from `sprites.mjs`: four frames for each of three 32×32 rows (Hit, Heavy Impact and the kill Burst) in solid native pixels and a small neutral palette. The renderer tints them with the skill color and draws them at one art pixel.

Weapon beams have no atlas. `Scene.drawBeam` (`src/render/Scene.ts`) draws each one on the canvas grid: a halo in the skill color around a brighter core, straight for plain shots and lances, jagged for chains, sparks and lightning, and wider in steps as damage grows. Repeat, multi, chain and satellite growth shows through actual shots, recipients, connections and bodies, never through decoration.
