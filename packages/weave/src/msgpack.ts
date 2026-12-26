// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/weave/msgpack`: the MessagePack codec, apart so that only games that use it carry it.
 * @packageDocumentation
 */
import { Packr } from 'msgpackr';
import type { Codec } from './transport/codec';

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
