export type ChassisId = 'scout' | 'automaton' | 'boiler';

export interface ChassisDef {
  name: string;
  blurb: string;
  hp: number;
  speed: number;
  radius: number;
  dashSpeed: number;
  dashTime: number;
  dashCooldown: number;
}

export const CHASSIS: Record<ChassisId, ChassisDef> = {
  scout: {
    name: 'Scout',
    blurb: 'Fast and fragile. Dashes often.',
    hp: 100, speed: 6.2, radius: 0.5, dashSpeed: 19, dashTime: 0.17, dashCooldown: 2.2,
  },
  automaton: {
    name: 'Automaton',
    blurb: 'Balanced. Good at everything.',
    hp: 130, speed: 5.4, radius: 0.55, dashSpeed: 17, dashTime: 0.17, dashCooldown: 3,
  },
  boiler: {
    name: 'Boiler',
    blurb: 'Slow and tough. Built like a stove.',
    hp: 175, speed: 4.6, radius: 0.65, dashSpeed: 14, dashTime: 0.2, dashCooldown: 3.8,
  },
};

export type WeaponId = 'rivet' | 'arc' | 'saw';

export interface WeaponDef {
  name: string;
  damage: number;
  pellets: number;
  /** Total cone width in radians. */
  spread: number;
  speed: number;
  range: number;
  projectileRadius: number;
  charges: number;
  /** Seconds to refill one charge. */
  reload: number;
  /** Minimum seconds between shots. */
  interval: number;
}

/** Only the rivet scattergun can fire so far. The other weapons are models until step 3. */
export const RIVET: WeaponDef = {
  name: 'Rivet Scattergun',
  damage: 9, pellets: 6, spread: 0.46, speed: 17, range: 7.5,
  projectileRadius: 0.14, charges: 3, reload: 1.15, interval: 0.28,
};

export type ModuleId = 'shield' | 'turret' | 'hook' | 'tesla';

/** What a robot is wearing. Purely what the renderer bolts on, apart from the chassis. */
export interface Loadout {
  chassis: ChassisId;
  weapon: WeaponId;
  moduleA: ModuleId | null;
  moduleB: ModuleId | null;
  cogs: number;
}
