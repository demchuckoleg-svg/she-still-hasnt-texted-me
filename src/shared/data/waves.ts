import type { Rng } from '../sim/rng';
import { BOSS_EVERY, BOTS, type BotKind } from './bots';

export type ThemeId = 'mixed' | 'swarm' | 'titans' | 'snipers' | 'bombs' | 'brood' | 'repair' | 'shields' | 'golem' | 'queen';

export interface Theme {
  name: string;
  /** Shown in the hub beforehand, so you can build for it. */
  hint: string;
  /** Share of the wave's strength each kind takes up. */
  mix: Partial<Record<BotKind, number>>;
  boss?: BotKind;
}

export const THEMES: Record<ThemeId, Theme> = {
  mixed: { name: 'Mixed bag', hint: 'A bit of everything', mix: { chaser: 5, gunner: 3, bomber: 2 } },
  swarm: { name: 'Mite swarm', hint: 'Dozens of tiny bots. Hit many at once', mix: { mite: 9, splitter: 1 } },
  titans: { name: 'Heavy metal', hint: 'Few but huge. Bring heavy hits', mix: { brute: 1 } },
  snipers: { name: 'Firing line', hint: 'Long shots from everywhere. Keep moving', mix: { sniper: 6, gunner: 3, bulwark: 2 } },
  bombs: { name: 'Bomb squad', hint: 'They explode. Shoot one near its friends', mix: { bomber: 7, chaser: 2, mite: 1 } },
  brood: { name: 'Nesting season', hint: 'Every big one bursts into mites', mix: { splitter: 7, chaser: 2 } },
  repair: { name: 'Repair crew', hint: 'Menders heal the rest. Kill them first', mix: { mender: 3, chaser: 4, brute: 3 } },
  shields: { name: 'Iron wall', hint: 'Shields block the front. Get around or blow them up', mix: { bulwark: 7, gunner: 3 } },
  golem: { name: 'Furnace Golem', hint: 'Boss! Stay out of the slam', mix: { chaser: 4, gunner: 3, bomber: 2 }, boss: 'golem' },
  queen: { name: 'Brood Engine', hint: 'Boss! It never stops making mites', mix: { chaser: 2, mite: 4 }, boss: 'queen' },
};

const BOSSES: readonly ThemeId[] = ['golem', 'queen'];
const SPECIAL = (Object.keys(THEMES) as ThemeId[]).filter((id) => id !== 'mixed' && !BOSSES.includes(id));

const MAX_OF_A_KIND = 48;

export function isBossWave(wave: number): boolean {
  return wave > 0 && wave % BOSS_EVERY === 0;
}

/** Deals themes from shuffled bags, so all of them come up before any repeats. */
export class WaveDeck {
  private bag: ThemeId[] = [];
  private bosses: ThemeId[] = [];
  private last: ThemeId = 'mixed';

  constructor(private readonly rng: Rng) {}

  private draw(bag: ThemeId[], from: readonly ThemeId[]): ThemeId {
    if (!bag.length) bag.push(...from);
    const choices = bag.length > 1 ? bag.filter((id) => id !== this.last) : bag;
    const id = this.rng.pick(choices);
    bag.splice(bag.indexOf(id), 1);
    return (this.last = id);
  }

  /** Two plain waves to warm up, then two special ones for every plain one. */
  theme(wave: number): ThemeId {
    if (isBossWave(wave)) return this.draw(this.bosses, BOSSES);
    return wave < 3 || wave % 3 === 2 ? 'mixed' : this.draw(this.bag, SPECIAL);
  }
}

/** The exact line-up, in order of arrival. Everyone in the match fights the same one. */
export function lineUp(theme: ThemeId, wave: number, rng: Rng): BotKind[] {
  const { mix, boss } = THEMES[theme];
  const kinds = Object.entries(mix) as [BotKind, number][];
  const total = kinds.reduce((n, [, share]) => n + share, 0);
  const budget = Math.min(32, 5 + wave * 1.8) * (boss ? 0.55 : 1);
  const out: BotKind[] = [];
  for (const [kind, share] of kinds) {
    // The very first wave has no bombs in it.
    if (wave === 1 && kind === 'bomber') continue;
    const n = Math.min(MAX_OF_A_KIND, Math.max(1, Math.round((budget * share) / total / BOTS[kind].cost)));
    for (let i = 0; i < n; i++) out.push(kind);
  }
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return boss ? [boss, ...out] : out;
}
