// Mesh2Play — developed by Serot.Dev — MIT License
import { Packr } from 'msgpackr';

/** Turns messages into bytes and back. Swappable without touching the game. */
export interface Codec {
  readonly name: string;
  encode(msg: unknown): Uint8Array | string;
  decode(data: Uint8Array | ArrayBuffer | string): unknown;
}

/** JSON: human readable, great for debugging. */
export const jsonCodec: Codec = {
  name: 'json',
  encode: (msg) => JSON.stringify(msg),
  decode: (data) => JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data as ArrayBuffer)),
};

/**
 * MessagePack: binary, ~30–50% smaller and faster than JSON.
 * Recommended in production.
 */
export function msgpackCodec(): Codec {
  const packr = new Packr({ useRecords: false, moreTypes: false });
  return {
    name: 'msgpack',
    encode: (msg) => packr.pack(msg),
    decode: (data) => {
      if (typeof data === 'string') throw new Error('msgpack: bytes expected');
      return packr.unpack(data instanceof Uint8Array ? data : new Uint8Array(data));
    },
  };
}

const enc = new TextEncoder();

/** Encodes with a codec and always returns bytes (for binary transports). */
export function encodeBytes(codec: Codec, msg: unknown): Uint8Array {
  const out = codec.encode(msg);
  return typeof out === 'string' ? enc.encode(out) : out;
}
