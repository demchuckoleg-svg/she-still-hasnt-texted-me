import * as THREE from 'three';
import type { CogId } from '../../shared/data/parts';
import type { Offer } from '../../shared/sim/draft';
import { makePartMaterial, METAL, PartBuilder } from './parts';
import { partGeometry } from './robotModel';

const SIZE = 100;

/** What a piece of gear is for, as the colour of its core. */
const GEAR_COLOR: Record<'damage' | 'body' | 'ability' | 'money', number> = { damage: 0xff6a3a, body: 0x5dff8a, ability: 0xb06bff, money: 0xffd04a };
const GEAR_ROLE: Record<CogId, keyof typeof GEAR_COLOR> = {
  loader: 'damage', heavy: 'damage', pressure: 'damage', drum: 'damage', rage: 'damage', crit: 'damage', igniter: 'damage', chiller: 'damage',
  splitter: 'damage', opener: 'damage', finisher: 'damage', popper: 'damage', bore: 'damage', ricochet: 'damage', arcs: 'damage',
  plating: 'body', grease: 'body', siphon: 'body', barbs: 'body', nanites: 'body', eater: 'body', dampers: 'body', kickstart: 'body', wind: 'body',
  capacitor: 'ability', amplifier: 'ability', longfuse: 'ability', scavenger: 'money', investor: 'money', bargain: 'money',
};

let studio: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.OrthographicCamera } | null = null;
const cache = new Map<string, string>();

function setUp() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true });
  renderer.setSize(SIZE, SIZE, false);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff0dd, 0x4a3a4a, 2.6));
  const sun = new THREE.DirectionalLight(0xffe2b8, 3.4);
  sun.position.set(-2, 4, 3);
  scene.add(sun);
  return { renderer, scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10) };
}

function gear(color: number): THREE.BufferGeometry {
  return new PartBuilder()
    .gear(0.42, 9, 0.12, 0, 0, 0, METAL.gold)
    .ring(0.2, 0.05, 0, 0, 0.07, METAL.copper)
    .ball(0.16, 0, 0, 0.05, color, { glow: 1 })
    .build();
}

/** A picture of the real model, drawn once per part. Empty if the device refuses a second 3D view. */
export function partIcon(o: Pick<Offer, 'kind' | 'id'>): string {
  const key = o.kind === 'cog' ? `cog:${GEAR_ROLE[o.id as CogId]}` : `${o.kind}:${o.id}`;
  let url = cache.get(key);
  if (url !== undefined) return url;
  try {
    studio ??= setUp();
    const { renderer, scene, camera } = studio;
    const { material } = makePartMaterial();
    const shape = o.kind === 'cog' ? gear(GEAR_COLOR[GEAR_ROLE[o.id as CogId]]) : partGeometry(o as Parameters<typeof partGeometry>[0]);
    const mesh = new THREE.Mesh(shape, material);
    shape.computeBoundingSphere();
    const { center, radius } = shape.boundingSphere!;
    const view = radius * 0.98;
    Object.assign(camera, { left: -view, right: view, top: view, bottom: -view });
    camera.updateProjectionMatrix();
    const turn = o.kind === 'cog' ? new THREE.Vector3(0.35, 0.3, 1) : o.kind === 'weapon' ? new THREE.Vector3(1, 0.8, 0.55) : new THREE.Vector3(0.5, 0.55, 1);
    camera.position.copy(center).addScaledVector(turn.normalize(), 4);
    camera.lookAt(center);
    scene.add(mesh);
    renderer.render(scene, camera);
    url = renderer.domElement.toDataURL();
    scene.remove(mesh);
    material.dispose();
    if (o.kind === 'cog') shape.dispose();
  } catch {
    url = '';
  }
  cache.set(key, url);
  return url;
}
