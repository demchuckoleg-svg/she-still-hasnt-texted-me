import {
  COG_IDS, COGS, MAX_LEVEL, MODULE_IDS, MODULES, WEAPON_IDS, WEAPONS,
  type CogId, type Loadout, type ModuleId, type WeaponId,
} from '../data/parts';
import type { Rng } from './rng';

export type Offer =
  | { kind: 'weapon'; id: WeaponId; level: number }
  /** `replaces` is set when both ability slots are taken. */
  | { kind: 'module'; id: ModuleId; level: number; replaces?: ModuleId }
  | { kind: 'cog'; id: CogId; level: number };

export function offerText(o: Offer): { name: string; blurb: string } {
  return o.kind === 'weapon' ? WEAPONS[o.id] : o.kind === 'module' ? MODULES[o.id] : COGS[o.id];
}

/**
 * Three different parts this robot can actually use. The first Workshop always offers a new
 * weapon, Dash and one other ability, so everyone gets the chance to take Dash.
 */
export function rollOffers(l: Loadout, rng: Rng, first: boolean): Offer[] {
  const swaps: Offer[] = WEAPON_IDS.filter((id) => id !== l.weapon).map((id) => ({ kind: 'weapon', id, level: l.weaponLevel }));
  const pool: { o: Offer; w: number }[] = [];
  if (l.weaponLevel < MAX_LEVEL) pool.push({ o: { kind: 'weapon', id: l.weapon, level: l.weaponLevel + 1 }, w: 3 });
  for (const o of swaps) pool.push({ o, w: 0.3 });
  // With both slots full, a new ability takes over the weaker one and keeps its level.
  const [a, b] = l.modules;
  const weaker = a && b ? (a.level <= b.level ? a : b) : null;
  for (const id of MODULE_IDS) {
    const have = l.modules.find((m) => m?.id === id);
    if (have) {
      if (have.level < MAX_LEVEL) pool.push({ o: { kind: 'module', id, level: have.level + 1 }, w: 2.6 });
    } else if (weaker) {
      pool.push({ o: { kind: 'module', id, level: weaker.level, replaces: weaker.id }, w: 0.35 });
    } else {
      pool.push({ o: { kind: 'module', id, level: 1 }, w: 1.1 });
    }
  }
  for (const id of COG_IDS) {
    const have = l.cogs[id] ?? 0;
    if (have < MAX_LEVEL) pool.push({ o: { kind: 'cog', id, level: have + 1 }, w: 0.8 });
  }

  const out: Offer[] = [];
  if (first) {
    const others = MODULE_IDS.filter((id) => id !== 'dash');
    out.push(rng.pick(swaps), { kind: 'module', id: 'dash', level: 1 }, { kind: 'module', id: rng.pick(others), level: 1 });
  }
  const left = pool.filter((p) => !out.some((o) => o.kind === p.o.kind && o.id === p.o.id));
  while (out.length < 3 && left.length) {
    let roll = rng.next() * left.reduce((a, p) => a + p.w, 0);
    let i = 0;
    while (i < left.length - 1 && (roll -= left[i].w) > 0) i++;
    out.push(left.splice(i, 1)[0].o);
  }
  return out;
}

export function applyOffer(l: Loadout, o: Offer): Loadout {
  switch (o.kind) {
    case 'weapon':
      return { ...l, weapon: o.id, weaponLevel: o.level };
    case 'cog':
      return { ...l, cogs: { ...l.cogs, [o.id]: o.level } };
    case 'module': {
      const modules: Loadout['modules'] = [...l.modules];
      const owned = modules.findIndex((m) => m && (m.id === o.id || m.id === o.replaces));
      const slot = owned >= 0 ? owned : modules.findIndex((m) => !m);
      if (slot >= 0) modules[slot] = { id: o.id, level: o.level };
      return { ...l, modules };
    }
  }
}
