// Mesh2Play — developed by Serot.Dev — MIT License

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

const enc = new TextEncoder();

/** Encodes with a codec and always returns bytes (for binary transports). */
export function encodeBytes(codec: Codec, msg: unknown): Uint8Array {
  const out = codec.encode(msg);
  return typeof out === 'string' ? enc.encode(out) : out;
}
