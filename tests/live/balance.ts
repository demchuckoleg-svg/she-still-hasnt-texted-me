/** Equal AI robots duel with one part changed, to spot parts that win or lose far too often. */
import { FOUNDRY } from '../../src/shared/data/maps';
import { computeStats, MODULE_IDS, starterLoadout, WEAPON_IDS, type Loadout } from '../../src/shared/data/parts';
import { AiPilot } from '../../src/shared/sim/aiPilot';
import { Arena } from '../../src/shared/sim/arena';

const ROUNDS = 60;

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
  console.log(title);
  for (const [name, mine] of Object.entries(builds)) {
    let won = 0;
    let seconds = 0;
    let n = 0;
    for (const [other, theirs] of Object.entries(builds)) {
      if (other === name) continue;
      for (let s = 0; s < ROUNDS; s++, n++) {
        const d = duel(mine, theirs, s * 31 + 7);
        won += d.won;
        seconds += d.seconds;
      }
    }
    console.log(`  ${name.padEnd(10)} ${((won / n) * 100).toFixed(0).padStart(3)}% wins, ${(seconds / n).toFixed(1)} s average duel`);
  }
}

const base = starterLoadout('automaton');
report('Weapons', Object.fromEntries(WEAPON_IDS.map((weapon) => [weapon, { ...base, weapon }])));
report('Abilities', Object.fromEntries(MODULE_IDS.map((id) => [id, { ...base, modules: [{ id, level: 1 }, null] }])));
report('Chassis', Object.fromEntries((['scout', 'automaton', 'boiler'] as const).map((c) => [c, { ...starterLoadout(c), modules: [{ id: 'dash', level: 1 }, null] }])));
