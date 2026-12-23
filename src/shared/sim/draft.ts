import {
  CHARGE_EVERY, COG_IDS, cogOpen, COGS, cogValue, comboWith, MODULE_GAIN, MODULE_IDS, MODULES, TIERS, WEAPON_GAIN, WEAPON_IDS, WEAPONS,
  type CogId, type Loadout, type ModuleId, type WeaponId,
} from '../data/parts';
import type { Rng } from './rng';

/** `q` is how strong this copy rolled; 1 is average. */
export type Offer =
  | { kind: 'weapon'; id: WeaponId; level: number; q: number }
  /** `replaces` is set when both ability slots are taken. */
  | { kind: 'module'; id: ModuleId; level: number; q: number; replaces?: ModuleId }
  | { kind: 'cog'; id: CogId; level: number; q: number };

type Unrolled = Offer extends infer O ? (O extends Offer ? Omit<O, 'q'> : never) : never;

export function rollQuality(rng: Rng): number {
  let roll = rng.next() * TIERS.reduce((n, t) => n + t.weight, 0);
  const tier = TIERS.find((t) => (roll -= t.weight) < 0) ?? TIERS[0];
  return Math.round(rng.range(tier.min, tier.max) * 100) / 100;
}

/** Strength a part gains from this offer, 0.2 = +20%. A brand new part only gets a little from its quality. */
export function offerGain(l: Loadout, o: Offer): number {
  if (o.kind === 'cog') return 0;
  const owned = o.kind === 'weapon' ? o.id === l.weapon : l.modules.some((m) => m?.id === o.id);
  if (!owned) return Math.max(0, 0.18 * (o.q - 0.8));
  return (o.kind === 'weapon' ? WEAPON_GAIN : MODULE_GAIN) * o.q;
}

export interface OfferText {
  name: string;
  tag: string;
  /** What it does. */
  blurb: string;
  /** The numbers this copy rolled. */
  detail: string;
}

export function weaponMilestone(level: number): string {
  return level === 3 ? ', plus a weapon bonus' : level % CHARGE_EVERY === 0 ? ', plus 1 charge' : '';
}

/** The first number in a gear description, which is always its strength. */
const figure = (text: string) => text.match(/[\d.]+%?/)?.[0] ?? '';

export const OFFERS = 6;

export function offerText(l: Loadout, o: Offer): OfferText {
  const gain = Math.round(offerGain(l, o) * 100);
  if (o.kind === 'cog') {
    const def = COGS[o.id];
    const have = l.cogs[o.id]?.length ?? 0;
    const now = cogValue(l, o.id);
    const then = cogValue(applyOffer(l, o), o.id);
    const total = def.fixed ? `You have ${have} of ${def.max}` : `Total ${figure(def.text(now))} to ${figure(def.text(then))}, limit ${figure(def.text(def.limit!))}`;
    return { name: def.name, tag: 'Gear', blurb: def.text(then - now), detail: have ? total : def.fixed ? '' : `Limit ${figure(def.text(def.limit!))}` };
  }
  if (o.kind === 'weapon') {
    const def = WEAPONS[o.id];
    if (o.id === l.weapon) {
      return { name: def.name, tag: 'Weapon upgrade', blurb: `+${gain}% damage${weaponMilestone(o.level)}`, detail: `Level ${l.weaponLevel} to ${o.level}` };
    }
    const hits = def.pellets > 1 ? `${def.pellets} x ${def.damage}` : String(def.damage);
    return {
      name: def.name, tag: `Replaces ${WEAPONS[l.weapon].name}`, blurb: def.blurb,
      detail: `${hits} damage, ${def.charges} ${def.charges > 1 ? 'charges' : 'charge'}${gain ? `, +${gain}% quality` : ''}`,
    };
  }
  const def = MODULES[o.id];
  const owned = l.modules.find((m) => m?.id === o.id);
  if (owned) return { name: def.name, tag: 'Ability upgrade', blurb: `+${gain}% stronger, recharges faster`, detail: `Level ${owned.level} to ${o.level}` };
  return {
    name: def.name, tag: o.replaces ? `Replaces ${MODULES[o.replaces].name}` : 'New ability', blurb: def.blurb,
    detail: `${def.cooldown} s recharge${gain ? `, +${gain}% quality` : ''}`,
  };
}

/**
 * Six different parts this robot can actually use. The first pick always offers a new
 * weapon, Dash and one other ability, so everyone gets the chance to take Dash.
 */
export function rollOffers(l: Loadout, rng: Rng, first: boolean): Offer[] {
  const pool: { o: Unrolled; w: number }[] = [];
  // Each group shares its weight, so adding more parts to the game never crowds out upgrades.
  const add = (weight: number, group: Unrolled[]) => {
    // Parts that work well with your build turn up more often.
    for (const o of group) pool.push({ o, w: (weight / group.length) * (comboWith(l, o.id) ? 2.5 : 1) });
  };
  const swaps: Unrolled[] = WEAPON_IDS.filter((id) => id !== l.weapon).map((id) => ({ kind: 'weapon', id, level: l.weaponLevel }));
  add(1.8, swaps);
  add(3, [{ kind: 'weapon', id: l.weapon, level: l.weaponLevel + 1 }]);
  for (const m of l.modules) if (m) add(2.4, [{ kind: 'module', id: m.id, level: m.level + 1 }]);
  // With both slots full, a new ability takes over the weaker one and keeps its level.
  const [a, b] = l.modules;
  const weaker = a && b ? (a.level <= b.level ? a : b) : null;
  const fresh = MODULE_IDS.filter((id) => !l.modules.some((m) => m?.id === id));
  add(weaker ? 2.4 : 7, fresh.map((id): Unrolled => (weaker ? { kind: 'module', id, level: weaker.level, replaces: weaker.id } : { kind: 'module', id, level: 1 })));
  add(9, COG_IDS.filter((id) => cogOpen(l, id)).map((id) => ({ kind: 'cog', id, level: (l.cogs[id]?.length ?? 0) + 1 })));

  const out: Unrolled[] = [];
  if (first) {
    const others = MODULE_IDS.filter((id) => id !== 'dash');
    out.push(rng.pick(swaps), { kind: 'module', id: 'dash', level: 1 }, { kind: 'module', id: rng.pick(others), level: 1 });
  }
  const left = pool.filter((p) => !out.some((o) => o.kind === p.o.kind && o.id === p.o.id));
  while (out.length < OFFERS && left.length) {
    let roll = rng.next() * left.reduce((n, p) => n + p.w, 0);
    let i = 0;
    while (i < left.length - 1 && (roll -= left[i].w) > 0) i++;
    out.push(left.splice(i, 1)[0].o);
  }
  return out.map((o) => ({ ...o, q: o.kind === 'cog' && COGS[o.id].fixed ? 1 : rollQuality(rng) }) as Offer);
}

export function applyOffer(l: Loadout, o: Offer): Loadout {
  const gain = offerGain(l, o);
  switch (o.kind) {
    case 'weapon':
      return { ...l, weapon: o.id, weaponLevel: o.level, weaponBonus: l.weaponBonus + gain };
    case 'cog':
      return { ...l, cogs: { ...l.cogs, [o.id]: [...(l.cogs[o.id] ?? []), o.q] } };
    case 'module': {
      const modules: Loadout['modules'] = [...l.modules];
      const owned = modules.findIndex((m) => m && (m.id === o.id || m.id === o.replaces));
      const slot = owned >= 0 ? owned : modules.findIndex((m) => !m);
      if (slot >= 0) modules[slot] = { id: o.id, level: o.level, bonus: (modules[slot]?.bonus ?? 0) + gain };
      return { ...l, modules };
    }
  }
}

/** What the stall can improve: your weapon, or the ability in slot 0 or 1. */
export type UpgradeTarget = 'weapon' | 0 | 1;
export const UPGRADE_TARGETS: readonly UpgradeTarget[] = ['weapon', 0, 1];

export function upgradeLevel(l: Loadout, t: UpgradeTarget): number | null {
  const level = t === 'weapon' ? l.weaponLevel : l.modules[t]?.level;
  return level ?? null;
}

/** One level of exactly average strength: dependable, where a picked part is luck. */
export function applyUpgrade(l: Loadout, t: UpgradeTarget): Loadout {
  const level = upgradeLevel(l, t);
  if (level === null) return l;
  if (t === 'weapon') return applyOffer(l, { kind: 'weapon', id: l.weapon, level: level + 1, q: 1 });
  return applyOffer(l, { kind: 'module', id: l.modules[t]!.id, level: level + 1, q: 1 });
}
