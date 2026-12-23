export type BlockKind = 'crate' | 'boiler' | 'pipes' | 'pylon' | 'stall';
export type StationKind = 'parts' | 'forge' | 'bookie' | 'gate';

export interface Station {
  kind: StationKind;
  x: number;
  y: number;
  radius: number;
}

/** Solid axis-aligned block. Coordinates are in world units, aligned to whole cells. */
export interface Block {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: BlockKind;
}

export interface ArenaMap {
  id: string;
  width: number;
  height: number;
  blocks: Block[];
  /** Fight start points. The first two are a mirrored pair, for duels. */
  starts: [number, number][];
  stations?: Station[];
  dummies?: [number, number][];
}

export const FOUNDRY: ArenaMap = {
  id: 'foundry',
  width: 30,
  height: 22,
  starts: [[3.5, 8.5], [26.5, 13.5], [15, 2], [15, 20]],
  blocks: [
    { x: 6, y: 5, w: 2, h: 2, kind: 'boiler' },
    { x: 22, y: 15, w: 2, h: 2, kind: 'boiler' },
    { x: 22, y: 5, w: 2, h: 2, kind: 'crate' },
    { x: 24, y: 5, w: 1, h: 1, kind: 'crate' },
    { x: 6, y: 15, w: 2, h: 2, kind: 'crate' },
    { x: 5, y: 16, w: 1, h: 1, kind: 'crate' },
    { x: 12, y: 4, w: 6, h: 1, kind: 'pipes' },
    { x: 12, y: 17, w: 6, h: 1, kind: 'pipes' },
    { x: 10, y: 10, w: 1, h: 2, kind: 'pylon' },
    { x: 19, y: 10, w: 1, h: 2, kind: 'pylon' },
    { x: 2, y: 10, w: 2, h: 1, kind: 'crate' },
    { x: 26, y: 11, w: 2, h: 1, kind: 'crate' },
  ],
};

/** Where everyone meets between fights: stalls along the back wall, dummies at the sides, the gate in front. */
export const HUB: ArenaMap = {
  id: 'hub',
  width: 24,
  height: 16,
  starts: [[12, 8], [10.5, 9.5], [13.5, 9.5], [10.5, 6.3], [13.5, 6.3], [12, 10.5], [7, 8.5], [17, 8.5]],
  stations: [
    { kind: 'parts', x: 5.5, y: 4.6, radius: 1.7 },
    { kind: 'forge', x: 12, y: 4.6, radius: 1.7 },
    { kind: 'bookie', x: 18.5, y: 4.6, radius: 1.7 },
    { kind: 'gate', x: 12, y: 13.6, radius: 2.4 },
  ],
  dummies: [[3.2, 9.5], [20.8, 9.5]],
  blocks: [
    { x: 4, y: 2, w: 3, h: 1, kind: 'stall' },
    { x: 10, y: 2, w: 4, h: 1, kind: 'stall' },
    { x: 17, y: 2, w: 3, h: 1, kind: 'stall' },
    { x: 8, y: 7, w: 1, h: 2, kind: 'pylon' },
    { x: 15, y: 7, w: 1, h: 2, kind: 'pylon' },
    { x: 1, y: 13, w: 2, h: 2, kind: 'boiler' },
    { x: 21, y: 13, w: 2, h: 2, kind: 'boiler' },
  ],
};

/** Order matters: the index is what travels to clients. */
export const MAPS: readonly ArenaMap[] = [FOUNDRY, HUB];

/** The station a point is standing at, if any. */
export function stationAt(map: ArenaMap, x: number, y: number): Station | null {
  return map.stations?.find((s) => Math.hypot(s.x - x, s.y - y) <= s.radius) ?? null;
}
