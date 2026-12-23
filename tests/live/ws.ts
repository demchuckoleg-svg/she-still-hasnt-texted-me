/**
 * Plays whole matches against the real built server over real sockets.
 * Run with `npm run test:ws`. Match timers are real, so this only plays the opening rounds.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import { Fight } from '../../src/client/net/fight';
import { BOT_KINDS } from '../../src/shared/data/bots';
import { computeStats } from '../../src/shared/data/parts';
import { encodeInput, PROTOCOL, type ClientMessage, type MatchView, type ServerMessage } from '../../src/shared/net/protocol';
import { AiPilot } from '../../src/shared/sim/aiPilot';
import { stationAt } from '../../src/shared/data/maps';
import type { Arena } from '../../src/shared/sim/arena';
import { BOT_STATES, IDLE_INPUT, type Robot } from '../../src/shared/sim/types';

const PORT = 3907;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Player {
  ws!: WebSocket;
  slot = -1;
  code = '';
  token = '';
  match: MatchView | null = null;
  fight: Fight | null = null;
  bytes = 0;
  fights = new Set<number>();
  phases: string[] = [];
  errors: string[] = [];
  corrections: number[] = [];
  bets = 0;
  private placed = false;
  private wager: ClientMessage | null = null;
  private seq = 0;
  private readonly pilot: AiPilot;
  private readonly loop: ReturnType<typeof setInterval>;

  /** `lag` delays every message both ways, in ms, with up to `jitter` more. */
  constructor(readonly name: string, readonly lag = 0, readonly jitter = 0) {
    this.pilot = new AiPilot(name.length * 77 + lag);
    this.loop = setInterval(() => this.tick(), 1000 / 30);
  }

  private lastDue = { up: 0, down: 0 };
  private delayed(way: 'up' | 'down', fn: () => void): void {
    if (!this.lag) return fn();
    // Never reorders: a socket delivers in order.
    const due = Math.max(this.lastDue[way] + 0.01, performance.now() + this.lag / 2 + Math.random() * this.jitter);
    this.lastDue[way] = due;
    setTimeout(fn, due - performance.now());
  }

  open(first: ClientMessage): Promise<void> {
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    const ws = this.ws;
    ws.on('open', () => this.send(first));
    ws.on('message', (data: Buffer, binary) => this.delayed('down', () => {
      if (ws !== this.ws) return;
      this.bytes += data.length;
      if (binary) this.snapshot(new Uint8Array(data));
      else this.message(JSON.parse(data.toString()));
    }));
    return this.until(() => this.slot >= 0 || this.errors.length > 0, 'welcome');
  }

  send(m: ClientMessage): void {
    const ws = this.ws;
    this.delayed('up', () => ws.readyState === ws.OPEN && ws.send(JSON.stringify(m)));
  }

  async until(ok: () => boolean, what: string, ms = 8000): Promise<void> {
    for (const end = Date.now() + ms; !ok(); await sleep(10)) if (Date.now() > end) throw new Error(`${this.name}: no ${what}`);
  }

  private message(m: ServerMessage): void {
    if (m.t === 'welcome') Object.assign(this, { slot: m.slot, code: m.code, token: m.token });
    if (m.t === 'error') this.errors.push(m.code);
    if (m.t !== 'match') return;
    if (this.match?.phase !== m.match.phase) this.phases.push(m.match.phase);
    this.match = m.match;
    this.placed = m.you?.bet != null || m.you?.maxBet === 0 || [m.match.duel?.a, m.match.duel?.b].includes(this.slot);
    if (!m.you) return;
    if (m.you.picksLeft > 0) this.send({ t: 'pick', index: 1 });
    const d = m.match.phase === 'workshop' ? m.match.duel : null;
    if (d && !m.you.bet && m.you.maxBet > 0 && this.slot !== d.a && this.slot !== d.b) {
      this.wager = { t: 'bet', on: d.a, amount: m.you.maxBet };
    }
  }

  private snapshot(b: Uint8Array): void {
    const id = Fight.idOf(b);
    if (this.fight?.arenaId !== id) {
      const me = this.match!.players.find((p) => p.slot === this.slot)!;
      this.fight = new Fight(b, computeStats(me.loadout, this.match!.wave));
      this.fights.add(id);
    }
    this.fight.receive(b, performance.now());
    if (this.fight.lastCorrection > 0) this.corrections.push(this.fight.lastCorrection);
  }

  private tick(): void {
    const v = this.fight?.view(performance.now(), 1 / 30, 1);
    if (!this.fight || !v || this.ws.readyState !== this.ws.OPEN) return;
    let input = { ...IDLE_INPUT };
    if (v.self && this.fight.stats) {
      // The AI reads a real arena; give it the client's picture in the same shape.
      const me = { ...v.self, stats: this.fight.stats, aim: 0, team: this.slot + 1, alive: true } as unknown as Robot;
      const arena = {
        map: this.fight.map, steam: v.steam, projectiles: [],
        bots: [...v.bots.values()].filter((b) => BOT_KINDS[b.kind] !== 'dummy').map((b) => ({ ...b, state: BOT_STATES[b.state] })),
        robots: [...v.robots].filter(([id]) => id !== v.selfId).map(([, r]) => ({ ...r, alive: !!(r.flags & 1) })),
      } as unknown as Arena;
      // In the hub, head for the bookie, then the gate.
      const stall = this.fight.map.stations?.find((s) => s.kind === (this.match!.duel && !this.placed ? 'bookie' : 'gate'));
      input = stall ? this.pilot.goTo(arena, me, stall) : this.pilot.think(arena, me);
    }
    if (this.wager && v.self && this.fight.map.stations && stationAt(this.fight.map, v.self.x, v.self.y)?.kind === 'bookie') {
      // The server sees us arrive a moment after we do, so try again until it takes the bet.
      if (this.placed) {
        this.wager = null;
        this.bets++;
      } else if (this.seq % 15 === 0) this.send(this.wager);
    }
    const sent = this.fight.predict({ ...input, seq: ++this.seq });
    const ws = this.ws;
    this.delayed('up', () => ws.readyState === ws.OPEN && ws.send(encodeInput(sent)));
  }

  stop(): void {
    clearInterval(this.loop);
    this.ws.terminate();
  }
}

const server = spawn('node', ['dist-server/index.mjs'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'ignore', 'inherit'] });
const health = async () => (await fetch(`http://127.0.0.1:${PORT}/health`)).json() as Promise<{ tickMs: number; memoryMb: number; rooms: number }>;

async function room(n: number, lagged: number): Promise<Player[]> {
  const players = Array.from({ length: n }, (_, i) => new Player(`P${n}${i}`, i === lagged ? 150 : 0, i === lagged ? 40 : 0));
  const hello = { protocol: PROTOCOL, chassis: 'automaton' } as const;
  await players[0].open({ t: 'create', name: players[0].name, ...hello });
  await Promise.all(players.slice(1).map((p) => p.open({ t: 'join', code: players[0].code, name: p.name, ...hello })));
  assert.equal(new Set(players.map((p) => p.slot)).size, n);
  return players;
}

const everyone: Player[] = [];
try {
  for (let i = 0; ; i++) {
    try {
      await health();
      break;
    } catch (err) {
      if (i > 50) throw err;
      await sleep(100);
    }
  }
  const [eight, two] = await Promise.all([room(8, 3), room(2, -1)]);
  everyone.push(...eight, ...two);

  const extra = new Player('Late');
  everyone.push(extra);
  await extra.open({ t: 'join', code: eight[0].code, name: 'Late', protocol: PROTOCOL, chassis: 'scout' });
  assert.deepEqual(extra.errors, ['full']);

  two[0].send({ t: 'settings', settings: { wins: 1, waves: 1 } });
  eight[0].send({ t: 'start' });
  two[0].send({ t: 'start' });
  await Promise.all([...eight, ...two].map((p) => p.until(() => p.fight !== null, 'first fight')));
  assert.equal(eight[0].match!.mode, 'lives');
  assert.equal(two[0].match!.mode, 'ffa');
  assert.equal(new Set(eight.map((p) => p.fight!.arenaId)).size, 8, 'everyone has their own wave arena');

  // Yank a cable mid-wave and come back.
  await sleep(4000);
  const p = eight[5];
  p.ws.terminate();
  await sleep(1500);
  const before = p.slot;
  p.slot = -1;
  p.fight = null;
  await p.open({ t: 'resume', protocol: PROTOCOL, code: p.code, token: p.token });
  assert.equal(p.slot, before);
  await p.until(() => p.fight !== null || p.match?.phase === 'workshop', 'state after reconnecting');

  let peak = 0;
  const watch = setInterval(() => void health().then((h) => (peak = Math.max(peak, h.tickMs))).catch(() => {}), 500);
  // Each room is checked the moment it gets there: the other one keeps its own pace.
  const duelRound = async () => {
    await Promise.all(eight.map((q) => q.until(() => q.match!.phase === 'results', 'duel result', 110_000)));
    assert.equal(new Set(eight.map((q) => q.fight!.arenaId)).size, 1, 'everyone watched the same duel');
    assert.deepEqual(eight[0].phases, ['wave', 'workshop', 'duel', 'results']);
    assert.ok(eight.reduce((n, q) => n + q.bets, 0) > 0, 'bets were placed');
    const { players, duel, result } = eight[0].match!;
    const loser = players.find((q) => (q.slot === duel!.a || q.slot === duel!.b) && q.slot !== result!.winner)!;
    assert.ok(loser.lives <= 2);
  };
  const shortMatch = async () => {
    await Promise.all(two.map((q) => q.until(() => q.match!.phase === 'podium', 'podium', 110_000)));
    assert.deepEqual(two[0].phases, ['wave', 'workshop', 'ffa', 'results', 'podium']);
  };
  await Promise.all([duelRound(), shortMatch()]);
  clearInterval(watch);

  two[0].send({ t: 'again' });
  await sleep(300);
  two[0].send({ t: 'start' });
  await two[1].until(() => two[1].match!.phase === 'wave', 'rematch');

  const worst = (q: Player) => Math.max(0, ...q.corrections).toFixed(2);
  const mean = (q: Player) => (q.corrections.reduce((s, c) => s + c, 0) / Math.max(1, q.corrections.length)).toFixed(3);
  const h = await health();
  console.log(`ok: 8-player duel round, 2-player match to the podium and a rematch
  tick ${peak.toFixed(2)} ms peak average, ${h.memoryMb} MB
  biggest prediction correction: ${worst(eight[0])} units normal, ${worst(eight[3])} at 150 ms lag (mean ${mean(eight[3])})
  received per player: ${(eight[0].bytes / 1024).toFixed(0)} KB in the 8-player room`);
} finally {
  everyone.forEach((p) => p.stop());
  server.kill();
}
