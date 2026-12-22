import { BOTS } from '../shared/data/bots';
import { FOUNDRY } from '../shared/data/maps';
import { RIVET } from '../shared/data/parts';
import { Arena } from '../shared/sim/arena';
import { hasLineOfSight } from '../shared/sim/geometry';
import { DT, type Robot } from '../shared/sim/types';
import { Input } from './input/input';
import { ArenaScene } from './render/arenaScene';
import { BotModel } from './render/botModel';
import { Effects } from './render/effects';
import { Overlay } from './render/overlay';
import { Pipeline } from './render/pipeline';
import { RobotModel } from './render/robotModel';
import { createGarage, PLAYER_COLORS, type GarageChoice } from './ui/garage';

const CENTER = { x: FOUNDRY.width / 2, y: FOUNDRY.height / 2 };
const AIM_HEIGHT = 0.8;

const el = (tag: string, cls: string, parent: HTMLElement): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  parent.append(e);
  return e;
};

/**
 * Step 1 playground: the garage preview and an endless local bot fight.
 * Runs the same Arena the server will run, without any networking.
 */
export class Sandbox {
  private readonly pipe: Pipeline;
  private readonly overlay: Overlay;
  private readonly world = new ArenaScene(FOUNDRY);
  private readonly fx = new Effects();
  private readonly input: Input;
  private readonly garage: HTMLElement;
  private readonly hud: HTMLElement;
  private readonly wreck: HTMLElement;
  private readonly choice: GarageChoice = {
    loadout: { chassis: 'automaton', weapon: 'rivet', moduleA: 'turret', moduleB: 'tesla', cogs: 4 },
    color: PLAYER_COLORS[0],
  };

  private playing = false;
  private arena = new Arena(FOUNDRY, 1);
  private me!: Robot;
  private model!: RobotModel;
  private readonly botModels = new Map<number, BotModel>();
  /** Positions at the previous tick, for smooth drawing between ticks. */
  private readonly previous = new Map<number, { x: number; y: number }>();
  private accumulator = 0;
  private time = 0;
  private lastFrame = 0;
  private wave = 0;
  private toSpawn = 0;
  private spawnTimer = 0;
  private breakTimer = 0;
  private kills = 0;
  private deadFor = 0;
  private shake = 0;
  private camX = CENTER.x;
  private camY = CENTER.y;
  private smokeTimer = 0;
  private ventTimer = 0;

  constructor(private readonly app: HTMLElement) {
    const canvas = document.createElement('canvas');
    canvas.id = 'world';
    const over = document.createElement('canvas');
    over.id = 'overlay';
    app.append(canvas, over);
    this.pipe = new Pipeline(canvas);
    this.overlay = new Overlay(over, this.pipe);
    this.world.scene.add(this.fx.group);
    this.input = new Input(over, {
      screenAngle: (sx, sy) => {
        const g = this.pipe.unproject(sx, sy, AIM_HEIGHT);
        return Math.atan2(g.z - this.me.y, g.x - this.me.x);
      },
      autoAim: () => this.autoAim(),
    });

    this.hud = el('div', 'hud', app);
    this.hud.hidden = true;
    this.wreck = el('div', 'panel wreck', app);
    this.wreck.hidden = true;
    this.wreck.innerHTML = '<h2>Wrecked</h2><p></p>';
    const again = el('button', '', this.wreck);
    again.textContent = 'Fight again';
    again.onclick = () => this.play();
    const back = el('button', '', this.wreck);
    back.textContent = 'Back to garage';
    back.onclick = () => this.openGarage();
    const rotate = el('div', 'rotate', app);
    rotate.innerHTML = '<p>Turn your phone sideways for the best view</p>';
    const anyway = el('button', '', rotate);
    anyway.textContent = 'Play upright';
    anyway.onclick = () => rotate.remove();
    this.garage = createGarage(app, this.choice, () => this.resetArena(), () => this.play());

    window.addEventListener('resize', () => {
      this.pipe.resize();
      this.overlay.resize();
    });
    this.openGarage();
    requestAnimationFrame((t) => this.frame(t));
  }

  private resetArena(): void {
    for (const m of this.botModels.values()) m.dispose();
    this.botModels.clear();
    this.previous.clear();
    this.arena = new Arena(FOUNDRY, Date.now());
    this.me = this.arena.addRobot(this.choice.loadout.chassis, 1, CENTER.x, CENTER.y);
    this.model?.dispose();
    this.model = new RobotModel({ ...this.choice.loadout }, this.choice.color);
    this.world.scene.add(this.model.root);
  }

  private openGarage(): void {
    this.playing = this.input.enabled = false;
    this.resetArena();
    this.garage.hidden = false;
    this.wreck.hidden = this.hud.hidden = true;
    this.app.classList.remove('playing');
  }

  private play(): void {
    this.resetArena();
    this.input.reset();
    this.playing = this.input.enabled = true;
    this.garage.hidden = this.wreck.hidden = true;
    this.hud.hidden = false;
    this.app.classList.add('playing');
    this.wave = this.kills = this.toSpawn = this.deadFor = this.accumulator = 0;
    this.breakTimer = 0.6;
    this.camX = CENTER.x;
    this.camY = CENTER.y;
  }

  private autoAim(): number | null {
    let best: number | null = null;
    let bestD = RIVET.range + 1;
    for (const b of this.arena.bots) {
      if (b.state === 'spawn') continue;
      const d = Math.hypot(b.x - this.me.x, b.y - this.me.y);
      if (d >= bestD || !hasLineOfSight(this.me, b, FOUNDRY)) continue;
      bestD = d;
      best = Math.atan2(b.y - this.me.y, b.x - this.me.x);
    }
    return best;
  }

  /** Endless waves for trying the controls. The real match rules replace this in step 2. */
  private runSpawner(): void {
    if (this.toSpawn > 0) {
      this.spawnTimer -= DT;
      if (this.spawnTimer <= 0 && this.arena.bots.length < 24) {
        const p = this.arena.findSpawnPoint(6);
        this.arena.spawnBot(this.arena.rng.next() < 0.68 ? 'chaser' : 'gunner', p.x, p.y);
        this.toSpawn--;
        this.spawnTimer = Math.max(0.25, 0.8 - this.wave * 0.06);
      }
    } else if (this.arena.bots.length === 0) {
      this.breakTimer -= DT;
      if (this.breakTimer <= 0) {
        this.wave++;
        this.toSpawn = 4 + this.wave * 3;
        this.breakTimer = 2.5;
        this.me.hp = Math.min(this.me.maxHp, this.me.hp + this.me.maxHp * 0.35);
      }
    }
  }

  private tick(): void {
    this.previous.clear();
    for (const e of [this.me, ...this.arena.bots]) this.previous.set(e.id, { x: e.x, y: e.y });
    const cmd = this.input.sample();
    this.runSpawner();
    this.arena.step(new Map([[this.me.id, cmd]]));
    this.handleEvents();
  }

  private handleEvents(): void {
    for (const e of this.arena.events) {
      switch (e.type) {
        case 'shot':
          this.fx.muzzle(e.x, e.y, e.angle, e.kind === 'bolt');
          if (e.ownerId === this.me.id) {
            this.model.kick();
            this.shake = Math.max(this.shake, 0.12);
          }
          break;
        case 'hit': {
          const mine = e.targetId === this.me.id;
          this.fx.impact(e.x, e.y, e.angle, mine ? 0xff5a48 : 0xffc04a);
          this.overlay.damage(e.x, e.y, e.damage, mine);
          if (mine) {
            this.model.flash();
            this.shake = Math.max(this.shake, 0.28);
          } else {
            this.botModels.get(e.targetId)?.flash();
          }
          break;
        }
        case 'impact':
          this.fx.impact(e.x, e.y, e.angle, e.kind === 'bolt' ? 0xff5a48 : 0xffc04a);
          break;
        case 'death': {
          const mine = e.targetId === this.me.id;
          this.fx.explode(e.x, e.y, mine);
          this.shake = Math.max(this.shake, mine ? 0.7 : 0.18);
          if (mine) this.model.root.visible = false;
          else this.kills++;
          break;
        }
        case 'dash':
          for (let i = 0; i < 7; i++) this.fx.puff(e.x, 0.25, e.y, 0.32, 0xd8d0c8, 0.5, 1.2);
          break;
      }
    }
    this.arena.events.length = 0;
  }

  private frame(now: number): void {
    requestAnimationFrame((t) => this.frame(t));
    // A long pause (hidden tab) resumes instead of fast-forwarding.
    const dt = Math.min(0.1, Math.max(0, (now - this.lastFrame) / 1000));
    this.lastFrame = now;
    this.time += dt;
    this.app.classList.toggle('touch', this.input.touchMode);

    if (this.playing) {
      this.accumulator += dt;
      while (this.accumulator >= DT) {
        this.accumulator -= DT;
        this.tick();
      }
      if (!this.me.alive) {
        this.deadFor += dt;
        if (this.deadFor > 1.4 && this.wreck.hidden) {
          this.wreck.hidden = false;
          this.input.enabled = false;
          this.app.classList.remove('playing');
          this.wreck.querySelector('p')!.textContent = `Wave ${this.wave}, ${this.kills} bots scrapped`;
        }
      }
    }
    this.draw(dt);
  }

  private smooth(e: { id: number; x: number; y: number }): { x: number; y: number } {
    const p = this.previous.get(e.id);
    if (!p) return e;
    const a = this.accumulator / DT;
    return { x: p.x + (e.x - p.x) * a, y: p.y + (e.y - p.y) * a };
  }

  private draw(dt: number): void {
    const me = this.me;
    const at = this.playing ? this.smooth(me) : me;
    this.model.root.position.set(at.x, 0, at.y);
    const spin = this.time * 0.7;
    this.model.animate(dt, this.time, this.playing ? me.aim : spin, me.vx, me.vy);
    this.updateCamera(dt, at);

    this.smokeTimer -= dt;
    if (this.smokeTimer <= 0 && me.alive) {
      this.smokeTimer = Math.hypot(me.vx, me.vy) > 1 ? 0.13 : 0.32;
      const c = this.model.chimney;
      this.fx.puff(c.x, c.y, c.z, 0.13, 0xb5a9a2, 1.2, 0.15);
    }
    this.ventTimer -= dt;
    if (this.ventTimer <= 0) {
      this.ventTimer = 0.16;
      const v = this.world.vents[Math.floor(Math.random() * this.world.vents.length)];
      this.fx.puff(v.x, v.y, v.z, 0.32, 0xd6cbc2, 1.5, 0.25);
    }

    this.overlay.begin();
    this.drawBots(dt);
    this.fx.drawShots(this.arena.projectiles, this.playing ? this.accumulator - DT : 0);
    this.fx.update(dt);
    this.world.update(this.time, this.camX, this.camY);
    this.pipe.render(this.world.scene);
    if (this.playing) this.drawHud(dt, at);
  }

  private updateCamera(dt: number, at: { x: number; y: number }): void {
    this.shake = Math.max(0, this.shake - dt * 1.6);
    if (!this.playing) {
      // Leave room for the panel: on the right, or along the bottom when upright.
      const upright = this.pipe.aspect < 1;
      this.pipe.viewHeight = upright ? 9 : 3.9;
      this.pipe.lookAt(upright ? at.x : at.x + 3.9 * this.pipe.aspect * 0.18, 0.95, upright ? at.y + 3.6 : at.y);
      return;
    }
    // Same visible area on every screen shape, so wide phones get no scouting advantage.
    this.pipe.viewHeight = this.pipe.aspect < 1 ? 12 / this.pipe.aspect : Math.min(11.5, 21.5 / this.pipe.aspect);
    const lead = aimLead(this.me);
    const k = 1 - Math.exp(-6 * dt);
    this.camX += (at.x + lead.x - this.camX) * k;
    this.camY += (at.y + lead.y - this.camY) * k;
    // Stop at the arena edge instead of showing the void outside it.
    const halfW = (this.pipe.viewHeight * this.pipe.aspect) / 2 - 1.2;
    const halfD = Math.min(FOUNDRY.height / 2, this.pipe.groundDepth / 2 - 1.2);
    const cx = Math.max(halfW, Math.min(FOUNDRY.width - halfW, this.camX));
    const cy = Math.max(halfD, Math.min(FOUNDRY.height - halfD, this.camY));
    const s = this.shake * this.shake;
    this.pipe.lookAt(cx + (Math.random() - 0.5) * s, 0.5, cy + (Math.random() - 0.5) * s);
  }

  private drawBots(dt: number): void {
    const seen = new Set<number>();
    for (const b of this.arena.bots) {
      seen.add(b.id);
      let m = this.botModels.get(b.id);
      if (!m) {
        m = new BotModel(b.kind);
        this.botModels.set(b.id, m);
        this.world.scene.add(m.root);
      }
      const p = this.smooth(b);
      m.root.position.set(p.x, 0, p.y);
      m.animate(dt, b);
      if (b.hp < b.maxHp) this.overlay.botBar(p.x, p.y, b.hp / BOTS[b.kind].hp, b.kind === 'chaser' ? 1.25 : 1.75);
    }
    for (const [id, m] of this.botModels) {
      if (seen.has(id)) continue;
      m.dispose();
      this.botModels.delete(id);
    }
  }

  private drawHud(dt: number, at: { x: number; y: number }): void {
    const { me, overlay, input } = this;
    const left = this.toSpawn + this.arena.bots.length;
    const line = left ? `${left} bots left` : 'Next wave incoming';
    const html = `<b>Wave ${Math.max(1, this.wave)}</b><span>${line}</span>`;
    if (this.hud.innerHTML !== html) this.hud.innerHTML = html;
    overlay.drawFloaters(dt);
    if (!me.alive) return;
    const aiming = input.aimingAngle();
    if (input.touchMode && aiming !== null) overlay.aimCone(at.x, at.y, aiming, me.charges > 0);
    overlay.robotBars(me, at.x, at.y, 'You', `#${this.choice.color.toString(16).padStart(6, '0')}`);
    if (input.touchMode) {
      overlay.touchControls(input, me);
    } else {
      overlay.crosshair(input.mouseX, input.mouseY, me.charges > 0);
      overlay.dashMeter(me);
    }
  }
}

/** Camera leads slightly toward where the robot is aiming. */
function aimLead(r: Robot): { x: number; y: number } {
  return { x: Math.cos(r.aim) * 1.3, y: Math.sin(r.aim) * 0.9 };
}
