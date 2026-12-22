import { starterLoadout } from '../shared/data/parts';
import { DT } from '../shared/sim/types';
import { Input } from './input/input';
import { Session } from './net/session';
import { Screens } from './ui/screens';
import { World, type Pilot } from './view/world';

/** Ties controls, network and drawing together, one animation frame at a time. */
export class Game {
  readonly session: Session;
  readonly world: World;
  private readonly screens: Screens;
  private readonly input: Input;
  private lastFrame = 0;
  private accumulator = 0;

  constructor(private readonly app: HTMLElement) {
    this.world = new World(app);
    this.input = new Input(this.world.surface, {
      screenAngle: (x, y) => this.world.screenAngle(x, y),
      autoAim: () => this.world.autoAim(this.session.fight?.stats?.range ?? 8),
    });
    this.session = new Session(() => this.screens.refresh());
    this.screens = new Screens(app, this.session);
    this.session.resumeSaved();
    this.screens.refresh();
    requestAnimationFrame((t) => this.frame(t));
  }

  private pilots(): Pilot[] {
    const { match, lobby } = this.session;
    if (match) {
      const all = match.players.map(({ slot, name, loadout }) => ({ slot, name, loadout }));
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
    const { fight, match, slot } = this.session;
    const fighting = fight !== null && match !== null;
    this.app.classList.toggle('touch', this.input.touchMode);
    this.app.classList.toggle('playing', fighting && fight.stats !== null);

    if (fighting !== this.input.enabled) {
      this.input.enabled = fighting;
      this.input.reset();
      this.accumulator = 0;
    }
    if (fighting) {
      this.input.moduleCount = fight.stats?.modules.map((m) => m !== null) ?? [false, false];
      // Nudge our clock so the server always has an input or two in hand, and no more.
      const pace = 1 + Math.max(-0.04, Math.min(0.04, (1.5 - fight.queued) * 0.015));
      this.accumulator += dt * pace;
      while (this.accumulator >= DT) {
        this.accumulator -= DT;
        this.session.sendInput(fight.predict(this.input.sample()));
      }
      this.world.drawFight(dt, performance.now(), this.accumulator / DT, fight, this.pilots(), this.input);
    } else {
      const you = match?.players.find((p) => p.slot === slot);
      this.world.drawStage(dt, this.pilots(), match?.phase === 'workshop' && you && !you.out ? slot : null, Boolean(match?.duel));
    }
    this.screens.frame(performance.now());
  }
}
