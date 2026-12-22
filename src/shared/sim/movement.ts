import type { ArenaMap } from '../data/maps';
import { CHASSIS, type ChassisId } from '../data/parts';
import { resolveCircle } from './geometry';
import type { InputCmd, MoveState } from './types';

/** How quickly velocity follows the stick. Higher is snappier. */
const ACCEL = 16;

/**
 * Advances one robot by one tick. Pure apart from writing `s`: the server and the
 * predicting client both call this, so they must agree exactly.
 * Returns true on the tick a dash starts.
 */
export function stepMovement(s: MoveState, chassis: ChassisId, input: InputCmd, map: ArenaMap, dt: number): boolean {
  const def = CHASSIS[chassis];
  let mx = input.moveX;
  let my = input.moveY;
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }

  s.dashCooldown = Math.max(0, s.dashCooldown - dt);
  let started = false;
  if (input.dash && s.dashCooldown <= 0 && s.dashTimer <= 0) {
    if (len > 0.15) {
      s.dashX = input.moveX / len;
      s.dashY = input.moveY / len;
    } else {
      s.dashX = Math.cos(input.aim);
      s.dashY = Math.sin(input.aim);
    }
    s.dashTimer = def.dashTime;
    s.dashCooldown = def.dashCooldown;
    started = true;
  }

  if (s.dashTimer > 0) {
    s.dashTimer = Math.max(0, s.dashTimer - dt);
    s.vx = s.dashX * def.dashSpeed;
    s.vy = s.dashY * def.dashSpeed;
  } else {
    const k = 1 - Math.exp(-ACCEL * dt);
    s.vx += (mx * def.speed - s.vx) * k;
    s.vy += (my * def.speed - s.vy) * k;
  }

  s.x += s.vx * dt;
  s.y += s.vy * dt;
  resolveCircle(s, def.radius, map);
  return started;
}
