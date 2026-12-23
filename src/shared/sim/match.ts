import { isBoss, type BotKind } from '../data/bots';
import { FOUNDRY, HUB, stationAt, type ArenaMap, type StationKind } from '../data/maps';
import { buildPower, cogValue, computeStats, starterLoadout, type ChassisId, type Loadout } from '../data/parts';
import { isBossWave, lineUp, WaveDeck, type ThemeId } from '../data/waves';
import { Arena } from './arena';
import { applyOffer, applyUpgrade, rollOffers, upgradeLevel, type Offer, type UpgradeTarget } from './draft';
import { Rng } from './rng';
import { DT, TICK_RATE, type InputCmd, type Robot } from './types';

const secs = (s: number) => Math.round(s * TICK_RATE);

export const TIMING = {
  waveCountdown: secs(2), wave: secs(35), bossWave: secs(55),
  workshop: secs(60), gateOpens: secs(3), duelNoticeMin: secs(9),
  fightCountdown: secs(3), ffa: secs(75), steamStart: secs(35), steamEnd: secs(68), duel: secs(25),
  results: secs(4.5), waveOutro: secs(1.3), deathView: secs(1.6),
};

export const PRICES = { reroll: 10, extraPart: 60, extraLife: 120, upgrade: 60 };
/** Scrap for walking away from a pick. */
export const SKIP_PAY = 15;
/** What fights pay: a base, plus this much per wave so it keeps up with prices. */
export const FIGHT_PAY = { win: 60, winPerWave: 5, lose: 25, losePerWave: 2, jackpot: 50, behind: 10 };
/** Each extra part costs this much more than your last one, for the whole match. */
export const PART_RAMP = 1.6;
/** Each level costs this much more than the one before. */
export const UPGRADE_RAMP = 1.5;
const MAX_INTEREST = 30;
/** More than this at once is noise. The rest wait outside until there is room. */
const MAX_BOTS = 34;
const SPAWN_EVERY = 1.1;
/** Every line-up has arrived after about this many clumps. */
const CLUMPS = 14;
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

export const BOSS_BOUNTY = 60;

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
  partsBought: number;
  bet: Bet | null;
  arena: Arena | null;
  robot: Robot | null;
  /** Done with the wave and walking around the hub. */
  inHub: boolean;
  /** Standing on the launch gate with nothing left to pick. */
  ready: boolean;
  /** Nobody is at the controls, so nobody should wait for them. */
  away: boolean;
  /** Ticks since their wave was decided. */
  waveOver: number;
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
  /** Scrap earned by fighting, by seat. */
  pay: { slot: number; amount: number }[];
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
  theme: ThemeId = 'mixed';
  /** Known one wave ahead, so the hub can warn everyone. */
  nextTheme: ThemeId;
  round = 0;
  duel: Duel | null = null;
  result: RoundResult | null = null;
  winner = -1;
  private readonly rng: Rng;
  private wavesLeft = 0;
  private readonly deck: WaveDeck;
  private toSpawn = new Map<Arena, BotKind[]>();
  private clump = 2;
  private spawnTimer = new Map<Arena, number>();
  private outCount = 0;
  private lastPair = '';
  private hub!: Arena;
  private readonly map: ArenaMap = FOUNDRY;

  constructor(
    entrants: { slot: number; name: string; chassis: ChassisId }[],
    readonly settings: MatchSettings,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.deck = new WaveDeck(new Rng(seed ^ 0x5bd1e995));
    this.nextTheme = this.deck.theme(1);
    this.mode = modeFor(entrants.length);
    this.players = entrants.map((e) => ({
      slot: e.slot, name: e.name, loadout: starterLoadout(e.chassis), scrap: 0, wins: 0,
      lives: this.mode === 'ffa' ? 0 : START_LIVES, boughtLife: false, out: false, outAt: 0, duels: 0,
      offers: [], picksLeft: 0, bonusPicks: 0, rerolls: 0, partsBought: 0, bet: null, arena: null, robot: null,
      inHub: false, ready: false, away: false, waveOver: 0,
    }));
    this.wavesLeft = wavesBeforeFfa(0, settings.waves);
    this.startWave();
  }

  get ffaNext(): boolean {
    return this.mode === 'ffa' && this.wavesLeft <= 0;
  }

  player(slot: number): MatchPlayer | undefined {
    return this.players.find((p) => p.slot === slot);
  }

  private get active(): MatchPlayer[] {
    return this.players.filter((p) => !p.out);
  }

  /** The place this player should be looking at, and their own robot if they have one there. */
  viewOf(slot: number): { arena: Arena; robot: Robot | null } | null {
    if (this.phase === 'podium') return null;
    const p = this.player(slot);
    if (p?.arena) return { arena: p.arena, robot: p.robot };
    // Eliminated: watch someone still fighting, else hang around the hub.
    const other = this.players.find((o) => o.arena && !o.inHub && o.robot?.alive);
    return { arena: other?.arena ?? this.hub, robot: null };
  }

  botsLeft(arena: Arena): number {
    return arena.bots.length + (this.toSpawn.get(arena)?.length ?? 0);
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
    for (const p of this.players) {
      p.arena = p.robot = null;
      p.inHub = p.ready = false;
      p.waveOver = 0;
    }
    this.toSpawn.clear();
    this.spawnTimer.clear();
  }

  private newArena(map = this.map): Arena {
    const a = new Arena(map, Math.floor(this.rng.next() * 2 ** 31));
    a.frozen = true;
    return a;
  }

  // ---- Waves -------------------------------------------------------------

  private startWave(): void {
    this.wave++;
    this.clearArenas();
    this.duel = null;
    this.result = { kind: 'wave', winner: -1, jackpot: false, bets: [], lostLife: [], pay: [] };
    this.hub = this.newArena(HUB);
    this.hub.frozen = false;
    this.hub.peaceful = true;
    for (const [x, y] of HUB.dummies!) this.hub.spawnBot('dummy', x, y).state = 'move';
    this.theme = this.nextTheme;
    this.nextTheme = this.deck.theme(this.wave + 1);
    // Everyone faces the same wave: same bots, same order, same strength.
    const line = lineUp(this.theme, this.wave, this.rng);
    this.clump = Math.max(2, Math.ceil(line.length / CLUMPS));
    for (const p of this.active) {
      p.arena = this.newArena();
      p.robot = p.arena.addRobot(p.slot, computeStats(p.loadout, this.wave), this.map.width / 2, this.map.height / 2);
      this.toSpawn.set(p.arena, [...line]);
      this.spawnTimer.set(p.arena, 0);
    }
    this.begin('wave', TIMING.waveCountdown + (isBossWave(this.wave) ? TIMING.bossWave : TIMING.wave));
  }

  private runWave(): void {
    const done: MatchPlayer[] = [];
    for (const p of this.active) {
      if (p.inHub) continue;
      const a = p.arena!;
      a.frozen = this.phaseTick < TIMING.waveCountdown;
      if (a.frozen) continue;
      this.feedWave(p, a);
      // Leave a moment to see how it ended, then off to the hub without waiting for the others.
      const over = !p.robot!.alive || this.isCleared(a);
      p.waveOver = over ? p.waveOver + 1 : 0;
      if (this.remaining <= 0 || p.waveOver > (p.robot!.alive ? TIMING.waveOutro : TIMING.deathView)) done.push(p);
    }
    if (done.length) this.finishWave(done);
    if (this.phase === 'wave' && this.active.every((p) => p.inHub)) this.startWorkshop();
  }

  private feedWave(p: MatchPlayer, a: Arena): void {
    const waiting = this.toSpawn.get(a) ?? [];
    const timer = (this.spawnTimer.get(a) ?? 0) - DT;
    this.spawnTimer.set(a, timer);
    const room = MAX_BOTS - a.bots.length;
    if (!waiting.length || room <= 0 || timer > 0 || !p.robot!.alive) return;
    // Big waves arrive in clumps, so every wave has finished spawning well before time runs out.
    for (const kind of waiting.splice(0, Math.min(room, this.clump))) {
      const at = a.findSpawnPoint(6);
      a.spawnBot(kind, at.x, at.y, 1 + 0.15 * (this.wave - 1), 1 + 0.08 * (this.wave - 1));
    }
    this.spawnTimer.set(a, SPAWN_EVERY);
  }

  /** Pays out, takes lives, and moves these players to the hub. */
  private finishWave(done: MatchPlayer[]): void {
    const losers: MatchPlayer[] = [];
    for (const p of done) {
      const r = p.robot!;
      // Running out of time with the boss still standing counts as a loss.
      const beaten = !r.alive || p.arena!.bots.some((b) => isBoss(b.kind));
      const earned = r.loot * 2 + (beaten ? 5 : this.isCleared(p.arena!) ? 30 : 15);
      p.scrap += Math.round(earned * (1 + cogValue(p.loadout, 'scavenger')) + Math.min(MAX_INTEREST, p.scrap * cogValue(p.loadout, 'investor')));
      if (!beaten && isBossWave(this.wave)) {
        p.scrap += BOSS_BOUNTY;
        p.bonusPicks++;
      }
      if (beaten && this.mode !== 'ffa') losers.push(p);
    }
    this.result!.lostLife.push(...losers.map((p) => p.slot));
    this.takeLives(losers);
    for (const p of done) {
      if (p.out) p.arena = p.robot = null;
      else this.enterHub(p);
    }
    this.revision++;
    this.checkLastStanding();
  }

  private enterHub(p: MatchPlayer): void {
    p.arena = this.hub;
    p.inHub = true;
    p.rerolls = 0;
    p.bet = null;
    p.picksLeft = 1 + p.bonusPicks;
    p.bonusPicks = 0;
    p.offers = rollOffers(p.loadout, this.rng, this.wave === 1);
    const [x, y] = HUB.starts[this.hub.robots.length % HUB.starts.length];
    p.robot = this.hub.addRobot(p.slot, computeStats(p.loadout, this.wave), x, y);
  }

  /** Costs each of them a life. If several run out at once, whoever lasted longest, then hit hardest, ranks higher. */
  private takeLives(hit: MatchPlayer[]): void {
    const lasted = (p: MatchPlayer) => (p.robot?.alive === false ? p.robot.diedAt : Infinity);
    for (const p of hit) p.lives--;
    const dead = hit.filter((p) => p.lives <= 0);
    dead.sort((a, b) => (lasted(a) === lasted(b) ? (a.robot?.damageDealt ?? 0) - (b.robot?.damageDealt ?? 0) : lasted(a) - lasted(b)));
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

  // ---- The hub ----------------------------------------------------------

  /** Everyone is in. From here the clock runs toward the next fight. */
  private startWorkshop(): void {
    this.wavesLeft--;
    if (this.mode === 'lives') this.duel = this.matchDuel();
    this.begin('workshop', TIMING.workshop);
  }

  private runWorkshop(): void {
    // The gate opens early once everyone stands on it, but bettors always get time to think.
    const soonest = this.duel ? Math.max(TIMING.gateOpens, TIMING.duelNoticeMin - this.phaseTick) : TIMING.gateOpens;
    if (this.remaining > soonest && this.active.every((p) => p.ready || p.away)) {
      this.remaining = soonest;
      this.revision++;
    }
    if (this.remaining > 0) return;
    for (const p of this.active) while (p.picksLeft > 0) this.autoPick(p);
    if (this.duel) this.startDuel();
    else if (this.ffaNext) this.startFfa();
    else this.startWave();
  }

  private checkGate(): void {
    for (const p of this.active) {
      const ready = p.inHub && p.picksLeft === 0 && this.atStation(p, 'gate');
      if (ready !== p.ready) this.revision++;
      p.ready = ready;
    }
  }

  private atStation(p: MatchPlayer, kind: StationKind): boolean {
    return p.robot !== null && stationAt(HUB, p.robot.x, p.robot.y)?.kind === kind;
  }

  private shopper(slot: number): MatchPlayer | null {
    const p = this.player(slot);
    return p && !p.out && p.inHub ? p : null;
  }

  pick(slot: number, index: number): boolean {
    const p = this.shopper(slot);
    const offer = p?.offers[index];
    if (!p || p.picksLeft <= 0) return false;
    if (!offer) return false;
    p.loadout = applyOffer(p.loadout, offer);
    this.hub.refit(p.robot!, computeStats(p.loadout, this.wave));
    this.usePick(p);
    return true;
  }

  /** Keep what you have, for a little scrap. */
  skip(slot: number): boolean {
    const p = this.shopper(slot);
    if (!p || p.picksLeft <= 0) return false;
    p.scrap += SKIP_PAY;
    this.usePick(p);
    return true;
  }

  private usePick(p: MatchPlayer): void {
    p.picksLeft--;
    p.offers = p.picksLeft > 0 ? rollOffers(p.loadout, this.rng, false) : [];
    this.revision++;
  }

  /** Out of time: take the first thing that doesn't throw away something you chose yourself. */
  private autoPick(p: MatchPlayer): void {
    const index = p.offers.findIndex((o) => (o.kind === 'module' ? !o.replaces : o.kind === 'cog' || o.id === p.loadout.weapon));
    if (index < 0 || !this.pick(p.slot, index)) this.skip(p.slot);
  }

  private reward(p: MatchPlayer, won: boolean, extra = 0): { slot: number; amount: number } {
    const amount = (won ? FIGHT_PAY.win + FIGHT_PAY.winPerWave * this.wave : FIGHT_PAY.lose + FIGHT_PAY.losePerWave * this.wave) + extra;
    p.scrap += amount;
    return { slot: p.slot, amount };
  }

  private pay(p: MatchPlayer, cost: number): boolean {
    if (p.scrap < cost) return false;
    p.scrap -= cost;
    this.revision++;
    return true;
  }

  private price(p: MatchPlayer, base: number): number {
    return Math.round(Math.round(base / 5) * 5 * (1 - cogValue(p.loadout, 'bargain')));
  }

  rerollCost(p: MatchPlayer): number {
    return this.price(p, PRICES.reroll * (p.rerolls + 1));
  }

  partCost(p: MatchPlayer): number {
    return this.price(p, PRICES.extraPart * PART_RAMP ** p.partsBought);
  }

  lifeCost(p: MatchPlayer): number {
    return this.price(p, PRICES.extraLife);
  }

  /** Null when there is nothing there to improve. */
  upgradeCost(p: MatchPlayer, target: UpgradeTarget): number | null {
    const level = upgradeLevel(p.loadout, target);
    return level === null ? null : this.price(p, PRICES.upgrade * UPGRADE_RAMP ** (level - 1));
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
    if (!p || p.picksLeft > 0 || !this.atStation(p, 'parts') || (this.phase === 'workshop' && this.remaining < secs(1.5)) || !this.pay(p, this.partCost(p))) return false;
    p.partsBought++;
    p.picksLeft = 1;
    p.offers = rollOffers(p.loadout, this.rng, false);
    return true;
  }

  buyLife(slot: number): boolean {
    const p = this.shopper(slot);
    if (!p || this.mode === 'ffa' || p.boughtLife || !this.atStation(p, 'forge') || !this.pay(p, this.lifeCost(p))) return false;
    p.boughtLife = true;
    p.lives++;
    return true;
  }

  upgrade(slot: number, target: UpgradeTarget): boolean {
    const p = this.shopper(slot);
    // The parts on offer were rolled for what you wear now, so choose first.
    if (!p || p.picksLeft > 0 || !this.atStation(p, 'forge')) return false;
    const cost = this.upgradeCost(p, target);
    if (cost === null || !this.pay(p, cost)) return false;
    p.loadout = applyUpgrade(p.loadout, target);
    this.hub.refit(p.robot!, computeStats(p.loadout, this.wave));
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
    if (!p || !d || this.phase !== 'workshop' || !this.atStation(p, 'bookie') || slot === d.a || slot === d.b || (on !== d.a && on !== d.b)) return false;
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
      p.robot = arena.addRobot(p.slot, computeStats(p.loadout, this.wave), x, y);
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
    const result: RoundResult = { kind: 'duel', winner: winner.slot, jackpot: false, bets: [], lostLife: [loser.slot], pay: [] };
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
    result.pay = [this.reward(winner, true, result.jackpot ? FIGHT_PAY.jackpot : 0), this.reward(loser, false)];
    winner.bonusPicks++;
    this.takeLives([loser]);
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
    const pay = this.active.map((p) => this.reward(p, p === winner, p.wins === fewest ? FIGHT_PAY.behind : 0));
    this.wavesLeft = wavesBeforeFfa(this.round, this.settings.waves);
    this.finishRound({ kind: 'ffa', winner: winner.slot, jackpot: false, bets: [], lostLife: [], pay });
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
    if (p.inHub && p.robot) this.hub.removeRobot(p.robot);
    if (this.phase === 'wave' || this.phase === 'workshop') {
      p.arena = p.robot = null;
      p.inHub = false;
    }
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
    const arenas = new Set<Arena>(this.phase === 'wave' || this.phase === 'workshop' ? [this.hub] : []);
    for (const p of this.players) if (p.arena) arenas.add(p.arena);
    for (const a of arenas) {
      const byRobot = new Map<number, InputCmd>();
      for (const r of a.robots) {
        const input = inputs.get(r.slot);
        if (input) byRobot.set(r.id, input);
      }
      a.step(byRobot);
    }
    if (this.phase === 'wave' || this.phase === 'workshop') this.checkGate();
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
