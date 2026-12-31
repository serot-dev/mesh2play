---
description: "Run a Mesh2Play app day to day: updates, maintenance, news and events, staff, moderation, reports and undoing what a cheat won."
---
# The panel and day to day

**You will have** a panel on your hub, for a phone too, to see who is there, publish news and decide on reports.

<Drawing name="operate" />

## The staff page

Open `/admin` on your hub (`https://your-hub/admin`, also from a sub-folder; made for a phone too) and sign in with a staff account, so the log says who did what, or with the admin token. The page keeps nothing in the browser: closing it signs you out. Each one sees only what its roles allow:

| Tab | What it does | Permission |
|---|---|---|
| Online | Each room, its players and how each one is connected; and each [edge hub](/guide/scaling#edge-hubs), if you have any: whether it works, since when, and how many play through it | `flags` |
| Reports | What players and committees say of whom, those with most by accounts with standing first | `judge` |
| Appeals | Who appealed and why: it was right, or it was wrong and everything is given back | `judge` |
| Accounts | All of them, the newest first: search by the start of an email, a character's name or an id, or show only those with a role, banned or muted (`accounts`; without it, one account by its id, device key or whole email). Of each one, its state, reports and verdicts; decide (with a ban, and undoing what it won, seen before you do it), mute, throw out, give, roles | the one for each thing |
| Staff | Who has a role, what each role may do, and giving one | `roles` |
| Published | News, notices, events, settings and gifts, on a calendar: publish, change, end | `announce`, `config` |
| Rooms | Every room; close one | `rooms` |
| Server | Maintenance and the newest version of the game | `maintenance` |
| Activity | What the hub noticed by itself, and what the staff did | `flags` |

What cannot be taken back asks once more. Everything it does is in the [API](/packages/hub-api#api-v1): `adminMe(t)` says what somebody may do, `adminAccount(t, q)` finds a player, `adminAccounts(t, { q, is, after })` lists them a page at a time, `adminRoleList(t)` says what each role may do, and `adminEdges(t)` how the edge hubs are.

### Who is online

In code, `adminOnline(t)` (`flags`), a page at a time.

| Column | What it shows |
|---|---|
| Player | Account (guest or not) |
| Device | Phone, tablet or PC, and its network: easy or hard NAT, UDP blocked, IPv6 |
| Role | What the game says (`player`, `spectator`) |
| Connections | How many players of its room it reaches directly (local network, internet, TURN), through another player, through the hub, still connecting, or with no way |
| Carrying | Pairs it carries for others, its neighbours on the game's mesh, and whether it reaches players on hard NATs without TURN |

Players send this note themselves (`describeConnections` + `HubSignaler.setInfo`) with the presence they send anyway: no extra request, and the hub only stores it next to that presence (up to a minute old). The other players of the same signalling room get only its public part (device, network, place on the Netmap: `publicNote`), to choose their neighbours. It helps to diagnose, it proves nothing: a cheater can lie in it. An edge hub passes on the note of each player that comes through it.

![The panel of the hub: who is online](/captures/panel.png)

## Shipping an update

**A browser game.** Nobody downloads or installs anything: upload the new build to your hosting or CDN. Name files by content (`buildManifest` and `AssetLoader` in the [Accounts and characters](/guide/accounts) do it) so a player never mixes old and new files. Players who open the game get the new version; for those already playing, tell the hub the newest version and let the game offer a reload:

```ts
import { HubClient } from '@mesh2play/hub';
import { needsUpdate } from 'mesh2play';

const GAME_VERSION = '1.4.0';
const hub = new HubClient({ url: 'https://api.mygame.com' });
const s = await hub.status();
if (needsUpdate(GAME_VERSION, s.clientVersion)) ui.banner('A new version is out', () => location.reload());
```

```ts
// after uploading 1.5.0 (an admin script, or your admin page):
await hub.adminStatus(adminToken, { clientVersion: '1.5.0' });
```

Running games hear of it by themselves (`world.on('status')`, or `HubSignaler`'s `onStatus`): the polls they make anyway carry the status revision, so it costs one request per change.

**Rules changed?** Peers run the same deterministic simulation, so two versions with different rules must not play together. Put the version in the room or queue name (`eu1@1.5`), and players on the old build simply meet each other until they reload.

**A native or mobile build.** The same `clientVersion` tells old builds to update from their store.

**The hub.** PHP: upload the new files over the old ones; there is no process to restart, and a new schema migrates itself on the first request (under a lock, so two requests never migrate twice). Node: restart it; it loads its snapshot back, and stateless session tokens stay valid. In both, matches already running go on while the hub is away.

## Maintenance

```ts
// 1. Warn everyone a little before
await hub.adminPublish(adminToken, { id: 'maintenance', type: 'notice', body: 'Maintenance at 18:00 (15 minutes)', until: Date.UTC(2026, 11, 1, 17, 15) });
// 2. Close the server: only the roles and accounts you list get in
await hub.adminStatus(adminToken, { maintenance: true, message: 'Back at 18:15', allowRoles: ['admin', 'gm', 'tester'], allowAccounts: [] });
// 3. Update, test with your testers…
// 4. Open again
await hub.adminStatus(adminToken, { maintenance: false });
```

In maintenance every request of anyone else (sign-in, sign-up, polls, saves…) gets `503 maintenance`, so everyone else is taken out at once. Their sessions are not ended: when maintenance ends, the game carries on without signing in again. The players of an [edge hub](/guide/scaling#edge-hubs) are told within about 20 s.

In the game, one handler covers it:

```ts
world.on('status', (s) => {                                          // `world.status`: the last one
  if (s.maintenance) ui.fullScreen(s.message || 'Maintenance');      // leave the match, show the message
  else ui.closeFullScreen();
  if (needsUpdate(GAME_VERSION, s.clientVersion)) ui.banner('New version', () => location.reload());
});
```

During maintenance the game asks the hub slowly, and comes back by itself when it ends. Without `joinWorld`, `HubSignaler` gives the same in `onStatus`.

## News, events and settings

What you publish reaches every player in seconds, playing or not, and starts and ends by itself at its time on every screen: no new version of the game, and nothing scheduled on the server.

```ts
// Something to read (`news`), or a line for everybody now (`notice`). One text, or one per language.
await hub.adminPublish(adminToken, { id: 'summer', type: 'news', title: { en: 'Summer is here', es: 'Ya es verano' }, body: 'New beach, new fish.' });
// Something that happens from one time to another, with its settings.
await hub.adminPublish(adminToken, { id: 'double-gold', type: 'event', from: Date.UTC(2027, 0, 8, 17), until: Date.UTC(2027, 0, 10, 23), title: 'Double gold', content: { gold: 2 } });
// Settings of the game.
await hub.adminPublish(adminToken, { id: 'balance', type: 'config', content: { gold: 1, bossLife: 5000 } });
// A gift each account may claim once.
await hub.adminPublish(adminToken, { id: 'sorry', type: 'news', title: 'Sorry for yesterday', until: Date.UTC(2027, 0, 20), gift: { add: { gold: 100 } } });
```

In the game, `world.published` has what is for this player:

```ts
const show = () => {
  ui.banner(world.published.notices[0]?.body ?? '');
  for (const n of world.published.news) ui.card(n.title, n.body, n.gift ? () => world.published.claim(n.id) : undefined); // as text, never as HTML
  for (const e of world.published.coming) ui.countdown(e.title, e.from); // events that start within the hour
};
world.published.onChange(show);
show();
const speed = world.published.config('speed', 1); // on this screen; 1 while nothing sets it
```

**Rules everybody plays by read `ctx.config`**, in the step of an `own`, `shared` or `ambient` thing. It is what was published for everybody (or for this world of the game) *at that tick*, so all of a committee use the same number in the same tick, and nobody seems to be cheating because it heard of a change a second later:

```ts
const mine = shared<{ gold: number }, null>({
  spawn: () => ({ gold: 0 }),
  step: (m, acts, _near, ctx) => ({ gold: m.gold + acts.length * Number(ctx.config.gold ?? 1) }),
});
```

How it works, and what to know:

- **One document, signed by the hub**, with everything going on. The first player to hear that there is a newer one asks the hub for it and tells its neighbours, in its room or not; they check the signature and tell theirs. A few requests for the whole game, however many play.
- **An event or a setting starts, changes and ends a minute after you say so, at the earliest**, so that every screen knows it by then and turns it on at the same tick. Until it changes, the version before it goes on. News and notices, at once.
- **Publishing the same `id` again changes it** (version 2, 3…); `adminWithdraw(t, id)` ends it. An event going on wins over the settings, and the last to start over those before.
- **For some players only** (`audience`): `languages`, `devices`, `versions`, `roles`, `worlds`, `tags` (what only your game knows: `world.published.reader = { ...world.published.reader, tags: ['level:50'] }`) and `percent` (a share of the accounts, always the same ones: going from 10 to 50 only adds players). Every condition must hold. Each player's game works it out: it chooses what to show, it keeps no secrets.
- **Not in advance**: what waits comes into the document an hour before it starts, so nobody reads next month's event in it.
- **Gifts** are given by the hub, once per account, never to guests. It checks roles, percentage and dates; language, device, version, world and tags are the player's word.
- **Limits**: 16 KB each, 128 KB in all of what has not ended, 200 kept.

Without `joinWorld`, `Published` (`@mesh2play/hub`) does the same from any client.

## Staff roles

Give accounts roles; the hub knows what each role may do on `/v1/admin/*` with that person's own session, so staff never need the admin token:

```ts
await hub.adminRoles(adminToken, accountId, ['moderator']);
// the moderator, signed in with their own account:
await modHub.adminMute(undefined, playerId, Date.now() + 60 * 60_000); // an hour
```

| Role | Permissions by default |
|---|---|
| `admin` | everything (`*`) |
| `gm` | `grant`, `resolve`, `undo`, `judge`, `kick`, `announce`, `maintenance`, `flags`, `rooms`, `accounts` |
| `moderator` | `ban`, `judge`, `mute`, `kick`, `flags`, `rooms` |
| anything else (`tester`, `creator`, `vip`…) | none on the hub; useful for maintenance access and for your game |

Change them with `staffRoles` (Node) / `staff_roles` (PHP): `{ admin: ['*'], support: ['grant', 'flags'], moderator: ['mute', 'kick'] }`. Permissions: `grant`, `resolve`, `undo` ([what a cheat caused](/guide/operations#undoing-what-a-cheat-caused)), `judge` ([reports, verdicts and appeals](/guide/operations#reports-verdicts-and-appeals)), `trust`, `ban`, `mute`, `kick`, `flags` (flags, the staff log and who is online), `announce` (publish news, notices and events; with a gift, `grant` too), `config` (publish settings), `maintenance` (also the client version), `roles` (give roles, and see who has one), `rooms` (list and close rooms), `accounts` (the list of accounts, with their emails), `*`.

Rules that keep staff honest:

- Only a full admin (`*`, or the admin token) acts on another member of staff: a moderator cannot ban an admin or a GM.
- Nobody gives a role that may do more than they may themselves.
- The list of accounts shows people's emails, so it has a permission of its own, which a moderator does not have by default: they open the account of a report, or one whose whole email they were given.
- Changing someone's roles ends their sessions, so the new roles count from their next sign-in.
- Every staff action goes to a log: `GET /v1/admin/log` (who, what, to whom, when; the last 1000).
- Roles are visible to the account itself in `me()`, so the game can show a GM badge or tools; anything that moves value still goes through the hub's admin routes, which check the permission.

## Moderation

| Need | Call | Permission |
|---|---|---|
| Stop someone writing for a while | `adminMute(t, id, until)` (`0` lifts it) | `mute` |
| Throw someone out now (they may come back) | `adminKick(t, id)` | `kick` |
| Ban for a week | `adminBan(t, id, true, Date.now() + 7 * 86_400_000)` | `ban` |
| Ban until lifted / lift | `adminBan(t, id, true)` / `adminBan(t, id, false)` | `ban` |
| Compensate after a bug | `adminGrant(t, id, { add: { gold: 500 } })`; everybody: a [gift](#news-events-and-settings) | `grant` |
| See whom the players point at | `adminReports(t)` | `judge` |
| Decide, with a reason the player reads and may appeal (and ban, or undo what it won, with it) | `adminVerdict(t, { account, kind, reason, until, undo })` | `judge` (and `ban`, `undo`) |
| Answer appeals; one not upheld gives everything back | `adminVerdicts(t, { appealed: true })`, `adminAppeal(t, id, upheld, text)` | `judge` |
| Find an account by the start of its email or a character's name; see who is banned | `adminAccounts(t, { q: 'ana' })` · `adminAccounts(t, { is: 'banned' })` | `accounts` |
| See what the anti-cheat noticed | `adminFlags(t)` | `flags` |

`t` is the admin token, or `undefined` to use the signed-in staff account. A temporary ban ends by itself. Flags and reports are for a person to look at, never a ban on their own. A verdict is better than a bare ban: the player reads why, and may appeal.

## Reports, verdicts and appeals

**Nobody loses anything because of what somebody says.** A slow phone, a bad network or two versions of a page can all look like a cheat for a moment, and a player may accuse another out of spite. So the hub tells apart what is *said*, what is *decided* and what is *taken back*:

| | What it is | What it does to the player |
|---|---|---|
| **Report** (`POST /v1/reports`) | What a player, or a committee that replaced its leader, says of another: `fault`, `cheating`, `abuse`, `name`, `other` | Nothing. It is a hint for the staff, one for each reporter, player and kind; those of accounts with standing come first |
| **Verdict** (`POST /v1/admin/verdict`) | What a person of the staff decided after looking, with a reason the player reads | What it says, all optional: a ban (`until`, or `0`: until lifted), what it won undone (`undo`), and, for `cheating`, the reputation of its keys |
| **Appeal** (`POST /v1/appeals`) | The player asks for the verdict to be looked at again: once, in its own words, banned too | Nothing until it is answered |
| **Answer** (`POST /v1/admin/appeal`) | Upheld, or not | Not upheld: the ban is lifted, its reputation is back, and what was undone is given back, sold items' money too |

```ts
// A player, from the game's menu (or `World` for a committee: `fault`).
await hub.report(playerId, 'cheating', 'Went through the wall at 12:40');

// The staff (permission `judge`; with `ban` and `undo` to do those too).
const { accounts } = await hub.adminReports(adminToken);         // who, how many, what was said last
await hub.adminVerdict(adminToken, { account: id, kind: 'clean' });   // nothing there: its reports go
const { verdict, undo } = await hub.adminVerdict(adminToken, {
  account: id, kind: 'cheating', reason: 'Speed hack in three races on 12 May',
  until: 0, undo: { since: Date.now() - 7 * 86_400_000 },
});
// (100 receipts at a time: while `undo.more`, go on with the same verdict.)
if (undo?.more) await hub.adminUndo(adminToken, { account: id, since: Date.now() - 7 * 86_400_000, verdict: verdict!.id });

// The player, on a device it has played on, signed in or banned.
const mine = await session.verdicts();                           // why
await session.verdicts({ verdict: mine[0]!.id, text: 'It was my brother' });

// Whoever answers it: better somebody else than who decided.
const { verdicts } = await hub.adminVerdicts(adminToken, { appealed: true });
await hub.adminAppeal(adminToken, verdicts[0]!.id, false, 'You were right, sorry');   // (`more`: call it again)
```

- **What was taken by mistake can always be given back**: `POST /v1/admin/restore` does it for any undone receipt, without a verdict too. It gives again what the receipt gave, and says so in the ledger (`kind` `restore`). What cannot be done as it was is left as it is and said in `skipped` (`unavailable`: a craft whose materials, given back when it was undone, were spent since).
- **A banned player is told so**: signing in, and any call with its old session, answer `403 banned` with its `account`, and `session.verdicts()` says why.
- **A ban reaches the game in seconds.** `GET /v1/bans` is a list signed by the hub. `World` asks for it now and then (every ten minutes, each player at another moment) and passes it on: the first player to know tells the others, so nobody listens to the banned player any more, wherever it was. The list has a mark of each key, not the key: it tells nothing to whoever does not know the player already. A ban lifted goes round the same way.
- The player sees its verdicts and what it said of others in its data export; not who decided, nor who reported it.

## Undoing what a cheat caused

A cheat found today may have earned things days ago, and passed them on. `POST /v1/admin/undo` undoes receipts with all they caused, and says exactly what it did. Ask for it first with `preview: true`: the same answer, and nothing changes.

```ts
const seen = await hub.adminUndo(adminToken, { account: cheatId, since: Date.now() - 2 * 86_400_000, preview: true });
// { undone, items, refunds, kept, money, boards, lost, skipped, more }
await hub.adminUndo(adminToken, { account: cheatId, since: Date.now() - 2 * 86_400_000 });
await hub.adminUndo(adminToken, { receipts: [receiptId] });   // or only some receipts
```

| What the receipt did | Undone |
|---|---|
| Gave an item, given since to a friend, or dropped and picked up by another | Taken from whoever has it, out of whatever holds it (a trade, the market, a house) |
| Gave an item **sold** since, once or many times | Every sale is undone, the last first: each buyer has all its money back (the market's fee too), and the item goes |
| The same, but one of the sellers no longer has the money | The last buyer keeps the item, so nobody innocent loses both; the first seller loses what it was paid. With `take: true` the item goes all the same, and the buyers get back what there is |
| Gave an item used up to make another | What was made with it is undone too, and the other ingredients come back |
| Gave money | Taken. What was already spent the account **owes** (`owed` in `GET /v1/assets`), paid from the next it earns |
| Took money or items, changed an item | Given back, and as it was (only what nobody changed again since) |
| Memberships, scores | Its days less; the leaderboard as if that score had never been |

Look at `kept` in the preview: an item sold to a friend for almost nothing, by somebody who then spent it, is one to `take`. An item dropped by one player and picked up by another is followed if it keeps its `uid` (the receipt that uses it up, then the one that gives it again).

**Nothing is ever made from nothing.** The hub never pays a refund it does not take from somebody: otherwise a cheat could sell to a friend, pass the money to another and, once undone, both would be richer. The ledger keeps every line, and adds one that says it was undone (`kind` `undo`, `data.receipt`), which only the hub can write. If it was a mistake, `POST /v1/admin/restore` [gives it all back](#reports-verdicts-and-appeals).

**On hold.** What players without standing give each other (a shared thing's loot, `committeeValuePerHour`) is used at once, but cannot go to another player for a minute (`committeeHoldSeconds`): not traded, not sold, nor what is bought or made with it (`until` on the item, `held` in the balances; `409 on_hold`). What judges with standing sign has no such wait.

It is optional, and each game's choice:

| `committeeHoldSeconds` | For | Against |
|---|---|---|
| `0` | Loot can be sold or given the moment it is picked up | A cheat found a few seconds later has to be followed through whoever has it by then |
| `60` (default) | A little more than it takes the game to find a cheat by itself, so it is undone before it reached anybody; players hardly notice | A minute before a trade |
| Hours or days | Time for your staff to look at what was reported | Honest players wait too: worth it for few things of much value |

## Less to run than client-server

| Task | Classic client-server | Mesh2Play |
|---|---|---|
| Servers to keep alive | game servers per region, plus the backend | one small hub (PHP on any hosting, or Node); the game runs between players |
| Shipping a browser update | upload the client, restart and redeploy every game server, often with downtime | upload the new files; players get them on their next load |
| Updating the hub (PHP) | — | upload the files; nothing to restart, PHP reads them on the next request; the database migrates itself once |
| Updating the hub (Node) | — | restart the process; it reloads its snapshot; sessions stay valid |
| A server crashes | its players drop | running matches go on between players; whoever kept a shared thing and falls is replaced in about 0.5 s |
| Moderation and support | your own tools | roles, mute, kick, temporary bans, grants and a staff log in both hubs |

## Before a launch

- Keep `admin_token` long and secret, and give staff roles instead of sharing it.
- Rehearse the maintenance steps once with a tester account.
- Set `clientVersion` with every release, and put the version in room names when rules change.
- Back up the database (PHP) or the snapshot (Node) before every hub update.

See also [Growing](/guide/scaling).

## If something fails, and what next

- `forbidden`: that account has no role for it, or its role changed and it has to sign in again.
- Next: [growing](/guide/scaling).
