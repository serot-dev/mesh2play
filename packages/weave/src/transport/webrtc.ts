// Mesh2Play — developed by Serot.Dev — MIT License
import { toHex, toBase64Url, fromBase64 } from '@mesh2play/core';
import type { Codec } from './codec';
import { encodeBytes, jsonCodec } from './codec';
import { SendWait } from './send-wait';
import { Listeners, type ClientChannel, type ClientStatus, type Connection, type SendOptions, type TransportKind } from './transport';

/** Signalling message exchanged through a server to set up a P2P connection. */
export interface RtcSignal {
  t: 'rtc';
  /** Target peer id (the server fills in `from`). */
  to: string;
  from?: string;
  description?: { type: string; sdp?: string };
  candidate?: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null };
  /** Which connection to that peer it is for (e.g. `'voice'`); none for the data connection. */
  ch?: string;
  /** "I am ready for your offer" (voice: the side that answers says it when it joins). */
  hello?: boolean;
  /** What a channel other than WebRTC's own carries through the signaller (`Weave`'s hub lane). */
  data?: string;
  /**
   * Which connection of the sender it comes from (random, one per connection): a signal with
   * another one, for a link that already took a description, means the other side started over.
   */
  sid?: string;
  /** The connection of the receiver it answers (its `sid`): one that is gone, and nobody takes it. */
  for?: string;
}

/** Anything that can carry signalling messages (e.g. a WebSocketClient). */
export interface Signaler {
  send(msg: RtcSignal): void;
  onMessage(fn: (msg: unknown) => void): () => void;
}

/** Constructor shape of the standard `RTCPeerConnection`. */
export type RtcPeerConnectionCtor = new (config?: RTCConfiguration) => RTCPeerConnection;

/** Options for `RtcPeer`. */
export interface RtcPeerOptions {
  /** Channel used to exchange offers/answers/candidates. */
  signaler: Signaler;
  /** Remote peer id. */
  remote: string;
  /** Exactly one side must be the initiator (e.g. the lower id). */
  initiator: boolean;
  codec?: Codec;
  /** STUN/TURN servers. */
  iceServers?: RTCIceServer[];
  /**
   * `'relay'`: hide this player's IP from the other side. Traffic goes only
   * through your TURN servers (`iceServers`), and only relay candidates are
   * signalled (a TURN server alone is not enough: the browser would still send
   * its local and public addresses as candidates). Candidates the other side
   * sends that are not relays are ignored too. Costs TURN bandwidth and a few ms.
   */
  privacy?: 'relay';
  /** Implementation (default: global `RTCPeerConnection`; in Node: `node-datachannel/polyfill`). */
  RTCPeerConnectionImpl?: RtcPeerConnectionCtor;
  /** A signal that already arrived for this connection (an offer that made `PeerLinks` start a new one). */
  first?: RtcSignal;
}

/**
 * The signalling half of a WebRTC connection: offer/answer, ICE candidates, and the IP privacy
 * of `privacy: 'relay'`. Shared by the data connection ({@link RtcPeer}) and voice (`VoiceChat`);
 * `ch` keeps several connections to the same peer apart.
 */
export class Negotiator {
  readonly pc: RTCPeerConnection;
  /** Candidates that came before the description, with the connection they are of. */
  private pendingCandidates: { c: RtcSignal['candidate']; sid?: string }[] = [];
  private readonly off: () => void;
  /** The remote description being applied now (the same one arriving twice meanwhile is skipped). */
  private applying: string | null = null;
  /** This connection's id, sent with every signal (see `RtcSignal.sid`). */
  readonly sid = toHex(crypto.getRandomValues(new Uint8Array(6)));
  /**
   * The other side's connection id, once its description was taken: from then on this connection is
   * with that one alone. What the hub kept for the page that was here before (a reload) is of others.
   */
  remoteSid: string | null = null;
  /** What it sent: its offer or answer (when), and its candidates, to send again if they were lost. */
  private sentDesc: { d: NonNullable<RtcSignal['description']>; at: number } | null = null;
  private readonly sentCandidates: NonNullable<RtcSignal['candidate']>[] = [];
  /** The public addresses STUN saw for this side and for the other (`sameNetwork`). */
  private readonly ownAt = new Set<string>();
  private readonly theirAt = new Set<string>();

  /**
   * Whether both sides were seen at one public address (behind one router: the same home or office
   * network). False when not known (`privacy: 'relay'`, no STUN).
   */
  get sameNetwork(): boolean {
    for (const a of this.ownAt) if (this.theirAt.has(a)) return true;
    return false;
  }

  private seen(set: Set<string>, line: string): void {
    const a = publicAddressOf(line);
    if (a && set.size < 8) set.add(a);
  }

  constructor(private readonly o: { signaler: Signaler; remote: string; iceServers?: RTCIceServer[]; privacy?: 'relay'; RTCPeerConnectionImpl?: RtcPeerConnectionCtor; ch?: string }) {
    const Impl = o.RTCPeerConnectionImpl ?? (globalThis as unknown as { RTCPeerConnection: RtcPeerConnectionCtor }).RTCPeerConnection;
    if (!Impl) throw new Error('RTCPeerConnection not available');
    const relayOnly = o.privacy === 'relay';
    this.pc = new Impl({ iceServers: o.iceServers ?? [], ...(relayOnly ? { iceTransportPolicy: 'relay' as const } : {}) });
    this.pc.onicecandidate = (e) => {
      if (e.candidate && !relayOnly) this.seen(this.ownAt, e.candidate.candidate);
      if (e.candidate && (!relayOnly || isRelay(e.candidate.candidate))) {
        const candidate = { candidate: relayOnly ? hideRelated(e.candidate.candidate) : e.candidate.candidate, sdpMid: e.candidate.sdpMid, sdpMLineIndex: e.candidate.sdpMLineIndex };
        if (this.sentCandidates.length < 64) this.sentCandidates.push(candidate);
        this.send({ candidate });
      }
    };
    this.off = o.signaler.onMessage((m) => void this.onSignal(m as RtcSignal));
  }

  private send(m: Pick<RtcSignal, 'description' | 'candidate'>) {
    if (m.description) this.sentDesc = { d: m.description, at: Date.now() };
    this.signal(m);
  }

  /** One signal of this connection (none of its parts: a knock). */
  private signal(m: Pick<RtcSignal, 'description' | 'candidate' | 'hello'>) {
    this.o.signaler.send({ t: 'rtc', to: this.o.remote, ...m, ...(this.o.ch ? { ch: this.o.ch } : {}), sid: this.sid, ...(this.remoteSid ? { for: this.remoteSid } : {}) });
  }

  /**
   * Its offer or answer and its candidates again, the same (a signal lost on the way left the
   * other side waiting; a copy that did arrive changes nothing there). `candidates` only: just those.
   */
  resend(candidatesOnly = false): void {
    if (!candidatesOnly && this.sentDesc) this.send({ description: this.sentDesc.d });
    for (const candidate of this.sentCandidates) this.signal({ candidate });
  }

  /** "I am here": the side that offers starts (again) when it gets this. */
  knock(): void {
    this.signal({});
  }

  /** "I am ready for your offer": the side that answers says it. */
  hello(): void {
    this.signal({ hello: true });
  }

  async offer(): Promise<void> {
    // Callers fire and forget: a connection closed meanwhile made this reject, an unhandled
    // rejection (in Node, bots and servers using node-datachannel, it stops the process).
    try {
      await this.pc.setLocalDescription(await this.pc.createOffer());
      const d = this.pc.localDescription!;
      this.send({ description: { type: d.type, sdp: this.sdpOut(d.sdp) } });
    } catch {
      /* closed, or the browser refused: the next hello or reconnect tries again */
    }
  }

  /** With `privacy: 'relay'`, candidates inside the SDP that are not relays are removed too. */
  private sdpOut(sdp: string): string {
    if (this.o.privacy !== 'relay') return sdp;
    return sdp.split(/\r?\n/).filter((l) => !l.startsWith('a=candidate:') || isRelay(l)).map(hideRelated).join('\r\n');
  }

  /** Handles one signal for this connection (it also listens to the signaller itself). */
  async onSignal(m: RtcSignal) {
    if (m?.t !== 'rtc' || m.from !== this.o.remote || (m.ch ?? undefined) !== this.o.ch) return;
    const sid = typeof m.sid === 'string' ? m.sid : undefined;
    try {
      if (m.description) {
        // An answer to another connection of this player, or a description of another of theirs.
        if ((typeof m.for === 'string' && m.for !== this.sid) || (sid && this.remoteSid && sid !== this.remoteSid)) return;
        // The same description again (a signal delivered twice) changes nothing: applying it again
        // made the browser answer again, or refuse the second answer, and the connection broke. The
        // same offer again does get the answer again (sent as before): the first may have been
        // lost. Once a second at most, or each copy of one small signal would send dozens through the hub.
        if (m.description.sdp === this.pc.remoteDescription?.sdp && m.description.type === this.pc.remoteDescription?.type) {
          if (m.description.type === 'offer' && this.sentDesc?.d.type === 'answer' && Date.now() - this.sentDesc.at > 1000) this.resend();
          return;
        }
        if (m.description.sdp === this.applying) return;
        if (m.description.type === 'answer' && this.pc.signalingState === 'stable') return; // already answered: no offer of ours waits
        this.applying = m.description.sdp ?? null;
        this.remoteSid ??= sid ?? null;
        if (this.o.privacy !== 'relay') for (const l of (m.description.sdp ?? '').split(/\r?\n/).slice(0, 512)) if (l.startsWith('a=candidate:')) this.seen(this.theirAt, l);
        await this.pc.setRemoteDescription(m.description as RTCSessionDescriptionInit).finally(() => (this.applying = null));
        // One bad candidate used to stop the loop and the answer below: the connection never opened.
        for (const { c, sid: of } of this.pendingCandidates.splice(0)) if (!of || of === this.remoteSid) await this.pc.addIceCandidate(c as RTCIceCandidateInit).catch(() => {});
        if (m.description.type === 'offer') {
          await this.pc.setLocalDescription(await this.pc.createAnswer());
          const d = this.pc.localDescription!;
          this.send({ description: { type: d.type, sdp: this.sdpOut(d.sdp) } });
        }
      } else if (!m.candidate && m.data === undefined && !(m as { hello?: unknown }).hello) {
        // A knock while its offer waits for an answer (sent a while ago): the offer may have been lost.
        if (this.pc.signalingState === 'have-local-offer' && this.sentDesc && Date.now() - this.sentDesc.at > 1000) this.resend();
      } else if (m.candidate) {
        if (this.o.privacy === 'relay' && !isRelay(String(m.candidate.candidate ?? ''))) return;
        if ((typeof m.for === 'string' && m.for !== this.sid) || (sid && this.remoteSid && sid !== this.remoteSid)) return;
        this.seen(this.theirAt, String(m.candidate.candidate ?? ''));
        if (this.pc.remoteDescription) await this.pc.addIceCandidate(m.candidate as RTCIceCandidateInit);
        else if (this.pendingCandidates.length < 64) this.pendingCandidates.push({ c: m.candidate, ...(sid ? { sid } : {}) }); // a flood before the offer is not kept
      }
    } catch {
      /* malformed signal: ignore */
    }
  }

  close(): void {
    this.off();
    this.pc.close();
  }
}

/**
 * Sent once on the reliable channel when it opens: "my side is open and listening". Not JSON (and
 * not a message of any codec), so a peer of an older version drops it as unreadable.
 */
const READY = '\u0000m2p.ready';
/** A peer that never says it is ready (an older version) is taken as open after this long. */
const READY_FALLBACK_MS = 1500;
/**
 * Still not open this long after it started: its signals are sent again (a lost offer or answer
 * kept a link waiting until it was given up on, 20 s later, on a busy machine).
 */
const NUDGE_MS = [3000, 8000];
/**
 * A message bigger than this goes in numbered pieces, put together on the other side: every browser
 * takes this much in one message (Chrome no more than 256 KiB, some 64), and a big one sent whole
 * threw out of `send`.
 */
const PIECE_BYTES = 16 * 1024;
/** A piece starts with these two bytes (no message of either codec does), then its message's number, its place and how many. */
const PIECE_HEAD = 10;
/** A message in more pieces than this (8 MiB) is not sent; one not whole this long after its first piece came is dropped. */
const MAX_PIECES = 512;
const PIECES_MS = 15_000;
/** Messages put together at once from one peer, at most. */
const MAX_PARTIAL = 4;

/**
 * Direct peer-to-peer channel over WebRTC (UDP). Two data channels:
 * `reliable` (ordered) and `fast` (unordered, no retransmits, UDP-like).
 * This is how players talk directly.
 *
 * @example
 * ```ts
 * const peer = new RtcPeer({ signaler: wsClient, remote: 'node-42', initiator: myId < 'node-42' });
 * peer.onStatus((s) => s === 'open' && peer.send({ t: 'hello' }));
 * peer.send({ t: 'pos', x, y }, { reliable: false });
 * ```
 *
 * The status turns `open` only when both sides are: each one says so on its reliable channel as
 * soon as it opens, and waits to hear the other. A message sent the moment `open` fires is then
 * never lost because the other side was still opening (which happened, rarely, in Chrome).
 */
export class RtcPeer implements ClientChannel {
  readonly kind: TransportKind = 'webrtc';
  status: ClientStatus = 'connecting';
  readonly pc: RTCPeerConnection;
  private readonly neg: Negotiator;
  /** This connection's id, sent with its signals (see `RtcSignal.sid`). */
  get sid(): string {
    return this.neg.sid;
  }
  /** The other side's connection id, once this one took its description. */
  get remoteSid(): string | null {
    return this.neg.remoteSid;
  }
  /** Whether both sides were seen at one public address (behind one router). */
  get sameNetwork(): boolean {
    return this.neg.sameNetwork;
  }
  private reliableCh: RTCDataChannel | null = null;
  private fastCh: RTCDataChannel | null = null;
  private readonly fastWait = new SendWait(() => this.fastCh?.bufferedAmount ?? 0);
  private codec: Codec;
  private msgs = new Listeners<[unknown]>();
  private statuses = new Listeners<[ClientStatus, string | undefined]>();
  /** The other side said its channel is open (see READY). */
  private peerReady = false;
  private readyTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly nudges: ReturnType<typeof setTimeout>[] = [];
  /** Big messages: the number of the last one sent in pieces, and those coming in pieces. */
  private pieceId = 0;
  private readonly partial = new Map<number, { parts: (Uint8Array | undefined)[]; got: number; at: number }>();

  constructor(o: RtcPeerOptions) {
    this.codec = o.codec ?? jsonCodec;
    this.neg = new Negotiator(o);
    this.pc = this.neg.pc;
    if (o.first) void this.neg.onSignal(o.first);
    this.pc.onconnectionstatechange = () => {
      if (['failed', 'closed', 'disconnected'].includes(this.pc.connectionState)) this.setStatus('closed', this.pc.connectionState);
    };
    if (o.initiator) {
      this.bind(this.pc.createDataChannel('reliable', { ordered: true }));
      this.bind(this.pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
      void this.neg.offer();
    } else {
      this.pc.ondatachannel = (e) => this.bind(e.channel);
    }
    for (const ms of NUDGE_MS) {
      const h = setTimeout(() => this.nudge(!!o.initiator), ms);
      (h as { unref?: () => void })?.unref?.();
      this.nudges.push(h);
    }
  }

  /** Not open yet: what may have been lost goes again (the offer, or a knock for one, or the answer). */
  private nudge(initiator: boolean): void {
    if (this.status !== 'connecting') return;
    const state = this.pc.signalingState;
    if (initiator) this.neg.resend(state !== 'have-local-offer');
    else if (!this.pc.remoteDescription) this.neg.knock();
    else this.neg.resend();
  }

  private setStatus(s: ClientStatus, reason?: string) {
    if (this.status === s || this.status === 'closed') return; // closed is final
    clearTimeout(this.readyTimer);
    for (const h of this.nudges) clearTimeout(h);
    this.status = s;
    // Given up on (disconnected, a channel closed): the connection itself is closed too. It used to
    // stay alive underneath, so the other side, which still reached it, went on seeing an open link
    // that nobody read, and never connected again.
    if (s === 'closed') this.neg.close();
    this.statuses.emit(s, reason);
  }

  private bind(ch: RTCDataChannel) {
    ch.binaryType = 'arraybuffer';
    if (ch.label === 'fast') this.fastCh = ch;
    else this.reliableCh = ch;
    ch.onopen = () => {
      if (ch !== this.reliableCh || ch.readyState !== 'open') return;
      ch.send(READY); // "my side is open and listening"
      if (this.peerReady) this.setStatus('open');
      else this.readyTimer ??= setTimeout(() => this.setStatus('open'), READY_FALLBACK_MS); // an older peer
    };
    ch.onclose = () => {
      if (ch === this.reliableCh) this.setStatus('closed', 'channel_closed');
    };
    ch.onmessage = (e) => {
      if (e.data === READY) {
        this.peerReady = true;
        if (this.reliableCh?.readyState === 'open') this.setStatus('open');
        return;
      }
      try {
        let data: string | Uint8Array = typeof e.data === 'string' ? e.data : new Uint8Array(e.data as ArrayBuffer);
        if (typeof data !== 'string' && data.length > PIECE_HEAD && data[0] === 0 && data[1] === 0xfe) {
          const whole = this.piece(data);
          if (!whole) return;
          data = whole;
        }
        this.msgs.emit(this.codec.decode(data));
      } catch {
        /* drop corrupt message */
      }
    };
  }

  get late(): number {
    return this.fastWait.late;
  }

  /**
   * Sends a message: on the fast lane if `reliable: false`, else on the reliable one. One bigger
   * than 16 KiB goes in pieces on the reliable lane, put together on the other side. Never throws:
   * a message the channel will not take (closing, its buffer full) is dropped, as on a link that went.
   */
  send(msg: unknown, opts?: SendOptions): void {
    const data = encodeBytes(this.codec, msg);
    const big = data.length > PIECE_BYTES;
    const ch = !big && opts?.reliable === false && this.fastCh?.readyState === 'open' ? this.fastCh : this.reliableCh;
    if (ch?.readyState !== 'open') return;
    try {
      if (!big) {
        ch.send(data as Uint8Array<ArrayBuffer>);
        if (ch === this.fastCh) this.fastWait.sent(data.length);
        return;
      }
      const step = PIECE_BYTES - PIECE_HEAD;
      const count = Math.ceil(data.length / step);
      if (count > MAX_PIECES) return;
      const id = (this.pieceId = (this.pieceId + 1) >>> 0);
      for (let i = 0; i < count; i++) {
        const body = data.subarray(i * step, (i + 1) * step);
        const p = new Uint8Array(PIECE_HEAD + body.length);
        const v = new DataView(p.buffer);
        p[1] = 0xfe;
        v.setUint32(2, id);
        v.setUint16(6, i);
        v.setUint16(8, count);
        p.set(body, PIECE_HEAD);
        ch.send(p);
      }
    } catch {
      /* the channel would not take it: dropped */
    }
  }

  /** A piece of a big message: the whole message once its last piece came, else null. */
  private piece(bytes: Uint8Array): Uint8Array | null {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const id = v.getUint32(2), i = v.getUint16(6), count = v.getUint16(8);
    if (count < 2 || count > MAX_PIECES || i >= count) return null;
    const now = Date.now();
    for (const [k, x] of this.partial) if (now - x.at > PIECES_MS) this.partial.delete(k);
    let p = this.partial.get(id);
    if (!p) {
      if (this.partial.size >= MAX_PARTIAL) this.partial.delete(this.partial.keys().next().value!);
      this.partial.set(id, (p = { parts: new Array<Uint8Array | undefined>(count), got: 0, at: now }));
    }
    if (p.parts.length !== count || p.parts[i]) return null;
    p.parts[i] = bytes.slice(PIECE_HEAD);
    if (++p.got < count) return null;
    this.partial.delete(id);
    const out = new Uint8Array(p.parts.reduce((n, x) => n + x!.length, 0));
    let at = 0;
    for (const x of p.parts) {
      out.set(x!, at);
      at += x!.length;
    }
    return out;
  }

  onMessage(fn: (msg: unknown) => void): () => void {
    return this.msgs.add(fn);
  }

  onStatus(fn: (s: ClientStatus, reason?: string) => void): () => void {
    return this.statuses.add(fn);
  }

  close(): void {
    this.neg.close();
    this.setStatus('closed', 'closed');
  }
}

/** The public address in an ICE candidate line, as a STUN server saw it (`srflx`); null for any other. */
function publicAddressOf(line: string): string | null {
  const f = line.replace(/^a=/, '').replace(/^candidate:/, '').trim().split(/\s+/);
  return f.length >= 8 && f[6] === 'typ' && f[7] === 'srflx' && f[4]!.length <= 64 ? f[4]!.toLowerCase() : null;
}

/** An ICE candidate of type relay (TURN), the only kind that does not reveal an address. */
function isRelay(candidate: string): boolean {
  return / typ relay( |$)/.test(candidate);
}

/** A relay candidate can still carry the player's public address as its "related address": blank it. */
function hideRelated(candidate: string): string {
  return candidate.replace(/ raddr \S+ rport \d+/, ' raddr 0.0.0.0 rport 0');
}

/**
 * Server-side signalling relay. It only forwards offers/answers/candidates
 * between authenticated connections, stamps the real sender (no spoofing) and
 * enforces who may talk to whom.
 *
 * @example
 * ```ts
 * const relay = new SignalingRelay((from, to) => sameRoom(from, to));
 * transport.onConnection((conn) => relay.register(conn.meta.peerId, conn));
 * router.on('rtc', RtcSignalSchema, (conn, msg) => relay.relay(conn.meta.peerId, msg));
 * ```
 */
export class SignalingRelay {
  private peers = new Map<string, Connection<unknown>>();

  constructor(private readonly allow: (from: string, to: string) => boolean = () => true) {}

  register(peerId: string, conn: Connection<unknown>): void {
    this.peers.set(peerId, conn);
    conn.onClose(() => {
      if (this.peers.get(peerId) === conn) this.peers.delete(peerId);
    });
  }

  /** Forwards a signal. Returns `false` if the target is unknown or not allowed. */
  relay(from: string, msg: RtcSignal): boolean {
    const target = this.peers.get(msg.to);
    if (!target || from === msg.to || !this.allow(from, msg.to)) return false;
    target.send({ ...msg, from });
    return true;
  }
}

/**
 * Signalling with no server at all: the two players exchange short codes by
 * copy/paste, QR code, chat or voice. Perfect for game jams, LAN parties,
 * local multiplayer on two phones or a match against a friend, without any
 * hosting. Each side exports everything it has sent so far; importing the
 * other side's code delivers the messages that were not seen yet.
 *
 * @example
 * ```ts
 * const sig = new ManualSignaler('host');
 * const peer = new RtcPeer({ signaler: sig, remote: 'guest', initiator: true });
 * await sig.settled();                 // ICE candidates gathered
 * showToFriend(sig.export());          // friend pastes it, sends back theirs
 * sig.import(await askFriendsCode());
 * ```
 */
export class ManualSignaler implements Signaler {
  private readonly outbox: RtcSignal[] = [];
  private readonly seen = new Set<string>();
  private readonly listeners = new Set<(msg: unknown) => void>();
  private lastSend = 0;

  constructor(private readonly self: string) {}

  send(msg: RtcSignal): void {
    this.outbox.push({ ...msg, from: this.self });
    this.lastSend = Date.now();
  }

  onMessage(fn: (msg: unknown) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Resolves once nothing new has been sent for `quietMs` (default 600 ms). */
  async settled(quietMs = 600, timeoutMs = 10_000): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (this.outbox.length && Date.now() - this.lastSend >= quietMs) return;
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  /** Code to give to the other player (everything sent so far). */
  export(): string {
    return `m2p1.${toBase64Url(JSON.stringify(this.outbox))}`;
  }

  /** Delivers the other player's code. Returns how many new messages it contained. */
  import(code: string): number {
    if (!code.startsWith('m2p1.')) throw new Error('ManualSignaler: not a Mesh2Play code');
    const msgs = JSON.parse(new TextDecoder().decode(fromBase64(code.slice(5)))) as RtcSignal[];
    if (!Array.isArray(msgs) || msgs.length > 200) throw new Error('ManualSignaler: invalid code');
    let n = 0;
    for (const m of msgs) {
      const key = JSON.stringify(m);
      if (m?.t !== 'rtc' || m.to !== this.self || this.seen.has(key)) continue;
      this.seen.add(key);
      n++;
      for (const fn of this.listeners) fn(m);
    }
    return n;
  }
}
