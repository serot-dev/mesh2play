// Mesh2Play — developed by Serot.Dev — MIT License
/** Text that comes from outside: emails, names, and what people will read. */
import { toHex, fromBase64 } from '@mesh2play/core';
import { z } from 'zod';

/**
 * Control and direction characters (fake lines, reversed text, invisible spaces): replaced by
 * spaces, as in the PHP hub. The zero-width joiner and non-joiner (U+200D, U+200C) and the
 * left/right marks (U+200E, U+200F) stay: Persian words, Indic conjuncts and emoji such as 👨‍👩‍👧
 * are written with them, and a mark cannot reorder text the way the overrides can.
 */
// eslint-disable-next-line no-control-regex
const UNSAFE_TEXT = /[\u0000-\u001f\u007f-\u009f\u200b\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g;
/** Text people will read: unsafe characters become spaces, outer spaces go, 1–`max` characters. */
export const cleanText = (t: string, max: number): string | null => {
  const c = t.replace(UNSAFE_TEXT, ' ').replace(/^ +| +$/g, '');
  return c && [...c].length <= max ? c : null;
};
/** The same where it may be left empty. */
export const optionalText = (t: string | undefined, max: number): string | null => (t === undefined || !t.replace(UNSAFE_TEXT, ' ').replace(/^ +| +$/g, '') ? '' : cleanText(t, max));
export const randomHex = (bytes: number) => toHex(crypto.getRandomValues(new Uint8Array(bytes)));

export const enc = new TextEncoder();

/** The text inside a base64url token part. */
export const textOf = (s: string) => new TextDecoder().decode(fromBase64(s));

/**
 * The one email rule of both hubs (after trimming and lower-casing): a
 * dot-atom local part of at most 64 characters, a domain of DNS labels with a
 * real top-level domain (letters, or punycode `xn--`), 254 characters in all.
 */
const EMAIL = /^(?=.{1,64}@)[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
/** What PHP's trim() removes from both ends: space, tab, newline, return, NUL, vertical tab. */
// eslint-disable-next-line no-control-regex
const PHP_TRIM = /^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g;

/**
 * How both hubs compare emails: trimmed as PHP's trim() does and only A–Z lowered (PHP's
 * strtolower). JavaScript's toLowerCase also turned the Kelvin sign "K" into "k".
 */
export const emailKey = (raw: string): string => raw.replace(PHP_TRIM, '').replace(/[A-Z]+/g, (c) => c.toLowerCase());

/** Is this a plausible e-mail address (shape and length only; nothing is sent)? */
export const validEmail = (email: string): boolean => email.length <= 254 && EMAIL.test(email);

/** Deepest nesting of arrays/objects in a JSON text (strings are skipped). */
export function nesting(text: string): number {
  let depth = 0, max = 0, inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (inStr) {
      if (c === 92) i++; // backslash: skip the escaped char
      else if (c === 34) inStr = false;
    } else if (c === 34) inStr = true;
    else if (c === 91 || c === 123) max = Math.max(max, ++depth);
    else if (c === 93 || c === 125) depth--;
  }
  return max;
}

/**
 * Latin, Greek and Cyrillic mixed in one name: "Аdmin" with a Cyrillic А looks exactly like "Admin"
 * and is another name. One of the three per name (any of them with CJK, Arabic… is fine). Same rule in PHP.
 */
const mixedScripts = (s: string) => [/\p{Script=Latin}/u, /\p{Script=Greek}/u, /\p{Script=Cyrillic}/u].filter((r) => r.test(s)).length > 1;
/**
 * A guild or character name: 3–24 characters (code points, as PHP's mb_strlen counts them) of
 * letters, digits, spaces, `_` and `-`, trimmed of the same characters PHP's trim() removes.
 * A letter may carry up to 3 combining marks: Hindi, Bengali, Tamil and Arabic names need them
 * (निखिल, محمّد were refused), and more than 3 is "Zalgo" text drawn over the rest of the screen.
 * Not after a Latin, Greek or Cyrillic letter, which have precomposed forms: "José" typed with a
 * separate accent would be a second "José" that looks the same (`HubClient` sends names in NFC).
 */
const NAME = /^(?:\p{L}\p{M}{0,3}|[\p{N} _-])+$/u;
const LGC_MARK = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]\p{M}/u;
export const DisplayName = z.string().max(96)
  .transform((s) => s.replace(PHP_TRIM, ''))
  .refine((s) => [...s].length >= 3 && [...s].length <= 24 && NAME.test(s) && !LGC_MARK.test(s) && !mixedScripts(s));

/** A UTF-16 surrogate without its pair: not a character, and invalid in JSON for the PHP hub. */
export const LONE_SURROGATE = /\p{Cs}/u;
