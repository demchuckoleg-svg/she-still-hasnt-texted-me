import type { ArenaMap } from '../data/maps';
import { insideBlock, type Point } from './geometry';

const FAR = 65535;

/** Walking distance from every cell to the nearest target, so bots can path around blocks cheaply. */
export class FlowField {
  private readonly dist: Uint16Array;
  private readonly solid: Uint8Array;
  private readonly queue: Int32Array;

  constructor(private readonly map: ArenaMap) {
    const n = map.width * map.height;
    this.dist = new Uint16Array(n).fill(FAR);
    this.solid = new Uint8Array(n);
    this.queue = new Int32Array(n);
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        if (map.blocks.some((b) => insideBlock(b, x + 0.5, y + 0.5))) this.solid[y * map.width + x] = 1;
      }
    }
  }

  private open(cx: number, cy: number): boolean {
    const { width, height } = this.map;
    return cx >= 0 && cy >= 0 && cx < width && cy < height && !this.solid[cy * width + cx];
  }

  rebuild(targets: readonly Point[]): void {
    const { width } = this.map;
    this.dist.fill(FAR);
    let head = 0;
    let tail = 0;
    const visit = (cx: number, cy: number, d: number) => {
      if (!this.open(cx, cy)) return;
      const i = cy * width + cx;
      if (this.dist[i] <= d) return;
      this.dist[i] = d;
      this.queue[tail++] = i;
    };
    for (const t of targets) visit(Math.floor(t.x), Math.floor(t.y), 0);
    while (head < tail) {
      const i = this.queue[head++];
      const cx = i % width;
      const cy = (i - cx) / width;
      const d = this.dist[i] + 1;
      visit(cx + 1, cy, d);
      visit(cx - 1, cy, d);
      visit(cx, cy + 1, d);
      visit(cx, cy - 1, d);
    }
  }

  /** Centre of the best neighbouring cell to walk to, or null when already there or cut off. */
  next(p: Point): Point | null {
    const { width } = this.map;
    const cx = Math.floor(p.x);
    const cy = Math.floor(p.y);
    let best = this.open(cx, cy) ? this.dist[cy * width + cx] : FAR;
    let out: Point | null = null;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || !this.open(cx + dx, cy + dy)) continue;
        // Don't cut corners diagonally through a block.
        if (dx && dy && (!this.open(cx + dx, cy) || !this.open(cx, cy + dy))) continue;
        const d = this.dist[(cy + dy) * width + cx + dx];
        if (d < best) {
          best = d;
          out = { x: cx + dx + 0.5, y: cy + dy + 0.5 };
        }
      }
    }
    return out;
  }
}
