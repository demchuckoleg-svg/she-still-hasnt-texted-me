import * as THREE from 'three';
import type { ChassisId, Loadout, ModuleId, WeaponId } from '../../shared/data/parts';
import { makePartMaterial, METAL as M, PartBuilder, type PartMaterial } from './parts';

/** Where a chassis carries things. Models face +Z; +X is the robot's left. */
interface Sockets {
  hip: { x: number; y: number };
  upperY: number;
  weapon: [number, number, number];
  offArm: [number, number, number];
  moduleA: [number, number, number];
  moduleB: [number, number, number];
  gear: [number, number, number];
  chimney: [number, number, number];
  belt: { y: number; r: number };
}

interface ChassisModel {
  sockets: Sockets;
  leg: () => THREE.BufferGeometry;
  torso: () => THREE.BufferGeometry;
}

const CHASSIS_MODELS: Record<ChassisId, ChassisModel> = {
  automaton: {
    sockets: {
      hip: { x: 0.24, y: 0.62 }, upperY: 0.66,
      weapon: [-0.55, 0.42, 0.06], offArm: [0.55, 0.42, 0.06],
      moduleA: [0.5, 0.74, -0.05], moduleB: [0, 0.5, -0.48],
      gear: [0, 0.36, 0.41], chimney: [-0.24, 0.98, -0.3], belt: { y: 0.06, r: 0.36 },
    },
    leg: () => new PartBuilder()
      .ball(0.13, 0, 0, 0, M.steel)
      .cyl(0.09, 0.07, 0.34, 0, -0.18, 0, M.iron)
      .box(0.2, 0.26, 0.22, 0, -0.38, 0, M.brass)
      .box(0.26, 0.12, 0.42, 0, -0.56, 0.06, M.dark)
      .box(0.22, 0.05, 0.12, 0, -0.5, 0.2, M.gold)
      .build(),
    torso: () => new PartBuilder()
      .cyl(0.3, 0.36, 0.16, 0, 0.04, 0, M.iron)
      .cyl(0.44, 0.36, 0.5, 0, 0.36, 0, M.brass, {}, 12)
      .ring(0.42, 0.04, 0, 0.56, 0, M.copper, { rx: Math.PI / 2 })
      .ring(0.38, 0.035, 0, 0.16, 0, M.copper, { rx: Math.PI / 2 })
      .cyl(0.3, 0.44, 0.12, 0, 0.66, 0, M.copper, {}, 12)
      .cyl(0.2, 0.2, 0.05, 0, 0.36, 0.4, M.dark, { rx: Math.PI / 2 }, 12)
      // Head
      .cyl(0.22, 0.25, 0.22, 0, 0.84, 0.03, M.gold, {}, 12)
      .ball(0.22, 0, 0.94, 0.03, M.brass)
      .box(0.34, 0.1, 0.08, 0, 0.88, 0.23, M.dark)
      .box(0.09, 0.07, 0.05, 0.09, 0.88, 0.27, M.cyan, { glow: 1 })
      .box(0.09, 0.07, 0.05, -0.09, 0.88, 0.27, M.cyan, { glow: 1 })
      .box(0.07, 0.12, 0.4, 0, 1.15, 0, M.team, { team: true })
      // Shoulders
      .ball(0.21, 0.5, 0.52, 0, M.team, { team: true })
      .ball(0.21, -0.5, 0.52, 0, M.team, { team: true })
      .cyl(0.09, 0.11, 0.44, -0.24, 0.78, -0.3, M.iron)
      .cyl(0.13, 0.1, 0.08, -0.24, 0.98, -0.3, M.copper)
      .build(),
  },
  scout: {
    sockets: {
      hip: { x: 0.17, y: 0.76 }, upperY: 0.8,
      weapon: [-0.4, 0.3, 0.06], offArm: [0.4, 0.3, 0.06],
      moduleA: [0.38, 0.52, -0.08], moduleB: [0, 0.32, -0.38],
      gear: [0, 0.2, 0.3], chimney: [-0.14, 0.72, -0.24], belt: { y: 0, r: 0.24 },
    },
    leg: () => new PartBuilder()
      .ball(0.1, 0, 0, 0, M.steel)
      .box(0.1, 0.36, 0.12, 0, -0.16, -0.08, M.copper, { rx: 0.5 })
      .ball(0.075, 0, -0.32, -0.16, M.gold)
      .box(0.08, 0.4, 0.08, 0, -0.5, -0.06, M.steel, { rx: -0.5 })
      .box(0.17, 0.08, 0.34, 0, -0.71, 0.08, M.dark)
      .build(),
    torso: () => new PartBuilder()
      .cyl(0.19, 0.24, 0.12, 0, 0, 0, M.iron)
      .cyl(0.33, 0.2, 0.42, 0, 0.24, 0, M.copper, {}, 8)
      .ring(0.31, 0.035, 0, 0.42, 0, M.gold, { rx: Math.PI / 2 })
      .cyl(0.14, 0.14, 0.05, 0, 0.2, 0.28, M.dark, { rx: Math.PI / 2 })
      // One big eye
      .box(0.34, 0.26, 0.34, 0, 0.62, 0.05, M.brass)
      .cyl(0.14, 0.16, 0.1, 0, 0.62, 0.26, M.gold, { rx: Math.PI / 2 }, 12)
      .cyl(0.1, 0.1, 0.06, 0, 0.62, 0.31, M.cyan, { rx: Math.PI / 2, glow: 1 })
      .cyl(0.015, 0.015, 0.36, 0.14, 0.92, -0.05, M.steel, { rz: -0.2 }, 5)
      .ball(0.04, 0.18, 1.1, -0.05, M.ember, { glow: 1 })
      // Swept fins
      .box(0.06, 0.32, 0.36, 0.34, 0.48, -0.12, M.team, { team: true, rx: -0.5, rz: -0.35 })
      .box(0.06, 0.32, 0.36, -0.34, 0.48, -0.12, M.team, { team: true, rx: -0.5, rz: 0.35 })
      .cyl(0.06, 0.07, 0.34, -0.14, 0.56, -0.24, M.iron, { rx: -0.35 })
      .build(),
  },
  boiler: {
    sockets: {
      hip: { x: 0.34, y: 0.46 }, upperY: 0.5,
      weapon: [-0.74, 0.46, 0.08], offArm: [0.74, 0.46, 0.08],
      moduleA: [0.66, 0.86, -0.05], moduleB: [0, 0.62, -0.62],
      gear: [0.3, 0.72, 0.52], chimney: [-0.3, 1.36, -0.32], belt: { y: 0.1, r: 0.56 },
    },
    leg: () => new PartBuilder()
      .cyl(0.17, 0.2, 0.26, 0, -0.1, 0, M.iron)
      .box(0.32, 0.2, 0.46, 0, -0.34, 0.03, M.dark)
      .box(0.34, 0.07, 0.48, 0, -0.27, 0.03, M.copper)
      .build(),
    torso: () => new PartBuilder()
      .cyl(0.42, 0.48, 0.14, 0, 0.02, 0, M.dark, {}, 12)
      .cyl(0.6, 0.5, 0.36, 0, 0.26, 0, M.iron, {}, 14)
      .cyl(0.6, 0.6, 0.34, 0, 0.6, 0, M.iron, {}, 14)
      .cyl(0.34, 0.6, 0.26, 0, 0.9, 0, M.iron, {}, 14)
      .ring(0.6, 0.045, 0, 0.44, 0, M.brass, { rx: Math.PI / 2 })
      .ring(0.6, 0.045, 0, 0.78, 0, M.brass, { rx: Math.PI / 2 })
      // Furnace door
      .box(0.52, 0.34, 0.1, 0, 0.32, 0.54, M.dark)
      .box(0.44, 0.24, 0.08, 0, 0.32, 0.57, M.ember, { glow: 0.9 })
      .box(0.05, 0.28, 0.1, -0.12, 0.32, 0.59, M.iron)
      .box(0.05, 0.28, 0.1, 0.02, 0.32, 0.59, M.iron)
      .box(0.05, 0.28, 0.1, 0.16, 0.32, 0.59, M.iron)
      // Low head
      .cyl(0.26, 0.32, 0.18, 0, 1.08, 0.1, M.brass, {}, 12)
      .box(0.36, 0.07, 0.08, 0, 1.08, 0.37, M.ember, { glow: 1 })
      .cyl(0.12, 0.26, 0.08, 0, 1.2, 0.1, M.gold)
      .box(0.3, 0.24, 0.46, 0.68, 0.72, 0, M.team, { team: true, rz: -0.25 })
      .box(0.3, 0.24, 0.46, -0.68, 0.72, 0, M.team, { team: true, rz: 0.25 })
      .cyl(0.12, 0.14, 0.56, -0.3, 1.06, -0.32, M.dark)
      .cyl(0.17, 0.13, 0.1, -0.3, 1.36, -0.32, M.copper)
      .cyl(0.09, 0.11, 0.36, 0.3, 1.0, -0.36, M.dark)
      .cyl(0.13, 0.1, 0.08, 0.3, 1.2, -0.36, M.copper)
      .build(),
  },
};

const OFF_ARM = () => new PartBuilder()
  .cyl(0.08, 0.08, 0.3, 0, -0.12, 0.06, M.iron, { rx: -0.4 })
  .box(0.18, 0.18, 0.28, 0, -0.26, 0.2, M.brass)
  .box(0.05, 0.12, 0.2, 0.07, -0.27, 0.42, M.steel)
  .box(0.05, 0.12, 0.2, -0.07, -0.27, 0.42, M.steel)
  .build();

const WEAPON_MODELS: Record<WeaponId, () => THREE.BufferGeometry> = {
  // Fat drum with three brass barrels
  rivet: () => new PartBuilder()
    .cyl(0.09, 0.09, 0.24, 0, -0.06, 0, M.iron)
    .cyl(0.19, 0.19, 0.34, 0, -0.16, 0.14, M.copper, { rx: Math.PI / 2 }, 12)
    .ring(0.19, 0.03, 0, -0.16, 0.3, M.gold)
    .cyl(0.055, 0.055, 0.42, 0, -0.08, 0.5, M.steel, { rx: Math.PI / 2 })
    .cyl(0.055, 0.055, 0.42, 0.08, -0.21, 0.5, M.steel, { rx: Math.PI / 2 })
    .cyl(0.055, 0.055, 0.42, -0.08, -0.21, 0.5, M.steel, { rx: Math.PI / 2 })
    .cyl(0.17, 0.17, 0.07, 0, -0.16, 0.68, M.brass, { rx: Math.PI / 2 }, 12)
    .box(0.12, 0.2, 0.2, 0, 0.06, 0.1, M.dark)
    .box(0.06, 0.1, 0.14, 0, 0.08, 0.16, M.ember, { glow: 0.8 })
    .build(),
  // Tesla coil: stacked rings with a glowing tip
  arc: () => new PartBuilder()
    .cyl(0.12, 0.16, 0.3, 0, -0.14, 0.1, M.dark, { rx: Math.PI / 2 }, 12)
    .cyl(0.05, 0.07, 0.6, 0, -0.14, 0.46, M.copper, { rx: Math.PI / 2 })
    .ring(0.17, 0.035, 0, -0.14, 0.3, M.gold)
    .ring(0.14, 0.035, 0, -0.14, 0.45, M.gold)
    .ring(0.11, 0.035, 0, -0.14, 0.6, M.gold)
    .ball(0.13, 0, -0.14, 0.82, M.cyan, { glow: 1 })
    .build(),
  // Flat circular saw on a fork, so the blade shows from above
  saw: () => new PartBuilder()
    .box(0.18, 0.2, 0.36, 0, -0.14, 0.12, M.iron)
    .box(0.05, 0.08, 0.42, 0.1, -0.14, 0.42, M.brass)
    .box(0.05, 0.08, 0.42, -0.1, -0.14, 0.42, M.brass)
    .gear(0.4, 12, 0.07, 0, -0.08, 0.7, M.steel, { rx: Math.PI / 2 })
    .cyl(0.13, 0.13, 0.14, 0, -0.06, 0.7, M.violet, { glow: 0.9 })
    .build(),
};

const MODULE_MODELS: Record<ModuleId, () => THREE.BufferGeometry> = {
  shield: () => new PartBuilder()
    .cyl(0.06, 0.06, 0.12, 0, 0, 0, M.iron)
    .cyl(0.24, 0.24, 0.06, 0.06, 0.1, 0.06, M.gold, { rz: Math.PI / 2 - 0.35 }, 8)
    .cyl(0.15, 0.15, 0.08, 0.09, 0.11, 0.06, M.cyan, { rz: Math.PI / 2 - 0.35, glow: 0.8 }, 8)
    .build(),
  turret: () => new PartBuilder()
    .cyl(0.11, 0.14, 0.12, 0, 0.02, 0, M.dark)
    .box(0.2, 0.16, 0.24, 0, 0.16, 0, M.copper)
    .cyl(0.035, 0.035, 0.34, 0.05, 0.18, 0.24, M.steel, { rx: Math.PI / 2 }, 6)
    .cyl(0.035, 0.035, 0.34, -0.05, 0.18, 0.24, M.steel, { rx: Math.PI / 2 }, 6)
    .box(0.1, 0.05, 0.06, 0, 0.27, 0.06, M.ember, { glow: 1 })
    .build(),
  hook: () => new PartBuilder()
    .cyl(0.17, 0.17, 0.22, 0, 0, 0, M.leather, { rz: Math.PI / 2 }, 12)
    .cyl(0.21, 0.21, 0.04, 0.13, 0, 0, M.brass, { rz: Math.PI / 2 }, 12)
    .cyl(0.21, 0.21, 0.04, -0.13, 0, 0, M.brass, { rz: Math.PI / 2 }, 12)
    .cyl(0, 0.09, 0.26, 0, 0.26, 0, M.steel, {}, 6)
    .build(),
  tesla: () => new PartBuilder()
    .box(0.32, 0.36, 0.18, 0, 0, 0, M.iron)
    .cyl(0.05, 0.06, 0.4, 0.1, 0.3, 0, M.copper)
    .cyl(0.05, 0.06, 0.4, -0.1, 0.3, 0, M.copper)
    .ball(0.09, 0.1, 0.54, 0, M.violet, { glow: 1 })
    .ball(0.09, -0.1, 0.54, 0, M.violet, { glow: 1 })
    .build(),
};

const GEAR = () => new PartBuilder()
  .gear(0.17, 8, 0.05, 0, 0, 0, M.gold)
  .cyl(0.055, 0.055, 0.08, 0, 0, 0, M.cyan, { rx: Math.PI / 2, glow: 1 }, 8)
  .build();

const BELT_COG = () => new PartBuilder().gear(0.13, 7, 0.05, 0, 0, 0, M.copper).build();

const cache = new Map<string, THREE.BufferGeometry>();

function geo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = make()));
  return g;
}

/** A robot assembled from its loadout. Everything it wears is a separate node on a socket. */
export class RobotModel {
  readonly root = new THREE.Group();
  /** World position smoke should come from, refreshed by `animate`. */
  readonly chimney = new THREE.Vector3();
  private readonly look: PartMaterial;
  private readonly upper = new THREE.Group();
  private readonly lower = new THREE.Group();
  private readonly legs: THREE.Mesh[] = [];
  private readonly weapon: THREE.Mesh;
  private readonly weaponZ: number;
  private readonly gears: THREE.Mesh[] = [];
  private readonly sockets: Sockets;
  private readonly ringMaterial = new THREE.MeshBasicMaterial();
  private walk = 0;
  private recoil = 0;

  constructor(readonly loadout: Loadout, color: number) {
    this.look = makePartMaterial(color);
    const model = CHASSIS_MODELS[loadout.chassis];
    const s = (this.sockets = model.sockets);
    const c = loadout.chassis;

    for (const side of [1, -1]) {
      const leg = this.mesh(geo(`leg:${c}`, model.leg), this.lower);
      leg.position.set(s.hip.x * side, s.hip.y, 0);
      this.legs.push(leg);
    }
    this.upper.position.y = s.upperY;
    this.mesh(geo(`torso:${c}`, model.torso), this.upper);
    this.mesh(geo('offArm', OFF_ARM), this.upper).position.set(...s.offArm);
    this.weapon = this.mesh(geo(`weapon:${loadout.weapon}`, WEAPON_MODELS[loadout.weapon]), this.upper);
    this.weapon.position.set(...s.weapon);
    this.weaponZ = s.weapon[2];
    if (loadout.moduleA) {
      this.mesh(geo(`module:${loadout.moduleA}`, MODULE_MODELS[loadout.moduleA]), this.upper).position.set(...s.moduleA);
    }
    if (loadout.moduleB) {
      this.mesh(geo(`module:${loadout.moduleB}`, MODULE_MODELS[loadout.moduleB]), this.upper).position.set(...s.moduleB);
    }
    const core = this.mesh(geo('gear', GEAR), this.upper);
    core.position.set(...s.gear);
    this.gears.push(core);
    // Passive cogs hang around the belt, starting at the sides.
    for (let i = 0; i < Math.min(loadout.cogs, 6); i++) {
      const a = [0.9, -0.9, 1.6, -1.6, 2.4, -2.4][i];
      const cog = this.mesh(geo('belt', BELT_COG), this.upper);
      cog.position.set(Math.sin(a) * s.belt.r, s.belt.y, Math.cos(a) * s.belt.r);
      cog.rotation.y = a;
      this.gears.push(cog);
    }
    this.root.add(this.lower, this.upper);
    // Ring on the ground in the player's colour, so you never lose a robot in a crowd.
    const ring = new THREE.Mesh(geo('ring', () => new THREE.RingGeometry(0.74, 0.9, 28)), this.ringMaterial);
    this.ringMaterial.color.set(color).multiplyScalar(1.3);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    this.root.add(ring);
  }

  private mesh(g: THREE.BufferGeometry, parent: THREE.Object3D): THREE.Mesh {
    const m = new THREE.Mesh(g, this.look.material);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  kick(): void {
    this.recoil = 1;
  }

  flash(): void {
    this.look.flash.value = 1;
  }

  /** `aim` and movement are in sim space (x right, y down the screen). */
  animate(dt: number, time: number, aim: number, vx: number, vy: number): void {
    const speed = Math.hypot(vx, vy);
    this.upper.rotation.y = Math.PI / 2 - aim;
    if (speed > 0.4) {
      let face = Math.PI / 2 - Math.atan2(vy, vx);
      // Walk backwards instead of twisting the hips past the torso.
      let diff = Math.atan2(Math.sin(face - this.upper.rotation.y), Math.cos(face - this.upper.rotation.y));
      let dir = 1;
      if (Math.abs(diff) > Math.PI * 0.6) {
        face += Math.PI;
        dir = -1;
      }
      diff = Math.atan2(Math.sin(face - this.lower.rotation.y), Math.cos(face - this.lower.rotation.y));
      this.lower.rotation.y += diff * (1 - Math.exp(-14 * dt));
      this.walk += dt * speed * 2.1 * dir;
    }
    const stride = Math.min(1, speed / 4);
    const swing = Math.sin(this.walk) * 0.65 * stride;
    this.legs[0].rotation.x = swing;
    this.legs[1].rotation.x = -swing;
    const bob = Math.abs(Math.cos(this.walk)) * 0.07 * stride + Math.sin(time * 2.4) * 0.012;
    this.upper.position.y = this.sockets.upperY + bob;
    this.upper.rotation.x = 0;

    this.recoil = Math.max(0, this.recoil - dt * 6);
    this.weapon.position.z = this.weaponZ - this.recoil * 0.22;
    this.weapon.rotation.x = -this.recoil * 0.25;
    this.gears.forEach((g, i) => (g.rotation.z += dt * (1.2 + speed * 0.5) * (i % 2 ? -1 : 1)));
    this.look.flash.value = Math.max(0, this.look.flash.value - dt * 7);

    this.root.updateMatrixWorld();
    this.chimney.set(...this.sockets.chimney).applyMatrix4(this.upper.matrixWorld);
  }

  /** Leaves shared part geometry alone; only this robot's material is freed. */
  dispose(): void {
    this.root.removeFromParent();
    this.look.material.dispose();
    this.ringMaterial.dispose();
  }
}
