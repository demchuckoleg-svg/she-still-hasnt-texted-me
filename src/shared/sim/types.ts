import type { BotKind } from '../data/bots';
import type { Stats } from '../data/parts';

export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;

/** Bots share this team. Every robot fights for itself on team `slot + 1`. */
export const BOT_TEAM = 0;

export interface InputCmd {
  seq: number;
  moveX: number;
  moveY: number;
  aim: number;
  fire: boolean;
  dash: boolean;
  modA: boolean;
  modB: boolean;
}

export const IDLE_INPUT: InputCmd = {
  seq: 0, moveX: 0, moveY: 0, aim: 0, fire: false, dash: false, modA: false, modB: false,
};

/** Everything about your own robot that your client predicts ahead of the server. */
export interface PilotState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  dashTimer: number;
  dashCooldown: number;
  dashX: number;
  dashY: number;
  /** Seconds left unable to act. */
  stun: number;
  /** Shove velocity from hooks and shockwaves; fades quickly. */
  kx: number;
  ky: number;
  charges: number;
  reloadTimer: number;
  fireTimer: number;
  /** Remembers a trigger pull briefly so one that lands between shots isn't lost. */
  fireBuffer: number;
  cdA: number;
  cdB: number;
}

export interface Robot extends PilotState {
  id: number;
  /** Player seat, 0-7. */
  slot: number;
  team: number;
  stats: Stats;
  aim: number;
  hp: number;
  maxHp: number;
  shield: number;
  shieldTimer: number;
  alive: boolean;
  damageDealt: number;
  kills: number;
  /** Tick it died on, or -1. */
  diedAt: number;
}

export type BotState = 'spawn' | 'move' | 'windup' | 'lunge' | 'recover';
export const BOT_STATES: readonly BotState[] = ['spawn', 'move', 'windup', 'lunge', 'recover'];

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
  damage: number;
  state: BotState;
  timer: number;
  hasHit: boolean;
}

export interface Turret {
  id: number;
  slot: number;
  team: number;
  x: number;
  y: number;
  aim: number;
  hp: number;
  life: number;
  fireTimer: number;
  damage: number;
}

export type ProjectileKind = 'rivet' | 'bolt' | 'orb' | 'saw' | 'hook' | 'slug';
export const PROJECTILE_KINDS: readonly ProjectileKind[] = ['rivet', 'bolt', 'orb', 'saw', 'hook', 'slug'];

/** Flies in straight lines, so clients only need its last turning point (`ox`, `oy`, `born`). */
export interface Projectile {
  id: number;
  kind: ProjectileKind;
  ownerId: number;
  team: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ox: number;
  oy: number;
  born: number;
  radius: number;
  damage: number;
  /** Units it can still travel. */
  range: number;
  chains: number;
  bounces: number;
  /** Which trigger pull and pellet made it, so the shooter can match it to a predicted one. */
  shot: number;
  pellet: number;
  /** Targets already cut since the last bounce. */
  cut: number[];
}

export type SimEvent =
  | { type: 'shot'; ownerId: number; x: number; y: number; angle: number; kind: ProjectileKind }
  | { type: 'hit'; targetId: number; sourceId: number; x: number; y: number; damage: number; angle: number }
  | { type: 'impact'; x: number; y: number; angle: number; kind: ProjectileKind }
  | { type: 'death'; targetId: number; x: number; y: number; big: number }
  | { type: 'dash'; ownerId: number; x: number; y: number }
  | { type: 'arc'; x: number; y: number; x2: number; y2: number }
  | { type: 'wave'; ownerId: number; x: number; y: number; radius: number }
  | { type: 'shield'; ownerId: number; x: number; y: number };
