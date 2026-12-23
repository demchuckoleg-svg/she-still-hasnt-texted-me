import * as THREE from 'three';
import type { ProjectileKind } from '../../shared/sim/types';
import { METAL, PartBuilder } from './parts';

export interface ShotLook {
  kind: ProjectileKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: number;
}

/** Length, height and width of each kind of shot. Saws and discs have their own mesh. */
const SHOT_SIZE: Record<Exclude<ProjectileKind, 'saw' | 'disc'>, [number, number, number]> = {
  rivet: [0.55, 0.14, 0.14], bolt: [0.42, 0.3, 0.3], orb: [0.44, 0.44, 0.44], hook: [0.5, 0.22, 0.4], slug: [0.34, 0.12, 0.12],
  shell: [0.5, 0.46, 0.46], lance: [2.2, 0.14, 0.14], punch: [0.5, 0.7, 1.2], rocket: [0.46, 0.2, 0.2],
  hail: [0.62, 0.1, 0.1], flame: [0.42, 0.42, 0.42], mortar: [0.62, 0.62, 0.62], needle: [0.7, 0.09, 0.09], frost: [0.44, 0.44, 0.44],
};

interface Arc {
  a: THREE.Vector3;
  b: THREE.Vector3;
  life: number;
  color: THREE.Color;
  forks: number;
}

const MAX_SPARKS = 500;
const MAX_PUFFS = 160;
const MAX_SHOTS = 260;
const MAX_SAWS = 40;
const MAX_ARC_POINTS = 2400;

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
const tmpPoint = new THREE.Vector3();
const spread = (n: number) => (Math.random() - 0.5) * 2 * n;

/** Sparks, scrap, steam, projectiles and short light bursts. Purely visual, so plain Math.random is fine. */
export class Effects {
  readonly group = new THREE.Group();
  private sparks: Particle[] = [];
  private puffs: Particle[] = [];
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly puffMesh: THREE.InstancedMesh;
  private readonly shotMesh: THREE.InstancedMesh;
  private readonly sawMesh: THREE.InstancedMesh;
  private arcs: Arc[] = [];
  private readonly arcLines: THREE.LineSegments;
  private readonly arcPos = new THREE.BufferAttribute(new Float32Array(MAX_ARC_POINTS * 3), 3);
  private readonly arcColor = new THREE.BufferAttribute(new Float32Array(MAX_ARC_POINTS * 3), 3);
  private time = 0;
  private readonly lights: THREE.PointLight[] = [];
  private nextLight = 0;

  constructor() {
    const glow = new THREE.MeshBasicMaterial();
    this.sparkMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), glow, MAX_SPARKS);
    this.puffMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial(), MAX_PUFFS,
    );
    this.shotMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), glow, MAX_SHOTS);
    this.sawMesh = new THREE.InstancedMesh(
      new PartBuilder().gear(0.42, 12, 0.08, 0, 0, 0, METAL.steel, { rx: Math.PI / 2 }).build(), new THREE.MeshLambertMaterial(), MAX_SAWS,
    );
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', this.arcPos);
    arcGeo.setAttribute('color', this.arcColor);
    this.arcLines = new THREE.LineSegments(arcGeo, new THREE.LineBasicMaterial({ vertexColors: true }));
    this.arcLines.frustumCulled = false;
    this.group.add(this.arcLines);
    for (const m of [this.sparkMesh, this.puffMesh, this.shotMesh, this.sawMesh]) {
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

  /** A jagged, re-striking bolt of electricity. */
  arc(a: THREE.Vector3, b: THREE.Vector3, power = 1, color = 0x6fdcff): void {
    if (this.arcs.length > 90) return;
    this.arcs.push({
      a: a.clone(), b: b.clone(), life: 0.05 + 0.07 * power, forks: power > 0.6 ? 2 : 1,
      color: new THREE.Color(color).multiplyScalar(1.4 + power * 2.2),
    });
  }

  /** Lightning along the floor plane, between two sim points. */
  bolt(x: number, y: number, x2: number, y2: number): void {
    const a = new THREE.Vector3(x, 0.8, y);
    const b = new THREE.Vector3(x2, 0.8, y2);
    for (let i = 0; i < 3; i++) this.arc(a, b, 1.2);
    this.light(x2, 1, y2, 0x66d8ff, 18);
  }

  /** A magnetised part slamming home. */
  snap(at: THREE.Vector3): void {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      this.spark(at.x, at.y, at.z, Math.cos(a) * 5, spread(3) + 1, Math.sin(a) * 5, i % 3 ? 0x7fe6ff : 0xffd27a, 3, 0.07, 0.3);
    }
    for (let i = 0; i < 3; i++) this.puff(at.x, at.y, at.z, 0.16, 0xe6e0da, 0.6, 1.2);
    this.light(at.x, at.y + 0.3, at.z + 0.5, 0x8fe8ff, 34);
  }

  /** The replaced part tearing loose. */
  eject(at: THREE.Vector3): void {
    for (let i = 0; i < 12; i++) {
      this.spark(at.x, at.y, at.z, spread(4), 2 + Math.random() * 4, spread(4), i % 2 ? 0xd19a3a : 0x9aa0ae, 0.9, 0.12, 0.6);
    }
  }

  shockwave(x: number, z: number, radius: number): void {
    const centre = new THREE.Vector3(x, 0.7, z);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + Math.random() * 0.3;
      const rim = new THREE.Vector3(x + Math.cos(a) * radius, 0.3, z + Math.sin(a) * radius);
      this.arc(centre, rim, 1.3, 0xb98cff);
      this.puff(rim.x, 0.2, rim.z, 0.34, 0xc9b8e0, 0.4, 0.8);
    }
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2;
      this.spark(x, 0.5, z, Math.cos(a) * radius * 4, 1, Math.sin(a) * radius * 4, 0xb06bff, 3, 0.12, 0.26);
    }
    this.light(x, 1.2, z, 0xb06bff, 50);
  }

  /** An explosion that shows its true reach. */
  blast(x: number, z: number, radius: number): void {
    const n = Math.round(18 + radius * 12);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.spark(x, 0.5, z, Math.cos(a) * radius * 4.2, 1.5, Math.sin(a) * radius * 4.2, i % 2 ? 0xff7a26 : 0xffc04a, 3, 0.15, 0.24);
      if (i % 3 === 0) this.puff(x + Math.cos(a) * radius * 0.7, 0.4, z + Math.sin(a) * radius * 0.7, 0.2 + radius * 0.14, i % 2 ? 0x6a5a55 : 0xffb27a, 1.4, 1);
    }
    this.light(x, 1.2, z, 0xff8a30, 22 + radius * 14);
  }

  /** Green sparks for repairs, orange for Overclock. */
  aura(x: number, z: number, color: number): void {
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spark(x + Math.cos(a) * 0.7, 0.2, z + Math.sin(a) * 0.7, 0, 5 + Math.random() * 4, 0, color, 2.6, 0.1, 0.6);
    }
    this.light(x, 1, z, color, 26);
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
    this.time += dt;
    this.drawArcs(dt);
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

  private drawArcs(dt: number): void {
    this.arcs = this.arcs.filter((a) => (a.life -= dt) > 0);
    const from = new THREE.Vector3();
    const to = new THREE.Vector3();
    let n = 0;
    for (const arc of this.arcs) {
      const length = arc.a.distanceTo(arc.b);
      const steps = Math.max(3, Math.min(10, Math.ceil(length * 4)));
      const wild = Math.min(0.3, 0.06 + length * 0.09);
      for (let f = 0; f < arc.forks; f++) {
        from.copy(arc.a);
        for (let i = 1; i <= steps && n + 2 <= MAX_ARC_POINTS; i++) {
          to.lerpVectors(arc.a, arc.b, i / steps);
          if (i < steps) to.set(to.x + spread(wild), to.y + spread(wild), to.z + spread(wild));
          for (const p of [from, to]) {
            this.arcPos.setXYZ(n, p.x, p.y, p.z);
            this.arcColor.setXYZ(n++, arc.color.r, arc.color.g, arc.color.b);
          }
          from.copy(to);
        }
      }
    }
    this.arcLines.geometry.setDrawRange(0, n);
    this.arcPos.needsUpdate = this.arcColor.needsUpdate = true;
  }

  drawShots(shots: readonly ShotLook[]): void {
    let n = 0;
    let saws = 0;
    for (const p of shots) {
      dummy.position.set(p.x, 0.85, p.y);
      if (p.kind === 'saw' || p.kind === 'disc') {
        if (saws >= MAX_SAWS) continue;
        dummy.rotation.set(0, this.time * 26, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        this.sawMesh.setMatrixAt(saws, dummy.matrix);
        this.sawMesh.setColorAt(saws++, tmp.set(p.color).multiplyScalar(1.6).addScalar(0.5));
        if (Math.random() < 0.5) this.spark(p.x, 0.8, p.y, spread(2), 1.5, spread(2), p.color, 2.2, 0.07, 0.2);
        continue;
      }
      if (n >= MAX_SHOTS) continue;
      if (p.kind === 'flame') {
        // Fire is particles all the way through; a solid box would look like a brick.
        this.spark(p.x + spread(0.2), 0.8, p.y + spread(0.2), p.vx * 0.3 + spread(1), 1 + spread(1), p.vy * 0.3 + spread(1), Math.random() < 0.5 ? 0xffc04a : p.color, 3, 0.2, 0.2);
        continue;
      }
      const spin = p.kind === 'orb' || p.kind === 'frost' || p.kind === 'mortar' ? this.time * 14 : 0;
      dummy.rotation.set(spin, -Math.atan2(p.vy, p.vx), spin);
      dummy.scale.set(...SHOT_SIZE[p.kind]);
      dummy.updateMatrix();
      this.shotMesh.setMatrixAt(n, dummy.matrix);
      this.shotMesh.setColorAt(n++, tmp.set(p.color).multiplyScalar(2.6));
      if (p.kind === 'rocket' && Math.random() < 0.7) this.puff(p.x, 0.85, p.y, 0.14, 0xb8aaa0, 0.4, 0.15);
      if (p.kind === 'mortar' && Math.random() < 0.5) this.puff(p.x, 0.85, p.y, 0.18, 0x9a8fb0, 0.4, 0.15);
      if (p.kind === 'frost' && Math.random() < 0.6) this.spark(p.x, 0.85, p.y, spread(1.5), 1, spread(1.5), 0xc9f6ff, 2, 0.09, 0.3);
      if (p.kind === 'orb' && Math.random() < 0.6) {
        this.arc(dummy.position, tmpPoint.set(p.x + spread(0.7), 0.85 + spread(0.5), p.y + spread(0.7)), 0.4);
      }
    }
    this.commit(this.shotMesh, n);
    this.commit(this.sawMesh, saws);
  }

  /** Something burning or freezing, a few particles at a time. */
  ailing(x: number, z: number, height: number, burning: boolean, slowed: boolean): void {
    if (burning && Math.random() < 0.35) this.spark(x + spread(0.4), height * (0.4 + Math.random() * 0.6), z + spread(0.4), spread(0.5), 2.4, spread(0.5), Math.random() < 0.5 ? 0xff8a2b : 0xffd04a, 2.6, 0.14, 0.35);
    if (slowed && Math.random() < 0.25) this.spark(x + spread(0.5), height * Math.random(), z + spread(0.5), spread(0.3), 0.4, spread(0.3), 0xa8f0ff, 2.4, 0.12, 0.45);
  }

  private commit(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}
