export type BotKind = 'chaser' | 'gunner';

export interface BotDef {
  hp: number;
  speed: number;
  radius: number;
  damage: number;
  /** Distance at which it starts its attack. */
  attackRange: number;
  windup: number;
  recover: number;
}

export const BOTS: Record<BotKind, BotDef> = {
  chaser: { hp: 30, speed: 3.6, radius: 0.42, damage: 12, attackRange: 2.1, windup: 0.38, recover: 0.65 },
  gunner: { hp: 48, speed: 2.3, radius: 0.5, damage: 14, attackRange: 7.5, windup: 0.7, recover: 1.1 },
};

export const LUNGE_SPEED = 10;
export const LUNGE_TIME = 0.24;
export const BOLT_SPEED = 8;
export const BOLT_RANGE = 11;
export const SPAWN_TIME = 0.8;
