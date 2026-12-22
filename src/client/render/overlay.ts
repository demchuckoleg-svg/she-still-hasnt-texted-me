import { CHASSIS, RIVET } from '../../shared/data/parts';
import type { Robot } from '../../shared/sim/types';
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

  robotBars(r: Robot, x: number, z: number, name: string, color: string): void {
    const p = this.pipe.project(x, 2.95, z);
    const w = 74;
    const left = p.x - w / 2;
    this.text(name, p.x, p.y - 8, 15, color);
    this.bar(left, p.y, w, 9, r.hp / r.maxHp, r.hp / r.maxHp > 0.3 ? '#7be07a' : '#ff5a48');
    const gap = 3;
    const cw = (w - gap * (RIVET.charges - 1)) / RIVET.charges;
    for (let i = 0; i < RIVET.charges; i++) {
      const fill = i < r.charges ? 1 : i === r.charges ? r.reloadTimer / RIVET.reload : 0;
      this.bar(left + i * (cw + gap), p.y + 13, cw, 4, fill, i < r.charges ? '#ffb03a' : '#9a6a3a');
    }
  }

  botBar(x: number, z: number, frac: number, height: number): void {
    const p = this.pipe.project(x, height, z);
    this.bar(p.x - 17, p.y, 34, 4, frac, '#ff5a48');
  }

  /** Ground cone showing where a held shot will land. */
  aimCone(x: number, z: number, angle: number, ready: boolean): void {
    const g = this.g;
    const half = RIVET.spread / 2;
    const start = CHASSIS.automaton.radius;
    const pt = (a: number, d: number) => this.pipe.project(x + Math.cos(a) * d, 0.05, z + Math.sin(a) * d);
    g.beginPath();
    const s = pt(angle - half, start);
    g.moveTo(s.x, s.y);
    for (let i = 0; i <= 10; i++) {
      const p = pt(angle - half + (RIVET.spread * i) / 10, RIVET.range);
      g.lineTo(p.x, p.y);
    }
    const e = pt(angle + half, start);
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

  touchControls(input: Input, r: Robot): void {
    const g = this.g;
    this.stick(input.moveStick(), '#cbb9a4');
    this.stick(input.attackStick(), r.charges > 0 ? '#ffb03a' : '#8a5a50');
    const d = input.dashButton();
    const wait = r.dashCooldown / CHASSIS[r.chassis].dashCooldown;
    g.globalAlpha = wait > 0 ? 0.55 : 0.9;
    g.fillStyle = 'rgba(26,17,19,0.55)';
    g.beginPath();
    g.arc(d.x, d.y, d.radius, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#4ff2ff';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(d.x, d.y, d.radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - wait));
    g.stroke();
    this.text('DASH', d.x, d.y + 5, 16, '#d8fbff');
    g.globalAlpha = 1;
  }

  /** Small dash meter under the crosshair for mouse players. */
  dashMeter(r: Robot): void {
    const wait = r.dashCooldown / CHASSIS[r.chassis].dashCooldown;
    const y = window.innerHeight - 34;
    const x = window.innerWidth / 2 - 60;
    this.bar(x, y, 120, 8, 1 - wait, wait > 0 ? '#2d7f8c' : '#4ff2ff');
    this.text('SPACE  dash', window.innerWidth / 2, y - 8, 15, '#d8fbff');
  }
}
