import { FOUNDRY, type ArenaMap } from '../data/maps';
import { buildPower, computeStats, starterLoadout, type ChassisId, type Loadout } from '../data/parts';
import { Arena } from './arena';
import { applyOffer, rollOffers, type Offer } from './draft';
import { Rng } from './rng';
import { DT, TICK_RATE, type InputCmd, type Robot } from './types';

const secs = (s: number) => Math.round(s * TICK_RATE);

export const TIMING = {
  waveCountdown: secs(2), wave: secs(35),
  workshop: secs(14), workshopAfterPicks: secs(2.5), duelNoticeMin: secs(9),
  fightCountdown: secs(3), ffa: secs(75), steamStart: secs(35), steamEnd: secs(68), duel: secs(25),
  results: secs(4.5), waveOutro: secs(1.3), deathView: secs(1.6),
};

export const PRICES = { reroll: 10, extraPart: 60, extraLife: 120 };
export const START_LIVES = 3;
const FAVOURITE_GAP = 2;

export interface MatchSettings {
  /** FFA wins needed. */
  wins: number;
  /** Waves before each FFA; 0 means it speeds up as the match goes on. */
  waves: number;
}

export const DEFAULT_SETTINGS: MatchSettings = { wins: 5, waves: 0 };

/** Up to 4 players: first to N free-for-all wins. 5 or more: duels with lives. Alone: survive. */
export type Mode = 'ffa' | 'lives' | 'solo';

export function modeFor(players: number): Mode {
  return players <= 1 ? 'solo' : players <= 4 ? 'ffa' : 'lives';
}

export function wavesBeforeFfa(ffaIndex: number, setting: number): number {
  return setting > 0 ? setting : ffaIndex < 4 ? 3 : ffaIndex < 8 ? 2 : 1;
}

export type PhaseKind = 'wave' | 'workshop' | 'ffa' | 'duel' | 'results' | 'podium';

export interface MatchPlayer {
  slot: number;
  name: string;
  loadout: Loadout;
  scrap: number;
  wins: number;
  lives: number;
  boughtLife: boolean;
  out: boolean;
  /** Order of elimination, higher is better. */
  outAt: number;
  duels: number;
  offers: Offer[];
  picksLeft: number;
  bonusPicks: number;
  rerolls: number;
  bet: Bet | null;
  arena: Arena | null;
  robot: Robot | null;
}

export interface Bet {
  on: number;
  amount: number;
}

export interface Duel {
  a: number;
  b: number;
  /** Total returned per scrap staked on each fighter. */
  oddsA: number;
  oddsB: number;
}

export interface RoundResult {
  kind: 'wave' | 'ffa' | 'duel';
  /** Winner's seat, or -1. */
  winner: number;
  jackpot: boolean;
  /** Scrap won or lost on the duel, by seat. */
  bets: { slot: number; on: number; gain: number }[];
  lostLife: number[];
}

export class Match {
  readonly mode: Mode;
  readonly players: MatchPlayer[];
  phase: PhaseKind = 'wave';
  /** Ticks since this phase began. */
  phaseTick = 0;
  /** Ticks until the phase ends by itself. */
  remaining = 0;
  /** Bumps whenever anything players see outside the fight changes. */
  revision = 0;
  wave = 0;
  round = 0;
  duel: Duel | null = null;
  result: RoundResult | null = null;
  winner = -1;
  private readonly rng: Rng;
  private wavesLeft = 0;
  private toSpawn = new Map<Arena, number>();
  private spawnTimer = new Map<Arena, number>();
  private outCount = 0;
  private lastPair = '';
  private readonly map: ArenaMap = FOUNDRY;

  constructor(
    entrants: { slot: number; name: string; chassis: ChassisId }[],
    readonly settings: MatchSettings,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.mode = modeFor(entrants.length);
    this.players = entrants.map((e) => ({
      slot: e.slot, name: e.name, loadout: starterLoadout(e.chassis), scrap: 0, wins: 0,
      lives: this.mode === 'ffa' ? 0 : START_LIVES, boughtLife: false, out: false, outAt: 0, duels: 0,
      offers: [], picksLeft: 0, bonusPicks: 0, rerolls: 0, bet: null, arena: null, robot: null,
    }));
    this.wavesLeft = wavesBeforeFfa(0, settings.waves);
    this.startWave();
  }

  player(slot: number): MatchPlayer | undefined {
    return this.players.find((p) => p.slot === slot);
  }

  private get active(): MatchPlayer[] {
    return this.players.filter((p) => !p.out);
  }

  /** The fight this player should be watching, and their own robot if it is still up. */
  viewOf(slot: number): { arena: Arena; robot: Robot | null } | null {
    const p = this.player(slot);
    // After dying in a wave, stay long enough to see it happen before watching someone else.
    const lingering = p?.robot && p.arena && p.arena.tick - p.robot.diedAt < TIMING.deathView;
    if (p?.arena && (this.phase !== 'wave' || p.robot?.alive || lingering)) {
      return { arena: p.arena, robot: p.robot };
    }
    // Knocked out or eliminated: watch someone who is still fighting, else stay put.
    const other = this.players.find((o) => o.arena && o.robot?.alive && (this.phase !== 'wave' || !this.isCleared(o.arena)));
    const arena = other?.arena ?? p?.arena ?? this.players.find((o) => o.arena)?.arena;
    return arena ? { arena, robot: null } : null;
  }

  botsLeft(arena: Arena): number {
    return arena.bots.length + (this.toSpawn.get(arena) ?? 0);
  }

  private isCleared(arena: Arena): boolean {
    return this.botsLeft(arena) === 0;
  }

  private begin(phase: PhaseKind, ticks: number): void {
    this.phase = phase;
    this.phaseTick = 0;
    this.remaining = ticks;
    this.revision++;
  }

  private clearArenas(): void {
    for (const p of this.players) p.arena = p.robot = null;
    this.toSpawn.clear();
    this.spawnTimer.clear();
  }

  private newArena(): Arena {
    const a = new Arena(this.map, Math.floor(this.rng.next() * 2 ** 31));
    a.frozen = true;
    return a;
  }

  // ---- Waves -------------------------------------------------------------

  private startWave(): void {
    this.wave++;
    this.clearArenas();
    this.duel = null;
    // Everyone faces the same wave: same size, same strength.
    const count = Math.min(38, 5 + this.wave * 2);
    for (const p of this.active) {
      p.arena = this.newArena();
      p.robot = p.arena.addRobot(p.slot, computeStats(p.loadout), this.map.width / 2, this.map.height / 2);
      this.toSpawn.set(p.arena, count);
      this.spawnTimer.set(p.arena, 0);
    }
    this.begin('wave', TIMING.waveCountdown + TIMING.wave);
  }

  private runWave(): void {
    let fighting = 0;
    for (const p of this.active) {
      const a = p.arena!;
      a.frozen = this.phaseTick < TIMING.waveCountdown;
      if (a.frozen) {
        fighting++;
        continue;
      }
      const left = this.toSpawn.get(a) ?? 0;
      const timer = (this.spawnTimer.get(a) ?? 0) - DT;
      this.spawnTimer.set(a, timer);
      if (left > 0 && timer <= 0 && p.robot!.alive) {
        // Big waves arrive in clumps, so every wave has finished spawning well before time runs out.
        const clump = Math.min(left, this.wave > 6 ? 3 : 2);
        for (let i = 0; i < clump; i++) {
          const at = a.findSpawnPoint(6);
          a.spawnBot(a.rng.next() < 0.68 ? 'chaser' : 'gunner', at.x, at.y, 1 + 0.13 * (this.wave - 1), 1 + 0.08 * (this.wave - 1));
        }
        this.toSpawn.set(a, left - clump);
        this.spawnTimer.set(a, 1.1);
      }
      if (p.robot!.alive && !this.isCleared(a)) fighting++;
    }
    if (fighting === 0 && this.remaining > TIMING.waveOutro) {
      this.remaining = TIMING.waveOutro;
      this.revision++;
    }
    if (this.remaining <= 0) this.endWave();
  }

  private endWave(): void {
    const result: RoundResult = { kind: 'wave', winner: -1, jackpot: false, bets: [], lostLife: [] };
    for (const p of this.active) {
      const r = p.robot!;
      p.scrap += r.kills * 2 + (r.alive ? (this.isCleared(p.arena!) ? 30 : 15) : 5);
      if (!r.alive && this.mode !== 'ffa') result.lostLife.push(p.slot);
    }
    this.takeLives(result.lostLife);
    this.result = result;
    if (this.checkLastStanding()) return;
    this.startWorkshop();
  }

  /** Costs each seat a life. If that would knock out everyone left, whoever lasted longest wins. */
  private takeLives(slots: number[]): void {
    const hit = slots.map((s) => this.player(s)!);
    for (const p of hit) p.lives--;
    const dead = hit.filter((p) => p.lives <= 0).sort((a, b) => (a.robot?.diedAt ?? 0) - (b.robot?.diedAt ?? 0));
    for (const p of dead) this.eliminate(p);
  }

  private eliminate(p: MatchPlayer): void {
    if (p.out) return;
    p.out = true;
    p.outAt = ++this.outCount;
    this.revision++;
  }

  private checkLastStanding(): boolean {
    const left = this.active;
    if (this.mode === 'solo' ? left.length > 0 : left.length > 1) return false;
    this.winner = left[0]?.slot ?? [...this.players].sort((a, b) => b.outAt - a.outAt)[0].slot;
    this.clearArenas();
    this.begin('podium', Infinity);
    return true;
  }

  // ---- Workshop ----------------------------------------------------------

  private startWorkshop(): void {
    this.clearArenas();
    for (const p of this.active) {
      p.rerolls = 0;
      p.bet = null;
      p.picksLeft = 1 + p.bonusPicks;
      p.bonusPicks = 0;
      p.offers = rollOffers(p.loadout, this.rng, this.wave === 1);
    }
    this.wavesLeft--;
    if (this.mode === 'lives') this.duel = this.matchDuel();
    this.begin('workshop', TIMING.workshop);
  }

  private runWorkshop(): void {
    const done = this.active.every((p) => p.picksLeft === 0);
    // Once everyone has chosen, leave just enough time to watch the part snap on and to place bets.
    const soonest = this.duel ? Math.max(TIMING.workshopAfterPicks, TIMING.duelNoticeMin - this.phaseTick) : TIMING.workshopAfterPicks;
    if (done && this.remaining > soonest) {
      this.remaining = soonest;
      this.revision++;
    }
    if (this.remaining > 0) return;
    for (const p of this.active) while (p.picksLeft > 0) this.pick(p.slot, 0);
    if (this.duel) this.startDuel();
    else if (this.mode === 'ffa' && this.wavesLeft <= 0) this.startFfa();
    else this.startWave();
  }

  private shopper(slot: number): MatchPlayer | null {
    const p = this.player(slot);
    return this.phase === 'workshop' && p && !p.out ? p : null;
  }

  pick(slot: number, index: number): boolean {
    const p = this.shopper(slot);
    const offer = p?.offers[index];
    if (!p || p.picksLeft <= 0) return false;
    if (offer) p.loadout = applyOffer(p.loadout, offer);
    p.picksLeft--;
    p.offers = p.picksLeft > 0 ? rollOffers(p.loadout, this.rng, false) : [];
    this.revision++;
    return true;
  }

  private pay(p: MatchPlayer, cost: number): boolean {
    if (p.scrap < cost) return false;
    p.scrap -= cost;
    this.revision++;
    return true;
  }

  rerollCost(p: MatchPlayer): number {
    return PRICES.reroll * (p.rerolls + 1);
  }

  reroll(slot: number): boolean {
    const p = this.shopper(slot);
    if (!p || p.picksLeft <= 0 || !this.pay(p, this.rerollCost(p))) return false;
    p.rerolls++;
    p.offers = rollOffers(p.loadout, this.rng, false);
    return true;
  }

  buyPart(slot: number): boolean {
    const p = this.shopper(slot);
    // Too late to choose, or already choosing.
    if (!p || p.picksLeft > 0 || this.remaining < secs(1.5) || !this.pay(p, PRICES.extraPart)) return false;
    p.picksLeft = 1;
    p.offers = rollOffers(p.loadout, this.rng, false);
    return true;
  }

  buyLife(slot: number): boolean {
    const p = this.shopper(slot);
    if (!p || this.mode === 'ffa' || p.boughtLife || !this.pay(p, PRICES.extraLife)) return false;
    p.boughtLife = true;
    p.lives++;
    return true;
  }

  // ---- Duels -------------------------------------------------------------

  /** Shuffled, but whoever has duelled least always goes first, and pairs don't repeat back to back. */
  private matchDuel(): Duel {
    const order = this.active.map((p) => ({ p, k: p.duels + this.rng.next() * 0.9 })).sort((x, y) => x.k - y.k).map((x) => x.p);
    const a = order[0];
    const b = order.slice(1).find((p) => this.pairKey(a, p) !== this.lastPair) ?? order[1];
    this.lastPair = this.pairKey(a, b);
    a.duels++;
    b.duels++;
    const gap = buildPower(a.loadout) - buildPower(b.loadout);
    const [oddsA, oddsB] = gap >= FAVOURITE_GAP ? [1.5, 3] : gap <= -FAVOURITE_GAP ? [3, 1.5] : [2, 2];
    return { a: a.slot, b: b.slot, oddsA, oddsB };
  }

  private pairKey(a: MatchPlayer, b: MatchPlayer): string {
    return [a.slot, b.slot].sort().join('-');
  }

  /** Most you may stake: half of what you own, counting a bet you are changing. */
  maxBet(p: MatchPlayer): number {
    return Math.floor((p.scrap + (p.bet?.amount ?? 0)) / 2);
  }

  bet(slot: number, on: number, amount: number): boolean {
    const p = this.shopper(slot);
    const d = this.duel;
    if (!p || !d || slot === d.a || slot === d.b || (on !== d.a && on !== d.b)) return false;
    if (!Number.isInteger(amount) || amount <= 0 || amount > this.maxBet(p)) return false;
    p.scrap += (p.bet?.amount ?? 0) - amount;
    p.bet = { on, amount };
    this.revision++;
    return true;
  }

  private startFight(fighters: MatchPlayer[]): Arena {
    this.clearArenas();
    this.round++;
    const arena = this.newArena();
    const order = fighters.map((p) => ({ p, k: this.rng.next() })).sort((a, b) => a.k - b.k);
    order.forEach(({ p }, i) => {
      const [x, y] = this.map.starts[i];
      p.robot = arena.addRobot(p.slot, computeStats(p.loadout), x, y);
    });
    for (const p of this.players) p.arena = arena;
    return arena;
  }

  private startDuel(): void {
    this.startFight([this.player(this.duel!.a)!, this.player(this.duel!.b)!]);
    this.begin('duel', TIMING.fightCountdown + TIMING.duel);
  }

  private runDuel(): void {
    const a = this.player(this.duel!.a)!;
    const b = this.player(this.duel!.b)!;
    a.arena!.frozen = this.phaseTick < TIMING.fightCountdown;
    if (a.robot!.alive && b.robot!.alive && this.remaining > 0) return;
    const [winner, loser] = this.betterOf(a, b) === a ? [a, b] : [b, a];
    this.settleDuel(winner, loser);
  }

  /** Survivor first, then damage dealt, then health left. */
  private betterOf(a: MatchPlayer, b: MatchPlayer): MatchPlayer {
    const x = a.robot!;
    const y = b.robot!;
    if (x.alive !== y.alive) return x.alive ? a : b;
    if (Math.abs(x.damageDealt - y.damageDealt) > 0.01) return x.damageDealt > y.damageDealt ? a : b;
    if (x.hp / x.maxHp !== y.hp / y.maxHp) return x.hp / x.maxHp > y.hp / y.maxHp ? a : b;
    return this.rng.next() < 0.5 ? a : b;
  }

  private settleDuel(winner: MatchPlayer, loser: MatchPlayer): void {
    const d = this.duel!;
    const result: RoundResult = { kind: 'duel', winner: winner.slot, jackpot: false, bets: [], lostLife: [loser.slot] };
    let placed = 0;
    let backed = 0;
    for (const p of this.players) {
      if (!p.bet) continue;
      placed++;
      const won = p.bet.on === winner.slot;
      if (won) {
        backed++;
        p.scrap += Math.round(p.bet.amount * (winner.slot === d.a ? d.oddsA : d.oddsB));
      }
      const odds = winner.slot === d.a ? d.oddsA : d.oddsB;
      result.bets.push({ slot: p.slot, on: p.bet.on, gain: won ? Math.round(p.bet.amount * odds) - p.bet.amount : -p.bet.amount });
      p.bet = null;
    }
    // Everyone who bet was against you, and you won anyway.
    result.jackpot = placed > 0 && backed === 0;
    winner.scrap += 50 + (result.jackpot ? 50 : 0);
    winner.bonusPicks++;
    loser.scrap += 20;
    this.takeLives([loser.slot]);
    this.finishRound(result);
  }

  // ---- Free-for-all ------------------------------------------------------

  private startFfa(): void {
    this.startFight(this.active);
    this.begin('ffa', TIMING.fightCountdown + TIMING.ffa);
  }

  private runFfa(): void {
    const fighters = this.players.filter((p) => p.robot);
    const arena = fighters[0].arena!;
    const t = this.phaseTick - TIMING.fightCountdown;
    arena.frozen = t < 0;
    if (t >= TIMING.steamStart) {
      const full = Math.hypot(this.map.width, this.map.height) / 2;
      const k = Math.min(1, (t - TIMING.steamStart) / (TIMING.steamEnd - TIMING.steamStart));
      arena.steam = full * (1 - k);
    }
    const alive = fighters.filter((p) => p.robot!.alive);
    if (alive.length > 1 && this.remaining > 0) return;
    // Nobody left means the last ones fell on the same tick: compare only those.
    const last = Math.max(...fighters.map((p) => p.robot!.diedAt));
    const pool = alive.length ? alive : fighters.filter((p) => p.robot!.diedAt === last);
    const winner = pool.reduce((a, b) => this.betterOf(a, b));
    winner.wins++;
    const fewest = Math.min(...this.active.map((p) => p.wins));
    for (const p of this.active) p.scrap += (p === winner ? 40 : 20) + (p.wins === fewest ? 10 : 0);
    this.wavesLeft = wavesBeforeFfa(this.round, this.settings.waves);
    this.finishRound({ kind: 'ffa', winner: winner.slot, jackpot: false, bets: [], lostLife: [] });
  }

  private finishRound(result: RoundResult): void {
    this.result = result;
    // The arena stays up through the results so everyone sees the final blow land.
    for (const p of this.players) if (p.arena) p.arena.steam = Infinity;
    this.begin('results', TIMING.results);
  }

  private endResults(): void {
    const champion = this.mode === 'ffa' ? this.players.find((p) => p.wins >= this.settings.wins) : undefined;
    if (champion) {
      this.winner = champion.slot;
      this.clearArenas();
      this.begin('podium', Infinity);
      return;
    }
    if (!this.checkLastStanding()) this.startWave();
  }

  // ---- Running -----------------------------------------------------------

  /** Someone left for good. */
  drop(slot: number): void {
    const p = this.player(slot);
    if (!p || p.out || this.phase === 'podium') return;
    if (p.robot?.alive) {
      p.robot.alive = false;
      p.robot.hp = 0;
      p.robot.diedAt = p.arena?.tick ?? 0;
    }
    p.picksLeft = 0;
    this.eliminate(p);
    // Fights settle themselves; between fights the match may simply be over.
    if (this.phase !== 'duel' && this.phase !== 'ffa' && this.phase !== 'results') {
      if (this.checkLastStanding()) return;
      if (this.phase === 'workshop' && this.duel && (this.duel.a === slot || this.duel.b === slot)) {
        this.refundBets();
        this.duel = this.matchDuel();
      }
    }
  }

  private refundBets(): void {
    for (const p of this.players) {
      if (p.bet) p.scrap += p.bet.amount;
      p.bet = null;
    }
  }

  step(inputs: ReadonlyMap<number, InputCmd>): void {
    this.phaseTick++;
    this.remaining--;
    const arenas = new Set<Arena>();
    for (const p of this.players) if (p.arena) arenas.add(p.arena);
    for (const a of arenas) {
      const byRobot = new Map<number, InputCmd>();
      for (const r of a.robots) {
        const input = inputs.get(r.slot);
        if (input) byRobot.set(r.id, input);
      }
      a.step(byRobot);
    }
    switch (this.phase) {
      case 'wave': return this.runWave();
      case 'workshop': return this.runWorkshop();
      case 'ffa': return this.runFfa();
      case 'duel': return this.runDuel();
      case 'results': return this.remaining <= 0 ? this.endResults() : undefined;
      case 'podium': return;
    }
  }
}
