import type { Game } from './Game.ts';
import { CENTER } from './geometry.ts';
import type { Random } from './random.ts';
import { isPact, isSkill, isStat, pactIds, rarityIds, skillIds, statIds } from './rules.ts';
import type { PactId, Rarity, Rules, SkillId, StatId, UpgradeId } from './rules.ts';
import { rangeScale, skillValues } from './skills.ts';
import type { Boosts, Ranks, Rarities, SkillValues } from './skills.ts';
import type { Card, Choice, Selection } from './types.ts';

// Skills that hit more than one particle; the first offer leads with one of them.
const broad: readonly SkillId[] = ['chain', 'multi', 'pierce', 'satellite', 'strike'];

// Past the table, each level costs the last step plus `levelXpStep` more than the one before.
function xpForLevel(level: number, cfg: Rules): number {
  const table = cfg.growth.levelXp,
    extra = level - 1 - table.length;
  if (level <= 1) return 0;
  if (extra <= 0) return table[level - 2];
  const last = table.at(-1)!;
  return last + extra * (last - table.at(-2)!) + (cfg.growth.levelXpStep * extra * (extra + 1)) / 2;
}
function levelForXp(xp: number, cfg: Rules): number {
  const table = cfg.growth.levelXp,
    last = table.at(-1)!;
  if (xp <= last) return 1 + table.filter((value) => value <= xp).length;
  const step = last - table.at(-2)! + cfg.growth.levelXpStep / 2;
  const extra = Math.floor(
    (2 * (xp - last)) / (Math.sqrt(step * step + 2 * cfg.growth.levelXpStep * (xp - last)) + step),
  );
  return 1 + table.length + extra;
}

export const recoveryMass = (rarity: Rarity, cfg: Rules) =>
  Math.round(cfg.growth.recovery.mass * cfg.growth.rarity[rarity].scale);

function rollRarity(roll: number, cfg: Rules): Rarity {
  const r = cfg.growth.rarity;
  let total = 0;
  for (const id of rarityIds) {
    total += r[id].chance;
    if (roll * 100 < total) return id;
  }
  return 'legendary';
}

// What the run has gained: XP and level, skill ranks, stats, evolutions and pacts,
// and the cards on offer at each level.
export class Growth {
  xp = 0;
  ranks = Object.fromEntries(skillIds.map((id) => [id, 0])) as Ranks;
  boosts: Boosts = { power: 0, rate: 0, range: 0, crit: 0 };
  // The rarity a skill was first taken at; it keeps it for the run.
  rarities: Rarities = {};
  evolved: Partial<Record<SkillId, boolean>> = {};
  pacts: Partial<Record<PactId, boolean>> = {};
  // Pact offers made so far; one is due per fallen giant and per last stand.
  private pactOffers = 0;
  // Last stands reached (the critical breach, the Higgs): each brings one choice of its own.
  private stands = 0;
  // Choices a fall into danger brought, and when the next may come.
  private rescues = 0;
  private nextRescue = 0;
  values!: SkillValues;
  choice: Choice | null = null;
  selections: Selection[] = [];
  remainder = 0;
  private readonly game: Game;
  private readonly cards: Random;
  private readonly rarity: Random;

  constructor(game: Game, cards: Random, rarity: Random) {
    this.game = game;
    this.cards = cards;
    this.rarity = rarity;
    this.refresh();
  }

  get level(): number {
    return levelForXp(this.xp, this.game.rules);
  }
  get levelProgress(): { current: number; required: number } {
    const cfg = this.game.rules,
      previous = xpForLevel(this.level, cfg);
    return { current: this.xp - previous, required: xpForLevel(this.level + 1, cfg) - previous };
  }
  // Slots grow as giant particles fall (`growth.slotKills`).
  get skillSlots(): number {
    const g = this.game.rules.growth;
    return g.skillSlots + g.slotKills.filter((kills) => this.game.giants.down >= kills).length;
  }
  get ownedSkills(): SkillId[] {
    return skillIds.filter((id) => this.ranks[id] > 0);
  }
  get pactCount(): number {
    return pactIds.filter((id) => this.pacts[id]).length;
  }
  // Overclock gives up mass release.
  get recoverable(): boolean {
    return this.game.mass >= this.game.rules.growth.recovery.minMass && !this.pacts.overclock;
  }

  rank(id: UpgradeId): number {
    if (isPact(id)) return this.pacts[id] ? 1 : 0;
    return isSkill(id) ? this.ranks[id] : isStat(id) ? this.boosts[id] : 0;
  }

  // Skill values follow ranks, rarities and range; call after changing any of them.
  refresh(): void {
    const cfg = this.game.rules;
    this.values = skillValues(this.ranks, this.rarities, cfg, rangeScale(this.boosts.range, cfg));
  }

  // Greed and the critical breach scale XP; fractions carry over to the next gain.
  gain(amount: number): void {
    const cfg = this.game.rules,
      scale =
        (this.game.critical ? cfg.critical.xpScale : 1) *
        (this.pacts.greed ? 1 + cfg.pacts.greed.xp : 1),
      gained = amount * scale + this.remainder,
      whole = Math.floor(gained + 1e-8);
    this.remainder = Math.max(0, gained - whole);
    this.xp += whole;
  }

  // Evolution and pact cards are judged as offered; the rest by rank, slots and mass.
  canUpgrade(id: UpgradeId): boolean {
    const card = this.choice?.cards.find((entry) => entry.id === id);
    if (card?.evolve) return !this.evolved[id as SkillId];
    if (isPact(id))
      return !!card && !this.pacts[id] && this.pactCount < this.game.rules.growth.pacts.max;
    return this.eligible().includes(id);
  }

  // Mass release in danger, then an evolution, a pact only while the orbit is safe,
  // then early attack upgrades, then the highest rarity.
  get automaticCard(): Card | undefined {
    const g = this.game,
      safe = g.margin > g.rules.orbit.autoPactMargin,
      cards =
        this.choice?.cards.filter(
          (card) => this.canUpgrade(card.id) && (safe || !isPact(card.id)),
        ) ?? [];
    return (
      cards.find((card) => card.id === 'recover' && g.danger) ??
      cards.find((card) => card.evolve) ??
      cards.find((card) => isPact(card.id)) ??
      cards.find((card) => isSkill(card.id) && !this.ranks[card.id as SkillId]) ??
      cards.find(
        ({ id }) =>
          (id === 'power' || id === 'rate') && this.boosts[id] < g.rules.growth.autoStatRank,
      ) ??
      cards.reduce<Card | undefined>(
        (a, b) => (!a || rarityIds.indexOf(b.rarity) > rarityIds.indexOf(a.rarity) ? b : a),
        undefined,
      )
    );
  }

  // Puts cards on offer while a level is unspent.
  open(): void {
    const g = this.game;
    if (
      g.phase !== 'running' ||
      this.choice ||
      this.selections.length >= this.level - 1 + this.stands + this.rescues
    )
      return;
    const number = this.selections.length + 1,
      evolution = this.evolutionOffer();
    // Every second level raises the lowest stat at once, without pausing, unless it brings
    // something to decide: an evolution, a pact, or danger.
    if (number % 2 === 0 && !evolution && !g.danger && !this.pactDue) {
      const [stat] = this.eligible()
        .filter(isStat)
        .sort((a, b) => this.boosts[a] - this.boosts[b]);
      if (stat) {
        const card: Card = { id: stat, rarity: 'common' };
        this.choice = { cards: [card], number };
        return this.take(card);
      }
    }
    // Stats are always common; a skill keeps the rarity it was first taken at.
    const offered = this.offer(number).map((id): Card => {
      const rolled = rollRarity(this.rarity.next(), g.rules);
      return {
        id,
        rarity: isStat(id) ? 'common' : ((isSkill(id) ? this.rarities[id] : undefined) ?? rolled),
      };
    });
    const evolutions: Card[] = evolution
      ? [{ id: evolution, rarity: this.rarities[evolution] ?? 'common', evolve: true }]
      : [];
    const pact = !evolution && !g.danger ? this.pactOffer() : undefined;
    if (pact) offered[offered.length - 1] = { id: pact, rarity: 'common' };
    // In danger the recovery card stays first; an evolution takes the next place.
    const lead = offered[0]?.id === 'recover' ? offered.slice(0, 1) : [],
      cards = [...lead, ...evolutions, ...offered.slice(lead.length)].slice(
        0,
        g.rules.growth.choiceCount,
      );
    // With nothing left to build, a level raises the lowest stat without pausing.
    if (cards.every((card) => isStat(card.id))) {
      const [card] = [...cards].sort(
        (a, b) => this.boosts[a.id as StatId] - this.boosts[b.id as StatId],
      );
      this.choice = { cards: [card], number };
      return this.take(card);
    }
    this.choice = { cards, number };
    g.log('cards', { number, cards });
  }

  // The critical breach and the Higgs each bring a choice at once, with a pact on it when one
  // is open, so the run's last decisions fall where it is decided.
  stand(): void {
    this.stands++;
    this.open();
  }

  // The orbit falling into danger with mass to shed brings a choice led by Mass Release, at
  // most once every `rescueSeconds`, so a collapse always gets an answer.
  rescue(): void {
    const g = this.game;
    if (!g.danger || !this.recoverable || this.choice || g.time < this.nextRescue) return;
    this.nextRescue = g.time + g.rules.growth.recovery.rescueSeconds;
    this.rescues++;
    this.open();
  }

  private eligible(): UpgradeId[] {
    const max = this.game.rules.growth.maxRank,
      open = this.ownedSkills.length < this.skillSlots,
      skills = skillIds.filter((id) => this.ranks[id] < max && (this.ranks[id] > 0 || open));
    // Crit stops being offered once its chance is capped.
    const cfg = this.game.rules.combat.crit,
      stats = statIds.filter((id) => id !== 'crit' || cfg.perRank * this.boosts.crit < cfg.max);
    return [...skills, ...stats, ...(this.recoverable ? ['recover' as const] : [])];
  }

  // The first offer is skills only; later ones lead with a skill (mass release whenever the
  // orbit is in danger) and carry a stat only when nothing else is left.
  private offer(number: number): UpgradeId[] {
    const { ranks, boosts } = this,
      count = this.game.rules.growth.choiceCount,
      pool = this.cards.shuffle(this.eligible()),
      skills = pool.filter(isSkill);
    if (number === 1) {
      const cards = skills.slice(0, count),
        lead = cards.find((id) => broad.includes(id)) ?? skills.find((id) => broad.includes(id))!;
      if (!cards.includes(lead)) cards[count - 1] = lead;
      return [lead, ...cards.filter((id) => id !== lead)];
    }
    const existing = skills.filter((id) => ranks[id] > 0).sort((a, b) => ranks[a] - ranks[b]),
      fresh = skills.find((id) => ranks[id] === 0),
      skill = this.ownedSkills.length < 2 ? (fresh ?? existing[0]) : (existing[0] ?? fresh),
      stat = statIds.filter((id) => pool.includes(id)).sort((a, b) => boosts[a] - boosts[b])[0];
    const lead = this.game.danger && this.recoverable ? 'recover' : (skill ?? stat);
    const cards: UpgradeId[] = [lead];
    const add = (id: UpgradeId | undefined, stats = false) => {
      if (!id || cards.includes(id) || cards.length >= count || (isStat(id) && !stats)) return;
      cards.push(id);
    };
    // While a slot is open, two new skills are on offer.
    if (this.ownedSkills.length < this.skillSlots && this.ownedSkills.length >= 2)
      skills.filter((id) => ranks[id] === 0).forEach((id) => add(id));
    if (!cards.some((id) => isSkill(id) && ranks[id] > 0)) add(existing[0]);
    pool.forEach((id) => add(id));
    pool.forEach((id) => add(id, true));
    return cards;
  }

  // While a rank-5 skill is unevolved, each offer may carry its evolution at a fixed chance;
  // no run of misses forces one.
  private evolutionOffer(): SkillId | undefined {
    const cfg = this.game.rules,
      ready = this.ownedSkills.filter(
        (id) => this.ranks[id] >= cfg.growth.maxRank && !this.evolved[id],
      );
    if (!ready.length || this.cards.next() >= cfg.growth.evolution.chance) return undefined;
    return ready[Math.floor(this.cards.next() * ready.length)];
  }

  // Each fallen giant brings one pact offer, on the next choice that has room for it.
  // A pact is due once per fallen giant and last stand, while one can still be signed.
  private get pactDue(): boolean {
    const cfg = this.game.rules.growth.pacts;
    return (
      this.pactOffers < this.game.giants.down + this.stands &&
      this.ownedSkills.length >= cfg.minSkills &&
      this.pactCount < cfg.max &&
      pactIds.some((id) => !this.pacts[id])
    );
  }

  private pactOffer(): PactId | undefined {
    if (!this.pactDue) return undefined;
    const open = pactIds.filter((id) => !this.pacts[id]);
    this.pactOffers++;
    return open[Math.floor(this.cards.next() * open.length)];
  }

  // Applies a card that `canUpgrade` accepted, then offers the next unspent level.
  take(card: Card): void {
    const g = this.game,
      id = card.id,
      rate = g.combat.rate;
    if (card.evolve) {
      this.evolved[id as SkillId] = true;
      g.log('evolve', { id: id as SkillId });
    } else if (isPact(id)) {
      this.pacts[id] = true;
      g.combat.pacts.sign(id);
      g.log('pact', { id, mass: g.mass });
    } else if (isSkill(id)) {
      this.rarities[id] ??= card.rarity;
      this.ranks[id]++;
      g.combat.learn(id);
    } else if (isStat(id)) this.boosts[id]++;
    else {
      const removed = g.releaseMass(recoveryMass(card.rarity, g.rules));
      g.log('recover', { removed, mass: g.mass });
    }
    this.refresh();
    if (g.combat.rate !== rate) g.combat.rescale(rate);
    const selection = {
      time: g.time,
      id,
      rank: this.rank(id),
      rarity: card.rarity,
      evolve: !!card.evolve,
    };
    this.selections.push(selection);
    g.log('skill', selection);
    g.addEffect({
      kind: 'upgrade',
      from: id === 'recover' ? CENTER : g.position,
      to: g.position,
      radius: id === 'recover' ? g.core + 14 : id === 'range' ? g.combat.range : 18,
      width: 1,
      life: 0.7,
      source: id,
      rarity: card.rarity,
      anchor: id === 'recover' ? undefined : 'electron',
    });
    this.choice = null;
    this.open();
  }
}
