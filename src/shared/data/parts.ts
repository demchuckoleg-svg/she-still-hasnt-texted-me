export type ChassisId = 'scout' | 'automaton' | 'boiler';
export type WeaponId = 'rivet' | 'arc' | 'saw';
export type ModuleId = 'shield' | 'turret' | 'hook' | 'tesla';
export type CogId = 'loader' | 'heavy' | 'plating' | 'grease' | 'siphon' | 'capacitor' | 'spring' | 'pressure';

export const MAX_LEVEL = 3;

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
    name: 'Scout', blurb: 'Fast and fragile. Dashes often.',
    hp: 100, speed: 6.2, radius: 0.57, dashSpeed: 19, dashTime: 0.17, dashCooldown: 2.2,
  },
  automaton: {
    name: 'Automaton', blurb: 'Balanced. Good at everything.',
    hp: 130, speed: 5.4, radius: 0.63, dashSpeed: 17, dashTime: 0.17, dashCooldown: 3,
  },
  boiler: {
    name: 'Boiler', blurb: 'Slow and tough. Built like a stove.',
    hp: 175, speed: 4.6, radius: 0.74, dashSpeed: 14, dashTime: 0.2, dashCooldown: 3.8,
  },
};

export interface WeaponDef {
  name: string;
  blurb: string;
  damage: number;
  pellets: number;
  /** Total cone width in radians. */
  spread: number;
  speed: number;
  range: number;
  radius: number;
  charges: number;
  /** Seconds to refill one charge. */
  reload: number;
  /** Minimum seconds between shots. */
  interval: number;
  /** Extra enemies lightning jumps to. */
  chains: number;
  /** Wall bounces. Anything that bounces also cuts through its targets. */
  bounces: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  rivet: {
    name: 'Rivet Scattergun', blurb: 'A wide blast. Brutal up close.',
    damage: 9, pellets: 6, spread: 0.46, speed: 17, range: 7.5, radius: 0.14,
    charges: 3, reload: 1.15, interval: 0.28, chains: 0, bounces: 0,
  },
  arc: {
    name: 'Arc Coil', blurb: 'Long range orb. Lightning jumps to nearby enemies.',
    damage: 30, pellets: 1, spread: 0, speed: 15, range: 10, radius: 0.24,
    charges: 3, reload: 1.05, interval: 0.32, chains: 2, bounces: 0,
  },
  saw: {
    name: 'Ricochet Saw', blurb: 'Cuts through enemies and bounces off walls.',
    damage: 26, pellets: 1, spread: 0, speed: 13, range: 17, radius: 0.36,
    charges: 2, reload: 1.35, interval: 0.4, chains: 0, bounces: 3,
  },
};

export interface ModuleDef {
  name: string;
  blurb: string;
  cooldown: number;
  power: number;
}

export const MODULES: Record<ModuleId, ModuleDef> = {
  shield: { name: 'Shield', blurb: 'Absorbs damage for 3 seconds.', cooldown: 10, power: 40 },
  turret: { name: 'Turret', blurb: 'Drops a gun that fights for 8 seconds.', cooldown: 14, power: 9 },
  hook: { name: 'Hook', blurb: 'Fires a claw that drags a target to you.', cooldown: 9, power: 18 },
  tesla: { name: 'Shockwave', blurb: 'Blasts and shoves everything around you.', cooldown: 8, power: 32 },
};

export interface CogDef {
  name: string;
  blurb: string;
}

export const COGS: Record<CogId, CogDef> = {
  loader: { name: 'Quick Loader', blurb: 'Charges refill 18% faster.' },
  heavy: { name: 'Heavy Rounds', blurb: '+12% weapon damage.' },
  plating: { name: 'Plating', blurb: '+15% max health.' },
  grease: { name: 'Grease', blurb: '+7% movement speed.' },
  siphon: { name: 'Siphon', blurb: 'Heal for 6% of damage dealt.' },
  capacitor: { name: 'Capacitor', blurb: 'Modules recharge 15% faster.' },
  spring: { name: 'Spare Spring', blurb: 'Dash recharges 22% faster.' },
  pressure: { name: 'Overpressure', blurb: '+12% shot range and speed.' },
};

export const CHASSIS_IDS = Object.keys(CHASSIS) as ChassisId[];
export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
export const MODULE_IDS = Object.keys(MODULES) as ModuleId[];
export const COG_IDS = Object.keys(COGS) as CogId[];

export interface FittedModule {
  id: ModuleId;
  level: number;
}

/** Everything a robot is built from. Drives both its stats and what the renderer bolts on. */
export interface Loadout {
  chassis: ChassisId;
  weapon: WeaponId;
  weaponLevel: number;
  modules: [FittedModule | null, FittedModule | null];
  cogs: Partial<Record<CogId, number>>;
}

export function starterLoadout(chassis: ChassisId): Loadout {
  return { chassis, weapon: 'rivet', weaponLevel: 1, modules: [null, null], cogs: {} };
}

export function cogCount(l: Loadout): number {
  return Object.values(l.cogs).reduce((a, b) => a + b, 0);
}

/** Rough strength of a build, for duel odds. */
export function buildPower(l: Loadout): number {
  return l.weaponLevel - 1 + (l.modules[0]?.level ?? 0) + (l.modules[1]?.level ?? 0) + cogCount(l);
}

export interface ModuleStats {
  id: ModuleId;
  cooldown: number;
  power: number;
}

export interface Stats extends Omit<WeaponDef, 'name' | 'blurb' | 'radius' | 'speed'> {
  weapon: WeaponId;
  shotSpeed: number;
  shotRadius: number;
  maxHp: number;
  speed: number;
  radius: number;
  dashSpeed: number;
  dashTime: number;
  dashCooldown: number;
  lifesteal: number;
  modules: [ModuleStats | null, ModuleStats | null];
}

export function computeStats(l: Loadout): Stats {
  const c = CHASSIS[l.chassis];
  const w = WEAPONS[l.weapon];
  const cog = (id: CogId) => l.cogs[id] ?? 0;
  const maxed = l.weaponLevel >= MAX_LEVEL;
  const reach = 1 + 0.12 * cog('pressure');
  const fit = (m: FittedModule | null): ModuleStats | null => {
    if (!m) return null;
    const def = MODULES[m.id];
    return {
      id: m.id,
      power: def.power * (1 + 0.3 * (m.level - 1)),
      cooldown: def.cooldown * (1 - 0.1 * (m.level - 1)) * 0.85 ** cog('capacitor'),
    };
  };
  return {
    weapon: l.weapon,
    damage: w.damage * (1 + 0.22 * (l.weaponLevel - 1)) * (1 + 0.12 * cog('heavy')),
    pellets: w.pellets + (maxed && w.pellets > 1 ? 2 : 0),
    spread: w.spread,
    shotSpeed: w.speed * reach,
    range: w.range * reach,
    shotRadius: w.radius,
    charges: w.charges,
    reload: w.reload / (1 + 0.18 * cog('loader')),
    interval: w.interval,
    chains: w.chains + (maxed && w.chains ? 2 : 0),
    bounces: w.bounces + (maxed && w.bounces ? 2 : 0),
    maxHp: Math.round(c.hp * (1 + 0.15 * cog('plating'))),
    speed: c.speed * (1 + 0.07 * cog('grease')),
    radius: c.radius,
    dashSpeed: c.dashSpeed,
    dashTime: c.dashTime,
    dashCooldown: c.dashCooldown * 0.78 ** cog('spring'),
    lifesteal: 0.06 * cog('siphon'),
    modules: [fit(l.modules[0]), fit(l.modules[1])],
  };
}
