import { BOMB_RADIUS, BOTS, BULWARK_ARC, BULWARK_LEAK, isBoss, SPAWN_TIME, SPLIT_INTO, type BotKind } from '../data/bots';
import type { ArenaMap } from '../data/maps';
import { WEAPONS, type ModuleStats, type Stats } from '../data/parts';
import { separateBots, stepBot } from './botAI';
import { FlowField } from './flowField';
import { angleDelta, hasLineOfSight, insideBlock, segmentDistSq } from './geometry';
import { frozenInput, newPilot, RAM_TIME, SHOVE_FADE, stepPilot, weaponShots } from './pilot';
import { Rng } from './rng';
import {
  BOT_TEAM, DT, IDLE_INPUT,
  type Bot, type Burning, type InputCmd, type Mine, type Projectile, type ProjectileKind, type Robot, type SimEvent, type Turret,
} from './types';

const FLOW_REBUILD_TICKS = 6;
/** Robots hurt each other far less than they hurt bots, so fights last seconds, not a blink. */
export const PVP_DAMAGE = 0.42;
const PVP_LIFESTEAL = 0.5;
const SHIELD_TIME = 3;
const TURRET_LIFE = 8;
const TURRET_RANGE = 7.5;
const TURRET_RADIUS = 0.45;
const SHOCK_RADIUS = 3.4;
const CHAIN_RANGE = 4;
const MINE_TRIGGER = 1.5;
const MINE_BLAST = 2.4;
const MAX_MINES = 3;
const ROCKET_SIGHT = 9;
const ROCKET_TURN = 5.5;
const BURN_TIME = 2;
/** Fire bites a few times a second rather than every tick. */
const BURN_TICKS = 10;
const CRYO_RADIUS = 4.2;
const DRAIN_RANGE = 6.5;
const MAGNET_RANGE = 8;
const THUNDER_RANGE = 11;
const POP_RADIUS = 1.9;
const KICKSTART_TIME = 8;
const REVIVE_SHARE = 0.25;

/** What a blast or shot does besides damage. */
interface HitExtras {
  /** Hurts bots even when a bot caused it. */
  wild?: boolean;
  pvp?: number;
  burn?: number;
  slow?: number;
}

/** Friendly fire is off within a team. */
export function canDamage(sourceTeam: number, targetTeam: number): boolean {
  return sourceTeam !== targetTeam;
}

interface Hittable {
  id: number;
  x: number;
  y: number;
}

/** One headless fight: robots, bots, projectiles and a map, advanced in fixed ticks. */
export class Arena {
  tick = 0;
  /** Countdown: robots can look around, nothing else happens. */
  frozen = false;
  /** The hub: weapons work but nobody gets hurt. */
  peaceful = false;
  /** Safe radius around the map centre. Outside it, steam burns. */
  steam = Infinity;
  readonly robots: Robot[] = [];
  bots: Bot[] = [];
  turrets: Turret[] = [];
  mines: Mine[] = [];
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

  addRobot(slot: number, stats: Stats, x: number, y: number): Robot {
    const robot: Robot = {
      ...newPilot(x, y, stats),
      id: this.nextId++, slot, team: slot + 1, stats,
      aim: Math.atan2(this.map.height / 2 - y, this.map.width / 2 - x),
      hp: stats.maxHp, maxHp: stats.maxHp, shield: this.peaceful ? 0 : stats.kickstart, shieldTimer: KICKSTART_TIME,
      alive: true, damageDealt: 0, kills: 0, loot: 0, revived: false, diedAt: -1, burnRate: 0, burnTime: 0, burnBy: 0,
    };
    this.robots.push(robot);
    return robot;
  }

  removeRobot(robot: Robot): void {
    this.robots.splice(this.robots.indexOf(robot), 1);
    this.turrets = this.turrets.filter((t) => t.slot !== robot.slot);
    this.mines = this.mines.filter((m) => m.slot !== robot.slot);
  }

  /** Fits new stats to a robot that is already standing here. */
  refit(r: Robot, stats: Stats): void {
    r.stats = stats;
    r.hp = r.maxHp = stats.maxHp;
    r.charges = Math.min(r.charges, stats.charges);
  }

  spawnBot(kind: BotKind, x: number, y: number, hpScale = 1, damageScale = 1): Bot {
    const hp = Math.round(BOTS[kind].hp * hpScale);
    const bot: Bot = {
      id: this.nextId++, kind, x, y, vx: 0, vy: 0, aim: Math.PI / 2, hp, maxHp: hp,
      damage: BOTS[kind].damage * damageScale, state: 'spawn', timer: SPAWN_TIME, hasHit: false,
      slow: 0, burnRate: 0, burnTime: 0, burnBy: 0,
    };
    this.bots.push(bot);
    return bot;
  }

  /** Mites tumbling out of a bigger bot, as tough as the wave they are in. */
  hatch(from: Bot, count: number): void {
    const def = BOTS[from.kind];
    const first = this.rng.range(0, Math.PI * 2);
    for (let i = 0; i < count; i++) {
      const a = first + (i / count) * Math.PI * 2;
      const at = { x: from.x + Math.cos(a) * def.radius, y: from.y + Math.sin(a) * def.radius };
      if (this.map.blocks.some((b) => insideBlock(b, at.x, at.y, 0.35))) Object.assign(at, { x: from.x, y: from.y });
      const m = this.spawnBot('mite', at.x, at.y, isBoss(from.kind) ? 1.6 : from.maxHp / def.hp, from.damage / def.damage);
      m.timer = 0.3;
    }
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
    this.tick++;
    for (const r of this.robots) {
      if (!r.alive) continue;
      const input = inputs.get(r.id) ?? { ...IDLE_INPUT, aim: r.aim };
      this.stepRobot(r, this.frozen ? frozenInput(input) : input);
    }
    if (this.frozen) return;
    if (this.bots.length && this.tick % FLOW_REBUILD_TICKS === 0) this.flow.rebuild(this.robots.filter((r) => r.alive));
    if (this.tick % BURN_TICKS === 0) this.stepBurning();
    for (const b of this.bots) if (b.hp > 0) stepBot(this, b, DT);
    separateBots(this);
    for (const t of this.turrets) this.stepTurret(t);
    this.mines = this.mines.filter((m) => this.stepMine(m));
    this.projectiles = this.projectiles.filter((p) => this.stepProjectile(p));
    this.stepSteam();
    this.bots = this.bots.filter((b) => b.hp > 0);
    this.turrets = this.turrets.filter((t) => t.hp > 0 && t.life > 0);
  }

  private stepRobot(r: Robot, input: InputCmd): void {
    if (r.stun <= 0) r.aim = input.aim;
    if (!this.frozen) r.shieldTimer = Math.max(0, r.shieldTimer - DT);
    if (r.shieldTimer <= 0) r.shield = 0;
    const act = stepPilot(r, r.stats, input, this.map, DT);
    if (r.stats.regen > 0 && !this.frozen) r.hp = Math.min(r.maxHp, r.hp + r.stats.regen * DT);
    if (act.dashed) this.events.push({ type: 'dash', ownerId: r.id, x: r.x, y: r.y });
    if (act.fired) this.fireWeapon(r, input.seq);
    if (act.modA) this.useModule(r, r.stats.modules[0]!, input.seq);
    if (act.modB) this.useModule(r, r.stats.modules[1]!, input.seq);
  }

  private launch(
    kind: ProjectileKind, ownerId: number, team: number, x: number, y: number, vx: number, vy: number,
    radius: number, damage: number, range: number, extra: Partial<Projectile> = {},
  ): void {
    this.projectiles.push({
      id: this.nextId++, kind, ownerId, team, x, y, vx, vy, ox: x, oy: y, born: this.tick,
      radius, damage, range, chains: 0, bounces: 0, pierce: false, blast: 0, knock: 0, pvp: 1, burn: 0, slow: 0, returns: 0, shot: 0, pellet: 0, cut: [], ...extra,
    });
  }

  private fireWeapon(r: Robot, seq: number): void {
    const s = r.stats;
    const damage = s.damage * (r.hp < r.maxHp * 0.4 ? 1 + s.rage : 1);
    weaponShots(s, r.x, r.y, r.aim).forEach((p, pellet) => {
      if (pellet === 0) this.events.push({ type: 'shot', ownerId: r.id, x: p.x, y: p.y, angle: r.aim, kind: p.kind });
      this.launch(p.kind, r.id, r.team, p.x, p.y, p.vx, p.vy, s.shotRadius, damage, s.range, {
        // Sparks from ordinary shots come from every third pellet, or a spray would fill the screen.
        chains: WEAPONS[s.weapon].chains || pellet % 3 === 0 ? s.chains : 0, bounces: s.bounces, pierce: s.pierce, blast: s.blast, knock: s.knock, pvp: s.pvp,
        burn: s.burn, slow: s.slow, returns: s.returns ? s.range + 1 : 0, shot: seq & 0xffff, pellet,
      });
    });
  }

  /** Several shots at once from an ability. `turn` and `range` are per shot. */
  private volley(
    r: Robot, kind: ProjectileKind, shots: { turn: number; range: number }[], speed: number, radius: number, damage: number, seq: number, extra: Partial<Projectile>,
  ): void {
    shots.forEach(({ turn, range }, i) => {
      const a = r.aim + turn;
      const x = r.x + Math.cos(a) * 0.8;
      const y = r.y + Math.sin(a) * 0.8;
      this.events.push({ type: 'shot', ownerId: r.id, x, y, angle: a, kind });
      this.launch(kind, r.id, r.team, x, y, Math.cos(a) * speed, Math.sin(a) * speed, radius, damage, range, { shot: seq & 0xffff, pellet: 200 + i, ...extra });
    });
  }

  /** Every enemy within reach, nearest first, with one way to hurt either sort. */
  private enemiesNear(r: Robot, range: number): { e: Bot | Robot; d: number; heavy: boolean; hurt: (damage: number, angle: number) => boolean }[] {
    const bots = this.bots.filter((b) => b.hp > 0 && b.state !== 'spawn').map((b) => ({
      e: b as Bot | Robot, d: Math.hypot(b.x - r.x, b.y - r.y), heavy: BOTS[b.kind].heavy,
      hurt: (damage: number, angle: number) => {
        this.damageBot(b, damage, angle, r);
        return true;
      },
    }));
    const robots = this.robots.filter((o) => o.alive && canDamage(r.team, o.team)).map((o) => ({
      e: o as Bot | Robot, d: Math.hypot(o.x - r.x, o.y - r.y), heavy: false,
      hurt: (damage: number, angle: number) => this.damageRobot(o, damage, angle, r),
    }));
    return [...bots, ...robots].filter((t) => t.d < range).sort((a, b) => a.d - b.d);
  }

  private useModule(r: Robot, m: ModuleStats, seq: number): void {
    const ring = (n: number, range: number) => Array.from({ length: n }, (_, i) => ({ turn: (i / n) * Math.PI * 2, range }));
    const { fuse, split, ricochet, heat, chill } = r.stats;
    switch (m.id) {
      case 'dash':
        break;
      case 'refill':
        this.events.push({ type: 'boost', ownerId: r.id, x: r.x, y: r.y });
        break;
      case 'ram': {
        // A wide fist that travels with you.
        const a = Math.atan2(r.dashY, r.dashX);
        const speed = r.stats.dashSpeed;
        this.launch('punch', r.id, r.team, r.x, r.y, Math.cos(a) * speed, Math.sin(a) * speed, 0.95, m.power, speed * RAM_TIME + 1, {
          pierce: true, knock: 14, shot: seq & 0xffff, pellet: 200,
        });
        break;
      }
      case 'nova':
        this.volley(r, 'slug', ring(16 + split * 4, 6.5 + ricochet * 3), 15, 0.16, m.power, seq, { bounces: ricochet });
        break;
      case 'blades':
        this.volley(r, 'disc', ring(6 + split * 2, 4.6), 12, 0.36, m.power, seq, { pierce: true, returns: 5.4, bounces: ricochet });
        break;
      case 'barrage':
        this.volley(r, 'mortar', Array.from({ length: 5 + split }, (_, i) => ({ turn: 0, range: 2.6 + i * 1.7 })), 13, 0.26, m.power, seq, { blast: 1.6 * fuse });
        break;
      case 'flare':
        this.volley(r, 'shell', [{ turn: 0, range: 9 }], 13, 0.34, m.power, seq, { blast: 2.4 * fuse, burn: 1 + heat });
        break;
      case 'cryo':
        this.events.push({ type: 'wave', ownerId: r.id, x: r.x, y: r.y, radius: CRYO_RADIUS });
        for (const t of this.enemiesNear(r, CRYO_RADIUS)) if (t.hurt(m.power, Math.atan2(t.e.y - r.y, t.e.x - r.x))) this.afflict(t.e, 0, 2.5 + chill, r);
        break;
      case 'drain':
        for (const t of this.enemiesNear(r, DRAIN_RANGE).slice(0, 3)) {
          this.events.push({ type: 'arc', x: t.e.x, y: t.e.y, x2: r.x, y2: r.y });
          if (t.hurt(m.power, Math.atan2(t.e.y - r.y, t.e.x - r.x))) r.hp = Math.min(r.maxHp, r.hp + m.power * 0.3);
        }
        this.events.push({ type: 'heal', ownerId: r.id, x: r.x, y: r.y });
        break;
      case 'thunder': {
        const [t] = this.enemiesNear(r, THUNDER_RANGE).sort((a, b) => b.e.hp - a.e.hp);
        if (!t) break;
        this.events.push({ type: 'arc', x: r.x, y: r.y, x2: t.e.x, y2: t.e.y }, { type: 'blast', x: t.e.x, y: t.e.y, radius: 1 });
        t.hurt(m.power * ('slot' in t.e ? 0.75 : 1), Math.atan2(t.e.y - r.y, t.e.x - r.x));
        break;
      }
      case 'magnet': {
        const to = { x: r.x + Math.cos(r.aim) * 3.4, y: r.y + Math.sin(r.aim) * 3.4 };
        this.events.push({ type: 'wave', ownerId: r.id, x: to.x, y: to.y, radius: 3 });
        for (const t of this.enemiesNear(r, MAGNET_RANGE)) {
          const a = Math.atan2(to.y - t.e.y, to.x - t.e.x);
          const gap = Math.hypot(to.x - t.e.x, to.y - t.e.y);
          if (!t.hurt(m.power, a) || t.heavy) continue;
          if ('slot' in t.e) {
            t.e.kx = Math.cos(a) * Math.min(18, gap * SHOVE_FADE);
            t.e.ky = Math.sin(a) * Math.min(18, gap * SHOVE_FADE);
          } else {
            this.shoveBot(t.e, a, Math.min(30, gap * 8.5), 0.9);
          }
        }
        break;
      }
      case 'overclock':
        this.events.push({ type: 'boost', ownerId: r.id, x: r.x, y: r.y });
        break;
      case 'repair':
        r.hp = Math.min(r.maxHp, r.hp + m.power);
        this.events.push({ type: 'heal', ownerId: r.id, x: r.x, y: r.y });
        break;
      case 'mine': {
        const own = this.mines.filter((o) => o.slot === r.slot);
        if (own.length >= MAX_MINES) this.mines.splice(this.mines.indexOf(own[0]), 1);
        this.mines.push({ id: this.nextId++, slot: r.slot, team: r.team, x: r.x, y: r.y, arming: 0.6, life: 30, damage: m.power, blast: MINE_BLAST * fuse });
        break;
      }
      case 'rockets':
        for (let i = 0; i < 5 + split * 2; i++) {
          const a = r.aim + (i - 2 - split) * 0.42;
          const x = r.x + Math.cos(a) * 0.8;
          const y = r.y + Math.sin(a) * 0.8;
          this.events.push({ type: 'shot', ownerId: r.id, x, y, angle: a, kind: 'rocket' });
          this.launch('rocket', r.id, r.team, x, y, Math.cos(a) * 10, Math.sin(a) * 10, 0.2, m.power, 15, { blast: fuse, shot: seq & 0xffff, pellet: 200 + i });
        }
        break;
      case 'shield':
        r.shield = m.power;
        r.shieldTimer = SHIELD_TIME;
        this.events.push({ type: 'shield', ownerId: r.id, x: r.x, y: r.y });
        break;
      case 'turret': {
        const p = { x: r.x + Math.cos(r.aim) * 1.3, y: r.y + Math.sin(r.aim) * 1.3 };
        // Set it down beside you if there's a wall in the way.
        if (this.map.blocks.some((b) => insideBlock(b, p.x, p.y, 0.4))) Object.assign(p, { x: r.x, y: r.y });
        this.turrets.push({
          id: this.nextId++, slot: r.slot, team: r.team, x: p.x, y: p.y, aim: r.aim,
          hp: 40, life: TURRET_LIFE, fireTimer: 0.4, damage: m.power,
        });
        break;
      }
      case 'hook':
        this.events.push({ type: 'shot', ownerId: r.id, x: r.x, y: r.y, angle: r.aim, kind: 'hook' });
        this.launch('hook', r.id, r.team, r.x, r.y, Math.cos(r.aim) * 22, Math.sin(r.aim) * 22, 0.34, m.power, 8.5, {
          shot: seq & 0xffff, pellet: 255,
        });
        break;
      case 'tesla':
        this.events.push({ type: 'wave', ownerId: r.id, x: r.x, y: r.y, radius: SHOCK_RADIUS });
        for (const b of this.bots) {
          if (b.state === 'spawn' || Math.hypot(b.x - r.x, b.y - r.y) > SHOCK_RADIUS) continue;
          const a = Math.atan2(b.y - r.y, b.x - r.x);
          this.damageBot(b, m.power, a, r);
          this.shoveBot(b, a, 13, 0.6);
        }
        for (const o of this.robots) {
          if (!o.alive || !canDamage(r.team, o.team) || Math.hypot(o.x - r.x, o.y - r.y) > SHOCK_RADIUS) continue;
          const a = Math.atan2(o.y - r.y, o.x - r.x);
          if (!this.damageRobot(o, m.power, a, r)) continue;
          o.kx = Math.cos(a) * 14;
          o.ky = Math.sin(a) * 14;
        }
        for (const t of this.turrets) {
          if (canDamage(r.team, t.team) && Math.hypot(t.x - r.x, t.y - r.y) < SHOCK_RADIUS) this.damageTurret(t, m.power, 0, r);
        }
        break;
    }
  }

  private shoveBot(b: Bot, angle: number, speed: number, daze: number): void {
    if (BOTS[b.kind].heavy) return;
    b.vx = Math.cos(angle) * speed;
    b.vy = Math.sin(angle) * speed;
    b.state = 'recover';
    b.timer = daze;
  }

  /** Everything hostile in reach is hurt, less so at the edge. `wild` blasts hurt bots as well. */
  explode(x: number, y: number, radius: number, damage: number, team: number, source: Robot | null, { wild = false, pvp = 1, burn = 0, slow = 0 }: HitExtras = {}): void {
    this.events.push({ type: 'blast', x, y, radius });
    const reach = (e: Hittable, size: number) => {
      const d = Math.max(0, Math.hypot(e.x - x, e.y - y) - size);
      return d < radius ? damage * (1 - 0.5 * (d / radius)) : 0;
    };
    const angle = (e: Hittable) => Math.atan2(e.y - y, e.x - x);
    for (const r of this.robots) {
      const hurt = r.alive && canDamage(team, r.team) ? reach(r, r.stats.radius) : 0;
      if (hurt && this.damageRobot(r, hurt * pvp, angle(r), source)) this.afflict(r, hurt * pvp * burn, slow, source);
    }
    for (const t of this.turrets) {
      const hurt = canDamage(team, t.team) ? reach(t, TURRET_RADIUS) : 0;
      if (hurt) this.damageTurret(t, hurt, angle(t), source);
    }
    if (!wild && !canDamage(team, BOT_TEAM)) return;
    for (const b of this.bots) {
      const hurt = b.hp > 0 && b.state !== 'spawn' ? reach(b, BOTS[b.kind].radius) : 0;
      if (!hurt) continue;
      this.damageBot(b, hurt, angle(b), source);
      this.afflict(b, hurt * burn, slow, source);
    }
  }

  /** Sets a target on fire for `burn` damage in total, and slows it for `slow` seconds. */
  private afflict(e: Bot | Robot, burn: number, slow: number, by: Robot | null): void {
    if (e.hp <= 0 || this.peaceful) return;
    e.slow = Math.max(e.slow, slow);
    if (burn <= 0) return;
    // What is left of an old fire is spread out again, so stacking never adds free damage.
    e.burnRate = (e.burnRate * e.burnTime + burn) / BURN_TIME;
    e.burnTime = BURN_TIME;
    e.burnBy = by?.id ?? 0;
  }

  private stepBurning(): void {
    const step = BURN_TICKS * DT;
    const bite = (e: Burning): { damage: number; by: Robot | null } | null => {
      if (e.burnTime <= 0) return null;
      const damage = e.burnRate * Math.min(step, e.burnTime);
      e.burnTime = Math.max(0, e.burnTime - step);
      if (e.burnTime <= 0) e.burnRate = 0;
      return { damage, by: this.robots.find((r) => r.id === e.burnBy) ?? null };
    };
    for (const b of [...this.bots]) {
      const hit = b.hp > 0 ? bite(b) : null;
      if (hit) this.damageBot(b, hit.damage, 0, hit.by, true);
    }
    for (const r of this.robots) {
      const hit = r.alive ? bite(r) : null;
      if (hit) this.damageRobot(r, hit.damage, 0, hit.by, false);
    }
  }

  /** Lucky hits and bonuses against fresh or nearly broken targets. */
  private boosted(damage: number, target: { hp: number; maxHp: number }, source: Robot | null): number {
    if (!source) return damage;
    const { crit, opener, finisher } = source.stats;
    let out = damage;
    if (opener && target.hp > target.maxHp * 0.7) out *= 1 + opener;
    if (finisher && target.hp < target.maxHp * 0.35) out *= 1 + finisher;
    if (crit && this.rng.next() < crit) out *= 2;
    return out;
  }

  private scored(source: Robot | null): void {
    if (!source) return;
    source.kills++;
    if (source.alive && source.stats.eater) source.hp = Math.min(source.maxHp, source.hp + source.stats.eater);
  }

  private stepMine(m: Mine): boolean {
    m.arming = Math.max(0, m.arming - DT);
    m.life -= DT;
    if (m.arming > 0) return true;
    const near = (e: Hittable) => Math.hypot(e.x - m.x, e.y - m.y) < MINE_TRIGGER;
    const tripped = this.bots.some((b) => b.hp > 0 && b.state !== 'spawn' && near(b))
      || this.robots.some((r) => r.alive && canDamage(m.team, r.team) && near(r));
    if (!tripped) return m.life > 0;
    this.explode(m.x, m.y, m.blast, m.damage, m.team, this.robots.find((r) => r.slot === m.slot) ?? null);
    return false;
  }

  /** Turns a rocket toward the closest enemy. Its path restarts each tick, since clients assume straight lines. */
  private steerRocket(p: Projectile): void {
    let want: number | null = null;
    let bestD = ROCKET_SIGHT;
    const consider = (e: Hittable) => {
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d >= bestD) return;
      bestD = d;
      want = Math.atan2(e.y - p.y, e.x - p.x);
    };
    for (const b of this.bots) if (b.hp > 0 && b.state !== 'spawn') consider(b);
    for (const r of this.robots) if (r.alive && canDamage(p.team, r.team)) consider(r);
    if (want === null) return;
    const speed = Math.hypot(p.vx, p.vy);
    const at = Math.atan2(p.vy, p.vx);
    const turn = Math.max(-ROCKET_TURN * DT, Math.min(ROCKET_TURN * DT, angleDelta(at, want)));
    p.vx = Math.cos(at + turn) * speed;
    p.vy = Math.sin(at + turn) * speed;
    p.ox = p.x;
    p.oy = p.y;
    p.born = this.tick - 1;
  }

  fireBolt(bot: Bot, speed: number, range: number, turn = 0): void {
    const aim = bot.aim + turn;
    const muzzle = BOTS[bot.kind].radius + 0.1;
    const x = bot.x + Math.cos(aim) * muzzle;
    const y = bot.y + Math.sin(aim) * muzzle;
    this.events.push({ type: 'shot', ownerId: bot.id, x, y, angle: aim, kind: 'bolt' });
    this.launch('bolt', bot.id, BOT_TEAM, x, y, Math.cos(aim) * speed, Math.sin(aim) * speed, 0.24, bot.damage, range);
  }

  private stepTurret(t: Turret): void {
    t.life -= DT;
    t.fireTimer -= DT;
    let best: Hittable | null = null;
    let bestD = TURRET_RANGE;
    const consider = (e: Hittable) => {
      const d = Math.hypot(e.x - t.x, e.y - t.y);
      if (d < bestD && hasLineOfSight(t, e, this.map)) {
        bestD = d;
        best = e;
      }
    };
    for (const b of this.bots) if (b.hp > 0 && b.state !== 'spawn') consider(b);
    if (!this.peaceful) for (const r of this.robots) if (r.alive && canDamage(t.team, r.team)) consider(r);
    if (!best) return;
    const target = best as Hittable;
    t.aim = Math.atan2(target.y - t.y, target.x - t.x);
    if (t.fireTimer > 0) return;
    t.fireTimer = 0.34;
    const owner = this.robots.find((r) => r.slot === t.slot);
    const x = t.x + Math.cos(t.aim) * 0.6;
    const y = t.y + Math.sin(t.aim) * 0.6;
    this.events.push({ type: 'shot', ownerId: t.id, x, y, angle: t.aim, kind: 'slug' });
    this.launch('slug', owner?.id ?? t.id, t.team, x, y, Math.cos(t.aim) * 15, Math.sin(t.aim) * 15, 0.13, t.damage, TURRET_RANGE + 1);
  }

  private credit(source: Robot | null, dealt: number, pvp: boolean): void {
    if (!source) return;
    source.damageDealt += dealt;
    if (source.alive && source.stats.lifesteal > 0) {
      source.hp = Math.min(source.maxHp, source.hp + dealt * source.stats.lifesteal * (pvp ? PVP_LIFESTEAL : 1));
    }
  }

  /** Returns false if the robot dodged it. `source` is null for bots and steam. */
  damageRobot(r: Robot, raw: number, angle: number, source: Robot | null, dodgeable = true): boolean {
    if (this.peaceful || !r.alive || (dodgeable && r.dashTimer > 0)) return false;
    let damage = (source ? this.boosted(raw, r, source) * PVP_DAMAGE : raw) * r.stats.armor;
    const soaked = Math.min(r.shield, damage);
    r.shield -= soaked;
    damage = Math.min(damage - soaked, r.hp);
    r.hp -= damage;
    if (damage > 0) this.credit(source, damage, true);
    if (damage > 0 && source && r.stats.barbs > 0) this.damageRobot(source, damage * r.stats.barbs, angle, null, false);
    if (dodgeable) {
      this.events.push({ type: 'hit', targetId: r.id, sourceId: source?.id ?? 0, x: r.x, y: r.y, damage, angle });
    }
    if (r.hp <= 0.001 && r.stats.wind && !r.revived) {
      r.revived = true;
      r.hp = r.maxHp * REVIVE_SHARE;
      r.burnTime = 0;
      this.events.push({ type: 'heal', ownerId: r.id, x: r.x, y: r.y });
    }
    if (r.hp <= 0.001) {
      r.hp = 0;
      r.alive = false;
      r.diedAt = this.tick;
      this.scored(source);
      this.events.push({ type: 'death', targetId: r.id, x: r.x, y: r.y, big: 1 });
    }
    return true;
  }

  /** `burning` damage ignores shields and doesn't push. */
  damageBot(b: Bot, raw: number, angle: number, source: Robot | null, burning = false): void {
    if (b.hp <= 0) return;
    let damage = burning ? raw : this.boosted(raw, b, source);
    if (b.kind === 'bulwark' && !burning && b.state !== 'recover' && Math.abs(angleDelta(b.aim, angle + Math.PI)) < BULWARK_ARC) damage *= BULWARK_LEAK;
    if (b.kind === 'dummy') {
      this.events.push({ type: 'hit', targetId: b.id, sourceId: source?.id ?? 0, x: b.x, y: b.y, damage, angle });
      return;
    }
    this.credit(source, Math.min(b.hp, damage), false);
    b.hp -= damage;
    if (b.state !== 'lunge' && !burning) {
      b.vx += Math.cos(angle) * 1.6;
      b.vy += Math.sin(angle) * 1.6;
    }
    this.events.push({ type: 'hit', targetId: b.id, sourceId: source?.id ?? 0, x: b.x, y: b.y, damage, angle });
    if (b.hp <= 0) {
      this.scored(source);
      if (source) source.loot += BOTS[b.kind].cost;
      this.events.push({ type: 'death', targetId: b.id, x: b.x, y: b.y, big: isBoss(b.kind) ? 1 : 0 });
      if (b.kind === 'splitter') this.hatch(b, SPLIT_INTO);
      if (source?.stats.popper) this.explode(b.x, b.y, POP_RADIUS * source.stats.fuse, source.stats.popper, source.team, source);
      // Pop one in a crowd and the crowd goes with it.
      if (b.kind === 'bomber') this.explode(b.x, b.y, BOMB_RADIUS, b.damage, BOT_TEAM, source, { wild: true });
    }
  }

  private damageTurret(t: Turret, damage: number, angle: number, source: Robot | null): void {
    if (t.hp <= 0) return;
    t.hp -= damage;
    this.events.push({ type: 'hit', targetId: t.id, sourceId: source?.id ?? 0, x: t.x, y: t.y, damage, angle });
    if (t.hp <= 0) this.events.push({ type: 'death', targetId: t.id, x: t.x, y: t.y, big: 0 });
  }

  private stepProjectile(p: Projectile): boolean {
    if (p.kind === 'rocket') this.steerRocket(p);
    const flying = this.fly(p);
    if (!flying && p.blast > 0) {
      this.explode(p.x, p.y, p.blast, p.damage, p.team, this.robots.find((r) => r.id === p.ownerId) ?? null, p);
    }
    return flying;
  }

  /** Returns false once the projectile is spent. */
  private fly(p: Projectile): boolean {
    const ax = p.x;
    const ay = p.y;
    p.x += p.vx * DT;
    p.y += p.vy * DT;
    p.range -= Math.hypot(p.vx, p.vy) * DT;
    const angle = Math.atan2(p.vy, p.vx);
    const source = this.robots.find((r) => r.id === p.ownerId) ?? null;

    if (!this.hitTargets(p, ax, ay, angle, source)) return false;

    const { width, height, blocks } = this.map;
    const mx = (ax + p.x) / 2;
    const my = (ay + p.y) / 2;
    const solid = (x: number, y: number) =>
      x < 0 || y < 0 || x > width || y > height || blocks.some((b) => insideBlock(b, x, y));
    if (solid(p.x, p.y) || solid(mx, my)) {
      this.events.push({ type: 'impact', x: mx, y: my, angle, kind: p.kind });
      if (p.returns && p.bounces <= 0) {
        this.turnBack(p, ax, ay);
        return true;
      }
      if (p.bounces <= 0) {
        // Explode on the near side of the wall.
        p.x = ax;
        p.y = ay;
        return false;
      }
      p.bounces--;
      p.cut = [];
      const flipX = solid(p.x, ay);
      const flipY = solid(ax, p.y);
      if (flipX || !flipY) p.vx = -p.vx;
      if (flipY || !flipX) p.vy = -p.vy;
      p.x = p.ox = ax;
      p.y = p.oy = ay;
      p.born = this.tick;
    }
    if (p.range <= 0 && p.returns) this.turnBack(p, p.x, p.y);
    return p.range > 0;
  }

  private turnBack(p: Projectile, x: number, y: number): void {
    p.vx = -p.vx;
    p.vy = -p.vy;
    p.range = p.returns;
    p.returns = 0;
    p.cut = [];
    p.x = p.ox = x;
    p.y = p.oy = y;
    p.born = this.tick;
  }

  /** Damages whatever the projectile crossed this tick, nearest first. Returns false if that used it up. */
  private hitTargets(p: Projectile, ax: number, ay: number, angle: number, source: Robot | null): boolean {
    const crossed: { d: number; id: number; hit: () => void }[] = [];
    const test = (e: Hittable, radius: number, hit: () => void) => {
      const reach = radius + p.radius;
      if (p.cut.includes(e.id) || segmentDistSq(ax, ay, p.x, p.y, e.x, e.y) >= reach * reach) return;
      crossed.push({ d: (e.x - ax) ** 2 + (e.y - ay) ** 2, id: e.id, hit });
    };
    for (const r of this.robots) {
      if (!r.alive || r.dashTimer > 0 || !canDamage(p.team, r.team)) continue;
      test(r, r.stats.radius, () => {
        const landed = this.damageRobot(r, p.damage * p.pvp, angle, source);
        if (landed && p.knock) {
          r.kx = Math.cos(angle) * p.knock;
          r.ky = Math.sin(angle) * p.knock;
        }
        if (landed && p.kind === 'hook' && source) this.reel(r, source);
        if (landed) this.afflict(r, p.damage * p.pvp * p.burn, p.slow, source);
        if (p.chains) this.chain(p, r, source);
      });
    }
    for (const t of this.turrets) {
      if (t.hp > 0 && canDamage(p.team, t.team)) test(t, TURRET_RADIUS, () => this.damageTurret(t, p.damage, angle, source));
    }
    if (canDamage(p.team, BOT_TEAM)) {
      for (const b of this.bots) {
        if (b.hp <= 0 || b.state === 'spawn') continue;
        test(b, BOTS[b.kind].radius, () => {
          this.damageBot(b, p.damage, angle, source);
          this.afflict(b, p.damage * p.burn, p.slow, source);
          if (p.knock) this.shoveBot(b, angle, p.knock, 0.45);
          if (p.kind === 'hook' && source && !BOTS[b.kind].heavy) {
            const d = Math.max(0, Math.hypot(source.x - b.x, source.y - b.y) - 1.4);
            b.x -= Math.cos(angle) * d;
            b.y -= Math.sin(angle) * d;
            b.state = 'recover';
            b.timer = 0.8;
          }
          if (p.chains) this.chain(p, b, source);
        });
      }
    }
    if (!crossed.length) return true;
    if (p.blast > 0) return false;
    crossed.sort((a, b) => a.d - b.d);
    for (const c of p.pierce ? crossed : crossed.slice(0, 1)) {
      p.cut.push(c.id);
      c.hit();
    }
    return p.pierce;
  }

  /** Yanks a hooked robot toward the one who caught it. */
  private reel(target: Robot, by: Robot): void {
    const d = Math.hypot(by.x - target.x, by.y - target.y);
    // The shove fades each tick, so this start speed adds up to the gap and stops just short.
    const speed = (Math.max(0, d - 1.6) * (1 - Math.exp(-SHOVE_FADE * DT))) / DT;
    target.kx = ((by.x - target.x) / (d || 1)) * speed;
    target.ky = ((by.y - target.y) / (d || 1)) * speed;
    target.stun = Math.max(target.stun, 0.4);
  }

  private chain(p: Projectile, from: Hittable, source: Robot | null): void {
    const struck = new Set([from.id]);
    let at = from;
    let damage = p.damage;
    const reach = CHAIN_RANGE * (source?.stats.chainReach ?? 1);
    for (let i = 0; i < p.chains; i++) {
      damage *= 0.7;
      let next: { e: Hittable; hit: (a: number) => void } | null = null;
      let bestD = reach;
      const consider = (e: Hittable, hit: (a: number) => void) => {
        const d = Math.hypot(e.x - at.x, e.y - at.y);
        if (struck.has(e.id) || d >= bestD) return;
        bestD = d;
        next = { e, hit };
      };
      for (const b of this.bots) if (b.hp > 0 && b.state !== 'spawn') consider(b, (a) => this.damageBot(b, damage, a, source));
      for (const r of this.robots) if (r.alive && canDamage(p.team, r.team)) consider(r, (a) => this.damageRobot(r, damage * p.pvp, a, source));
      if (!next) return;
      const { e, hit } = next as { e: Hittable; hit: (a: number) => void };
      this.events.push({ type: 'arc', x: at.x, y: at.y, x2: e.x, y2: e.y });
      struck.add(e.id);
      hit(Math.atan2(e.y - at.y, e.x - at.x));
      at = e;
    }
  }

  private stepSteam(): void {
    if (!Number.isFinite(this.steam)) return;
    for (const r of this.robots) {
      if (!r.alive || Math.hypot(r.x - this.map.width / 2, r.y - this.map.height / 2) <= this.steam) continue;
      // Ignores shields and dashes; hurts more as the circle shrinks.
      const rate = 0.1 + 0.25 * Math.max(0, 1 - this.steam / 12);
      const shield = r.shield;
      r.shield = 0;
      this.damageRobot(r, r.maxHp * rate * DT, 0, null, false);
      r.shield = shield;
    }
  }
}
