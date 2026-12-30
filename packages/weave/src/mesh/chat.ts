// Mesh2Play — developed by Serot.Dev — MIT License
import { TokenBucket } from '../transport/ratelimit';
import type { SendOptions } from '../transport/transport';

/** Control and direction characters: they can break layouts or fake extra lines. As the hub's: the joiners of emoji and Persian, and the marks of mixed-direction text, stay. */
// eslint-disable-next-line no-control-regex
const UNSAFE = new RegExp('[\\u0000-\\u001f\\u007f-\\u009f\\u200b\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069\\ufeff]');

/** What Chat needs from the connections (PeerLinks fits). */
export interface ChatLinks {
  broadcast(msg: unknown, opts?: SendOptions): number;
  send(peer: string, msg: unknown, opts?: SendOptions): boolean;
  onMessage(fn: (from: string, msg: unknown) => void): () => void;
}

/** A chat line as it arrives. `from` is the sender's key, stamped by the connection (never by the sender). */
export interface ChatLine {
  from: string;
  /** `'say'`, `'party'`, `'trade'`…, or `'whisper'` for a line sent to you only. */
  channel: string;
  text: string;
}

/** Options for `Chat`. */
export interface ChatOptions {
  links: ChatLinks;
  /** Longest line, in characters (default 280). */
  maxLength?: number;
  /** Lines per minute a sender may send before the rest are dropped (default 20, bursts of 5). */
  perMinute?: number;
  /** Your game's filter: return the text to show (cleaned), or null to drop the line. */
  filter?: (text: string, from: string) => string | null;
  /** Players you never want to hear (e.g. the hub's block list). Checked on every line. */
  blocked?: (from: string) => boolean;
  /** Clock for the rate limit (default `Date.now`). */
  now?: () => number;
}

/**
 * Text chat between the players you are connected to: a room, a party, the players around you.
 * Lines travel player to player (no server), and every receiver protects itself: lines too long,
 * too many, from a muted or blocked player, or refused by your filter never reach your screen.
 * Channels are names you choose (`'say'`, `'party'`…); `whisper()` reaches one player only.
 *
 * @example
 * ```ts
 * const chat = new Chat({ links, blocked: (k) => blockedKeys.has(k), filter: cleanBadWords });
 * chat.onLine((l) => ui.addLine(nameOf(l.from), l.channel, l.text));
 * chat.say('party', 'pull in 3');
 * ```
 */
export class Chat {
  private readonly listeners = new Set<(line: ChatLine) => void>();
  private readonly buckets = new Map<string, TokenBucket>();
  private readonly muted = new Set<string>();
  private readonly off: () => void;

  constructor(private readonly o: ChatOptions) {
    this.off = o.links.onMessage((from, msg) => this.receive(from, msg));
  }

  /** Sends a line to everyone connected, on `channel`. Returns false if it was refused locally. */
  say(channel: string, text: string): boolean {
    const line = channel === 'whisper' ? null : this.clean(channel, text);
    if (!line) return false;
    this.o.links.broadcast({ t: 'm2p.chat', c: line.channel, x: line.text }, { reliable: true });
    return true;
  }

  /** Sends a line to one player only. */
  whisper(peer: string, text: string): boolean {
    const line = this.clean('whisper', text);
    if (!line) return false;
    return this.o.links.send(peer, { t: 'm2p.chat', c: 'whisper', w: true, x: line.text }, { reliable: true });
  }

  onLine(fn: (line: ChatLine) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Stops showing a player's lines (until `unmute`). */
  mute(peer: string): void {
    this.muted.add(peer);
  }

  unmute(peer: string): void {
    this.muted.delete(peer);
  }

  dispose(): void {
    this.off();
  }

  private clean(channel: unknown, text: unknown): { channel: string; text: string } | null {
    if (typeof channel !== 'string' || !/^[\w.:-]{1,32}$/.test(channel) || typeof text !== 'string') return null;
    // No control characters (they can break layouts or fake extra lines); trimmed; not empty.
    const t = [...text].map((ch) => (UNSAFE.test(ch) ? ' ' : ch)).join('').trim();
    if (!t || [...t].length > (this.o.maxLength ?? 280)) return null;
    return { channel, text: t };
  }

  private receive(from: string, msg: unknown): void {
    const m = msg as { t?: unknown; c?: unknown; x?: unknown; w?: unknown };
    if (m?.t !== 'm2p.chat') return;
    if (this.muted.has(from) || this.o.blocked?.(from)) return;
    const line = this.clean(m.w === true ? 'whisper' : m.c, m.x);
    if (!line || (line.channel === 'whisper' && m.w !== true)) return; // nobody fakes a whisper on a broadcast
    let bucket = this.buckets.get(from);
    if (!bucket) {
      if (this.buckets.size > 1000) this.buckets.clear();
      this.buckets.set(from, (bucket = new TokenBucket(5, (this.o.perMinute ?? 20) / 60, this.o.now)));
    }
    if (!bucket.take()) return;
    const text = this.o.filter ? this.o.filter(line.text, from) : line.text;
    if (text === null) return;
    for (const fn of this.listeners) fn({ from, channel: line.channel, text });
  }
}
