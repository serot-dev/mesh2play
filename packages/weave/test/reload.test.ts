// Mesh2Play — developed by Serot.Dev — MIT License
// A page loaded again: the same player, a new connection, and in the hub's mailbox what the others
// sent to the page before. The WebRTC here is a stand-in that opens only when each side holds the
// other's own description, as the real one does (the certificates and the addresses are in them).
import { afterEach, describe, expect, it } from 'vitest';
import { PeerLinks, VoiceChat, type RtcSignal } from '@mesh2play/weave';

/** Every connection made, by its number. */
let all: Pc[] = [];

class Channel {
  readyState = 'connecting';
  bufferedAmount = 0;
  binaryType = '';
  other: Channel | null = null;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor(readonly label: string) {}
  send(data: unknown): void {
    const { other } = this;
    if (other) setTimeout(() => other.readyState === 'open' && other.onmessage?.({ data }), 1);
  }
}

class Pc {
  readonly n = all.push(this) - 1;
  onicecandidate: ((e: { candidate: { candidate: string; sdpMid: string; sdpMLineIndex: number } }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  ondatachannel: ((e: { channel: Channel }) => void) | null = null;
  connectionState = 'new';
  signalingState = 'stable';
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  readonly channels: Channel[] = [];
  createDataChannel(label: string): Channel {
    const c = new Channel(label);
    this.channels.push(c);
    return c;
  }
  addTrack(): void {}
  createOffer = async () => ({ type: 'offer', sdp: `offer ${this.n}` });
  createAnswer = async () => ({ type: 'answer', sdp: `answer ${this.n} to ${this.remoteDescription!.sdp}` });
  async setLocalDescription(d: { type: string; sdp: string }): Promise<void> {
    this.localDescription = d;
    this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable';
    setTimeout(() => this.onicecandidate?.({ candidate: { candidate: `candidate of ${this.n}`, sdpMid: '0', sdpMLineIndex: 0 } }), 1);
  }
  async setRemoteDescription(d: { type: string; sdp: string }): Promise<void> {
    if (d.type === 'answer' && this.signalingState !== 'have-local-offer') throw new Error('wrong state');
    this.remoteDescription = d;
    this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable';
    const [, n, to] = /^answer (\d+) to (.*)$/.exec(d.sdp) ?? [];
    const other = n === undefined ? undefined : all[Number(n)];
    if (!other || to !== `offer ${this.n}` || other.connectionState === 'closed') return;
    for (const mine of this.channels) {
      const theirs = new Channel(mine.label);
      [mine.other, theirs.other] = [theirs, mine];
      other.channels.push(theirs);
      other.ondatachannel?.({ channel: theirs });
      for (const c of [mine, theirs]) {
        c.readyState = 'open';
        setTimeout(() => c.onopen?.(), 1);
      }
    }
  }
  wrong = 0;
  async addIceCandidate(c: { candidate: string }): Promise<void> {
    const of = /(\d+)$/.exec(c.candidate)![1], from = /^(?:offer|answer) (\d+)/.exec(this.remoteDescription!.sdp)![1];
    if (of !== from) this.wrong++;
  }
  close(): void {
    this.connectionState = 'closed';
    for (const c of this.channels) {
      const { other } = c;
      c.readyState = 'closed';
      if (other) setTimeout(() => other.onclose?.(), 1);
    }
  }
}

/** The hub: it keeps every signal, and a page that has just opened reads them from the first. */
class Hub {
  readonly mail: { to: string; m: RtcSignal }[] = [];
  readonly pages: { me: string; at: number; fns: Set<(m: unknown) => void>; off: boolean }[] = [];
  page(me: string) {
    const p = { me, at: 0, fns: new Set<(m: unknown) => void>(), off: false };
    this.pages.push(p);
    return {
      signaler: {
        send: (m: RtcSignal) => void (!p.off && this.mail.push({ to: m.to, m: { ...structuredClone(m), from: me } })),
        onMessage: (fn: (m: unknown) => void) => (p.fns.add(fn), () => p.fns.delete(fn)),
      },
      /** The page is gone, with nothing more sent or read. */
      gone: () => (p.off = true),
    };
  }
  /** Everybody reads what there is for them (a poll). */
  poll(): void {
    for (const p of this.pages) for (const { to, m } of this.mail.slice(p.at, (p.at = this.mail.length))) if (!p.off && to === p.me) for (const fn of [...p.fns]) fn(structuredClone(m));
  }
}

const made: PeerLinks[] = [];
afterEach(() => {
  for (const l of made.splice(0)) for (const p of ['a', 'b']) l.drop(p);
  all = [];
});

const open = (hub: Hub, me: string) => {
  const page = hub.page(me);
  const links = new PeerLinks({ me, signaler: page.signaler, rtc: { RTCPeerConnectionImpl: Pc as never } });
  made.push(links);
  return { ...page, links };
};
const polls = async (hub: Hub, n: number) => {
  for (let i = 0; i < n; i++) {
    hub.poll();
    await new Promise((r) => setTimeout(r, 8));
  }
};

describe('a page loaded again', () => {
  // The lower id starts the handshake: both sides of it may be the one that loads its page again.
  for (const [stays, loads] of [['a', 'b'], ['b', 'a']] as const)
    for (const goodbye of [true, false])
      it(`${loads} links with ${stays} again at once${goodbye ? '' : ', though its page went with no goodbye'}: what the hub kept for the page before is not taken for its own`, async () => {
        const hub = new Hub();
        const one = open(hub, stays), first = open(hub, loads);
        one.links.connect(loads);
        first.links.connect(stays);
        await polls(hub, 6);
        expect([one.links.isOpen(loads), first.links.isOpen(stays)]).toEqual([true, true]);

        const firstSid = hub.mail.find(({ m }) => m.from === loads)!.m.sid;
        first.gone();
        if (goodbye) for (const pc of all) if (pc.localDescription?.sdp.startsWith(loads === 'a' ? 'offer' : 'answer')) pc.close();
        await polls(hub, 1);
        one.links.connect(loads); // (it tries again as soon as it knows)
        await polls(hub, 1);

        const second = open(hub, loads);
        second.links.connect(stays);
        await polls(hub, 12);
        expect([one.links.isOpen(loads), second.links.isOpen(stays)]).toEqual([true, true]);
        const got: unknown[] = [];
        second.links.onMessage((_, m) => got.push(m));
        one.links.broadcast({ hello: 1 });
        await polls(hub, 1);
        expect(got).toEqual([{ hello: 1 }]);
        // And it stays: nothing late starts it over again.
        const before = all.length;
        const old = hub.mail.filter(({ to, m }) => to === stays && m.sid === firstSid);
        expect(old.length).toBeGreaterThan(0);
        hub.mail.push(...old); // what the page before sent comes again by another way (another player's hands)
        await polls(hub, 5);
        expect(all.length).toBe(before);
        expect([one.links.isOpen(loads), second.links.isOpen(stays)]).toEqual([true, true]);
        expect(all.reduce((n, pc) => n + pc.wrong, 0)).toBe(0); // no candidate of another connection
        one.links.drop(loads);
        hub.mail.push(...old);
        hub.poll();
        expect(one.links.has(loads)).toBe(false);
      });

  it('candidates that come before the offer count only if they are of the connection that offers', async () => {
    const hub = new Hub(), b = open(hub, 'b');
    const of = (m: Partial<RtcSignal>) => hub.mail.push({ to: 'b', m: { t: 'rtc', to: 'b', from: 'a', ...m } });
    const candidate = (n: number) => ({ candidate: { candidate: `candidate of ${n}`, sdpMid: '0', sdpMLineIndex: 0 } });
    of({ sid: 'before', ...candidate(7) });
    of({ sid: 'now', ...candidate(9) });
    of({ sid: 'now', description: { type: 'offer', sdp: 'offer 9' } });
    of({ sid: 'before', ...candidate(7) });
    const added: string[] = [];
    b.links.connect('a');
    all[0]!.addIceCandidate = async (c) => void added.push(c.candidate);
    await polls(hub, 3);
    expect(added).toEqual(['candidate of 9']);
  });

  for (const [stays, loads] of [['a', 'b'], ['b', 'a']] as const)
    it(`the voice of ${loads} is heard by ${stays} again`, async () => {
      const hub = new Hub();
      const talk = (me: string) => {
        const page = hub.page(me), stream = { getTracks: () => [{}], getAudioTracks: () => [] };
        const voice = new VoiceChat({ me, signaler: page.signaler, stream: stream as never, RTCPeerConnectionImpl: Pc as never });
        voice.join([me === 'a' ? 'b' : 'a']);
        return { ...page, voice };
      };
      const one = talk(stays), first = talk(loads);
      /** The two connections that are on now, which must be with each other. */
      const linked = () => {
        const on = all.filter((pc) => pc.connectionState !== 'closed'), call = on.find((pc) => pc.localDescription?.type === 'offer'), takes = on.find((pc) => pc.localDescription?.type === 'answer');
        return on.length === 2 && call?.remoteDescription?.sdp === takes?.localDescription?.sdp && takes?.remoteDescription?.sdp === call?.localDescription?.sdp;
      };
      await polls(hub, 6);
      expect(linked()).toBe(true);
      first.gone();
      for (const pc of all) if (pc.localDescription?.type === (loads === 'a' ? 'offer' : 'answer')) pc.close();
      const second = talk(loads);
      // (At most one new call every 2 s: a flood of hellos cannot keep it calling.)
      const now = Date.now;
      Date.now = () => now() + 5000;
      await polls(hub, 12);
      Date.now = now;
      expect(linked()).toBe(true);
      for (const x of [one, second]) x.voice.close();
    });
});
