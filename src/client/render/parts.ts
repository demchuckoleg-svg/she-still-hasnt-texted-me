import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const METAL = {
  brass: 0xc09a55,
  gold: 0xe8c878,
  copper: 0xa8603f,
  iron: 0x5c5a66,
  steel: 0x9aa0ae,
  dark: 0x2b2730,
  rust: 0x6b4434,
  leather: 0x5a3524,
  cyan: 0x4ff2ff,
  violet: 0xb06bff,
  ember: 0xff8a2b,
  red: 0xff4a35,
  team: 0xffffff,
} as const;

export interface PartOpts {
  /** 0 = lit metal, 1 = bright magic glow. */
  glow?: number;
  /** Takes the player's colour. */
  team?: boolean;
  rx?: number;
  ry?: number;
  rz?: number;
}

/** Collects primitive shapes and merges them into one mesh, so a whole body part is a single draw call. */
export class PartBuilder {
  private readonly pieces: THREE.BufferGeometry[] = [];

  private add(geo: THREE.BufferGeometry, x: number, y: number, z: number, color: number, o: PartOpts = {}): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)),
        new THREE.Vector3(1, 1, 1),
      ),
    );
    const n = g.getAttribute('position').count;
    const c = new THREE.Color(color);
    const colors = new Float32Array(n * 3);
    const fx = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      colors.set([c.r, c.g, c.b], i * 3);
      fx.set([o.glow ?? 0, o.team ? 1 : 0], i * 2);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('fx', new THREE.BufferAttribute(fx, 2));
    this.pieces.push(g);
    return this;
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, o?: PartOpts): this {
    return this.add(new THREE.BoxGeometry(w, h, d), x, y, z, color, o);
  }

  /** Upright cylinder; tilt it with rx / rz. */
  cyl(rTop: number, rBottom: number, h: number, x: number, y: number, z: number, color: number, o?: PartOpts, seg = 10): this {
    return this.add(new THREE.CylinderGeometry(rTop, rBottom, h, seg), x, y, z, color, o);
  }

  ball(r: number, x: number, y: number, z: number, color: number, o?: PartOpts): this {
    return this.add(new THREE.SphereGeometry(r, 12, 8), x, y, z, color, o);
  }

  ring(r: number, tube: number, x: number, y: number, z: number, color: number, o?: PartOpts): this {
    return this.add(new THREE.TorusGeometry(r, tube, 6, 14), x, y, z, color, o);
  }

  /** Toothed cog lying in the XY plane, facing Z. */
  gear(r: number, teeth: number, thick: number, x: number, y: number, z: number, color: number, o?: PartOpts): this {
    const shape = new THREE.Shape();
    const steps = teeth * 4;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const rr = i % 4 < 2 ? r : r * 0.76;
      if (i === 0) shape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else shape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    const hole = new THREE.Path();
    hole.absarc(0, 0, r * 0.3, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 6 });
    geo.translate(0, 0, -thick / 2);
    return this.add(geo, x, y, z, color, o);
  }

  build(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.pieces);
    if (!merged) throw new Error('Part pieces could not be merged');
    return merged;
  }
}

/** Small tiling plate texture: rivets, seams and scratches that multiply over the part colour. */
function makePlateTexture(): THREE.Texture {
  const s = 32;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#e6e6e6';
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 150; i++) {
    const v = 190 + Math.random() * 65;
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(Math.floor(Math.random() * s), Math.floor(Math.random() * s), 1 + Math.floor(Math.random() * 3), 1);
  }
  g.fillStyle = '#8d8d8d';
  g.fillRect(0, 0, s, 1);
  g.fillRect(0, 0, 1, s);
  g.fillStyle = '#ffffff';
  g.fillRect(1, 1, s - 1, 1);
  g.fillRect(1, 1, 1, s - 1);
  for (const [x, y] of [[4, 4], [27, 4], [4, 27], [27, 27]]) {
    g.fillStyle = '#ffffff';
    g.fillRect(x, y, 2, 2);
    g.fillStyle = '#707070';
    g.fillRect(x + 1, y + 1, 2, 1);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let plate: THREE.Texture | null = null;

export interface PartMaterial {
  material: THREE.MeshPhongMaterial;
  flash: { value: number };
}

/** Bots share the outline seat after the eight players, in a hot orange no player wears. */
export const BOT_MARK = 8;
export const BOT_OUTLINE = 0xff7a26;

export interface MaterialOpts {
  teamColor?: number;
  /** Player seat. Marked pixels get that player's outline and a rim light; scenery and bots don't. */
  slot?: number;
}

/** One per character, so each can flash and wear its own colour. All of them share one GPU program. */
export function makePartMaterial({ teamColor = 0xffffff, slot = -1 }: MaterialOpts = {}): PartMaterial {
  plate ??= makePlateTexture();
  const material = new THREE.MeshPhongMaterial({
    map: plate,
    vertexColors: true,
    specular: 0x665a4c,
    shininess: 26,
  });
  const flash = { value: 0 };
  const team = { value: new THREE.Color(teamColor) };
  // Opaque materials skip blending, so alpha is free to carry the seat to the outline pass.
  const mark = { value: 1 - (slot + 1) / 16 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFlash = flash;
    shader.uniforms.uTeam = team;
    shader.uniforms.uMark = mark;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 fx;\nvarying vec2 vFx;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFx = fx;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uFlash;\nuniform vec3 uTeam;\nuniform float uMark;\nvarying vec2 vFx;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(1.0), uTeam, vFx.y);')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vColor.rgb * vFx.x * 2.2;
        totalEmissiveRadiance += diffuseColor.rgb * vFx.y * 0.45;
        if (uMark < 0.99) {
          float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.2);
          totalEmissiveRadiance += (uTeam * 0.7 + 0.3) * rim * 0.75 + diffuseColor.rgb * 0.1;
        }
        totalEmissiveRadiance += vec3(1.0, 0.9, 0.75) * uFlash;`,
      )
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = uMark;');
  };
  material.customProgramCacheKey = () => 'cogfall-part';
  return { material, flash };
}
