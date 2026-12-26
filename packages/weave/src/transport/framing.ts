// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Length-prefixed framing for byte streams (WebTransport streams, TCP…):
 * each message is `[u32 length big-endian][payload]`.
 */

/** Max accepted frame size (protects memory). Default 64 KiB. */
export const DEFAULT_MAX_FRAME = 64 * 1024;

/** Wraps a payload into a frame. */
export function frame(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + payload.length);
  new DataView(out.buffer).setUint32(0, payload.length);
  out.set(payload, 4);
  return out;
}

/**
 * Re-assembles frames from arbitrary chunks.
 * Throws if a frame announces more than `maxFrame` bytes (hostile peer).
 */
export class FrameReader {
  // Chunks are kept as they arrive and joined only when a frame is complete,
  // so a peer sending one byte at a time costs linear time, not quadratic.
  private chunks: Uint8Array[] = [];
  private size = 0;
  /** Length of the frame being received, once its header is complete. */
  private pending = -1;
  /** Set once a frame was too large: the stream is hostile and stays refused. */
  private broken = false;

  constructor(private readonly maxFrame = DEFAULT_MAX_FRAME) {}

  /** Feeds a chunk and returns every complete frame payload. */
  push(chunk: Uint8Array): Uint8Array[] {
    // A caller that catches the error and keeps feeding used to buffer the rest without limit.
    if (this.broken) throw new Error('Frame too large: stream refused');
    if (chunk.length) {
      this.chunks.push(chunk.slice());
      this.size += chunk.length;
    }
    const out: Uint8Array[] = [];
    for (;;) {
      if (this.pending < 0) {
        if (this.size < 4) break;
        const head = this.take(4);
        this.pending = new DataView(head.buffer).getUint32(0);
        if (this.pending > this.maxFrame) {
          this.broken = true;
          this.chunks = [];
          this.size = 0;
          throw new Error(`Frame too large: ${this.pending} bytes`);
        }
      }
      if (this.size < this.pending) break;
      out.push(this.take(this.pending));
      this.pending = -1;
    }
    return out;
  }

  /** Removes and returns the first `n` bytes. */
  private take(n: number): Uint8Array {
    const out = new Uint8Array(n);
    let k = 0, used = 0;
    while (k < n) {
      const c = this.chunks[used]!;
      const part = c.subarray(0, n - k);
      out.set(part, k);
      k += part.length;
      if (part.length === c.length) used++;
      else this.chunks[used] = c.subarray(part.length);
    }
    if (used) this.chunks.splice(0, used);
    this.size -= n;
    return out;
  }
}
