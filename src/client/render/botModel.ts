import * as THREE from 'three';
import type { BotKind } from '../../shared/data/bots';
import { SPAWN_TIME } from '../../shared/data/bots';
import type { Bot } from '../../shared/sim/types';

type BotPose = Pick<Bot, 'vx' | 'vy' | 'aim' | 'state' | 'timer'>;
import { makePartMaterial, METAL, PartBuilder, type PartMaterial } from './parts';

/** Bots are black iron with red eyes; bright metal is reserved for players. */
const M = { ...METAL, rust: 0x35303a, copper: 0x403a46, iron: 0x2c2932, brass: 0x5a4a44, gold: 0x6d5a4c, steel: 0x6d707c };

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

const cache = new Map<string, THREE.BufferGeometry>();
function geo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = make()));
  return g;
}

export class BotModel {
  readonly root = new THREE.Group();
  private readonly look: PartMaterial = makePartMaterial();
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
      this.body = this.mesh(geo('gb', gunnerBody), this.root);
      for (const x of [0.2, -0.2]) {
        const leg = this.mesh(geo('gl', gunnerLeg), this.root);
        leg.position.set(x, 0.5, 0);
        this.legs.push(leg);
      }
    }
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
      this.legs[0].rotation.x = Math.sin(this.walk) * 0.6;
      this.legs[1].rotation.x = -Math.sin(this.walk) * 0.6;
    }

    // Drops in from above, then crouches back and glows before it strikes.
    this.root.position.y = bot.state === 'spawn' ? (bot.timer / SPAWN_TIME) ** 2 * 9 : 0;
    const charging = bot.state === 'windup';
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
