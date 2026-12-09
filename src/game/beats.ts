import type { Combat } from './combat.ts';
import type { SkillId } from './rules.ts';
import { timedSkills } from './skills.ts';
import { closest } from './targeting.ts';
import type { Beat } from './types.ts';

// An accepted beat strikes the nearest particles, and the second also fires the first owned
// skill on a timer, so every beat pays a little; the third strikes every particle once,
// harder with each round completed in a row: at least a share of each particle's health, so it
// keeps clearing the field late, and a smaller share of a giant's, so a giant fight is played.
// A completed round also fires every skill on a timer once and staggers a Z boson about to
// turn immune or a tau about to dash, so the beat is an answer in a giant fight.
// Tempo Coil and the Pulse pact then sweep forward along the orbit, popping in order.
export function strikeBeat(combat: Combat, beat: Exclude<Beat, 0>): void {
  const g = combat.game,
    cfg = g.rules.combat.resonance,
    multiplier =
      beat === 3 ? cfg.finishDamage * (1 + cfg.streakDamage * (g.streak - 1)) : cfg.beatDamage,
    attack = combat.begin(undefined, multiplier);
  attack.power *= multiplier;
  if (beat === 3) {
    // One global hit per particle; link cascades stay on the first two beats.
    attack.depth = 2;
    const steps = g.streak - 1;
    for (const target of [...g.targets]) {
      const share = target.boss
        ? cfg.giantShare * g.streak * (target.final ? 0.5 : 1)
        : cfg.fieldShare + cfg.fieldStreak * steps;
      combat.deal(attack, target, Math.max(attack.damage, share * target.maxHp));
    }
    for (const giant of g.targets) {
      const phase = g.giants.phase(giant);
      if (
        giant.hp > 0 &&
        phase &&
        (phase.warning || phase.immune || phase.charging || phase.dashing)
      ) {
        giant.staggered = g.time + cfg.staggerSeconds;
        g.log('stagger', { id: giant.id });
      }
    }
    for (const id of timedSkills) if (g.growth.ranks[id]) combat.timed.fire(id);
  } else {
    combat.volley(
      attack,
      g.position,
      closest(g.targets, g.position, cfg.beatTargets, attack.range),
      true,
    );
    const timed = timedSkills.find((id) => g.growth.ranks[id]);
    if (beat === 2 && timed) combat.timed.fire(timed);
  }
  const { ranks, values, evolved, pacts } = g.growth,
    tempo = g.rules.skills.tempo,
    pulse = g.rules.pacts.pulse;
  if (ranks.tempo) {
    // Evolved: the third beat sweeps the whole lap, a little softer per particle. Each round
    // in a row adds `streakScale` to the sweep's damage.
    const whole = beat === 3 && evolved.tempo,
      count = whole ? Infinity : values.tempo.count * (beat === 3 ? tempo.finishScale : 1),
      damage =
        (whole ? values.tempo.damage * tempo.evolution.damage : values.tempo.damage) *
        (1 + tempo.streakScale * g.streak);
    if (sweep(combat, 'tempo', values.tempo.band, count, damage, tempo.hpShare))
      combat.activate('tempo');
  }
  if (pacts.pulse) sweep(combat, undefined, values.tempo.band || 24, pulse.count, pulse.damage);
}

function sweep(
  combat: Combat,
  source: SkillId | undefined,
  band: number,
  count: number,
  damage: number,
  floor = 0,
): boolean {
  const g = combat.game,
    targets = combat.alongOrbit((t) => t.radius <= g.radius + band).slice(0, count);
  if (!targets.length) return false;
  const attack = { ...combat.begin(source, damage), depth: 2, floor };
  combat.popInOrder(attack, g.position, targets, g.rules.skills.tempo.popSeconds);
  return true;
}
