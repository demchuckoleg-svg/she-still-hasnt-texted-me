import { BOLT_RANGE, BOLT_SPEED, BOTS, LUNGE_SPEED, LUNGE_TIME } from '../data/bots';
import type { Arena } from './arena';
import { angleDelta, hasLineOfSight, resolveCircle } from './geometry';
import type { Bot, Robot } from './types';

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

export function stepBot(arena: Arena, bot: Bot, dt: number): void {
  const def = BOTS[bot.kind];
  bot.timer = Math.max(0, bot.timer - dt);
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
        steer(bot, gx, gy, def.speed, dt);
        turnTo(bot, Math.atan2(gy, gx), 9, dt);
        break;
      }
      case 'windup':
        steer(bot, 0, 0, 0, dt);
        // Stops tracking just before it strikes, so a late sidestep works.
        if (bot.timer > 0.14) turnTo(bot, toTarget, 8, dt);
        if (bot.timer > 0) break;
        if (bot.kind === 'chaser') {
          bot.state = 'lunge';
          bot.timer = LUNGE_TIME;
          bot.hasHit = false;
          bot.vx = Math.cos(bot.aim) * LUNGE_SPEED;
          bot.vy = Math.sin(bot.aim) * LUNGE_SPEED;
        } else {
          arena.fireBolt(bot, BOLT_SPEED, BOLT_RANGE);
          bot.state = 'recover';
          bot.timer = def.recover;
        }
        break;
      case 'lunge':
        if (!bot.hasHit) {
          for (const r of arena.robots) {
            if (!r.alive || Math.hypot(r.x - bot.x, r.y - bot.y) > def.radius + r.stats.radius + 0.1) continue;
            arena.damageRobot(r, bot.damage, bot.aim, null);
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
        if (bot.kind === 'gunner' && dist < 4.5) steer(bot, -dx, -dy, def.speed, dt);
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
