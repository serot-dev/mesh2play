// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * How long what a channel was given has waited to be sent. Browsers only tell how many bytes wait
 * (`bufferedAmount`), and the same bytes are nothing on a good line and a second on a bad one.
 */
export class SendWait {
  /** Bytes given so far, and up to which byte each message goes and when it was given. */
  private given = 0;
  private marks: { end: number; at: number }[] = [];

  constructor(
    private readonly buffered: () => number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** `bytes` were just given to the channel. */
  sent(bytes: number): void {
    this.trim();
    this.given += bytes;
    this.marks.push({ end: this.given, at: this.now() });
  }

  /** How long the oldest of what still waits has, in ms (0: all of it went). */
  get late(): number {
    this.trim();
    const first = this.marks[0];
    return first ? Math.max(0, this.now() - first.at) : 0;
  }

  /** Forgets what went. */
  private trim(): void {
    if (!this.marks.length) return;
    const gone = this.given - this.buffered();
    let n = 0;
    while (n < this.marks.length && this.marks[n]!.end <= gone) n++;
    if (n) this.marks.splice(0, n);
  }
}
