import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FOUNDRY } from '../src/shared/data/maps';
import { computeStats, MODULE_IDS, starterLoadout, WEAPONS, type ChassisId, type Loadout } from '../src/shared/data/parts';
import { Arena, PVP_DAMAGE } from '../src/shared/sim/arena';
import { insideBlock } from '../src/shared/sim/geometry';
import { Rng } from '../src/shared/sim/rng';
import { IDLE_INPUT, type InputCmd } from '../src/shared/sim/types';

function spawn(a: Arena, chassis: ChassisId, slot: number, x: number, y: number, extra: Partial<Loadout> = {}) {
  return a.addRobot(slot, computeStats({ ...starterLoadout(chassis), ...extra }), x, y);
}

const cmd = (over: Partial<InputCmd>): InputCmd => ({ ...IDLE_INPUT, ...over });

function playout(seed: number): string {
  const a = new Arena(FOUNDRY, seed);
  const r = spawn(a, 'automaton', 1, 15, 11);
  const rng = new Rng(seed);
  for (let i = 0; i < 900; i++) {
    if (i % 45 === 0) {
      const p = a.findSpawnPoint(6);
      a.spawnBot(i % 90 ? 'gunner' : 'chaser', p.x, p.y);
    }
    const input = cmd({ moveX: rng.range(-1, 1), moveY: rng.range(-1, 1), aim: rng.range(-3, 3), fire: true, modA: true });
    a.step(new Map([[r.id, input]]));
    for (const e of [...a.robots, ...a.bots]) {
      assert.ok(Number.isFinite(e.x) && Number.isFinite(e.y));
      assert.ok(!FOUNDRY.blocks.some((b) => insideBlock(b, e.x, e.y)), 'nothing ends a tick inside a block');
      assert.ok(e.x > 0 && e.y > 0 && e.x < FOUNDRY.width && e.y < FOUNDRY.height);
    }
  }
  return JSON.stringify([a.robots, a.bots, a.projectiles]);
}

test('same seed and inputs give the same fight', () => {
  assert.equal(playout(7), playout(7));
  assert.notEqual(playout(7), playout(8));
});

test('the weapon spends charges, then refills one at a time', () => {
  const a = new Arena(FOUNDRY, 1);
  const r = spawn(a, 'automaton', 1, 15, 11);
  const fire = new Map([[r.id, cmd({ fire: true })]]);
  let shots = 0;
  for (let i = 0; i < 30; i++) a.step(fire);
  shots = a.events.filter((e) => e.type === 'shot').length;
  assert.equal(shots, WEAPONS.rivet.charges);
  for (let i = 0; i < 30 * WEAPONS.rivet.reload * WEAPONS.rivet.charges + 5; i++) a.step(new Map());
  assert.equal(r.charges, WEAPONS.rivet.charges);
});

test('robots on different teams can hurt each other, teammates cannot', () => {
  for (const [team, hurt] of [[2, true], [1, false]] as const) {
    const a = new Arena(FOUNDRY, 1);
    const shooter = spawn(a, 'automaton', 1, 13, 13);
    const target = spawn(a, 'automaton', team, 16, 13);
    for (let i = 0; i < 20; i++) a.step(new Map([[shooter.id, cmd({ fire: true })]]));
    assert.equal(target.hp < target.maxHp, hurt);
  }
});

test('blocks stop shots', () => {
  const a = new Arena(FOUNDRY, 1);
  const shooter = spawn(a, 'automaton', 1, 5, 6);
  const target = spawn(a, 'automaton', 2, 9, 6);
  for (let i = 0; i < 40; i++) a.step(new Map([[shooter.id, cmd({ fire: true })]]));
  assert.equal(target.hp, target.maxHp);
});

test('a bot walks around a block to reach its target', () => {
  const a = new Arena(FOUNDRY, 1);
  const r = spawn(a, 'boiler', 1, 15, 2.5);
  a.spawnBot('chaser', 15, 7);
  for (let i = 0; i < 30 * 8; i++) a.step(new Map());
  assert.ok(r.hp < r.maxHp, 'the chaser should have reached and hit the robot');
});

test('a dash dodges damage and goes on cooldown', () => {
  const a = new Arena(FOUNDRY, 1);
  const r = spawn(a, 'automaton', 1, 13, 13, { modules: [{ id: 'dash', level: 1 }, null] });
  a.step(new Map([[r.id, cmd({ modA: true, moveX: 1 })]]));
  a.damageRobot(r, 50, 0, null);
  assert.equal(r.hp, r.maxHp);
  assert.ok(r.cdA > 0);
});

const duel = (extra: Partial<Loadout>, x2: number) => {
  const a = new Arena(FOUNDRY, 1);
  return { a, me: spawn(a, 'automaton', 1, 12, 14, extra), foe: spawn(a, 'automaton', 2, x2, 14) };
};

test('the shield soaks damage, then health takes the rest', () => {
  const { a, me, foe } = duel({ modules: [{ id: 'shield', level: 1 }, null] }, 20);
  a.step(new Map([[me.id, cmd({ modA: true })]]));
  const soak = me.shield;
  assert.ok(soak > 10);
  a.damageRobot(me, (soak + 10) / PVP_DAMAGE, 0, foe);
  assert.ok(Math.abs(me.maxHp - me.hp - 10) < 0.01);
  assert.ok(me.cdA > 9, 'on cooldown');
});

test('the hook drags its target close', () => {
  const { a, me, foe } = duel({ modules: [{ id: 'hook', level: 1 }, null] }, 18);
  a.step(new Map([[me.id, cmd({ modA: true })]]));
  for (let i = 0; i < 40; i++) a.step(new Map());
  const gap = foe.x - me.x;
  assert.ok(gap > 1 && gap < 3, `gap ${gap}`);
});

test('the shockwave shoves and hurts only what is near', () => {
  const near = duel({ modules: [null, { id: 'tesla', level: 1 }] }, 14);
  near.a.step(new Map([[near.me.id, cmd({ modB: true })]]));
  for (let i = 0; i < 20; i++) near.a.step(new Map());
  assert.ok(near.foe.hp < near.foe.maxHp && near.foe.x > 15);
  const far = duel({ modules: [null, { id: 'tesla', level: 1 }] }, 18);
  far.a.step(new Map([[far.me.id, cmd({ modB: true })]]));
  assert.equal(far.foe.hp, far.foe.maxHp);
});

test('a turret shoots enemies, never its owner, then expires', () => {
  const { a, me, foe } = duel({ modules: [{ id: 'turret', level: 1 }, null] }, 17);
  a.step(new Map([[me.id, cmd({ modA: true })]]));
  assert.equal(a.turrets.length, 1);
  for (let i = 0; i < 30 * 9; i++) a.step(new Map());
  assert.ok(foe.hp < foe.maxHp);
  assert.equal(me.hp, me.maxHp);
  assert.equal(a.turrets.length, 0);
});

test('lightning jumps between bots and the saw bounces', () => {
  const a = new Arena(FOUNDRY, 1);
  const me = spawn(a, 'automaton', 1, 12, 14, { weapon: 'arc' });
  for (const x of [15, 17, 19]) Object.assign(a.spawnBot('gunner', x, 14), { state: 'recover', timer: 9 });
  a.step(new Map([[me.id, cmd({ fire: true })]]));
  for (let i = 0; i < 10; i++) a.step(new Map());
  assert.ok(a.bots.every((b) => b.hp < b.maxHp));

  const s = new Arena(FOUNDRY, 1);
  const saw = spawn(s, 'automaton', 1, 3, 8, { weapon: 'saw' });
  s.step(new Map([[saw.id, cmd({ fire: true, aim: Math.PI })]]));
  for (let i = 0; i < 12; i++) s.step(new Map());
  assert.ok(s.projectiles[0].vx > 0, 'came back off the wall');
});

test('nothing happens during the countdown', () => {
  const a = new Arena(FOUNDRY, 1);
  const r = spawn(a, 'automaton', 1, 12, 14);
  a.frozen = true;
  for (let i = 0; i < 30; i++) a.step(new Map([[r.id, cmd({ moveX: 1, fire: true, modA: true })]]));
  assert.deepEqual([r.x, r.y, r.charges, a.projectiles.length], [12, 14, r.stats.charges, 0]);
});

test('steam kills robots outside the circle', () => {
  const { a, foe } = duel({}, 28);
  a.steam = 8;
  for (let i = 0; i < 30 * 12; i++) a.step(new Map());
  assert.equal(foe.alive, false);
});

test('without the Dash ability there is no dash', () => {
  const a = new Arena(FOUNDRY, 1);
  const r = spawn(a, 'scout', 1, 13, 13);
  a.step(new Map([[r.id, cmd({ modA: true, modB: true, moveX: 1 })]]));
  assert.equal(r.dashTimer, 0);
});

test('a mine waits for an enemy, ignores its owner, then blows', () => {
  const { a, me, foe } = duel({ modules: [{ id: 'mine', level: 1 }, null] }, 20);
  a.step(new Map([[me.id, cmd({ modA: true })]]));
  for (let i = 0; i < 60; i++) a.step(new Map());
  assert.equal(a.mines.length, 1);
  foe.x = 13;
  a.step(new Map());
  assert.equal(a.mines.length, 0);
  assert.ok(foe.hp < foe.maxHp && me.hp === me.maxHp);
});

test('rockets bend toward a target off to the side', () => {
  const { a, me, foe } = duel({ modules: [{ id: 'rockets', level: 1 }, null] }, 17);
  a.step(new Map([[me.id, cmd({ modA: true, aim: 0.9 })]]));
  for (let i = 0; i < 60; i++) a.step(new Map());
  assert.ok(foe.hp < foe.maxHp);
});

test('the cannon hurts a crowd, the lance goes through a line, the fist shoves', () => {
  const shoot = (weapon: Loadout['weapon'], at: [number, number][]) => {
    const a = new Arena(FOUNDRY, 1);
    const me = spawn(a, 'automaton', 1, 12, 14, { weapon });
    for (const [x, y] of at) Object.assign(a.spawnBot('golem', x, y), { state: 'recover', timer: 9 });
    a.step(new Map([[me.id, cmd({ fire: true })]]));
    for (let i = 0; i < 20; i++) a.step(new Map());
    return a.bots.filter((b) => b.hp < b.maxHp).length;
  };
  assert.equal(shoot('shell', [[16, 14], [16, 15.9]]), 2);
  assert.equal(shoot('lance', [[15, 14], [18, 14], [21, 14]]), 3);
  const { a, me, foe } = duel({ weapon: 'fist' }, 14);
  a.step(new Map([[me.id, cmd({ fire: true })]]));
  for (let i = 0; i < 20; i++) a.step(new Map());
  assert.ok(foe.x > 14.8 && foe.hp < foe.maxHp);
});

test('popping a bomber hurts the bots around it', () => {
  const a = new Arena(FOUNDRY, 1);
  const me = spawn(a, 'automaton', 1, 4, 14);
  const [bomb, other] = [a.spawnBot('bomber', 15, 14), a.spawnBot('gunner', 16.3, 14)];
  for (const b of [bomb, other]) Object.assign(b, { state: 'recover', timer: 9 });
  a.damageBot(bomb, 999, 0, me);
  assert.ok(other.hp < other.maxHp);
  assert.equal(me.hp, me.maxHp);
});

const cogs = (c: Loadout['cogs']): Partial<Loadout> => ({ cogs: c });
const idle = (a: Arena, ticks: number) => {
  for (let i = 0; i < ticks; i++) a.step(new Map());
};
/** Something big that stands still, ready to be hit. */
function target(a: Arena, x: number, y: number, kind: Parameters<Arena['spawnBot']>[0] = 'golem') {
  return Object.assign(a.spawnBot(kind, x, y), { state: 'recover' as const, timer: 99 });
}

test('fire and acid keep hurting after the hit, then stop', () => {
  const a = new Arena(FOUNDRY, 1);
  const me = spawn(a, 'automaton', 1, 13, 13, { weapon: 'needle' });
  const b = target(a, 17, 13);
  for (let i = 0; i < 12; i++) a.step(new Map([[me.id, cmd({ fire: i === 0 })]]));
  const after = b.hp;
  assert.ok(after < b.maxHp && b.burnTime > 0);
  idle(a, 75);
  assert.ok(b.hp < after - 6, 'acid kept eating');
  assert.equal(b.burnTime, 0);
  const settled = b.hp;
  idle(a, 30);
  assert.equal(b.hp, settled);
});

test('a return disc cuts on the way out and on the way back', () => {
  const a = new Arena(FOUNDRY, 1);
  const me = spawn(a, 'automaton', 1, 10, 13, { weapon: 'disc' });
  const b = target(a, 14, 13);
  for (let i = 0; i < 45; i++) a.step(new Map([[me.id, cmd({ fire: i === 0 })]]));
  assert.equal(a.events.filter((e) => e.type === 'hit' && e.targetId === b.id).length, 2);
});

test('cold weapons slow bots and robots', () => {
  const { a, me, foe } = duel({ weapon: 'frost' }, 16);
  for (let i = 0; i < 12; i++) a.step(new Map([[me.id, cmd({ fire: i === 0 })]]));
  assert.ok(foe.slow > 0);
  const before = foe.x;
  for (let i = 0; i < 20; i++) a.step(new Map([[foe.id, cmd({ moveX: 1 })]]));
  const slowed = foe.x - before;
  foe.slow = 0;
  const again = foe.x;
  for (let i = 0; i < 20; i++) a.step(new Map([[foe.id, cmd({ moveX: 1 })]]));
  assert.ok(slowed < (foe.x - again) * 0.8);
});

test('a bulwark shrugs off shots from the front, not from behind or from fire', () => {
  const hurt = (angle: number, burning = false) => {
    const a = new Arena(FOUNDRY, 1);
    const b = Object.assign(a.spawnBot('bulwark', 15, 13), { state: 'move' as const, aim: Math.PI });
    a.damageBot(b, 20, angle, null, burning);
    return b.maxHp - b.hp;
  };
  assert.equal(hurt(0), 5);
  assert.equal(hurt(Math.PI), 20);
  assert.equal(hurt(0, true), 20);
});

test('splitters burst into mites, menders heal, the queen breeds', () => {
  const a = new Arena(FOUNDRY, 1);
  a.damageBot(target(a, 15, 13, 'splitter'), 999, 0, null);
  idle(a, 1);
  assert.equal(a.bots.filter((b) => b.kind === 'mite').length, 3);

  const c = new Arena(FOUNDRY, 1);
  spawn(c, 'boiler', 1, 15, 17);
  const hurt = Object.assign(target(c, 15, 12, 'brute'), { hp: 20 });
  Object.assign(c.spawnBot('mender', 16, 12), { state: 'windup', timer: 0.1 });
  idle(c, 6);
  assert.ok(hurt.hp > 40);

  const q = new Arena(FOUNDRY, 1);
  const r = spawn(q, 'boiler', 1, 15, 17);
  q.spawnBot('queen', 15, 9);
  let most = 0;
  for (let i = 0; i < 30 * 40; i++) {
    r.hp = r.maxHp;
    q.step(new Map());
    q.events.length = 0;
    most = Math.max(most, q.bots.filter((b) => b.kind === 'mite').length);
  }
  assert.ok(most >= 4 && most <= 20, `${most} mites`);
});

test('gear does what it says', () => {
  const second = duel(cogs({ wind: [1] }), 20);
  second.a.damageRobot(second.me, 9999, 0, null);
  assert.ok(second.me.alive && second.me.hp === second.me.maxHp * 0.25);
  second.a.damageRobot(second.me, 9999, 0, null);
  assert.equal(second.me.alive, false);

  const armoured = duel(cogs({ dampers: [2, 2, 2] }), 20);
  armoured.a.damageRobot(armoured.me, 50, 0, null);
  assert.ok(Math.abs(armoured.me.maxHp - armoured.me.hp - 50 * armoured.me.stats.armor) < 0.01 && armoured.me.stats.armor >= 0.7, 'and never more than 30%');

  const popper = duel(cogs({ popper: [1], eater: [1] }), 24);
  popper.me.hp = 50;
  const near = target(popper.a, 9, 13);
  popper.a.damageBot(target(popper.a, 8, 13, 'chaser'), 999, 0, popper.me);
  assert.ok(near.hp < near.maxHp && popper.me.hp > 51 && popper.me.hp <= 52);

  const start = duel(cogs({ kickstart: [1] }), 24);
  assert.ok(start.me.shield > 15 && start.me.shield <= 26);
});

test('every ability can be used without breaking anything', () => {
  for (const id of MODULE_IDS) {
    const { a, me, foe } = duel({ modules: [{ id, level: 1 }, null] }, 15);
    for (let i = 0; i < 6; i++) target(a, 12 + i, 11, i % 2 ? 'chaser' : 'brute');
    me.hp = 40;
    me.charges = 0;
    const before = JSON.stringify([foe.hp, a.bots.map((b) => b.hp)]);
    for (let i = 0; i < 60; i++) a.step(new Map([[me.id, cmd({ modA: i === 0 })]]));
    assert.ok(me.cdA > 0, `${id} was used`);
    const hits = before !== JSON.stringify([foe.hp, a.bots.map((b) => b.hp)]);
    const peaceful = ['dash', 'shield', 'mine', 'overclock', 'repair', 'refill'].includes(id);
    assert.ok(hits || peaceful, `${id} hurt nobody`);
    if (id === 'refill') assert.ok(me.charges === me.stats.charges);
    for (const e of [...a.robots, ...a.bots]) assert.ok(Number.isFinite(e.x + e.y + e.hp));
  }
});

test('gear combines with weapons and abilities', () => {
  const fired = (id: 'rockets' | 'nova' | 'blades' | 'barrage', split: number) => {
    const { a, me } = duel({ modules: [{ id, level: 1 }, null], cogs: split ? { splitter: Array(split).fill(1) } : {} }, 25);
    a.step(new Map([[me.id, cmd({ modA: true })]]));
    return a.projectiles.length;
  };
  for (const id of ['rockets', 'nova', 'blades', 'barrage'] as const) assert.ok(fired(id, 2) > fired(id, 1) && fired(id, 1) > fired(id, 0), id);
  const stats = (weapon: Loadout['weapon'], c: Loadout['cogs']) => computeStats({ ...starterLoadout('scout'), weapon, cogs: c });
  assert.equal(stats('saw', { ricochet: [1] }).bounces - stats('saw', {}).bounces, 2);
  assert.equal(stats('rivet', { ricochet: [1] }).bounces, 1);
  assert.equal(stats('arc', { arcs: [1] }).chains - stats('arc', {}).chains, 2);
  assert.ok(stats('arc', { arcs: [1] }).chainReach > 1);
  assert.ok(stats('flame', { igniter: [1] }).burn - stats('flame', {}).burn > stats('rivet', { igniter: [1] }).burn);

  const a = new Arena(FOUNDRY, 1);
  const me = spawn(a, 'automaton', 1, 11, 13, { weapon: 'lance', cogs: { arcs: [1] } });
  target(a, 15, 13);
  const aside = target(a, 15, 15.5);
  for (let i = 0; i < 12; i++) a.step(new Map([[me.id, cmd({ fire: i === 0 })]]));
  assert.ok(aside.hp < aside.maxHp, 'the spark jumped');
});

test('Speed Loader loads one shot, however big the magazine', () => {
  for (const drums of [0, 2]) {
    const a = new Arena(FOUNDRY, 1);
    const me = spawn(a, 'automaton', 1, 11, 13, { modules: [{ id: 'refill', level: 1 }, null], cogs: drums ? { drum: Array(drums).fill(1) } : {} });
    me.charges = 0;
    a.step(new Map([[me.id, cmd({ modA: true })]]));
    assert.equal(me.charges, 1);
  }
});
