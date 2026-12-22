/**
 * The one description of everything sent in binary. Encoder and decoder both walk these
 * tables, so they cannot disagree about layout.
 */

type Codec = 'u8' | 'u16' | 'u32' | 'f32' | 'pos' | 'vel' | 'angle' | 'time' | 'hp';

const BYTES: Record<Codec, number> = { u8: 1, u16: 2, u32: 4, f32: 4, pos: 2, vel: 2, angle: 2, time: 2, hp: 2 };
const TURN = Math.PI * 2;
const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

/** Value to the whole number that travels. Comparing these is how changes are detected. */
function quantize(c: Codec, v: number): number {
  switch (c) {
    case 'u8': return clampInt(v, 0, 255);
    case 'u16': return clampInt(v, 0, 65535);
    case 'u32': return clampInt(v, 0, 4294967295);
    case 'f32': return Math.fround(v);
    case 'pos': return clampInt((v + 4) * 1024, 0, 65535);
    case 'vel': return clampInt(v * 500, -32768, 32767);
    case 'angle': return Math.round((((v % TURN) + TURN) % TURN) / TURN * 65536) & 0xffff;
    case 'time': return clampInt(v * 1000, 0, 65535);
    case 'hp': return clampInt(Math.ceil(v * 10), 0, 65535);
  }
}

function restore(c: Codec, q: number): number {
  switch (c) {
    case 'pos': return q / 1024 - 4;
    case 'vel': return q / 500;
    case 'angle': return (q / 65536) * TURN;
    case 'time': return q / 1000;
    case 'hp': return q / 10;
    default: return q;
  }
}

export class Writer {
  private view = new DataView(new ArrayBuffer(4096));
  private at = 0;

  put(c: Codec, q: number): void {
    if (this.at + 4 > this.view.byteLength) {
      const bigger = new Uint8Array(this.view.byteLength * 2);
      bigger.set(new Uint8Array(this.view.buffer));
      this.view = new DataView(bigger.buffer);
    }
    const v = this.view;
    if (c === 'f32') v.setFloat32(this.at, q);
    else if (c === 'vel') v.setInt16(this.at, q);
    else if (BYTES[c] === 1) v.setUint8(this.at, q);
    else if (BYTES[c] === 2) v.setUint16(this.at, q);
    else v.setUint32(this.at, q);
    this.at += BYTES[c];
  }

  /** Overwrites an earlier u16, for counts only known afterwards. */
  patch16(at: number, value: number): void {
    this.view.setUint16(at, value);
  }

  get length(): number {
    return this.at;
  }

  finish(): Uint8Array<ArrayBuffer> {
    return new Uint8Array((this.view.buffer as ArrayBuffer).slice(0, this.at));
  }
}

export class Reader {
  private at = 0;
  private readonly view: DataView;

  constructor(bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get(c: Codec): number {
    const at = this.at;
    this.at += BYTES[c];
    if (c === 'f32') return this.view.getFloat32(at);
    if (c === 'vel') return this.view.getInt16(at);
    if (BYTES[c] === 1) return this.view.getUint8(at);
    if (BYTES[c] === 2) return this.view.getUint16(at);
    return this.view.getUint32(at);
  }
}

export type Fields = Readonly<Record<string, Codec>>;
export type RecordOf<F extends Fields> = { -readonly [K in keyof F]: number };

export function writeAll<F extends Fields>(w: Writer, fields: F, value: RecordOf<F>): void {
  for (const k in fields) w.put(fields[k], quantize(fields[k], value[k]));
}

export function readAll<F extends Fields>(r: Reader, fields: F): RecordOf<F> {
  const out = {} as RecordOf<F>;
  for (const k in fields) out[k] = restore(fields[k], r.get(fields[k]));
  return out;
}

/** Sender's memory of one kind of entity, as last sent to one client. */
export class TableWriter<F extends Fields> {
  private readonly keys: (keyof F & string)[];
  private sent = new Map<number, number[]>();

  constructor(private readonly fields: F) {
    this.keys = Object.keys(fields);
    if (this.keys.length > 16) throw new Error('A table holds at most 16 fields');
  }

  reset(): void {
    this.sent.clear();
  }

  /** Writes what vanished, then only the fields that changed. */
  write(w: Writer, rows: readonly { id: number; row: RecordOf<F> }[]): void {
    const live = new Set(rows.map((r) => r.id));
    const gone = [...this.sent.keys()].filter((id) => !live.has(id));
    w.put('u16', gone.length);
    for (const id of gone) {
      w.put('u16', id);
      this.sent.delete(id);
    }
    const countAt = w.length;
    w.put('u16', 0);
    let count = 0;
    for (const { id, row } of rows) {
      const next = this.keys.map((k) => quantize(this.fields[k], row[k]));
      const prev = this.sent.get(id);
      let mask = 0;
      for (let i = 0; i < next.length; i++) if (!prev || prev[i] !== next[i]) mask |= 1 << i;
      if (!mask) continue;
      w.put('u16', id);
      w.put('u16', mask);
      for (let i = 0; i < next.length; i++) if (mask & (1 << i)) w.put(this.fields[this.keys[i]], next[i]);
      this.sent.set(id, next);
      count++;
    }
    w.patch16(countAt, count);
  }
}

export class TableReader<F extends Fields> {
  private readonly keys: (keyof F & string)[];
  private rows = new Map<number, RecordOf<F>>();

  constructor(private readonly fields: F) {
    this.keys = Object.keys(fields);
  }

  reset(): void {
    this.rows.clear();
  }

  /** Returns the full current set. Rows are replaced, never mutated, so old snapshots stay valid. */
  read(r: Reader): ReadonlyMap<number, RecordOf<F>> {
    const next = new Map(this.rows);
    for (let n = r.get('u16'); n > 0; n--) next.delete(r.get('u16'));
    for (let n = r.get('u16'); n > 0; n--) {
      const id = r.get('u16');
      const mask = r.get('u16');
      const row = { ...next.get(id) } as RecordOf<F>;
      this.keys.forEach((k, i) => {
        if (mask & (1 << i)) row[k] = restore(this.fields[k], r.get(this.fields[k]));
      });
      next.set(id, row);
    }
    return (this.rows = next);
  }
}
