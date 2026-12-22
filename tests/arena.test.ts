import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FOUNDRY } from '../src/shared/data/maps';
import { RIVET } from '../src/shared/data/parts';
import { Arena } from '../src/shared/sim/arena';
import { insideBlock } from '../src/shared/sim/geometry';
import { Rng } from '../src/shared/sim/rng';
import { IDLE_INPUT, type InputCmd } from '../src/shared/sim/types';

const cmd = (over: Partial<InputCmd>): InputCmd => ({ ...IDLE_INPUT, ...over });

function playout(seed: number): string {
  const a = new Arena(FOUNDRY, seed);
  const r = a.addRobot('automaton', 1, 15, 11);
  const rng = new Rng(seed);
  for (let i = 0; i < 900; i++) {
    if (i % 45 === 0) {
      const p = a.findSpawnPoint(6);
      a.spawnBot(i % 90 ? 'gunner' : 'chaser', p.x, p.y);
    }
    const input = cmd({ moveX: rng.range(-1, 1), moveY: rng.range(-1, 1), aim: rng.range(-3, 3), fire: true, dash: true });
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
  const r = a.addRobot('automaton', 1, 15, 11);
  const fire = new Map([[r.id, cmd({ fire: true })]]);
  let shots = 0;
  for (let i = 0; i < 30; i++) a.step(fire);
  shots = a.events.filter((e) => e.type === 'shot').length;
  assert.equal(shots, RIVET.charges);
  for (let i = 0; i < 30 * RIVET.reload * RIVET.charges + 5; i++) a.step(new Map());
  assert.equal(r.charges, RIVET.charges);
});

test('robots on different teams can hurt each other, teammates cannot', () => {
  for (const [team, hurt] of [[2, true], [1, false]] as const) {
    const a = new Arena(FOUNDRY, 1);
    const shooter = a.addRobot('automaton', 1, 13, 13);
    const target = a.addRobot('automaton', team, 16, 13);
    for (let i = 0; i < 20; i++) a.step(new Map([[shooter.id, cmd({ fire: true })]]));
    assert.equal(target.hp < target.maxHp, hurt);
  }
});

test('blocks stop shots', () => {
  const a = new Arena(FOUNDRY, 1);
  const shooter = a.addRobot('automaton', 1, 5, 6);
  const target = a.addRobot('automaton', 2, 9, 6);
  for (let i = 0; i < 40; i++) a.step(new Map([[shooter.id, cmd({ fire: true })]]));
  assert.equal(target.hp, target.maxHp);
});

test('a bot walks around a block to reach its target', () => {
  const a = new Arena(FOUNDRY, 1);
  const r = a.addRobot('boiler', 1, 15, 2.5);
  a.spawnBot('chaser', 15, 7);
  for (let i = 0; i < 30 * 8; i++) a.step(new Map());
  assert.ok(r.hp < r.maxHp, 'the chaser should have reached and hit the robot');
});

test('a dash dodges damage and goes on cooldown', () => {
  const a = new Arena(FOUNDRY, 1);
  const r = a.addRobot('automaton', 1, 13, 13);
  a.step(new Map([[r.id, cmd({ dash: true, moveX: 1 })]]));
  a.damageRobot(r, 50, 0);
  assert.equal(r.hp, r.maxHp);
  assert.ok(r.dashCooldown > 0);
});
