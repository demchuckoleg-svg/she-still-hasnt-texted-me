import * as THREE from 'three';
import type { BotKind } from '../../shared/data/bots';
import { SPAWN_TIME } from '../../shared/data/bots';
import type { Bot } from '../../shared/sim/types';

type BotPose = Pick<Bot, 'vx' | 'vy' | 'aim' | 'state' | 'timer'>;
import { BOT_MARK, BOT_OUTLINE, makePartMaterial, METAL, PartBuilder, type PartMaterial } from './parts';

/** Bots are black iron with red eyes; bright metal is reserved for players. */
const M = { ...METAL, rust: 0x4a424f, copper: 0x574c5c, iron: 0x3c3844, brass: 0x6a5650, gold: 0x7d6656, steel: 0x858997 };

/** Clockwork beetle: low body, four scuttling legs and a bite. */
const chaserBody = () => new PartBuilder()
  .cyl(0.3, 0.4, 0.2, 0, 0.36, 0, M.rust, {}, 10)
  .ball(0.31, 0, 0.42, -0.06, M.copper)
  .box(0.07, 0.1, 0.56, 0, 0.7, -0.06, M.dark)
  .box(0.3, 0.16, 0.22, 0, 0.36, 0.38, M.iron)
  .box(0.08, 0.07, 0.05, 0.09, 0.41, 0.5, M.red, { glow: 1 })
  .box(0.08, 0.07, 0.05, -0.09, 0.41, 0.5, M.red, { glow: 1 })
  .cyl(0, 0.05, 0.26, 0.13, 0.28, 0.58, M.steel, { rx: Math.PI / 2, ry: -0.2 }, 5)
  .cyl(0, 0.05, 0.26, -0.13, 0.28, 0.58, M.steel, { rx: Math.PI / 2, ry: 0.2 }, 5)
  .build();

const chaserKey = () => new PartBuilder()
  .cyl(0.03, 0.03, 0.2, 0, 0, 0, M.gold, {}, 6)
  .ring(0.09, 0.03, 0.09, 0.16, 0, M.gold)
  .ring(0.09, 0.03, -0.09, 0.16, 0, M.gold)
  .build();

const chaserLeg = () => new PartBuilder()
  .box(0.3, 0.06, 0.07, 0.15, 0.06, 0, M.iron, { rz: 0.4 })
  .box(0.06, 0.36, 0.06, 0.32, -0.06, 0, M.steel, { rz: 0.25 })
  .build();

/** Walking lamp post with a cannon for a face. */
const gunnerBody = () => new PartBuilder()
  .cyl(0.4, 0.34, 0.34, 0, 0.72, 0, M.iron, {}, 8)
  .cyl(0.16, 0.42, 0.22, 0, 1.0, 0, M.copper, {}, 8)
  .ball(0.1, 0, 1.16, 0, M.red, { glow: 0.8 })
  .cyl(0.15, 0.18, 0.5, 0, 0.72, 0.42, M.dark, { rx: Math.PI / 2 }, 10)
  .ring(0.16, 0.04, 0, 0.72, 0.66, M.brass)
  .cyl(0.09, 0.09, 0.06, 0, 0.72, 0.68, M.red, { rx: Math.PI / 2, glow: 1 }, 8)
  .box(0.14, 0.3, 0.3, 0.42, 0.74, -0.06, M.rust)
  .box(0.14, 0.3, 0.3, -0.42, 0.74, -0.06, M.rust)
  .build();

const gunnerLeg = () => new PartBuilder()
  .box(0.1, 0.4, 0.12, 0, -0.2, 0, M.steel)
  .box(0.2, 0.1, 0.3, 0, -0.42, 0.04, M.dark)
  .build();

/** A walking bomb: round, riveted, with a fuse. */
const bomberBody = () => new PartBuilder()
  .ball(0.42, 0, 0.62, 0, M.dark)
  .ring(0.42, 0.05, 0, 0.62, 0, M.copper, { rx: Math.PI / 2 })
  .cyl(0.13, 0.16, 0.12, 0, 1.03, 0, M.steel)
  .cyl(0.025, 0.025, 0.2, 0.04, 1.16, 0, METAL.leather, { rz: -0.4 }, 5)
  .ball(0.08, 0.09, 1.26, 0, M.ember, { glow: 1 })
  .box(0.12, 0.09, 0.06, 0.13, 0.7, 0.39, M.ember, { glow: 1, rz: 0.3 })
  .box(0.12, 0.09, 0.06, -0.13, 0.7, 0.39, M.ember, { glow: 1, rz: -0.3 })
  .build();

/** The boss: a furnace on legs. */
const golemBody = () => new PartBuilder()
  .cyl(0.62, 0.5, 0.7, 0, 1.0, 0, M.iron, {}, 10)
  .cyl(0.4, 0.62, 0.26, 0, 1.48, 0, M.dark, {}, 10)
  .box(0.62, 0.46, 0.1, 0, 0.98, 0.54, M.dark)
  .box(0.5, 0.34, 0.1, 0, 0.98, 0.58, M.ember, { glow: 1 })
  .box(0.06, 0.42, 0.12, 0.13, 0.98, 0.6, M.dark)
  .box(0.06, 0.42, 0.12, -0.13, 0.98, 0.6, M.dark)
  .box(0.42, 0.26, 0.36, 0, 1.68, 0.14, M.copper)
  .box(0.32, 0.08, 0.06, 0, 1.7, 0.33, M.red, { glow: 1 })
  .cyl(0, 0.07, 0.34, 0.24, 1.92, 0.1, M.steel, { rz: -0.4 }, 6)
  .cyl(0, 0.07, 0.34, -0.24, 1.92, 0.1, M.steel, { rz: 0.4 }, 6)
  .box(0.4, 0.4, 0.5, 0.82, 1.3, 0, M.iron)
  .box(0.4, 0.4, 0.5, -0.82, 1.3, 0, M.iron)
  .cyl(0.13, 0.16, 0.5, 0.86, 0.92, 0.06, M.steel)
  .cyl(0.13, 0.16, 0.5, -0.86, 0.92, 0.06, M.steel)
  .box(0.42, 0.34, 0.44, 0.88, 0.56, 0.1, M.copper)
  .box(0.42, 0.34, 0.44, -0.88, 0.56, 0.1, M.copper)
  .cyl(0.12, 0.14, 0.6, 0.3, 1.7, -0.36, M.dark)
  .cyl(0.12, 0.14, 0.6, -0.3, 1.7, -0.36, M.dark)
  .cyl(0.08, 0.08, 0.06, 0.3, 2.0, -0.36, M.ember, { glow: 1 })
  .cyl(0.08, 0.08, 0.06, -0.3, 2.0, -0.36, M.ember, { glow: 1 })
  .build();

/** Training dummy: a barrel on a post with a painted target. */
const dummyBody = () => new PartBuilder()
  .cyl(0.34, 0.4, 0.1, 0, 0.05, 0, M.dark)
  .cyl(0.07, 0.07, 0.5, 0, 0.3, 0, M.steel)
  .cyl(0.32, 0.28, 0.66, 0, 0.84, 0, METAL.leather, {}, 12)
  .ring(0.32, 0.035, 0, 1.02, 0, METAL.brass, { rx: Math.PI / 2 })
  .ring(0.3, 0.035, 0, 0.66, 0, METAL.brass, { rx: Math.PI / 2 })
  .cyl(0.2, 0.2, 0.04, 0, 0.84, 0.31, 0xf1e2cd, { rx: Math.PI / 2 }, 14)
  .cyl(0.12, 0.12, 0.05, 0, 0.84, 0.32, M.red, { rx: Math.PI / 2 }, 14)
  .ball(0.19, 0, 1.34, 0, METAL.brass)
  .box(0.9, 0.08, 0.08, 0, 0.98, 0, METAL.leather)
  .build();

const golemLeg = () => new PartBuilder()
  .cyl(0.17, 0.2, 0.4, 0, -0.2, 0, M.steel)
  .box(0.42, 0.22, 0.54, 0, -0.5, 0.06, M.dark)
  .build();

/** One round body, one big eye. The queen reuses it as her brood. */
const miteBody = () => new PartBuilder()
  .ball(0.3, 0, 0.38, 0, M.rust)
  .cyl(0.1, 0.1, 0.06, 0, 0.42, 0.27, M.red, { rx: Math.PI / 2, glow: 1 }, 8)
  .cyl(0, 0.05, 0.2, 0.12, 0.68, -0.04, M.steel, { rz: -0.4 }, 5)
  .cyl(0, 0.05, 0.2, -0.12, 0.68, -0.04, M.steel, { rz: 0.4 }, 5)
  .build();

/** A boiler door with fists. */
const bruteBody = () => new PartBuilder()
  .box(1.0, 0.72, 0.62, 0, 1.0, 0, M.iron)
  .box(1.08, 0.14, 0.7, 0, 1.38, 0, M.brass)
  .box(0.34, 0.2, 0.3, 0, 1.5, 0.12, M.dark)
  .box(0.26, 0.07, 0.05, 0, 1.5, 0.29, M.red, { glow: 1 })
  .cyl(0.2, 0.2, 0.08, 0, 0.98, 0.33, M.ember, { rx: Math.PI / 2, glow: 0.7 }, 8)
  .ring(0.21, 0.05, 0, 0.98, 0.35, M.steel)
  .cyl(0.12, 0.14, 0.44, 0.66, 0.9, 0.1, M.steel)
  .cyl(0.12, 0.14, 0.44, -0.66, 0.9, 0.1, M.steel)
  .box(0.38, 0.36, 0.42, 0.68, 0.58, 0.14, M.copper)
  .box(0.38, 0.36, 0.42, -0.68, 0.58, 0.14, M.copper)
  .build();

/** Thin, tall, all barrel and scope. */
const sniperBody = () => new PartBuilder()
  .cyl(0.2, 0.26, 0.5, 0, 0.82, 0, M.dark, {}, 8)
  .box(0.3, 0.1, 0.34, 0, 1.12, 0, M.brass)
  .cyl(0.05, 0.07, 1.2, 0.16, 0.96, 0.5, M.steel, { rx: Math.PI / 2 }, 8)
  .cyl(0.09, 0.09, 0.1, 0.16, 0.96, 1.08, M.brass, { rx: Math.PI / 2 }, 8)
  .cyl(0.08, 0.08, 0.3, -0.04, 1.24, 0.16, M.iron, { rx: Math.PI / 2 }, 8)
  .cyl(0.085, 0.085, 0.04, -0.04, 1.24, 0.32, M.red, { rx: Math.PI / 2, glow: 1 }, 8)
  .build();

/** Peeks out from behind a door as wide as itself. */
const bulwarkBody = () => new PartBuilder()
  .cyl(0.32, 0.36, 0.56, 0, 0.78, -0.08, M.rust, {}, 8)
  .box(0.26, 0.2, 0.24, 0, 1.16, -0.04, M.iron)
  .box(0.2, 0.06, 0.05, 0, 1.2, 0.09, M.red, { glow: 1 })
  .box(1.1, 0.94, 0.1, 0, 0.74, 0.48, M.steel)
  .box(1.18, 0.1, 0.14, 0, 1.18, 0.48, M.gold)
  .box(1.18, 0.1, 0.14, 0, 0.3, 0.48, M.gold)
  .box(0.12, 0.84, 0.14, 0, 0.74, 0.5, M.brass)
  .build();

/** Swollen egg sac with mites glowing inside. */
const splitterBody = () => new PartBuilder()
  .ball(0.46, 0, 0.72, 0, M.copper)
  .ball(0.17, 0.3, 0.86, 0.16, M.ember, { glow: 0.9 })
  .ball(0.17, -0.28, 0.72, 0.24, M.ember, { glow: 0.9 })
  .ball(0.17, 0.02, 1.08, -0.16, M.ember, { glow: 0.9 })
  .ring(0.46, 0.05, 0, 0.72, 0, M.dark, { rx: Math.PI / 2 })
  .box(0.09, 0.08, 0.06, 0.1, 0.62, 0.43, M.red, { glow: 1 })
  .box(0.09, 0.08, 0.06, -0.1, 0.62, 0.43, M.red, { glow: 1 })
  .build();

/** The only one with a green light: shoot it first. */
const menderBody = () => new PartBuilder()
  .cyl(0.24, 0.3, 0.44, 0, 0.74, 0, M.iron, {}, 8)
  .box(0.1, 0.4, 0.1, 0, 1.22, -0.12, M.steel)
  .box(0.42, 0.13, 0.12, 0, 1.5, -0.12, 0x5dff8a, { glow: 1 })
  .box(0.13, 0.42, 0.12, 0, 1.5, -0.12, 0x5dff8a, { glow: 1 })
  .cyl(0.12, 0.12, 0.06, 0, 0.82, 0.28, 0x5dff8a, { rx: Math.PI / 2, glow: 0.8 }, 8)
  .cyl(0.1, 0.1, 0.4, 0.3, 0.74, -0.06, M.brass)
  .cyl(0.1, 0.1, 0.4, -0.3, 0.74, -0.06, M.brass)
  .build();

/** The other boss: a walking hatchery. */
const queenBody = () => new PartBuilder()
  .ball(0.72, 0, 1.0, -0.3, M.iron)
  .ring(0.72, 0.07, 0, 1.0, -0.3, M.gold)
  .ring(0.6, 0.07, 0, 1.0, -0.66, M.gold)
  .ball(0.24, 0.46, 1.3, -0.4, M.ember, { glow: 0.9 })
  .ball(0.24, -0.46, 1.3, -0.4, M.ember, { glow: 0.9 })
  .ball(0.24, 0, 1.56, -0.5, M.ember, { glow: 0.9 })
  .box(0.6, 0.5, 0.5, 0, 0.98, 0.42, M.dark)
  .box(0.1, 0.1, 0.06, 0.18, 1.08, 0.68, M.red, { glow: 1 })
  .box(0.1, 0.1, 0.06, -0.18, 1.08, 0.68, M.red, { glow: 1 })
  .box(0.08, 0.08, 0.06, 0.07, 1.16, 0.68, M.red, { glow: 1 })
  .box(0.08, 0.08, 0.06, -0.07, 1.16, 0.68, M.red, { glow: 1 })
  .cyl(0, 0.09, 0.46, 0.22, 0.78, 0.82, M.steel, { rx: Math.PI / 2, ry: -0.25 }, 6)
  .cyl(0, 0.09, 0.46, -0.22, 0.78, 0.82, M.steel, { rx: Math.PI / 2, ry: 0.25 }, 6)
  .cyl(0, 0.08, 0.4, 0.2, 1.42, 0.36, M.gold, { rz: -0.5 }, 6)
  .cyl(0, 0.08, 0.4, -0.2, 1.42, 0.36, M.gold, { rz: 0.5 }, 6)
  .build();

const BODIES: Record<BotKind, () => THREE.BufferGeometry> = {
  chaser: chaserBody, gunner: gunnerBody, bomber: bomberBody, golem: golemBody, dummy: dummyBody, mite: miteBody, brute: bruteBody,
  sniper: sniperBody, bulwark: bulwarkBody, splitter: splitterBody, mender: menderBody, queen: queenBody,
};
const HEAVY: ReadonlySet<BotKind> = new Set(['golem', 'brute', 'queen']);

/** Drawn size and health bar height per kind. */
export const BOT_LOOK: Record<BotKind, { scale: number; bar: number }> = {
  chaser: { scale: 1.4, bar: 1.6 }, gunner: { scale: 1.35, bar: 2.2 }, bomber: { scale: 1.3, bar: 2.2 }, golem: { scale: 1.3, bar: 3.2 }, dummy: { scale: 1.3, bar: 2.5 },
  mite: { scale: 1.1, bar: 1.1 }, brute: { scale: 1.15, bar: 2.4 }, sniper: { scale: 1.35, bar: 2.3 }, bulwark: { scale: 1.2, bar: 2.1 },
  splitter: { scale: 1.25, bar: 2 }, mender: { scale: 1.3, bar: 2.7 }, queen: { scale: 1.45, bar: 3.2 },
};

const cache = new Map<string, THREE.BufferGeometry>();
function geo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = make()));
  return g;
}

export class BotModel {
  readonly root = new THREE.Group();
  private readonly look: PartMaterial = makePartMaterial({ teamColor: BOT_OUTLINE, slot: BOT_MARK });
  private readonly body: THREE.Mesh;
  private readonly key: THREE.Mesh | null = null;
  private readonly legs: THREE.Mesh[] = [];
  private walk = Math.random() * 6;

  constructor(private readonly kind: BotKind) {
    if (kind === 'chaser') {
      this.body = this.mesh(geo('cb', chaserBody), this.root);
      this.key = this.mesh(geo('ck', chaserKey), this.body);
      this.key.position.set(0, 0.72, -0.1);
      for (const [x, z, side] of [[0.24, 0.2, 1], [0.24, -0.2, 1], [-0.24, 0.2, -1], [-0.24, -0.2, -1]]) {
        const leg = this.mesh(geo('cl', chaserLeg), this.root);
        leg.position.set(x, 0.26, z);
        leg.rotation.y = side > 0 ? 0 : Math.PI;
        this.legs.push(leg);
      }
    } else {
      this.body = this.mesh(geo(`${kind}:body`, BODIES[kind]), this.root);
      const heavy = HEAVY.has(kind);
      const hip = heavy ? 0.34 : kind === 'mite' ? 0.13 : 0.2;
      if (kind !== 'dummy') for (const x of [hip, -hip]) {
        const leg = this.mesh(heavy ? geo('golem:leg', golemLeg) : geo('gl', gunnerLeg), this.root);
        leg.position.set(x, heavy ? 0.62 : kind === 'mite' ? 0.24 : 0.5, 0);
        if (kind === 'mite') leg.scale.setScalar(0.5);
        this.legs.push(leg);
      }
    }
    this.root.scale.setScalar(BOT_LOOK[kind].scale);
  }

  private mesh(g: THREE.BufferGeometry, parent: THREE.Object3D): THREE.Mesh {
    const m = new THREE.Mesh(g, this.look.material);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  flash(): void {
    this.look.flash.value = 0.7;
  }

  animate(dt: number, bot: BotPose): void {
    const speed = Math.hypot(bot.vx, bot.vy);
    this.root.rotation.y = Math.PI / 2 - bot.aim;
    this.walk += dt * speed * 3.6;
    if (this.kind === 'chaser') {
      this.legs.forEach((l, i) => {
        const base = i < 2 ? 0 : Math.PI;
        l.rotation.y = base + Math.sin(this.walk + (i % 3 === 0 ? 0 : Math.PI)) * 0.55;
      });
      if (this.key) this.key.rotation.y += dt * (3 + speed * 2);
    } else {
      if (!this.legs.length) {
        // Rocks when hit.
        this.body.rotation.x = Math.sin(this.look.flash.value * 9) * this.look.flash.value * 0.3;
        this.look.flash.value = Math.max(0, this.look.flash.value - dt * 3);
        return;
      }
      this.legs[0].rotation.x = Math.sin(this.walk) * 0.6;
      this.legs[1].rotation.x = -Math.sin(this.walk) * 0.6;
    }

    // Drops in from above, then crouches back and glows before it strikes.
    // Hatched ones have so little time left that they just hop.
    this.root.position.y = bot.state === 'spawn' ? (bot.timer / SPAWN_TIME) ** 2 * 9 : 0;
    const charging = bot.state === 'windup';
    // A bomber about to blow swells up.
    if (this.kind === 'bomber') this.body.scale.setScalar(charging ? 1.3 - bot.timer * 0.5 : 1);
    const pull = charging ? 0.16 : bot.state === 'lunge' ? -0.12 : 0;
    this.body.position.z += (-pull - this.body.position.z) * (1 - Math.exp(-18 * dt));
    const decayed = Math.max(0, this.look.flash.value - dt * 7);
    this.look.flash.value = charging ? Math.max(decayed, bot.timer * 30 % 2 < 1 ? 0.28 : 0.05) : decayed;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.look.material.dispose();
  }
}
