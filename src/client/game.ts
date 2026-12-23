import { starterLoadout } from '../shared/data/parts';
import { DT } from '../shared/sim/types';
import { Sound } from './audio';
import { Input } from './input/input';
import { Session } from './net/session';
import { Screens } from './ui/screens';
import { World, type Pilot } from './view/world';

/** Ties controls, network and drawing together, one animation frame at a time. */
export class Game {
  readonly session: Session;
  readonly world: World;
  private readonly sound = new Sound();
  private readonly screens: Screens;
  private readonly input: Input;
  private lastFrame = 0;
  private accumulator = 0;

  constructor(private readonly app: HTMLElement) {
    this.world = new World(app, this.sound);
    this.input = new Input(this.world.surface, {
      screenAngle: (x, y) => this.world.screenAngle(x, y),
      autoAim: () => this.world.autoAim(this.session.fight?.stats?.range ?? 8),
    });
    this.session = new Session(() => this.screens.refresh());
    this.screens = new Screens(app, this.session, this.sound);
    this.session.resumeSaved();
    this.screens.refresh();
    requestAnimationFrame((t) => this.frame(t));
  }

  private pilots(): Pilot[] {
    const { match, lobby } = this.session;
    if (match) {
      const all = match.players.map(({ slot, name, loadout, out }) => ({ slot, name, loadout, out }));
      if (match.phase !== 'podium') return all;
      // Winner in the front row.
      return all.sort((a, b) => Number(b.slot === match.winner) - Number(a.slot === match.winner));
    }
    if (lobby) return lobby.seats.map((s) => ({ slot: s.slot, name: s.name, loadout: starterLoadout(s.chassis) }));
    return [{ slot: 0, name: '', loadout: starterLoadout(this.screens.chassis) }];
  }

  private frame(now: number): void {
    requestAnimationFrame((t) => this.frame(t));
    // A long pause (hidden tab) resumes instead of fast-forwarding.
    const dt = Math.min(0.1, Math.max(0, (now - this.lastFrame) / 1000));
    this.lastFrame = now;
    const { fight, match } = this.session;
    const fighting = fight !== null && match !== null;
    const picking = this.screens.busy;
    this.app.classList.toggle('touch', this.input.touchMode);
    this.app.classList.toggle('playing', fighting && fight.stats !== null && !picking);

    // A menu over the whole screen takes the controls with it.
    if ((fighting && !picking) !== this.input.enabled) {
      this.input.enabled = fighting && !picking;
      this.input.reset();
    }
    if (!fighting) this.accumulator = 0;
    if (fighting) {
      this.input.abilities = fight.stats?.modules.map((m) => m?.id ?? null) ?? [null, null];
      // Nudge our clock so the server always has an input or two in hand, and no more.
      const pace = 1 + Math.max(-0.04, Math.min(0.04, (1.5 - fight.queued) * 0.015));
      this.accumulator += dt * pace;
      while (this.accumulator >= DT) {
        this.accumulator -= DT;
        this.session.sendInput(fight.predict(this.input.sample()));
      }
      this.world.closed = new Set(match.duel ? [] : ['bookie' as const]);
      this.world.closeUp = this.screens.showing;
      this.world.boxes = this.screens.cornerBoxes;
      this.world.readyCount = match.players.filter((p) => p.ready).length;
      this.world.drawFight(dt, performance.now(), this.accumulator / DT, fight, this.pilots(), this.input);
    } else {
      this.world.drawStage(dt, this.pilots(), null);
    }
    this.screens.frame(performance.now(), fighting ? this.world.station : null);
  }
}
