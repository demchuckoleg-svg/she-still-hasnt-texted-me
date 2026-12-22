export type BotKind = 'chaser' | 'gunner' | 'bomber' | 'golem' | 'dummy';
export const BOT_KINDS: readonly BotKind[] = ['chaser', 'gunner', 'bomber', 'golem', 'dummy'];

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
}

export const BOTS: Record<BotKind, BotDef> = {
  chaser: { hp: 30, speed: 3.6, radius: 0.56, damage: 12, attackRange: 2.3, windup: 0.38, recover: 0.65, heavy: false },
  gunner: { hp: 48, speed: 2.3, radius: 0.66, damage: 14, attackRange: 7.5, windup: 0.7, recover: 1.1, heavy: false },
  bomber: { hp: 24, speed: 4.3, radius: 0.55, damage: 24, attackRange: 1.8, windup: 0.6, recover: 0, heavy: false },
  golem: { hp: 420, speed: 2.1, radius: 0.98, damage: 27, attackRange: 8, windup: 0.85, recover: 0.9, heavy: true },
  /** Stands in the hub and takes it. */
  dummy: { hp: 100, speed: 0, radius: 0.6, damage: 0, attackRange: 0, windup: 0, recover: 0, heavy: true },
};

export const LUNGE_SPEED = 10;
export const LUNGE_TIME = 0.24;
export const BOLT_SPEED = 8;
export const BOLT_RANGE = 11;
export const SPAWN_TIME = 0.8;
export const BOMB_RADIUS = 2.3;
/** Inside this distance the golem slams the floor; beyond it, it fires a fan of bolts. */
export const SLAM_RADIUS = 3.6;
/** The boss leads every wave that divides by this. */
export const BOSS_EVERY = 10;
