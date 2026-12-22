import type { BotKind } from '../data/bots';
import type { ChassisId } from '../data/parts';

export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;

/** Bots share this team. Robots in an FFA each get their own team number (>= 1). */
export const BOT_TEAM = 0;

export interface InputCmd {
  seq: number;
  moveX: number;
  moveY: number;
  aim: number;
  fire: boolean;
  dash: boolean;
}

export const IDLE_INPUT: InputCmd = { seq: 0, moveX: 0, moveY: 0, aim: 0, fire: false, dash: false };

/** The part of a robot that movement reads and writes, so a client can replay it for prediction. */
export interface MoveState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  dashTimer: number;
  dashCooldown: number;
  dashX: number;
  dashY: number;
}

export interface Robot extends MoveState {
  id: number;
  team: number;
  chassis: ChassisId;
  aim: number;
  hp: number;
  maxHp: number;
  charges: number;
  reloadTimer: number;
  fireTimer: number;
  /** Remembers a trigger pull briefly so one that lands between shots isn't lost. */
  fireBuffer: number;
  alive: boolean;
}

export type BotState = 'spawn' | 'move' | 'windup' | 'lunge' | 'recover';

export interface Bot {
  id: number;
  kind: BotKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  aim: number;
  hp: number;
  maxHp: number;
  state: BotState;
  timer: number;
  hasHit: boolean;
}

export type ProjectileKind = 'rivet' | 'bolt';

export interface Projectile {
  id: number;
  kind: ProjectileKind;
  ownerId: number;
  team: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  /** Units it can still travel. */
  range: number;
}

export type SimEvent =
  | { type: 'shot'; ownerId: number; x: number; y: number; angle: number; kind: ProjectileKind }
  | { type: 'hit'; targetId: number; x: number; y: number; damage: number; angle: number }
  | { type: 'impact'; x: number; y: number; angle: number; kind: ProjectileKind }
  | { type: 'death'; targetId: number; x: number; y: number }
  | { type: 'dash'; robotId: number; x: number; y: number };
