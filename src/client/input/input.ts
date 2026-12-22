import type { ModuleId } from '../../shared/data/parts';
import type { InputCmd } from '../../shared/sim/types';

export interface StickView {
  x: number;
  y: number;
  radius: number;
  knobX: number;
  knobY: number;
  active: boolean;
}

export interface AimAssist {
  /** Angle from the player to a point on screen. */
  screenAngle(sx: number, sy: number): number;
  /** Angle to the best target for a quick tap, or null when nothing is in range. */
  autoAim(): number | null;
}

const STICK_RADIUS = 58;
const KNOB_DEADZONE = 0.22;
const MODULE_RADIUS = 40;
/** Ticks a released aim is held, so a buffered shot still goes where you pointed. */
const AIM_HOLD = 7;

interface TouchStick {
  pointer: number | null;
  baseX: number;
  baseY: number;
  dx: number;
  dy: number;
  /** Became a drag rather than a tap. */
  dragged: boolean;
}

const newStick = (): TouchStick => ({ pointer: null, baseX: 0, baseY: 0, dx: 0, dy: 0, dragged: false });

/** Keyboard + mouse, or twin touch sticks, turned into one input command per tick. */
export class Input {
  touchMode = window.matchMedia('(pointer: coarse)').matches;
  mouseX = window.innerWidth / 2;
  mouseY = window.innerHeight / 2;
  enabled = false;
  private readonly keys = new Set<string>();
  private mouseDown = false;
  private readonly move = newStick();
  private readonly attack = newStick();
  /** Ability buttons: tap to use, or drag off them to aim. */
  private readonly modules: TouchStick[] = [newStick(), newStick()];
  private readonly moduleQueued = [false, false];
  /** Abilities on the current build, in button order. */
  abilities: (ModuleId | null)[] = [null, null];
  private aimHold = 0;
  /** Direction a dash button was dragged, used for one tick. */
  private dashTo: number | null = null;
  private fireQueued = false;
  private aim = 0;
  private seq = 0;

  constructor(surface: HTMLElement, private readonly assist: AimAssist) {
    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if (e.code === 'Space') e.preventDefault();
      if ((e.code === 'Space' || e.code === 'KeyQ') && !e.repeat) this.moduleQueued[0] = true;
      if (e.code === 'KeyE' && !e.repeat) this.moduleQueued[1] = true;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.reset());
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    surface.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e, false));
    window.addEventListener('pointercancel', (e) => this.onUp(e, true));
  }

  reset(): void {
    this.keys.clear();
    this.mouseDown = this.fireQueued = false;
    this.dashTo = null;
    Object.assign(this.move, newStick());
    Object.assign(this.attack, newStick());
    this.modules.forEach((m) => Object.assign(m, newStick()));
    this.moduleQueued.fill(false);
    this.aimHold = 0;
  }

  private attackHome(): { x: number; y: number } {
    return { x: window.innerWidth - 120, y: window.innerHeight - 115 };
  }

  moduleButton(i: number): { x: number; y: number; radius: number } {
    const upright = window.innerWidth < window.innerHeight;
    return upright
      ? { x: window.innerWidth - 70 - i * 96, y: window.innerHeight - 236, radius: MODULE_RADIUS }
      : { x: window.innerWidth - (i ? 208 : 238), y: window.innerHeight - (i ? 172 : 68), radius: MODULE_RADIUS };
  }

  moveStick(): StickView {
    const home = { x: 120, y: window.innerHeight - 115 };
    return this.view(this.move, home);
  }

  attackStick(): StickView {
    return this.view(this.attack, this.attackHome());
  }

  private view(s: TouchStick, home: { x: number; y: number }): StickView {
    const active = s.pointer !== null;
    const x = active ? s.baseX : home.x;
    const y = active ? s.baseY : home.y;
    return { x, y, radius: STICK_RADIUS, knobX: x + s.dx * STICK_RADIUS, knobY: y + s.dy * STICK_RADIUS, active };
  }

  /** Set while a touch player is holding an aim, so the shot's cone can be drawn. */
  aimingAngle(): number | null {
    const s = [this.attack, ...this.modules].find((t) => t.pointer !== null && Math.hypot(t.dx, t.dy) >= KNOB_DEADZONE);
    if (!s) return null;
    return Math.atan2(s.dy, s.dx);
  }

  private onDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse') {
      this.touchMode = false;
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      if (e.button === 0 && this.enabled) this.mouseDown = true;
      if (e.button === 2 && this.enabled) this.moduleQueued[1] = true;
      return;
    }
    this.touchMode = true;
    if (!this.enabled) return;
    for (const i of [0, 1]) {
      const b = this.moduleButton(i);
      const s = this.modules[i];
      if (!this.abilities[i] || s.pointer !== null || Math.hypot(e.clientX - b.x, e.clientY - b.y) > b.radius + 8) continue;
      Object.assign(s, newStick(), { pointer: e.pointerId, baseX: e.clientX, baseY: e.clientY });
      return;
    }
    const stick = e.clientX < window.innerWidth / 2 ? this.move : this.attack;
    if (stick.pointer !== null) return;
    Object.assign(stick, newStick(), { pointer: e.pointerId, baseX: e.clientX, baseY: e.clientY });
  }

  private onMove(e: PointerEvent): void {
    if (e.pointerType === 'mouse') {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      return;
    }
    for (const s of [this.move, this.attack, ...this.modules]) {
      if (s.pointer !== e.pointerId) continue;
      const dx = (e.clientX - s.baseX) / STICK_RADIUS;
      const dy = (e.clientY - s.baseY) / STICK_RADIUS;
      const len = Math.max(1, Math.hypot(dx, dy));
      s.dx = dx / len;
      s.dy = dy / len;
      if (Math.hypot(s.dx, s.dy) >= KNOB_DEADZONE) s.dragged = true;
    }
  }

  private onUp(e: PointerEvent, cancelled: boolean): void {
    if (e.pointerType === 'mouse') {
      if (e.button === 0) this.mouseDown = false;
      return;
    }
    for (const s of [this.attack, ...this.modules]) {
      if (s.pointer !== e.pointerId) continue;
      const held = Math.hypot(s.dx, s.dy) >= KNOB_DEADZONE;
      const ability = this.modules.indexOf(s);
      if (!cancelled && (held || !s.dragged) && this.abilities[ability] === 'dash') {
        // Dragging picks the way out; a tap just follows your movement.
        this.dashTo = held ? Math.atan2(s.dy, s.dx) : null;
        this.moduleQueued[ability] = true;
      } else if (!cancelled && (held || !s.dragged)) {
        this.aim = held ? Math.atan2(s.dy, s.dx) : (this.assist.autoAim() ?? this.aim);
        this.aimHold = AIM_HOLD;
        if (s === this.attack) this.fireQueued = true;
        else this.moduleQueued[ability] = true;
      }
      // Dragging back to the middle before letting go cancels the shot.
      Object.assign(s, newStick());
    }
    if (this.move.pointer === e.pointerId) Object.assign(this.move, newStick());
  }

  /** Reads the controls for one simulation tick and clears one-shot presses. */
  sample(): InputCmd {
    const k = (a: string, b: string) => (this.keys.has(a) || this.keys.has(b) ? 1 : 0);
    let moveX = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft');
    let moveY = k('KeyS', 'ArrowDown') - k('KeyW', 'ArrowUp');
    if (this.move.pointer !== null && Math.hypot(this.move.dx, this.move.dy) > KNOB_DEADZONE) {
      moveX = this.move.dx;
      moveY = this.move.dy;
    }
    const holding = this.aimHold > 0;
    this.aimHold = Math.max(0, this.aimHold - 1);
    if (this.touchMode) {
      const aiming = this.aimingAngle();
      // Face where you walk unless you are aiming or a queued shot needs its angle.
      if (!holding && aiming !== null) this.aim = aiming;
      else if (!holding && this.attack.pointer === null && (moveX || moveY)) this.aim = Math.atan2(moveY, moveX);
    } else {
      this.aim = this.assist.screenAngle(this.mouseX, this.mouseY);
    }
    if (this.dashTo !== null) {
      moveX = Math.cos(this.dashTo);
      moveY = Math.sin(this.dashTo);
      this.dashTo = null;
    }
    const cmd: InputCmd = {
      seq: ++this.seq, moveX, moveY, aim: this.aim, fire: this.fireQueued || this.mouseDown,
      modA: this.moduleQueued[0], modB: this.moduleQueued[1],
    };
    this.fireQueued = false;
    this.moduleQueued.fill(false);
    return cmd;
  }
}
