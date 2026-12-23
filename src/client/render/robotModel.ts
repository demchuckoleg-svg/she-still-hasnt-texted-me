import * as THREE from 'three';
import { cogCount, type ChassisId, type Loadout, type ModuleId, type WeaponId } from '../../shared/data/parts';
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
      .box(0.1, 0.16, 0.48, 0, 1.17, 0, M.team, { team: true })
      .box(0.4, 0.22, 0.08, 0, 0.6, 0.42, M.team, { team: true })
      .box(0.5, 0.36, 0.08, 0, 0.4, -0.42, M.team, { team: true })
      // Shoulders
      .ball(0.25, 0.52, 0.54, 0, M.team, { team: true })
      .ball(0.25, -0.52, 0.54, 0, M.team, { team: true })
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
      .box(0.36, 0.09, 0.3, 0, 0.79, 0.04, M.team, { team: true })
      // Swept fins
      .box(0.08, 0.42, 0.42, 0.34, 0.48, -0.12, M.team, { team: true, rx: -0.5, rz: -0.35 })
      .box(0.08, 0.42, 0.42, -0.34, 0.48, -0.12, M.team, { team: true, rx: -0.5, rz: 0.35 })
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
      .box(0.8, 0.12, 0.06, 0, 0.62, 0.6, M.team, { team: true })
      // Low head
      .cyl(0.26, 0.32, 0.18, 0, 1.08, 0.1, M.brass, {}, 12)
      .box(0.36, 0.07, 0.08, 0, 1.08, 0.37, M.ember, { glow: 1 })
      .cyl(0.12, 0.26, 0.08, 0, 1.2, 0.1, M.gold)
      .box(0.36, 0.28, 0.54, 0.7, 0.72, 0, M.team, { team: true, rz: -0.25 })
      .box(0.36, 0.28, 0.54, -0.7, 0.72, 0, M.team, { team: true, rz: 0.25 })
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
  // Stubby mortar with a flared mouth and a lit fuse
  shell: () => new PartBuilder()
    .cyl(0.24, 0.2, 0.3, 0, -0.14, 0.08, M.dark, { rx: Math.PI / 2 }, 12)
    .cyl(0.28, 0.2, 0.5, 0, -0.14, 0.46, M.iron, { rx: Math.PI / 2 }, 12)
    .ring(0.28, 0.05, 0, -0.14, 0.7, M.gold)
    .cyl(0.2, 0.2, 0.05, 0, -0.14, 0.7, M.ember, { rx: Math.PI / 2, glow: 0.9 }, 12)
    .ring(0.22, 0.035, 0, -0.14, 0.28, M.brass)
    .cyl(0.03, 0.03, 0.16, 0, 0.12, 0.02, M.leather, {}, 5)
    .ball(0.05, 0, 0.22, 0.02, M.ember, { glow: 1 })
    .build(),
  // Two long rails with a charge running between them
  lance: () => new PartBuilder()
    .box(0.2, 0.24, 0.34, 0, -0.14, 0.08, M.dark)
    .box(0.05, 0.1, 1.0, 0.09, -0.14, 0.68, M.gold)
    .box(0.05, 0.1, 1.0, -0.09, -0.14, 0.68, M.gold)
    .box(0.07, 0.05, 0.94, 0, -0.14, 0.64, M.violet, { glow: 1 })
    .ring(0.14, 0.035, 0, -0.14, 0.42, M.copper)
    .ring(0.14, 0.035, 0, -0.14, 0.78, M.copper)
    .ball(0.09, 0, 0.04, 0.04, M.cyan, { glow: 1 })
    .build(),
  // One huge boxing-glove piston
  fist: () => new PartBuilder()
    .cyl(0.13, 0.13, 0.3, 0, -0.14, 0.08, M.iron, { rx: Math.PI / 2 })
    .cyl(0.06, 0.06, 0.3, 0, -0.14, 0.34, M.steel, { rx: Math.PI / 2 })
    .box(0.44, 0.4, 0.36, 0, -0.14, 0.62, M.brass)
    .box(0.48, 0.1, 0.1, 0, -0.14, 0.8, M.copper)
    .box(0.09, 0.32, 0.1, 0.14, -0.14, 0.82, M.gold)
    .box(0.09, 0.32, 0.1, -0.14, -0.14, 0.82, M.gold)
    .box(0.3, 0.05, 0.2, 0, 0.08, 0.6, M.ember, { glow: 0.8 })
    .build(),
  // Six thin barrels in a ring, fed by a belt
  hail: () => {
    const b = new PartBuilder()
      .box(0.24, 0.26, 0.34, 0, -0.14, 0.06, M.iron)
      .ring(0.15, 0.03, 0, -0.14, 0.44, M.gold)
      .ring(0.15, 0.03, 0, -0.14, 0.82, M.gold)
      .box(0.3, 0.1, 0.16, 0.2, -0.08, 0.04, M.brass)
      .cyl(0.05, 0.05, 0.08, 0, -0.14, 0.94, M.ember, { rx: Math.PI / 2, glow: 0.9 }, 8);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.cyl(0.035, 0.035, 0.72, Math.cos(a) * 0.1, -0.14 + Math.sin(a) * 0.1, 0.58, M.steel, { rx: Math.PI / 2 }, 6);
    }
    return b.build();
  },
  // Bellows and a wide burning mouth
  flame: () => new PartBuilder()
    .cyl(0.19, 0.19, 0.3, 0, -0.14, 0.06, M.leather, { rx: Math.PI / 2 }, 10)
    .ring(0.19, 0.03, 0, -0.14, -0.02, M.brass)
    .ring(0.19, 0.03, 0, -0.14, 0.14, M.brass)
    .cyl(0.09, 0.09, 0.3, 0, -0.14, 0.34, M.copper, { rx: Math.PI / 2 })
    .cyl(0.25, 0.1, 0.26, 0, -0.14, 0.6, M.dark, { rx: Math.PI / 2 }, 10)
    .cyl(0.19, 0.19, 0.05, 0, -0.14, 0.72, M.ember, { rx: Math.PI / 2, glow: 1 }, 10)
    .cyl(0.08, 0.08, 0.32, 0.18, 0.02, 0.06, M.red, { rx: Math.PI / 2 })
    .build(),
  // Fat rune-carved pipe, pointing up a little
  mortar: () => new PartBuilder()
    .cyl(0.27, 0.27, 0.2, 0, -0.16, 0.04, M.dark, { rx: Math.PI / 2 }, 12)
    .cyl(0.3, 0.26, 0.66, 0, -0.04, 0.42, M.steel, { rx: 1.2 }, 12)
    .ring(0.3, 0.05, 0, 0.06, 0.7, M.gold, { rx: -0.35 })
    .cyl(0.22, 0.22, 0.06, 0, 0.07, 0.72, M.violet, { rx: 1.2, glow: 1 }, 12)
    .box(0.06, 0.05, 0.3, 0, 0.22, 0.36, M.violet, { rx: -0.35, glow: 1 })
    .box(0.05, 0.12, 0.2, 0.28, -0.05, 0.4, M.violet, { glow: 1 })
    .box(0.05, 0.12, 0.2, -0.28, -0.05, 0.4, M.violet, { glow: 1 })
    .build(),
  // Rack of throwing discs with one ready
  disc: () => new PartBuilder()
    .box(0.2, 0.18, 0.36, 0, -0.16, 0.1, M.iron)
    .cyl(0.3, 0.3, 0.04, 0, -0.04, 0.46, M.steel, {}, 14)
    .cyl(0.34, 0.34, 0.02, 0, -0.04, 0.46, M.cyan, { glow: 0.9 }, 14)
    .cyl(0.12, 0.12, 0.1, 0, -0.03, 0.46, M.gold, {}, 10)
    .cyl(0.22, 0.22, 0.04, 0, -0.14, 0.2, M.brass, {}, 12)
    .cyl(0.22, 0.22, 0.04, 0, 0.0, 0.1, M.brass, {}, 12)
    .build(),
  // Glass tank of acid with three needles
  needle: () => new PartBuilder()
    .box(0.2, 0.2, 0.3, 0, -0.16, 0.06, M.dark)
    .cyl(0.13, 0.13, 0.28, 0, 0.04, 0.08, 0xa8ff4a, { rx: Math.PI / 2, glow: 0.9 }, 10)
    .cyl(0.15, 0.15, 0.05, 0, 0.04, 0.24, M.brass, { rx: Math.PI / 2 }, 10)
    .cyl(0.15, 0.15, 0.05, 0, 0.04, -0.08, M.brass, { rx: Math.PI / 2 }, 10)
    .cyl(0.02, 0.05, 0.62, 0, -0.1, 0.54, M.steel, { rx: Math.PI / 2 }, 6)
    .cyl(0.02, 0.05, 0.54, 0.1, -0.18, 0.48, M.steel, { rx: Math.PI / 2 }, 6)
    .cyl(0.02, 0.05, 0.54, -0.1, -0.18, 0.48, M.steel, { rx: Math.PI / 2 }, 6)
    .build(),
  // Cold crystal held in brass claws
  frost: () => new PartBuilder()
    .cyl(0.12, 0.16, 0.32, 0, -0.14, 0.1, M.steel, { rx: Math.PI / 2 }, 10)
    .cyl(0, 0.17, 0.34, 0, -0.14, 0.72, 0x9aeaff, { rx: Math.PI / 2, glow: 0.8 }, 6)
    .cyl(0.17, 0, 0.24, 0, -0.14, 0.43, 0x9aeaff, { rx: Math.PI / 2, glow: 0.8 }, 6)
    .box(0.05, 0.06, 0.5, 0.18, -0.14, 0.42, M.brass, { ry: 0.12 })
    .box(0.05, 0.06, 0.5, -0.18, -0.14, 0.42, M.brass, { ry: -0.12 })
    .box(0.06, 0.05, 0.5, 0, 0.05, 0.42, M.brass, { rx: 0.12 })
    .ring(0.18, 0.03, 0, -0.14, 0.24, M.gold)
    .build(),
};

const MODULE_MODELS: Record<ModuleId, () => THREE.BufferGeometry> = {
  dash: () => new PartBuilder()
    .cyl(0.11, 0.08, 0.34, 0.11, 0.06, -0.04, M.copper, { rx: 0.5 })
    .cyl(0.11, 0.08, 0.34, -0.11, 0.06, -0.04, M.copper, { rx: 0.5 })
    .cyl(0.09, 0.13, 0.1, 0.11, -0.12, -0.14, M.dark, { rx: 0.5 })
    .cyl(0.09, 0.13, 0.1, -0.11, -0.12, -0.14, M.dark, { rx: 0.5 })
    .ball(0.085, 0.11, -0.17, -0.17, M.cyan, { glow: 1 })
    .ball(0.085, -0.11, -0.17, -0.17, M.cyan, { glow: 1 })
    .box(0.34, 0.08, 0.1, 0, 0.12, 0, M.gold)
    .build(),
  mine: () => new PartBuilder()
    .cyl(0.2, 0.24, 0.1, 0, 0.04, 0, M.dark, {}, 10)
    .cyl(0.16, 0.2, 0.08, 0, 0.13, 0, M.brass, {}, 10)
    .ball(0.08, 0, 0.2, 0, M.red, { glow: 1 })
    .build(),
  rockets: () => new PartBuilder()
    .box(0.36, 0.28, 0.32, 0, 0.12, 0, M.iron)
    .box(0.4, 0.05, 0.36, 0, 0.27, 0, M.brass)
    .cyl(0, 0.06, 0.16, 0.1, 0.18, 0.2, M.ember, { rx: Math.PI / 2, glow: 0.8 }, 6)
    .cyl(0, 0.06, 0.16, -0.1, 0.18, 0.2, M.ember, { rx: Math.PI / 2, glow: 0.8 }, 6)
    .cyl(0, 0.06, 0.16, 0.1, 0.05, 0.2, M.ember, { rx: Math.PI / 2, glow: 0.8 }, 6)
    .cyl(0, 0.06, 0.16, -0.1, 0.05, 0.2, M.ember, { rx: Math.PI / 2, glow: 0.8 }, 6)
    .build(),
  overclock: () => new PartBuilder()
    .cyl(0.2, 0.2, 0.1, 0, 0.12, 0, M.gold, { rx: Math.PI / 2 }, 14)
    .cyl(0.16, 0.16, 0.12, 0, 0.12, 0, M.ember, { rx: Math.PI / 2, glow: 0.7 }, 14)
    .box(0.03, 0.15, 0.15, 0.03, 0.17, 0, M.dark, { rz: -0.6 })
    .cyl(0.05, 0.07, 0.18, 0, -0.04, 0, M.copper)
    .build(),
  repair: () => new PartBuilder()
    .cyl(0.13, 0.13, 0.3, 0, 0.1, 0, M.steel)
    .cyl(0.135, 0.135, 0.12, 0, 0.1, 0, 0x5dff8a, { glow: 0.9 })
    .cyl(0.16, 0.16, 0.05, 0, 0.26, 0, M.brass)
    .cyl(0.16, 0.16, 0.05, 0, -0.06, 0, M.brass)
    .build(),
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
  ram: () => new PartBuilder()
    .box(0.4, 0.2, 0.18, 0, 0.08, 0, M.iron)
    .cyl(0, 0.09, 0.3, 0.13, 0.1, 0.22, M.gold, { rx: Math.PI / 2 }, 6)
    .cyl(0, 0.09, 0.3, -0.13, 0.1, 0.22, M.gold, { rx: Math.PI / 2 }, 6)
    .box(0.42, 0.05, 0.05, 0, 0.17, 0.1, M.red, { glow: 0.9 })
    .build(),
  nova: () => {
    const b = new PartBuilder().ball(0.17, 0, 0.12, 0, M.copper).cyl(0.08, 0.08, 0.1, 0, 0.28, 0, M.ember, { glow: 1 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.box(0.08, 0.08, 0.08, Math.cos(a) * 0.2, 0.12, Math.sin(a) * 0.2, M.gold);
    }
    return b.build();
  },
  cryo: () => new PartBuilder()
    .cyl(0.14, 0.14, 0.24, 0, 0.06, 0, M.steel, {}, 10)
    .cyl(0, 0.1, 0.26, 0, 0.3, 0, 0x9aeaff, { glow: 0.9 }, 5)
    .cyl(0, 0.07, 0.2, 0.12, 0.24, 0, 0x9aeaff, { glow: 0.9, rz: -0.5 }, 5)
    .cyl(0, 0.07, 0.2, -0.12, 0.24, 0, 0x9aeaff, { glow: 0.9, rz: 0.5 }, 5)
    .build(),
  flare: () => new PartBuilder()
    .cyl(0.2, 0.1, 0.2, 0, 0.02, 0, M.dark, {}, 8)
    .ring(0.2, 0.03, 0, 0.12, 0, M.brass, { rx: Math.PI / 2 })
    .ball(0.16, 0, 0.2, 0, M.ember, { glow: 1 })
    .cyl(0, 0.08, 0.2, 0, 0.4, 0, 0xffd04a, { glow: 1 }, 5)
    .build(),
  barrage: () => new PartBuilder()
    .box(0.42, 0.14, 0.24, 0, 0, 0, M.iron)
    .cyl(0.08, 0.08, 0.3, 0.14, 0.18, 0, M.copper, { rx: 0.4 })
    .cyl(0.08, 0.08, 0.36, 0, 0.2, 0, M.copper, { rx: 0.4 })
    .cyl(0.08, 0.08, 0.3, -0.14, 0.18, 0, M.copper, { rx: 0.4 })
    .ball(0.06, 0.14, 0.34, 0.06, M.violet, { glow: 1 })
    .ball(0.06, 0, 0.4, 0.08, M.violet, { glow: 1 })
    .ball(0.06, -0.14, 0.34, 0.06, M.violet, { glow: 1 })
    .build(),
  drain: () => new PartBuilder()
    .cyl(0.14, 0.18, 0.12, 0, 0, 0, M.dark, {}, 8)
    .ball(0.13, 0, 0.18, 0, M.red, { glow: 1 })
    .ring(0.19, 0.03, 0, 0.18, 0, M.gold)
    .ring(0.19, 0.03, 0, 0.18, 0, M.gold, { ry: Math.PI / 2 })
    .build(),
  blades: () => new PartBuilder()
    .cyl(0.07, 0.07, 0.3, 0, 0.08, 0, M.dark)
    .gear(0.24, 6, 0.04, 0, 0.06, 0, M.steel, { rx: Math.PI / 2 })
    .gear(0.2, 6, 0.04, 0, 0.18, 0, M.steel, { rx: Math.PI / 2 })
    .ball(0.07, 0, 0.27, 0, M.cyan, { glow: 1 })
    .build(),
  magnet: () => new PartBuilder()
    .box(0.36, 0.1, 0.12, 0, 0, 0, M.red)
    .box(0.1, 0.26, 0.12, 0.13, 0.14, 0, M.red)
    .box(0.1, 0.26, 0.12, -0.13, 0.14, 0, M.red)
    .box(0.1, 0.1, 0.13, 0.13, 0.3, 0, M.steel)
    .box(0.1, 0.1, 0.13, -0.13, 0.3, 0, M.steel)
    .box(0.14, 0.03, 0.03, 0, 0.32, 0, M.cyan, { glow: 1 })
    .build(),
  thunder: () => new PartBuilder()
    .cyl(0.16, 0.2, 0.1, 0, 0, 0, M.iron, {}, 8)
    .cyl(0.03, 0.05, 0.5, 0, 0.26, 0, M.gold)
    .ring(0.1, 0.025, 0, 0.2, 0, M.copper, { rx: Math.PI / 2 })
    .ring(0.08, 0.025, 0, 0.32, 0, M.copper, { rx: Math.PI / 2 })
    .ball(0.08, 0, 0.54, 0, 0xffe07a, { glow: 1 })
    .build(),
  refill: () => new PartBuilder()
    .cyl(0.2, 0.2, 0.16, 0, 0.08, 0, M.brass, { rx: Math.PI / 2 }, 12)
    .cyl(0.045, 0.045, 0.2, 0.1, 0.13, 0, M.ember, { rx: Math.PI / 2, glow: 0.9 }, 6)
    .cyl(0.045, 0.045, 0.2, -0.1, 0.13, 0, M.ember, { rx: Math.PI / 2, glow: 0.9 }, 6)
    .cyl(0.045, 0.045, 0.2, 0, -0.03, 0, M.ember, { rx: Math.PI / 2, glow: 0.9 }, 6)
    .box(0.06, 0.2, 0.06, 0.2, 0.2, 0, M.steel, { rz: -0.5 })
    .build(),
};

/** The bare part, for menus. */
export function partGeometry(o: { kind: 'weapon'; id: WeaponId } | { kind: 'module'; id: ModuleId }): THREE.BufferGeometry {
  return o.kind === 'weapon' ? geo(`weapon:${o.id}`, WEAPON_MODELS[o.id]) : geo(`module:${o.id}`, MODULE_MODELS[o.id]);
}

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

/** One band around a levelled part. Its colour climbs with the level: gold, cyan, violet, then burning. */
const TRIMS = [M.gold, M.cyan, M.violet, M.ember];
const trimTier = (level: number) => (level >= 10 ? 3 : level >= 6 ? 2 : level >= 3 ? 1 : 0);
const TRIM = (tier: number) => () => new PartBuilder().ring(0.24, 0.045, 0, 0, 0, TRIMS[tier], { glow: tier ? 1 : 0 }).build();
/** Parts stop growing here, however high their level. */
const BIGGEST = 5;

const BODY_SCALE = 1.2;
const MAX_BELT_COGS = 6;
/** Seconds a part hangs in the air before the magnets win, and the whole flight. */
const HOVER = 0.38;
const FLIGHT = 0.95;
const CRACKLE = 0.55;

interface PartSpec {
  key: string;
  geometry: () => THREE.BufferGeometry;
  parent: 'upper' | 'lower';
  at: [number, number, number];
  turn?: number;
  level?: number;
  trim?: { at: [number, number, number]; flat: boolean };
}

interface FittedPart {
  key: string;
  mesh: THREE.Mesh;
  home: THREE.Vector3;
  turn: number;
  scale: number;
  /** Set while the part is still being pulled in. */
  flight: { t: number; from: THREE.Vector3; spin: THREE.Vector3 } | null;
}

/** What the model asks the effects system to draw. Points are only valid during the call. */
export interface RobotHooks {
  arc(from: THREE.Vector3, to: THREE.Vector3, power: number): void;
  snap(at: THREE.Vector3): void;
  eject(at: THREE.Vector3): void;
  land(): void;
}

/** A robot assembled from its loadout. Everything it wears is a separate node on a socket. */
export class RobotModel {
  readonly root = new THREE.Group();
  /** World position smoke should come from, refreshed by `animate`. */
  readonly chimney = new THREE.Vector3();
  readonly chassis: ChassisId;
  private readonly look: PartMaterial;
  private readonly body = new THREE.Group();
  private readonly upper = new THREE.Group();
  private readonly lower = new THREE.Group();
  private readonly parts = new Map<string, FittedPart>();
  private readonly model: ChassisModel;
  private readonly ringMaterial = new THREE.MeshBasicMaterial();
  private walk = 0;
  private recoil = 0;
  private jolt = 0;
  private crackle = 0;
  private arcTimer = 0;
  private leanX = 0;
  private leanZ = 0;
  private drop = 0;
  private squash = 0;

  constructor(loadout: Loadout, color: number, slot: number, private readonly hooks: RobotHooks) {
    this.chassis = loadout.chassis;
    this.model = CHASSIS_MODELS[loadout.chassis];
    this.look = makePartMaterial({ teamColor: color, slot });
    this.upper.position.y = this.model.sockets.upperY;
    this.body.scale.setScalar(BODY_SCALE);
    this.body.add(this.lower, this.upper);
    this.root.add(this.body);
    // Ring on the ground in the player's colour, so you never lose a robot in a crowd.
    const ring = new THREE.Mesh(geo('ring', () => new THREE.RingGeometry(0.88, 1.08, 28)), this.ringMaterial);
    this.ringMaterial.color.set(color).multiplyScalar(1.3);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    this.root.add(ring);
    this.setLoadout(loadout, false);
  }

  private specs(l: Loadout): Map<string, PartSpec> {
    const s = this.model.sockets;
    const c = l.chassis;
    const out = new Map<string, PartSpec>();
    out.set('torso', { key: `torso:${c}`, geometry: this.model.torso, parent: 'upper', at: [0, 0, 0] });
    out.set('legL', { key: `leg:${c}`, geometry: this.model.leg, parent: 'lower', at: [s.hip.x, s.hip.y, 0] });
    out.set('legR', { key: `leg:${c}`, geometry: this.model.leg, parent: 'lower', at: [-s.hip.x, s.hip.y, 0] });
    out.set('offArm', { key: 'offArm', geometry: OFF_ARM, parent: 'upper', at: s.offArm });
    out.set('weapon', {
      key: `weapon:${l.weapon}`, geometry: WEAPON_MODELS[l.weapon], parent: 'upper', at: s.weapon,
      level: l.weaponLevel, trim: { at: [0, -0.14, 0.3], flat: false },
    });
    l.modules.forEach((m, i) => {
      if (!m) return;
      out.set(i ? 'modB' : 'modA', {
        key: `module:${m.id}`, geometry: MODULE_MODELS[m.id], parent: 'upper', at: i ? s.moduleB : s.moduleA,
        level: m.level, trim: { at: [0, 0.04, 0], flat: true },
      });
    });
    out.set('core', { key: 'gear', geometry: GEAR, parent: 'upper', at: s.gear });
    // Passive cogs hang around the belt, starting at the sides.
    const cogs = cogCount(l);
    for (let i = 0; i < Math.min(cogs, MAX_BELT_COGS); i++) {
      const a = [0.9, -0.9, 1.6, -1.6, 2.4, -2.4][i];
      out.set(`cog${i}`, {
        key: 'belt', geometry: BELT_COG, parent: 'upper', turn: a,
        at: [Math.sin(a) * s.belt.r, s.belt.y, Math.cos(a) * s.belt.r],
        // A full belt still shows every new cog arriving.
        level: i === MAX_BELT_COGS - 1 ? 1 + (cogs - MAX_BELT_COGS) * 0.01 : 1,
      });
    }
    return out;
  }

  /** Fits the difference between what it wears and `l`. New parts fly in when `animated`. */
  setLoadout(l: Loadout, animated: boolean, wait = 0): void {
    const wanted = this.specs(l);
    for (const [slot, part] of this.parts) {
      const spec = wanted.get(slot);
      if (spec && this.keyOf(spec) === part.key) continue;
      if (animated) this.hooks.eject(part.mesh.getWorldPosition(new THREE.Vector3()));
      part.mesh.removeFromParent();
      this.parts.delete(slot);
    }
    let delay = wait;
    for (const [slot, spec] of wanted) {
      if (this.parts.has(slot)) continue;
      const part = this.fit(spec);
      this.parts.set(slot, part);
      if (animated) {
        this.launch(part, delay);
        delay += 0.12;
      }
    }
  }

  /** Builds the whole robot out of thin air, piece by piece, onto its bare torso. */
  assemble(): void {
    let delay = 0;
    for (const [slot, part] of this.parts) {
      if (slot === 'torso') continue;
      this.launch(part, delay);
      delay += 0.09;
    }
  }

  private keyOf(s: PartSpec): string {
    return `${s.key}:${s.level ?? 1}`;
  }

  private fit(s: PartSpec): FittedPart {
    const mesh = this.mesh(geo(s.key, s.geometry), s.parent === 'upper' ? this.upper : this.lower);
    const level = Math.floor(s.level ?? 1);
    const scale = 1 + 0.09 * (Math.min(level, BIGGEST) - 1);
    mesh.position.set(...s.at);
    mesh.rotation.y = s.turn ?? 0;
    mesh.scale.setScalar(scale);
    if (s.trim && level > 1) {
      const trim = this.mesh(geo(`trim:${trimTier(level)}`, TRIM(trimTier(level))), mesh);
      trim.position.set(...s.trim.at);
      if (s.trim.flat) trim.rotation.x = Math.PI / 2;
    }
    return { key: this.keyOf(s), mesh, home: new THREE.Vector3(...s.at), turn: s.turn ?? 0, scale, flight: null };
  }

  private launch(part: FittedPart, delay: number): void {
    const side = part.home.x > 0.05 ? 1 : part.home.x < -0.05 ? -1 : Math.random() < 0.5 ? 1 : -1;
    part.flight = {
      t: -delay,
      from: new THREE.Vector3(side * (1.2 + Math.random() * 0.5), 0.5 + Math.random() * 0.6, 0.7 + Math.random() * 0.5).add(part.home),
      spin: new THREE.Vector3(3 + Math.random() * 3, 4 + Math.random() * 4, 2),
    };
    part.mesh.visible = false;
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
    this.look.flash.value = 0.55;
    this.jolt = Math.max(this.jolt, 0.5);
  }

  /** Drops in from above at the start of a fight. */
  dropIn(): void {
    this.drop = 0.5;
  }

  /** Parts drift, shudder, then slam home once the magnets have hold of them. */
  private fly(dt: number): void {
    this.arcTimer -= dt;
    const spark = this.arcTimer <= 0;
    if (spark) this.arcTimer = 0.035;
    const socket = new THREE.Vector3();
    const at = new THREE.Vector3();
    let pullX = 0;
    for (const p of this.parts.values()) {
      const f = p.flight;
      if (!f) continue;
      f.t += dt;
      if (f.t < 0) continue;
      p.mesh.visible = true;
      const pull = Math.max(0, Math.min(1, (f.t - HOVER) / (FLIGHT - HOVER))) ** 3;
      const free = 1 - pull;
      const shudder = Math.min(1, f.t / HOVER) * 0.05 * free;
      p.mesh.position.lerpVectors(f.from, p.home, pull);
      p.mesh.position.x += (Math.random() - 0.5) * shudder;
      p.mesh.position.y += Math.sin(pull * Math.PI) * 0.35 + (Math.random() - 0.5) * shudder + Math.sin(f.t * 9) * 0.05 * free;
      p.mesh.rotation.set(f.spin.x * f.t * free, p.turn + f.spin.y * f.t * free, f.spin.z * f.t * free);
      p.mesh.scale.setScalar(p.scale * Math.min(1, f.t / 0.14) * (1 + 0.25 * free));
      pullX += Math.sign(p.home.x) * free;
      if (f.t >= FLIGHT) {
        p.flight = null;
        p.mesh.position.copy(p.home);
        p.mesh.rotation.set(0, p.turn, 0);
        p.mesh.scale.setScalar(p.scale);
        this.look.flash.value = 0.75;
        this.jolt = 1;
        this.crackle = CRACKLE;
        this.hooks.snap(p.mesh.getWorldPosition(at));
      } else if (spark) {
        p.mesh.getWorldPosition(at);
        p.mesh.parent!.localToWorld(socket.copy(p.home));
        this.hooks.arc(socket, at, 0.35 + pull);
        if (Math.random() < 0.4 + pull) this.hooks.arc(this.upper.getWorldPosition(socket), at, 0.3 + pull * 0.7);
      }
    }
    // Leftover charge crawls between parts after a snap.
    this.crackle = Math.max(0, this.crackle - dt);
    if (this.crackle > 0 && spark) {
      const all = [...this.parts.values()].filter((p) => !p.flight);
      const a = all[Math.floor(Math.random() * all.length)];
      const b = all[Math.floor(Math.random() * all.length)];
      if (a && b && a !== b) this.hooks.arc(a.mesh.getWorldPosition(at), b.mesh.getWorldPosition(socket), this.crackle);
    }
    this.upper.rotation.z += (Math.max(-1, Math.min(1, pullX)) * -0.12 - this.upper.rotation.z) * (1 - Math.exp(-9 * dt));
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
      this.walk += dt * speed * 1.8 * dir;
    }
    const stride = Math.min(1, speed / 4);
    const swing = Math.sin(this.walk) * 0.75 * stride;
    this.legs(swing);
    const bob = Math.abs(Math.cos(this.walk)) * 0.09 * stride + Math.sin(time * 2.4) * 0.015;
    this.jolt = Math.max(0, this.jolt - dt * 5);
    this.upper.position.y = this.model.sockets.upperY + bob - this.jolt * 0.09;

    // The whole body tips into its movement, further in a dash.
    const lean = 1 - Math.exp(-11 * dt);
    this.leanX += (Math.min(0.5, Math.abs(vy) * 0.032) * Math.sign(vy) - this.leanX) * lean;
    this.leanZ += (Math.min(0.5, Math.abs(vx) * 0.032) * -Math.sign(vx) - this.leanZ) * lean;
    this.body.rotation.set(this.leanX, 0, this.leanZ);

    this.recoil = Math.max(0, this.recoil - dt * 6);
    this.body.position.set(-Math.cos(aim) * this.recoil * 0.16, 0, -Math.sin(aim) * this.recoil * 0.16);
    this.upper.rotation.x = -this.recoil * 0.12;
    const weapon = this.parts.get('weapon');
    if (weapon && !weapon.flight) {
      weapon.mesh.position.z = weapon.home.z - this.recoil * 0.26;
      weapon.mesh.rotation.x = -this.recoil * 0.3;
    }

    if (this.drop > 0) {
      this.drop = Math.max(0, this.drop - dt);
      this.body.position.y = (this.drop / 0.5) ** 2 * 10;
      if (this.drop === 0) {
        this.squash = 1;
        this.hooks.land();
      }
    }
    this.squash = Math.max(0, this.squash - dt * 4.5);
    const dash = Math.max(0, Math.min(1, (speed - 9) / 6));
    const flat = this.squash * 0.25 + dash * 0.1;
    this.body.scale.set(BODY_SCALE * (1 + flat * 0.6), BODY_SCALE * (1 - flat), BODY_SCALE * (1 + flat * 0.6));

    let i = 0;
    for (const [slot, p] of this.parts) {
      if ((slot === 'core' || slot.startsWith('cog')) && !p.flight) p.mesh.rotation.z += dt * (1.2 + speed * 0.5) * (i++ % 2 ? -1 : 1);
    }
    this.look.flash.value = Math.max(0, this.look.flash.value - dt * 7);
    this.root.updateMatrixWorld();
    this.fly(dt);
    this.chimney.set(...this.model.sockets.chimney).applyMatrix4(this.upper.matrixWorld);
  }

  private legs(swing: number): void {
    const left = this.parts.get('legL');
    const right = this.parts.get('legR');
    if (left && !left.flight) left.mesh.rotation.x = swing;
    if (right && !right.flight) right.mesh.rotation.x = -swing;
  }

  /** Leaves shared part geometry alone; only this robot's material is freed. */
  dispose(): void {
    this.root.removeFromParent();
    this.look.material.dispose();
    this.ringMaterial.dispose();
  }
}

/** A buried charge: small, with a light that blinks once it is live. */
export class MineModel {
  readonly root = new THREE.Group();
  private readonly look: PartMaterial;

  constructor(color: number, slot: number) {
    this.look = makePartMaterial({ teamColor: color, slot });
    this.root.add(new THREE.Mesh(geo('module:mine', MODULE_MODELS.mine), this.look.material));
    this.root.scale.setScalar(1.3);
  }

  animate(time: number, armed: boolean): void {
    this.look.flash.value = armed && time % 0.7 < 0.12 ? 0.6 : 0;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.look.material.dispose();
  }
}

/** The module's own model, set down on the floor as a working gun. */
export class TurretModel {
  readonly root = new THREE.Group();
  private readonly look: PartMaterial;

  constructor(color: number, slot: number) {
    this.look = makePartMaterial({ teamColor: color, slot });
    const gun = new THREE.Mesh(geo('module:turret', MODULE_MODELS.turret), this.look.material);
    gun.scale.setScalar(2);
    gun.position.y = 0.3;
    gun.castShadow = true;
    const stand = new THREE.Mesh(
      geo('turretStand', () => new PartBuilder().cyl(0.2, 0.42, 0.3, 0, 0.15, 0, M.iron, {}, 6).ring(0.4, 0.05, 0, 0.08, 0, M.team, { rx: Math.PI / 2, team: true }).build()),
      this.look.material,
    );
    this.root.add(gun, stand);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.look.material.dispose();
  }
}
