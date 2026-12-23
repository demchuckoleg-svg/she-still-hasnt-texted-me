import * as THREE from 'three';
import type { ArenaMap, Block, StationKind } from '../../shared/data/maps';
import { makePartMaterial, METAL, PartBuilder } from './parts';

/** Scenery wears duller metals than robots do, so bright brass always means a player. */
const M = { ...METAL, brass: 0x7c6a4c, gold: 0x948158, copper: 0x74503f, leather: 0x46301f, rust: 0x54382c, steel: 0x747986 };

const PX = 16;

function rand(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** Paints the whole floor once: iron plates, grates, brass trim and glowing aether channels. */
function paintFloor(map: ArenaMap): { color: THREE.Texture; glow: THREE.Texture } {
  const make = () => {
    const c = document.createElement('canvas');
    c.width = map.width * PX;
    c.height = map.height * PX;
    return c;
  };
  const colorCanvas = make();
  const glowCanvas = make();
  const g = colorCanvas.getContext('2d')!;
  const e = glowCanvas.getContext('2d')!;
  const r = rand(77);
  e.fillStyle = '#000';
  e.fillRect(0, 0, glowCanvas.width, glowCanvas.height);

  const plates = ['#3d454f', '#38404a', '#434b55', '#3a434b'];
  for (let y = 0; y < map.height; y += 2) {
    for (let x = 0; x < map.width; x += 2) {
      const px = x * PX;
      const py = y * PX;
      const s = PX * 2;
      g.fillStyle = plates[Math.floor(r() * plates.length)];
      g.fillRect(px, py, s, s);
      const roll = r();
      if (roll < 0.12) {
        // Grate with a warm furnace glow underneath
        g.fillStyle = '#15161a';
        g.fillRect(px + 3, py + 3, s - 6, s - 6);
        e.fillStyle = '#3a1406';
        e.fillRect(px + 4, py + 4, s - 8, s - 8);
        for (let i = 4; i < s - 4; i += 4) {
          g.fillStyle = '#5d646c';
          g.fillRect(px + 3, py + i, s - 6, 2);
          e.fillStyle = '#000';
          e.fillRect(px + 3, py + i, s - 6, 2);
        }
      } else if (roll < 0.4) {
        // Tread pattern
        g.fillStyle = 'rgba(255,240,220,0.09)';
        for (let ty = 4; ty < s - 3; ty += 5) {
          for (let tx = 4 + ((ty / 5) % 2 | 0) * 3; tx < s - 4; tx += 6) g.fillRect(px + tx, py + ty, 3, 1);
        }
      }
      for (let i = 0; i < 9; i++) {
        g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.16)' : 'rgba(170,110,70,0.1)';
        g.fillRect(px + r() * s, py + r() * s, 1 + r() * 6, 1 + r() * 2);
      }
      g.fillStyle = '#20252c';
      g.fillRect(px, py, s, 1);
      g.fillRect(px, py, 1, s);
      g.fillStyle = 'rgba(255,235,210,0.14)';
      g.fillRect(px + 1, py + 1, s - 1, 1);
      g.fillStyle = '#8a8f96';
      for (const [bx, by] of [[3, 3], [s - 4, 3], [3, s - 4], [s - 4, s - 4]]) g.fillRect(px + bx, py + by, 1, 1);
    }
  }

  // Centre dais: brass rings around a rune circle.
  const cx = (map.width / 2) * PX;
  const cy = (map.height / 2) * PX;
  const ring = (ctx: CanvasRenderingContext2D, rad: number, w: number, style: string) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();
  };
  g.fillStyle = '#2e353f';
  g.beginPath();
  g.arc(cx, cy, 50, 0, Math.PI * 2);
  g.fill();
  // Clear any grate glow that would shine through the dais.
  e.fillStyle = '#000';
  e.beginPath();
  e.arc(cx, cy, 52, 0, Math.PI * 2);
  e.fill();
  ring(g, 50, 4, '#a8762e');
  ring(g, 34, 2, '#7d5526');
  ring(e, 42, 2, '#1c8fa0');
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.fillStyle = '#d8a348';
    g.fillRect(cx + Math.cos(a) * 50 - 2, cy + Math.sin(a) * 50 - 2, 4, 4);
    e.fillStyle = '#2cc4d8';
    e.fillRect(cx + Math.cos(a) * 28 - 1, cy + Math.sin(a) * 28 - 3, 3, 6);
  }
  // Aether channels running out to the side walls.
  const channel = (x: number, y: number, w: number, h: number) => {
    g.fillStyle = '#7d5526';
    g.fillRect(x - 2, y - 2, w + 4, h + 4);
    e.fillStyle = '#167f92';
    e.fillRect(x, y, w, h);
    e.fillStyle = '#35cfe2';
    if (w > h) e.fillRect(x, y + 1, w, 1);
    else e.fillRect(x + 1, y, 1, h);
  };
  channel(0, cy - 1, cx - 54, 3);
  channel(cx + 54, cy - 1, cx - 54, 3);
  channel(cx - 1, 0, 3, cy - 54);
  channel(cx - 1, cy + 54, 3, cy - 54);

  const tex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { color: tex(colorCanvas), glow: tex(glowCanvas) };
}

function buildBlock(b: PartBuilder, blk: Block): void {
  const cx = blk.x + blk.w / 2;
  const cz = blk.y + blk.h / 2;
  switch (blk.kind) {
    case 'crate':
      for (let i = 0; i < blk.w; i++) {
        for (let j = 0; j < blk.h; j++) {
          const x = blk.x + i + 0.5;
          const z = blk.y + j + 0.5;
          const h = (i + j + blk.x) % 3 === 0 ? 1.3 : 0.95;
          b.box(0.94, h, 0.94, x, h / 2, z, M.leather);
          b.box(1, 0.1, 1, x, 0.08, z, M.brass);
          // Plank lid inside a metal rim, with a cross brace on the front.
          for (const p of [-0.27, 0, 0.27]) b.box(0.25, 0.06, 0.78, x + p, h + 0.01, z, p ? 0x59412f : 0x4c3626);
          for (const s of [-0.45, 0.45]) {
            b.box(0.1, 0.12, 1, x + s, h, z, M.brass);
            b.box(1, 0.12, 0.1, x, h, z + s, M.brass);
            b.box(0.1, h, 0.1, x + s, h / 2, z + 0.45, M.brass);
          }
          b.box(0.08, h * 1.05, 0.06, x, h / 2, z + 0.48, M.iron, { rz: 0.72 });
        }
      }
      break;
    case 'boiler':
      b.cyl(0.98, 0.98, 0.24, cx, 0.12, cz, M.dark, {}, 16);
      b.cyl(0.88, 0.88, 1.5, cx, 0.9, cz, M.copper, {}, 16);
      b.ball(0.87, cx, 1.62, cz, M.copper);
      b.ring(0.9, 0.06, cx, 0.6, cz, M.gold, { rx: Math.PI / 2 });
      b.ring(0.9, 0.06, cx, 1.45, cz, M.gold, { rx: Math.PI / 2 });
      b.cyl(0.18, 0.18, 0.6, cx, 2.6, cz, M.dark);
      b.cyl(0.26, 0.2, 0.12, cx, 2.9, cz, M.brass);
      b.cyl(0.3, 0.3, 0.1, cx, 1.02, cz + 0.88, M.dark, { rx: Math.PI / 2 }, 12);
      b.cyl(0.2, 0.2, 0.12, cx, 1.02, cz + 0.89, M.ember, { rx: Math.PI / 2, glow: 0.9 }, 12);
      break;
    case 'pipes':
      b.box(blk.w, 0.3, 0.9, cx, 0.15, cz, M.dark);
      b.cyl(0.24, 0.24, blk.w, cx, 0.52, cz + 0.18, M.copper, { rz: Math.PI / 2 }, 10);
      b.cyl(0.2, 0.2, blk.w, cx, 0.86, cz - 0.14, M.steel, { rz: Math.PI / 2 }, 10);
      for (let i = 0; i <= blk.w; i += 1.5) {
        const x = Math.min(blk.x + blk.w - 0.08, Math.max(blk.x + 0.08, blk.x + i));
        b.cyl(0.31, 0.31, 0.14, x, 0.52, cz + 0.18, M.gold, { rz: Math.PI / 2 }, 10);
        b.cyl(0.26, 0.26, 0.14, x, 0.86, cz - 0.14, M.brass, { rz: Math.PI / 2 }, 10);
      }
      b.ring(0.24, 0.05, cx, 1.24, cz - 0.1, M.red);
      b.cyl(0.05, 0.05, 0.3, cx, 1.1, cz - 0.14, M.iron, {}, 6);
      break;
    case 'pylon':
      b.box(0.96, 0.4, blk.h - 0.04, cx, 0.2, cz, M.iron);
      b.box(1, 0.1, blk.h, cx, 0.42, cz, M.brass);
      for (const z of [cz - 0.5, cz + 0.5]) {
        b.cyl(0.14, 0.3, 1.0, cx, 0.92, z, M.dark, {}, 8);
        b.ring(0.24, 0.05, cx, 0.8, z, M.gold, { rx: Math.PI / 2 });
        b.ring(0.19, 0.05, cx, 1.08, z, M.gold, { rx: Math.PI / 2 });
        b.ball(0.21, cx, 1.55, z, M.cyan, { glow: 1 });
      }
      break;
  }
}

/** Market stall: counter, posts and a striped awning in the colour of what it sells. */
function buildStall(b: PartBuilder, blk: Block, color: number): void {
  const cx = blk.x + blk.w / 2;
  const cz = blk.y + blk.h / 2;
  b.box(blk.w, 0.8, 0.8, cx, 0.4, cz, M.leather);
  b.box(blk.w + 0.1, 0.1, 0.95, cx, 0.84, cz, METAL.brass);
  for (const x of [blk.x + 0.1, blk.x + blk.w - 0.1]) b.cyl(0.07, 0.07, 2.1, x, 1.05, cz - 0.35, METAL.brass);
  for (let i = 0; i < blk.w * 2; i++) {
    b.box(0.5, 0.08, 1.2, blk.x + 0.25 + i * 0.5, 2.1, cz - 0.05, i % 2 ? 0xe9dcc6 : color, { rx: 0.35 });
  }
  b.ball(0.16, cx - blk.w * 0.3, 1.02, cz, color, { glow: 0.7 });
  b.gear(0.24, 8, 0.08, cx + blk.w * 0.05, 1.1, cz, METAL.gold);
  b.cyl(0.1, 0.13, 0.3, cx + blk.w * 0.33, 1.02, cz, METAL.copper);
}

export const STATION_COLOR: Record<StationKind, number> = { parts: 0xffb03a, forge: 0x5dff8a, bookie: 0xc06bff, gate: 0x4ff2ff };

function buildWalls(b: PartBuilder, map: ArenaMap): void {
  const { width: w, height: h } = map;
  // Back wall is tall and detailed; the front one stays low so it never hides the fight.
  b.box(w + 3, 2.6, 1, w / 2, 1.3, -0.5, 0x3a3c48);
  b.box(w + 3, 0.24, 1.16, w / 2, 2.68, -0.5, M.brass);
  b.box(w, 0.3, 0.16, w / 2, 0.15, 0.02, M.dark);
  b.cyl(0.17, 0.17, w, w / 2, 1.95, 0.12, M.copper, { rz: Math.PI / 2 });
  b.cyl(0.11, 0.11, w, w / 2, 1.55, 0.1, M.steel, { rz: Math.PI / 2 });
  for (let x = 1; x < w; x += 4) {
    b.box(0.5, 2.7, 0.3, x, 1.35, 0.06, M.iron);
    b.box(0.6, 0.2, 0.42, x, 2.5, 0.08, M.gold);
    if (x + 2 < w) {
      const lit = ((x - 1) / 4) % 2 === 0;
      if (lit) b.box(0.9, 0.62, 0.12, x + 2, 0.86, 0.02, M.ember, { glow: 0.55 });
      else b.gear(0.52, 10, 0.12, x + 2, 0.9, 0.08, M.brass);
      if (lit) b.box(0.08, 0.7, 0.16, x + 2, 0.86, 0.04, M.dark);
    }
  }
  for (const [x, inner] of [[-0.5, 0.06], [w + 0.5, w - 0.06]]) {
    b.box(1, 1.5, h + 2, x, 0.75, h / 2, 0x3a3c48);
    b.box(0.16, 0.2, h + 2, inner, 1.56, h / 2, M.brass);
    for (let z = 2; z < h; z += 4) {
      b.box(0.24, 1.6, 0.4, inner, 0.8, z, M.iron);
      b.box(1, 0.16, 0.5, x, 1.54, z, M.copper);
    }
  }
  b.box(w + 3, 0.5, 1, w / 2, 0.25, h + 0.5, 0x3a3c48);
  b.box(w + 3, 0.16, 0.18, w / 2, 0.52, h + 0.06, M.brass);
  for (let x = 1; x < w; x += 4) b.box(0.5, 0.16, 1, x, 0.5, h + 0.5, M.copper);
}

/** Static scenery and lighting for one map. */
export class ArenaScene {
  readonly scene = new THREE.Scene();
  /** Steam vents on the scenery, for ambient puffs. */
  readonly vents: THREE.Vector3[] = [];
  private readonly sun: THREE.DirectionalLight;
  private readonly flicker: THREE.PointLight[] = [];
  private readonly glowMaterial: THREE.MeshPhongMaterial;

  constructor(readonly map: ArenaMap) {
    this.scene.background = new THREE.Color(0x0d090b);
    this.scene.add(new THREE.HemisphereLight(0xaec4ff, 0x6b3a22, 1.25));
    this.sun = new THREE.DirectionalLight(0xffdcae, 2.7);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.002;
    this.sun.shadow.normalBias = 0.03;
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -15;
    cam.right = cam.top = 15;
    cam.far = 60;
    this.scene.add(this.sun, this.sun.target);

    const tex = paintFloor(map);
    this.glowMaterial = new THREE.MeshPhongMaterial({
      map: tex.color, emissiveMap: tex.glow, emissive: 0xffffff, color: 0xb9bbc4, specular: 0x1c1a1a, shininess: 18,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(map.width, map.height), this.glowMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(map.width / 2, 0, map.height / 2);
    floor.receiveShadow = true;
    this.scene.add(floor);

    const builder = new PartBuilder();
    let stall = 0;
    for (const blk of map.blocks) {
      if (blk.kind === 'stall') buildStall(builder, blk, STATION_COLOR[map.stations![stall++].kind]);
      buildBlock(builder, blk);
      if (blk.kind === 'boiler') this.vents.push(new THREE.Vector3(blk.x + 1, 3, blk.y + 1));
      if (blk.kind === 'pylon') {
        const light = new THREE.PointLight(0x46e8ff, 9, 5.5, 1.6);
        light.position.set(blk.x + 0.5, 1.7, blk.y + blk.h / 2);
        this.flicker.push(light);
        this.scene.add(light);
      }
    }
    for (const s of map.stations ?? []) {
      const pad = new THREE.MeshBasicMaterial({ color: new THREE.Color(STATION_COLOR[s.kind]).multiplyScalar(1.1) });
      for (const [inner, outer] of [[s.radius - 0.14, s.radius], [s.radius - 0.42, s.radius - 0.34]]) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 40), pad);
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(s.x, 0.04, s.y);
        this.scene.add(ring);
      }
    }
    buildWalls(builder, map);
    const metal = makePartMaterial().material;
    metal.color.set(0xc8c8d0);
    const scenery = new THREE.Mesh(builder.build(), metal);
    scenery.castShadow = true;
    scenery.receiveShadow = true;
    this.scene.add(scenery);
  }

  /** Keeps the shadow area centred on what the camera sees. */
  update(time: number, fx: number, fz: number): void {
    const x = Math.round(fx);
    const z = Math.round(fz);
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x - 9, 22, z - 5);
    this.glowMaterial.emissiveIntensity = 0.95 + Math.sin(time * 1.7) * 0.2;
    this.flicker.forEach((l, i) => (l.intensity = 8 + Math.sin(time * 9 + i * 2) * 1.2 + Math.sin(time * 23 + i) * 0.8));
  }
}
