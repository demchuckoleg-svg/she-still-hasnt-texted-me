import { computeStats, type ChassisId, type Stats } from '../../shared/data/parts';
import { encodeInput, PROTOCOL, type ClientMessage, type MatchView, type PrivateView, type ServerMessage } from '../../shared/net/protocol';
import type { InputCmd } from '../../shared/sim/types';
import { store } from '../ui/dom';
import { Fight } from './fight';
import { openPractice, openSocket, type Transport } from './transport';

type Lobby = Extract<ServerMessage, { t: 'lobby' }>;

const RETRY_MS = [300, 800, 1500, 2500, 4000];
/** The server holds a seat for a minute. */
const GIVE_UP_MS = 62_000;

export type Status = 'offline' | 'connecting' | 'online' | 'reconnecting';

/** Everything this player knows about the room they are in, and the pipe to it. */
export class Session {
  status: Status = 'offline';
  practice = false;
  slot = -1;
  code = '';
  lobby: Lobby | null = null;
  match: MatchView | null = null;
  you: PrivateView | null = null;
  rivals: [number, number, number][] = [];
  fight: Fight | null = null;
  /** When the current phase ends, on this machine's clock. */
  deadline: number | null = null;
  error = '';
  ping = 0;

  private transport: Transport | null = null;
  private token = '';
  private lostAt = 0;
  private attempts = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly changed: () => void) {
    setInterval(() => this.status === 'online' && this.send({ t: 'ping', at: performance.now() }), 2000);
  }

  create(name: string, chassis: ChassisId): void {
    this.connect({ t: 'create', protocol: PROTOCOL, name, chassis });
  }

  join(code: string, name: string, chassis: ChassisId): void {
    this.connect({ t: 'join', protocol: PROTOCOL, code, name, chassis });
  }

  /** Picks up a seat from before a page reload, if there was one. */
  resumeSaved(): boolean {
    const [code, token] = (store.get('session', 'seat') ?? '').split(' ');
    if (!code || !token) return false;
    this.code = code;
    this.token = token;
    this.lostAt = performance.now();
    this.status = 'reconnecting';
    this.reconnect();
    return true;
  }

  startPractice(name: string, chassis: ChassisId): void {
    this.reset();
    this.practice = true;
    this.status = 'online';
    this.transport = openPractice(this.events(), name, chassis);
    for (let i = 0; i < 3; i++) this.send({ t: 'addAi' });
    this.changed();
  }

  leave(): void {
    this.send({ t: 'leave' });
    this.reset();
    this.changed();
  }

  send(m: ClientMessage): void {
    this.transport?.send(m);
  }

  sendInput(i: InputCmd): void {
    this.transport?.sendInput(encodeInput(i));
  }

  private reset(): void {
    if (this.retry) clearTimeout(this.retry);
    this.transport?.close();
    this.transport = null;
    this.status = 'offline';
    this.practice = false;
    this.slot = -1;
    this.lobby = this.match = this.you = this.fight = null;
    this.deadline = null;
    this.error = this.code = this.token = '';
    this.attempts = 0;
    store.set('session', 'seat', null);
  }

  private connect(first: ClientMessage): void {
    this.reset();
    this.status = 'connecting';
    this.transport = openSocket(this.events(), () => this.send(first));
    this.changed();
  }

  private reconnect(): void {
    this.transport?.close();
    this.transport = openSocket(this.events(), () =>
      this.send({ t: 'resume', protocol: PROTOCOL, code: this.code, token: this.token }));
  }

  private events() {
    return {
      message: (m: ServerMessage) => this.onMessage(m),
      snapshot: (b: Uint8Array) => this.onSnapshot(b),
      closed: () => this.onClosed(),
    };
  }

  private onClosed(): void {
    if (this.status === 'offline') return;
    if (this.status === 'connecting') {
      this.reset();
      this.error = "Can't reach the server. Check your connection, or try practice.";
    } else {
      if (this.status === 'online') this.lostAt = performance.now();
      this.status = 'reconnecting';
      if (performance.now() - this.lostAt > GIVE_UP_MS) {
        this.reset();
        this.error = 'Lost the connection for too long, so your seat was given up.';
      } else {
        this.retry = setTimeout(() => this.reconnect(), RETRY_MS[Math.min(this.attempts++, RETRY_MS.length - 1)]);
      }
    }
    this.changed();
  }

  private onMessage(m: ServerMessage): void {
    switch (m.t) {
      case 'welcome':
        this.status = 'online';
        this.attempts = 0;
        this.slot = m.slot;
        this.code = m.code;
        this.token = m.token;
        if (!this.practice) store.set('session', 'seat', `${m.code} ${m.token}`);
        break;
      case 'lobby':
        this.lobby = m;
        break;
      case 'match':
        this.match = m.match;
        this.you = m.you;
        this.deadline = m.match.left === null ? null : performance.now() + m.match.left;
        if (m.match.phase === 'podium') this.fight = null;
        // Parts can change while you stand in the hub.
        if (this.fight) this.fight.stats = this.myStats();
        break;
      case 'rivals':
        this.rivals = m.rows;
        break;
      case 'pong':
        this.ping = performance.now() - m.at;
        return;
      case 'error':
        this.reset();
        this.error = m.text;
        break;
    }
    // Rematch: the host sent everyone back to the lobby.
    if (m.t === 'lobby' && this.match?.phase === 'podium' && !m.playing) {
      this.match = this.you = this.fight = null;
      this.deadline = null;
    }
    this.changed();
  }

  private myStats(): Stats | null {
    const mine = this.match?.players.find((p) => p.slot === this.slot);
    return mine && !mine.out ? computeStats(mine.loadout, this.match!.wave) : null;
  }

  private onSnapshot(bytes: Uint8Array): void {
    const id = Fight.idOf(bytes);
    if (this.fight?.arenaId !== id) {
      this.fight = new Fight(bytes, this.myStats());
    }
    this.fight.receive(bytes, performance.now());
  }
}
