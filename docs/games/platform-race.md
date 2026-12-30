---
description: "Platform Race, a free online racing game for 1 to 8 players made with Mesh2Play: play it, download its code and put it online."
---
# Platform Race

A platform racing game for 1 to 8 players per room, and the first complete project built with Mesh2Play. It lives in the repository in [`projects/platformer/`](https://github.com/serot-dev/mesh2play/tree/main/projects/platformer) (MIT License), with its README in [English](https://github.com/serot-dev/mesh2play/blob/main/projects/platformer/README.md) and [Spanish](https://github.com/serot-dev/mesh2play/blob/main/projects/platformer/README.es.md).

This page is its design document: what the game is, how to play it on your computer, how it is built and which parts of Mesh2Play it uses.

A complete game: the race and its network, accounts and rooms, coins and items, five circuits, bots, the colour shop, and rankings that the players themselves confirm ([phases](#phases)).

## Play

<Demo src="/demos/platformer.html" code="projects/platformer/src/main.ts" title="Platform Race" :height="560" />

Online races need a hub: the published demo uses the one set in `PLATFORMER_HUB` (see [Put the demo online](#put-the-demo-online)); without one it offers the time trial. Full screen and a new tab are in the bar above the game.

## Download it

<a href="../downloads/platform-race.zip" download>Platform Race (zip, 14 MB)</a>: the whole game, its circuits, its music and its hub, on its own: no need for the rest of the repository. Unzip it, `npm install`, and follow [Play it on your computer](#play-it-on-your-computer) from that folder; to put it online, [Put the demo online](#put-the-demo-online). The code is MIT: change it, make another game of it. The music is not (it is the author's, or used under licence): bring your own to publish yours.

## Play it on your computer

The game needs two programs running at once, each in its own terminal: the **hub** (accounts and rooms) and the **game** (the page). You need [Node.js](https://nodejs.org) 22.12 or newer.

**1. Install, once.** In a copy of the Mesh2Play repository, at its root:

::: code-group

```powershell [Windows]
npm.cmd install
```

```bash [macOS / Linux]
npm install
```

:::

(With only the game's folder downloaded, run the same command inside that folder instead.)

**2. Terminal 1: the hub.** Go to the game's folder and start it; leave it running.

::: code-group

```powershell [Windows]
cd projects\platformer
npm.cmd run hub
```

```bash [macOS / Linux]
cd projects/platformer
npm run hub
```

:::

It prints `hub on http://127.0.0.1:8080/v1/health (data in .hub/)`. Accounts are saved in `.hub/` every 10 seconds and when you stop it with **Ctrl+C**, so they survive a restart. Delete that folder to start over.

**3. Terminal 2: the game.** Open a second terminal, go to the same folder and start the page:

::: code-group

```powershell [Windows]
cd projects\platformer
npm.cmd run dev
```

```bash [macOS / Linux]
cd projects/platformer
npm run dev
```

:::

**4. Play.** Open `http://localhost:5173`, press **Play** and create an account (or play as a guest with only a runner name).

- **Another player on the same computer:** open a private window (or another browser) and create a second account there. Each window is one player.
- **Phones and other computers on your network:** open `http://<your computer's address>:5173` (the game's terminal prints the address under *Network*). On Windows, allow Node.js through the firewall the first time it asks.
- **Racing alone:** in a room, anyone can add [bots](#bots); the time trial needs no hub at all.

If the game says it cannot reach the hub, terminal 1 is not running. If port 5173 is taken, Vite picks the next one and prints it.

## Put the demo online

This is for developers who want to publish the game themselves and see for real how it plays: on your own address, with your own hub, for anyone with the link. Everything below works with a fork or a copy of this repository; nothing points to ours.

**What it takes.** Two parts:

- **The page:** plain files (HTML, JavaScript, music). Any static hosting serves them, free ones included (GitHub Pages, for example). It must be **HTTPS**.
- **The hub:** it signs players in, keeps their accounts and coins, and introduces players to each other; the race itself goes player to player. It must be **always on**, on **HTTPS**, and **keep its data** between restarts.
- **STUN is already free:** the hub hands out free public STUN servers by default, and most players connect directly with them. Some networks allow no direct connection between two players: some mobile operators, offices and schools, and also some home routers, even between two devices on the same Wi-Fi. The game uses [Weave](/guide/connection): those players play through another player linked to both (of the room, or a neighbour on the game's mesh), and the room's messages go through the hub when nothing else works. For the networks no player can reach (those that block UDP), and in case nobody can carry them, add a **TURN** over TLS on port 443 (see [TURN for the demo](#turn-for-the-demo)).

### TURN for the demo

The hub hands the TURN to signed-in players with the STUN servers; players do nothing. A TURN is only used by the pairs that cannot connect directly, and a race sends a few KB per second, so a free plan goes a long way. Two ways:

- **Fixed username and password, from any provider.** For example Metered: sign up, open **TURN Server → TURN Credentials → Add Credential**, and copy the addresses (`turn:…` and `turns:…`), the username and the credential it shows into `ice_servers` in `config.php`, after the STUN servers already there:

  ```php
  'ice_servers' => [
    ['urls' => ['stun:stun.cloudflare.com:3478']],
    ['urls' => ['stun:stun.l.google.com:19302']],
    ['urls' => ['turn:…:80', 'turn:…:80?transport=tcp', 'turn:…:443', 'turns:…:443?transport=tcp'],
     'username' => '…', 'credential' => '…'],
  ],
  ```

  The simplest. Every signed-in player sees that username and password, so someone could use your quota: pick a plan that cannot charge you by surprise.
- **Passwords that expire, made by the hub.** With Cloudflare Realtime TURN, `'turn_provider' => ['provider' => 'cloudflare', 'key_id' => '…', 'api_token' => '…']` (with `npm run hub` or `npm start`, the variables `CF_TURN_KEY_ID` and `CF_TURN_API_TOKEN`): each player gets its own short-lived password and the key never leaves the hub. Cloudflare asks for a card, and at the time of writing it has a free monthly allowance, charges per GB beyond it and offers usage alerts, not a spending cap.

Free plans and prices change; check them before you rely on one. Never leave example values (`…`, `YOUR-TOKEN`) in `config.php`: the hub leaves out a TURN that looks wrong and says so in the PHP error log, so players would get no TURN ([STUN and TURN](/guide/turn#what-each-one-does-and-how-to-set-it)).

### Option A: everything on one server (the simplest)

One machine serves the page and the hub on the same address, so there is nothing to configure between them. Any server with Node.js 22.12 or newer will do: a small VPS, or a free always-on virtual machine.

1. On the server: `git clone` your fork, then `cd projects/platformer` and `npm install`.
2. `npm start`: it builds the game into `dist/` and serves the page and the hub on `http://127.0.0.1:8080`. Accounts are kept in `.hub/` (set `HUB_DIR` to keep them elsewhere).
3. HTTPS in front of it, for example with [Caddy](https://caddyserver.com) and a domain pointing to the server: `caddy reverse-proxy --from game.example.com --to 127.0.0.1:8080` (Caddy gets and renews the certificate by itself).
4. Keep it running after you log out and after a restart (a systemd service, or `pm2 start npm -- start`).
5. Open `https://game.example.com`: accounts, rooms and races work.

### Option B: the page on GitHub Pages, the hub somewhere else

1. **The hub**, on an address of its own (for example `https://api.example.com`):
   - **PHP** (any hosting with PHP 8.3+): upload `hub-php` and run its installer, as [The hub](/guide/hub#install-it-on-php-hosting) explains. When it asks for the game's origin, give the page's address (`https://you.github.io`). Then in `config.php`: guests on (`'guests' => ['ttl_days' => 7]`) and race rooms of eight (`'room_types' => ['race' => ['max' => 8, 'visibility' => ['public', 'private'], 'hold_seconds' => 30]]`); and for the rankings, `'committee_boards' => ['race.*'], 'lower_is_better' => ['race.time.*'], 'sum_boards' => ['race.wins']`.
   - **Node** (any server, as in option A): `npm run hub` with `HOST=127.0.0.1` behind an HTTPS proxy, and `HUB_ORIGINS=https://you.github.io` so the page may use it.
   - **One you already have:** upload the new `hub-php` over the old one, keep your `config.php`, and add to it whatever of the above it lacks. The first request updates the database.
2. **Check it:** `https://api.example.com/v1/health` answers `{"ok":true,…}`.
3. **Tell the page where its hub is.** In your repository on GitHub: Settings → Secrets and variables → Actions → Variables → **New repository variable**, named **`PLATFORMER_HUB`**, with the hub's address. There is one variable per game (`<GAME>_HUB`), so each game can play on its own hub or several can share one.
4. **Publish:** Settings → Pages → Source: **GitHub Actions**, then push to `main`. In a fork of this repository the documentation's workflow publishes the docs with the game in them; in a repository that holds only the game (a copy of `projects/platformer`), its own `.github/workflows/pages.yml` publishes the game alone.
5. Any other static hosting works the same way: `PLATFORMER_HUB=https://api.example.com npm run build` in `projects/platformer`, and upload the `dist/` folder.

Without `PLATFORMER_HUB`, the page looks for a hub on its own address (option A), and a link can name one: `…/platformer.html?hub=https://api.example.com`.

### Sign in with Google (optional)

Players can continue with their Google account, with no password to remember. It takes a client id, free, from the [Google Cloud console](https://console.cloud.google.com/apis/credentials): **Create credentials → OAuth client ID → Web application**, with your page's address among the **authorised JavaScript origins**. Give it to the hub (`'google_client_id' => '…'` in `config.php`; `GOOGLE_CLIENT_ID=…` with `npm run hub` or `npm start`) and the button appears by itself: the page asks the hub. Without it everything else works the same, and the page asks Google for nothing.

### Where to host the hub for free

Free plans change often; check the conditions before you rely on one. What the hub needs rules out several kinds:

- **Free always-on virtual machines** fit: a whole machine that never sleeps and keeps its disk, for option A or for the hub of option B. They usually ask for a card to verify you, and their limits can change.
- **Free app platforms that sleep** when nobody uses them (often after about 15 minutes) make the first player wait while the hub wakes up, and many have no disk that survives a restart: accounts would be lost. Fine for a quick try, not for a demo that stays up.
- **Free PHP hostings** with a browser check in front of every request block calls from a page on another address, so the hub of option B does not work there.
- **The surest:** a cheap PHP hosting (a few euros a month) with the installer, or a small VPS with option A.

### Check it for real

Two players on different networks (a phone on mobile data and a computer at home) in the same private room: they see each other, race, and the results agree.

### Common problems

| What you see | Why | What to do |
|---|---|---|
| The hub answers nothing, or 500, right after editing `config.php` | A mistake in the file itself (a missing comma or quote), or database settings it cannot use | Read the hosting's PHP error log; fix that line. (A wrong STUN or TURN no longer stops the hub: it is left out and written to that log) |
| "Too many requests" when playing as a guest | Guests per address and hour (`guests` → `per_ip_per_hour`, 5 by default); players at the same place share an address | Raise it, for example to 50 |
| Requests refused (429) while playing | `rate_per_minute`: 360 a minute per signed-in player by default (three times 120). A room polls every 2 s, handshakes faster, and a computer that is a bridge adds its own | Raise it, for example to 1000, for a demo |
| The page says it cannot reach the hub | The page's address is not among the hub's allowed origins | Add it (`allowed_origins` in `config.php`, `HUB_ORIGINS` for the local hub) |
| A player in the room shows **Cannot connect** | Their networks do not let them meet, and no player could carry them (no bridge online, or a network that blocks UDP) | Add a TURN over TLS on port 443 ([TURN for the demo](#turn-for-the-demo)). To see why, open `chrome://webrtc-internals` **on the computer**: candidates from the other side (`remote-candidate`) that arrive but a connection that ends in `failed` mean the networks; none arriving means the hub is not passing the signals (its limits and logs) |
| It worked, but the phone drops out | On a phone, switching to another app or tab, or locking it, stops the game: its runner stands still, marked "away", while the race goes on, and it goes on from there when the player is back | Nothing, if it was a moment. To look inside the phone's connection, plug it into a computer and open `chrome://inspect` there, rather than switching tabs on the phone |

Someone who only wants to try it at home does not need any of this: `npm run hub` and `npm run dev` (see [Play it on your computer](#play-it-on-your-computer)).

## The game

- **For whom:** players who want a quick race with friends in the browser, on a computer or a phone; and developers who want to see Mesh2Play in a finished game.
- **What it shows:** rooms with seats and quick matches, up to 8 players where nobody waits for anybody (each runner runs on its own screen, the others are predicted exactly from their buttons), players who lock their phone or reload the page and go on where they were, random items that come out the same on every screen, bots, accounts, guests, cloud saves, keyboard, gamepad and touch controls, any screen size, music and sound.
- **Originality:** characters, graphics and names are the project's own.

### Screens

Title → **how do you want to play?** (sign in, create an account, play as a guest, or continue with Google if the hub has it) → main menu: **quick race**, **public rooms**, **private room** (create one, with a six-character code and an invite link, or join with a code), **time trial**, **rankings**, **shop**, **profile** (with **delete account**: after "are you sure?", the account is deleted on the hub, the game says so and goes back to the title) and **settings** (controls, sound, full screen, language and, on a computer, **Help others connect**: whether players who cannot connect to each other may play through it). The settings also open from the **gear** in the corner, on every screen (before signing in too, and in a race, where your runner stops while they are open); in a room or a race they leave out the language, which reloads the page. Every screen works with the mouse, a finger, the arrow keys (Enter, Escape) or a gamepad (A / B).

### A room

1. Everyone chooses a **runner** (body and colour). Nobody comes in ready: each player presses **Ready**.
2. When everyone in the room is ready (two runners at least, bots included), the host opens a 15-second **vote** for the circuit on the hub's clock. More votes make a circuit more likely, not certain; the draw comes out the same on every screen. If someone stops being ready before it closes (to change runner), the race waits for them.
3. The **starting grid** is how the last race finished: the winner in front, players new to the room behind.
4. The **race**. Once the podium is complete (three runners at the finish; in a race of two or three, all but the last), a **last call** starts: the rest have one minute, shown small in a corner, and in big letters for the last ten seconds (beeps in the last five). If a minute after the first finisher the podium is still not complete (players who stopped playing), the last call starts anyway. The race ends when every person has finished (nobody waits for a bot) or the last call runs out; whoever has not finished is ranked by how far they got.
5. The **results**, with coins for the places (10, 8, 6, 5, 4, 3, 2, 1) shown apart from those picked up ("5 +12"), on their own over the finished race (without the race's on-screen display). **Continue to the room** goes to the **waiting room**: players arrive and leave, anyone adds or takes out bots, anyone changes runner or colour, and the next vote opens when everyone has pressed **Ready**; the results can be seen again from there. Runners past the finish are see-through and stand in nobody's way.

Players who arrive during a race run in the next one. One who leaves is out of every screen at once and the race goes on. **Nobody runs for somebody who is not there:** the runner of a locked phone, or of a page in the background, stands still on every screen, marked "away", and one whose signal drops brakes and stands, marked "no signal"; each goes on from there when its player is back. One who closes or reloads the page is taken back to its room, and to the race where its runner was. The bots go on even if the screen that ran them is gone. A room holds eight runners: the hub hands out the seats, so a ninth waits in the queue. A runner silent for longer than 30 s loses its seat, and gets back in by itself if a place is free. The **host** opens the votes and starts the races (the race itself needs none): a computer before a phone or a tablet, which sleep and change networks, then the lowest id; the same answer on every screen. When it leaves, the next one takes over.

### Bots

Anyone in the room (private or public) adds bots in the waiting room at five levels: **Beginner**, **Very easy**, **Easy**, **Normal** and **Hard**, and anyone can change a bot's level or take it out. Every screen keeps every change and the latest one of each bot wins (on the hub's clock), so all see the same bots, and they stay when whoever added them leaves. Bots are always ready, go for coins and item boxes (jumping for those just above when the landing is safe), use their items and win coins and places like anyone. The race ends without waiting for them, and when a person arrives and the room would go over eight, the last bot leaves.

| Level | How it runs | Time, compared with Hard |
|---|---|---|
| Hard | Flat out, using every item at once; hops across mud | — |
| Normal | A little slower on open ground; keeps items a moment; hops across mud | about 5 % slower |
| Easy | Slower still, stops now and then, sometimes misses a jump, uses items late | about 30 % slower |
| Very easy | Slow, stops more often, misses more jumps, uses items later | about 40 % slower |
| Beginner | The slowest and clumsiest: stops often, misses jumps, uses items very late | about 75 % slower |

Near holes and obstacles every level runs at full speed, so all of them finish every circuit with every body (a test checks it).

### Bodies

| Body | Speed | Jump | Weight | Agility | Its own way |
|---|---|---|---|---|---|
| Short | 4 | 2 | 2 | 4 | Fits through low gaps |
| Tall | 3 | 4 | 3 | 2 | Reaches high platforms |
| Heavy | 3 | 2 | 4 | 3 | Breaks crates, pushes the others |

Every body adds up to 12 and every circuit has a way through for each one. Run by the automatic runner without items, the three finish each circuit less than 3 % apart. Runners push each other according to their weight, for a moment: two that stay pressed together go through each other, so nobody blocks the way.

### Controls

Four actions: left, right, jump (hold for higher) and action (use the first item), plus pause (Escape, or Start on a gamepad, which also closes it). Keyboard, gamepad and on-screen buttons on phones and tablets. In **Settings → Controls** (also in the pause menu) every key and gamepad button bound to an action can be changed on its own, and one more added (up to three); a gamepad works as soon as it is connected (standard layout), menus included (on a list, such as the bots' level, A goes to its next option). Kept on each device.

### Any screen

The game fills the window of a phone (upright or sideways), a tablet, a computer or a wide monitor, sharp on any display; menus rearrange themselves for the space. In a race the picture keeps its 16:9 shape, so everyone sees the same amount of the circuit, and on touch screens the buttons go where they cover nothing: under the picture upright, at its sides sideways, over its corners only when there is no room. On a small picture the HUD is drawn bigger.

### Sound

One piece of music per circuit and one for the menus, faded across when they change. Sound effects (jumps, coins, boxes, each item, hits, explosions, springs, falls, checkpoints, the countdown, the finish, the menus) are made on the spot with the Web Audio API, so the only sound files are the music. **Settings → Sound** (also in the pause menu): a volume and a switch for the music and for the effects, kept on the device. Browsers let a page play sound only after the first touch, click or key (a gamepad does not count): until then the corner shows a crossed-out speaker that turns it on, and the music starts at the next one, also when it was refused earlier (joining from an invite link).

### Items and coins

Item boxes come back 3 seconds after being taken. A runner carries two items in a queue; what a box gives depends on the place (the last ones get the strongest).

| Item | What it does |
|---|---|
| Coins | +3 coins |
| Mine | Dropped behind; it falls from where it is let go until it lies on the ground, a platform or a moving platform (which carries it), and only then can it go off; explodes when anyone comes near (its owner once it has moved away), or by itself after 20 s |
| Double jump | A second jump in the air for 10 s |
| Fireball | Rolls ahead and stuns the first runner it meets |
| Turbo | Faster than top speed for a moment |
| Seeker | Flies through anything after the runner just ahead. Never for the leaders |
| Shield | Takes the next hit, spikes included, for 5 s. Mostly for the leaders, never for the last ones |
| Comet | Rare: after a 2 s warning (on the leader's screen, as with the seeker) it stuns the leader |
| Magnet | For 8 s it pulls in every coin within four tiles, dropped ones too |
| Lightning | For the last ones: everyone ahead runs at half speed for 3 s (a shield takes it; a star ignores it) |
| Swap | Places with the runner just ahead that has a signal (position, speed, checkpoint); a body too big for where the other was, such as a low tunnel, stands just behind it. Never for the first three places |
| Star | For those behind: 8 s faster, glowing and sparkling, and nothing hurts it (creatures touched are knocked out); a hole still sends it back |
| Rocket | For the last ones: 20 s faster, breaking crates whatever the body |

A hit stuns the runner and makes it drop 2 to 4 coins, which bounce on the ground for anyone to take until they vanish 5 seconds later. Coins on the track are taken once per runner. Coins buy colours in the [shop](#the-shop-and-the-colours).

### The shop and the colours

Each body has **15 colours**, each with its name: **3 free** from the start, **9 sold in the shop** (**Shop** in the menu and in the waiting room) for the coins won racing (100, 150, 200, 250, 300, 400, 500, 600 and 800), and **3 medal colours** that are never sold, drawn as shining metal:

- **Bronze**: finish in the top 3 on every circuit with that body.
- **Silver**: finish in the top 2 on every circuit with that body.
- **Gold**: win on every circuit with that body.

The colour worn does not matter for the medals, only the body; the shop shows how many circuits are done ("3/5"), and the circuit cards (the vote, the time trial) wear a gold, silver or bronze medal for your best finish there with the runner chosen. When a race unlocks a medal colour, the results say so, one line per colour (a race can unlock two or three at once). A colour bought is the player's for good, for that body; buying takes a second press to confirm, and checks the coins against the account's save read again, so two devices can never spend the same coins. When choosing a runner, only the colours the player has are offered. Colours only change the look. A guest buys with the coins kept on its device, and keeps what it bought when it saves its progress.

### Circuits

Five circuits of about two minutes: an **athletics track** (flat, full of hurdles and pits), a **castle**, a **jungle**, a **snowy mountain** (ice and rope bridges) and **mushroom caves** (two crossing passages). What sends a runner back is always in sight: a hole or spikes. They share their elements: springs, speed pads, moving platforms, crushers (their top is safe), creatures that walk, hop or put out spikes, crates only the heavy body breaks, low tunnels for the short one, walkways for the tall one, a secret passage, and a passage entered by landing on top of it. Mud halves the speed and the jump from it is a little over half as high. Every circuit has speed pads in several places and high roads: platforms three tiles up, over hurdles, spikes or mud, with coins and a set of item boxes, that you reach with a jump from firm ground (not from mud); running underneath is never slower than before. Coins come in groups of three at most, and item boxes come in sets of three spread in distance and height (at least nine sets per circuit) so nobody takes them all.

### Guests

A guest races online with only a runner name. The hub keeps none of its progress (it stays on the device) and it never appears in the rankings, until **Save your progress** adds an email and a password, or a Google account, and turns the same runner into a full account. An unused guest is deleted after 7 days.

### Time trial

Alone against the clock on any circuit, with the best time kept on the device. It needs no hub, and gives no coins and no ranking (nobody checks it).

### Rankings

The best time on each circuit, and the races won, with the names of the best and your own place. A race counts when three or more players with an account run it and stay for the results: nobody's own word is enough, so the others confirm each time.

1. A race is only its rules, its buttons and what the others did to you. When the race is over, each runner's screen hands the others that log (5 to 20 KB).
2. Each of the others runs it again, a few milliseconds a frame. It confirms the time if the log gives, tick by tick, what that screen saw arrive during the race, and if nobody pushed the runner on or swapped with it but runners who were there. A screen that lost its own signal vouches only for what it can explain.
3. What two of them say alike is signed by those who raced as a score, and the hub puts it on its board, once (`committeeBoards`).

A modified game that runs faster, jumps ahead or says another time is not confirmed. It only stays out of the rankings: nobody is called a cheat for it. What this cannot tell: a program that presses the right buttons, and three friends who agree on a lie, so places give nothing but the place.

## Architecture

Every player runs the same race on its own screen. Only **inputs** travel, player to player over WebRTC; the hub keeps the accounts and introduces the players, and never runs a race.

```text
 ┌─────────────────────────┐            ┌─────────────────────────┐
 │ Player A's browser      │  WebRTC,   │ Player B's browser      │
 │ app/   screens, room,   │◄─ direct ─►│ app/   the same         │
 │        drawing, input   │   inputs,  │                         │
 │ rules/ RaceSim, 60/s    │  room msgs │ rules/ the same RaceSim │
 └────────────┬────────────┘            └────────────┬────────────┘
              │   HTTPS: account, save, presence,    │
              │   signalling, public rooms, clock    │
              └───────────────► Hub ◄────────────────┘
                        (no race runs here)
```

### Layers

| Folder | What is in it | Rules it follows |
|---|---|---|
| `src/rules/` | The race (`RaceSim`): bodies, physics, items, mines and projectiles, checkpoints, results; the automatic runner and the bots; the room rules (loadouts, bot lists, the vote draw) | Deterministic: integers only, 60 ticks a second, a tile is 100 units; randomness only from the race's seed. No browser, no network, no clock |
| `src/tracks/` | The five circuits, built from stretches (`course.ts`), plus a short test circuit | Data checked by tests (a flat athletics track, coin groups, spread boxes) |
| `src/app/` | The page: screens, accounts, profile and settings, the room and its races over the network, the time trial, music and sound effects (`audio.ts`, and `sounds.ts`, which turns what happens in the race into sounds), the layout for any screen (`layout.ts`), drawing (circuits, scenery, miniatures), controls | Everything received from another player is checked before use |
| `scripts/hub.ts` | A hub for your network, saved to `.hub/` | Listens on 127.0.0.1; the game's server passes `/v1` on to it |
| `test/` | Determinism, physics, items, circuits, balance, bots, room rules, the profile, the race online (four screens and a bot over a bad network, a screen cut off, one leaving; what runners do to each other), and a check in real Chrome | Run by the repository's CI |

### The race over the network

Nobody waits for anybody ([Verified P2P](/packages/verified), through `joinWorld` of [`mesh2play`](/packages/mesh2play)):

- **Each runner is a race of its own** (`soloStart`): its screen runs it at once with its buttons, at 60 ticks a second from a start time on the hub's clock, so every screen's ticks line up. The others are predicted exactly from the buttons it sends (a state goes when they change, twice, and every quarter of a second); a correction that arrives late fades out instead of jumping.
- **What runners do to each other** is worked out by the screen of whoever it happens to, from what it sees (`contacts` in `online.ts`): a fireball, a seeker or a mine that reaches its runner, a push (the lighter runner moves more), a dropped coin (asked from its owner, so two runners never both get it). Items that need the others (lightning, swap, seeker, comet) are aimed by the screen of whoever used them, from the order it sees. The input carries the runner's place, so the item boxes give the same item on every screen.
- **Bots** are runners too, run by the host's screen; their buttons come from their own state, so the others predict them alike, and they race on if the host goes.
- **The end and the results** come from each runner as its own screen last sent it (`last` in the view), never from a prediction, so every screen shows the same times and places (`ending` in `online.ts`). When the race ends (last call out, or every person finished), each screen stops its unfinished runners where they are, and the results appear once every runner has finished or stopped (a runner with no signal is not waited for more than 3 s).
- **Players who are not there.** A runner whose player left its screen has nothing pressed from then on (`away` in the view): it brakes, slides if it is on ice, and an enemy may still hit it. One silent for 0.6 s brakes and stands (`echo`). A phone that slept runs what it missed the same way when it wakes, so its runner is where the others saw it. Nobody bumps into it, stands on it or swaps with it, and once back it goes through whoever it is on top of until they part. Nothing stops: the network readout (`?net`) always shows `waits 0`.
- **What a player missed.** A screen that was away (the phone slept, no signal, the page closed) does not know what happened meanwhile, so it says nothing of the end until it has asked the others (`pf.how`, `pf.known`): the finishes it missed, or how the race ended. If everybody has left, it says that the result is not known and the race does not count. A runner that reaches the line after the race ended did not finish it, on any screen.
- **Closed or reloaded.** The game goes back into the room (`rooms.resume`) and asks for its race (`pf.back`); any of the others answers with how it started and the runner as they last had it, and the player goes on from there. Its time does not count for the rankings: part of the race is missing from its log.
- **Bots without their screen.** A bot runs on the screen of whoever started the race. If that one leaves, or is away or silent for 3 s, the first of the players who are there goes on with it from where it was (`keepBots`); if both run it for a moment, one gives way (`onePerRunner`).
- **Leaving the race** (the pause menu): the others drop this runner at once; back in the room, not ready, until the player presses Ready for the next race. Only players who answer the host's pings start a race.

### The room protocol

Around the races, players exchange small messages over the same links. Each one is checked when it arrives (`parse` in `room.ts`); anything else is ignored.

| Message | From | What it says |
|---|---|---|
| `pf.hi` | everyone | name, body and colour, ready or racing, computer or not |
| `pf.bots` | anyone | every change to the room's bots, the latest of each winning (sent on each change and to whoever arrives) |
| `pf.vote` · `pf.cancel` | the host | a vote opens, closing at a time of the hub's clock; or is cancelled |
| `pf.pick` | everyone | a player's vote |
| `pf.ping` · `pf.pong` | the host · everyone | who answers: only they run |
| `pf.start` | the host | the match id, circuit, runners, the hub time of the start, starting grid and bots: every screen starts the same race at the same moment |
| `pf.run` | everyone, once the race is over | the runner's log, for the others to check ([Rankings](#rankings)) |

### What the hub keeps

Accounts and runner names (one per account, unique), the remembered session, the profile in the cloud save (body, colour, races, wins, coins, best times, colours bought, best place per body and circuit; written over the version read, so a change from another device is never lost), guests, the rooms with their seats (type `race`: eight places, public or private, a seat kept 30 s for a runner whose signal drops), and the rankings. Nothing else about a race.

## Mesh2Play systems it uses

| Package | Pieces | What the game does with them |
|---|---|---|
| [`mesh2play`](/packages/mesh2play) | `joinWorld`, `own`, `connectWeb` | This player's world: rooms with seats (quick race, public list, private rooms with a code and an invite link, the queue of a full room), the way back after a reload, the links to the others (WebRTC with the hub's STUN, through another player or a bridge when there is no direct link), each runner as an `own` thing, who is away, the network readout |
| [`mesh2play`](/packages/mesh2play) | `shared` | The result of each race: who confirmed whose time, kept by those who raced, whose signatures put it on the hub's boards |
| [`mesh2play`](/packages/mesh2play) | `Mesh2Play` | Sign up, sign in (with Google too), the remembered session, guests and `upgrade`, the profile with `load` and `save` |
| [`@mesh2play/hub`](/packages/hub) | `createHub`, `HubError` | The local hub (`scripts/hub.ts`, with the `race` room type); readable errors (a taken name, a full room, an expired link) |
| Hub services | rooms with seats signed by the hub (`roomTypes`), STUN/TURN (`iceServers`), signalling, guests, characters | Players finding each other across networks, rooms, eight runners per room, runner names |
| [`@mesh2play/weave`](/packages/weave) | `canCarry` | Whether this device is a computer: computers host the votes before phones, and carry for others |
| [`@mesh2play/core`](/packages/core) | `Rng`, `seedFrom`, `hashState` | Randomness that is the same on every screen; state hashes in the tests |
| [`@mesh2play/core`](/packages/core) | `rollDrops`, `DropTable` | The item tables by place |
| [`mesh2play`](/packages/mesh2play) | `ActionInput` | Keyboard, gamepad and touch buttons as four actions, with rebinding |

Further reading: [Determinism and chance](/guide/determinism), [`mesh2play`](/packages/mesh2play), [Verified P2P](/packages/verified), [Rooms and matchmaking](/guide/rooms) and [Install the hub](/guide/hub).

## Phases

Six phases, each one playable when it ends.

1. **Engine and controls** *(done)*: the race for 1 to 8 players, the three bodies, pushes, checkpoints, drawing, `ActionInput`; online with nobody waiting (Mesh2Play 0.5).
2. **The real game** *(done)*: accounts and guests, the profile in the cloud, public and private rooms, the waiting room, the vote, players arriving and leaving.
3. **Boxes, items and coins** *(done)*: the thirteen items, coins on the track and for the places, hits that drop coins.
4. **Circuits** *(done)*: the five circuits and their elements, balance between the bodies, bots, and the colour shop with its medal colours.
5. **Hosted hub and progression** *(done)*: a hub on the internet (the documentation's demo plays on it), sign in with Google, results signed by the players, best-time and win rankings.
6. **Release** *(done)*: this page with a full-screen **Play** button, and the game as a [zip](#download-it), with Mesh2Play 0.5.

## Decisions and risks

- One player per screen, like any online game; the page with several players side by side (`?test=N`) is only for tests and CI.
- Each race is independent; the prize is coins, spent on colours. The medal colours (bronze, silver, gold) are never sold: they are won on every circuit.
- The coins are added by each player's own game to its cloud save, so a modified game could give itself coins. It stays so on purpose: they only buy colours, and coins signed by others would be lost in the races most people play (alone with bots, or two friends), where nobody else can sign. A game whose coins are worth something gives them with [`gives`](/guide/things#what-it-gives), as the rankings here.
- Each screen predicts up to seven other runners every tick: a runner's race is small (one runner and what it threw), and the tests measure four screens and a bot over a bad network.
- Pushes and hits are decided by the screen of whoever is pushed or hit, from what it sees: with a lot of lag two screens can see a near miss differently. Corrections are smoothed on screen, and coins are only given by their owner.
- The time trial has no ranking because nobody checks it.
- Waiting for everyone lets one player who walks away hold the room forever; ending soon after the winner cuts off the newest players. The last call after the podium (with a one-minute limit) keeps both away.
- Sound never touches the race: it only reads what happened, so it cannot make screens disagree.
