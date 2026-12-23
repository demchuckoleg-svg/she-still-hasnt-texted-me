import * as THREE from 'three';
import { BOT_KINDS, BOTS, isBoss, SNIPER_RANGE } from '../../shared/data/bots';
import { FOUNDRY, stationAt, type ArenaMap, type Station, type StationKind } from '../../shared/data/maps';
import type { Loadout } from '../../shared/data/parts';
import { Ailing, RobotFlag } from '../../shared/net/protocol';
import { hasLineOfSight } from '../../shared/sim/geometry';
import { SHOT_KIND } from '../../shared/sim/pilot';
import { BOT_STATES, type ProjectileKind } from '../../shared/sim/types';
import type { Input } from '../input/input';
import type { Fight, FightView } from '../net/fight';
import { ArenaScene, STATION_COLOR } from '../render/arenaScene';
import { BOT_LOOK, BotModel } from '../render/botModel';
import { shieldBubble, SteamZone } from '../render/dither';
import { Effects, type ShotLook } from '../render/effects';
import { Overlay } from '../render/overlay';
import { Pipeline } from '../render/pipeline';
import { MineModel, RobotModel, TurretModel } from '../render/robotModel';
import type { Sound } from '../audio';
import { cssColor, PLAYER_COLORS } from '../ui/dom';

const CENTER = { x: FOUNDRY.width / 2, y: FOUNDRY.height / 2 };
const STATION_NAME: Record<StationKind, string> = { parts: 'PARTS', forge: 'UPGRADES', bookie: 'BETS', gate: 'READY' };
const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const AIM_HEIGHT = 0.8;
const SHOT_COLOR: Record<ProjectileKind, number> = {
  rivet: 0xffc04a, bolt: 0xff3a2a, orb: 0x4fd8ff, saw: 0xc06bff, hook: 0xd8dde6, slug: 0xffa03a,
  shell: 0xff7a26, lance: 0xc79bff, punch: 0xffe0a0, rocket: 0xffa03a,
  hail: 0xffe07a, flame: 0xff7a26, mortar: 0xb06bff, disc: 0x4fd8ff, needle: 0xa8ff4a, frost: 0x9aeaff,
};

const SHOT_SOUND = {
  rivet: 'rivet', bolt: 'zap', orb: 'arc', saw: 'saw', hook: 'dash', slug: 'tick', shell: 'shell', lance: 'lance', punch: 'fist', rocket: 'dash',
  hail: 'hail', flame: 'flame', mortar: 'mortar', disc: 'disc', needle: 'needle', frost: 'frost',
} as const satisfies Record<ProjectileKind, unknown>;

export interface Pilot {
  slot: number;
  name: string;
  loadout: Loadout;
  out?: boolean;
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
  /** One scene per map, built the first time it is needed. */
  private readonly scenes = new Map<ArenaMap, ArenaScene>();
  private arena: ArenaScene;
  /** Everything that moves; it follows whichever map is showing. */
  private readonly dynamic = new THREE.Group();
  private readonly fx = new Effects();
  private readonly steam = new SteamZone(FOUNDRY.width, FOUNDRY.height);
  private readonly actors = new Map<number, Actor>();
  private readonly bots = new Map<number, BotModel>();
  private readonly turrets = new Map<number, TurretModel>();
  private readonly mines = new Map<number, MineModel>();
  private shownArena = -1;
  private frame = 0;
  private time = 0;
  private shake = 0;
  private ventTimer = 0;
  private camX = CENTER.x;
  private camY = CENTER.y;
  private camH = 11.5;
  /** Stalls with nothing to sell right now, and how many stand on the gate. */
  closed: ReadonlySet<StationKind> = new Set();
  readyCount = 0;
  /** Showing your robot off up close while it puts on a new part. */
  closeUp = false;
  /** Corner boxes that hub signs must stay clear of. */
  boxes: readonly DOMRect[] = [];
  private ownSlot = -1;
  /** Latest drawn fight, for aiming. */
  private view: FightView | null = null;

  constructor(app: HTMLElement, private readonly sound: Sound) {
    const canvas = document.createElement('canvas');
    canvas.id = 'world';
    const over = document.createElement('canvas');
    over.id = 'overlay';
    app.append(canvas, over);
    this.pipe = new Pipeline(canvas, PLAYER_COLORS);
    this.overlay = new Overlay(over, this.pipe);
    this.dynamic.add(this.fx.group, this.steam.mesh);
    this.arena = this.show(FOUNDRY);
    window.addEventListener('resize', () => {
      this.pipe.resize();
      this.overlay.resize();
    });
  }

  private show(map: ArenaMap): ArenaScene {
    let scene = this.scenes.get(map);
    if (!scene) this.scenes.set(map, (scene = new ArenaScene(map)));
    scene.scene.add(this.dynamic);
    return (this.arena = scene);
  }

  /** The stall or gate you are standing at. */
  get station(): Station | null {
    const me = this.view?.self;
    return me ? stationAt(this.arena.map, me.x, me.y) : null;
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
      if (d >= bestD || !hasLineOfSight(me, e, this.arena.map)) return;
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
          this.sound.play('snap');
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
      this.dynamic.add(model.root);
      this.actors.set(p.slot, a);
      if (animated) model.assemble();
    } else if (a.loadoutKey !== key) {
      // Your own part waits for the camera to arrive.
      a.model.setLoadout(p.loadout, animated, this.closeUp && p.slot === this.ownSlot ? 0.35 : 0);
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
    for (const m of this.mines.values()) m.dispose();
    this.mines.clear();
    this.view = null;
    this.shownArena = -1;
  }

  // ---- Stage -------------------------------------------------------------

  /** Shows robots in rows beside the menu panel. `focus` stands alone up close. */
  drawStage(dt: number, pilots: readonly Pilot[], focus: number | null): void {
    this.frame++;
    this.time += dt;
    if (this.shownArena !== -1) this.clearFight();
    if (this.arena.map !== FOUNDRY) this.show(FOUNDRY);
    this.overlay.begin();
    this.fx.drawShots([]);
    this.steam.update(Infinity, this.time, () => {});
    const shown = focus === null ? pilots : pilots.filter((p) => p.slot === focus);
    const perRow = shown.length > 4 ? Math.ceil(shown.length / 2) : Math.max(1, shown.length);
    const upright = this.pipe.aspect < 1;
    // The panel covers the right side, or the bottom when upright. Fit the rows in what is left.
    const across = perRow * 2.3 + 1.2;
    const height = upright ? Math.max(8.5, across / this.pipe.aspect) : Math.max(4.6, across / (this.pipe.aspect * 0.52));
    this.pipe.viewHeight = height;
    this.camX = CENTER.x;
    this.camY = CENTER.y;
    const s = this.shake * this.shake * 0.5;
    this.pipe.lookAt(
      (upright ? CENTER.x : CENTER.x + height * this.pipe.aspect * 0.235) + (Math.random() - 0.5) * s,
      1.1,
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
      this.show(fight.map);
      this.view = v;
      this.shownArena = fight.arenaId;
    }
    this.overlay.begin();
    this.follow(dt, v, input, fresh);

    const slotOf = new Map<number, number>();
    const me = v.robots.get(v.selfId);
    this.ownSlot = me?.slot ?? -1;
    for (const [id, r] of v.robots) {
      slotOf.set(id, r.slot);
      const pilot = pilots.find((p) => p.slot === r.slot);
      if (!pilot) continue;
      const a = this.actor(pilot, Boolean(fight.map.stations));
      if (fresh && v.frozen) a.model.dropIn();
      const alive = !!(r.flags & RobotFlag.ALIVE);
      // Nobody stands in front of the camera during a close-up.
      a.model.root.visible = alive && !(this.closeUp && me && id !== v.selfId && Math.hypot(r.x - me.x, r.y - me.y) < 3);
      a.model.root.position.set(r.x, 0, r.y);
      const aim = this.closeUp && id === v.selfId ? Math.PI / 2 + Math.sin(this.time * 1.4) * 0.5 : id === v.selfId && !input.touchMode && v.self ? this.screenAngle(input.mouseX, input.mouseY) : r.aim;
      a.model.animate(dt, this.time, aim, r.vx, r.vy);
      a.bubble.visible = r.shield > 0;
      if (!alive) continue;
      this.smokeFrom(a, dt, Math.hypot(r.vx, r.vy) > 1);
      this.fx.ailing(r.x, r.y, 2, !!(r.flags & RobotFlag.BURNING), !!(r.flags & RobotFlag.SLOWED));
      if (r.flags & RobotFlag.BOOSTED && Math.random() < 0.6) this.fx.arc(new THREE.Vector3(r.x, 0.3, r.y), new THREE.Vector3(r.x + Math.random() - 0.5, 2.2, r.y + Math.random() - 0.5), 0.5, 0xff9a3a);
      if (Math.hypot(r.vx, r.vy) > 11 && Math.random() < 0.7) this.fx.puff(r.x, 0.35, r.y, 0.26, PLAYER_COLORS[r.slot % 8], 0.4, 0.4);
    }
    if (!this.closeUp) this.signs(fight, pilots);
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
    if (!this.closeUp) this.drawHud(dt, fight, v, pilots, input);
  }

  private follow(dt: number, v: FightView, input: Input, snap: boolean): void {
    const { map } = this.arena;
    const base = this.pipe.aspect < 1 ? 12 / this.pipe.aspect : Math.min(11.5, 21.5 / this.pipe.aspect);
    let x = map.width / 2;
    let y = map.height / 2;
    let height = map.stations ? base * 0.92 : base;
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
    if (this.closeUp && v.self) {
      const zoom = 1 - Math.exp(-9 * dt);
      this.camX += (v.self.x - this.camX) * zoom;
      this.camY += (v.self.y - this.camY) * zoom;
      this.camH += (Math.max(4.4, 3.4 / this.pipe.aspect) - this.camH) * zoom;
      this.pipe.viewHeight = this.camH;
      const s = this.shake * this.shake * 0.4;
      this.pipe.lookAt(this.camX + (Math.random() - 0.5) * s, 0.85, this.camY + (Math.random() - 0.5) * s);
      return;
    }
    const k = snap ? 1 : 1 - Math.exp(-6 * dt);
    this.camX += (x - this.camX) * k;
    this.camY += (y - this.camY) * k;
    this.camH += (height - this.camH) * (snap ? 1 : 1 - Math.exp(-3 * dt));
    this.pipe.viewHeight = this.camH;
    // Stop at the arena edge instead of showing the void outside it.
    const halfW = Math.min(map.width / 2, (this.camH * this.pipe.aspect) / 2 - 1.2);
    const halfD = Math.min(map.height / 2, this.pipe.groundDepth / 2 - 1.2);
    const cx = Math.max(halfW, Math.min(map.width - halfW, this.camX));
    const cy = Math.max(halfD, Math.min(map.height - halfD, this.camY));
    const s = this.shake * this.shake;
    this.pipe.lookAt(cx + (Math.random() - 0.5) * s, 0.5, cy + (Math.random() - 0.5) * s);
  }

  private signs(fight: Fight, pilots: readonly Pilot[]): void {
    for (const s of fight.map.stations ?? []) {
      if (this.closed.has(s.kind)) continue;
      const label = s.kind === 'gate' ? `${STATION_NAME.gate} ${this.readyCount}/${pilots.filter((p) => !p.out).length}` : STATION_NAME[s.kind];
      this.overlay.sign(s.x, s.y + (s.kind === 'gate' ? 1 : 0.3), label, css(STATION_COLOR[s.kind]), this.boxes);
    }
  }

  private drawBots(dt: number, v: FightView): void {
    for (const [id, b] of v.bots) {
      const kind = BOT_KINDS[b.kind];
      let m = this.bots.get(id);
      if (!m) {
        m = new BotModel(kind);
        this.bots.set(id, m);
        this.dynamic.add(m.root);
      }
      m.root.position.set(b.x, 0, b.y);
      m.animate(dt, { ...b, state: BOT_STATES[b.state] });
      this.fx.ailing(b.x, b.y, BOT_LOOK[kind].bar * 0.8, !!(b.ailing & Ailing.BURNING), !!(b.ailing & Ailing.SLOWED));
      if (kind === 'sniper' && BOT_STATES[b.state] === 'windup') this.overlay.laser(b.x, b.y, b.aim, SNIPER_RANGE, 1 - b.timer / BOTS.sniper.windup);
      if (isBoss(kind)) this.overlay.bossBar(kind === 'golem' ? 'FURNACE GOLEM' : 'BROOD ENGINE', b.hp / b.maxHp, b.hp < b.maxHp / 2);
      else if (b.hp < b.maxHp) this.overlay.botBar(b.x, b.y, b.hp / b.maxHp, BOT_LOOK[kind].bar);
    }
    for (const [id, m] of this.bots) {
      if (v.bots.has(id)) continue;
      m.dispose();
      this.bots.delete(id);
    }
  }

  private drawTurrets(v: FightView): void {
    for (const [id, t] of v.mines) {
      let m = this.mines.get(id);
      if (!m) {
        m = new MineModel(PLAYER_COLORS[t.slot % 8], t.slot);
        m.root.position.set(t.x, 0, t.y);
        this.mines.set(id, m);
        this.dynamic.add(m.root);
      }
      m.animate(this.time, t.armed > 0);
    }
    for (const [id, m] of this.mines) {
      if (v.mines.has(id)) continue;
      m.dispose();
      this.mines.delete(id);
    }
    for (const [id, t] of v.turrets) {
      let m = this.turrets.get(id);
      if (!m) {
        m = new TurretModel(PLAYER_COLORS[t.slot % 8], t.slot);
        this.turrets.set(id, m);
        this.dynamic.add(m.root);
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
    const ear = v.self ?? { x: this.camX, y: this.camY };
    const hear = (name: Parameters<Sound['play']>[0], x: number, y: number) => this.sound.play(name, Math.hypot(x - ear.x, y - ear.y));
    const modelOf = (id: number) => this.actors.get(slotOf.get(id) ?? -1)?.model;
    const dust = (x: number, y: number) => {
      for (let i = 0; i < 7; i++) this.fx.puff(x, 0.25, y, 0.32, 0xd8d0c8, 0.5, 1.2);
    };
    // Your own shots and dashes play the instant you make them.
    for (const a of fight.localActions) {
      if (!v.self) continue;
      if (a.type === 'dashed') {
        dust(v.self.x, v.self.y);
        this.sound.play('dash');
        continue;
      }
      this.fx.muzzle(v.self.x + Math.cos(a.aim) * 0.9, v.self.y + Math.sin(a.aim) * 0.9, a.aim, false);
      modelOf(v.selfId)?.kick();
      if (fight.stats) this.sound.play(fight.stats.weapon);
      this.shake = Math.max(this.shake, 0.14);
    }
    fight.localActions.length = 0;

    for (const e of v.events) {
      switch (e.type) {
        case 'shot':
          // Abilities are only known once the server says so; your weapon already played.
          if (e.ownerId === v.selfId && fight.stats && e.kind === SHOT_KIND[fight.stats.weapon]) break;
          this.fx.muzzle(e.x, e.y, e.angle, e.kind === 'bolt');
          modelOf(e.ownerId)?.kick();
          hear(SHOT_SOUND[e.kind], e.x, e.y);
          break;
        case 'dash':
          if (e.ownerId === v.selfId) break;
          dust(e.x, e.y);
          hear('dash', e.x, e.y);
          break;
        case 'hit': {
          const mine = e.targetId === v.selfId;
          this.fx.impact(e.x, e.y, e.angle, mine ? 0xff5a48 : 0xffc04a);
          // Other people's numbers would only be noise.
          if (mine || e.sourceId === v.selfId || !v.self) this.overlay.damage(e.x, e.y, e.damage, mine);
          modelOf(e.targetId)?.flash();
          this.bots.get(e.targetId)?.flash();
          hear(mine ? 'hurt' : 'hit', e.x, e.y);
          if (mine) this.shake = Math.max(this.shake, 0.28);
          break;
        }
        case 'impact':
          this.fx.impact(e.x, e.y, e.angle, SHOT_COLOR[e.kind]);
          break;
        case 'death':
          this.fx.explode(e.x, e.y, e.big > 0);
          this.shake = Math.max(this.shake, e.big ? 0.7 : 0.18);
          hear(e.big ? 'boom' : 'pop', e.x, e.y);
          break;
        case 'arc':
          this.fx.bolt(e.x, e.y, e.x2, e.y2);
          hear('arc', e.x, e.y);
          break;
        case 'wave':
          this.fx.shockwave(e.x, e.y, e.radius);
          this.shake = Math.max(this.shake, 0.4);
          hear('boom', e.x, e.y);
          break;
        case 'shield':
          this.fx.snap(new THREE.Vector3(e.x, 1, e.y));
          hear('snap', e.x, e.y);
          break;
        case 'heal':
          this.fx.aura(e.x, e.y, 0x5dff8a);
          hear('good', e.x, e.y);
          break;
        case 'boost':
          this.fx.aura(e.x, e.y, 0xff9a3a);
          hear('good', e.x, e.y);
          break;
        case 'blast':
          this.fx.blast(e.x, e.y, e.radius);
          this.shake = Math.max(this.shake, Math.min(0.6, e.radius * 0.17));
          hear('boom', e.x, e.y);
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
      if (fight.map.stations && !own) {
        overlay.name(r.x, r.y, 3.1, pilots.find((p) => p.slot === r.slot)?.name ?? '', cssColor(r.slot));
        continue;
      }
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
