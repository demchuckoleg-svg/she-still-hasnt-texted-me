import {
  BOLT_RANGE, BOLT_SPEED, BOMB_RADIUS, BOTS, BRUTE_SLAM, isBoss, LUNGE_SPEED, LUNGE_TIME, MEND_RADIUS, MEND_SHARE,
  QUEEN_BROOD, SLAM_RADIUS, SNIPER_RANGE, SNIPER_SPEED,
} from '../data/bots';
import type { BotKind } from '../data/bots';
import type { Arena } from './arena';
import { angleDelta, hasLineOfSight, resolveCircle } from './geometry';
import { BOT_TEAM, type Bot, type Robot } from './types';

function nearestRobot(arena: Arena, bot: Bot): Robot | null {
  let best: Robot | null = null;
  let bestD = Infinity;
  for (const r of arena.robots) {
    if (!r.alive) continue;
    const d = (r.x - bot.x) ** 2 + (r.y - bot.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

function steer(bot: Bot, tx: number, ty: number, speed: number, dt: number): void {
  const k = 1 - Math.exp(-9 * dt);
  const d = Math.hypot(tx, ty) || 1;
  bot.vx += ((tx / d) * speed - bot.vx) * k;
  bot.vy += ((ty / d) * speed - bot.vy) * k;
}

function turnTo(bot: Bot, angle: number, rate: number, dt: number): void {
  const d = angleDelta(bot.aim, angle);
  const max = rate * dt;
  bot.aim += d > max ? max : d < -max ? -max : d;
}

const MAX_BROOD = 14;
/** These jump at you instead of shooting. */
const LUNGERS: ReadonlySet<BotKind> = new Set(['chaser', 'mite', 'bulwark', 'splitter']);

/** Repairs hurt bots nearby. Returns false if none needed it. */
function mend(arena: Arena, bot: Bot): boolean {
  let used = false;
  for (const b of arena.bots) {
    if (b === bot || b.hp <= 0 || b.hp >= b.maxHp || Math.hypot(b.x - bot.x, b.y - bot.y) > MEND_RADIUS) continue;
    b.hp = Math.min(b.maxHp, b.hp + b.maxHp * (isBoss(b.kind) ? 0.03 : MEND_SHARE));
    arena.events.push({ type: 'heal', ownerId: b.id, x: b.x, y: b.y });
    used = true;
  }
  return used;
}

function bossAttack(arena: Arena, bot: Bot, dist: number, angry: boolean): void {
  if (dist < SLAM_RADIUS) return arena.explode(bot.x, bot.y, SLAM_RADIUS, bot.damage, BOT_TEAM, null);
  if (bot.kind === 'queen' && arena.bots.filter((b) => b.kind === 'mite').length < MAX_BROOD && arena.rng.next() < 0.6) {
    return arena.hatch(bot, QUEEN_BROOD + (angry ? 2 : 0));
  }
  const side = angry ? 3 : 2;
  for (let i = -side; i <= side; i++) arena.fireBolt(bot, BOLT_SPEED * 0.85, BOLT_RANGE, i * 0.25);
}

export function stepBot(arena: Arena, bot: Bot, dt: number): void {
  const base = BOTS[bot.kind];
  // The boss loses its temper at half health.
  const angry = isBoss(bot.kind) && bot.hp < bot.maxHp / 2;
  const def = angry ? { ...base, speed: base.speed * 1.45, windup: base.windup * 0.65, recover: base.recover * 0.5 } : base;
  if (bot.kind === 'dummy') return;
  bot.timer = Math.max(0, bot.timer - dt);
  bot.slow = Math.max(0, bot.slow - dt);
  const speed = def.speed * (bot.slow > 0 ? (def.heavy ? 0.75 : 0.5) : 1);
  if (bot.state === 'spawn') {
    if (bot.timer <= 0) bot.state = 'move';
    return;
  }

  const target = nearestRobot(arena, bot);
  if (!target) {
    steer(bot, 0, 0, 0, dt);
  } else {
    const dx = target.x - bot.x;
    const dy = target.y - bot.y;
    const dist = Math.hypot(dx, dy);
    const toTarget = Math.atan2(dy, dx);

    switch (bot.state) {
      case 'move': {
        const sees = hasLineOfSight(bot, target, arena.map, 0.35);
        if (sees && dist < def.attackRange) {
          bot.state = 'windup';
          bot.timer = def.windup;
          break;
        }
        const step = sees ? null : arena.flow.next(bot);
        const gx = step ? step.x - bot.x : dx;
        const gy = step ? step.y - bot.y : dy;
        steer(bot, gx, gy, speed, dt);
        turnTo(bot, Math.atan2(gy, gx), 9, dt);
        break;
      }
      case 'windup':
        steer(bot, 0, 0, 0, dt);
        // Stops tracking just before it strikes, so a late sidestep works.
        if (bot.timer > (bot.kind === 'sniper' ? 0.3 : 0.14)) turnTo(bot, toTarget, 8, dt);
        if (bot.timer > 0) break;
        if (LUNGERS.has(bot.kind)) {
          bot.state = 'lunge';
          bot.timer = LUNGE_TIME;
          bot.hasHit = false;
          bot.vx = Math.cos(bot.aim) * LUNGE_SPEED;
          bot.vy = Math.sin(bot.aim) * LUNGE_SPEED;
        } else if (bot.kind === 'bomber') {
          bot.hp = 0;
          arena.events.push({ type: 'death', targetId: bot.id, x: bot.x, y: bot.y, big: 0 });
          arena.explode(bot.x, bot.y, BOMB_RADIUS, bot.damage, BOT_TEAM, null, { wild: true });
        } else {
          if (bot.kind === 'sniper') arena.fireBolt(bot, SNIPER_SPEED, SNIPER_RANGE);
          else if (bot.kind === 'brute') arena.explode(bot.x, bot.y, BRUTE_SLAM, bot.damage, BOT_TEAM, null);
          else if (isBoss(bot.kind)) bossAttack(arena, bot, dist, angry);
          else if (bot.kind !== 'mender' || !mend(arena, bot)) arena.fireBolt(bot, BOLT_SPEED, BOLT_RANGE);
          bot.state = 'recover';
          bot.timer = def.recover;
        }
        break;
      case 'lunge':
        if (!bot.hasHit) {
          for (const r of arena.robots) {
            if (!r.alive || Math.hypot(r.x - bot.x, r.y - bot.y) > def.radius + r.stats.radius + 0.1) continue;
            if (arena.damageRobot(r, bot.damage, bot.aim, null) && r.stats.barbs > 0) {
              arena.damageBot(bot, bot.damage * r.stats.barbs, bot.aim + Math.PI, r);
            }
            bot.hasHit = true;
            break;
          }
        }
        if (bot.timer <= 0) {
          bot.state = 'recover';
          bot.timer = def.recover;
        }
        break;
      case 'recover':
        // Gunners back off while reloading; chasers catch their breath.
        if ((bot.kind === 'gunner' || bot.kind === 'mender' || bot.kind === 'sniper') && dist < (bot.kind === 'sniper' ? 7 : 4.5)) steer(bot, -dx, -dy, speed, dt);
        else steer(bot, 0, 0, 0, dt);
        turnTo(bot, toTarget, 5, dt);
        if (bot.timer <= 0) bot.state = 'move';
        break;
    }
  }

  bot.x += bot.vx * dt;
  bot.y += bot.vy * dt;
  resolveCircle(bot, def.radius, arena.map);
}

/** Keeps bots from stacking into one blob. */
export function separateBots(arena: Arena): void {
  const bots = arena.bots;
  for (let i = 0; i < bots.length; i++) {
    const a = bots[i];
    if (a.state === 'spawn') continue;
    for (let j = i + 1; j < bots.length; j++) {
      const b = bots[j];
      if (b.state === 'spawn') continue;
      const min = BOTS[a.kind].radius + BOTS[b.kind].radius;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d >= min || d < 1e-6) continue;
      const push = (min - d) * 0.25;
      a.x -= (dx / d) * push;
      a.y -= (dy / d) * push;
      b.x += (dx / d) * push;
      b.y += (dy / d) * push;
    }
  }
  for (const b of bots) if (b.state !== 'spawn') resolveCircle(b, BOTS[b.kind].radius, arena.map);
}
