import { MODULES, type Stats } from '../../shared/data/parts';
import type { PilotState } from '../../shared/sim/types';
import type { Input, StickView } from '../input/input';
import type { Pipeline } from './pipeline';

interface Floater {
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  age: number;
}

const FONT = '"Jersey 20", monospace';

/** Sharp 2D layer above the low-res picture: bars, numbers, crosshair and touch sticks. */
export class Overlay {
  private readonly g: CanvasRenderingContext2D;
  private floaters: Floater[] = [];

  constructor(private readonly canvas: HTMLCanvasElement, private readonly pipe: Pipeline) {
    this.g = canvas.getContext('2d')!;
    this.resize();
  }

  resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = window.innerWidth * dpr;
    this.canvas.height = window.innerHeight * dpr;
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  begin(): void {
    this.g.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }

  /** Quick successive hits on one spot merge into a single growing number. */
  damage(x: number, z: number, amount: number, hostile: boolean): void {
    const color = hostile ? '#ff6a55' : '#ffe08a';
    const near = this.floaters.find((f) => f.color === color && f.age < 0.12 && Math.hypot(f.x - x, f.z - z) < 0.6);
    if (near) {
      near.text = String(Number(near.text) + Math.round(amount));
      return;
    }
    this.floaters.push({ x: x + (Math.random() - 0.5) * 0.4, y: 1.7, z, text: String(Math.round(amount)), color, age: 0 });
  }

  private text(s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center'): void {
    const g = this.g;
    g.font = `${size}px ${FONT}`;
    g.textAlign = align;
    g.lineWidth = Math.max(3, size / 5);
    g.lineJoin = 'round';
    g.strokeStyle = '#1a1113';
    g.strokeText(s, x, y);
    g.fillStyle = color;
    g.fillText(s, x, y);
  }

  drawFloaters(dt: number): void {
    this.floaters = this.floaters.filter((f) => (f.age += dt) < 0.75);
    for (const f of this.floaters) {
      const p = this.pipe.project(f.x, f.y + f.age * 1.5, f.z);
      this.g.globalAlpha = Math.min(1, (0.75 - f.age) * 5);
      this.text(f.text, p.x, p.y, 18 + Math.min(10, Number(f.text) / 6), f.color);
    }
    this.g.globalAlpha = 1;
  }

  private bar(x: number, y: number, w: number, h: number, frac: number, color: string): void {
    const g = this.g;
    g.fillStyle = '#1a1113';
    g.fillRect(x - 2, y - 2, w + 4, h + 4);
    g.fillStyle = '#4a3a38';
    g.fillRect(x, y, w, h);
    g.fillStyle = color;
    g.fillRect(x, y, w * Math.max(0, Math.min(1, frac)), h);
    g.fillStyle = 'rgba(255,255,255,0.28)';
    g.fillRect(x, y, w * Math.max(0, Math.min(1, frac)), Math.ceil(h / 3));
  }

  name(x: number, z: number, height: number, name: string, color: string, size = 17): void {
    const p = this.pipe.project(x, height, z);
    this.text(name, p.x, p.y, size, color);
  }

  /** A label on the floor that slides toward the middle when a corner box would cover it. */
  sign(x: number, z: number, name: string, color: string, boxes: readonly DOMRect[]): void {
    const p = this.pipe.project(x, 0, z);
    const half = name.length * 6 + 6;
    let { x: at, y } = p;
    // Stalls that are off the screen stay off it.
    const seen = p.x > 0 && p.x < window.innerWidth;
    for (const b of boxes) {
      if (!seen || at + half < b.left || at - half > b.right || y + 8 < b.top || y - 20 > b.bottom) continue;
      // Under the headline in the middle, beside the boxes in the corners.
      if (b.left > 40 + window.innerWidth * 0.15 && b.right < window.innerWidth * 0.85) y = b.bottom + 24;
      else at = b.left + b.right < window.innerWidth ? b.right + half : b.left - half;
    }
    this.text(name, at, y, 24, color);
  }

  /** `own` adds your charge pips. */
  robotBars(
    r: { hp: number; maxHp: number; shield: number }, x: number, z: number, name: string, color: string,
    own: { stats: Stats; pilot: PilotState } | null,
  ): void {
    const p = this.pipe.project(x, 3.3, z);
    const w = 74;
    const left = p.x - w / 2;
    const frac = r.hp / r.maxHp;
    this.text(name, p.x, p.y - 8, 16, color);
    this.bar(left, p.y, w, 9, frac, frac <= 0.3 ? '#ff5a48' : own ? '#7be07a' : '#ff9a5a');
    if (r.shield > 0) {
      this.g.fillStyle = 'rgba(79,242,255,0.85)';
      this.g.fillRect(left, p.y, w * Math.min(1, r.shield / r.maxHp), 9);
    }
    if (!own) return;
    const { stats, pilot } = own;
    const gap = 3;
    const cw = (w - gap * (stats.charges - 1)) / stats.charges;
    for (let i = 0; i < stats.charges; i++) {
      const fill = i < pilot.charges ? 1 : i === pilot.charges ? pilot.reloadTimer / stats.reload : 0;
      this.bar(left + i * (cw + gap), p.y + 13, cw, 4, fill, i < pilot.charges ? '#ffb03a' : '#9a6a3a');
    }
  }

  /** Where a sniper is about to shoot. Brightens as the shot comes closer. */
  laser(x: number, z: number, angle: number, length: number, near: number): void {
    const from = this.pipe.project(x, 0.8, z);
    const to = this.pipe.project(x + Math.cos(angle) * length, 0.8, z + Math.sin(angle) * length);
    this.g.strokeStyle = `rgba(255,59,31,${0.25 + 0.65 * near})`;
    this.g.lineWidth = 1.5 + near * 2.5;
    this.g.beginPath();
    this.g.moveTo(from.x, from.y);
    this.g.lineTo(to.x, to.y);
    this.g.stroke();
  }

  /** Wide bar across the top while the boss lives. */
  bossBar(name: string, frac: number, angry: boolean): void {
    const w = Math.min(420, window.innerWidth * 0.4);
    const x = window.innerWidth / 2 - w / 2;
    this.bar(x, 104, w, 12, frac, angry ? '#ff3b1f' : '#ff8a2b');
    this.text(angry ? `${name}  furious` : name, window.innerWidth / 2, 98, 20, '#ffd9b0');
  }

  botBar(x: number, z: number, frac: number, height: number): void {
    const p = this.pipe.project(x, height, z);
    this.bar(p.x - 17, p.y, 34, 4, frac, '#ff5a48');
  }

  /** Ground shape showing where a held shot will go: a cone for a blast, a lane for a single shot. */
  aimCone(x: number, z: number, angle: number, ready: boolean, stats: Stats): void {
    const g = this.g;
    const spread = Math.max(stats.spread, (stats.shotRadius * 2.4) / stats.range);
    const half = spread / 2;
    const pt = (a: number, d: number) => this.pipe.project(x + Math.cos(a) * d, 0.05, z + Math.sin(a) * d);
    g.beginPath();
    const s = pt(angle - half, stats.radius);
    g.moveTo(s.x, s.y);
    for (let i = 0; i <= 10; i++) {
      const p = pt(angle - half + (spread * i) / 10, Math.min(stats.range, 12));
      g.lineTo(p.x, p.y);
    }
    const e = pt(angle + half, stats.radius);
    g.lineTo(e.x, e.y);
    g.closePath();
    g.fillStyle = ready ? 'rgba(255,214,130,0.26)' : 'rgba(255,90,72,0.2)';
    g.fill();
    g.strokeStyle = ready ? 'rgba(255,226,160,0.8)' : 'rgba(255,90,72,0.7)';
    g.lineWidth = 2;
    g.stroke();
  }

  crosshair(x: number, y: number, ready: boolean): void {
    const g = this.g;
    const c = ready ? '#ffe08a' : '#ff6a55';
    for (const [col, grow] of [['#1a1113', 2], [c, 0]] as const) {
      g.fillStyle = col;
      for (const [dx, dy, w, h] of [[-15, -1.5, 9, 3], [6, -1.5, 9, 3], [-1.5, -15, 3, 9], [-1.5, 6, 3, 9]]) {
        g.fillRect(x + dx - grow, y + dy - grow, w + grow * 2, h + grow * 2);
      }
    }
  }

  private stick(s: StickView, color: string): void {
    const g = this.g;
    g.globalAlpha = s.active ? 0.85 : 0.5;
    g.lineWidth = 4;
    g.strokeStyle = color;
    g.fillStyle = 'rgba(26,17,19,0.4)';
    g.beginPath();
    g.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = color;
    g.beginPath();
    g.arc(s.knobX, s.knobY, s.radius * 0.42, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
  }

  private button(b: { x: number; y: number; radius: number }, label: string, wait: number, color: string): void {
    const g = this.g;
    g.globalAlpha = wait > 0 ? 0.55 : 0.9;
    g.fillStyle = 'rgba(26,17,19,0.55)';
    g.beginPath();
    g.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = color;
    g.lineWidth = 4;
    g.beginPath();
    g.arc(b.x, b.y, b.radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - wait));
    g.stroke();
    this.text(label, b.x, b.y + 5, 15, '#f1e2cd');
    g.globalAlpha = 1;
  }

  touchControls(input: Input, stats: Stats, p: PilotState): void {
    this.stick(input.moveStick(), '#cbb9a4');
    this.stick(input.attackStick(), p.charges > 0 ? '#ffb03a' : '#8a5a50');
    stats.modules.forEach((m, i) => {
      if (m) this.button(input.moduleButton(i), MODULES[m.id].name.toUpperCase(), (i ? p.cdB : p.cdA) / m.cooldown, '#4ff2ff');
    });
  }

  /** Ability meters along the bottom for mouse players. */
  meters(stats: Stats, p: PilotState): void {
    const items: { label: string; wait: number; on: string; off: string }[] = [];
    stats.modules.forEach((m, i) => {
      if (m) items.push({ label: `${i ? 'E' : 'SPACE'}  ${MODULES[m.id].name.toLowerCase()}`, wait: (i ? p.cdB : p.cdA) / m.cooldown, on: '#4ff2ff', off: '#2d7f8c' });
    });
    const y = window.innerHeight - 34;
    const step = 144;
    let x = window.innerWidth / 2 - ((items.length - 1) * step) / 2;
    for (const it of items) {
      this.bar(x - 60, y, 120, 8, 1 - it.wait, it.wait > 0 ? it.off : it.on);
      this.text(it.label, x, y - 8, 17, it.wait > 0 ? '#9a8d80' : '#f1e2cd');
      x += step;
    }
  }
}
