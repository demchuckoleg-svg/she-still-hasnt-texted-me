import type { ArenaMap } from '../data/maps';
import type { Stats } from '../data/parts';
import { resolveCircle } from './geometry';
import type { InputCmd, PilotState } from './types';

/** How quickly velocity follows the stick. Higher is snappier. */
const ACCEL = 16;
const FIRE_BUFFER = 0.2;
/** How fast shoves die out, per second. */
export const SHOVE_FADE = 7;

export interface PilotActions {
  dashed: boolean;
  fired: boolean;
  modA: boolean;
  modB: boolean;
}

export function newPilot(x: number, y: number, stats: Stats): PilotState {
  return {
    x, y, vx: 0, vy: 0, dashTimer: 0, dashCooldown: 0, dashX: 0, dashY: 0, stun: 0, kx: 0, ky: 0,
    charges: stats.charges, reloadTimer: 0, fireTimer: 0, fireBuffer: 0, cdA: 0, cdB: 0,
  };
}

/**
 * Advances one robot's movement, trigger and cooldowns by one tick. The server and the
 * predicting client both call this with the same inputs, so it must stay deterministic.
 */
export function stepPilot(s: PilotState, stats: Stats, input: InputCmd, map: ArenaMap, dt: number): PilotActions {
  const stunned = s.stun > 0;
  s.stun = Math.max(0, s.stun - dt);
  const out: PilotActions = { dashed: false, fired: false, modA: false, modB: false };

  let mx = stunned ? 0 : input.moveX;
  let my = stunned ? 0 : input.moveY;
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }

  s.dashCooldown = Math.max(0, s.dashCooldown - dt);
  if (input.dash && !stunned && s.dashCooldown <= 0 && s.dashTimer <= 0) {
    if (len > 0.15) {
      s.dashX = input.moveX / len;
      s.dashY = input.moveY / len;
    } else {
      s.dashX = Math.cos(input.aim);
      s.dashY = Math.sin(input.aim);
    }
    s.dashTimer = stats.dashTime;
    s.dashCooldown = stats.dashCooldown;
    out.dashed = true;
  }

  if (s.dashTimer > 0) {
    s.dashTimer = Math.max(0, s.dashTimer - dt);
    s.vx = s.dashX * stats.dashSpeed;
    s.vy = s.dashY * stats.dashSpeed;
  } else {
    const k = 1 - Math.exp(-ACCEL * dt);
    s.vx += (mx * stats.speed - s.vx) * k;
    s.vy += (my * stats.speed - s.vy) * k;
  }
  s.x += (s.vx + s.kx) * dt;
  s.y += (s.vy + s.ky) * dt;
  const fade = Math.exp(-SHOVE_FADE * dt);
  s.kx *= fade;
  s.ky *= fade;
  resolveCircle(s, stats.radius, map);

  if (s.charges < stats.charges) {
    s.reloadTimer += dt;
    if (s.reloadTimer >= stats.reload) {
      s.reloadTimer -= stats.reload;
      s.charges++;
    }
  } else {
    s.reloadTimer = 0;
  }
  s.fireTimer = Math.max(0, s.fireTimer - dt);
  s.fireBuffer = input.fire ? FIRE_BUFFER : Math.max(0, s.fireBuffer - dt);
  if (s.fireBuffer > 0 && s.fireTimer <= 0 && s.charges > 0 && !stunned) {
    s.fireBuffer = 0;
    s.fireTimer = stats.interval;
    s.charges--;
    out.fired = true;
  }

  s.cdA = Math.max(0, s.cdA - dt);
  s.cdB = Math.max(0, s.cdB - dt);
  const [a, b] = stats.modules;
  if (a && input.modA && s.cdA <= 0 && !stunned) {
    s.cdA = a.cooldown;
    out.modA = true;
  }
  if (b && input.modB && s.cdB <= 0 && !stunned) {
    s.cdB = b.cooldown;
    out.modB = true;
  }
  return out;
}

export interface ShotSpec {
  kind: 'rivet' | 'orb' | 'saw';
  x: number;
  y: number;
  vx: number;
  vy: number;
}

const SHOT_KIND = { rivet: 'rivet', arc: 'orb', saw: 'saw' } as const;

/** The projectiles one trigger pull makes. Shared so a client can draw its own shots at once. */
export function weaponShots(stats: Stats, x: number, y: number, aim: number): ShotSpec[] {
  const muzzle = stats.radius + 0.2;
  const px = x + Math.cos(aim) * muzzle;
  const py = y + Math.sin(aim) * muzzle;
  const out: ShotSpec[] = [];
  for (let i = 0; i < stats.pellets; i++) {
    const t = stats.pellets > 1 ? i / (stats.pellets - 1) - 0.5 : 0;
    const angle = aim + t * stats.spread;
    // Alternating speeds make the blast ragged without needing randomness.
    const speed = stats.shotSpeed * (stats.pellets > 1 ? 0.94 + 0.1 * ((i * 7) % 3) / 2 : 1);
    out.push({ kind: SHOT_KIND[stats.weapon], x: px, y: py, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed });
  }
  return out;
}

/** While a round counts down you can look around but not act. */
export function frozenInput(input: InputCmd): InputCmd {
  return { ...input, moveX: 0, moveY: 0, fire: false, dash: false, modA: false, modB: false };
}
