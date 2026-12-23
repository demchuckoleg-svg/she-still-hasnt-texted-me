import { HUB } from '../shared/data/maps';
import { CHASSIS, type ChassisId } from '../shared/data/parts';
import {
  decodeInput, MAX_PLAYERS, PROTOCOL,
  type ClientMessage, type LobbySeat, type MatchView, type PrivateView, type ServerMessage,
} from '../shared/net/protocol';
import { AiPilot } from '../shared/sim/aiPilot';
import { UPGRADE_TARGETS } from '../shared/sim/draft';
import type { Arena } from '../shared/sim/arena';
import { DEFAULT_SETTINGS, Match, type MatchPlayer, type MatchSettings } from '../shared/sim/match';
import { Rng } from '../shared/sim/rng';
import { IDLE_INPUT, TICK_RATE, type InputCmd } from '../shared/sim/types';
import { Replicator } from './replicator';

/** One player's pipe. A WebSocket online, or a direct call in offline practice. */
export interface Connection {
  send(data: string | Uint8Array<ArrayBuffer>): void;
  /** Bytes still waiting to go out; a slow client gets fewer, newer updates. */
  backlog(): number;
  close(): void;
}

export const RECONNECT_TICKS = 60 * TICK_RATE;
const MAX_BACKLOG = 24 * 1024;
const MAX_QUEUE = 6;
/** How long a silent player keeps walking before standing still. */
const MAX_STARVED = 10;
const RIVALS_EVERY = 8;
const AI_NAMES = ['Sprocket', 'Rusty', 'Bolts', 'Copperhead', 'Gizmo', 'Piston', 'Tinker', 'Clank'];

interface Seat {
  slot: number;
  name: string;
  chassis: ChassisId;
  token: string;
  conn: Connection | null;
  /** Ticks since the connection dropped. */
  missing: number;
  ai: AiPilot | null;
  rng: Rng;
  queue: InputCmd[];
  last: InputCmd;
  ack: number;
  /** Ticks in a row without an input. */
  starved: number;
  replicator: Replicator;
}

function makeToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

function cleanName(raw: unknown, slot: number): string {
  const name = typeof raw === 'string' ? raw.replace(/[\p{C}<>&]/gu, '').trim().slice(0, 14) : '';
  return name || `Player ${slot + 1}`;
}

function isChassis(v: unknown): v is ChassisId {
  return typeof v === 'string' && Object.hasOwn(CHASSIS, v);
}

/**
 * A lobby and the matches played in it. Knows nothing about Node or sockets, so the
 * browser can run one by itself for offline practice.
 */
export class Room {
  private readonly seats: Seat[] = [];
  private settings: MatchSettings = { ...DEFAULT_SETTINGS };
  private host = -1;
  private match: Match | null = null;
  private sentRevision = -1;
  private tick = 0;
  /** Ticks with nobody connected. */
  idleTicks = 0;

  constructor(readonly code: string, private readonly seed: () => number) {}

  get playerCount(): number {
    return this.seats.filter((s) => s.conn).length;
  }

  // ---- Joining and leaving -----------------------------------------------

  join(conn: Connection, name: unknown, chassis: unknown): number | null {
    if (this.match) return this.refuse(conn, 'started', 'That match has already started.');
    const slot = this.freeSlot();
    if (slot === null) return this.refuse(conn, 'full', 'That room is full.');
    this.addSeat(slot, cleanName(name, slot), isChassis(chassis) ? chassis : 'automaton', conn);
    if (this.host < 0) this.host = slot;
    this.welcome(slot);
    this.sendLobby();
    return slot;
  }

  resume(conn: Connection, token: unknown): number | null {
    const seat = this.seats.find((s) => !s.ai && s.token === token);
    if (!seat) return this.refuse(conn, 'expired', 'Your seat is gone.');
    const old = seat.conn;
    seat.conn = conn;
    seat.missing = 0;
    seat.queue = [];
    seat.ack = 0;
    seat.last = { ...IDLE_INPUT, aim: seat.last.aim };
    seat.replicator.reset();
    old?.close();
    this.welcome(seat.slot);
    this.sendLobby();
    if (this.match) this.sendMatch();
    return seat.slot;
  }

  /** The connection dropped. In a match the seat is held for a while; in the lobby it is freed. */
  disconnect(slot: number, conn: Connection): void {
    const seat = this.seat(slot);
    if (!seat || seat.conn !== conn) return;
    seat.conn = null;
    seat.missing = 0;
    if (!this.match) this.removeSeat(seat);
    else this.moveHost();
    this.sendLobby();
    if (this.match) this.match.revision++;
  }

  private refuse(conn: Connection, code: 'full' | 'started' | 'expired', text: string): null {
    conn.send(JSON.stringify({ t: 'error', code, text } satisfies ServerMessage));
    return null;
  }

  private freeSlot(): number | null {
    for (let i = 0; i < MAX_PLAYERS; i++) if (!this.seat(i)) return i;
    return null;
  }

  private seat(slot: number): Seat | undefined {
    return this.seats.find((s) => s.slot === slot);
  }

  private addSeat(slot: number, name: string, chassis: ChassisId, conn: Connection | null): void {
    const seed = this.seed();
    this.seats.push({
      slot, name, chassis, token: makeToken(), conn, missing: 0, ai: conn ? null : new AiPilot(seed),
      rng: new Rng(seed), queue: [], last: IDLE_INPUT, ack: 0, starved: 0, replicator: new Replicator(),
    });
    this.seats.sort((a, b) => a.slot - b.slot);
  }

  private removeSeat(seat: Seat): void {
    this.seats.splice(this.seats.indexOf(seat), 1);
    this.match?.drop(seat.slot);
    this.moveHost();
  }

  private moveHost(): void {
    if (!this.seat(this.host)?.conn) this.host = this.seats.find((s) => s.conn)?.slot ?? -1;
  }

  // ---- Messages ----------------------------------------------------------

  onInput(slot: number, bytes: Uint8Array): void {
    const seat = this.seat(slot);
    const input = decodeInput(bytes);
    if (!seat || !input) return;
    const newest = seat.queue.at(-1)?.seq ?? seat.ack;
    if (input.seq > newest) seat.queue.push(input);
  }

  /** Returns true if the player left the room. */
  onMessage(slot: number, m: ClientMessage): boolean {
    const seat = this.seat(slot);
    if (!seat) return true;
    const isHost = slot === this.host;
    const inLobby = !this.match;
    switch (m.t) {
      case 'chassis':
        if (inLobby && isChassis(m.chassis)) seat.chassis = m.chassis;
        this.sendLobby();
        break;
      case 'addAi': {
        const free = this.freeSlot();
        if (!isHost || !inLobby || free === null) break;
        const chassis = seat.rng.pick(Object.keys(CHASSIS) as ChassisId[]);
        const name = AI_NAMES.find((n) => !this.seats.some((s) => s.name === n)) ?? 'Bot';
        this.addSeat(free, name, chassis, null);
        this.sendLobby();
        break;
      }
      case 'removeAi': {
        const target = this.seat(m.slot);
        if (!isHost || !inLobby || !target?.ai) break;
        this.removeSeat(target);
        this.sendLobby();
        break;
      }
      case 'settings': {
        const { wins, waves } = m.settings ?? {};
        if (!isHost || !inLobby || !Number.isInteger(wins) || !Number.isInteger(waves)) break;
        this.settings = { wins: Math.max(1, Math.min(7, wins)), waves: Math.max(0, Math.min(5, waves)) };
        this.sendLobby();
        break;
      }
      case 'start':
        if (isHost && inLobby) this.start();
        break;
      case 'pick': this.match?.pick(slot, m.index); break;
      case 'skip': this.match?.skip(slot); break;
      case 'reroll': this.match?.reroll(slot); break;
      case 'buyPart': this.match?.buyPart(slot); break;
      case 'buyLife': this.match?.buyLife(slot); break;
      case 'upgrade':
        if (UPGRADE_TARGETS.includes(m.target)) this.match?.upgrade(slot, m.target);
        break;
      case 'bet': this.match?.bet(slot, m.on, m.amount); break;
      case 'again':
        if (isHost && this.match?.phase === 'podium') this.backToLobby();
        break;
      case 'leave':
        seat.conn = null;
        this.removeSeat(seat);
        this.sendLobby();
        return true;
      case 'ping':
        this.sendTo(seat, { t: 'pong', at: m.at });
        break;
    }
    return false;
  }

  private start(): void {
    this.match = new Match(this.seats.map(({ slot, name, chassis }) => ({ slot, name, chassis })), this.settings, this.seed());
    this.sentRevision = -1;
    for (const s of this.seats) {
      s.queue = [];
      s.replicator.reset();
    }
  }

  private backToLobby(): void {
    this.match = null;
    for (const s of [...this.seats]) if (!s.ai && !s.conn) this.removeSeat(s);
    this.sendLobby();
  }

  // ---- Every tick --------------------------------------------------------

  step(): void {
    this.tick++;
    this.idleTicks = this.playerCount ? 0 : this.idleTicks + 1;
    const match = this.match;
    if (!match) return;
    for (const s of [...this.seats]) {
      if (s.ai || s.conn || ++s.missing < RECONNECT_TICKS) continue;
      if (!match.player(s.slot)?.out) match.drop(s.slot);
    }

    for (const s of this.seats) {
      const p = match.player(s.slot);
      if (p) p.away = !s.ai && !s.conn;
    }

    const inputs = new Map<number, InputCmd>();
    for (const s of this.seats) inputs.set(s.slot, s.ai ? this.aiInput(s, match) : this.nextInput(s));
    match.step(inputs);

    // Before the fight itself, so clients know the final loadouts when a new arena arrives.
    if (match.revision !== this.sentRevision) this.sendMatch();

    const fights = new Set<Arena>();
    for (const p of match.players) if (p.arena) fights.add(p.arena);
    for (const s of this.seats) {
      if (!s.conn) continue;
      const view = match.viewOf(s.slot);
      if (!view) continue;
      s.replicator.collect(view.arena, view.arena.events);
      if (s.conn.backlog() > MAX_BACKLOG) continue;
      s.conn.send(s.replicator.write(view.arena, view.robot, s.ack, s.queue.length));
    }
    for (const a of fights) a.events.length = 0;

    if (match.phase === 'wave' && this.tick % RIVALS_EVERY === 0) this.sendRivals(match);
  }

  /** One input per tick. A late one repeats the last movement; a pile-up is squeezed so lag can't build. */
  private nextInput(s: Seat): InputCmd {
    if (!s.conn) return { ...IDLE_INPUT, aim: s.last.aim };
    let next = s.queue.shift();
    if (!next && ++s.starved > MAX_STARVED) return { ...IDLE_INPUT, aim: s.last.aim };
    if (!next) return { ...s.last, fire: false, modA: false, modB: false };
    while (s.queue.length > MAX_QUEUE) {
      const newer = s.queue.shift()!;
      next = {
        ...newer, fire: next.fire || newer.fire, modA: next.modA || newer.modA, modB: next.modB || newer.modB,
      };
    }
    s.ack = next.seq;
    s.starved = 0;
    s.last = next;
    return next;
  }

  private aiInput(s: Seat, match: Match): InputCmd {
    const p = match.player(s.slot)!;
    if (p.inHub) return this.aiInHub(s, match, p);
    return p.arena && p.robot?.alive ? s.ai!.think(p.arena, p.robot) : IDLE_INPUT;
  }

  /** Pick, visit whichever stall is worth it, then wait at the gate. */
  private aiInHub(s: Seat, match: Match, p: MatchPlayer): InputCmd {
    if (p.picksLeft > 0) {
      if (s.rng.next() < 0.02) match.pick(s.slot, Math.floor(s.rng.next() * p.offers.length));
      return { ...IDLE_INPUT, aim: p.robot!.aim };
    }
    const d = match.duel;
    const wantsLife = match.mode !== 'ffa' && !p.boughtLife && p.lives <= 2 && p.scrap >= match.lifeCost(p);
    const wantsBet = d && !p.bet && s.slot !== d.a && s.slot !== d.b && p.scrap > 10 && s.slot % 3 !== 0;
    const hurry = match.phase === 'workshop' && match.remaining < 4 * TICK_RATE;
    const upgrade = UPGRADE_TARGETS.find((t) => (match.upgradeCost(p, t) ?? Infinity) <= p.scrap);
    const wantsPart = p.scrap >= match.partCost(p);
    const kind = hurry ? 'gate' : wantsLife || (upgrade !== undefined && !wantsBet) ? 'forge' : wantsBet ? 'bookie' : wantsPart ? 'parts' : 'gate';
    if (wantsLife) match.buyLife(s.slot);
    else if (wantsBet) match.bet(s.slot, s.slot % 2 ? d.a : d.b, Math.max(1, Math.floor(p.scrap / 4)));
    else if (upgrade !== undefined) match.upgrade(s.slot, upgrade);
    else if (wantsPart) match.buyPart(s.slot);
    const at = HUB.stations!.find((o) => o.kind === kind)!;
    // Spread out instead of piling onto one spot.
    return s.ai!.goTo(p.arena!, p.robot!, { x: at.x + ((s.slot % 4) - 1.5) * 0.7, y: at.y + (s.slot > 3 ? 0.6 : -0.3) });
  }

  // ---- Sending -----------------------------------------------------------

  private sendTo(s: Seat, m: ServerMessage): void {
    s.conn?.send(JSON.stringify(m));
  }

  private welcome(slot: number): void {
    const s = this.seat(slot)!;
    this.sendTo(s, { t: 'welcome', protocol: PROTOCOL, code: this.code, slot, token: s.token });
  }

  private sendLobby(): void {
    const seats: LobbySeat[] = this.seats.map((s) => ({
      slot: s.slot, name: s.name, chassis: s.chassis, ai: s.ai !== null, connected: s.ai !== null || s.conn !== null,
    }));
    for (const s of this.seats) this.sendTo(s, { t: 'lobby', code: this.code, host: this.host, playing: this.match !== null, seats, settings: this.settings });
  }

  private sendMatch(): void {
    const m = this.match!;
    this.sentRevision = m.revision;
    const betsOpen = m.phase === 'workshop';
    const view: MatchView = {
      mode: m.mode, phase: m.phase, wave: m.wave, theme: m.theme, nextTheme: m.nextTheme, round: m.round, winsNeeded: m.settings.wins,
      left: Number.isFinite(m.remaining) ? (m.remaining / TICK_RATE) * 1000 : null,
      ffaNext: m.ffaNext, duel: m.duel, result: m.result, winner: m.winner,
      players: m.players.map((p) => ({
        slot: p.slot, name: p.name, loadout: p.loadout, wins: p.wins, lives: p.lives, out: p.out, outAt: p.outAt,
        // While bets are open, a rival's scrap would give their stake away.
        scrap: betsOpen ? -1 : p.scrap,
        ready: p.ready, inHub: p.inHub, bet: betsOpen ? null : p.bet,
        connected: Boolean(this.seat(p.slot)?.ai || this.seat(p.slot)?.conn),
      })),
    };
    for (const s of this.seats) {
      const p = m.player(s.slot);
      if (!p || !s.conn) continue;
      const you: PrivateView = {
        offers: p.offers, picksLeft: p.picksLeft, rerollCost: m.rerollCost(p), partCost: m.partCost(p), lifeCost: m.lifeCost(p),
        upgradeCosts: [m.upgradeCost(p, 'weapon'), m.upgradeCost(p, 0), m.upgradeCost(p, 1)], boughtLife: p.boughtLife, bet: p.bet, maxBet: m.maxBet(p),
      };
      const players = view.players.map((v) => (v.slot === s.slot ? { ...v, scrap: p.scrap } : v));
      this.sendTo(s, { t: 'match', match: { ...view, players }, you });
    }
  }

  private sendRivals(m: Match): void {
    const rows = m.players
      .filter((p) => p.arena && p.robot)
      .map((p): [number, number, number] => [p.slot, Math.round((p.robot!.hp / p.robot!.maxHp) * 100) / 100, p.inHub ? -1 : m.botsLeft(p.arena!)]);
    for (const s of this.seats) this.sendTo(s, { t: 'rivals', rows });
  }
}
