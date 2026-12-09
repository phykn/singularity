import Phaser from 'phaser';
import bossesUrl from '../art/assets/bosses.png';
import coreUrl from '../art/assets/core.png';
import dustUrl from '../art/assets/dust.png';
import effectsUrl from '../art/assets/effects.png';
import nebulaUrl from '../art/assets/nebula.png';
import particlesUrl from '../art/assets/particles.png';
import { AMBER, BLUE, GLUON, GOLD, RED, WHITE, skillColors } from '../art/palette.ts';
import { bossFrames, particleFrames } from '../art/particles.ts';
import { CENTER, clamp, orbit } from '../game/geometry.ts';
import { particleMotion } from '../game/particles.ts';
import type { Point } from '../game/geometry.ts';
import type { Game } from '../game/Game.ts';
import type { Target } from '../game/types.ts';
import type { Session } from '../session/Session.ts';
import { drawEffect, effectFrame, visibleEffects } from './effects.ts';
import type { BeamId } from './effects.ts';
import type { Painter } from './effects.ts';
import { drawAccretion, drawCollapse, drawSingularity } from './ending.ts';
import {
  DamageLabels,
  SpritePool,
  createParticleTextures,
  glowTexture,
  paintLight,
  spriteRadii,
} from './sprites.ts';
import { PixelPen } from './pen.ts';
import { drawRhythm } from './rhythm.ts';
import { DETAIL, arenaViewport, beyondFrame, endingFrame } from './timeline.ts';
import type { EndingFrame } from './timeline.ts';

// Phaser.TintModes.ADD: brightens without flattening, so a held pop keeps its shape and colour.
const addTint = 2,
  fillTint = 1,
  ADD = Phaser.BlendModes.ADD;
// Above this many targets, distant particles step back to their dim frames, one row down.
// A crowd starts above CROWD particles and ends below CROWD_END, so it does not flicker.
const CROWD = 130,
  CROWD_END = 100,
  FAR_ROW = 6;
// How far each kind of beam bends off its line, in pre-detail art pixels.
const jags: Record<BeamId, number> = {
  basic: 2.6,
  chain: 3,
  pierce: 2,
  strike: 4.5,
  spark: 2.4,
  charge: 3.5,
  trail: 0,
  return: 2.2,
};
const quarter = (angle: number) => Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
// Screen reactions to the few big events (giants, the breach, an evolution): shake in art
// pixels, a soft full-screen flash and a zoom punch. Routine events keep to their own spot.
// They run on the wall clock, so a paused choice does not hold a flash on screen.
type Jolt = { shake: number; flash: number; color: number; zoom: number };
const jolts: Partial<Record<Game['events'][number]['kind'], Jolt>> = {
  boss: { shake: 2, flash: 0.15, color: RED, zoom: 0 },
  'final-boss': { shake: 3, flash: 0.2, color: GOLD, zoom: 0 },
  'boss-down': { shake: 2, flash: 0.08, color: WHITE, zoom: 0.02 },
  'final-boss-down': { shake: 3, flash: 0.1, color: WHITE, zoom: 0.03 },
  critical: { shake: 2, flash: 0.2, color: RED, zoom: 0 },
  evolve: { shake: 0, flash: 0.15, color: GOLD, zoom: 0 },
};

export class Scene extends Phaser.Scene {
  private readonly session: Session;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  // World-space shapes, drawn as pixel art: under the sprites, marks over them, and the
  // additive effects layer.
  private g!: PixelPen;
  private marks!: PixelPen;
  private fx!: PixelPen;
  // Drawn in canvas pixels rather than world units: pixel circles under the sprites, and
  // weapon beams over them.
  private flat!: Phaser.GameObjects.Graphics;
  private beams!: Phaser.GameObjects.Graphics;
  private beamRims!: Phaser.GameObjects.Graphics;
  private sparks!: Phaser.GameObjects.Graphics;
  // Canvas pixels beams have drawn this frame.
  private beamCells = new Set<number>();
  private beamLines: { x: number; y: number; angle: number; length: number }[] = [];
  private gate!: Phaser.GameObjects.Graphics;
  private lightSize = '';
  // When the alarm began, -1 while it is off; the backdrop clock, held while paused.
  private alarmAt = -1;
  private frozenAt = 0;
  private sprites!: SpritePool;
  private fxSprites!: SpritePool;
  private labels!: DamageLabels;
  private pops = new Set<string>();
  private crowded = false;
  // The mass a completed beat round shed, shown rising off the core.
  private shed = { at: -Infinity, mass: 0 };
  private shedText?: Phaser.GameObjects.BitmapText;
  private contacts = new Map<
    string,
    { point: Point; color: number; alpha: number; radius: number }
  >();
  private view = { width: 0, centerX: 0, centerY: 0, scale: 1, x: 0, y: 0 };
  private shakeAt = -Infinity;
  private shake = 1;
  private impactBorn = -Infinity;
  private model: Game | null = null;
  private nebula!: Phaser.GameObjects.Image;
  private dust!: Phaser.GameObjects.TileSprite;
  private vignette!: Phaser.GameObjects.Image;
  private edge!: Phaser.GameObjects.Image;
  private overlay!: Phaser.GameObjects.Graphics;
  private seen = 0;
  // Where the arena sits inside the canvas, which spans the whole window.
  private arena = { left: 0, top: 0, width: 0, height: 0 };
  // The canvas holds one pixel per art pixel; `unit` is CSS pixels per canvas pixel. The
  // arena's box is in CSS pixels.
  private unit = 1;
  // How far each particle and giant sprite reaches from its center, in art pixels.
  private radii = { particles: [] as number[], bosses: [] as number[] };
  private jolt = { at: -Infinity, shake: 0, flash: 0, color: WHITE, zoom: 0 };

  constructor(session: Session) {
    super('electron');
    this.session = session;
  }

  setFrame(
    unit: number,
    arena: { left: number; top: number; width: number; height: number },
  ): void {
    this.unit = unit;
    this.arena = arena;
  }

  private get w(): number {
    return this.scale.width;
  }
  private get h(): number {
    return this.scale.height;
  }

  preload(): void {
    this.load.spritesheet('effects', effectsUrl, { frameWidth: 32, frameHeight: 32 });
    this.load.spritesheet('particles', particlesUrl, { frameWidth: 24, frameHeight: 24 });
    this.load.spritesheet('bosses', bossesUrl, { frameWidth: 72, frameHeight: 72 });
    this.load.image('nebula', nebulaUrl);
    this.load.image('dust', dustUrl);
    this.load.spritesheet('core', coreUrl, { frameWidth: 78, frameHeight: 78 });
  }

  create(): void {
    this.radii = { particles: spriteRadii(this, 'particles'), bosses: spriteRadii(this, 'bosses') };
    this.nebula = this.add.image(0, 0, 'nebula').setDepth(-3);
    this.dust = this.add
      .tileSprite(0, 0, 1, 1, 'dust')
      .setOrigin(0)
      .setDepth(-2)
      .setBlendMode(ADD)
      .setAlpha(0.8);
    this.g = new PixelPen(this.add.graphics());
    this.marks = new PixelPen(this.add.graphics().setDepth(0.6));
    this.fx = new PixelPen(this.add.graphics().setDepth(1).setBlendMode(ADD));
    this.flat = this.add.graphics().setDepth(0.1);
    this.beams = this.add.graphics().setDepth(1);
    this.beamRims = this.add.graphics().setDepth(0.99);
    this.gate = this.add.graphics().setDepth(1.95);
    this.sparks = this.add.graphics().setDepth(2.01);
    this.vignette = this.add.image(0, 0, '__WHITE').setOrigin(0).setDepth(-1);
    this.edge = this.add.image(0, 0, '__WHITE').setOrigin(0).setDepth(-1).setBlendMode(ADD);
    this.overlay = this.add.graphics().setDepth(4).setBlendMode(ADD);
    createParticleTextures(this);
    this.sprites = new SpritePool(this.add);
    this.fxSprites = new SpritePool(this.add);
    this.labels = new DamageLabels(this);
  }

  update(): void {
    if (!this.g) return;
    this.sprites.begin();
    this.fxSprites.begin();
    this.contacts.clear();
    this.shedText?.setVisible(false);
    this.pops.clear();
    this.g.clear();
    this.marks.clear();
    this.fx.clear();
    this.flat.clear();
    this.beams.clear();
    this.beamRims.clear();
    this.sparks.clear();
    this.beamCells.clear();
    this.beamLines.length = 0;
    this.gate.clear();
    this.fitLights();
    const game = this.session.game,
      ending = endingFrame(game),
      crossing = beyondFrame(game, this.reducedMotion.matches);
    this.place(game, !!ending);
    this.drawBackdrop(game);
    if (game.phase !== 'running') this.drawLabels(game, false);
    if (game.phase === 'ready') this.drawTitle(game);
    else if (crossing) this.drawBeyond(crossing, game.seed);
    else if (ending) this.drawEnding(game, ending);
    else this.drawRun(game);
    this.sprites.end();
    this.fxSprites.end();
  }

  // Fits the arena to the canvas; heavy impacts and big events shake or punch it.
  private place(game: Game, ending: boolean): void {
    const width = this.w,
      arena = this.arena,
      area = arenaViewport(arena.width || width * this.unit, arena.height || this.h * this.unit),
      scale = area.scale / this.unit,
      centerX = arena.width ? Math.round((arena.left + arena.width / 2) / this.unit) : width / 2,
      centerY = Math.round((area.centerY + arena.top) / this.unit),
      now = this.time.now / 1000;
    if (this.model !== game) {
      this.model = game;
      this.shakeAt = this.impactBorn = -Infinity;
      this.seen = game.eventCount;
      this.jolt.at = -Infinity;
    }
    this.watchImpact(game, ending, now);
    this.watchEvents(game, now);
    const still = this.reducedMotion.matches,
      age = now - this.shakeAt,
      shaking = !ending && !still && age < 0.06 * this.shake,
      jolt = this.jolt,
      fade = Math.max(0, 1 - (now - jolt.at) / 0.35),
      amp = still ? 0 : jolt.shake * fade * fade,
      dx = (shaking ? (age % 0.06 < 0.03 ? 1 : -1) * this.shake : 0) + amp * Math.sin(now * 97),
      dy = (shaking ? this.shake : 0) + amp * Math.cos(now * 83),
      zoomed = scale * (1 + (still ? 0 : jolt.zoom * fade * fade));
    this.view = {
      width,
      centerX,
      centerY,
      scale: zoomed,
      x: centerX - CENTER.x * zoomed + dx,
      y: centerY - CENTER.y * zoomed + dy,
    };
    for (const layer of [this.g, this.marks, this.fx])
      layer.place(this.view.x, this.view.y, zoomed);
  }

  // Logged events that shake, flash or punch the whole screen.
  private watchEvents(game: Game, now: number): void {
    const start = Math.max(this.seen, game.eventOffset);
    for (const e of game.events.slice(start - game.eventOffset)) {
      const j = jolts[e.kind];
      if (j && j.shake + j.flash >= this.joltLeft(now)) this.jolt = { at: now, ...j };
      if (e.kind === 'shed' && e.data.mass > 0) this.shed = { at: game.seconds, mass: e.data.mass };
    }
    this.seen = game.eventCount;
  }

  // How much of the current jolt is still showing, so a weaker one does not cut a strong one.
  private joltLeft(now: number): number {
    const fade = Math.max(0, 1 - (now - this.jolt.at) / 0.35);
    return (this.jolt.shake + this.jolt.flash) * fade;
  }

  // The nebula sways slowly behind a drifting layer of dust; both follow the shake a little.
  // The nebula fades into its void at its border, and the canvas background is that void, so
  // its edge never shows. The vignette darkens the edges under the sprites, turns red and
  // pulses in danger and the breach, and flashes light the whole screen.
  private drawBackdrop(game: Game): void {
    const width = this.w,
      height = this.h,
      paused = this.session.paused,
      now = paused ? this.frozenAt : (this.frozenAt = this.time.now / 1000),
      still = this.reducedMotion.matches,
      shiftX = this.view.x - (this.view.centerX - CENTER.x * this.view.scale),
      shiftY = this.view.y - (this.view.centerY - CENTER.y * this.view.scale);
    this.nebula.setPosition(
      Math.round(width / 2 + shiftX * 0.3 + (still ? 0 : Math.sin(now * 0.05) * 4 * DETAIL)),
      Math.round(height / 2 + shiftY * 0.3 + (still ? 0 : Math.cos(now * 0.04) * 4 * DETAIL)),
    );
    this.dust
      .setSize(width, height)
      .setTilePosition(
        Math.round((still ? 0 : now * 2 * DETAIL) - shiftX * 0.6),
        Math.round((still ? 0 : -now * 4 * DETAIL) - shiftY * 0.6),
      );
    // The alarm swells once when it starts, then holds a steady low tint.
    const alarm = game.phase === 'running' && (game.danger || game.critical);
    if (alarm && this.alarmAt < 0) this.alarmAt = now;
    if (!alarm) this.alarmAt = -1;
    const swell = alarm ? Math.max(0, 1 - (now - this.alarmAt) / 1.2) : 0;
    this.vignette.setAlpha(0.4);
    this.edge
      .setTint(0x8a1020)
      .setTintMode(fillTint)
      .setVisible(alarm)
      .setAlpha(0.2 + 0.2 * swell);
    const fade = Math.max(0, 1 - (now - this.jolt.at) / 0.35);
    this.overlay.clear();
    if (fade > 0 && this.jolt.flash > 0) {
      this.overlay.fillStyle(this.jolt.color, this.jolt.flash * fade * fade * (still ? 0.4 : 1));
      this.overlay.fillRect(0, 0, width, height);
    }
  }

  private drawLabels(game: Game, shown: boolean): void {
    const { width, centerX, centerY, scale } = this.view,
      a = this.arena,
      top = a.width ? Math.ceil(a.top / this.unit) : 0;
    this.labels.draw(
      shown ? game.damageNumbers : [],
      game.seconds,
      top,
      a.width ? Math.floor((a.top + a.height) / this.unit) - 1 : this.h - 1,
      centerX,
      centerY,
      scale,
      (this.arena.width ? this.arena.width / this.unit : width) / 2 - 2,
      this.screen(game.position),
    );
  }

  private drawTitle(game: Game): void {
    this.drawOrbit(game.radius, BLUE, 0.32, false);
    this.drawCore(game.core);
    this.drawTrail(game.angle, game.radius, 8, BLUE);
    this.drawElectron(game.position, 1);
  }

  // The orbit turns gold once the Higgs is due, red in the critical breach, amber in danger.
  private orbitColor(game: Game): number {
    return game.giants.higgsProgress >= 1 ? GOLD : BLUE;
  }

  private drawRun(game: Game): void {
    const { scale, width, centerX, centerY } = this.view,
      clock = game.seconds,
      danger = game.danger,
      color = this.orbitColor(game),
      opacity = danger ? 0.8 : 0.32;
    this.flat.setDepth(danger || game.critical ? 0.52 : 0.1);
    this.drawOrbit(
      game.radius,
      danger ? AMBER : game.critical ? RED : color,
      game.critical ? 0.6 : opacity,
      danger,
    );
    this.drawCore(game.core, danger ? 0.3 : 0);
    this.drawArrivals(game);
    // Inner particles draw over outer ones, so overlaps stay in order, and giants draw over
    // them all. In a crowd only one particle shows per cell (four pixels, seven in a dense
    // one), so a heap reads as particles, not as a mass.
    const cells = new Set<number>(),
      size = game.targets.length > 250 ? 7 : 4,
      shown = [...game.targets]
        .sort((p, q) => p.radius - q.radius)
        .filter((target) => {
          if (target.boss) return false;
          if (!this.crowded) return true;
          const at = this.screen(target),
            cell = Math.floor(at.y / size) * 4096 + Math.floor(at.x / size);
          if (cells.has(cell)) return false;
          cells.add(cell);
          return true;
        });
    for (let i = shown.length - 1; i >= 0; i--) this.drawTarget(game, shown[i], null, clock);
    for (const target of game.targets) if (target.boss) this.drawTarget(game, target, null, clock);
    const electron = game.position,
      satellites = game.combat.satellites,
      surging = game.combat.charges.surging,
      anchors = { electron, satellites, orbit: game.radius };
    for (const point of satellites) this.sprites.draw(this.screen(point), 'satellite', 1, 1);
    for (const effect of visibleEffects(game.effects))
      drawEffect(this.fx, effect, clock, scale, this.paint, anchors);
    for (const { point, color: ink, alpha, radius } of this.contacts.values()) {
      this.fx.lineStyle(1 / scale, ink, alpha * 0.65);
      this.fx.strokeCircle(point.x, point.y, (radius * DETAIL) / scale);
    }
    this.drawTrail(game.angle, game.radius, surging ? 12 : 8, surging ? skillColors.surge : color);
    this.crowded = game.targets.length > (this.crowded ? CROWD_END : CROWD);
    this.drawElectron(electron, 1, color, surging, this.crowded);
    if (!this.session.paused)
      drawRhythm(
        this.gate,
        this.session.rhythm,
        this.screen(CENTER),
        Math.round(game.radius * scale),
        this.reducedMotion.matches,
        Math.hypot(Math.max(centerX, width - centerX), Math.max(centerY, this.h - centerY)),
      );
    this.drawLabels(game, true);
    this.drawShed(game);
  }

  // "-3" in the cool label color rises off the core for a moment after a beat round sheds
  // mass, larger rounds in a row shedding more, then blinks out.
  private drawShed(game: Game): void {
    const age = game.seconds - this.shed.at,
      text = (this.shedText ??= this.add
        .bitmapText(0, 0, 'damage-low', '', 14)
        .setOrigin(0.5, 1)
        .setDepth(1.8));
    const left = 0.9 - age;
    if (left <= 0 || (left < 0.25 && Math.floor(left * 20) % 2)) {
      text.setVisible(false);
      return;
    }
    const core = this.screen(CENTER),
      lift = Math.round(game.core * this.view.scale) + 6 + Math.round(age * 15);
    text
      .setText(`-${Math.max(1, Math.round(this.shed.mass))}`)
      .setPosition(Math.round(core.x), Math.round(core.y) - lift)
      .setVisible(true);
  }

  // A loss breaks the orbit against the core; a clear draws everything into a singularity.
  private drawEnding(game: Game, ending: EndingFrame): void {
    const scale = this.view.scale,
      danger = game.danger;
    if (ending.success && ending.electron)
      this.drawOrbit(
        ending.radius,
        danger ? AMBER : this.orbitColor(game),
        (danger ? 0.8 : 0.32) * (1 - ending.absorb),
        danger,
      );
    if (!ending.success || ending.electron) this.drawCore(game.core * ending.core);
    if (!ending.success) drawCollapse(this.g, ending, scale);
    for (const target of game.targets) this.drawTarget(game, target, ending, game.seconds);
    if (ending.electron) {
      const length = ending.success ? Math.round(16 - 10 * ending.absorb) : 34;
      this.drawTrail(ending.angle, ending.radius, length, ending.success ? GOLD : AMBER, true);
      this.drawElectron(ending.electron, 1);
    }
    if (ending.stage === 'silence') this.drawPoint(0.85);
    if (ending.hole) drawSingularity(this.g, ending.hole, scale, ending.glow);
    if (ending.success && game.phase === 'ending')
      drawAccretion(this.g, game.phaseTicks / game.rules.time.tickRate, scale);
    if (ending.success && ending.flash) {
      this.g.fillStyle(WHITE, ending.flash * 0.6);
      this.g.fillCircle(CENTER.x, CENTER.y, (5 * DETAIL) / scale);
    }
  }

  // A Thunderstrike or Capacitor discharge nudges the arena one pixel, at most every two
  // seconds.
  private watchImpact(game: Game, ending: boolean, now: number): void {
    if (ending || now - this.shakeAt <= 2) return;
    for (let i = game.effects.length - 1; i >= 0; i--) {
      const fx = game.effects[i];
      if (game.seconds - fx.born >= 0.05 || fx.born <= this.impactBorn) break;
      if (fx.kind === 'strike' || (fx.source === 'charge' && fx.kind === 'bolt')) {
        this.shakeAt = now;
        this.impactBorn = fx.born;
        this.shake = 1;
        return;
      }
    }
  }

  // How far a sprite reaches, in world units.
  private reach(target: Target): number {
    const art = target.boss
      ? this.radii.bosses[bossFrames[target.boss]]
      : this.radii.particles[particleFrames[target.particle]];
    return (art ?? 12) / this.view.scale;
  }

  private drawTarget(game: Game, target: Target, ending: EndingFrame | null, clock: number): void {
    if (ending && !ending.success && ending.quiet) return;
    const absorb = ending?.absorb ?? 0,
      scale = this.view.scale;
    if (absorb >= 0.99) return;
    let p: Point = ending?.success
      ? orbit(target.angle + absorb * absorb * Math.PI * 2, target.radius * (1 - absorb) ** 1.15)
      : target;
    // A giant and its ring stay whole on screen: near a side edge it is drawn a little inward.
    if (target.boss) {
      const v = this.view,
        edge = (this.reach(target) + 3 / scale) * scale,
        x = clamp(v.x + p.x * scale, edge, v.width - edge);
      p = { x: (x - v.x) / scale, y: p.y };
    }
    if (ending?.hole && Math.hypot(p.x - CENTER.x, p.y - CENTER.y) <= ending.hole) return;
    const point = this.screen(p);
    if (point.x < -30 || point.x > this.view.width + 30 || point.y < -30 || point.y > this.h + 30)
      return;
    if (!ending) this.drawBehavior(game, target, clock);
    const look = this.look(game, target, clock),
      alpha = (1 - absorb) * look.alpha,
      far = !ending && this.far(game, target);
    const sprite = target.boss
      ? this.sprites.draw(point, 'bosses', 1, alpha, 0.58, bossFrames[target.boss], look.rotation)
      : this.sprites.draw(
          point,
          'particles',
          1,
          alpha,
          0.5,
          particleFrames[target.particle] + (far ? FAR_ROW : 0),
          look.rotation,
        );
    // A hit brightens the particle for a moment; a dense particle under half health shows a
    // crack across it rather than darkening, which would read as distance.
    const hit = !ending && target.hitAt !== undefined && game.time - target.hitAt < 0.06;
    // The tau and the Z are dark by nature; a little added light keeps them off the sky.
    if (hit) sprite.setTint(0x404040).setTintMode(addTint);
    else if (target.boss === 'tau' || target.boss === 'z')
      sprite.setTint(0x262630).setTintMode(addTint);
    if (ending) return;
    // Marks and rings sit above the sprites, sized from how far the sprite reaches.
    const m = this.marks,
      reach = this.reach(target),
      dot = 1 / scale,
      mark = 2 / scale;
    // A struck particle keeps a little arc crawling over its edge for a moment after the bolt.
    if (target.hitAt !== undefined && game.time - target.hitAt < 0.25) {
      const turn = clock * 40 + target.id;
      m.fillStyle(0xc6f7ff, 1);
      for (let i = 0; i < 4; i++) {
        const angle = turn + i * 0.45,
          r = reach + (i % 2 ? dot : 0);
        m.fillRect(p.x + Math.cos(angle) * r, p.y + Math.sin(angle) * r, dot, dot);
      }
    }
    if (target.kind === 'dense' && target.hp < target.maxHp / 2) {
      // A zigzag crack in from the upper right edge.
      m.fillStyle(0x080a0e, 0.9);
      for (const [x, y] of [
        [3, -3],
        [2, -2],
        [2, -1],
        [1, 0],
        [0, 0],
      ])
        m.fillRect(p.x + x * dot, p.y + y * dot, dot, dot);
    }
    if (target.marked) {
      m.fillStyle(skillColors.mark, 0.6 + 0.4 * Math.sin(clock * 14 + target.id));
      m.fillRect(p.x + reach * 0.7, p.y - reach * 0.7 - mark, mark, mark);
    }
    // A particle the Higgs field holds carries one gold pixel, which cannot stack into rings.
    if (target.higgs) {
      m.fillStyle(GOLD, 0.9);
      m.fillRect(p.x - reach * 0.7 - mark, p.y - reach * 0.7 - mark, mark, mark);
    }
    if (target.kind === 'boss') {
      m.lineStyle((target.final ? 2 : 1) * dot, RED, 0.55 + 0.35 * Math.sin(clock * 6));
      m.strokeCircle(p.x, p.y, reach + 3 * dot);
    }
  }

  // In a big crowd, a particle outside the orbit steps back to its dim frame, so the field
  // inside, where the fight is, stays bright. Each particle crosses at its own radius between
  // 1.05 and 1.2 orbits, so the change never draws a ring.
  private far(game: Game, target: Target): boolean {
    return (
      target.kind !== 'boss' &&
      !target.higgs &&
      this.crowded &&
      target.radius > game.radius * (1.05 + ((target.id * 37) % 16) / 100)
    );
  }

  // How a particle's own rule shows: muons blink before a dash and face the core, mesons
  // spin, veiled neutrinos stay faint, a Z boson fades while immune, the tau points ahead.
  private look(game: Game, target: Target, clock: number) {
    const age = game.time - target.born,
      blink = Math.sin(clock * 30) > 0 ? 1 : 0.45;
    let alpha = target.veiled ? 0.3 : 1,
      rotation = 0;
    if (target.particle === 'muon' && target.kind !== 'boss') {
      rotation = quarter(target.angle);
      if (particleMotion(game.rules.particles.muon, age).charging)
        alpha = Math.sin(clock * 40) > 0 ? 1 : 0.35;
    } else if (target.particle === 'meson') rotation = quarter(age * 6);
    if (target.boss === 'tau') rotation = quarter(target.angle + Math.PI);
    const boss = game.giants.phase(target);
    if (boss?.immune) alpha = 0.55;
    else if (boss?.warning || boss?.charging) alpha = blink;
    return { alpha, rotation };
  }

  // A wave's red warning, then faint amber crosses where formations are about to appear, so
  // they do not read as stars.
  private drawArrivals(game: Game): void {
    const g = this.g,
      pixel = DETAIL / this.view.scale,
      wave = game.spawner.warningWave;
    if (wave) {
      const elapsed = game.time - wave.time + game.rules.spawn.waveWarningSeconds,
        alpha = 0.3 + 0.65 * (0.5 + 0.5 * Math.cos(elapsed * Math.PI * 4));
      for (const side of [0, Math.PI]) {
        g.lineStyle(3 * pixel, RED, alpha).beginPath();
        for (let i = 0; i <= 16; i++) {
          const p = orbit(wave.angle + side - 0.24 + (i * 0.48) / 16, 172);
          if (i) g.lineTo(p.x, p.y);
          else g.moveTo(p.x, p.y);
        }
        g.strokePath();
        const mark = orbit(wave.angle + side, 156);
        g.fillStyle(RED, alpha);
        g.fillRect(mark.x - 2 * pixel, mark.y - 7 * pixel, 4 * pixel, 9 * pixel);
        g.fillRect(mark.x - 2 * pixel, mark.y + 5 * pixel, 4 * pixel, 3 * pixel);
      }
    }
    const dot = 1 / this.view.scale;
    for (const spawn of game.spawner.pending) {
      const span = Math.max(1e-3, spawn.time - spawn.planned);
      g.fillStyle(AMBER, 0.15 + 0.25 * clamp((game.time - spawn.planned) / span));
      // A hollow diamond per arrival, a shape no star in the sky takes.
      for (const m of spawn.members) {
        const p = orbit(m.angle, Math.min(m.radius, game.rules.orbit.spawnRadius + 6)),
          arm = m.kind === 'dense' ? 2 : 1;
        for (let i = 0; i < arm * 4; i++) {
          const side = Math.floor(i / arm),
            step = i % arm,
            dx = [step, arm - step, -step, -arm + step][side],
            dy = [-arm + step, step, arm - step, -step][side];
          g.fillRect(p.x + (dx - 0.5) * dot, p.y + (dy - 0.5) * dot, dot, dot);
        }
      }
    }
  }

  // Tethers and the Higgs field, drawn under the sprite.
  private drawBehavior(game: Game, target: Target, clock: number): void {
    const g = this.g,
      pixel = 1 / this.view.scale;
    if (target.tether !== undefined) {
      const holder = game.targets.find((t) => t.id === target.tether);
      if (holder) {
        g.lineStyle(pixel, GLUON, 0.35 + 0.2 * Math.sin(clock * 9 + target.id));
        g.lineBetween(holder.x, holder.y, target.x, target.y);
      }
    }
    if (target.boss === 'higgs') {
      const field = game.giants.higgsField(target);
      g.lineStyle(pixel, GOLD, 0.25 + 0.1 * Math.sin(clock * 3)).strokeCircle(
        target.x,
        target.y,
        field,
      );
    }
  }

  private drawBeyond(frame: NonNullable<ReturnType<typeof beyondFrame>>, seed: number): void {
    const g = this.g,
      scale = this.view.scale;
    if (frame.stage === 'depart' || frame.stage === 'contract' || frame.stage === 'quiet') {
      if (frame.core > 0) drawSingularity(g, frame.core, scale, 0, frame.core / 24);
    } else {
      if (frame.ring > 0 && frame.alpha > 0)
        this.drawOrbit(frame.ring, frame.color, frame.opacity * frame.alpha, false);
      for (let i = 0; i < 6 && frame.dust > 0; i++) {
        const p = orbit(
          (i * Math.PI) / 3 + (seed % 100) / 100,
          frame.ring * (1.04 + (i % 3) * 0.04),
        );
        g.fillStyle(frame.color, frame.dust * frame.alpha);
        g.fillRect(
          Math.round(p.x * scale) / scale,
          Math.round(p.y * scale) / scale,
          2 / scale,
          2 / scale,
        );
      }
      if (frame.electron > 0) {
        if (frame.trail > 0)
          this.drawTrail(frame.angle, frame.ring, 8, BLUE, false, frame.trail * frame.alpha);
        this.drawElectron(orbit(frame.angle, frame.ring), frame.electron * frame.alpha);
      }
    }
    if (frame.point > 0) this.drawPoint(frame.point * 0.85);
  }

  // The one bright pixel left at the center.
  private drawPoint(alpha: number): void {
    const s = 2 / this.view.scale;
    this.g.fillStyle(WHITE, alpha);
    this.g.fillRect(CENTER.x - s, CENTER.y - s, 2 * s, 2 * s);
  }

  private drawOrbit(radius: number, color: number, alpha: number, danger: boolean): void {
    const r = Math.round(radius * this.view.scale);
    this.pixelRing(r, color, alpha);
    if (danger) this.pixelRing(r + 1, color, alpha);
  }

  // A one-pixel circle around the core on the canvas grid (midpoint circle), so its steps
  // are clean at every radius.
  private pixelRing(r: number, color: number, alpha: number): void {
    if (r <= 0) return;
    const c = this.screen(CENTER),
      cx = Math.round(c.x),
      cy = Math.round(c.y),
      g = this.flat.fillStyle(color, alpha);
    let x = r,
      y = 0,
      err = 1 - r;
    while (x >= y) {
      for (const [dx, dy] of [
        [x, y],
        [y, x],
        [-y, x],
        [-x, y],
        [-x, -y],
        [-y, -x],
        [y, -x],
        [x, -y],
      ])
        g.fillRect(cx + dx, cy + dy, 1, 1);
      y++;
      if (err < 0) err += 2 * y + 1;
      else err += 2 * (y - --x) + 1;
    }
  }

  // The vignette, painted at the canvas size, and its red alarm twin: a band fitted to the
  // arena box that rises toward its edge and feathers back to nothing beyond it, so wide
  // screens show no hard border beside the play column.
  private fitLights(): void {
    const w = this.w,
      h = this.h,
      a = this.arena,
      left = a.width ? a.left / this.unit : 0,
      top = a.width ? a.top / this.unit : 0,
      aw = a.width ? a.width / this.unit : w,
      ah = a.width ? a.height / this.unit : h,
      key = `${w}x${h}x${Math.round(left)}x${Math.round(top)}x${Math.round(aw)}x${Math.round(ah)}`;
    if (key === this.lightSize) return;
    this.lightSize = key;
    paintLight(
      this,
      'vignette',
      w,
      h,
      (x, y) =>
        0.7 * clamp((Math.hypot((x - w / 2) / (w / 2), (y - h * 0.45) / (h * 0.55)) - 0.6) / 0.6),
      0,
    );
    paintLight(this, 'edge', w, h, (x, y) => {
      const d = Math.hypot((x - left - aw / 2) / (aw / 2), (y - top - ah / 2) / (ah / 2));
      return clamp((d - 0.75) / 0.55) * clamp((2.6 - d) / 1);
    });
    this.vignette.setTexture('vignette');
    this.edge.setTexture('edge');
  }

  // A weapon beam as pixel lightning on the canvas grid: a jagged path re-cut twenty times a
  // second, a white-hot core one pixel wide inside a solid halo of the skill's color, with a
  // fork or two off its bends and a white spark where it lands, so every shot crackles. Bends
  // grow with the beam's length; lances (Pierce, Return) bend less and the orbit current not at
  // all. A beam never dims: it stays solid, then cools to a thin trace of its halo color in a
  // few broken pieces that shrink back toward the electron, then is gone; its far end cools
  // the same way. Pixels other beams already drew this frame are
  // skipped, so crossing beams never add up.
  private drawBeam(
    id: BeamId,
    from: Point,
    to: Point,
    progress: number,
    color: number,
    alpha: number,
    strength: number,
  ): void {
    const a = this.screen(from),
      b = this.screen(to),
      dx = b.x - a.x,
      dy = b.y - a.y,
      length = Math.hypot(dx, dy),
      level = Math.min(1, alpha);
    if (length < 1 || level < 0.12) return;
    // A beam leaving next to one already drawn this frame on nearly the same line is that
    // beam: parallel shots of one volley draw as one.
    const angle = Math.atan2(dy, dx),
      near = 3 * DETAIL;
    if (
      this.beamLines.some(
        (l) =>
          Math.abs(l.x - a.x) <= near &&
          Math.abs(l.y - a.y) <= near &&
          Math.abs(Math.sin(l.angle - angle)) * Math.min(l.length, length) < near,
      )
    )
      return;
    // In a crowd only so many bolts draw at once, so the field never turns into a web.
    if (this.crowded && this.beamLines.length >= 8) return;
    this.beamLines.push({ x: a.x, y: a.y, angle, length });
    // Every bolt bends at least four and a half pixels, however short; lances keep their own.
    const lance = id === 'pierce' || id === 'return',
      jag = Math.max(
        id === 'trail' ? 0 : lance ? 2 : 4.5,
        jags[id] * DETAIL * Math.min(2.5, Math.max(1, length / (20 * DETAIL))),
      ),
      frame = Math.floor(Math.max(0, progress) * 20),
      seed = Math.round(a.x * 7 + b.y * 13),
      // A repeatable random number per bend, frame and purpose.
      noise = (i: number, k: number) => {
        const v = Math.sin(i * 12.9898 + frame * 78.233 + seed * 0.37 + k * 4.1) * 43758.5453;
        return v - Math.floor(v);
      },
      count = jag ? Math.max(3, Math.round(length / ((id === 'strike' ? 7 : 10) * DETAIL))) : 1,
      bend = (from: Point, ux: number, uy: number, reach: number, steps: number, k: number) => {
        const points: Point[] = [];
        for (let i = 0; i <= steps; i++) {
          // Bends sit unevenly along the line, so the zigzag never looks regular.
          const t =
              i === 0 || i === steps ? i / steps : (i + (noise(i, k + 3) - 0.5) * 0.6) / steps,
            wobble = i === 0 || i === steps ? 0 : jag * (noise(i, k) * 2 - 1);
          points.push({
            x: Math.round(from.x + ux * reach * t - uy * wobble),
            y: Math.round(from.y + uy * reach * t + ux * wobble),
          });
        }
        return points;
      },
      ux = dx / length,
      uy = dy / length,
      points = bend(a, ux, uy, length, count, 0);
    points[count] = { x: Math.round(b.x), y: Math.round(b.y) };
    const trace = (points: Point[]) => {
      const path: Point[] = [];
      for (let i = 1; i < points.length; i++) {
        let { x, y } = points[i - 1];
        const { x: tx, y: ty } = points[i],
          sx = x < tx ? 1 : -1,
          sy = y < ty ? 1 : -1,
          ax = Math.abs(tx - x),
          ay = -Math.abs(ty - y);
        let err = ax + ay;
        for (;;) {
          const last = path.at(-1);
          if (!last || last.x !== x || last.y !== y) path.push({ x, y });
          if (x === tx && y === ty) break;
          const e2 = 2 * err;
          if (e2 >= ay) [err, x] = [err + ay, x + sx];
          if (e2 <= ax) [err, y] = [err + ax, y + sy];
        }
      }
      return path;
    };
    const path = trace(points),
      // Forks leave from bends of the longer jagged beams and fade along their short reach.
      forks: Point[][] = [];
    if (id !== 'trail' && length > (lance ? 40 : 5) * DETAIL)
      for (let f = 0; f < (lance ? 1 : id === 'strike' ? 3 : length > 30 * DETAIL ? 2 : 1); f++) {
        const start = points[1 + Math.floor(noise(f, 7) * (count - 1))],
          turn = (noise(f, 9) > 0.5 ? 1 : -1) * (0.45 + noise(f, 11) * 0.5),
          reach = Math.min(length * 0.5, (6 + noise(f, 13) * 8) * DETAIL);
        forks.push(
          trace(bend(start, Math.cos(angle + turn), Math.sin(angle + turn), reach, 3, 20 + f)),
        );
      }
    const mix = (to: number, amount: number) => {
        const c = Phaser.Display.Color.Interpolate.ColorWithColor(
          Phaser.Display.Color.ValueToColor(color),
          Phaser.Display.Color.ValueToColor(to),
          100,
          amount,
        );
        return Phaser.Display.Color.GetColor(c.r, c.g, c.b);
      },
      thick = id !== 'trail',
      heavy = strength >= 5 || id === 'strike',
      // The halo is the skill's color a shade deeper, so the white core stands out of it.
      halo = mix(0x000000, 25),
      hot = mix(WHITE, 85),
      // The second core pixel keeps the skill's colour, so bolts of different skills stay apart.
      bright = mix(WHITE, 45),
      // A bolt leaving beside another one this frame skips the wide root, so a volley does not
      // knot into a white bundle at the electron.
      bundled = this.beamLines.some(
        (l) =>
          l !== this.beamLines.at(-1) &&
          Math.abs(l.x - a.x) <= near * 2 &&
          Math.abs(l.y - a.y) <= near * 2,
      ),
      // A fading beam keeps every other stretch of the part of its path still lit.
      broken = level < 0.3,
      piece = 5 * DETAIL,
      kept = (i: number) =>
        !broken || (i < (path.length * level) / 0.3 && Math.floor(i / piece + frame) % 2 === 0),
      // The orbit current is drawn in short pieces that join, so only the others taper.
      taper = id === 'trail' ? 0 : Math.min(6, Math.floor(path.length / 5)),
      set = (x: number, y: number, tone: number, g: Phaser.GameObjects.Graphics, over: boolean) => {
        const key = y * 8192 + x;
        if (this.beamCells.has(key) && !over) return;
        this.beamCells.add(key);
        g.fillStyle(tone, 1).fillRect(x, y, 1, 1);
      },
      around = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
    path.forEach(({ x, y }, i) => {
      const left = path.length - 1 - i;
      if ((left < taper / 2 && (x + y) % 2) || !kept(i)) return;
      const cooled = broken || left < taper;
      set(x, y, cooled ? halo : hot, this.beams, true);
      // The hot core is two pixels across, white and a pale skill colour, three for heavy strikes.
      const sx = Math.abs(uy) > Math.abs(ux) ? 1 : 0,
        sy = 1 - sx;
      if (thick && !cooled) set(x + sx, y + sy, bright, this.beams, true);
      if (heavy && !cooled) set(x - sx, y - sy, bright, this.beams, true);
      if (!cooled) for (const [ox, oy] of around) set(x + ox, y + oy, halo, this.beamRims, false);
      // Near the electron the halo is a pixel wider, so the bolt tapers from its root.
      if (!cooled && !bundled && i < path.length / 3)
        for (const [ox, oy] of around)
          if ((x + y) % 2) set(x + ox * 2, y + oy * 2, halo, this.beamRims, false);
    });
    if (!broken)
      for (const fork of forks)
        fork.forEach(({ x, y }, i) => {
          if (i > fork.length / 2 && (x + y) % 2) return;
          set(x, y, i < fork.length / 3 ? hot : halo, this.beams, false);
        });
    // Where it lands, a white spark: a plus while fresh, its tips only as it goes; while fresh
    // a white pixel flashes at its root too.
    if (id !== 'trail' && level > 0.4) {
      if (level > 0.75) set(Math.round(a.x), Math.round(a.y), WHITE, this.beams, true);
      const ex = Math.round(b.x),
        ey = Math.round(b.y),
        tip = level > 0.75 ? 2 : 3;
      set(ex, ey, WHITE, this.beams, true);
      for (const [ox, oy] of around) {
        if (level > 0.75) set(ex + ox, ey + oy, WHITE, this.beams, true);
        set(ex + ox * tip, ey + oy * tip, halo, this.beams, true);
      }
    }
  }

  private drawTrail(
    angle: number,
    radius: number,
    length: number,
    color: number,
    spiral = false,
    alpha = 1,
  ): void {
    for (let i = length; i > 0; i--) {
      const r = radius + (spiral ? i * 0.65 : 0),
        p = orbit(angle - i * 0.035, r),
        q = orbit(angle - (i - 1) * 0.035, r);
      // Solid tones stepping from the color down toward the sky, never translucent smears.
      const step = Math.min(3, Math.floor((i / length) * 4)),
        tone = Phaser.Display.Color.Interpolate.ColorWithColor(
          Phaser.Display.Color.ValueToColor(color),
          Phaser.Display.Color.ValueToColor(0x0a1018),
          4,
          step,
        );
      this.g.lineStyle(
        Math.max(1, 3 - step) / this.view.scale,
        Phaser.Display.Color.GetColor(tone.r, tone.g, tone.b),
        alpha,
      );
      this.g.lineBetween(p.x, p.y, q.x, q.y);
    }
  }

  // The nucleus grows with the core mass. The strip holds it 18 to 72 art pixels wide in
  // steps of two, drawn at the sprites' pixel size. It carries no glow of its own, so it stays
  // a crisp object; in danger a red glow pulses around it, so the alarm also shows where the
  // player is looking, and in a crowd a dark disc under it keeps it clear of the particles.
  private drawCore(radius: number, alarm = 0): void {
    const at = this.screen(CENTER),
      size = radius * 2 * this.view.scale,
      frame = Math.max(0, Math.min(27, Math.round((size * 1.15) / 2) - 9));
    if (this.crowded)
      this.sprites.draw(at, glowTexture(this, size + 14 * DETAIL), 1, 0.7, 0.52).setTint(0);
    if (alarm > 0)
      this.sprites
        .draw(at, glowTexture(this, size * 1.1 + 6 * DETAIL), 1, alarm, 0.31)
        .setTint(RED)
        .setBlendMode(ADD);
    this.sprites.draw(at, 'core', 1, 1, 0.55, frame);
  }

  // In a crowd a dark backing keeps the electron the clearest thing on screen; elsewhere only a
  // tight light surrounds it. Charge always crawls off it, re-cut fifteen times a second: two
  // short arcs leaving its body and curling around it at headings of their own, and
  // now and then a longer kinked discharge, pale to its tip so it never blends into the orbit.
  private drawElectron(
    point: Point,
    alpha: number,
    color = BLUE,
    surging = false,
    crowded = false,
  ): void {
    const at = this.screen(point),
      gold = surging || color === GOLD,
      ink = surging ? GOLD : color;
    if (crowded)
      this.sprites.draw(at, glowTexture(this, 10 * DETAIL), 1, alpha, 1.85).setTint(0x000000);
    this.sprites
      .draw(at, glowTexture(this, 6 * DETAIL), 1, alpha * 0.6, 1.9)
      .setTint(ink)
      .setBlendMode(ADD);
    // A gold orbit (the Higgs) wears the gold electron; any other colour tints the cyan one.
    const sprite = this.sprites.draw(at, gold ? 'electronSurge' : 'electron', 1, alpha, 2);
    if (color !== BLUE && !gold) sprite.setTint(color);
    if (alpha < 0.5 || this.reducedMotion.matches) return;
    const frame = Math.floor(this.frozenAt * 15),
      noise = (n: number) => {
        const v = Math.sin(frame * 91.7 + n * 12.9) * 43758.5453;
        return v - Math.floor(v);
      },
      cx = Math.round(at.x),
      cy = Math.round(at.y),
      g = this.sparks;
    const arcs = 2,
      spark = surging ? 0xffecb0 : 0xc6f7ff;
    for (let k = 0; k < arcs; k++) {
      const from = noise(k + 1) * Math.PI * 2,
        sweep = (0.6 + noise(k + 3) * 0.6) * (noise(k + 5) > 0.5 ? 1 : -1),
        steps = Math.ceil(Math.abs(sweep) * 10);
      // An arc that leaves the orb's lit body and curls outward around it, two pixels thick at
      // its root.
      for (let step = 0; step <= steps; step++) {
        const angle = from + (sweep * step) / steps,
          r = 4.5 + (5 * step) / steps + (noise(k * 7 + step) > 0.7 ? 1 : 0),
          root = step < steps / 3;
        g.fillStyle(root ? spark : ink, 1).fillRect(
          cx + Math.round(Math.cos(angle) * r),
          cy + Math.round(Math.sin(angle) * r),
          root ? 2 : 1,
          root ? 2 : 1,
        );
      }
    }
    if (noise(9) < 0.5) {
      const heading = noise(10) * Math.PI * 2,
        length = 8 + Math.floor(noise(11) * 7);
      let x = cx + Math.round(Math.cos(heading) * 4.5),
        y = cy + Math.round(Math.sin(heading) * 4.5),
        side = noise(12) > 0.5 ? 1 : -1;
      // One step at a time along the heading, with a sideways kink every few steps.
      for (let step = 0; step < length; step++) {
        const kink = step % 3 === 2;
        if (kink) side = -side;
        const turn = heading + (kink ? side * 1.2 : 0);
        x += Math.round(Math.cos(turn));
        y += Math.round(Math.sin(turn));
        // Two pixels thick at the root, one at the tip.
        const root = step < length / 2;
        g.fillStyle(spark, 1).fillRect(x, y, root ? 2 : 1, root ? 2 : 1);
      }
    }
  }

  private screen(point: Point): Point {
    const v = this.view;
    return { x: v.x + point.x * v.scale, y: v.y + point.y * v.scale };
  }

  private paint: Painter = {
    // Effect sprites blend normally in their own colour, so overlapping pops never add up to
    // white; only one kill pop shows per 24-pixel cell.
    sprite: (id, point, progress, color, alpha, pop) => {
      const at = this.screen(point);
      if (pop) {
        const cell = `${Math.floor(at.x / 24)},${Math.floor(at.y / 24)}`;
        if (this.pops.has(cell)) return;
        this.pops.add(cell);
      }
      this.fxSprites
        .draw(at, 'effects', 1, alpha * 0.9, 1.5, effectFrame(id, progress))
        .setTint(color);
    },
    beam: (id, from, to, progress, color, alpha, strength) =>
      this.drawBeam(id, from, to, progress, color, alpha, strength),
    particle: (kind, point, boss) => {
      const at = this.screen(point);
      (boss
        ? this.fxSprites.draw(at, 'bosses', 1, 1, 0.5, bossFrames[boss])
        : this.fxSprites.draw(at, 'particles', 1, 1, 0.5, particleFrames[kind])
      )
        .setTint(0x383838)
        .setTintMode(addTint);
    },
    glow: (point, color, alpha, size) => {
      this.fxSprites
        .draw(this.screen(point), glowTexture(this, (size * DETAIL) / 2), 1, alpha, 1.4)
        .setTint(color)
        .setBlendMode(ADD);
    },
    contact: (point, color, alpha, radius) => {
      const at = this.screen(point),
        key = `${Math.round(at.x)},${Math.round(at.y)}`,
        old = this.contacts.get(key);
      if (!old || alpha > old.alpha) this.contacts.set(key, { point, color, alpha, radius });
    },
  };
}
