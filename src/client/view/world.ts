import * as THREE from 'three';
import { FOUNDRY } from '../../shared/data/maps';
import type { Loadout } from '../../shared/data/parts';
import { RobotFlag } from '../../shared/net/protocol';
import { hasLineOfSight } from '../../shared/sim/geometry';
import { BOT_STATES, type ProjectileKind } from '../../shared/sim/types';
import type { Input } from '../input/input';
import type { Fight, FightView } from '../net/fight';
import { ArenaScene } from '../render/arenaScene';
import { BotModel } from '../render/botModel';
import { shieldBubble, SteamZone } from '../render/dither';
import { Effects, type ShotLook } from '../render/effects';
import { Overlay } from '../render/overlay';
import { Pipeline } from '../render/pipeline';
import { RobotModel, TurretModel } from '../render/robotModel';
import { cssColor, PLAYER_COLORS } from '../ui/dom';

const CENTER = { x: FOUNDRY.width / 2, y: FOUNDRY.height / 2 };
const AIM_HEIGHT = 0.8;
const SHOT_COLOR: Record<ProjectileKind, number> = {
  rivet: 0xffc04a, bolt: 0xff3a2a, orb: 0x4fd8ff, saw: 0xc06bff, hook: 0xd8dde6, slug: 0xffa03a,
};

export interface Pilot {
  slot: number;
  name: string;
  loadout: Loadout;
}

interface Actor {
  model: RobotModel;
  bubble: ReturnType<typeof shieldBubble>;
  loadoutKey: string;
  smoke: number;
  usedAt: number;
}

/** Draws the arena, either as a live fight or as a stage for showing robots off. */
export class World {
  readonly pipe: Pipeline;
  private readonly overlay: Overlay;
  private readonly arena = new ArenaScene(FOUNDRY);
  private readonly fx = new Effects();
  private readonly steam = new SteamZone(FOUNDRY.width, FOUNDRY.height);
  private readonly actors = new Map<number, Actor>();
  private readonly bots = new Map<number, BotModel>();
  private readonly turrets = new Map<number, TurretModel>();
  private shownArena = -1;
  private frame = 0;
  private time = 0;
  private shake = 0;
  private ventTimer = 0;
  private camX = CENTER.x;
  private camY = CENTER.y;
  private camH = 11.5;
  /** Latest drawn fight, for aiming. */
  private view: FightView | null = null;

  constructor(app: HTMLElement) {
    const canvas = document.createElement('canvas');
    canvas.id = 'world';
    const over = document.createElement('canvas');
    over.id = 'overlay';
    app.append(canvas, over);
    this.pipe = new Pipeline(canvas, PLAYER_COLORS);
    this.overlay = new Overlay(over, this.pipe);
    this.arena.scene.add(this.fx.group, this.steam.mesh);
    window.addEventListener('resize', () => {
      this.pipe.resize();
      this.overlay.resize();
    });
  }

  get surface(): HTMLCanvasElement {
    return document.getElementById('overlay') as HTMLCanvasElement;
  }

  // ---- Aiming helpers ----------------------------------------------------

  screenAngle(sx: number, sy: number): number {
    const me = this.view?.self;
    if (!me) return 0;
    const g = this.pipe.unproject(sx, sy, AIM_HEIGHT);
    return Math.atan2(g.z - me.y, g.x - me.x);
  }

  autoAim(range: number): number | null {
    const v = this.view;
    if (!v?.self) return null;
    const me = v.self;
    let best: number | null = null;
    let bestD = range + 1;
    const consider = (e: { x: number; y: number }) => {
      const d = Math.hypot(e.x - me.x, e.y - me.y);
      if (d >= bestD || !hasLineOfSight(me, e, FOUNDRY)) return;
      bestD = d;
      best = Math.atan2(e.y - me.y, e.x - me.x);
    };
    for (const b of v.bots.values()) if (BOT_STATES[b.state] !== 'spawn') consider(b);
    for (const [id, r] of v.robots) if (id !== v.selfId && r.flags & RobotFlag.ALIVE) consider(r);
    return best;
  }

  // ---- Actors ------------------------------------------------------------

  private actor(p: Pilot, animated: boolean): Actor {
    const key = JSON.stringify(p.loadout);
    let a = this.actors.get(p.slot);
    if (a && a.model.chassis !== p.loadout.chassis) {
      this.dropActor(p.slot, a);
      a = undefined;
    }
    if (!a) {
      const fx = this.fx;
      const model: RobotModel = new RobotModel(p.loadout, PLAYER_COLORS[p.slot % 8], p.slot, {
        arc: (from, to, power) => fx.arc(from, to, power),
        snap: (at) => {
          fx.snap(at);
          this.shake = Math.max(this.shake, 0.22);
        },
        eject: (at) => fx.eject(at),
        land: () => {
          const { x, z } = model.root.position;
          for (let i = 0; i < 12; i++) fx.puff(x, 0.2, z, 0.34, 0xc9beb4, 0.5, 2.2);
          this.shake = Math.max(this.shake, 0.3);
        },
      });
      a = { model, bubble: shieldBubble(), loadoutKey: key, smoke: 0, usedAt: 0 };
      a.bubble.position.y = 1;
      a.bubble.visible = false;
      model.root.add(a.bubble);
      this.arena.scene.add(model.root);
      this.actors.set(p.slot, a);
      if (animated) model.assemble();
    } else if (a.loadoutKey !== key) {
      a.model.setLoadout(p.loadout, animated);
      a.loadoutKey = key;
    }
    a.usedAt = this.frame;
    return a;
  }

  private dropActor(slot: number, a: Actor): void {
    a.bubble.geometry.dispose();
    a.bubble.material.dispose();
    a.model.dispose();
    this.actors.delete(slot);
  }

  private endFrame(dt: number): void {
    for (const [slot, a] of this.actors) if (a.usedAt !== this.frame) this.dropActor(slot, a);
    this.ventTimer -= dt;
    if (this.ventTimer <= 0) {
      this.ventTimer = 0.16;
      const v = this.arena.vents[Math.floor(Math.random() * this.arena.vents.length)];
      this.fx.puff(v.x, v.y, v.z, 0.32, 0x9d958f, 1.5, 0.25);
    }
    this.fx.update(dt);
    this.arena.update(this.time, this.camX, this.camY);
    this.pipe.render(this.arena.scene);
    this.shake = Math.max(0, this.shake - dt * 1.6);
  }

  private smokeFrom(a: Actor, dt: number, moving: boolean): void {
    a.smoke -= dt;
    if (a.smoke > 0) return;
    a.smoke = moving ? 0.13 : 0.32;
    const c = a.model.chimney;
    this.fx.puff(c.x, c.y, c.z, 0.14, 0xb5a9a2, 1.2, 0.15);
  }

  private clearFight(): void {
    for (const m of this.bots.values()) m.dispose();
    for (const m of this.turrets.values()) m.dispose();
    this.bots.clear();
    this.turrets.clear();
    this.view = null;
    this.shownArena = -1;
  }

  // ---- Stage -------------------------------------------------------------

  /** Shows robots in rows beside the menu panel. `focus` stands alone up close. */
  drawStage(dt: number, pilots: readonly Pilot[], focus: number | null, boxed = false): void {
    this.frame++;
    this.time += dt;
    if (this.shownArena !== -1) this.clearFight();
    this.overlay.begin();
    this.fx.drawShots([]);
    this.steam.update(Infinity, this.time, () => {});
    const shown = focus === null ? pilots : pilots.filter((p) => p.slot === focus);
    const perRow = shown.length > 4 ? Math.ceil(shown.length / 2) : Math.max(1, shown.length);
    const upright = this.pipe.aspect < 1;
    // The panel covers the right side, or the bottom when upright. Fit the rows in what is left.
    const across = perRow * 2.3 + 1.2;
    const height = upright ? Math.max(8.5, across / this.pipe.aspect) : Math.max(boxed ? 5.6 : 4.6, across / (this.pipe.aspect * 0.52));
    this.pipe.viewHeight = height;
    this.camX = CENTER.x;
    this.camY = CENTER.y;
    const s = this.shake * this.shake * 0.5;
    this.pipe.lookAt(
      (upright ? CENTER.x : CENTER.x + height * this.pipe.aspect * 0.235) + (Math.random() - 0.5) * s,
      // Lift the robot clear of the duel box in the bottom corner.
      boxed && !upright ? 0.1 : 1.1,
      (upright ? CENTER.y + height * 0.34 : CENTER.y) + (Math.random() - 0.5) * s,
    );
    shown.forEach((p, i) => {
      const row = Math.floor(i / perRow);
      const inRow = Math.min(perRow, shown.length - row * perRow);
      const x = CENTER.x + ((i % perRow) - (inRow - 1) / 2) * 2.3;
      const y = CENTER.y + (shown.length > perRow ? 1.5 - row * 3.2 : 0);
      const a = this.actor(p, true);
      a.model.root.visible = true;
      a.bubble.visible = false;
      a.model.root.position.set(x, 0, y);
      a.model.animate(dt, this.time + i, Math.PI / 2 + Math.sin(this.time * 0.6 + i) * 0.55, 0, 0);
      this.smokeFrom(a, dt, false);
      if (shown.length > 1) this.overlay.name(x, y, 3.1, p.name, cssColor(p.slot), 20);
    });
    this.endFrame(dt);
  }

  // ---- Fight -------------------------------------------------------------

  drawFight(dt: number, nowMs: number, ahead: number, fight: Fight, pilots: readonly Pilot[], input: Input): void {
    const v = fight.view(nowMs, dt, ahead);
    if (!v) return;
    this.frame++;
    this.time += dt;
    this.view = v;
    const fresh = this.shownArena !== fight.arenaId;
    if (fresh) {
      this.clearFight();
      this.view = v;
      this.shownArena = fight.arenaId;
    }
    this.overlay.begin();
    this.follow(dt, v, input, fresh);

    const slotOf = new Map<number, number>();
    for (const [id, r] of v.robots) {
      slotOf.set(id, r.slot);
      const pilot = pilots.find((p) => p.slot === r.slot);
      if (!pilot) continue;
      const a = this.actor(pilot, false);
      if (fresh && v.frozen) a.model.dropIn();
      const alive = !!(r.flags & RobotFlag.ALIVE);
      a.model.root.visible = alive;
      a.model.root.position.set(r.x, 0, r.y);
      const aim = id === v.selfId && !input.touchMode && v.self ? this.screenAngle(input.mouseX, input.mouseY) : r.aim;
      a.model.animate(dt, this.time, aim, r.vx, r.vy);
      a.bubble.visible = r.shield > 0;
      if (!alive) continue;
      this.smokeFrom(a, dt, Math.hypot(r.vx, r.vy) > 1);
      if (Math.hypot(r.vx, r.vy) > 11 && Math.random() < 0.7) this.fx.puff(r.x, 0.35, r.y, 0.26, PLAYER_COLORS[r.slot % 8], 0.4, 0.4);
    }
    this.drawBots(dt, v);
    this.drawTurrets(v);
    this.handleEvents(fight, v, slotOf);

    const shots: ShotLook[] = v.shots.map((s) => {
      const slot = slotOf.get(s.owner);
      // Rivals' shots wear their owner's colour so you can tell who is after you.
      const color = slot !== undefined && s.owner !== v.selfId ? PLAYER_COLORS[slot % 8] : SHOT_COLOR[s.kind];
      const from = s.kind === 'hook' ? v.robots.get(s.owner) : undefined;
      if (from) this.fx.arc(new THREE.Vector3(from.x, 0.9, from.y), new THREE.Vector3(s.x, 0.85, s.y), 0.25, 0xffd9a0);
      return { ...s, color };
    });
    this.fx.drawShots(shots);
    this.steam.update(v.steam, this.time, (x, z) => this.fx.puff(x, 0.2, z, 0.45, 0xd9b3a6, 1, 0.4));
    this.endFrame(dt);
    this.drawHud(dt, fight, v, pilots, input);
  }

  private follow(dt: number, v: FightView, input: Input, snap: boolean): void {
    const base = this.pipe.aspect < 1 ? 12 / this.pipe.aspect : Math.min(11.5, 21.5 / this.pipe.aspect);
    let x = CENTER.x;
    let y = CENTER.y;
    let height = base;
    if (v.self) {
      // Same visible area on every screen shape, so wide phones get no scouting advantage.
      const aiming = input.touchMode ? input.aimingAngle() : this.screenAngle(input.mouseX, input.mouseY);
      x = v.self.x + (aiming === null ? 0 : Math.cos(aiming) * 1.3);
      y = v.self.y + (aiming === null ? 0 : Math.sin(aiming) * 0.9);
    } else {
      // Watching: keep everyone still standing in the picture.
      const up = [...v.robots.values()].filter((r) => r.flags & RobotFlag.ALIVE);
      if (up.length) {
        const xs = up.map((r) => r.x);
        const ys = up.map((r) => r.y);
        x = (Math.min(...xs) + Math.max(...xs)) / 2;
        y = (Math.min(...ys) + Math.max(...ys)) / 2;
        const wide = (Math.max(...xs) - Math.min(...xs) + 6) / this.pipe.aspect;
        const deep = (Math.max(...ys) - Math.min(...ys) + 7) * 0.81;
        height = Math.min(18, Math.max(base, wide, deep));
      }
    }
    const k = snap ? 1 : 1 - Math.exp(-6 * dt);
    this.camX += (x - this.camX) * k;
    this.camY += (y - this.camY) * k;
    this.camH += (height - this.camH) * (snap ? 1 : 1 - Math.exp(-3 * dt));
    this.pipe.viewHeight = this.camH;
    // Stop at the arena edge instead of showing the void outside it.
    const halfW = Math.min(FOUNDRY.width / 2, (this.camH * this.pipe.aspect) / 2 - 1.2);
    const halfD = Math.min(FOUNDRY.height / 2, this.pipe.groundDepth / 2 - 1.2);
    const cx = Math.max(halfW, Math.min(FOUNDRY.width - halfW, this.camX));
    const cy = Math.max(halfD, Math.min(FOUNDRY.height - halfD, this.camY));
    const s = this.shake * this.shake;
    this.pipe.lookAt(cx + (Math.random() - 0.5) * s, 0.5, cy + (Math.random() - 0.5) * s);
  }

  private drawBots(dt: number, v: FightView): void {
    for (const [id, b] of v.bots) {
      const kind = b.kind === 0 ? 'chaser' : 'gunner';
      let m = this.bots.get(id);
      if (!m) {
        m = new BotModel(kind);
        this.bots.set(id, m);
        this.arena.scene.add(m.root);
      }
      m.root.position.set(b.x, 0, b.y);
      m.animate(dt, { ...b, state: BOT_STATES[b.state] });
      if (b.hp < b.maxHp) this.overlay.botBar(b.x, b.y, b.hp / b.maxHp, kind === 'chaser' ? 1.25 : 1.75);
    }
    for (const [id, m] of this.bots) {
      if (v.bots.has(id)) continue;
      m.dispose();
      this.bots.delete(id);
    }
  }

  private drawTurrets(v: FightView): void {
    for (const [id, t] of v.turrets) {
      let m = this.turrets.get(id);
      if (!m) {
        m = new TurretModel(PLAYER_COLORS[t.slot % 8], t.slot);
        this.turrets.set(id, m);
        this.arena.scene.add(m.root);
        this.fx.snap(new THREE.Vector3(t.x, 0.5, t.y));
      }
      m.root.position.set(t.x, 0, t.y);
      m.root.rotation.y = Math.PI / 2 - t.aim;
    }
    for (const [id, m] of this.turrets) {
      if (v.turrets.has(id)) continue;
      this.fx.explode(m.root.position.x, m.root.position.z, false);
      m.dispose();
      this.turrets.delete(id);
    }
  }

  private handleEvents(fight: Fight, v: FightView, slotOf: ReadonlyMap<number, number>): void {
    const modelOf = (id: number) => this.actors.get(slotOf.get(id) ?? -1)?.model;
    const dust = (x: number, y: number) => {
      for (let i = 0; i < 7; i++) this.fx.puff(x, 0.25, y, 0.32, 0xd8d0c8, 0.5, 1.2);
    };
    // Your own shots and dashes play the instant you make them.
    for (const a of fight.localActions) {
      if (!v.self) continue;
      if (a.type === 'dashed') {
        dust(v.self.x, v.self.y);
        continue;
      }
      this.fx.muzzle(v.self.x + Math.cos(a.aim) * 0.9, v.self.y + Math.sin(a.aim) * 0.9, a.aim, false);
      modelOf(v.selfId)?.kick();
      this.shake = Math.max(this.shake, 0.14);
    }
    fight.localActions.length = 0;

    for (const e of v.events) {
      switch (e.type) {
        case 'shot':
          if (e.ownerId === v.selfId && e.kind !== 'hook') break;
          this.fx.muzzle(e.x, e.y, e.angle, e.kind === 'bolt');
          modelOf(e.ownerId)?.kick();
          break;
        case 'dash':
          if (e.ownerId !== v.selfId) dust(e.x, e.y);
          break;
        case 'hit': {
          const mine = e.targetId === v.selfId;
          this.fx.impact(e.x, e.y, e.angle, mine ? 0xff5a48 : 0xffc04a);
          // Other people's numbers would only be noise.
          if (mine || e.sourceId === v.selfId || !v.self) this.overlay.damage(e.x, e.y, e.damage, mine);
          modelOf(e.targetId)?.flash();
          this.bots.get(e.targetId)?.flash();
          if (mine) this.shake = Math.max(this.shake, 0.28);
          break;
        }
        case 'impact':
          this.fx.impact(e.x, e.y, e.angle, SHOT_COLOR[e.kind]);
          break;
        case 'death':
          this.fx.explode(e.x, e.y, e.big > 0);
          this.shake = Math.max(this.shake, e.big ? 0.7 : 0.18);
          break;
        case 'arc':
          this.fx.bolt(e.x, e.y, e.x2, e.y2);
          break;
        case 'wave':
          this.fx.shockwave(e.x, e.y, e.radius);
          this.shake = Math.max(this.shake, 0.4);
          break;
        case 'shield':
          this.fx.snap(new THREE.Vector3(e.x, 1, e.y));
          break;
      }
    }
  }

  private drawHud(dt: number, fight: Fight, v: FightView, pilots: readonly Pilot[], input: Input): void {
    const { overlay } = this;
    overlay.drawFloaters(dt);
    const stats = fight.stats;
    if (v.self && stats && input.touchMode) {
      const aiming = input.aimingAngle();
      if (aiming !== null) overlay.aimCone(v.self.x, v.self.y, aiming, v.self.charges > 0, stats);
    }
    for (const [id, r] of v.robots) {
      if (!(r.flags & RobotFlag.ALIVE)) continue;
      const own = id === v.selfId && v.self && stats ? { stats, pilot: v.self } : null;
      const name = own ? 'You' : (pilots.find((p) => p.slot === r.slot)?.name ?? '');
      overlay.robotBars(r, r.x, r.y, name, cssColor(r.slot), own);
    }
    if (!v.self || !stats) return;
    if (input.touchMode) {
      overlay.touchControls(input, stats, v.self);
    } else {
      overlay.crosshair(input.mouseX, input.mouseY, v.self.charges > 0);
      overlay.meters(stats, v.self);
    }
  }
}
