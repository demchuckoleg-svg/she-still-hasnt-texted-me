import type { ChassisId, Loadout } from '../data/parts';
import type { ThemeId } from '../data/waves';
import type { Offer, UpgradeTarget } from '../sim/draft';
import type { Bet, Duel, MatchSettings, Mode, PhaseKind, RoundResult } from '../sim/match';
import { PROJECTILE_KINDS, type InputCmd, type PilotState, type SimEvent } from '../sim/types';
import { Reader, Writer, readAll, writeAll, type Fields, type RecordOf } from './schema';

export const PROTOCOL = 5;
export const MAX_PLAYERS = 8;
export const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const CODE_LENGTH = 4;

// ---- Binary: server to client ----------------------------------------------

export const HEADER = {
  arenaId: 'u16', map: 'u8', tick: 'u32', ack: 'u32', queued: 'u8', flags: 'u8', selfId: 'u16', steam: 'u16',
} as const satisfies Fields;
export const HeaderFlag = { FULL: 1, FROZEN: 2, HAS_SELF: 4 } as const;
/** `steam` is tenths of a unit; this value means no steam yet. */
export const NO_STEAM = 65535;

/** Your own robot at full precision, so replayed prediction lands exactly where the server did. */
export const SELF = {
  x: 'f32', y: 'f32', vx: 'f32', vy: 'f32', dashTimer: 'f32', dashX: 'f32', dashY: 'f32',
  stun: 'f32', kx: 'f32', ky: 'f32', charges: 'u8', reloadTimer: 'f32', fireTimer: 'f32', fireBuffer: 'f32', slow: 'f32', boost: 'f32',
  cdA: 'f32', cdB: 'f32',
} as const satisfies Record<keyof PilotState, Fields[string]>;

export const ROBOT = {
  slot: 'u8', x: 'pos', y: 'pos', vx: 'vel', vy: 'vel', aim: 'angle', hp: 'hp', maxHp: 'hp', shield: 'hp', flags: 'u8',
} as const satisfies Fields;
export const RobotFlag = { ALIVE: 1, DASHING: 2, STUNNED: 4, BOOSTED: 8, SLOWED: 16, BURNING: 32 } as const;
export const BOT = {
  kind: 'u8', x: 'pos', y: 'pos', vx: 'vel', vy: 'vel', aim: 'angle', hp: 'hp', maxHp: 'hp', state: 'u8', timer: 'time', ailing: 'u8',
} as const satisfies Fields;
/** Bits of a bot's `ailing`. */
export const Ailing = { SLOWED: 1, BURNING: 2 } as const;
export const TURRET = { slot: 'u8', x: 'pos', y: 'pos', aim: 'angle', hp: 'hp' } as const satisfies Fields;
export const MINE = { slot: 'u8', x: 'pos', y: 'pos', armed: 'u8' } as const satisfies Fields;
/** Straight-line flight is worked out by the client from its last turning point. */
export const SHOT = {
  kind: 'u8', owner: 'u16', ox: 'pos', oy: 'pos', vx: 'vel', vy: 'vel', born: 'u32', shot: 'u16', pellet: 'u8',
} as const satisfies Fields;

export type RobotRow = RecordOf<typeof ROBOT>;
export type BotRow = RecordOf<typeof BOT>;
export type TurretRow = RecordOf<typeof TURRET>;
export type MineRow = RecordOf<typeof MINE>;
export type ShotRow = RecordOf<typeof SHOT>;

const EVENTS = {
  shot: { ownerId: 'u16', x: 'pos', y: 'pos', angle: 'angle', kind: 'u8' },
  hit: { targetId: 'u16', sourceId: 'u16', x: 'pos', y: 'pos', damage: 'hp', angle: 'angle' },
  impact: { x: 'pos', y: 'pos', angle: 'angle', kind: 'u8' },
  death: { targetId: 'u16', x: 'pos', y: 'pos', big: 'u8' },
  dash: { ownerId: 'u16', x: 'pos', y: 'pos' },
  arc: { x: 'pos', y: 'pos', x2: 'pos', y2: 'pos' },
  wave: { ownerId: 'u16', x: 'pos', y: 'pos', radius: 'pos' },
  shield: { ownerId: 'u16', x: 'pos', y: 'pos' },
  heal: { ownerId: 'u16', x: 'pos', y: 'pos' },
  boost: { ownerId: 'u16', x: 'pos', y: 'pos' },
  blast: { x: 'pos', y: 'pos', radius: 'pos' },
} as const satisfies Record<SimEvent['type'], Fields>;
const EVENT_TYPES = Object.keys(EVENTS) as SimEvent['type'][];

export function writeEvents(w: Writer, events: readonly SimEvent[]): void {
  w.put('u16', events.length);
  for (const e of events) {
    w.put('u8', EVENT_TYPES.indexOf(e.type));
    const row = 'kind' in e ? { ...e, kind: PROJECTILE_KINDS.indexOf(e.kind) } : e;
    writeAll(w, EVENTS[e.type] as Fields, row as unknown as RecordOf<Fields>);
  }
}

export function readEvents(r: Reader): SimEvent[] {
  const out: SimEvent[] = [];
  for (let n = r.get('u16'); n > 0; n--) {
    const type = EVENT_TYPES[r.get('u8')];
    const row: Record<string, unknown> = { type, ...readAll(r, EVENTS[type] as Fields) };
    if ('kind' in row) row.kind = PROJECTILE_KINDS[row.kind as number];
    out.push(row as unknown as SimEvent);
  }
  return out;
}

// ---- Binary: client to server ----------------------------------------------

const INPUT = { seq: 'u32', move: 'u16', aim: 'angle', buttons: 'u8' } as const satisfies Fields;
export const INPUT_BYTES = 9;

/** Snaps an input to exactly what will survive the trip, so client and server simulate the same thing. */
export function quantizeInput(i: InputCmd): InputCmd {
  return decodeInput(encodeInput(i))!;
}

export function encodeInput(i: InputCmd): Uint8Array<ArrayBuffer> {
  const w = new Writer();
  const axis = (v: number) => Math.round((Math.max(-1, Math.min(1, v)) + 1) * 100);
  const buttons = (i.fire ? 1 : 0) | (i.modA ? 2 : 0) | (i.modB ? 4 : 0);
  writeAll(w, INPUT, { seq: i.seq, move: axis(i.moveX) * 256 + axis(i.moveY), aim: i.aim, buttons });
  return w.finish();
}

export function decodeInput(bytes: Uint8Array): InputCmd | null {
  if (bytes.byteLength !== INPUT_BYTES) return null;
  const { seq, move, aim, buttons } = readAll(new Reader(bytes), INPUT);
  const axis = (v: number) => Math.max(-1, Math.min(1, v / 100 - 1));
  return {
    seq, moveX: axis(move >> 8), moveY: axis(move & 255), aim,
    fire: !!(buttons & 1), modA: !!(buttons & 2), modB: !!(buttons & 4),
  };
}

// ---- JSON: everything that changes rarely ----------------------------------

export interface LobbySeat {
  slot: number;
  name: string;
  chassis: ChassisId;
  ai: boolean;
  connected: boolean;
}

export interface PublicPlayer {
  slot: number;
  name: string;
  loadout: Loadout;
  scrap: number;
  wins: number;
  lives: number;
  out: boolean;
  outAt: number;
  ready: boolean;
  connected: boolean;
  inHub: boolean;
  /** Only sent once betting has closed. */
  bet: Bet | null;
}

export interface MatchView {
  mode: Mode;
  phase: PhaseKind;
  /** Milliseconds left when this was sent; null means until someone acts. */
  left: number | null;
  wave: number;
  theme: ThemeId;
  nextTheme: ThemeId;
  round: number;
  winsNeeded: number;
  players: PublicPlayer[];
  /** The next fight is a free-for-all. */
  ffaNext: boolean;
  duel: Duel | null;
  result: RoundResult | null;
  winner: number;
}

/** What only you may see. */
export interface PrivateView {
  offers: Offer[];
  picksLeft: number;
  rerollCost: number;
  partCost: number;
  lifeCost: number;
  /** Price of a level on your weapon and each ability; null when it can't be improved. */
  upgradeCosts: [number | null, number | null, number | null];
  boughtLife: boolean;
  bet: Bet | null;
  maxBet: number;
}

export type ServerMessage =
  | { t: 'welcome'; protocol: number; code: string; slot: number; token: string }
  | { t: 'lobby'; code: string; host: number; playing: boolean; seats: LobbySeat[]; settings: MatchSettings }
  | { t: 'match'; match: MatchView; you: PrivateView | null }
  /** Progress strip while everyone fights apart: seat, health 0-1, bots left (-1: already in the hub). */
  | { t: 'rivals'; rows: [number, number, number][] }
  | { t: 'error'; code: 'full' | 'started' | 'missing' | 'expired' | 'busy' | 'version'; text: string }
  | { t: 'pong'; at: number };

export type ClientMessage =
  | { t: 'create'; protocol: number; name: string; chassis: ChassisId }
  | { t: 'join'; protocol: number; code: string; name: string; chassis: ChassisId }
  | { t: 'resume'; protocol: number; code: string; token: string }
  | { t: 'chassis'; chassis: ChassisId }
  | { t: 'addAi' }
  | { t: 'removeAi'; slot: number }
  | { t: 'settings'; settings: MatchSettings }
  | { t: 'start' }
  | { t: 'pick'; index: number }
  | { t: 'skip' }
  | { t: 'reroll' }
  | { t: 'buyPart' }
  | { t: 'buyLife' }
  | { t: 'upgrade'; target: UpgradeTarget }
  | { t: 'bet'; on: number; amount: number }
  | { t: 'again' }
  | { t: 'leave' }
  | { t: 'ping'; at: number };
