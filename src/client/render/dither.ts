import * as THREE from 'three';

/** See-through the 32-bit way: a checkerboard of solid pixels instead of blending. */
function ditherMaterial(color: number, body: string, uniforms: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, ...uniforms },
    vertexShader: `varying vec3 vWorld; varying vec3 vN;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz;
        vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uTime; varying vec3 vWorld; varying vec3 vN;
      ${Object.keys(uniforms).map((u) => `uniform ${typeof uniforms[u].value === 'number' ? 'float' : 'vec2'} ${u};`).join('\n')}
      float checker() { return mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0); }
      void main() { ${body} }`,
    depthWrite: false,
  });
}

/** Energy bubble around a robot. */
export function shieldBubble(): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  return new THREE.Mesh(
    new THREE.SphereGeometry(1.35, 16, 10),
    ditherMaterial(0x4ff2ff, `
      float rim = 1.0 - abs(vN.z);
      if (rim < 0.35 || (rim < 0.72 && checker() < 0.5)) discard;
      gl_FragColor = vec4(uColor * (0.6 + rim * 1.2), 1.0);`),
  );
}

/** Scalding steam closing in: everything outside `uRadius` boils. */
export class SteamZone {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor(private readonly width: number, private readonly height: number) {
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      ditherMaterial(0xff7a5c, `
        float d = distance(vWorld.xz, uCenter) - uRadius;
        if (d < 0.0) discard;
        float swirl = sin(vWorld.x * 1.7 + uTime * 2.0) + sin(vWorld.z * 2.1 - uTime * 1.6) + sin((vWorld.x + vWorld.z) * 1.1 + uTime);
        if (d > 0.22 && (checker() < 0.5 || swirl < -0.6)) discard;
        gl_FragColor = vec4(d < 0.22 ? vec3(1.6, 0.5, 0.25) : uColor * (0.75 + swirl * 0.12), 1.0);`,
        { uCenter: { value: new THREE.Vector2(width / 2, height / 2) }, uRadius: { value: 99 } }),
    );
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.set(width / 2, 0.06, height / 2);
  }

  update(radius: number, time: number, puff: (x: number, z: number) => void): void {
    this.mesh.visible = Number.isFinite(radius);
    if (!this.mesh.visible) return;
    this.mesh.material.uniforms.uRadius.value = radius;
    this.mesh.material.uniforms.uTime.value = time;
    for (let i = 0; i < 2; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = radius + Math.random() * 5;
      const x = this.width / 2 + Math.cos(a) * r;
      const z = this.height / 2 + Math.sin(a) * r;
      if (x > 0 && z > 0 && x < this.width && z < this.height) puff(x, z);
    }
  }
}
