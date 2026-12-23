import type { ArenaMap } from '../data/maps';
import type { Stats } from '../data/parts';
import { resolveCircle } from './geometry';
import type { InputCmd, PilotState } from './types';

/** How quickly velocity follows the stick. Higher is snappier. */
const ACCEL = 16;
const FIRE_BUFFER = 0.2;
/** How fast shoves die out, per second. */
export const SHOVE_FADE = 7;

/** Ram is a fixed charge; only its hit gets stronger. */
export const RAM_TIME = 0.2;
/** Walking speed while slowed. */
export const SLOWED = 0.6;

export interface PilotActions {
  dashed: boolean;
  fired: boolean;
  modA: boolean;
  modB: boolean;
}

export function newPilot(x: number, y: number, stats: Stats): PilotState {
  return {
    x, y, vx: 0, vy: 0, dashTimer: 0, dashX: 0, dashY: 0, stun: 0, kx: 0, ky: 0,
    charges: stats.charges, reloadTimer: 0, fireTimer: 0, fireBuffer: 0, slow: 0, boost: 0, cdA: 0, cdB: 0,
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

  s.slow = Math.max(0, s.slow - dt);
  s.boost = Math.max(0, s.boost - dt);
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
  for (const m of [out.modA && a, out.modB && b]) {
    if (!m) continue;
    if (m.id === 'overclock') s.boost = m.power;
    if (m.id === 'refill') {
      s.boost = Math.max(s.boost, m.power);
      // Only ever one: a second free shot wins most duels by itself.
      s.charges = Math.min(stats.charges, s.charges + 1);
    }
    if (m.id !== 'dash' && m.id !== 'ram') continue;
    // A dash follows the stick, or the aim when standing still. A ram always goes where you aim.
    const steered = m.id === 'dash' && len > 0.15;
    s.dashX = steered ? input.moveX / len : Math.cos(input.aim);
    s.dashY = steered ? input.moveY / len : Math.sin(input.aim);
    s.dashTimer = m.id === 'dash' ? stats.dashTime * m.power : RAM_TIME;
    out.dashed = true;
  }

  if (s.dashTimer > 0) {
    s.dashTimer = Math.max(0, s.dashTimer - dt);
    s.vx = s.dashX * stats.dashSpeed;
    s.vy = s.dashY * stats.dashSpeed;
  } else {
    const speed = stats.speed * (s.boost > 0 ? 1.25 : 1) * (s.slow > 0 ? SLOWED : 1);
    const k = 1 - Math.exp(-ACCEL * dt);
    s.vx += (mx * speed - s.vx) * k;
    s.vy += (my * speed - s.vy) * k;
  }
  s.x += (s.vx + s.kx) * dt;
  s.y += (s.vy + s.ky) * dt;
  const fade = Math.exp(-SHOVE_FADE * dt);
  s.kx *= fade;
  s.ky *= fade;
  resolveCircle(s, stats.radius, map);

  if (s.charges < stats.charges) {
    s.reloadTimer += dt * (s.boost > 0 ? 1.8 : 1);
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
    s.fireTimer = stats.interval * (s.boost > 0 ? 0.75 : 1);
    s.charges--;
    out.fired = true;
  }

  return out;
}

export interface ShotSpec {
  kind: 'rivet' | 'orb' | 'saw' | 'shell' | 'lance' | 'punch' | 'hail' | 'flame' | 'mortar' | 'disc' | 'needle' | 'frost';
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export const SHOT_KIND = {
  rivet: 'rivet', arc: 'orb', saw: 'saw', shell: 'shell', lance: 'lance', fist: 'punch',
  hail: 'hail', flame: 'flame', mortar: 'mortar', disc: 'disc', needle: 'needle', frost: 'frost',
} as const;

/** The projectiles one trigger pull makes. Shared so a client can draw its own shots at once. */
export function weaponShots(stats: Stats, x: number, y: number, aim: number): ShotSpec[] {
  const muzzle = stats.radius + 0.2;
  const px = x + Math.cos(aim) * muzzle;
  const py = y + Math.sin(aim) * muzzle;
  const out: ShotSpec[] = [];
  for (let i = 0; i < stats.pellets; i++) {
    // A stream wobbles left and right instead of sweeping across.
    const place = stats.stagger ? (i * 3) % stats.pellets : i;
    const t = stats.pellets > 1 ? place / (stats.pellets - 1) - 0.5 : 0;
    const angle = aim + t * stats.spread;
    // Alternating speeds make the blast ragged without needing randomness.
    const speed = stats.shotSpeed * (stats.stagger ? 1 - (stats.stagger * i) / stats.pellets : stats.pellets > 1 ? 0.94 + 0.1 * ((i * 7) % 3) / 2 : 1);
    out.push({ kind: SHOT_KIND[stats.weapon], x: px, y: py, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed });
  }
  return out;
}

/** While a round counts down you can look around but not act. */
export function frozenInput(input: InputCmd): InputCmd {
  return { ...input, moveX: 0, moveY: 0, fire: false, modA: false, modB: false };
}
