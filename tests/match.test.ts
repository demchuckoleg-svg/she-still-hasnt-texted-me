import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HUB, type StationKind } from '../src/shared/data/maps';
import { BOTS, isBoss } from '../src/shared/data/bots';
import { COG_IDS, COGS, cogOpen, cogValue, computeStats, MODULE_IDS, starterLoadout, TIERS, tierOf, type ChassisId } from '../src/shared/data/parts';
import { isBossWave, lineUp, THEMES, WaveDeck, type ThemeId } from '../src/shared/data/waves';
import { AiPilot } from '../src/shared/sim/aiPilot';
import { applyOffer, applyUpgrade, OFFERS, rollOffers, rollQuality, upgradeLevel } from '../src/shared/sim/draft';
import { DEFAULT_SETTINGS, Match, modeFor, FIGHT_PAY, PRICES, SKIP_PAY, wavesBeforeFfa, type MatchSettings } from '../src/shared/sim/match';
import { Rng } from '../src/shared/sim/rng';
import { IDLE_INPUT, type InputCmd } from '../src/shared/sim/types';

const CHASSIS: ChassisId[] = ['scout', 'automaton', 'boiler'];

function make(n: number, settings: MatchSettings = DEFAULT_SETTINGS, seed = 5): Match {
  return new Match(Array.from({ length: n }, (_, slot) => ({ slot, name: `P${slot}`, chassis: CHASSIS[slot % 3] })), settings, seed);
}

/** Skips fighting: everyone still up survives the wave and nobody shops. */
function skipTo(m: Match, phase: Match['phase'], limit = 30 * 400): void {
  for (let i = 0; i < limit && m.phase !== phase; i++) {
    if (m.phase === 'wave') for (const p of m.players) if (p.robot) p.robot.hp = p.robot.maxHp;
    m.step(new Map());
  }
  assert.equal(m.phase, phase);
}

/** Puts a player's robot at a stall in the hub. */
function visit(m: Match, slot: number, kind: StationKind): void {
  const at = HUB.stations!.find((s) => s.kind === kind)!;
  Object.assign(m.player(slot)!.robot!, { x: at.x, y: at.y });
}

function kill(m: Match, ...slots: number[]): void {
  for (const s of slots) {
    const p = m.player(s)!;
    p.arena!.damageRobot(p.robot!, 1e6, 0, null, false);
  }
}

test('4 or fewer play free-for-all, 5 or more play for lives', () => {
  assert.deepEqual([1, 2, 4, 5, 8].map(modeFor), ['solo', 'ffa', 'ffa', 'lives', 'lives']);
  assert.deepEqual([0, 3, 4, 7, 8, 20].map((i) => wavesBeforeFfa(i, 0)), [3, 3, 2, 2, 1, 1]);
});

test('three waves come before the first free-for-all', () => {
  const m = make(3);
  skipTo(m, 'ffa');
  assert.equal(m.wave, 3);
  assert.equal(m.duel, null);
});

test('the match ends on exactly the wins needed', () => {
  const m = make(2, { wins: 2, waves: 1 });
  for (let round = 1; round <= 2; round++) {
    skipTo(m, 'ffa');
    for (let i = 0; i < 95; i++) m.step(new Map());
    kill(m, 1);
    m.step(new Map());
    assert.equal(m.player(0)!.wins, round);
    if (round === 1) skipTo(m, 'wave');
  }
  skipTo(m, 'podium');
  assert.equal(m.winner, 0);
});

test('if the last robots fall on the same tick, more damage dealt wins', () => {
  const m = make(3, { wins: 5, waves: 1 });
  skipTo(m, 'ffa');
  for (let i = 0; i < 95; i++) m.step(new Map());
  kill(m, 0);
  m.player(0)!.robot!.damageDealt = 999;
  m.step(new Map());
  m.player(2)!.robot!.damageDealt = 50;
  kill(m, 1, 2);
  m.step(new Map());
  assert.equal(m.result!.winner, 2, 'the earlier loser does not count');
});

test('an idle free-for-all still ends, because of the steam', () => {
  const m = make(4, { wins: 1, waves: 1 });
  skipTo(m, 'ffa');
  skipTo(m, 'podium', 30 * 90);
  assert.ok(m.winner >= 0);
});

test('dying in a wave costs a life only when playing for lives', () => {
  for (const [n, lives] of [[5, 2], [3, 0]] as const) {
    const m = make(n);
    for (let i = 0; i < 70; i++) m.step(new Map());
    kill(m, 1);
    for (let i = 0; i < 30 * 60 && m.phase === 'wave'; i++) {
      for (const p of m.players) if (p.robot?.alive) p.robot.hp = p.robot.maxHp;
      m.step(new Map());
    }
    assert.equal(m.player(1)!.lives, lives);
  }
});

test('duels are shared out fairly and cost the loser one life', () => {
  const m = make(8);
  const seen = new Map<number, number>();
  for (let d = 0; d < 4; d++) {
    skipTo(m, 'duel');
    const { a, b } = m.duel!;
    for (const s of [a, b]) seen.set(s, (seen.get(s) ?? 0) + 1);
    const before = m.player(b)!.lives;
    kill(m, b);
    m.step(new Map());
    assert.equal(m.result!.winner, a);
    assert.equal(m.player(b)!.lives, before - 1);
    skipTo(m, 'wave');
  }
  assert.equal(seen.size, 8, 'all eight fought once before anyone fought twice');
});

test('a duel that runs out of time goes to whoever dealt more damage', () => {
  const m = make(5);
  skipTo(m, 'duel');
  m.player(m.duel!.b)!.robot!.damageDealt = 12;
  const { b } = m.duel!;
  skipTo(m, 'results');
  assert.equal(m.result!.winner, b);
});

test('bets are capped at half, refundable by changing, and pay the announced odds', () => {
  const m = make(5);
  skipTo(m, 'workshop');
  const d = m.duel!;
  const [x, y] = m.players.filter((p) => p.slot !== d.a && p.slot !== d.b);
  x.scrap = y.scrap = 100;
  assert.equal(m.bet(x.slot, d.a, 10), false, 'only at the bookie');
  for (const p of m.players) visit(m, p.slot, 'bookie');
  assert.equal(m.bet(d.a, d.a, 10), false, 'fighters cannot bet');
  assert.equal(m.bet(x.slot, d.a, 51), false);
  assert.equal(m.bet(x.slot, d.a, -5), false);
  assert.equal(m.bet(x.slot, x.slot, 5), false);
  assert.ok(m.bet(x.slot, d.b, 50) && m.bet(x.slot, d.a, 40));
  assert.equal(x.scrap, 60);
  assert.ok(m.bet(y.slot, d.b, 50));
  skipTo(m, 'duel');
  kill(m, d.b);
  m.step(new Map());
  assert.equal(x.scrap, 60 + Math.round(40 * d.oddsA));
  assert.equal(y.scrap, 50);
  assert.equal(m.result!.jackpot, false);
});

test('winning when every bet was against you is a jackpot', () => {
  const m = make(5);
  skipTo(m, 'workshop');
  const d = m.duel!;
  const x = m.players.find((p) => p.slot !== d.a && p.slot !== d.b)!;
  x.scrap = 50;
  visit(m, x.slot, 'bookie');
  m.bet(x.slot, d.b, 25);
  skipTo(m, 'duel');
  kill(m, d.b);
  m.step(new Map());
  assert.equal(m.result!.jackpot, true);
});

test('only one extra life can be bought', () => {
  const m = make(5);
  skipTo(m, 'workshop');
  const p = m.player(0)!;
  p.scrap = PRICES.extraLife * 3;
  assert.equal(m.buyLife(0), false, 'only at the stall');
  visit(m, 0, 'forge');
  assert.ok(m.buyLife(0));
  assert.equal(m.buyLife(0), false);
  assert.equal(p.lives, 4);
});

test('running out of time picks a part for you', () => {
  const m = make(2);
  skipTo(m, 'workshop');
  while (m.phase === 'workshop') m.step(new Map());
  const l = m.player(0)!.loadout;
  assert.equal(l.weapon, 'rivet', 'never swaps out something you chose');
  assert.ok(l.modules[0] || Object.keys(l.cogs).length || l.weaponLevel > 1);
});

test('leaving mid-duel or mid-workshop never leaves the match stuck', () => {
  const m = make(5);
  skipTo(m, 'workshop');
  const gone = m.duel!.a;
  const bettor = m.players.find((p) => p.slot !== m.duel!.a && p.slot !== m.duel!.b)!;
  bettor.scrap = 20;
  visit(m, bettor.slot, 'bookie');
  m.bet(bettor.slot, gone, 10);
  m.drop(gone);
  assert.ok(m.duel!.a !== gone && m.duel!.b !== gone);
  assert.equal(bettor.scrap, 20, 'bet refunded');
  skipTo(m, 'duel');
  const quitter = m.duel!.b;
  m.drop(quitter);
  m.step(new Map());
  assert.equal(m.result!.winner, m.duel!.a);
  for (const p of m.players.filter((o) => !o.out).slice(1)) m.drop(p.slot);
  skipTo(m, 'podium');
  assert.equal(m.players.find((p) => !p.out)!.slot, m.winner);
});

test('the boss waits for wave 10, and failing to kill it in time costs a life', () => {
  assert.deepEqual([1, 4, 9, 10, 11, 20].map(isBossWave), [false, false, false, true, false, true]);
  const m = make(5);
  while (m.wave < 10) {
    skipTo(m, 'workshop');
    for (const p of m.players) Object.assign(p, { lives: 3 });
    skipTo(m, 'wave');
  }
  for (const p of m.players) Object.assign(p, { lives: 3, bonusPicks: 0 });
  const [slayer, loser] = m.players;
  for (let i = 0; m.phase === 'wave'; i++) {
    for (const p of m.players) p.robot!.hp = p.robot!.maxHp;
    if (i === 200) {
      assert.ok(m.players.every((p) => p.arena!.bots.some((b) => isBoss(b.kind))));
      slayer.arena!.damageBot(slayer.arena!.bots.find((b) => isBoss(b.kind))!, 1e6, 0, slayer.robot);
    }
    m.step(new Map());
  }
  assert.equal(slayer.lives, 3);
  assert.equal(loser.lives, 2);
  assert.equal(slayer.picksLeft, 2, 'the kill earns an extra part');
});

test('the first Workshop offers Dash, and abilities never exceed two', () => {
  const rng = new Rng(8);
  for (let run = 0; run < 40; run++) {
    let l = starterLoadout('scout');
    const first = rollOffers(l, rng, true);
    assert.ok(first.length === OFFERS && first.some((o) => o.id === 'dash') && first.some((o) => o.kind === 'weapon'));
    for (let i = 0; i < 40; i++) {
      const offers = rollOffers(l, rng, i === 0);
      assert.equal(new Set(offers.map((o) => o.kind + o.id)).size, offers.length);
      if (!offers.length) break;
      const o = rng.pick(offers);
      l = applyOffer(l, o);
      assert.equal(l.modules.length, 2);
      if (o.kind === 'module') assert.ok(l.modules.some((m) => m?.id === o.id && m.level === o.level));
      if (l.modules[0] && l.modules[1]) assert.notEqual(l.modules[0].id, l.modules[1].id);
    }
  }
});

for (const [n, settings] of [[1, DEFAULT_SETTINGS], [4, { wins: 3, waves: 0 }], [6, DEFAULT_SETTINGS], [8, DEFAULT_SETTINGS]] as const) {
  test(`AI players finish a whole ${n}-player match`, () => {
    const m = make(n, settings, 40 + n);
    const pilots = m.players.map((p) => new AiPilot(p.slot + 1));
    let ticks = 0;
    for (; m.phase !== 'podium' && ticks < 30 * 60 * 90; ticks++) {
      const inputs = new Map<number, InputCmd>();
      m.players.forEach((p, i) => inputs.set(p.slot, p.arena && p.robot?.alive ? pilots[i].think(p.arena, p.robot) : IDLE_INPUT));
      if (m.phase === 'workshop' || m.phase === 'wave') for (const p of m.players) if (p.picksLeft) m.pick(p.slot, ticks % 3);
      m.step(inputs);
      for (const p of m.players) if (p.arena) p.arena.events.length = 0;
    }
    assert.equal(m.phase, 'podium');
    console.log(`  ${n} players: ${m.mode}, ${m.wave} waves, ${m.round} fights, ${(ticks / 1800).toFixed(1)} min`);
  });
}

test('whoever clears their wave first gets to the hub first, and nobody can be hurt there', () => {
  const m = make(3);
  for (let i = 0; i < 30 * 20 && !m.player(0)!.inHub; i++) {
    const [quick, ...slow] = m.players;
    for (const p of slow) p.robot!.hp = p.robot!.maxHp;
    for (const b of [...quick.arena!.bots]) if (b.state !== 'spawn') quick.arena!.damageBot(b, 1e6, 0, quick.robot);
    m.step(new Map());
  }
  const [p, other] = m.players;
  assert.ok(p.inHub && !other.inHub && m.phase === 'wave');
  assert.ok(p.picksLeft > 0 && p.scrap > 0, 'paid and shopping already');
  p.arena!.damageRobot(p.robot!, 999, 0, null);
  assert.equal(p.robot!.hp, p.robot!.maxHp);
  p.scrap = 100;
  assert.ok(m.pick(0, 0));
  visit(m, 0, 'parts');
  assert.ok(m.buyPart(0));
});

test('everyone on the gate starts the next round early', () => {
  const m = make(2);
  skipTo(m, 'workshop');
  for (const p of m.players) {
    m.pick(p.slot, 0);
    visit(m, p.slot, 'gate');
  }
  let ticks = 0;
  for (; m.phase === 'workshop'; ticks++) m.step(new Map());
  assert.ok(ticks < 30 * 4, `took ${ticks} ticks`);
});

test('each extra part costs more than the last, for the whole match', () => {
  const m = make(2);
  skipTo(m, 'workshop');
  const p = m.player(0)!;
  p.scrap = 5000;
  m.pick(0, 0);
  p.loadout.cogs = {};
  const paid: number[] = [];
  for (let i = 0; i < 4; i++) {
    visit(m, 0, 'parts');
    const before = p.scrap;
    assert.ok(m.buyPart(0));
    paid.push(before - p.scrap);
    m.pick(0, 0);
    p.loadout.cogs = {};
  }
  assert.deepEqual(paid, [60, 95, 155, 245]);
});

test('the green stall upgrades what you wear in every mode, for more each level', () => {
  for (const n of [2, 5]) {
    const m = make(n);
    skipTo(m, 'workshop');
    const p = m.player(0)!;
    p.scrap = 5000;
    p.loadout = { ...starterLoadout('scout'), modules: [{ id: 'dash', level: 1 }, null] };
    visit(m, 0, 'forge');
    assert.equal(m.upgrade(0, 'weapon'), false, 'choose your part first');
    p.picksLeft = 0;
    assert.equal(m.upgrade(0, 1), false, 'nothing in that slot');
    const damage = p.robot!.stats.damage;
    const paid: number[] = [];
    for (let i = 0; i < 6; i++) {
      const before = p.scrap;
      assert.ok(m.upgrade(0, 'weapon'));
      paid.push(before - p.scrap);
    }
    assert.deepEqual(paid, [60, 90, 135, 205, 305, 455]);
    assert.equal(p.loadout.weaponLevel, 7, 'there is no top level');
    assert.ok(p.robot!.stats.damage > damage, 'the robot in the hub wears it at once');
    assert.ok(m.upgrade(0, 0));
    visit(m, 0, 'parts');
    assert.equal(m.upgrade(0, 0), false, 'only at the stall');
    p.scrap = 10;
    visit(m, 0, 'forge');
    assert.equal(m.upgrade(0, 0), false, 'not for free');
  }
});

test('part strength is rolled within its tier, and decides what the part does', () => {
  const rng = new Rng(3);
  const seen = new Set<number>();
  for (let i = 0; i < 2000; i++) {
    const q = rollQuality(rng);
    const t = TIERS[tierOf(q)];
    assert.ok(q >= t.min && q <= t.max, `${q} is not ${t.name}`);
    seen.add(tierOf(q));
  }
  assert.equal(seen.size, TIERS.length);
  const base = starterLoadout('automaton');
  const hp = (q: number) => computeStats(applyOffer(base, { kind: 'cog', id: 'plating', level: 1, q })).maxHp;
  assert.ok(hp(2) > hp(1) && hp(1) > hp(0.75) && hp(0.75) > computeStats(base).maxHp);
  const hit = (q: number) => computeStats(applyOffer(base, { kind: 'weapon', id: 'rivet', level: 2, q })).damage;
  assert.ok(hit(1.5) > hit(0.8));
});

test('offers respect every limit, and swapping keeps your upgrades', () => {
  const rng = new Rng(21);
  for (let run = 0; run < 60; run++) {
    let l = starterLoadout('boiler');
    for (let i = 0; i < 120; i++) {
      const offers = rollOffers(l, rng, i === 0);
      if (!offers.length) break;
      l = applyOffer(l, rng.pick(offers));
      for (const id of COG_IDS) if (COGS[id].max) assert.ok((l.cogs[id]?.length ?? 0) <= COGS[id].max!);
      const s = computeStats(l);
      for (const v of Object.values(s)) if (typeof v === 'number') assert.ok(Number.isFinite(v) && v >= 0);
      assert.ok(s.armor >= 0.7 && s.barbs <= 0.3 && s.lifesteal <= 0.09);
      for (const m of s.modules) if (m?.id === 'overclock') assert.ok(m.power < m.cooldown, 'never always on');
    }
  }
  const strong = applyUpgrade(applyUpgrade(starterLoadout('scout'), 'weapon'), 'weapon');
  const swapped = applyOffer(strong, { kind: 'weapon', id: 'lance', level: 3, q: 0.8 });
  assert.equal(swapped.weaponBonus, strong.weaponBonus);
  assert.equal(upgradeLevel(swapped, 0), null);
  assert.ok(MODULE_IDS.length >= 19);
});

test('themed waves differ in size, not in strength, and none repeats until all were seen', () => {
  const line = (t: ThemeId, wave: number) => lineUp(t, wave, new Rng(1));
  assert.ok(line('swarm', 6).length >= 4 * line('titans', 6).length);
  assert.ok(line('titans', 6).every((k) => BOTS[k].hp > 4 * BOTS.chaser.hp));
  assert.ok(line('swarm', 6).filter((k) => BOTS[k].hp <= 10).length > 20);
  for (const t of Object.keys(THEMES) as ThemeId[]) {
    const cost = line(t, 8).reduce((n, k) => n + BOTS[k].cost, 0);
    const low = THEMES[t].boss ? 8 : 15;
    assert.ok(cost > low && cost < 25, `${t} is worth ${cost}`);
  }
  assert.ok(!line('mixed', 1).includes('bomber'));
  const deck = new WaveDeck(new Rng(4));
  const special: ThemeId[] = [];
  for (let w = 1; special.length < 7; w++) {
    const t = deck.theme(w);
    assert.equal(!!THEMES[t].boss, isBossWave(w));
    if (w < 3) assert.equal(t, 'mixed');
    if (t !== 'mixed' && !isBossWave(w)) special.push(t);
  }
  assert.equal(new Set(special).size, 7);
});

test('the wave that was announced is the wave that comes, the same for everyone', () => {
  const m = make(3);
  for (let i = 0; i < 4; i++) {
    const { nextTheme } = m;
    skipTo(m, 'workshop');
    skipTo(m, 'wave');
    if (m.wave === i + 2) assert.equal(m.theme, nextTheme);
    assert.equal(new Set(m.players.map((p) => m.botsLeft(p.arena!))).size, 1);
  }
});

test('gear gives less with every copy and never passes its limit', () => {
  for (const id of COG_IDS) {
    const { limit } = COGS[id];
    if (!limit) continue;
    let l = starterLoadout('scout');
    let last = Infinity;
    for (let n = 0; n < 40; n++) {
      const before = cogValue(l, id);
      l = applyOffer(l, { kind: 'cog', id, level: n + 1, q: 1 });
      const gain = cogValue(l, id) - before;
      assert.ok(gain < last && cogValue(l, id) <= limit, id);
      last = gain;
    }
    assert.equal(cogOpen(l, id), false, `${id} stops being offered`);
  }
});

test('a pick can be skipped for a little scrap', () => {
  const m = make(2);
  skipTo(m, 'workshop');
  const p = m.player(0)!;
  const before = JSON.stringify(p.loadout);
  const { scrap } = p;
  assert.ok(m.skip(0));
  assert.equal(JSON.stringify(p.loadout), before);
  assert.equal(p.scrap, scrap + SKIP_PAY);
  assert.equal(m.skip(0), false, 'only once');
});

test('running out of time never replaces an ability', () => {
  for (let seed = 1; seed < 25; seed++) {
    const m = make(2, DEFAULT_SETTINGS, seed);
    skipTo(m, 'workshop');
    const p = m.player(0)!;
    p.loadout.modules = [{ id: 'rockets', level: 1 }, { id: 'mine', level: 1 }];
    p.offers = rollOffers(p.loadout, new Rng(seed), false);
    while (m.phase === 'workshop') m.step(new Map());
    assert.deepEqual(p.loadout.modules.map((x) => x?.id), ['rockets', 'mine']);
  }
});

test('fights pay everyone in them, winners more, and later fights more', () => {
  const m = make(2, { wins: 5, waves: 1 });
  let last = 0;
  for (let round = 0; round < 3; round++) {
    skipTo(m, 'ffa');
    const [a, b] = m.players.map((p) => p.scrap);
    for (let i = 0; i < 95; i++) m.step(new Map());
    kill(m, 1);
    m.step(new Map());
    const won = m.player(0)!.scrap - a;
    assert.ok(won >= FIGHT_PAY.win && won > m.player(1)!.scrap - b && m.player(1)!.scrap > b && won > last);
    assert.equal(m.result!.pay.find((p) => p.slot === 0)!.amount, won);
    last = won;
    if (round < 2) skipTo(m, 'wave');
  }
});

test('robots get tougher every wave', () => {
  const l = starterLoadout('automaton');
  assert.ok(computeStats(l, 10).maxHp > computeStats(l, 5).maxHp && computeStats(l, 5).maxHp > computeStats(l).maxHp);
  const m = make(2);
  skipTo(m, 'workshop');
  skipTo(m, 'wave');
  assert.equal(m.player(0)!.robot!.maxHp, computeStats(m.player(0)!.loadout, 2).maxHp);
});
