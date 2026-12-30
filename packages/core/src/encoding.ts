// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Bytes as text: hexadecimal, base64 and base64url (the URL-safe form without padding). One
 * implementation for every package, safe for large inputs.
 */

/** Bytes as lowercase hexadecimal. */
export function toHex(bytes: Uint8Array | ArrayBuffer): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return s;
}

/** Hexadecimal (either case) as bytes. Throws on an odd length or a character that is not hexadecimal. */
export function fromHex(text: string): Uint8Array<ArrayBuffer> {
  if (text.length % 2 !== 0 || /[^0-9a-f]/i.test(text)) throw new Error('fromHex: not hexadecimal');
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(text.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const binary = (bytes: Uint8Array): string => {
  let s = '';
  // In chunks: spreading a whole large array into String.fromCharCode overflows the call stack.
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
};

const bytesOf = (text: string | Uint8Array | ArrayBuffer): Uint8Array =>
  typeof text === 'string' ? new TextEncoder().encode(text) : text instanceof Uint8Array ? text : new Uint8Array(text);

/** Bytes (or a string, as UTF-8) as standard base64, with padding. */
export function toBase64(data: Uint8Array | ArrayBuffer | string): string {
  return btoa(binary(bytesOf(data)));
}

/** Bytes (or a string, as UTF-8) as base64url: URL-safe, without padding. */
export function toBase64Url(data: Uint8Array | ArrayBuffer | string): string {
  return toBase64(data).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Base64 or base64url, with or without padding, as bytes. Throws on anything else. */
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  // (The padding is counted by hand: `/=+$/` takes seconds on a text from anybody with many `=`.)
  let end = text.length;
  while (end > 0 && text[end - 1] === '=') end--;
  const std = text.slice(0, end).replace(/-/g, '+').replace(/_/g, '/');
  if (/[^A-Za-z0-9+/]/.test(std)) throw new Error('fromBase64: not base64');
  const bin = atob(std + '='.repeat((4 - (std.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
