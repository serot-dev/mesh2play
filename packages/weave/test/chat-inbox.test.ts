// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import type { HubClient, MailView } from '@mesh2play/hub';
import { ChatInbox } from '../src/mesh/chat-inbox';

/** A fake hub with a list of messages, counting the requests it gets. */
function fakeHub() {
  const all: MailView[] = [];
  let requests = 0;
  const hub = {
    messages: async (after: number, channels: string[] = []) => {
      requests++;
      const list = all.filter((m) => m.id > after && (m.channel === undefined || channels.includes(m.channel))).slice(0, 100);
      return { messages: list, cursor: list.at(-1)?.id ?? after };
    },
  } as unknown as HubClient;
  const post = (m: Omit<MailView, 'id' | 'at' | 'from'>) => all.push({ id: all.length + 1, from: 'x', at: 0, ...m } as MailView);
  return { hub, post, requests: () => requests };
}

/** Manual timers: `advance(ms)` runs what is due. */
function clock() {
  let now = 0, n = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    setTimeout: (fn: () => void, ms: number) => (timers.set(++n, { at: now + ms, fn }), n),
    clearTimeout: (h: unknown) => void timers.delete(h as number),
    advance: async (ms: number) => {
      const end = now + ms;
      for (;;) {
        const next = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn();
        for (let i = 0; i < 5; i++) await Promise.resolve();
      }
      now = end;
    },
  };
}

describe('ChatInbox', () => {
  it('costs nothing while closed, fetches once on a hint, and polls adaptively while open', async () => {
    const { hub, post, requests } = fakeHub();
    const c = clock();
    let hint: (n: number) => void = () => {};
    const got: string[] = [];
    const inbox = new ChatInbox({
      hub, channels: ['global'], onMessages: (ms) => got.push(...ms.map((m) => m.text)), fast: 3000, slow: 30_000,
      signaler: { onMail: (fn) => ((hint = fn), () => {}) }, setTimeout: c.setTimeout, clearTimeout: c.clearTimeout,
    });
    post({ channel: 'global', text: 'g1' });
    await c.advance(600_000);
    expect(requests()).toBe(0); // closed: no requests at all
    post({ guild: 'G', text: 'guild line' });
    hint(2);
    await c.advance(10);
    expect(got).toEqual(['guild line']);
    expect(requests()).toBe(1);
    inbox.open(); // the earlier public line is not skipped
    await c.advance(10);
    expect(got).toEqual(['guild line', 'g1']);
    // Quiet: 3, 6, 12, 24, 30, 30… seconds apart → about 8 requests in 3 minutes, not 60.
    const before = requests();
    await c.advance(180_000);
    expect(requests() - before).toBeLessThanOrEqual(9);
    post({ channel: 'global', text: 'g2' });
    inbox.activity(); // e.g. the player just sent a line: read soon
    await c.advance(10);
    expect(got.at(-1)).toBe('g2');
    inbox.close();
    const closedAt = requests();
    await c.advance(600_000);
    expect(requests()).toBe(closedAt);
  });

  it('a hint it cannot catch up with (a blocked sender) is fetched once, not on every poll', async () => {
    const { hub, requests } = fakeHub(); // the hub leaves the blocked line out: the list stays empty
    const c = clock();
    let hint: (n: number) => void = () => {};
    new ChatInbox({ hub, onMessages: () => {}, signaler: { onMail: (fn) => ((hint = fn), () => {}) }, setTimeout: c.setTimeout, clearTimeout: c.clearTimeout });
    for (let i = 0; i < 50; i++) {
      hint(7);
      await c.advance(25_000);
    }
    expect(requests()).toBe(1);
  });

  it('backs off while the hub is down', async () => {
    let requests = 0;
    const hub = { messages: async () => { requests++; throw new Error('down'); } } as unknown as HubClient;
    const c = clock();
    const inbox = new ChatInbox({ hub, onMessages: () => {}, setTimeout: c.setTimeout, clearTimeout: c.clearTimeout });
    inbox.open();
    await c.advance(180_000);
    expect(requests).toBeLessThanOrEqual(9); // not 60
  });
});

