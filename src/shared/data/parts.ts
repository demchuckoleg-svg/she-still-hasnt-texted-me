export type ChassisId = 'scout' | 'automaton' | 'boiler';
export type WeaponId = 'rivet' | 'arc' | 'saw' | 'shell' | 'lance' | 'fist';
export type ModuleId = 'dash' | 'shield' | 'turret' | 'hook' | 'tesla' | 'mine' | 'rockets' | 'overclock' | 'repair';
export type CogId = 'loader' | 'heavy' | 'plating' | 'grease' | 'siphon' | 'capacitor' | 'pressure' | 'drum' | 'barbs' | 'nanites' | 'rage' | 'scavenger';

export const MAX_LEVEL = 3;

export interface ChassisDef {
  name: string;
  blurb: string;
  hp: number;
  speed: number;
  radius: number;
  dashSpeed: number;
  dashTime: number;
  /** Multiplies the Dash ability's recharge time. */
  dashRecharge: number;
}

export const CHASSIS: Record<ChassisId, ChassisDef> = {
  scout: {
    name: 'Scout', blurb: 'Fast and fragile. Recharges Dash quickest.',
    hp: 116, speed: 6.4, radius: 0.57, dashSpeed: 19, dashTime: 0.17, dashRecharge: 0.75,
  },
  automaton: {
    name: 'Automaton', blurb: 'Balanced. Good at everything.',
    hp: 130, speed: 5.4, radius: 0.63, dashSpeed: 17, dashTime: 0.17, dashRecharge: 1,
  },
  boiler: {
    name: 'Boiler', blurb: 'Slow and tough. Built like a stove.',
    hp: 150, speed: 4.6, radius: 0.74, dashSpeed: 14, dashTime: 0.2, dashRecharge: 1.25,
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
  bounces: number;
  /** Passes through targets instead of stopping. */
  pierce: boolean;
  /** Explosion radius, or 0. */
  blast: number;
  /** Shove speed on hit. */
  knock: number;
  /** Extra damage factor against other robots, to keep duels fair. */
  pvp: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  rivet: {
    name: 'Rivet Scattergun', blurb: 'A wide blast. Brutal up close.',
    damage: 9, pellets: 6, spread: 0.46, speed: 17, range: 7.5, radius: 0.14,
    charges: 3, reload: 1.15, interval: 0.28, chains: 0, bounces: 0, pierce: false, blast: 0, knock: 0, pvp: 0.88,
  },
  arc: {
    name: 'Arc Coil', blurb: 'Long range orb. Lightning jumps to nearby enemies.',
    damage: 30, pellets: 1, spread: 0, speed: 15, range: 10, radius: 0.24,
    charges: 3, reload: 1.05, interval: 0.32, chains: 2, bounces: 0, pierce: false, blast: 0, knock: 0, pvp: 1.05,
  },
  saw: {
    name: 'Ricochet Saw', blurb: 'Cuts through enemies and bounces off walls.',
    damage: 26, pellets: 1, spread: 0, speed: 13, range: 17, radius: 0.36,
    charges: 2, reload: 1.35, interval: 0.4, chains: 0, bounces: 3, pierce: true, blast: 0, knock: 0, pvp: 1.42,
  },
  shell: {
    name: 'Boom Cannon', blurb: 'Slow shell with a big explosion.',
    damage: 36, pellets: 1, spread: 0, speed: 11, range: 9, radius: 0.28,
    charges: 2, reload: 1.35, interval: 0.45, chains: 0, bounces: 0, pierce: false, blast: 2, knock: 0, pvp: 1.3,
  },
  lance: {
    name: 'Aether Lance', blurb: 'Very fast, very long, pierces everything in line.',
    damage: 40, pellets: 1, spread: 0, speed: 32, range: 14, radius: 0.2,
    charges: 2, reload: 1.5, interval: 0.5, chains: 0, bounces: 0, pierce: true, blast: 0, knock: 0, pvp: 1.06,
  },
  fist: {
    name: 'Piston Fist', blurb: 'Short, wide punch that sends things flying.',
    damage: 42, pellets: 1, spread: 0, speed: 17, range: 2.6, radius: 0.72,
    charges: 3, reload: 0.85, interval: 0.34, chains: 0, bounces: 0, pierce: true, blast: 0, knock: 10, pvp: 1.08,
  },
};

export interface ModuleDef {
  name: string;
  blurb: string;
  cooldown: number;
  power: number;
}

export const MODULES: Record<ModuleId, ModuleDef> = {
  dash: { name: 'Dash', blurb: 'Burst of speed. Nothing can hit you during it.', cooldown: 3, power: 1 },
  shield: { name: 'Shield', blurb: 'Absorbs damage for 3 seconds.', cooldown: 11, power: 28 },
  turret: { name: 'Turret', blurb: 'Drops a gun that fights for 8 seconds.', cooldown: 14, power: 9 },
  hook: { name: 'Hook', blurb: 'Fires a claw that drags a target to you.', cooldown: 8, power: 26 },
  tesla: { name: 'Shockwave', blurb: 'Blasts and shoves everything around you.', cooldown: 7, power: 42 },
  mine: { name: 'Mine', blurb: 'Hidden charge. Goes off when an enemy steps close.', cooldown: 5, power: 66 },
  rockets: { name: 'Rockets', blurb: 'Five little rockets that chase targets.', cooldown: 11, power: 13 },
  overclock: { name: 'Overclock', blurb: 'Fire and move faster for a few seconds.', cooldown: 15, power: 2.6 },
  repair: { name: 'Repair', blurb: 'Patch up some health right away.', cooldown: 15, power: 28 },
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
  capacitor: { name: 'Capacitor', blurb: 'Abilities recharge 15% faster.' },
  pressure: { name: 'Overpressure', blurb: '+12% shot range and speed.' },
  drum: { name: 'Bigger Drum', blurb: '+1 weapon charge.' },
  barbs: { name: 'Barbed Hull', blurb: 'Whoever hits you takes 20% of it back.' },
  nanites: { name: 'Nanites', blurb: 'Slowly repairs you, 1.5 health a second.' },
  rage: { name: 'Red Line', blurb: '+20% weapon damage below 40% health.' },
  scavenger: { name: 'Scavenger', blurb: '+25% scrap from waves.' },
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
  lifesteal: number;
  /** Share of damage taken that is dealt back. */
  barbs: number;
  /** Health per second. */
  regen: number;
  /** Extra weapon damage share when badly hurt. */
  rage: number;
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
      cooldown: def.cooldown * (m.id === 'dash' ? c.dashRecharge : 1) * (1 - 0.1 * (m.level - 1)) * 0.85 ** cog('capacitor'),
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
    charges: w.charges + cog('drum'),
    reload: w.reload / (1 + 0.18 * cog('loader')),
    interval: w.interval,
    chains: w.chains + (maxed && w.chains ? 2 : 0),
    bounces: w.bounces + (maxed && w.bounces ? 2 : 0),
    pierce: w.pierce,
    blast: w.blast * (maxed ? 1.35 : 1),
    knock: w.knock * (maxed ? 1.4 : 1),
    maxHp: Math.round(c.hp * (1 + 0.15 * cog('plating'))),
    speed: c.speed * (1 + 0.07 * cog('grease')),
    radius: c.radius,
    dashSpeed: c.dashSpeed,
    dashTime: c.dashTime,
    pvp: w.pvp,
    lifesteal: 0.06 * cog('siphon'),
    barbs: 0.2 * cog('barbs'),
    regen: 1.5 * cog('nanites'),
    rage: 0.2 * cog('rage'),
    modules: [fit(l.modules[0]), fit(l.modules[1])],
  };
}
