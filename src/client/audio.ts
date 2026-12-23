import { store } from './ui/dom';

interface Voice {
  /** Pitch at the start and end, in Hz. */
  tone?: [number, number, OscillatorType];
  /** Noise filter at the start and end, in Hz. */
  noise?: [number, number];
  time: number;
  gain: number;
}

const VOICES = {
  rivet: { noise: [2600, 300], tone: [190, 60, 'square'], time: 0.16, gain: 0.32 },
  arc: { noise: [5200, 1800], tone: [900, 180, 'sawtooth'], time: 0.18, gain: 0.16 },
  saw: { tone: [520, 780, 'sawtooth'], noise: [4000, 6000], time: 0.2, gain: 0.13 },
  shell: { tone: [150, 45, 'triangle'], noise: [900, 120], time: 0.3, gain: 0.5 },
  lance: { tone: [1500, 240, 'sawtooth'], noise: [7000, 1500], time: 0.26, gain: 0.18 },
  fist: { tone: [120, 50, 'square'], noise: [1400, 200], time: 0.14, gain: 0.34 },
  hail: { noise: [3600, 900], tone: [260, 120, 'square'], time: 0.22, gain: 0.24 },
  flame: { noise: [900, 2200], time: 0.3, gain: 0.3 },
  mortar: { tone: [110, 38, 'triangle'], noise: [600, 90], time: 0.42, gain: 0.6 },
  disc: { tone: [760, 420, 'sawtooth'], noise: [5200, 3000], time: 0.22, gain: 0.14 },
  needle: { noise: [6200, 2600], tone: [1100, 500, 'square'], time: 0.1, gain: 0.13 },
  frost: { tone: [1500, 620, 'triangle'], noise: [7200, 3400], time: 0.24, gain: 0.2 },
  zap: { tone: [420, 130, 'square'], time: 0.14, gain: 0.12 },
  tick: { noise: [3400, 1200], time: 0.05, gain: 0.14 },
  dash: { noise: [700, 3600], time: 0.22, gain: 0.28 },
  hit: { noise: [3000, 900], tone: [320, 150, 'square'], time: 0.06, gain: 0.11 },
  hurt: { tone: [220, 70, 'sawtooth'], noise: [1200, 200], time: 0.18, gain: 0.3 },
  pop: { noise: [1800, 140], tone: [240, 50, 'triangle'], time: 0.24, gain: 0.34 },
  boom: { noise: [900, 60], tone: [110, 30, 'triangle'], time: 0.55, gain: 0.6 },
  snap: { tone: [1300, 210, 'square'], noise: [6000, 700], time: 0.13, gain: 0.24 },
  good: { tone: [420, 1050, 'triangle'], time: 0.32, gain: 0.26 },
} as const satisfies Record<string, Voice>;

const HEARING = 16;
const MAX_VOICES = 18;

/** Small synthesised effects, so there is nothing to download. */
export class Sound {
  muted = store.get('local', 'muted') === '1';
  private ctx: AudioContext | null = null;
  private out: AudioNode | null = null;
  private hiss: AudioBuffer | null = null;
  private playing = 0;
  private readonly lastAt = new Map<string, number>();

  constructor() {
    // Browsers only allow sound after a real tap or key press.
    const unlock = () => {
      if (!this.muted) this.start();
    };
    for (const e of ['pointerup', 'keydown']) window.addEventListener(e, unlock);
  }

  toggle(): void {
    this.muted = !this.muted;
    store.set('local', 'muted', this.muted ? '1' : null);
    if (this.muted) void this.ctx?.suspend();
    else this.start();
  }

  private start(): void {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext());
      const squash = ctx.createDynamicsCompressor();
      const master = ctx.createGain();
      master.gain.value = 0.5;
      squash.connect(master).connect(ctx.destination);
      this.out = squash;
      this.hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = this.hiss.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** `distance` in world units; far things are quieter, very far ones silent. */
  play(name: keyof typeof VOICES, distance = 0): void {
    const { ctx, out } = this;
    if (this.muted || !ctx || !out || ctx.state !== 'running' || distance > HEARING || this.playing >= MAX_VOICES) return;
    const now = ctx.currentTime;
    // Many identical hits in one instant would only add up to noise.
    if (now - (this.lastAt.get(name) ?? -1) < 0.035) return;
    this.lastAt.set(name, now);
    const v: Voice = VOICES[name];
    const vary = 0.92 + Math.random() * 0.16;
    const env = ctx.createGain();
    env.gain.setValueAtTime(v.gain * (1 - distance / HEARING) ** 1.5, now);
    env.gain.exponentialRampToValueAtTime(0.0008, now + v.time);
    env.connect(out);
    const sources: AudioScheduledSourceNode[] = [];
    if (v.tone) {
      const osc = ctx.createOscillator();
      osc.type = v.tone[2];
      osc.frequency.setValueAtTime(v.tone[0] * vary, now);
      osc.frequency.exponentialRampToValueAtTime(v.tone[1] * vary, now + v.time);
      osc.connect(env);
      sources.push(osc);
    }
    if (v.noise) {
      const src = ctx.createBufferSource();
      src.buffer = this.hiss;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(v.noise[0] * vary, now);
      filter.frequency.exponentialRampToValueAtTime(v.noise[1], now + v.time);
      src.connect(filter).connect(env);
      sources.push(src);
    }
    this.playing++;
    sources[0].onended = () => {
      this.playing--;
      env.disconnect();
    };
    for (const s of sources) {
      if (s instanceof AudioBufferSourceNode) s.start(now, Math.random() * 0.5);
      else s.start(now);
      s.stop(now + v.time);
    }
  }
}
