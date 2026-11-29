// Mesh2Play — developed by Serot.Dev — MIT License
import { selectTribunal, type NodeCandidate, type SelectOptions } from '@mesh2play/trust';

/** Options for `TribunalSession`. */
export interface TribunalSessionOptions extends SelectOptions {
  sector: number;
  beacon: string;
  candidates: readonly NodeCandidate[];
  /** A member silent for this long is replaced (default 3000 ms). */
  timeoutMs?: number;
  /** Standby nodes kept warm (they follow inputs, ready to take over). Default 2. */
  standby?: number;
}

/** Emitted when a tribunal member fails and is replaced. */
export interface FailoverEvent {
  failed: string;
  replacement: string | null;
  /** Checkpoint the replacement resumes from (last co-signed state). */
  resumeFrom: { tick: number; root: string } | null;
}

/**
 * Keeps a sector's tribunal alive. Members and warm standbys are drawn from
 * the same verifiable sortition, so anyone can check that a replacement was
 * the next legitimate pick and not hand-chosen. A replacement resumes from
 * the last checkpoint co-signed by the quorum and replays the inputs since
 * then (inputs are relayed to standbys continuously), so failover costs one
 * replay, not a lost fight.
 */
export class TribunalSession {
  members: string[];
  standby: string[];
  private readonly lastSeen = new Map<string, number>();
  private readonly order: string[];
  private cursor: number;
  private checkpoint: { tick: number; root: string } | null = null;
  private readonly timeout: number;

  constructor(private readonly o: TribunalSessionOptions, now = 0) {
    const size = o.size ?? 3;
    const extra = o.standby ?? 2;
    // One draw for members + standbys + every further replacement, in order.
    this.order = selectTribunal(o.beacon, o.sector, o.candidates, { ...o, size: o.candidates.length }).map((c) => c.id);
    this.members = this.order.slice(0, size);
    this.standby = this.order.slice(size, size + extra);
    this.cursor = size + extra;
    this.timeout = o.timeoutMs ?? 3000;
    for (const m of [...this.members, ...this.standby]) this.lastSeen.set(m, now);
  }

  /** Records a heartbeat (any message) from a node. */
  heartbeat(node: string, now: number): void {
    if (this.lastSeen.has(node)) this.lastSeen.set(node, now);
  }

  /** Records the latest quorum-signed checkpoint. */
  commit(tick: number, root: string): void {
    if (!this.checkpoint || tick > this.checkpoint.tick) this.checkpoint = { tick, root };
  }

  /**
   * Whether `node` may sign for this sector right now: a current member or a
   * warm standby. Anyone who replays the same draw and failures gets the same answer.
   */
  isLegitimate(node: string): boolean {
    return this.members.includes(node) || this.standby.includes(node);
  }

  /** Detects silent members and promotes standbys. */
  check(now: number): FailoverEvent[] {
    const events: FailoverEvent[] = [];
    this.standby = this.standby.filter((s) => now - (this.lastSeen.get(s) ?? 0) <= this.timeout);
    this.refill(now);
    for (let i = 0; i < this.members.length; i++) {
      const m = this.members[i]!;
      if (now - (this.lastSeen.get(m) ?? 0) <= this.timeout) continue;
      const replacement = this.standby.shift() ?? this.next(now);
      if (replacement) this.members[i] = replacement;
      else this.members.splice(i--, 1);
      this.lastSeen.delete(m);
      this.refill(now);
      events.push({ failed: m, replacement: replacement ?? null, resumeFrom: this.checkpoint });
    }
    return events;
  }

  private next(now: number): string | undefined {
    while (this.cursor < this.order.length) {
      const id = this.order[this.cursor++]!;
      if (!this.members.includes(id) && !this.standby.includes(id)) {
        this.lastSeen.set(id, now);
        return id;
      }
    }
    return undefined;
  }

  /** Tops the standby list back up. */
  private refill(now: number): void {
    const want = this.o.standby ?? 2;
    while (this.standby.length < want) {
      const n = this.next(now);
      if (!n) break;
      this.standby.push(n);
    }
  }
}
