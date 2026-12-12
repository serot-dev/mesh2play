// Mesh2Play — developed by Serot.Dev — MIT License
import type { Codec } from './codec';
import type { ClientChannel } from './transport';
import { WebSocketClient, type WebSocketClientOptions } from './ws-client';
import { WebTransportClient, type WebTransportClientOptions } from './webtransport';

/** Options for `connectBest`. */
export interface ConnectBestOptions {
  codec?: Codec;
  /** Preferred: HTTP/3 over UDP. Skipped if the browser lacks WebTransport. */
  webTransport?: { url: string } & Omit<WebTransportClientOptions, 'codec'>;
  /** Fallback that works everywhere (TCP). */
  webSocket?: { url: string } & Omit<WebSocketClientOptions, 'codec'>;
  /** Time to wait for each attempt before falling back (default 3000 ms). */
  timeoutMs?: number;
}

function waitOpen(ch: ClientChannel, ms: number): Promise<boolean> {
  if (ch.status === 'open') return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      off();
      resolve(false);
    }, ms);
    const off = ch.onStatus((s) => {
      if (s === 'connecting') return;
      clearTimeout(timer);
      off();
      resolve(s === 'open');
    });
  });
}

/**
 * Connects with the fastest transport available: WebTransport (UDP) first,
 * then WebSocket. Corporate or hotel networks that block UDP still work.
 * Your game code does not change: both return a {@link ClientChannel}.
 *
 * @example
 * ```ts
 * const net = await connectBest({
 *   codec: msgpackCodec(),
 *   webTransport: { url: 'https://game.example.com:4433/game', ticket: getTicket },
 *   webSocket: { url: `wss://${location.host}/ws` },
 * });
 * console.log(net.kind); // 'webtransport' or 'websocket'
 * ```
 */
export async function connectBest(o: ConnectBestOptions): Promise<ClientChannel> {
  const timeout = o.timeoutMs ?? 3000;
  const hasWT = !!(o.webTransport?.WebTransportImpl ?? (globalThis as { WebTransport?: unknown }).WebTransport);
  if (o.webTransport && hasWT) {
    const { url, ...rest } = o.webTransport;
    // No retries while it is tried (the fallback comes next), but reconnecting like the WebSocket
    // once it worked: it used to be created with no reconnect at all, so a game that got
    // WebTransport lost its connection for good at the first drop.
    const wt = new WebTransportClient(url, { ...rest, codec: o.codec, reconnect: rest.reconnect === false ? false : 'after-open' });
    if (await waitOpen(wt, timeout)) return wt;
    wt.close();
  }
  if (o.webSocket) {
    const { url, ...rest } = o.webSocket;
    const ws = new WebSocketClient(url, { ...rest, codec: o.codec });
    await waitOpen(ws, timeout);
    return ws; // returned even if still connecting: it keeps retrying on its own
  }
  throw new Error('connectBest: no transport could be used');
}
