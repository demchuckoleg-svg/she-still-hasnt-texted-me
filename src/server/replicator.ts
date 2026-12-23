import {
  Ailing, BOT, HEADER, HeaderFlag, MINE, NO_STEAM, ROBOT, RobotFlag, SELF, SHOT, TURRET, writeEvents,
} from '../shared/net/protocol';
import { BOT_KINDS } from '../shared/data/bots';
import { MAPS } from '../shared/data/maps';
import { TableWriter, Writer, writeAll } from '../shared/net/schema';
import type { Arena } from '../shared/sim/arena';
import { BOT_STATES, PROJECTILE_KINDS, type Robot, type SimEvent } from '../shared/sim/types';

const MAX_PENDING_EVENTS = 250;

let nextArenaId = 1;
const arenaIds = new WeakMap<Arena, number>();
function arenaId(a: Arena): number {
  let id = arenaIds.get(a);
  if (id === undefined) {
    id = nextArenaId;
    nextArenaId = (nextArenaId % 65535) + 1;
    arenaIds.set(a, id);
  }
  return id;
}

/** Decides what one player is told about the fight they are watching. */
export class Replicator {
  private arena: Arena | null = null;
  private readonly robots = new TableWriter(ROBOT);
  private readonly bots = new TableWriter(BOT);
  private readonly turrets = new TableWriter(TURRET);
  private readonly mines = new TableWriter(MINE);
  private readonly shots = new TableWriter(SHOT);
  private events: SimEvent[] = [];

  /** Forces a full state next time: after joining, reconnecting or losing track. */
  reset(): void {
    this.arena = null;
    this.events = [];
  }

  /** Call every tick, even when nothing can be sent, so no event is lost. */
  collect(arena: Arena, events: readonly SimEvent[]): void {
    if (arena !== this.arena) return;
    this.events.push(...events);
    if (this.events.length > MAX_PENDING_EVENTS) this.events.splice(0, this.events.length - MAX_PENDING_EVENTS);
  }

  /** Differences are against the last state actually written, so skipping ticks is always safe. */
  write(arena: Arena, self: Robot | null, ack: number, queued: number): Uint8Array<ArrayBuffer> {
    const full = arena !== this.arena;
    if (full) {
      this.arena = arena;
      this.events = [];
      for (const t of [this.robots, this.bots, this.turrets, this.mines, this.shots]) t.reset();
    }
    const mine = self?.alive ? self : null;
    const w = new Writer();
    writeAll(w, HEADER, {
      arenaId: arenaId(arena), map: MAPS.indexOf(arena.map), tick: arena.tick, ack, queued,
      flags: (full ? HeaderFlag.FULL : 0) | (arena.frozen ? HeaderFlag.FROZEN : 0) | (mine ? HeaderFlag.HAS_SELF : 0),
      selfId: self?.id ?? 0,
      steam: Number.isFinite(arena.steam) ? arena.steam * 10 : NO_STEAM,
    });
    if (mine) writeAll(w, SELF, mine);
    this.robots.write(w, arena.robots.map((r) => ({
      id: r.id,
      row: {
        slot: r.slot, x: r.x, y: r.y, vx: r.vx + r.kx, vy: r.vy + r.ky, aim: r.aim, hp: r.hp, maxHp: r.maxHp, shield: r.shield,
        flags: (r.alive ? RobotFlag.ALIVE : 0) | (r.dashTimer > 0 ? RobotFlag.DASHING : 0) | (r.stun > 0 ? RobotFlag.STUNNED : 0) | (r.boost > 0 ? RobotFlag.BOOSTED : 0)
          | (r.slow > 0 ? RobotFlag.SLOWED : 0) | (r.burnTime > 0 ? RobotFlag.BURNING : 0),
      },
    })));
    this.bots.write(w, arena.bots.map((b) => ({
      id: b.id,
      row: {
        ...b, kind: BOT_KINDS.indexOf(b.kind), state: BOT_STATES.indexOf(b.state),
        ailing: (b.slow > 0 ? Ailing.SLOWED : 0) | (b.burnTime > 0 ? Ailing.BURNING : 0),
      },
    })));
    this.turrets.write(w, arena.turrets.map((t) => ({ id: t.id, row: t })));
    this.mines.write(w, arena.mines.map((m) => ({ id: m.id, row: { slot: m.slot, x: m.x, y: m.y, armed: m.arming > 0 ? 0 : 1 } })));
    this.shots.write(w, arena.projectiles.map((p) => ({
      id: p.id, row: { ...p, kind: PROJECTILE_KINDS.indexOf(p.kind), owner: p.ownerId },
    })));
    writeEvents(w, this.events);
    this.events = [];
    return w.finish();
  }
}
