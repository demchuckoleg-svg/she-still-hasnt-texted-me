import { MAPS, type ArenaMap } from '../../shared/data/maps';
import type { Stats } from '../../shared/data/parts';
import {
  BOT, HEADER, HeaderFlag, MINE, NO_STEAM, quantizeInput, readEvents, ROBOT, SELF, SHOT, TURRET,
  type BotRow, type MineRow, type RobotRow, type ShotRow, type TurretRow,
} from '../../shared/net/protocol';
import { Reader, readAll, TableReader } from '../../shared/net/schema';
import { insideBlock } from '../../shared/sim/geometry';
import { frozenInput, stepPilot, weaponShots, type ShotSpec } from '../../shared/sim/pilot';
import { DT, PROJECTILE_KINDS, TICK_RATE, type InputCmd, type PilotState, type SimEvent } from '../../shared/sim/types';

interface Snapshot {
  tick: number;
  steam: number;
  robots: ReadonlyMap<number, RobotRow>;
  bots: ReadonlyMap<number, BotRow>;
  turrets: ReadonlyMap<number, TurretRow>;
  mines: ReadonlyMap<number, MineRow>;
  shots: ReadonlyMap<number, ShotRow>;
}

/** A shot drawn the moment you fire, standing in until the server's version ends. */
interface Ghost extends ShotSpec {
  key: number;
  age: number;
  range: number;
  confirmed: number | null;
}

export interface DrawnShot {
  id: number;
  owner: number;
  kind: (typeof PROJECTILE_KINDS)[number];
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface FightView {
  tick: number;
  steam: number;
  frozen: boolean;
  selfId: number;
  /** Your own robot as you feel it now, ahead of the server. */
  self: PilotState | null;
  robots: Map<number, RobotRow>;
  bots: Map<number, BotRow>;
  turrets: ReadonlyMap<number, TurretRow>;
  mines: ReadonlyMap<number, MineRow>;
  shots: DrawnShot[];
  /** Everything that became visible since the last frame. */
  events: SimEvent[];
}

export type LocalAction = { type: 'fired'; aim: number } | { type: 'dashed' };

const KEEP = 40;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerpAngle = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

function solidAt(map: ArenaMap, x: number, y: number): boolean {
  return x < 0 || y < 0 || x > map.width || y > map.height || map.blocks.some((b) => insideBlock(b, x, y));
}

/**
 * Client side of one fight: rebuilds the server's state from updates, draws others slightly in
 * the past so they move smoothly, and predicts your own robot so it answers instantly.
 */
export class Fight {
  readonly arenaId: number;
  readonly map: ArenaMap;
  selfId = 0;
  frozen = true;
  /** Inputs waiting on the server; steers how fast we send. */
  queued = 2;
  localActions: LocalAction[] = [];
  /** How far the last server correction moved you, for tests and diagnostics. */
  lastCorrection = 0;

  private readonly robots = new TableReader(ROBOT);
  private readonly bots = new TableReader(BOT);
  private readonly turrets = new TableReader(TURRET);
  private readonly mines = new TableReader(MINE);
  private readonly shots = new TableReader(SHOT);
  private snaps: Snapshot[] = [];
  private events: { tick: number; e: SimEvent }[] = [];
  /** Server tick minus local clock, in ticks, for recent snapshots. */
  private offsets: number[] = [];
  private offset = 0;
  private delay = 3;
  private shownTick = 0;

  private self: PilotState | null = null;
  private previous: PilotState | null = null;
  private pending: InputCmd[] = [];
  private errorX = 0;
  private errorY = 0;
  private ghosts: Ghost[] = [];
  /** Predicted shots that already ended here, so the server's delayed copy isn't drawn again. */
  private readonly spent = new Map<number, number>();

  /** `first` is the packet that introduced this arena. `stats` may change while in the hub. */
  constructor(first: Uint8Array, public stats: Stats | null) {
    const h = readAll(new Reader(first), HEADER);
    this.arenaId = h.arenaId;
    this.map = MAPS[h.map];
  }

  static idOf(bytes: Uint8Array): number {
    return readAll(new Reader(bytes), HEADER).arenaId;
  }

  receive(bytes: Uint8Array, nowMs: number): void {
    const r = new Reader(bytes);
    const h = readAll(r, HEADER);
    if (h.flags & HeaderFlag.FULL) {
      for (const t of [this.robots, this.bots, this.turrets, this.mines, this.shots]) t.reset();
      this.snaps = [];
      this.offsets = [];
    }
    const server = h.flags & HeaderFlag.HAS_SELF ? (readAll(r, SELF) as PilotState) : null;
    this.snaps.push({
      tick: h.tick, steam: h.steam === NO_STEAM ? Infinity : h.steam / 10,
      robots: this.robots.read(r), bots: this.bots.read(r), turrets: this.turrets.read(r), mines: this.mines.read(r), shots: this.shots.read(r),
    });
    if (this.snaps.length > KEEP) this.snaps.shift();
    for (const e of readEvents(r)) this.events.push({ tick: h.tick, e });

    this.selfId = h.selfId;
    this.frozen = !!(h.flags & HeaderFlag.FROZEN);
    this.queued = h.queued;
    this.trackClock(h.tick, nowMs);
    this.reconcile(server, h.ack);
  }

  /** Follows the server's clock, and waits longer when packets arrive unevenly. */
  private trackClock(tick: number, nowMs: number): void {
    this.offsets.push(tick - (nowMs / 1000) * TICK_RATE);
    if (this.offsets.length > 45) this.offsets.shift();
    const sorted = [...this.offsets].sort((a, b) => a - b);
    const middle = sorted[sorted.length >> 1];
    const late = middle - sorted[Math.floor(sorted.length * 0.05)];
    const wantDelay = Math.max(2.2, Math.min(9, 1.6 + late * 1.2));
    if (this.offsets.length === 1) {
      this.offset = middle;
      this.shownTick = tick - this.delay;
    }
    this.offset += (middle - this.offset) * 0.1;
    this.delay += (wantDelay - this.delay) * 0.05;
  }

  private reconcile(server: PilotState | null, ack: number): void {
    this.pending = this.pending.filter((i) => i.seq > ack);
    if (!server || !this.stats) {
      this.self = this.previous = null;
      return;
    }
    const before = this.self;
    const now = { ...server };
    for (const i of this.pending) stepPilot(now, this.stats, this.frozen ? frozenInput(i) : i, this.map, DT);
    if (before && this.previous) {
      const dx = before.x - now.x;
      const dy = before.y - now.y;
      this.lastCorrection = Math.hypot(dx, dy);
      // Slide small corrections in; jump on big ones such as a hook.
      if (this.lastCorrection < 3) {
        this.errorX += dx;
        this.errorY += dy;
        this.previous.x -= dx;
        this.previous.y -= dy;
      } else {
        this.errorX = this.errorY = 0;
        this.previous = { ...now };
      }
    } else {
      this.previous = { ...now };
    }
    this.self = now;
  }

  /** Runs one local tick with this input and returns exactly what should be sent. */
  predict(raw: InputCmd): InputCmd {
    const input = quantizeInput(raw);
    if (!this.self || !this.stats) return input;
    this.pending.push(input);
    if (this.pending.length > 90) this.pending.shift();
    this.previous = { ...this.self };
    const act = stepPilot(this.self, this.stats, this.frozen ? frozenInput(input) : input, this.map, DT);
    if (act.dashed) this.localActions.push({ type: 'dashed' });
    if (act.fired) {
      this.localActions.push({ type: 'fired', aim: input.aim });
      weaponShots(this.stats, this.self.x, this.self.y, input.aim).forEach((s, pellet) =>
        this.ghosts.push({ ...s, key: (input.seq & 0xffff) * 256 + pellet, age: 0, range: this.stats!.range, confirmed: null }),
      );
    }
    return input;
  }

  /** `ahead` is how far we are into the next local tick, 0 to 1. */
  view(nowMs: number, dt: number, ahead: number): FightView | null {
    const latest = this.snaps.at(-1);
    if (!latest) return null;
    const wanted = (nowMs / 1000) * TICK_RATE + this.offset - this.delay;
    // Never run backwards, never outrun what we know.
    this.shownTick = Math.min(latest.tick, Math.max(this.shownTick, wanted));
    let i = this.snaps.length - 1;
    while (i > 0 && this.snaps[i - 1].tick >= this.shownTick) i--;
    const b = this.snaps[i];
    const a = this.snaps[Math.max(0, i - 1)];
    const k = b.tick > a.tick ? Math.max(0, Math.min(1, (this.shownTick - a.tick) / (b.tick - a.tick))) : 1;

    const blend = <T extends { x: number; y: number; aim: number }>(from: ReadonlyMap<number, T>, to: ReadonlyMap<number, T>) => {
      const out = new Map<number, T>();
      for (const [id, n] of to) {
        const p = from.get(id);
        out.set(id, p ? { ...n, x: lerp(p.x, n.x, k), y: lerp(p.y, n.y, k), aim: lerpAngle(p.aim, n.aim, k) } : n);
      }
      return out;
    };
    const robots = blend(a.robots, b.robots);
    const bots = blend(a.bots, b.bots);

    const self = this.drawSelf(dt, ahead);
    const mine = robots.get(this.selfId);
    if (mine) {
      // Health and shield come from the newest word, position from prediction.
      const fresh = latest.robots.get(this.selfId) ?? mine;
      robots.set(this.selfId, { ...fresh, ...(self && { x: self.x, y: self.y, vx: self.vx, vy: self.vy }) });
    }

    const shots = this.drawShots(b, latest, dt, bots, robots);
    const due = this.events.filter((x) => x.tick <= this.shownTick + 0.5).map((x) => x.e);
    this.events = this.events.filter((x) => x.tick > this.shownTick + 0.5);
    return {
      tick: this.shownTick, steam: b.steam, frozen: this.frozen, selfId: this.selfId, self,
      robots, bots, turrets: b.turrets, mines: b.mines, shots, events: due,
    };
  }

  private drawSelf(dt: number, ahead: number): PilotState | null {
    if (!this.self || !this.previous) return null;
    const fade = Math.exp(-12 * dt);
    this.errorX *= fade;
    this.errorY *= fade;
    return {
      ...this.self,
      x: lerp(this.previous.x, this.self.x, ahead) + this.errorX,
      y: lerp(this.previous.y, this.self.y, ahead) + this.errorY,
    };
  }

  private drawShots(
    b: Snapshot, latest: Snapshot, dt: number,
    bots: ReadonlyMap<number, BotRow>, robots: ReadonlyMap<number, RobotRow>,
  ): DrawnShot[] {
    const out: DrawnShot[] = [];
    const ghosts = new Map(this.ghosts.map((g) => [g.key, g]));
    for (const [id, s] of latest.shots) {
      const g = s.owner === this.selfId ? ghosts.get(s.shot * 256 + s.pellet) : undefined;
      if (g) g.confirmed ??= id;
    }
    for (const [id, s] of b.shots) {
      const age = (this.shownTick - s.born) * DT;
      if (age < 0 || (s.owner === this.selfId && this.isMine(s.shot * 256 + s.pellet, ghosts))) continue;
      out.push({ id, owner: s.owner, kind: PROJECTILE_KINDS[s.kind], x: s.ox + s.vx * age, y: s.oy + s.vy * age, vx: s.vx, vy: s.vy });
    }

    this.ghosts = this.ghosts.filter((g) => {
      g.age += dt;
      const x = g.x + g.vx * g.age;
      const y = g.y + g.vy * g.age;
      const end = () => {
        this.spent.set(g.key, latest.tick);
        return false;
      };
      if (g.confirmed !== null && !latest.shots.has(g.confirmed)) return end();
      // Bouncing and returning shots hand over to the server's path once they turn.
      const turns = g.kind === 'disc' || Boolean(this.stats?.bounces);
      if (Math.hypot(g.vx, g.vy) * g.age > g.range) return g.kind === 'disc' ? false : end();
      if (solidAt(this.map, x, y)) return turns ? false : end();
      const touches = (e: { x: number; y: number }, r: number) => Math.hypot(e.x - x, e.y - y) < r;
      if (!this.stats?.pierce) {
        for (const e of bots.values()) if (e.state !== 0 && touches(e, 0.7)) return end();
        for (const [id, e] of robots) if (id !== this.selfId && e.flags & 1 && touches(e, 0.7)) return end();
      }
      out.push({ id: -g.key - 1, owner: this.selfId, kind: g.kind, x, y, vx: g.vx, vy: g.vy });
      return true;
    });
    for (const [key, tick] of this.spent) if (latest.tick - tick > 2 * TICK_RATE) this.spent.delete(key);
    return out;
  }

  private isMine(key: number, ghosts: ReadonlyMap<number, Ghost>): boolean {
    return ghosts.has(key) || this.spent.has(key);
  }
}
