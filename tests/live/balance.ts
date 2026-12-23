/** Equal AI robots duel with one part changed, to spot parts that win or lose far too often. */
import { FOUNDRY } from '../../src/shared/data/maps';
import { computeStats, MODULE_IDS, starterLoadout, WEAPON_IDS, type Loadout } from '../../src/shared/data/parts';
import { THEMES, type ThemeId } from '../../src/shared/data/waves';
import { AiPilot } from '../../src/shared/sim/aiPilot';
import { Arena } from '../../src/shared/sim/arena';
import { DEFAULT_SETTINGS, Match } from '../../src/shared/sim/match';
import { IDLE_INPUT } from '../../src/shared/sim/types';

/** `npm run sim:balance -- Weapons` runs one table. */
const only = process.argv[2];
const ROUNDS = 40;

function duel(a: Loadout, b: Loadout, seed: number): { won: number; seconds: number } {
  const arena = new Arena(FOUNDRY, seed);
  const flip = seed % 2;
  const robots = [a, b].map((l, i) => arena.addRobot(i, computeStats(l), ...FOUNDRY.starts[i ^ flip]));
  const pilots = robots.map((_, i) => new AiPilot(seed * 2 + i));
  let t = 0;
  for (; t < 25 * 30 && robots.every((r) => r.alive); t++) {
    arena.step(new Map(robots.map((r, i) => [r.id, pilots[i].think(arena, r)])));
    arena.events.length = 0;
  }
  const [x, y] = robots;
  const won = x.alive !== y.alive ? Number(x.alive) : x.damageDealt === y.damageDealt ? 0.5 : Number(x.damageDealt > y.damageDealt);
  return { won, seconds: t / 30 };
}

function report(title: string, builds: Record<string, Loadout>): void {
  if (only && only !== title) return;
  console.log(title);
  const names = Object.keys(builds);
  const totals = names.map(() => ({ won: 0, seconds: 0 }));
  names.forEach((a, i) => names.slice(i + 1).forEach((b, k) => {
    for (let s = 0; s < ROUNDS; s++) {
      const d = duel(builds[a], builds[b], s * 31 + 7);
      totals[i].won += d.won;
      totals[i + 1 + k].won += 1 - d.won;
      totals[i].seconds += d.seconds;
      totals[i + 1 + k].seconds += d.seconds;
    }
  }));
  const n = (names.length - 1) * ROUNDS;
  names.forEach((name, i) => console.log(`  ${name.padEnd(10)} ${((totals[i].won / n) * 100).toFixed(0).padStart(3)}% wins, ${(totals[i].seconds / n).toFixed(1)} s average duel`));
}

const base = starterLoadout('automaton');
report('Weapons', Object.fromEntries(WEAPON_IDS.map((weapon) => [weapon, { ...base, weapon }])));
report('Abilities', Object.fromEntries(MODULE_IDS.map((id) => [id, { ...base, modules: [{ id, level: 1 }, null] }])));
report('Chassis', Object.fromEntries((['scout', 'automaton', 'boiler'] as const).map((c) => [c, { ...starterLoadout(c), modules: [{ id: 'dash', level: 1 }, null] }])));

/** One AI robot alone against each themed wave: how much of the wave it destroys, and how often it lives. */
function waves(wave: number, tries: number): void {
  if (only && only !== 'Waves') return;
  const themes = Object.keys(THEMES) as ThemeId[];
  console.log(`Wave ${wave}: destroyed / survived, in percent`);
  console.log(`  ${''.padEnd(8)}${themes.map((t) => t.padStart(9)).join('')}`);
  for (const weapon of WEAPON_IDS) {
    const row = themes.map((theme) => {
      let destroyed = 0;
      let alive = 0;
      for (let s = 0; s < tries; s++) {
        const m = new Match([{ slot: 0, name: 'A', chassis: 'automaton' }], DEFAULT_SETTINGS, s * 17 + 3);
        const p = m.players[0];
        const level = Math.min(4, 1 + Math.floor(wave / 2));
        p.loadout = {
          ...base, weapon, weaponLevel: level, weaponBonus: 0.22 * (level - 1),
          modules: [{ id: 'dash', level: 1 }, { id: 'shield', level: 1 }], cogs: { plating: [1, 1], loader: [1], heavy: [1] },
        };
        Object.assign(m, { wave: wave - 1, nextTheme: theme });
        (m as unknown as { startWave(): void }).startWave();
        const arena = p.arena!;
        const robot = p.robot!;
        const size = m.botsLeft(arena);
        const pilot = new AiPilot(s + 1);
        while (p.arena === arena && m.phase === 'wave') {
          const left = m.botsLeft(arena);
          m.step(new Map([[0, robot.alive ? pilot.think(arena, robot) : IDLE_INPUT]]));
          arena.events.length = 0;
          if (p.arena !== arena || m.phase !== 'wave') destroyed += 1 - Math.min(1, left / size);
        }
        alive += Number(robot.alive);
      }
      return `${Math.round((destroyed / tries) * 100)}/${Math.round((alive / tries) * 100)}`.padStart(9);
    });
    console.log(`  ${weapon.padEnd(8)}${row.join('')}`);
  }
}

for (const wave of [3, 6, 10]) waves(wave, 12);
