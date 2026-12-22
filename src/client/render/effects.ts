import * as THREE from 'three';
import type { Projectile } from '../../shared/sim/types';

const MAX_SPARKS = 500;
const MAX_PUFFS = 160;
const MAX_SHOTS = 260;

interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number;
  maxLife: number;
  size: number;
  gravity: number;
  color: THREE.Color;
  spin: number;
}

const dummy = new THREE.Object3D();
const tmp = new THREE.Color();
const spread = (n: number) => (Math.random() - 0.5) * 2 * n;

/** Sparks, scrap, steam, projectiles and short light bursts. Purely visual, so plain Math.random is fine. */
export class Effects {
  readonly group = new THREE.Group();
  private sparks: Particle[] = [];
  private puffs: Particle[] = [];
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly puffMesh: THREE.InstancedMesh;
  private readonly shotMesh: THREE.InstancedMesh;
  private readonly lights: THREE.PointLight[] = [];
  private nextLight = 0;

  constructor() {
    const glow = new THREE.MeshBasicMaterial();
    this.sparkMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), glow, MAX_SPARKS);
    this.puffMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial(), MAX_PUFFS,
    );
    this.shotMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), glow, MAX_SHOTS);
    for (const m of [this.sparkMesh, this.puffMesh, this.shotMesh]) {
      m.frustumCulled = false;
      m.count = 0;
      m.setColorAt(0, tmp.set(0xffffff));
      this.group.add(m);
    }
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 7, 1.5);
      this.lights.push(l);
      this.group.add(l);
    }
  }

  private light(x: number, y: number, z: number, color: number, power: number): void {
    const l = this.lights[this.nextLight++ % this.lights.length];
    l.position.set(x, y, z);
    l.color.set(color);
    l.intensity = power;
  }

  private spark(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: number, boost: number, size: number, life: number): void {
    if (this.sparks.length >= MAX_SPARKS) return;
    this.sparks.push({
      x, y, z, vx, vy, vz, life, maxLife: life, size, gravity: 13,
      color: new THREE.Color(color).multiplyScalar(boost), spin: spread(10),
    });
  }

  puff(x: number, y: number, z: number, size: number, shade = 0xcfc4bc, up = 1.1, drift = 0.25): void {
    if (this.puffs.length >= MAX_PUFFS) return;
    const life = 0.6 + Math.random() * 0.5;
    this.puffs.push({
      x, y, z, vx: spread(drift), vy: up * (0.7 + Math.random() * 0.6), vz: spread(drift),
      life, maxLife: life, size, gravity: 0, color: new THREE.Color(shade), spin: 0,
    });
  }

  muzzle(x: number, z: number, angle: number, hostile: boolean): void {
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    for (let i = 0; i < 9; i++) {
      const s = 4 + Math.random() * 7;
      this.spark(x, 0.85, z, dx * s + spread(2.2), spread(1.5) + 1, dz * s + spread(2.2), hostile ? 0xff4a35 : 0xffb03a, 3, 0.1, 0.16);
    }
    for (let i = 0; i < 3; i++) this.puff(x + dx * 0.2 * i, 0.85, z + dz * 0.2 * i, 0.2, 0xb8aaa0, 0.8);
    this.light(x, 1, z, hostile ? 0xff5a40 : 0xffb050, 16);
  }

  impact(x: number, z: number, angle: number, color: number): void {
    for (let i = 0; i < 5; i++) {
      this.spark(x, 0.8, z, -Math.cos(angle) * 3 + spread(3), 1 + Math.random() * 3, -Math.sin(angle) * 3 + spread(3), color, 2.4, 0.07, 0.28);
    }
  }

  explode(x: number, z: number, big: boolean): void {
    const n = big ? 46 : 20;
    const metals = [0xd19a3a, 0xb9592f, 0x9aa0ae, 0x5c5a66];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 2 + Math.random() * (big ? 8 : 5);
      const hot = i % 2 === 0;
      this.spark(
        x, 0.6, z, Math.cos(a) * s, 2 + Math.random() * 6, Math.sin(a) * s,
        hot ? 0xff9a30 : metals[i % 4], hot ? 2.6 : 0.8, hot ? 0.09 : 0.1 + Math.random() * 0.13, 0.4 + Math.random() * 0.5,
      );
    }
    for (let i = 0; i < (big ? 14 : 6); i++) {
      this.puff(x + spread(0.4), 0.4 + Math.random() * 0.6, z + spread(0.4), big ? 0.5 : 0.34, i % 2 ? 0x6a5a55 : 0xc9b8aa, 1.4, 1.4);
    }
    this.light(x, 1.2, z, 0xff8a30, big ? 60 : 30);
  }

  update(dt: number): void {
    const step = (p: Particle) => {
      p.life -= dt;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.gravity && p.y < 0.05) {
        p.y = 0.05;
        p.vy *= -0.4;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
      return p.life > 0;
    };
    this.sparks = this.sparks.filter(step);
    this.puffs = this.puffs.filter(step);

    this.sparks.forEach((p, i) => {
      const k = p.life / p.maxLife;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.life * p.spin, p.life * p.spin, 0);
      dummy.scale.setScalar(p.size * (0.4 + 0.6 * k));
      dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, dummy.matrix);
      this.sparkMesh.setColorAt(i, tmp.copy(p.color).multiplyScalar(0.35 + 0.65 * k));
    });
    this.puffs.forEach((p, i) => {
      const t = 1 - p.life / p.maxLife;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      // Swells quickly, then shrinks away. No transparency, like the old hardware.
      dummy.scale.setScalar(p.size * Math.sin(Math.min(1, t * 1.2 + 0.18) * Math.PI) + 0.001);
      dummy.updateMatrix();
      this.puffMesh.setMatrixAt(i, dummy.matrix);
      this.puffMesh.setColorAt(i, p.color);
    });
    this.commit(this.sparkMesh, this.sparks.length);
    this.commit(this.puffMesh, this.puffs.length);
    for (const l of this.lights) l.intensity *= Math.exp(-14 * dt);
  }

  drawShots(shots: readonly Projectile[], ahead: number): void {
    const n = Math.min(shots.length, MAX_SHOTS);
    for (let i = 0; i < n; i++) {
      const p = shots[i];
      const bolt = p.kind === 'bolt';
      dummy.position.set(p.x + p.vx * ahead, 0.8, p.y + p.vy * ahead);
      dummy.rotation.set(0, -Math.atan2(p.vy, p.vx), 0);
      if (bolt) dummy.scale.set(0.42, 0.3, 0.3);
      else dummy.scale.set(0.5, 0.12, 0.12);
      dummy.updateMatrix();
      this.shotMesh.setMatrixAt(i, dummy.matrix);
      this.shotMesh.setColorAt(i, tmp.set(bolt ? 0xff3a2a : 0xffc04a).multiplyScalar(2.6));
    }
    this.commit(this.shotMesh, n);
  }

  private commit(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}
