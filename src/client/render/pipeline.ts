import * as THREE from 'three';
import { BOT_OUTLINE } from './parts';

/** Target size of the drawn image along its shorter side, in pixels; the browser then scales it up with hard edges. */
const TARGET_LINES = 300;
const PITCH = (54 * Math.PI) / 180;

const POST_FRAGMENT = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uPixel;
uniform float uDepthRange;
uniform vec3 uTeams[9];
varying vec2 vUv;

float depthAt(vec2 o) { return texture2D(tDepth, vUv + o * uPixel).r * uDepthRange; }

vec3 brightAt(vec2 o) {
  vec3 c = texture2D(tColor, vUv + o * uPixel).rgb;
  return max(c - 0.95, 0.0);
}

float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }

void main() {
  vec3 c = texture2D(tColor, vUv).rgb;

  // Dark outline just inside every silhouette, so shapes read like drawn sprites.
  float d = depthAt(vec2(0.0));
  float step1 = max(max(depthAt(vec2(1.0, 0.0)), depthAt(vec2(-1.0, 0.0))),
                    max(depthAt(vec2(0.0, 1.0)), depthAt(vec2(0.0, -1.0)))) - d;
  float glowing = smoothstep(0.9, 1.4, max(c.r, max(c.g, c.b)));
  c *= mix(1.0, 0.2, smoothstep(0.3, 0.5, step1) * (1.0 - glowing));

  // Player-coloured outline just outside each robot, so they lift off the background.
  if (texture2D(tColor, vUv).a > 0.95) {
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7853982;
      vec2 o = floor(vec2(cos(a), sin(a)) * 1.3 + 0.5);
      float mark = texture2D(tColor, vUv + o * uPixel).a;
      if (mark > 0.95 || depthAt(o) > d + 0.4) continue;
      int slot = int((1.0 - mark) * 16.0 - 0.5);
      for (int s = 0; s < 9; s++) if (s == slot) c = uTeams[s] * 0.92;
    }
  }

  // Cheap glow: two rings of taps around bright pixels.
  vec3 glow = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7853982;
    vec2 dir = vec2(cos(a), sin(a));
    glow += min(brightAt(dir * 1.8), 1.5) * 0.09 + min(brightAt(dir * 4.2), 1.5) * 0.05;
  }
  c += glow;

  // Filmic curve, then a warm grade.
  c *= 1.12;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.06);
  c *= vec3(1.02, 1.0, 0.98);
  vec2 q = vUv - 0.5;
  c *= 1.0 - dot(q, q) * 0.55;

  // Few colour steps with ordered dithering between them.
  float levels = 17.0;
  c = floor(c * levels + bayer4(gl_FragCoord.xy)) / levels;
  gl_FragColor = vec4(c, 1.0);
}`;

/** Draws the scene small, outlines and dithers it, and puts it on a hard-edged canvas. */
export class Pipeline {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 90);
  /** World units visible from top to bottom of the screen. */
  viewHeight = 12;
  private readonly target: THREE.WebGLRenderTarget;
  private readonly postScene = new THREE.Scene();
  private readonly postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly post: THREE.ShaderMaterial;
  private readonly focus = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private lines = TARGET_LINES;
  private width = 1;
  private height = 1;

  constructor(readonly canvas: HTMLCanvasElement, teamColors: readonly number[]) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType),
    });
    this.post = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.target.texture },
        tDepth: { value: this.target.depthTexture },
        uPixel: { value: new THREE.Vector2() },
        uTeams: { value: [...teamColors, BOT_OUTLINE].map((c) => new THREE.Color(c)) },
        uDepthRange: { value: this.camera.far - this.camera.near },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: POST_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post));
    this.camera.rotation.x = -PITCH;
    this.camera.updateMatrixWorld();
    this.camera.matrixWorld.extractBasis(this.right, this.up, new THREE.Vector3());
    this.resize();
  }

  resize(): void {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    // Whole-number upscale in device pixels keeps every drawn pixel the same size.
    const dpr = window.devicePixelRatio || 1;
    const scale = Math.max(1, Math.round((Math.min(this.width, this.height) * dpr) / TARGET_LINES));
    const w = Math.ceil((this.width * dpr) / scale);
    const h = Math.ceil((this.height * dpr) / scale);
    this.lines = h;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = `${(w * scale) / dpr}px`;
    this.canvas.style.height = `${(h * scale) / dpr}px`;
    this.target.setSize(w, h);
    this.post.uniforms.uPixel.value.set(1 / w, 1 / h);
  }

  /** World units of floor visible from top to bottom; more than viewHeight because the camera is tilted. */
  get groundDepth(): number {
    return this.viewHeight / Math.sin(PITCH);
  }

  get aspect(): number {
    return this.width / this.height;
  }

  /** Aims the camera at a ground point, snapped to whole drawn pixels so nothing shimmers. */
  lookAt(x: number, y: number, z: number): void {
    const halfH = this.viewHeight / 2;
    const halfW = halfH * this.aspect;
    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    const texel = this.viewHeight / this.lines;
    this.focus.set(x, y, z);
    const r = this.focus.dot(this.right);
    const u = this.focus.dot(this.up);
    this.focus.addScaledVector(this.right, Math.round(r / texel) * texel - r);
    this.focus.addScaledVector(this.up, Math.round(u / texel) * texel - u);
    this.camera.position.set(0, Math.sin(PITCH), Math.cos(PITCH)).multiplyScalar(40).add(this.focus);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  render(scene: THREE.Scene): void {
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);
  }

  /** World point to CSS pixels. */
  project(x: number, y: number, z: number): { x: number; y: number } {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height };
  }

  /** CSS pixels to the point on the horizontal plane at `height`. */
  unproject(sx: number, sy: number, height: number): { x: number; z: number } {
    const o = new THREE.Vector3((sx / this.width) * 2 - 1, 1 - (sy / this.height) * 2, -1).unproject(this.camera);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const t = (height - o.y) / dir.y;
    return { x: o.x + dir.x * t, z: o.z + dir.z * t };
  }
}
