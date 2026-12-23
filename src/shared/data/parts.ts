export type ChassisId = 'scout' | 'automaton' | 'boiler';
export type WeaponId = 'rivet' | 'arc' | 'saw' | 'shell' | 'lance' | 'fist' | 'hail' | 'flame' | 'mortar' | 'disc' | 'needle' | 'frost';
export type ModuleId =
  | 'dash' | 'shield' | 'turret' | 'hook' | 'tesla' | 'mine' | 'rockets' | 'overclock' | 'repair'
  | 'ram' | 'nova' | 'cryo' | 'flare' | 'barrage' | 'drain' | 'blades' | 'magnet' | 'thunder' | 'refill';
export type CogId =
  | 'loader' | 'heavy' | 'plating' | 'grease' | 'siphon' | 'capacitor' | 'pressure' | 'drum' | 'barbs' | 'nanites' | 'rage' | 'scavenger'
  | 'crit' | 'igniter' | 'chiller' | 'splitter' | 'amplifier' | 'opener' | 'finisher' | 'popper' | 'eater' | 'dampers' | 'kickstart'
  | 'bore' | 'investor' | 'bargain' | 'wind' | 'longfuse' | 'ricochet' | 'arcs';

/** Weapons and abilities have no top level; the price is what stops you. Every fifth weapon level adds a charge. */
export const CHARGE_EVERY = 5;
/** Extra health per wave survived, as a share of the chassis. */
export const HEALTH_PER_WAVE = 0.04;
/** No ability recharges in less than this share of its normal time. */
const FASTEST = 0.4;
/** Average strength one level adds. Picked parts roll around these; the stall sells exactly this much. */
export const WEAPON_GAIN = 0.22;
export const MODULE_GAIN = 0.28;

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
  /** Share of each hit dealt again as burning. */
  burn?: number;
  /** Seconds a hit slows its target. */
  slow?: number;
  /** Turns back at the end of its reach. */
  returns?: boolean;
  /** How much slower the last pellet flies than the first, so they arrive as a stream. */
  stagger?: number;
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
  hail: {
    name: 'Hail Gun', blurb: 'A long, tight stream of bullets.',
    damage: 6, pellets: 7, spread: 0.13, speed: 21, range: 11, radius: 0.13,
    charges: 3, reload: 1.25, interval: 0.36, chains: 0, bounces: 0, pierce: false, blast: 0, knock: 0, pvp: 0.95, stagger: 0.4,
  },
  flame: {
    name: 'Furnace Breath', blurb: 'Short, wide fire that goes through crowds and keeps burning.',
    damage: 4.3, pellets: 8, spread: 0.85, speed: 12, range: 4.8, radius: 0.3,
    charges: 4, reload: 0.95, interval: 0.26, chains: 0, bounces: 0, pierce: true, blast: 0, knock: 0, pvp: 0.9, burn: 0.6,
  },
  mortar: {
    name: 'Rune Mortar', blurb: 'One huge, slow bomb. Clears a whole group.',
    damage: 62, pellets: 1, spread: 0, speed: 9.5, range: 11, radius: 0.34,
    charges: 1, reload: 1.7, interval: 0.6, chains: 0, bounces: 0, pierce: false, blast: 3, knock: 0, pvp: 1.1,
  },
  disc: {
    name: 'Return Disc', blurb: 'Flies out, turns around and cuts again on the way back.',
    damage: 22, pellets: 1, spread: 0, speed: 16, range: 8, radius: 0.36,
    charges: 2, reload: 1.15, interval: 0.4, chains: 0, bounces: 0, pierce: true, blast: 0, knock: 0, pvp: 1.2, returns: true,
  },
  needle: {
    name: 'Acid Needler', blurb: 'Weak hits that keep eating away. Great on tough targets.',
    damage: 5.5, pellets: 3, spread: 0.16, speed: 20, range: 9.5, radius: 0.15,
    charges: 3, reload: 1.05, interval: 0.3, chains: 0, bounces: 0, pierce: false, blast: 0, knock: 0, pvp: 1, burn: 1.1,
  },
  frost: {
    name: 'Frost Caster', blurb: 'Icy burst that slows everything it touches.',
    damage: 29, pellets: 1, spread: 0, speed: 14, range: 9, radius: 0.26,
    charges: 3, reload: 1.15, interval: 0.36, chains: 0, bounces: 0, pierce: false, blast: 1.5, knock: 0, pvp: 1.1, slow: 1.6,
  },
};

export interface ModuleDef {
  name: string;
  blurb: string;
  cooldown: number;
  power: number;
  /** Most that levels can add to its power, for those measured in seconds or distance. */
  limit?: number;
}

export const MODULES: Record<ModuleId, ModuleDef> = {
  dash: { name: 'Dash', blurb: 'Burst of speed. Nothing can hit you during it.', cooldown: 3, power: 1, limit: 0.5 },
  shield: { name: 'Shield', blurb: 'Absorbs damage for 3 seconds.', cooldown: 11, power: 28 },
  turret: { name: 'Turret', blurb: 'Drops a gun that fights for 8 seconds.', cooldown: 14, power: 9 },
  hook: { name: 'Hook', blurb: 'Fires a claw that drags a target to you.', cooldown: 8, power: 26 },
  tesla: { name: 'Shockwave', blurb: 'Blasts and shoves everything around you.', cooldown: 8, power: 46 },
  mine: { name: 'Mine', blurb: 'Hidden charge. Goes off when an enemy steps close.', cooldown: 5, power: 66 },
  rockets: { name: 'Rockets', blurb: 'Five little rockets that chase targets.', cooldown: 11, power: 13 },
  overclock: { name: 'Overclock', blurb: 'Fire and move faster for a few seconds.', cooldown: 15, power: 2.6, limit: 0.9 },
  repair: { name: 'Repair', blurb: 'Patch up some health right away.', cooldown: 15, power: 28 },
  ram: { name: 'Ram', blurb: 'Charge where you aim and send everything in the way flying.', cooldown: 6, power: 46 },
  nova: { name: 'Rivet Storm', blurb: 'Fires sixteen rivets in every direction.', cooldown: 8, power: 31 },
  cryo: { name: 'Cryo Burst', blurb: 'Freezing blast that slows everything around you.', cooldown: 9, power: 36 },
  flare: { name: 'Fireball', blurb: 'Explodes and sets everything nearby on fire.', cooldown: 8, power: 31 },
  barrage: { name: 'Barrage', blurb: 'Five bombs in a line, each one further away.', cooldown: 11, power: 15 },
  drain: { name: 'Life Drain', blurb: 'Zaps the three closest enemies and heals you.', cooldown: 9, power: 28 },
  blades: { name: 'Blade Ring', blurb: 'Six discs fly out and come back.', cooldown: 8, power: 31 },
  magnet: { name: 'Magnet', blurb: 'Drags everything into one pile in front of you.', cooldown: 7, power: 32 },
  thunder: { name: 'Thunderbolt', blurb: 'One massive hit on the healthiest enemy in reach.', cooldown: 10, power: 72 },
  refill: { name: 'Speed Loader', blurb: 'Refills your weapon at once, then fires faster for a moment.', cooldown: 17, power: 1, limit: 1.5 },
};

export interface CogDef {
  name: string;
  /** What an average one adds before the limit pulls on it. */
  unit: number;
  /** Copies add up toward this and never pass it: each one is worth less than the last. */
  limit?: number;
  text: (value: number) => string;
  /** Always the same strength, because half of it would mean nothing. */
  fixed?: boolean;
  /** Most copies you can wear. Without it, you may stack until the limit is nearly reached. */
  max?: number;
  /** Weapons and abilities it does something extra for. */
  combo?: readonly (WeaponId | ModuleId)[];
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const tenth = (v: number) => String(Math.round(v * 10) / 10);

export const COGS: Record<CogId, CogDef> = {
  loader: { name: 'Quick Loader', unit: 0.18, limit: 1, text: (v) => `Charges refill ${pct(v)} faster`, combo: ['mortar'] },
  heavy: { name: 'Heavy Rounds', unit: 0.13, limit: 0.8, text: (v) => `+${pct(v)} weapon damage` },
  plating: { name: 'Plating', unit: 0.16, limit: 0.9, text: (v) => `+${pct(v)} max health` },
  grease: { name: 'Grease', unit: 0.08, limit: 0.3, text: (v) => `+${pct(v)} movement speed` },
  siphon: { name: 'Siphon', unit: 0.035, limit: 0.09, text: (v) => `Heal for ${tenth(v * 100)}% of damage dealt` },
  capacitor: { name: 'Capacitor', unit: 0.18, limit: 0.8, text: (v) => `Abilities recharge ${pct(v)} faster` },
  pressure: { name: 'Overpressure', unit: 0.13, limit: 0.45, text: (v) => `+${pct(v)} shot range and speed`, combo: ['flame', 'fist'] },
  drum: { name: 'Bigger Drum', unit: 1, fixed: true, max: 3, text: () => '+1 weapon charge', combo: ['mortar', 'refill'] },
  barbs: { name: 'Barbed Hull', unit: 0.12, limit: 0.3, text: (v) => `Whoever hits you takes ${pct(v)} of it back` },
  nanites: { name: 'Nanites', unit: 1.5, limit: 5, text: (v) => `Repairs ${tenth(v)} health a second` },
  rage: { name: 'Red Line', unit: 0.24, limit: 0.7, text: (v) => `+${pct(v)} weapon damage below 40% health` },
  scavenger: { name: 'Scavenger', unit: 0.25, limit: 0.8, text: (v) => `+${pct(v)} scrap from waves` },
  crit: { name: 'Lucky Spring', unit: 0.1, limit: 0.4, text: (v) => `${pct(v)} chance to hit for double` },
  igniter: { name: 'Hot Rounds', unit: 0.22, limit: 0.7, text: (v) => `Weapon hits burn for ${pct(v)} more`, combo: ['flame', 'needle', 'flare'] },
  chiller: { name: 'Cold Rounds', unit: 0.6, limit: 2, text: (v) => `Weapon hits slow for ${tenth(v)} s`, combo: ['frost', 'cryo'] },
  splitter: {
    name: 'Split Barrel', unit: 1, fixed: true, max: 3, text: () => '+1 shot, and more from abilities that fire several',
    combo: ['rockets', 'nova', 'blades', 'barrage'],
  },
  amplifier: { name: 'Amplifier', unit: 0.16, limit: 0.7, text: (v) => `Abilities are ${pct(v)} stronger` },
  opener: { name: 'Can Opener', unit: 0.18, limit: 0.5, text: (v) => `+${pct(v)} damage to enemies above 70% health`, combo: ['thunder', 'lance'] },
  finisher: { name: 'Scrapper', unit: 0.25, limit: 0.7, text: (v) => `+${pct(v)} damage to enemies below 35% health` },
  popper: { name: 'Chain Popper', unit: 15, limit: 45, text: (v) => `Bots you destroy explode for ${Math.round(v)}` },
  eater: { name: 'Scrap Eater', unit: 2, limit: 6, text: (v) => `Heal ${tenth(v)} for every kill` },
  dampers: { name: 'Dampers', unit: 0.08, limit: 0.3, text: (v) => `Take ${pct(v)} less damage` },
  kickstart: { name: 'Kickstart', unit: 26, limit: 80, text: (v) => `Start each fight with a ${Math.round(v)} shield for 8 s` },
  bore: { name: 'Wide Bore', unit: 0.24, limit: 0.8, text: (v) => `Shots are ${pct(v)} bigger`, combo: ['lance', 'disc', 'saw'] },
  investor: { name: 'Investor', unit: 0.1, limit: 0.25, text: (v) => `Earn ${pct(v)} interest on scrap each wave, up to 30` },
  bargain: { name: 'Bargain Bin', unit: 0.1, limit: 0.35, text: (v) => `Everything in the hub costs ${pct(v)} less` },
  wind: { name: 'Second Wind', unit: 1, fixed: true, max: 1, text: () => 'Survive a deadly hit once per fight, at 25% health' },
  longfuse: {
    name: 'Long Fuse', unit: 0.15, limit: 0.5, text: (v) => `Explosions reach ${pct(v)} further`,
    combo: ['shell', 'mortar', 'frost', 'mine', 'rockets', 'barrage', 'flare'],
  },
  ricochet: {
    name: 'Ricochet', unit: 1, fixed: true, max: 3, text: () => 'Shots bounce once more. Saws and discs, twice',
    combo: ['saw', 'disc', 'nova', 'blades'],
  },
  arcs: {
    name: 'Arc Rounds', unit: 1, fixed: true, max: 3, text: () => 'Hits spark to 1 more enemy. Arc Coil: 2 more, further',
    combo: ['arc'],
  },
};

/** How good a rolled part is. `q` is its strength against an average one. */
export const TIERS = [
  { name: 'Standard', weight: 58, min: 0.75, max: 1.05 },
  { name: 'Fine', weight: 27, min: 1.05, max: 1.3 },
  { name: 'Superb', weight: 12, min: 1.3, max: 1.6 },
  { name: 'Masterwork', weight: 3, min: 1.8, max: 2.1 },
] as const;

export function tierOf(q: number): number {
  return q >= 1.8 ? 3 : q >= 1.3 ? 2 : q >= 1.05 ? 1 : 0;
}

/** Whether another copy would still do something worth a pick. */
export function cogOpen(l: Loadout, id: CogId): boolean {
  const { max, limit } = COGS[id];
  return max !== undefined ? (l.cogs[id]?.length ?? 0) < max : cogValue(l, id) < 0.85 * limit!;
}

/** What you wear that this part does something extra with, or that does something extra with it. */
export function comboWith(l: Loadout, part: WeaponId | ModuleId | CogId): string | null {
  const worn = [l.weapon, ...l.modules.flatMap((m) => (m ? [m.id] : []))];
  if (part in COGS) {
    const match = worn.find((id) => COGS[part as CogId].combo?.includes(id));
    return match ? (match in WEAPONS ? WEAPONS[match as WeaponId] : MODULES[match as ModuleId]).name : null;
  }
  const cog = COG_IDS.find((id) => l.cogs[id]?.length && COGS[id].combo?.includes(part as WeaponId));
  return cog ? COGS[cog].name : null;
}

export const CHASSIS_IDS = Object.keys(CHASSIS) as ChassisId[];
export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
export const MODULE_IDS = Object.keys(MODULES) as ModuleId[];
export const COG_IDS = Object.keys(COGS) as CogId[];

export interface FittedModule {
  id: ModuleId;
  level: number;
  /** Extra strength from rolls and upgrades, 0.3 = +30%. */
  bonus?: number;
}

/** Everything a robot is built from. Drives both its stats and what the renderer bolts on. */
export interface Loadout {
  chassis: ChassisId;
  weapon: WeaponId;
  weaponLevel: number;
  weaponBonus: number;
  modules: [FittedModule | null, FittedModule | null];
  /** The strength each copy rolled. */
  cogs: Partial<Record<CogId, number[]>>;
}

export function starterLoadout(chassis: ChassisId): Loadout {
  return { chassis, weapon: 'rivet', weaponLevel: 1, weaponBonus: 0, modules: [null, null], cogs: {} };
}

export function cogCount(l: Loadout): number {
  return Object.values(l.cogs).reduce((n, rolls) => n + rolls.length, 0);
}

/** Everything your copies of this cog add up to. */
export function cogValue(l: Loadout, id: CogId): number {
  const { unit, limit } = COGS[id];
  const sum = unit * (l.cogs[id] ?? []).reduce((a, b) => a + b, 0);
  return limit ? limit * (1 - Math.exp(-sum / limit)) : sum;
}

/** Rough strength of a build, for duel odds. */
export function buildPower(l: Loadout): number {
  const modules = l.modules.reduce((n, m) => n + (m ? 1 + (m.bonus ?? 0) / MODULE_GAIN : 0), 0);
  const cogs = Object.values(l.cogs).flat().reduce((a, b) => a + b, 0);
  return l.weaponBonus / WEAPON_GAIN + modules + cogs;
}

export interface ModuleStats {
  id: ModuleId;
  cooldown: number;
  power: number;
}

export interface Stats extends Required<Omit<WeaponDef, 'name' | 'blurb' | 'radius' | 'speed'>> {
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
  crit: number;
  /** Extra damage shares against fresh and nearly broken targets. */
  opener: number;
  finisher: number;
  /** Damage of the blast a destroyed bot leaves behind. */
  popper: number;
  /** Health per kill. */
  eater: number;
  /** Damage taken is multiplied by this. */
  armor: number;
  /** Shield at the start of a fight. */
  kickstart: number;
  /** Survives one deadly hit per fight. */
  wind: boolean;
  /** How far lightning jumps, against normal. */
  chainReach: number;
  /** Extra bounces, shots, burn share and slow seconds that abilities get from gear. */
  ricochet: number;
  split: number;
  heat: number;
  chill: number;
  /** Explosion size multiplier. */
  fuse: number;
  modules: [ModuleStats | null, ModuleStats | null];
}

export function computeStats(l: Loadout, wave = 1): Stats {
  const c = CHASSIS[l.chassis];
  const w = WEAPONS[l.weapon];
  const cog = (id: CogId) => cogValue(l, id);
  const mastered = l.weaponLevel >= 3;
  const reach = 1 + cog('pressure');
  const fuse = 1 + cog('longfuse');
  const fit = (m: FittedModule | null): ModuleStats | null => {
    if (!m) return null;
    const def = MODULES[m.id];
    const more = (m.bonus ?? 0) + cog('amplifier');
    const faster = (1 + 0.07 * (m.level - 1)) * (1 + cog('capacitor'));
    return {
      id: m.id,
      power: def.power * (1 + (def.limit ? def.limit * (1 - Math.exp(-more / def.limit)) : more)),
      cooldown: def.cooldown * (m.id === 'dash' ? c.dashRecharge : 1) * Math.max(FASTEST, 1 / faster),
    };
  };
  const base = w.pellets + (mastered && w.pellets > 1 ? 2 : 0);
  const extra = Math.round(cog('splitter'));
  return {
    weapon: l.weapon,
    // Each extra shot adds 18% in total, spread over all of them.
    damage: w.damage * (1 + l.weaponBonus) * (1 + cog('heavy')) * ((base * (1 + 0.18 * extra)) / (base + extra)),
    pellets: base + extra,
    spread: w.spread || (extra ? 0.14 * extra : 0),
    stagger: w.stagger ?? 0,
    shotSpeed: w.speed * reach,
    range: w.range * reach,
    shotRadius: w.radius * (1 + cog('bore')),
    charges: w.charges + Math.round(cog('drum')) + Math.floor(l.weaponLevel / CHARGE_EVERY),
    reload: w.reload / (1 + cog('loader')),
    interval: w.interval,
    chains: w.chains + (mastered && w.chains ? 2 : 0) + cog('arcs') * (w.chains ? 2 : 1),
    chainReach: 1 + (w.chains ? 0.25 * cog('arcs') : 0),
    bounces: w.bounces + (mastered && w.bounces ? 2 : 0) + cog('ricochet') * (w.bounces || w.returns ? 2 : 1),
    ricochet: cog('ricochet'),
    split: extra,
    pierce: w.pierce,
    blast: w.blast * (mastered ? 1.25 : 1) * fuse,
    knock: w.knock * (mastered ? 1.4 : 1),
    // Fire feeds fire: weapons that already burn or freeze get half as much again.
    burn: (w.burn ?? 0) + cog('igniter') * (w.burn ? 1.5 : 1),
    slow: (w.slow ?? 0) + cog('chiller') * (w.slow ? 1.5 : 1),
    heat: cog('igniter') * 1.5,
    chill: cog('chiller') * 1.5,
    returns: w.returns ?? false,
    maxHp: Math.round(c.hp * (1 + cog('plating')) * (1 + HEALTH_PER_WAVE * (wave - 1))),
    speed: c.speed * (1 + cog('grease')),
    radius: c.radius,
    dashSpeed: c.dashSpeed,
    dashTime: c.dashTime,
    pvp: w.pvp,
    lifesteal: cog('siphon'),
    barbs: cog('barbs'),
    regen: cog('nanites'),
    rage: cog('rage'),
    crit: cog('crit'),
    opener: cog('opener'),
    finisher: cog('finisher'),
    popper: cog('popper'),
    eater: cog('eater'),
    armor: 1 - cog('dampers'),
    kickstart: cog('kickstart'),
    wind: cog('wind') > 0,
    fuse,
    modules: [fit(l.modules[0]), fit(l.modules[1])],
  };
}
