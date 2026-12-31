// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * How many players one hub holds, over real HTTP: `npx tsx examples/bench/hub-players.ts <world|rooms|edge> [players…]`.
 *
 * The hub runs in a process of its own and the players in others, each asking what a player of `joinWorld`
 * asks (`HubSignaler`, `GameMesh`, `Rooms`): its poll, held 20 s; its presence read again (the mesh every
 * 2 min; in a room, the scene every 15 s and its seat every 20 s); its save every 5 min; and one in 20 min
 * comes in anew, with 10 signals to open its links. For every 6,000 players, a batch of 100 receipts a
 * second. With `edge`, eight edge hubs ask for all of them (`POST /v1/edge/relay`).
 *
 * `M2P_HUB=http://…` measures a hub that is running (the PHP one): only one of yours, made for this. Its
 * players sign up first, so it needs `bcrypt_cost` 4 and high limits (`rate_per_minute`, `room_limits`), and for
 * `edge` the keys this prints with `M2P_HUB=keys`. `M2P_PROCS=php-fpm8.3,mariadbd` adds what those programs take (Linux).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { Agent, createServer, request } from 'node:http';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { HubClient, type EdgeRelay } from '@mesh2play/hub';
import { createHub, toNodeHandler } from '@mesh2play/hub/server';
import { generateKeyPair, publicKeyOf, signBatch, type Receipt } from '@mesh2play/proof';

type Kind = 'world' | 'rooms' | 'edge';
interface Player { token: string; key: string; at: string; room?: string; pass?: string }
interface Report { requests: number; errors: Record<string, number>; signals: number[] }

const PORT = 38_900, ROOM = 8, EDGES = 8, WORKERS = 2, MEASURE_MS = Number(process.env.MEASURE_MS ?? 20_000);
const remote = process.env.M2P_HUB, HUB = new URL(remote?.startsWith('http') ? remote : `http://127.0.0.1:${PORT}`);
const [kind, role] = [(process.argv[2] ?? 'world') as Kind, process.env.BENCH_ROLE];
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const pct = (xs: number[], q: number) => Math.round([...xs].sort((a, b) => a - b)[Math.floor(q * (xs.length - 1))] ?? NaN);
const hex = (bytes: number) => randomBytes(bytes).toString('hex');
const edgeSecret = (i: number) => String(i + 1).padStart(64, '0');
const edges = [...Array(EDGES)].map((_, i) => ({ url: `http://127.0.0.1:${PORT + 1 + i}`, key: publicKeyOf(edgeSecret(i)) }));

/** Seconds of a core each of `M2P_PROCS` has taken so far. */
const taken = (): [string, number][] => (process.env.M2P_PROCS?.split(',') ?? []).map((name) => [name, readdirSync('/proc').filter((p) => /^\d+$/.test(p)).reduce((sum, p) => {
  try {
    const stat = readFileSync(`/proc/${p}/stat`, 'utf8'), rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return stat.includes(`(${name})`) ? sum + (Number(rest[11]) + Number(rest[12])) / 100 : sum;
  } catch {
    return sum; // (It ended meanwhile.)
  }
}, 0)]);

/** One request, on connections kept open. Node's own client: `fetch` costs these processes several times more. */
const agent = new Agent({ keepAlive: true, maxSockets: Infinity });
function ask<T = Record<string, unknown>>(host: string, method: string, path: string, token = '', body?: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const req = request({ agent, host, port: HUB.port || 80, method, path: `/v1${path}`, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(text ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } : {}) } }, (res) => {
      let got = '';
      res.setEncoding('utf8').on('data', (d: string) => (got += d)).on('error', reject).on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`${path.split(/[?/]/).slice(1, 3).join('/')} ${res.statusCode} ${got.slice(0, 60)}`));
        resolve(JSON.parse(got) as T);
      });
    });
    req.on('error', (e: NodeJS.ErrnoException) => reject(new Error(e.code ?? e.message)));
    req.end(text);
  });
}

if (remote === 'keys') console.log(JSON.stringify(edges));
else if (role === 'hub') await runHub();
else if (role === 'players') await runPlayers();
else await main();

// ---------- The hub ----------

/** Accounts with a key and a session each, as if they had signed up: signing up for real takes 5 ms of the hub each. */
function seeded(secret: string, n: number): { restore: string; players: Player[] } {
  const state = JSON.parse(createHub({ secret }).snapshot()) as { accounts: { $map: unknown[] }; keyOwner: { $map: unknown[] } };
  const players = [...Array(n)].map((): Player => {
    const id = randomUUID(), key = hex(32), payload = Buffer.from(JSON.stringify({ sub: id, v: 0, exp: Math.floor(Date.now() / 1000) + 86_400 })).toString('base64url');
    state.accounts.$map.push([id, { id, email: `${id}@bench.test`, hash: 'none', googleSub: null, keys: [key], banned: false, sv: 0, created: Date.now() }]);
    state.keyOwner.$map.push([key, id]);
    return { token: `${payload}.${createHmac('sha256', secret).update(`token|${payload}`).digest('hex')}`, key, at: '' };
  });
  return { restore: JSON.stringify(state), players };
}

async function runHub(): Promise<void> {
  const secret = 'h'.repeat(40), { restore, players } = seeded(secret, Number(process.env.BENCH_PLAYERS));
  const hub = createHub({
    secret, restore, adminToken: 'bench', bcryptCost: 4, ratePerMinute: 1e7, roomLimits: { 'm:': 1e6, 'w:': 1e6 },
    committeeValuePerHour: 1e9, edges,
  });
  let requests = 0, was = process.cpuUsage(), at = performance.now();
  const late = monitorEventLoopDelay({ resolution: 10 });
  late.enable();
  const server = createServer(toNodeHandler((r) => (requests++, hub.fetch(r))));
  server.listen(PORT, '0.0.0.0', 8192, () => process.send!(players));
  process.on('message', (m) => {
    if (m === 'stop') process.exit(0); // (By itself, so a profile is written.)
    const used = process.cpuUsage(was), s = (performance.now() - at) / 1000;
    process.send!({ cpu: Math.round((used.user + used.system) / 1e4 / s), mb: Math.round(process.memoryUsage().rss / 1e6), requests: Math.round(requests / s), stall: Math.round(late.max / 1e6) });
    [was, at, requests] = [process.cpuUsage(), performance.now(), 0];
    late.reset();
  });
}

// ---------- The players ----------

async function runPlayers(): Promise<void> {
  // (An address of its own to reach the hub at: one machine has 28,000 ports for each.)
  const host = remote ? HUB.hostname : `127.0.0.${2 + Number(process.env.BENCH_WORKER)}`;
  let requests = 0, errors: Record<string, number> = {}, signals: number[] = [], longPoll = true;
  const all: Player[] = [];
  const say = async <T>(p: Player | undefined, method: string, path: string, body?: unknown): Promise<T | undefined> => {
    requests++;
    try {
      return await ask<T>(host, method, path, p?.token, body);
    } catch (e) {
      const m = (e as Error).message;
      errors[m] = (errors[m] ?? 0) + 1;
      return undefined;
    }
  };
  const announce = (p: Player, room: string) => say(p, 'POST', '/signal/announce', { room, peer: p.key, tab: 'main', info: 'd=p;m=o;v=4;g=1,2,3' });
  /** `fn` every `ms` from a random moment on, one at a time. */
  const every = async (ms: number, fn: () => Promise<unknown>) => {
    await wait(Math.random() * ms);
    for (;;) {
      const t = performance.now();
      await fn();
      await wait(Math.max(0, ms - (performance.now() - t)));
    }
  };
  const scene = (p: Player) => (p.room ? `r:${p.room}` : 'w:bench');
  const enter = async (p: Player) => {
    p.pass = (await say<{ pass?: string }>(p, 'GET', '/ice'))?.pass;
    if (kind === 'edge') return; // (its edge hub says the rest)
    if (kind === 'rooms') p.room = (await say<{ room?: { id: string } }>(p, 'POST', '/rooms/join', { code: p.at, peer: p.key, tab: 'main' }))?.room?.id;
    await announce(p, 'm:bench');
    await announce(p, scene(p));
  };
  const poll = async (p: Player) => {
    // (The first one for part of the time, so they do not all come back together.)
    let after = 0, held = 1 + Math.floor(Math.random() * 20);
    for (;;) {
      const t = performance.now();
      const r = await say<{ cursor: number; longPoll?: boolean; messages: { data: string }[] }>(p, 'GET', `/signal/poll?room=m:bench&peer=${p.key}&after=${after}&tab=main&wait=${held}&also=${scene(p)}&info=d%3Dp`);
      for (const m of r?.messages ?? []) {
        const { sent } = JSON.parse(m.data) as { sent: number };
        // (Only those of this process: another's clock starts elsewhere.)
        if (sent) signals.push(performance.now() - sent);
      }
      after = r?.cursor ?? after;
      held = 20;
      longPoll = r ? r.longPoll === true : longPoll;
      // A hub that does not hold it: every 2 s in a room, every 25 s in the open world.
      if (!r || !r.longPoll) await wait(Math.max(0, (kind === 'rooms' ? 2000 : 25_000) - (performance.now() - t)));
    }
  };
  /** One of `n` players in 20 minutes comes in anew, and its links open with 10 signals. */
  const newcomers = async () => {
    for (;;) {
      await wait(1_200_000 / Math.max(1, all.length));
      const p = all[Math.floor(Math.random() * all.length)]!;
      const others = kind === 'rooms' ? all.filter((x) => x.room === p.room && x !== p) : all;
      void enter(p).then(() => {
        for (let i = 0; i < 10; i++) {
          const to = others[Math.floor(Math.random() * others.length)];
          if (!to) continue;
          const data = JSON.stringify({ sent: performance.now(), sdp: 'x'.repeat(1500) });
          if (kind === 'edge') sends[i % sends.length]!.push({ pass: p.pass!, from: p.key, to: to.key, room: 'w:bench', data });
          else void say(p, 'POST', '/signal/send', { room: scene(p), from: p.key, to: to.key, data });
        }
      });
    }
  };
  /** This process's edge hubs (`packages/edge/src/desk.ts`): each asks for its share of the players, told again every 35 s. */
  const sends: NonNullable<EdgeRelay['send']>[] = [...Array(EDGES / WORKERS)].map(() => []);
  const edgeHub = async (n: number) => {
    const i = Number(process.env.BENCH_WORKER) * sends.length + n, key = edges[i]!.key, run = hex(16), told = new Map<string, number>(), got = new Set<number>();
    const c = new HubClient({ url: `http://${host}:${HUB.port || 80}` });
    await c.signInAsEdge(edgeSecret(i), key);
    let after = 0, read = 0;
    const relay = async (what: Partial<EdgeRelay>) => {
      const r = await say<{ cursor: number; messages: { id: number; data: string }[]; entered: { error?: string }[]; sent: { error?: string }[] }>({ token: c.token!, key, at: '' }, 'POST', '/edge/relay', { run, after, ...what });
      for (const e of [...(r?.entered ?? []), ...(r?.sent ?? [])]) if (e.error) errors[e.error] = (errors[e.error] ?? 0) + 1;
      return r;
    };
    void (async () => {
      for (;;) {
        const t = performance.now(), r = await relay({ wait: 20 });
        // (The PHP hub gives one again for a while: once is enough.)
        for (const m of r?.messages ?? []) {
          if (got.has(m.id)) continue;
          got.add(m.id);
          signals.push(performance.now() - (JSON.parse(m.data) as { sent: number }).sent);
        }
        after = Math.max(after, r?.cursor ?? 0);
        await wait(Math.max(0, 500 - (performance.now() - t)));
      }
    })();
    for (;;) {
      const t = performance.now(), enter: NonNullable<EdgeRelay['enter']> = [];
      for (let j = n; j < all.length && enter.length < 199; j += sends.length) {
        const p = all[j]!;
        if (!p.pass || (told.get(p.key) ?? -Infinity) > t - 35_000) continue;
        told.set(p.key, t);
        for (const room of ['m:bench', 'w:bench']) enter.push({ pass: p.pass, peer: p.key, room, tab: 'main', info: 'd=p;m=o;v=4' });
      }
      const views = t - read > 1000 ? ((read = t), ['m:bench', 'w:bench']) : [];
      await relay({ enter, send: sends[n]!.splice(0, 100), rooms: views });
      await wait(Math.max(0, 300 - (performance.now() - t)));
    }
  };
  const judges = [...Array(3)].map(() => generateKeyPair());
  let tick = 0;
  const receipts = async () => {
    const list: Receipt[] = [...Array(100)].map((_, i) => ({ kind: 'xp', player: all[(tick * 100 + i) % all.length]!.key, data: { xp: 10 }, sector: Number(process.env.BENCH_WORKER), tick: tick * 100 + i, checkpoint: `c${tick}`, value: 5 }));
    tick++;
    await say(all[0], 'POST', '/receipts/batch', { receipts: list, members: judges.map((k) => k.publicKey), signatures: judges.map((k) => signBatch(k.secretKey, k.publicKey, list)) });
  };
  const save = async (p: Player) => {
    const now = await say<{ version: number }>(p, 'GET', '/save');
    if (now) await say(p, 'PUT', '/save', { version: now.version, data: { bag: 'x'.repeat(2000) } });
  };

  process.on('message', async (m: { players?: Player[]; report?: boolean; reset?: boolean }) => {
    if (m.players) {
      const mine = m.players;
      let next = 0;
      await Promise.all([...Array(16)].map(async () => { while (next < mine.length) await enter(mine[next++]!); }));
      const first = !all.length;
      all.push(...mine);
      if (first) void newcomers();
      if (first && kind === 'edge') for (const n of sends.keys()) void edgeHub(n);
      if (first) void (async () => { for (;;) { await Promise.all([receipts(), wait(6_000_000 / all.length)]); } })();
      for (const p of mine) {
        void every(300_000, () => save(p));
        if (kind === 'edge') continue;
        void wait(Math.random() * 10_000).then(() => poll(p));
        void every(120_000, () => announce(p, 'm:bench'));
        if (kind !== 'rooms') continue;
        void every(15_000, () => announce(p, scene(p)));
        void every(20_000, () => say(p, 'POST', `/rooms/${p.room}/seat`, { peer: p.key, tab: 'main' }));
      }
      process.send!('in');
    }
    if (m.report) process.send!({ requests, errors, signals } satisfies Report);
    if (m.reset || m.report) [requests, errors, signals] = [0, {}, []];
  });
  process.send!('ready');
}

// ---------- The measure ----------

async function main(): Promise<void> {
  const steps = process.argv.slice(3).map(Number).filter((n) => n > 0);
  const start = async (what: string, env: Record<string, string> = {}): Promise<{ child: ChildProcess; said: unknown }> => {
    const child = spawn(process.execPath, [...(what === 'hub' ? (process.env.BENCH_NODE?.split(' ') ?? []) : []), '--max-old-space-size=6000', '--import', 'tsx', fileURLToPath(import.meta.url), kind], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { ...process.env, BENCH_ROLE: what, ...env } });
    return { said: await new Promise((r) => child.once('message', r)), child };
  };
  const tell = <T>(c: ChildProcess, m: unknown) => new Promise<T>((r) => (c.once('message', r as never), c.send(m as never)));
  if (!steps.length) steps.push(2000, 5000, 10_000);
  const { child: hub, said } = remote ? { child: undefined, said: [] } : await start('hub', { BENCH_PLAYERS: String(Math.max(...steps)) });
  const workers = await Promise.all([...Array(WORKERS)].map(async (_, i) => (await start('players', { BENCH_WORKER: String(i) })).child));
  const host = HUB.hostname;

  let probes: number[] = [];
  const probe = setInterval(() => {
    const t = performance.now();
    void ask(host, 'GET', '/health').then(() => probes.push(performance.now() - t), () => probes.push(Infinity));
  }, 50);

  let made = 0;
  for (const n of steps) {
    const t = performance.now(), fresh = await rooms(host, remote ? await signUp(host, n - made) : (said as Player[]).slice(made, n));
    const joined = performance.now();
    made = n;
    await Promise.all(workers.map((w, i) => tell(w, { players: fresh.filter((_, j) => Math.floor(j / ROOM) % WORKERS === i) })));
    const entered = performance.now();
    // (Until every player polls, or its edge hub has told the hub of it.)
    await wait(kind === 'edge' ? 25_000 : 13_000);
    for (const w of workers) w.send({ reset: true });
    if (hub) await tell(hub, '?');
    probes = [];
    const before = taken();
    await wait(MEASURE_MS);
    const used = taken().map(([name, s], i) => `${name} ${Math.round((s - before[i]![1]) / MEASURE_MS * 1e5)} %`).join(', ');
    const h = hub && (await tell<{ cpu: number; mb: number; requests: number; stall: number }>(hub, '?'));
    const p = probes, reports = await Promise.all(workers.map((w) => tell<Report>(w, { report: true })));
    const signals = reports.flatMap((r) => r.signals), errors = reports.reduce<Record<string, number>>((sum, r) => (Object.entries(r.errors).forEach(([k, v]) => (sum[k] = (sum[k] ?? 0) + v)), sum), {});
    console.log(`${kind} · ${n} players · ${h?.requests ?? Math.round(reports.reduce((s, r) => s + r.requests, 0) / (MEASURE_MS / 1000))} requests/s` +
      `${h ? ` · hub ${h.cpu} % of a core, ${h.mb} MB, longest stop ${h.stall} ms` : ''}${used ? ` · of a core: ${used}` : ''} · a short request: half in ${pct(p, 0.5)} ms, 99 % in ${pct(p, 0.99)} ms · a signal: half in ${pct(signals, 0.5)} ms, 99 % in ${pct(signals, 0.99)} ms (${signals.length})` +
      ` · ${remote ? `signed up ${Math.round(fresh.length / ((joined - t) / 1000))}/s, ` : ''}came in ${Math.round(fresh.length / ((entered - joined) / 1000))}/s${Object.keys(errors).length ? ` · errors ${JSON.stringify(errors)}` : ''}`);
  }
  clearInterval(probe);
  for (const c of workers) c.kill();
  hub?.send('stop');
  await wait(500);
  process.exit(0);
}

/** New accounts with a key each. */
async function signUp(host: string, n: number): Promise<Player[]> {
  const out: Player[] = [];
  let next = 0;
  await Promise.all([...Array(16)].map(async () => {
    while (next < n) {
      const i = next++, c = new HubClient({ url: `http://${host}:${HUB.port || 80}` }), k = generateKeyPair();
      await c.register(`${hex(8)}@bench.test`, 'a-good-password');
      await c.registerKey(k.secretKey, k.publicKey);
      out[i] = { token: c.token!, key: k.publicKey, at: '' };
    }
  }));
  return out;
}

/** In `rooms`, eight to a room: each group's first makes it. */
async function rooms(host: string, players: Player[]): Promise<Player[]> {
  if (kind !== 'rooms') return players;
  for (let i = 0; i < players.length; i += ROOM) {
    const r = await ask<{ room: { code: string } }>(host, 'POST', '/rooms', players[i]!.token, { type: 'default', visibility: 'public', peer: players[i]!.key, tab: 'main' });
    for (const p of players.slice(i, i + ROOM)) p.at = r.room.code;
  }
  return players;
}
