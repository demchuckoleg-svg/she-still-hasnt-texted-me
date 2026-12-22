export type BlockKind = 'crate' | 'boiler' | 'pipes' | 'pylon';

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
