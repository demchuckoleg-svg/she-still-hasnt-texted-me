export type BotKind =
  | 'chaser' | 'gunner' | 'bomber' | 'golem' | 'dummy'
  | 'mite' | 'brute' | 'sniper' | 'bulwark' | 'splitter' | 'mender' | 'queen';
/** Order matters: the index is what travels to clients. */
export const BOT_KINDS: readonly BotKind[] = [
  'chaser', 'gunner', 'bomber', 'golem', 'dummy', 'mite', 'brute', 'sniper', 'bulwark', 'splitter', 'mender', 'queen',
];

export interface BotDef {
  hp: number;
  speed: number;
  radius: number;
  damage: number;
  /** Distance at which it starts its attack. */
  attackRange: number;
  windup: number;
  recover: number;
  /** Too heavy to shove or hook. */
  heavy: boolean;
  /** How much of a wave's strength it takes up; a chaser is 1. Also what it pays. */
  cost: number;
}

export const BOTS: Record<BotKind, BotDef> = {
  chaser: { hp: 30, speed: 3.6, radius: 0.56, damage: 12, attackRange: 2.3, windup: 0.38, recover: 0.65, heavy: false, cost: 1 },
  gunner: { hp: 48, speed: 2.3, radius: 0.66, damage: 14, attackRange: 7.5, windup: 0.7, recover: 1.1, heavy: false, cost: 1.2 },
  bomber: { hp: 24, speed: 4.3, radius: 0.55, damage: 24, attackRange: 1.8, windup: 0.6, recover: 0, heavy: false, cost: 1 },
  golem: { hp: 370, speed: 2.1, radius: 0.98, damage: 27, attackRange: 8, windup: 0.85, recover: 0.9, heavy: true, cost: 6 },
  /** Stands in the hub and takes it. */
  dummy: { hp: 100, speed: 0, radius: 0.6, damage: 0, attackRange: 0, windup: 0, recover: 0, heavy: true, cost: 0 },
  /** Tiny and weak, but never alone. */
  mite: { hp: 9, speed: 4.2, radius: 0.34, damage: 5, attackRange: 1.6, windup: 0.32, recover: 0.7, heavy: false, cost: 0.34 },
  /** Slow wall of iron that slams the floor. */
  brute: { hp: 165, speed: 2.3, radius: 0.86, damage: 22, attackRange: 2.1, windup: 0.75, recover: 0.9, heavy: true, cost: 3.2 },
  /** Aims for a long moment, then hits from across the room. */
  sniper: { hp: 34, speed: 2.4, radius: 0.55, damage: 22, attackRange: 12, windup: 1.25, recover: 1.7, heavy: false, cost: 1.5 },
  /** Carries a door. Shots from the front barely scratch it. */
  bulwark: { hp: 54, speed: 2.5, radius: 0.7, damage: 14, attackRange: 2.2, windup: 0.45, recover: 0.8, heavy: false, cost: 2.3 },
  /** Bursts into mites. */
  splitter: { hp: 58, speed: 2.8, radius: 0.68, damage: 12, attackRange: 2.2, windup: 0.42, recover: 0.7, heavy: false, cost: 2.4 },
  /** Repairs the others. Kill it first. */
  mender: { hp: 44, speed: 2.6, radius: 0.55, damage: 8, attackRange: 7, windup: 0.9, recover: 1.3, heavy: false, cost: 1.6 },
  /** The other boss: keeps making mites. */
  queen: { hp: 350, speed: 1.8, radius: 1.05, damage: 23, attackRange: 9, windup: 0.95, recover: 1.1, heavy: true, cost: 6 },
};

export function isBoss(kind: BotKind): boolean {
  return kind === 'golem' || kind === 'queen';
}

export const LUNGE_SPEED = 10;
export const LUNGE_TIME = 0.24;
export const BOLT_SPEED = 8;
export const BOLT_RANGE = 11;
export const SPAWN_TIME = 0.8;
export const BOMB_RADIUS = 2.3;
/** Inside this distance the golem slams the floor; beyond it, it fires a fan of bolts. */
export const SLAM_RADIUS = 3.6;
export const BRUTE_SLAM = 2.7;
export const SNIPER_SPEED = 20;
export const SNIPER_RANGE = 16;
export const MEND_RADIUS = 5;
/** Share of max health a mender gives back. */
export const MEND_SHARE = 0.25;
/** Damage a bulwark takes through its shield, and half the angle it covers. */
export const BULWARK_LEAK = 0.25;
export const BULWARK_ARC = 1.05;
export const SPLIT_INTO = 3;
export const QUEEN_BROOD = 4;
/** The boss leads every wave that divides by this. */
export const BOSS_EVERY = 10;
