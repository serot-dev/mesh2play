// Mesh2Play — developed by Serot.Dev — MIT License
import type { HubClient, MailView } from '@mesh2play/hub';

/** Options for `ChatInbox`. */
export interface ChatInboxOptions {
  hub: HubClient;
  /** Public channels to read while the chat is open (e.g. `['global']`). */
  channels?: string[];
  /** New messages, oldest first. */
  onMessages: (messages: MailView[]) => void;
  /** The signaler the game already polls with, created with `mailHints: true`: its hints say when there is news (`HubSignaler.onMail`). */
  signaler?: { onMail(fn: (latest: number) => void): () => void };
  /** Polling while the chat is open: `fast` ms after activity, doubling up to `slow` ms when quiet (default 3000 and 30000). */
  fast?: number;
  slow?: number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
}

/**
 * Reads hub messages (friends, guild, party, public channels) without loading the hub:
 *
 * - **Chat closed:** no requests at all. The signalling polls the game makes anyway carry a hint
 *   (`HubSignaler.onMail`), and the inbox fetches once when there is something new for the player.
 * - **Chat open:** it polls, fast right after activity (a line sent or received), then slower and
 *   slower while it is quiet. Public channels are read only while open.
 *
 * Game traffic does not go through the hub, so none of this touches in-game latency.
 *
 * @example
 * ```ts
 * const signaler = new HubSignaler({ hub: game.hub!, room, peer: me, mailHints: true });
 * const inbox = new ChatInbox({ hub: game.hub!, signaler, channels: ['global'], onMessages: (ms) => ui.add(ms) });
 * ui.onOpen(() => inbox.open());
 * ui.onClose(() => inbox.close());
 * ui.onSend(async (text) => { await game.hub!.sendChannelMessage('global', text); inbox.activity(); });
 * ```
 */
export class ChatInbox {
  /** How far private (friends, guild, party) and public-channel lines have been read. */
  private mine = 0;
  private pub = 0;
  /** The newest hint acted on: a hint that never "catches up" (lines from a blocked sender are left out) must not refetch on every poll. */
  private hinted = 0;
  private opened = false;
  private delay: number;
  private timer: unknown = null;
  private busy: Promise<void> | null = null;
  private readonly st: (fn: () => void, ms: number) => unknown;
  private readonly ct: (h: unknown) => void;
  private readonly off: () => void;

  constructor(private readonly o: ChatInboxOptions) {
    this.st = o.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
    this.ct = o.clearTimeout ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    this.delay = o.fast ?? 3000;
    this.off = o.signaler?.onMail((latest) => {
      if (latest > this.mine && latest > this.hinted) {
        this.hinted = latest;
        void this.fetch(false);
      }
    }) ?? (() => {});
  }

  /** The chat window is visible: read now, then keep reading. */
  open(): void {
    this.opened = true;
    this.activity();
  }

  /** The chat window is hidden: stop polling (hints still bring private, guild and party lines). */
  close(): void {
    this.opened = false;
    if (this.timer !== null) this.ct(this.timer);
    this.timer = null;
  }

  /** Something happened (the player sent a line): read soon and fast again. */
  activity(): void {
    this.delay = this.o.fast ?? 3000;
    if (this.opened) this.schedule(0);
  }

  dispose(): void {
    this.close();
    this.off();
  }

  /**
   * Fetches what is new (pages of 100). Private and public lines keep separate cursors: a hint
   * read while the chat was closed must not skip the public lines posted meanwhile.
   */
  private fetch(withChannels: boolean): Promise<void> {
    if (this.busy) return this.busy;
    this.busy = (async () => {
      let fresh = 0;
      try {
        let after = withChannels ? Math.min(this.mine, this.pub) : this.mine;
        for (;;) {
          const r = await this.o.hub.messages(after, withChannels ? (this.o.channels ?? []) : []);
          const out = r.messages.filter((m) => (m.channel !== undefined ? m.id > this.pub : m.id > this.mine));
          for (const m of r.messages) {
            if (m.channel === undefined) this.mine = Math.max(this.mine, m.id);
            else this.pub = Math.max(this.pub, m.id);
          }
          if (withChannels) this.pub = Math.max(this.pub, r.cursor);
          if (out.length) this.o.onMessages(out);
          fresh += out.length;
          if (r.messages.length < 100) return fresh;
          after = r.cursor;
        }
      } finally {
        this.busy = null;
      }
    })().then((n) => {
      // Lines came in: keep reading fast; nothing (or the hub is down): slow down.
      this.delay = n ? (this.o.fast ?? 3000) : this.slower();
    }, () => {
      this.delay = this.slower();
    });
    return this.busy;
  }

  private slower(): number {
    return Math.min(this.o.slow ?? 30_000, this.delay * 2);
  }

  private schedule(ms: number): void {
    if (this.timer !== null) this.ct(this.timer);
    this.timer = this.st(async () => {
      this.timer = null;
      if (!this.opened) return;
      await this.fetch(true);
      if (this.opened) this.schedule(this.delay);
    }, ms);
  }
}
