import { BOTS, SPAWN_TIME, type BotKind } from '../data/bots';
import type { ArenaMap } from '../data/maps';
import { CHASSIS, RIVET, type ChassisId } from '../data/parts';
import { separateBots, stepBot } from './botAI';
import { FlowField } from './flowField';
import { insideBlock, segmentDistSq } from './geometry';
import { stepMovement } from './movement';
import { Rng } from './rng';
import {
  BOT_TEAM,
  DT,
  IDLE_INPUT,
  type Bot,
  type InputCmd,
  type Projectile,
  type Robot,
  type SimEvent,
} from './types';

const FIRE_BUFFER = 0.2;
const FLOW_REBUILD_TICKS = 6;

/** Friendly fire is off within a team. In waves every robot is on its own team against team 0. */
export function canDamage(sourceTeam: number, targetTeam: number): boolean {
  return sourceTeam !== targetTeam;
}

/** One headless fight: robots, bots, projectiles and a map, advanced in fixed ticks. */
export class Arena {
  tick = 0;
  readonly robots: Robot[] = [];
  bots: Bot[] = [];
  projectiles: Projectile[] = [];
  /** Things that happened since the caller last cleared it. */
  events: SimEvent[] = [];
  readonly flow: FlowField;
  readonly rng: Rng;
  private nextId = 1;

  constructor(readonly map: ArenaMap, seed: number) {
    this.rng = new Rng(seed);
    this.flow = new FlowField(map);
  }

  addRobot(chassis: ChassisId, team: number, x: number, y: number): Robot {
    const hp = CHASSIS[chassis].hp;
    const robot: Robot = {
      id: this.nextId++, team, chassis, x, y, vx: 0, vy: 0, aim: 0, hp, maxHp: hp,
      dashTimer: 0, dashCooldown: 0, dashX: 0, dashY: 0,
      charges: RIVET.charges, reloadTimer: 0, fireTimer: 0, fireBuffer: 0, alive: true,
    };
    this.robots.push(robot);
    return robot;
  }

  spawnBot(kind: BotKind, x: number, y: number): Bot {
    const hp = BOTS[kind].hp;
    const bot: Bot = {
      id: this.nextId++, kind, x, y, vx: 0, vy: 0, aim: Math.PI / 2, hp, maxHp: hp,
      state: 'spawn', timer: SPAWN_TIME, hasHit: false,
    };
    this.bots.push(bot);
    return bot;
  }

  /** A random open cell centre at least `minDist` from every living robot. */
  findSpawnPoint(minDist: number): { x: number; y: number } {
    let fallback = { x: 1.5, y: 1.5 };
    for (let i = 0; i < 40; i++) {
      const x = Math.floor(this.rng.range(1, this.map.width - 1)) + 0.5;
      const y = Math.floor(this.rng.range(1, this.map.height - 1)) + 0.5;
      if (this.map.blocks.some((b) => insideBlock(b, x, y, 0.4))) continue;
      fallback = { x, y };
      if (this.robots.every((r) => !r.alive || Math.hypot(r.x - x, r.y - y) >= minDist)) break;
    }
    return fallback;
  }

  step(inputs: ReadonlyMap<number, InputCmd>): void {
    if (this.tick % FLOW_REBUILD_TICKS === 0) this.flow.rebuild(this.robots.filter((r) => r.alive));
    this.tick++;
    for (const r of this.robots) if (r.alive) this.stepRobot(r, inputs.get(r.id) ?? { ...IDLE_INPUT, aim: r.aim });
    for (const b of this.bots) stepBot(this, b, DT);
    separateBots(this);
    this.stepProjectiles();
    this.bots = this.bots.filter((b) => b.hp > 0);
  }

  private stepRobot(r: Robot, input: InputCmd): void {
    r.aim = input.aim;
    if (stepMovement(r, r.chassis, input, this.map, DT)) {
      this.events.push({ type: 'dash', robotId: r.id, x: r.x, y: r.y });
    }

    if (r.charges < RIVET.charges) {
      r.reloadTimer += DT;
      if (r.reloadTimer >= RIVET.reload) {
        r.reloadTimer -= RIVET.reload;
        r.charges++;
      }
    } else {
      r.reloadTimer = 0;
    }

    r.fireTimer = Math.max(0, r.fireTimer - DT);
    r.fireBuffer = input.fire ? FIRE_BUFFER : Math.max(0, r.fireBuffer - DT);
    if (r.fireBuffer > 0 && r.fireTimer <= 0 && r.charges > 0) {
      r.fireBuffer = 0;
      r.fireTimer = RIVET.interval;
      r.charges--;
      this.fireRivets(r);
    }
  }

  private fireRivets(r: Robot): void {
    const muzzle = CHASSIS[r.chassis].radius + 0.25;
    const x = r.x + Math.cos(r.aim) * muzzle;
    const y = r.y + Math.sin(r.aim) * muzzle;
    this.events.push({ type: 'shot', ownerId: r.id, x, y, angle: r.aim, kind: 'rivet' });
    for (let i = 0; i < RIVET.pellets; i++) {
      const t = i / (RIVET.pellets - 1) - 0.5;
      const angle = r.aim + t * RIVET.spread;
      const speed = RIVET.speed * this.rng.range(0.93, 1.05);
      this.projectiles.push({
        id: this.nextId++, kind: 'rivet', ownerId: r.id, team: r.team, x, y,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        radius: RIVET.projectileRadius, damage: RIVET.damage, range: RIVET.range,
      });
    }
  }

  fireBolt(bot: Bot, damage: number, speed: number, range: number): void {
    const x = bot.x + Math.cos(bot.aim) * 0.6;
    const y = bot.y + Math.sin(bot.aim) * 0.6;
    this.events.push({ type: 'shot', ownerId: bot.id, x, y, angle: bot.aim, kind: 'bolt' });
    this.projectiles.push({
      id: this.nextId++, kind: 'bolt', ownerId: bot.id, team: BOT_TEAM, x, y,
      vx: Math.cos(bot.aim) * speed, vy: Math.sin(bot.aim) * speed, radius: 0.2, damage, range,
    });
  }

  damageRobot(r: Robot, damage: number, angle: number): void {
    if (!r.alive || r.dashTimer > 0) return;
    r.hp = Math.max(0, r.hp - damage);
    this.events.push({ type: 'hit', targetId: r.id, x: r.x, y: r.y, damage, angle });
    if (r.hp <= 0) {
      r.alive = false;
      this.events.push({ type: 'death', targetId: r.id, x: r.x, y: r.y });
    }
  }

  damageBot(b: Bot, damage: number, angle: number): void {
    if (b.hp <= 0) return;
    b.hp -= damage;
    if (b.state !== 'lunge') {
      b.vx += Math.cos(angle) * 1.6;
      b.vy += Math.sin(angle) * 1.6;
    }
    this.events.push({ type: 'hit', targetId: b.id, x: b.x, y: b.y, damage, angle });
    if (b.hp <= 0) this.events.push({ type: 'death', targetId: b.id, x: b.x, y: b.y });
  }

  private stepProjectiles(): void {
    this.projectiles = this.projectiles.filter((p) => this.stepProjectile(p));
  }

  /** Returns false once the projectile is spent. */
  private stepProjectile(p: Projectile): boolean {
    const ax = p.x;
    const ay = p.y;
    p.x += p.vx * DT;
    p.y += p.vy * DT;
    p.range -= Math.hypot(p.vx, p.vy) * DT;
    const angle = Math.atan2(p.vy, p.vx);

    // Hit whatever is closest to where the projectile started this tick.
    let hitRobot: Robot | null = null;
    let hitBot: Bot | null = null;
    let bestD = Infinity;
    for (const r of this.robots) {
      if (!r.alive || r.dashTimer > 0 || !canDamage(p.team, r.team)) continue;
      const reach = CHASSIS[r.chassis].radius + p.radius;
      const d = (r.x - ax) ** 2 + (r.y - ay) ** 2;
      if (d < bestD && segmentDistSq(ax, ay, p.x, p.y, r.x, r.y) < reach * reach) {
        bestD = d;
        hitRobot = r;
      }
    }
    if (canDamage(p.team, BOT_TEAM)) {
      for (const b of this.bots) {
        if (b.hp <= 0 || b.state === 'spawn') continue;
        const reach = BOTS[b.kind].radius + p.radius;
        const d = (b.x - ax) ** 2 + (b.y - ay) ** 2;
        if (d < bestD && segmentDistSq(ax, ay, p.x, p.y, b.x, b.y) < reach * reach) {
          bestD = d;
          hitBot = b;
          hitRobot = null;
        }
      }
    }
    if (hitBot) this.damageBot(hitBot, p.damage, angle);
    else if (hitRobot) this.damageRobot(hitRobot, p.damage, angle);
    if (hitBot || hitRobot) return false;

    const { width, height, blocks } = this.map;
    const outside = p.x < 0 || p.y < 0 || p.x > width || p.y > height;
    const mx = (ax + p.x) / 2;
    const my = (ay + p.y) / 2;
    if (outside || blocks.some((b) => insideBlock(b, p.x, p.y) || insideBlock(b, mx, my))) {
      this.events.push({ type: 'impact', x: mx, y: my, angle, kind: p.kind });
      return false;
    }
    return p.range > 0;
  }
}
