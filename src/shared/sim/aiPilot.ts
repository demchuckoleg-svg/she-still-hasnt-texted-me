import type { ArenaMap } from '../data/maps';
import type { ModuleId } from '../data/parts';
import type { Arena } from './arena';
import { FlowField } from './flowField';
import { angleDelta, hasLineOfSight } from './geometry';
import { Rng } from './rng';
import { IDLE_INPUT, type InputCmd, type Robot } from './types';

/** Plays a robot with the same inputs a person has. Fills lobbies, practice and automated tests. */
export class AiPilot {
  private readonly rng: Rng;
  private flow: FlowField | null = null;
  private map: ArenaMap | null = null;
  private strafe = 1;
  private wobble = 0;
  private clock = 0;

  constructor(seed: number) {
    this.rng = new Rng(seed);
  }

  /** Walks to a spot and stays there. */
  goTo(arena: Arena, me: Robot, to: { x: number; y: number }): InputCmd {
    this.clock++;
    this.learn(arena);
    const gap = Math.hypot(to.x - me.x, to.y - me.y);
    if (gap < 1) return { ...IDLE_INPUT, aim: me.aim };
    if (this.clock % 8 === 1) this.flow!.rebuild([to]);
    const step = hasLineOfSight(me, to, arena.map, 0.7) ? to : (this.flow!.next(me) ?? to);
    const dx = step.x - me.x;
    const dy = step.y - me.y;
    const len = Math.hypot(dx, dy) || 1;
    return { ...IDLE_INPUT, moveX: dx / len, moveY: dy / len, aim: Math.atan2(dy, dx) };
  }

  private learn(arena: Arena): void {
    if (this.map === arena.map) return;
    this.map = arena.map;
    this.flow = new FlowField(arena.map);
  }

  think(arena: Arena, me: Robot): InputCmd {
    this.clock++;
    this.learn(arena);
    if (this.clock % 25 === 0) {
      if (this.rng.next() < 0.5) this.strafe = -this.strafe;
      this.wobble = this.rng.range(-0.13, 0.13);
    }

    let target: { x: number; y: number; vx: number; vy: number } | null = null;
    let dist = Infinity;
    const consider = (e: { x: number; y: number; vx: number; vy: number }) => {
      const d = Math.hypot(e.x - me.x, e.y - me.y);
      if (d < dist) {
        dist = d;
        target = e;
      }
    };
    for (const b of arena.bots) if (b.state !== 'spawn') consider(b);
    for (const r of arena.robots) if (r !== me && r.alive) consider(r);

    const cx = arena.map.width / 2 - me.x;
    const cy = arena.map.height / 2 - me.y;
    const fromCentre = Math.hypot(cx, cy);
    const out: InputCmd = { ...IDLE_INPUT, aim: me.aim };
    if (!target) {
      if (fromCentre > 3) Object.assign(out, { moveX: cx / fromCentre, moveY: cy / fromCentre });
      return out;
    }

    const t = target as { x: number; y: number; vx: number; vy: number };
    const s = me.stats;
    const flight = dist / s.shotSpeed;
    const want = Math.atan2(t.y + t.vy * flight * 0.7 - me.y, t.x + t.vx * flight * 0.7 - me.x) + this.wobble;
    out.aim = me.aim + angleDelta(me.aim, want) * 0.45;
    const sees = hasLineOfSight(me, t, arena.map, 0.2);
    const comfort = Math.min(6, s.range * 0.6 + s.shotRadius);
    let mx: number;
    let my: number;
    if (!sees) {
      if (this.clock % 8 === 0) this.flow!.rebuild([t]);
      const step = this.flow!.next(me) ?? t;
      mx = step.x - me.x;
      my = step.y - me.y;
    } else {
      const push = dist > comfort ? 1 : dist < comfort * 0.65 ? -1 : 0;
      const ux = (t.x - me.x) / (dist || 1);
      const uy = (t.y - me.y) / (dist || 1);
      mx = ux * push - uy * this.strafe * 0.8;
      my = uy * push + ux * this.strafe * 0.8;
      const aimed = Math.abs(angleDelta(out.aim, want)) < 0.2;
      out.fire = aimed && dist < s.range + 0.5 && this.rng.next() < 0.3;
    }
    if (fromCentre > arena.steam - 2) {
      mx = cx;
      my = cy;
    }
    const threatened = arena.projectiles.some(
      (p) => p.team !== me.team && Math.hypot(p.x - me.x, p.y - me.y) < 2.2 && (me.x - p.x) * p.vx + (me.y - p.y) * p.vy > 0,
    );
    [out.modA, out.modB] = s.modules.map((m) => this.wantsModule(m?.id, dist, sees, threatened, me)) as [boolean, boolean];
    const len = Math.hypot(mx, my) || 1;
    out.moveX = mx / len;
    out.moveY = my / len;
    return out;
  }

  private wantsModule(id: ModuleId | undefined, dist: number, sees: boolean, threatened: boolean, me: Robot): boolean {
    if (id === 'dash') return threatened && this.rng.next() < 0.12;
    if (id === 'refill') return me.charges === 0 && dist < 9;
    if (!id || this.rng.next() > 0.08) return false;
    if (id === 'repair') return me.hp < me.maxHp * 0.6;
    if (id === 'mine') return dist < 6;
    if (id === 'thunder') return dist < 10;
    if (id === 'drain' || id === 'magnet') return dist < 6;
    if (!sees) return false;
    if (id === 'cryo' || id === 'nova' || id === 'blades' || id === 'ram') return dist < 4;
    if (id === 'tesla') return dist < 3;
    if (id === 'hook') return dist > 3 && dist < 8;
    if (id === 'shield') return dist < 5;
    return dist < 7.5;
  }
}
