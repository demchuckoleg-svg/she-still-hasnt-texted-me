import type { ArenaMap, Block } from '../data/maps';

export interface Point {
  x: number;
  y: number;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Signed shortest turn from angle `a` to angle `b`. */
export function angleDelta(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

export function insideBlock(b: Block, x: number, y: number, pad = 0): boolean {
  return x > b.x - pad && x < b.x + b.w + pad && y > b.y - pad && y < b.y + b.h + pad;
}

/** Pushes a circle out of the outer walls and every solid block. Returns true if it touched something. */
export function resolveCircle(p: Point, radius: number, map: ArenaMap): boolean {
  let touched = false;
  for (const b of map.blocks) {
    const nx = clamp(p.x, b.x, b.x + b.w);
    const ny = clamp(p.y, b.y, b.y + b.h);
    const dx = p.x - nx;
    const dy = p.y - ny;
    const d2 = dx * dx + dy * dy;
    if (d2 >= radius * radius) continue;
    touched = true;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      p.x = nx + (dx / d) * radius;
      p.y = ny + (dy / d) * radius;
      continue;
    }
    // Centre is inside the block: leave through the closest face.
    const left = p.x - b.x;
    const right = b.x + b.w - p.x;
    const top = p.y - b.y;
    const bottom = b.y + b.h - p.y;
    const min = Math.min(left, right, top, bottom);
    if (min === left) p.x = b.x - radius;
    else if (min === right) p.x = b.x + b.w + radius;
    else if (min === top) p.y = b.y - radius;
    else p.y = b.y + b.h + radius;
  }
  const cx = clamp(p.x, radius, map.width - radius);
  const cy = clamp(p.y, radius, map.height - radius);
  if (cx !== p.x || cy !== p.y) touched = true;
  p.x = cx;
  p.y = cy;
  return touched;
}

/** Slab test: does the segment cross the block grown by `pad`? */
function segmentHitsBlock(ax: number, ay: number, bx: number, by: number, b: Block, pad: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const axes: [number, number, number, number][] = [
    [ax, bx - ax, b.x - pad, b.x + b.w + pad],
    [ay, by - ay, b.y - pad, b.y + b.h + pad],
  ];
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (o <= lo || o >= hi) return false;
      continue;
    }
    const a = (lo - o) / d;
    const c = (hi - o) / d;
    t0 = Math.max(t0, Math.min(a, c));
    t1 = Math.min(t1, Math.max(a, c));
    if (t0 >= t1) return false;
  }
  return true;
}

export function hasLineOfSight(a: Point, b: Point, map: ArenaMap, pad = 0.1): boolean {
  return !map.blocks.some((blk) => segmentHitsBlock(a.x, a.y, b.x, b.y, blk, pad));
}

/** Squared distance from point `p` to segment `a`-`b`. */
export function segmentDistSq(ax: number, ay: number, bx: number, by: number, px: number, py: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1) : 0;
  const ex = ax + dx * t - px;
  const ey = ay + dy * t - py;
  return ex * ex + ey * ey;
}
