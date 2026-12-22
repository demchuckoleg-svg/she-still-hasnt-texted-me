import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Fight, type FightView } from '../src/client/net/fight';
import { Replicator } from '../src/server/replicator';
import { Room, type Connection } from '../src/server/room';
import { FOUNDRY, HUB } from '../src/shared/data/maps';
import { computeStats, starterLoadout } from '../src/shared/data/parts';
import { decodeInput, encodeInput, type MatchView, type ServerMessage } from '../src/shared/net/protocol';
import { Reader, TableReader, TableWriter, Writer } from '../src/shared/net/schema';
import { AiPilot } from '../src/shared/sim/aiPilot';
import { Arena } from '../src/shared/sim/arena';
import type { Match } from '../src/shared/sim/match';
import { Rng } from '../src/shared/sim/rng';
import { IDLE_INPUT, type InputCmd } from '../src/shared/sim/types';

test('change-only updates rebuild the exact state', () => {
  const fields = { a: 'u8', p: 'pos', v: 'vel', big: 'u32' } as const;
  const rng = new Rng(3);
  const out = new TableWriter(fields);
  const into = new TableReader(fields);
  const world = new Map<number, { a: number; p: number; v: number; big: number }>();
  for (let step = 0; step < 300; step++) {
    if (rng.next() < 0.4) world.set(1 + Math.floor(rng.next() * 30), { a: 1, p: 2, v: 3, big: 4e9 });
    if (rng.next() < 0.3) world.delete(rng.pick([...world.keys(), 0]));
    for (const row of world.values()) if (rng.next() < 0.3) row.p = rng.range(0, 30);
    const w = new Writer();
    out.write(w, [...world].map(([id, row]) => ({ id, row })));
    const got = into.read(new Reader(w.finish()));
    const fresh = new TableReader(fields);
    const full = new Writer();
    new TableWriter(fields).write(full, [...world].map(([id, row]) => ({ id, row })));
    assert.deepEqual(new Map([...got].sort()), new Map([...fresh.read(new Reader(full.finish()))].sort()));
  }
  const idle = new Writer();
  out.write(idle, [...world].map(([id, row]) => ({ id, row })));
  assert.equal(idle.length, 4, 'nothing changed, nothing sent');
});

test('inputs survive the trip and junk is rejected', () => {
  const i: InputCmd = { seq: 70000, moveX: -1, moveY: 0.5, aim: 1.2, fire: true, modA: false, modB: true };
  const back = decodeInput(encodeInput(i))!;
  assert.deepEqual({ ...back, aim: 0 }, { ...i, aim: 0 });
  assert.ok(Math.abs(back.aim - 1.2) < 0.001);
  assert.equal(decodeInput(encodeInput({ ...i, moveX: 0, moveY: 0 }))!.moveX, 0, 'standing still is exactly still');
  assert.equal(decodeInput(new Uint8Array(4)), null);
});

/** Plays one robot over a delayed, jittery link and measures how wrong prediction gets. */
function playOverLink(delayTicks: number, jitter: number): { worst: number; shots: number } {
  const rng = new Rng(11);
  const arena = new Arena(FOUNDRY, 2);
  const stats = computeStats({ ...starterLoadout('scout'), modules: [{ id: 'turret', level: 1 }, { id: 'dash', level: 1 }] });
  const me = arena.addRobot(0, stats, 15, 13);
  const rep = new Replicator();
  const pilot = new AiPilot(4);
  const up: { at: number; data: Uint8Array }[] = [];
  const down: { at: number; data: Uint8Array }[] = [];
  const lastAt = { up: 0, down: 0 };
  const send = (q: typeof up, key: 'up' | 'down', now: number, data: Uint8Array) => {
    // Ordered delivery, like a real socket.
    lastAt[key] = Math.max(lastAt[key], now + delayTicks + Math.floor(rng.next() * (jitter + 1)));
    q.push({ at: lastAt[key], data });
  };
  let fight: Fight | undefined;
  const queue: InputCmd[] = [];
  let last: InputCmd = IDLE_INPUT;
  let ack = 0;
  let seq = 0;
  let worst = 0;
  let shots = 0;
  for (let t = 0; t < 900; t++) {
    if (t % 60 === 0) arena.spawnBot('gunner', 5, 13);
    while (up[0]?.at <= t) queue.push(decodeInput(up.shift()!.data)!);
    const next = queue.shift();
    if (next) {
      last = next;
      ack = next.seq;
    }
    arena.step(new Map([[me.id, next ?? { ...last, fire: false, modA: false, modB: false }]]));
    me.hp = me.maxHp;
    rep.collect(arena, arena.events);
    arena.events.length = 0;
    send(down, 'down', t, rep.write(arena, me, ack, queue.length));
    while (down[0]?.at <= t) {
      const data = down.shift()!.data;
      fight ??= new Fight(data, stats);
      fight.receive(data, (t * 1000) / 30);
      if (t > 60) worst = Math.max(worst, fight.lastCorrection);
    }
    if (!fight) continue;
    const input = fight.predict({ ...pilot.think(arena, me), seq: ++seq });
    send(up, 'up', t, encodeInput(input));
    const view: FightView = fight.view((t * 1000) / 30, 1 / 30, 1)!;
    shots += view.shots.length;
    for (const s of view.shots) assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y));
  }
  return { worst, shots };
}

test('prediction matches the server exactly on a steady link, even a slow one', () => {
  for (const delay of [0, 2, 5]) {
    const { worst, shots } = playOverLink(delay, 0);
    assert.ok(worst < 0.001, `delay ${delay}: off by ${worst}`);
    assert.ok(shots > 100);
  }
});

test('on a jittery link corrections stay small', () => {
  const { worst } = playOverLink(3, 2);
  console.log(`  worst correction with jitter: ${worst.toFixed(2)} units`);
  assert.ok(worst < 1.5);
});

class FakeConn implements Connection {
  messages: ServerMessage[] = [];
  packets = 0;
  stuck = false;
  closed = false;
  send(d: string | Uint8Array): void {
    if (typeof d === 'string') this.messages.push(JSON.parse(d));
    else this.packets++;
  }
  backlog(): number {
    return this.stuck ? 1e9 : 0;
  }
  close(): void {
    this.closed = true;
  }
  last<T extends ServerMessage['t']>(t: T): Extract<ServerMessage, { t: T }> | undefined {
    return this.messages.filter((m) => m.t === t).at(-1) as never;
  }
}

function fullRoom(humans: number): { room: Room; conns: FakeConn[] } {
  const room = new Room('ABCD', () => 9);
  const conns = Array.from({ length: humans }, () => new FakeConn());
  conns.forEach((c, i) => assert.equal(room.join(c, `P${i}`, 'scout'), i));
  return { room, conns };
}

test('only the host can start, and nobody joins mid-match', () => {
  const { room, conns } = fullRoom(3);
  room.onMessage(1, { t: 'start' });
  room.step();
  assert.equal(conns[0].last('match'), undefined);
  room.onMessage(0, { t: 'start' });
  room.step();
  assert.equal(conns[0].last('match')!.match.mode, 'ffa');
  const late = new FakeConn();
  assert.equal(room.join(late, 'Late', 'scout'), null);
  assert.equal(late.last('error')!.code, 'started');
});

test('a dropped player gets their seat back; an unknown token does not', () => {
  const { room, conns } = fullRoom(2);
  room.onMessage(0, { t: 'start' });
  for (let i = 0; i < 60; i++) room.step();
  room.disconnect(1, conns[1]);
  for (let i = 0; i < 60; i++) room.step();
  assert.equal(conns[0].last('match')!.match.phase, 'wave');
  assert.equal(room.resume(new FakeConn(), 'nope'), null);
  const back = new FakeConn();
  assert.equal(room.resume(back, conns[1].last('welcome')!.token), 1);
  room.step();
  assert.ok(back.packets > 0 && back.last('match'));
});

test('someone who never comes back is dropped and the match goes on', () => {
  const { room, conns } = fullRoom(2);
  room.onMessage(0, { t: 'start' });
  room.step();
  room.disconnect(1, conns[1]);
  for (let i = 0; i < 61 * 30; i++) room.step();
  assert.equal(conns[0].last('match')!.match.phase, 'podium');
  assert.equal(conns[0].last('match')!.match.winner, 0);
});

test('rival bets and scrap stay secret until the duel starts', () => {
  const { room, conns } = fullRoom(5);
  room.onMessage(0, { t: 'start' });
  const run = (until: (m: MatchView) => boolean) => {
    for (let i = 0; i < 30 * 90; i++) {
      room.step();
      const m = conns[0].last('match')!.match;
      if (until(m)) return m;
    }
    throw new Error('never happened');
  };
  let m = run((v) => v.phase === 'workshop' && v.players.some((p) => p.slot === 0 && p.scrap > 1));
  const bettor = m.players.find((p) => p.slot !== m.duel!.a && p.slot !== m.duel!.b)!.slot;
  const bookie = HUB.stations!.find((o) => o.kind === 'bookie')!;
  const { match } = room as unknown as { match: Match };
  Object.assign(match.player(bettor)!.robot!, { x: bookie.x, y: bookie.y });
  room.onMessage(bettor, { t: 'bet', on: m.duel!.a, amount: 2 });
  room.step();
  assert.deepEqual(conns[bettor].last('match')!.you!.bet, { on: m.duel!.a, amount: 2 });
  for (const c of conns.filter((_, i) => i !== bettor)) {
    const p = c.last('match')!.match.players.find((q) => q.slot === bettor)!;
    assert.deepEqual([p.bet, p.scrap], [null, -1]);
  }
  m = run((v) => v.phase === 'duel');
  assert.deepEqual(m.players.find((p) => p.slot === bettor)!.bet, { on: m.duel!.a, amount: 2 });
});

test('a choked connection is skipped, not flooded', () => {
  const { room, conns } = fullRoom(2);
  room.onMessage(0, { t: 'start' });
  conns[1].stuck = true;
  for (let i = 0; i < 90; i++) room.step();
  assert.equal(conns[1].packets, 0);
  assert.ok(conns[0].packets > 80);
});
