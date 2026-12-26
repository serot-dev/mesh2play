# Running the game: updates, staff and maintenance

What day-to-day work looks like once the game is out, and the tools the hub gives you for it.

## Less to run than client-server

| Task | Classic client-server | Mesh2Play |
|---|---|---|
| Servers to keep alive | game servers per region, plus the backend | one small hub (PHP on any hosting, or Node); the game runs between players |
| Shipping a browser update | upload the client, restart and redeploy every game server, often with downtime | upload the new files; players get them on their next load |
| Updating the hub (PHP) | — | upload the files; nothing to restart, PHP reads them on the next request; the database migrates itself once |
| Updating the hub (Node) | — | restart the process; it reloads its snapshot; sessions stay valid |
| A server crashes | its players drop | running matches go on between players; a host that falls is replaced in about 0.5 s |
| Moderation and support | your own tools | roles, mute, kick, temporary bans, grants and a staff log in both hubs |

## Shipping an update

**A browser game.** Nobody downloads or installs anything: upload the new build to your hosting or CDN. Name files by content (`buildManifest` and `AssetLoader` in the [SDK](/guide/sdk) do it) so a player never mixes old and new files. Players who open the game get the new version; for those already playing, tell the hub the newest version and let the game offer a reload:

```ts
import { HubClient } from '@mesh2play/hub';
import { needsUpdate } from '@mesh2play/sdk';

const GAME_VERSION = '1.4.0';
const hub = new HubClient({ url: 'https://api.mygame.com' });
const s = await hub.status();
if (needsUpdate(GAME_VERSION, s.clientVersion)) ui.banner('A new version is out', () => location.reload());
```

```ts
// after uploading 1.5.0 (an admin script, or your admin page):
await hub.adminStatus(adminToken, { clientVersion: '1.5.0' });
```

`HubSignaler`'s `onStatus` tells running games as soon as it changes (its polls carry the status revision, so this costs one request per change), so you do not need to poll for it.

**Rules changed?** Peers run the same deterministic simulation, so two versions with different rules must not play together. Put the version in the room or queue name (`eu1@1.5`), and players on the old build simply meet each other until they reload.

**A native or mobile build.** The same `clientVersion` tells old builds to update from their store.

**The hub.** PHP: upload the new files over the old ones; there is no process to restart, and a new schema migrates itself on the first request (under a lock, so two requests never migrate twice). Node: restart it; it loads its snapshot back, and stateless session tokens stay valid. In both, matches already running go on while the hub is away.

## Maintenance

```ts
// 1. Warn everyone a little before
await hub.adminStatus(adminToken, { notice: 'Maintenance at 18:00 (15 minutes)', noticeUntil: Date.UTC(2026, 11, 1, 17, 15) });
// 2. Close the server: only the roles and accounts you list get in
await hub.adminStatus(adminToken, { maintenance: true, message: 'Back at 18:15', allowRoles: ['admin', 'gm', 'tester'], allowAccounts: [] });
// 3. Update, test with your testers…
// 4. Open again
await hub.adminStatus(adminToken, { maintenance: false, notice: '' });
```

In maintenance every request of anyone else (sign-in, sign-up, polls, saves…) gets `503 maintenance`, so everyone else is taken out at once. Their sessions are not ended: when maintenance ends, the game carries on without signing in again. Edge hubs follow the home hub within their revocation poll (10 s by default).

In the game, one handler covers it:

```ts
import { HubSignaler } from '@mesh2play/mesh';

const signaler = new HubSignaler({
  hub, room: 'eu1@1.5', peer: myKey,
  onStatus: (s) => {
    if (s.maintenance) ui.fullScreen(s.message || 'Maintenance');      // leave the match, show the message
    else ui.closeFullScreen();
    if (s.notice) ui.banner(s.notice);
    if (needsUpdate(GAME_VERSION, s.clientVersion)) ui.banner('New version', () => location.reload());
  },
});
```

During maintenance the signaler polls slowly, and the game comes back by itself when it ends.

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
| `gm` | `grant`, `resolve`, `undo`, `judge`, `kick`, `announce`, `maintenance`, `flags`, `rooms` |
| `moderator` | `ban`, `judge`, `mute`, `kick`, `flags`, `rooms` |
| anything else (`tester`, `creator`, `vip`…) | none on the hub; useful for maintenance access and for your game |

Change them with `staffRoles` (Node) / `staff_roles` (PHP): `{ admin: ['*'], support: ['grant', 'flags'], moderator: ['mute', 'kick'] }`. Permissions: `grant`, `resolve`, `undo` ([what a cheat caused](/guide/hub#undoing-what-a-cheat-caused)), `judge` ([reports, verdicts and appeals](/guide/hub#reports-verdicts-and-appeals)), `trust`, `ban`, `mute`, `kick`, `flags` (flags, the staff log and who is online), `announce` (the notice), `maintenance` (also the client version), `roles`, `rooms` (list and close rooms), `*`.

Rules that keep staff honest:

- Only a full admin (`*`, or the admin token) acts on another member of staff: a moderator cannot ban an admin or a GM.
- Changing someone's roles ends their sessions, so the new roles count from their next sign-in (edge tickets carry them).
- Every staff action goes to a log: `GET /v1/admin/log` (who, what, to whom, when; the last 1000).
- Roles are visible to the account itself in `me()`, so the game can show a GM badge or tools; anything that moves value still goes through the hub's admin routes, which check the permission.

## Moderation

| Need | Call | Permission |
|---|---|---|
| Stop someone writing for a while | `adminMute(t, id, until)` (`0` lifts it) | `mute` |
| Throw someone out now (they may come back) | `adminKick(t, id)` | `kick` |
| Ban for a week | `adminBan(t, id, true, Date.now() + 7 * 86_400_000)` | `ban` |
| Ban until lifted / lift | `adminBan(t, id, true)` / `adminBan(t, id, false)` | `ban` |
| Compensate after a bug | `adminGrant(t, id, { add: { gold: 500 } })` | `grant` |
| See whom the players point at | `adminReports(t)` | `judge` |
| Decide, with a reason the player reads and may appeal (and ban, or undo what it won, with it) | `adminVerdict(t, { account, kind, reason, until, undo })` | `judge` (and `ban`, `undo`) |
| Answer appeals; one not upheld gives everything back | `adminVerdicts(t, { appealed: true })`, `adminAppeal(t, id, upheld, text)` | `judge` |
| See what the anti-cheat noticed | `adminFlags(t)` | `flags` |

`t` is the admin token, or `undefined` to use the signed-in staff account. A temporary ban ends by itself. Flags and reports are for a person to look at, never a ban on their own. A verdict is better than a bare ban: the player reads why, and may appeal.

## Who is online

Open `/admin` on your hub (`https://your-hub/admin`, also from a sub-folder) and enter the admin token: it lists each room, its players and how each one is connected. The page keeps the token in memory only; without it nothing is shown. In code: `adminOnline(t)` (`flags`), a page at a time.

| Column | What it shows |
|---|---|
| Player | Account (guest or not) |
| Device | Phone, tablet or PC, and its network: easy or hard NAT, UDP blocked, IPv6 |
| Role | What the game says (`host`, `client`) |
| Connections | How many players of its room it reaches directly (local network, internet, TURN), through another player, through the hub, still connecting, or with no way |
| Carrying | Pairs it carries for others, its neighbours on the game's mesh, and whether it reaches players on hard NATs without TURN |

Players send this note themselves (`describeConnections` + `HubSignaler.setInfo`) with the presence they send anyway: no extra request, and the hub only stores it next to that presence (up to a minute old). The other players of the same signalling room get only its public part (device, network, place on the Netmap: `publicNote`), to choose their neighbours. It helps to diagnose, it proves nothing: a cheater can lie in it. With edge hubs, the home hub lists only the players who signal through it.

## Before a launch

- Keep `admin_token` long and secret, and give staff roles instead of sharing it.
- Rehearse the maintenance steps once with a tester account.
- Set `clientVersion` with every release, and put the version in room names when rules change.
- Back up the database (PHP) or the snapshot (Node) before every hub update.

See also [Deployment and scaling](/recipes/deployment).
