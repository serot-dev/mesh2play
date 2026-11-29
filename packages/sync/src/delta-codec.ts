// Mesh2Play — developed by Serot.Dev — MIT License
import type { DeltaPacket, EntityState } from './replicator';

/**
 * How one field travels. Give a type to the fields you send often and both
 * sides agree on it without sending names or tags:
 *
 * - `'int'`: integer, zigzag varint (1 byte for -64..63).
 * - `{ step }`: a quantized number (positions, angles): sent as the integer
 *   `round(value / step)`. Use the same step you pass to `quantize()`.
 * - `'f32'` / `'f64'`: raw floats.
 * - `'bool'`, `'str'`.
 *
 * Fields that are not in the schema still work: they carry their name and a
 * one-byte type tag.
 */
export type FieldCodec = 'int' | 'f32' | 'f64' | 'bool' | 'str' | { step: number };

/** Field name → codec. Order matters: both sides must use the same schema. */
export type DeltaSchema = Readonly<Record<string, FieldCodec>>;

const F32_MAX = 3.4028234663852886e38;
const MAX_INT = 2 ** 52; // zigzag needs one more bit: stays exact in a double
const enum Tag { Null, False, True, Int, F64, Str }
const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder('utf-8', { fatal: true });

class Writer {
  private buf = new Uint8Array(256);
  private view = new DataView(this.buf.buffer);
  n = 0;
  private room(k: number) {
    if (this.n + k <= this.buf.length) return;
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.n + k));
    next.set(this.buf);
    this.buf = next;
    this.view = new DataView(next.buffer);
  }
  byte(b: number) {
    this.room(1);
    this.buf[this.n++] = b;
  }
  /** Unsigned varint up to 2^53. */
  uint(v: number) {
    this.room(8);
    while (v >= 0x80) {
      this.buf[this.n++] = (v % 0x80) | 0x80;
      v = Math.floor(v / 0x80);
    }
    this.buf[this.n++] = v;
  }
  int(v: number) {
    if (v < -MAX_INT) throw new RangeError('delta: entity ids below -2^52 are not supported');
    this.uint(v >= 0 ? v * 2 : -v * 2 - 1);
  }
  f32(v: number) {
    this.room(4);
    this.view.setFloat32(this.n, v, true);
    this.n += 4;
  }
  f64(v: number) {
    this.room(8);
    this.view.setFloat64(this.n, v, true);
    this.n += 8;
  }
  str(s: string) {
    const b = utf8.encode(s);
    this.uint(b.length);
    this.room(b.length);
    this.buf.set(b, this.n);
    this.n += b.length;
  }
  done(): Uint8Array {
    return this.buf.slice(0, this.n);
  }
}

/** NaN and ±Infinity are refused: one of them in game state breaks every comparison. */
function finite(v: number): number {
  if (!Number.isFinite(v)) throw new RangeError('delta: non-finite number');
  return v;
}

/** `__proto__` cannot be a plain object key in JavaScript (it would be dropped or change the prototype). */
function fieldName(k: string): string {
  if (k === '__proto__') throw new RangeError('delta: reserved field name');
  return k;
}

const safeId = (id: number): number => {
  if (!Number.isSafeInteger(id)) throw new RangeError('delta: entity ids must be safe integers');
  return id;
};

class Reader {
  private i = 0;
  private readonly view: DataView;
  constructor(private readonly b: Uint8Array) {
    this.view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }
  private need(k: number) {
    if (this.i + k > this.b.length) throw new RangeError('delta: truncated packet');
  }
  byte(): number {
    this.need(1);
    return this.b[this.i++]!;
  }
  uint(): number {
    let v = 0, mul = 1;
    for (let k = 0; k < 8; k++) {
      const c = this.byte();
      v += (c & 0x7f) * mul;
      if (c < 0x80) return v;
      mul *= 0x80;
    }
    throw new RangeError('delta: varint too long');
  }
  int(): number {
    const z = this.uint();
    const v = z % 2 ? -(z + 1) / 2 : z / 2;
    if (!Number.isSafeInteger(v)) throw new RangeError('delta: number too large');
    return v;
  }
  f32(): number {
    this.need(4);
    const v = this.view.getFloat32(this.i, true);
    this.i += 4;
    return finite(v);
  }
  f64(): number {
    this.need(8);
    const v = this.view.getFloat64(this.i, true);
    this.i += 8;
    return finite(v);
  }
  str(): string {
    const len = this.uint();
    this.need(len);
    let s: string;
    try {
      s = fromUtf8.decode(this.b.subarray(this.i, this.i + len));
    } catch {
      throw new RangeError('delta: invalid UTF-8');
    }
    this.i += len;
    return s;
  }
  get end(): boolean {
    return this.i === this.b.length;
  }
}

/**
 * Compact binary form of a {@link DeltaPacket} (the "bit-packing with a
 * schema" approach of Unreal and Netcode for Entities, at byte granularity).
 * Stateless: each packet decodes on its own, so it is safe on unreliable
 * channels. Entity ids are delta-coded, schema fields travel as a small
 * index, integers and quantized numbers as varints.
 *
 * The native core (`m2p_delta_*`) writes the same bytes, so engines and
 * browsers can share packets. Use ASCII field names.
 *
 * In the siege benchmark (`npm run bench:sectors`) it is ~3.5× smaller than
 * JSON and ~2.7× smaller than MessagePack for the same packets.
 *
 * @example
 * ```ts
 * const codec = new DeltaCodec({ x: { step: 0.25 }, y: { step: 0.25 }, hp: 'int', name: 'str' });
 * conn.send(codec.encode(packet), { reliable: false });   // host
 * mirror.apply(codec.decode(bytes));                       // client
 * ```
 */
export class DeltaCodec {
  private readonly names: string[];
  private readonly codecs: FieldCodec[];
  private readonly index = new Map<string, number>();
  /** Most entities and fields a decoded packet may hold (anti-abuse). */
  readonly maxEntities: number;
  readonly maxFields: number;

  constructor(schema: DeltaSchema = {}, limits: { maxEntities?: number; maxFields?: number } = {}) {
    this.names = Object.keys(schema);
    this.codecs = this.names.map((k) => schema[k]!);
    this.names.forEach((n, i) => this.index.set(n, i));
    for (const c of this.codecs) if (typeof c === 'object' && !(c.step > 0)) throw new Error('DeltaCodec: step must be > 0');
    this.maxEntities = limits.maxEntities ?? 4096;
    this.maxFields = limits.maxFields ?? 64;
  }

  encode(p: DeltaPacket): Uint8Array {
    const w = new Writer();
    if (!Number.isSafeInteger(p.tick) || p.tick < 0) throw new RangeError('delta: tick must be a non-negative safe integer');
    w.uint(p.tick);
    this.entities(w, p.spawn ?? []);
    this.entities(w, p.update ?? []);
    const gone = [...(p.despawn ?? [])].sort((a, b) => a - b);
    w.uint(gone.length);
    let prev = 0;
    for (const id of gone) {
      safeId(id);
      w.int(id - prev);
      prev = id;
    }
    return w.done();
  }

  decode(bytes: Uint8Array): DeltaPacket {
    const r = new Reader(bytes);
    const p: DeltaPacket = { tick: r.uint() };
    if (p.tick > Number.MAX_SAFE_INTEGER) throw new RangeError('delta: number too large');
    const spawn = this.readEntities(r);
    const update = this.readEntities(r);
    const n = this.count(r, this.maxEntities);
    const despawn: number[] = [];
    let prev = 0;
    for (let k = 0; k < n; k++) despawn.push(safeId((prev += r.int())));
    if (!r.end) throw new RangeError('delta: trailing bytes');
    if (spawn.length) p.spawn = spawn;
    if (update.length) p.update = update;
    if (despawn.length) p.despawn = despawn;
    return p;
  }

  private count(r: Reader, max: number): number {
    const n = r.uint();
    if (n > max) throw new RangeError('delta: too many entries');
    return n;
  }

  private entities(w: Writer, list: [number, EntityState][]) {
    const sorted = [...list].sort((a, b) => a[0] - b[0]);
    w.uint(sorted.length);
    let prev = 0;
    for (const [id, state] of sorted) {
      safeId(id);
      w.int(id - prev);
      prev = id;
      // Sorted, so every implementation (TypeScript, Rust, C#) writes the same bytes.
      const keys = Object.keys(state).sort();
      w.uint(keys.length);
      for (const k of keys) this.field(w, k, state[k]!);
    }
  }

  private readEntities(r: Reader): [number, EntityState][] {
    const n = this.count(r, this.maxEntities);
    const out: [number, EntityState][] = [];
    let prev = 0;
    for (let e = 0; e < n; e++) {
      safeId((prev += r.int()));
      const state: EntityState = {};
      const fields = this.count(r, this.maxFields);
      for (let f = 0; f < fields; f++) {
        const [k, v] = this.readField(r);
        state[k] = v;
      }
      out.push([prev, state]);
    }
    return out;
  }

  // Key: (schemaIndex + 1) * 2 + isNull, or 0 followed by the name (untyped field).
  private field(w: Writer, k: string, v: EntityState[string]) {
    const i = this.index.get(k);
    if (i === undefined) {
      w.uint(0);
      w.str(fieldName(k));
      this.tagged(w, v);
      return;
    }
    w.uint((i + 1) * 2 + (v === null ? 1 : 0));
    if (v === null) return;
    const c = this.codecs[i]!;
    if (c === 'int') {
      if (typeof v !== 'number' || !Number.isInteger(v) || Math.abs(v) > MAX_INT) throw new TypeError(`delta: ${k} must be an integer`);
      w.int(v);
    } else if (c === 'f32' || c === 'f64') {
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(`delta: ${k} must be a finite number`);
      if (c === 'f32') {
        if (Math.abs(v) > F32_MAX) throw new RangeError(`delta: ${k} out of range for f32`);
        w.f32(v);
      }
      else w.f64(v);
    } else if (c === 'bool') {
      w.byte(v ? 1 : 0);
    } else if (c === 'str') {
      w.str(String(v));
    } else {
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(`delta: ${k} must be a finite number`);
      const q = Math.round(v / c.step);
      if (Math.abs(q) > MAX_INT) throw new RangeError(`delta: ${k} out of range for its step`);
      w.int(q);
    }
  }

  private readField(r: Reader): [string, EntityState[string]] {
    const key = r.uint();
    if (key === 0) {
      const k = fieldName(r.str());
      return [k, this.readTagged(r)];
    }
    const i = Math.floor(key / 2) - 1;
    const k = this.names[i];
    if (k === undefined) throw new RangeError('delta: unknown field');
    if (key % 2) return [k, null];
    const c = this.codecs[i]!;
    if (c === 'int') return [k, r.int()];
    if (c === 'f32') return [k, r.f32()];
    if (c === 'f64') return [k, r.f64()];
    if (c === 'bool') return [k, r.byte() !== 0];
    if (c === 'str') return [k, r.str()];
    // Multiply then round to the step's decimals, so 0.25-steps come back exact.
    return [k, finite(+(r.int() * c.step).toPrecision(15))];
  }

  private tagged(w: Writer, v: EntityState[string]) {
    if (v === null) w.byte(Tag.Null);
    else if (typeof v === 'boolean') w.byte(v ? Tag.True : Tag.False);
    else if (typeof v === 'string') {
      w.byte(Tag.Str);
      w.str(v);
    } else if (Number.isInteger(v) && Math.abs(v) <= MAX_INT) {
      w.byte(Tag.Int);
      w.int(v);
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      w.byte(Tag.F64);
      w.f64(v);
    } else {
      throw new TypeError('delta: field values must be null, booleans, strings or finite numbers');
    }
  }

  private readTagged(r: Reader): EntityState[string] {
    const t = r.byte();
    switch (t) {
      case Tag.Null: return null;
      case Tag.False: return false;
      case Tag.True: return true;
      case Tag.Int: return r.int();
      case Tag.F64: return r.f64();
      case Tag.Str: return r.str();
      default: throw new RangeError('delta: bad type tag');
    }
  }
}
