# Platform Race

A platform racing game for 1 to 8 players per room, built with [Mesh2Play](https://serot-dev.github.io/mesh2play/). Developed by Serot.Dev · MIT License · [Español](README.es.md)

Nobody waits for anybody: your runner runs on your screen at once, and the others are predicted exactly from the buttons they send, player to player over WebRTC (the race is deterministic: integers at 60 ticks a second). The runner of a player who is not there (a locked phone, no signal) stands still on every screen and goes on from there; one who closes or reloads the page is taken back to its race; one who leaves is gone from every screen at once. The hub keeps the accounts and the rooms with their seats and introduces the players; it never runs the race.

**Play it online:** [Platform Race in the documentation](https://serot-dev.github.io/mesh2play/games/platform-race#play) (online races once the demo's hub is up; the time trial always). **On your computer:** [Play it on your computer](#play-it-on-your-computer).

## Play it on your computer

You need [Node.js](https://nodejs.org) 22.12 or newer. The game needs two programs running at once, each in its own terminal: the **hub** (accounts and rooms) and the **game** (the page). On Windows write `npm.cmd`; on macOS and Linux, `npm`.

1. **Install, once.** In the Mesh2Play repository's root folder (or in this folder, if you downloaded only the game):
   ```powershell
   npm.cmd install
   ```
2. **Terminal 1, the hub.** Leave it running; it saves the accounts in `.hub/` (delete that folder to start over):
   ```powershell
   cd projects\platformer
   npm.cmd run hub
   ```
   It prints `hub on http://127.0.0.1:8080/v1/health (data in .hub/)`.
3. **Terminal 2, the game:**
   ```powershell
   cd projects\platformer
   npm.cmd run dev
   ```
4. **Play:** open `http://localhost:5173`, press **Play**, and create an account or play as a guest.

If the game says it cannot reach the hub, terminal 1 is not running.

### What to try

- **Race against bots:** Private room → Create room → choose a runner → choose the level and **Add a bot** → **Ready**. The vote opens and the race starts.
- **Race against yourself:** open a private window (or another browser), create another account, and join the same room with its code.
- **On your phone:** on the same Wi-Fi, open the address the game's terminal prints under *Network*.
- **The shop:** win coins racing (against bots, for instance) and buy colours; win on the podium on every circuit for the medal colours.
- **The time trial:** alone against the clock; it works even without the hub.

Players on other networks connect through the free public STUN servers the hub hands out; players whose networks allow no direct connection (some mobile operators and home routers) play through other players with [Weave](https://serot-dev.github.io/mesh2play/guide/connection): computers carry for others, which the settings can turn off (**Help others connect**). As a last resort, start the hub with a TURN: `CF_TURN_KEY_ID` and `CF_TURN_API_TOKEN` for Cloudflare's, or `TURN_URLS` and `TURN_SECRET` for your own (coturn). `GOOGLE_CLIENT_ID` adds **continue with Google**. To put the game online for everyone, see [Put the demo online](https://serot-dev.github.io/mesh2play/games/platform-race#put-the-demo-online). The full design (how a room works, the architecture, the Mesh2Play systems it uses, the phases) is in the documentation: [Platform Race](https://serot-dev.github.io/mesh2play/games/platform-race).

The screens: **title** → **how do you want to play?** (**sign in**, **create an account**, or **play as a guest**: only a runner name; and **continue with Google**, if the hub has it) → **main menu**, and from there:

- **Quick race**: choose your runner and you go straight into the fullest **public room** with a place (or a new one, if they are all full).
- **Public rooms**: the public rooms with players in them and how full each is; join one, or open a new one.
- **Private room**: **create a room** (it gets a six-character code and an invite link) or **join with a code**.
- **Time trial**: choose your runner and a circuit (with your best time on it), and race alone against the clock. It works without the hub, and has no coins or ranking.
- **Rankings**: the best times on each circuit and the races won, and your own place. A race counts with three or more players with an account who stay for the results: each time is confirmed by two of the others, whose screens run the race again.
- **Shop**: colours for your runners, bought with the coins won racing (see [The shop](#the-shop-and-the-colours)).
- **Profile**: races, wins, coins and best times, and **Delete account**: after "are you sure?" (with the password, if it has one) the account is deleted on the hub for good, the game says so and goes back to the title screen.
- **Settings**: the **controls** (every key and every gamepad button can be changed), the **sound** (music and effects, each with its volume and a switch) and the language. All kept on the device.

In any room you wait in the **waiting room**: eight places, who is ready, the code of a private room. Nobody comes in ready: press **Ready** when you are (or **Change runner** first). When everyone in the room is ready (two runners at least, bots included), the vote opens by itself. Players who arrive during a race run in the next one. A room holds eight runners: the hub itself turns away a ninth ("The room is full").

Every screen works with the mouse, a finger, the arrow keys (Enter to confirm, Escape to go back) or a gamepad (A / ✕ to confirm, B / ○ to go back).

The session is remembered on each device. Your body, colour, races, wins, coins and best times are kept in your account, so they follow you to any device.

A **guest** races online like everyone (quick race, public and private rooms, the time trial) with only a runner name, which is reserved like any other. The hub keeps none of a guest's progress and a guest never appears in the rankings: its record stays on that device. **Save your progress** (at the bottom of the menu, and in the profile) adds an email and a password, or a Google account: the same runner becomes a full account and the record kept on the device goes up to the hub. A guest unused for 7 days is deleted and its runner name is free again. On a hub without guests, playing as a guest offers the time trial only. The hub saves everything in `.hub/` every 10 seconds and when it stops (Ctrl+C), so restarting it keeps every account; delete the folder to start over.

### Bots

Anyone in the room can fill the empty places with **bots**: **Add a bot** in the waiting room, at the level chosen just before it (**Beginner**, **Very easy**, **Easy**, **Normal** or **Hard**). Each bot has a **Level** button (to the next level) and **✕** (to take it out), on everyone's screen; everyone sees the same bots, and they stay when whoever added them leaves. This works in private and public rooms. Bots are always ready, so one person and a bot can race; they all go for coins and item boxes (jumping for those just above), use their items and win coins and places in the results like anyone else; Normal and Hard also hop across mud. The race ends when every person has finished, without waiting for bots still running. When someone arrives and the room would hold more than eight runners, the last bot leaves to make room.

Bots are run by the screen of whoever added them; their buttons come from their own state, so every other screen predicts them alike, and they race on if that player goes. Hard runs flat out with every item at once; Normal cruises a little slower on open ground and keeps its items a moment; Easy is slower still, stops now and then and sometimes misses a jump; Very easy and Beginner are slower and clumsier still, for those just starting. Near holes and obstacles they all run at full speed, so none of them gets stuck.

## Put it online

To publish it yourself (your address, your hub) and see how it really plays:

- **All on one server** (Node.js 22.12+): `npm install`, then `npm start`. It builds the game and serves the page and the hub on `http://127.0.0.1:8080`; put HTTPS in front (for example `caddy reverse-proxy --from game.example.com --to 127.0.0.1:8080`).
- **The page on GitHub Pages or any static hosting:** `PLATFORMER_HUB=https://<your hub> npm run build` and upload `dist/`. On GitHub, set the repository variable `PLATFORMER_HUB` and `.github/workflows/pages.yml` publishes it on every push. The hub must allow the page's address (`HUB_ORIGINS` for `npm run hub`, or the origin the PHP hub's installer asks for).

The step-by-step guide, and what to look for in a free host, is in [Put the demo online](https://serot-dev.github.io/mesh2play/games/platform-race#put-the-demo-online).

## How a race goes

1. Everyone chooses a **runner** (a body) and a **colour** and presses **Ready**. The starting grid is how the last race finished (the winner in front; players new to the room behind). When the whole room is ready, the vote opens by itself. Someone who stops being ready before it closes (to change runner) holds the race back: it never starts without them.
2. The room **votes** the circuit for 15 seconds. The more votes a circuit gets, the more likely it is; the draw is the same on every screen.
3. The **starting grid** is drawn by lot for each race. Three, two, one, go.
4. Pick up **coins** along the way and open **item boxes**. At the finish, each place adds coins: 10, 8, 6, 5, 4, 3, 2 and 1. Once the **podium** is complete (three runners at the finish; in a race of two or three, all but the last), a **last call** starts: the rest have one minute to finish, shown small in a corner and in big letters for the last ten seconds. If a minute after the first finisher the podium is still not complete (players who stopped playing), the last call starts anyway. The race ends when every person has finished (nobody waits for a bot) or the last call runs out; whoever has not finished is ranked by how far they got.
5. The **results**, on their own over the finished race (the race's on-screen display goes away). Each runner's coins come in two parts: those for the place, then those picked up on the way ("5 +12"). **Continue to the room** goes to the **waiting room**: there players arrive and leave, anyone adds or takes out bots, anyone changes runner or colour, and when everyone has pressed **Ready** the next vote opens (**Results** in the room shows them again). Runners who have crossed the line are drawn see-through and stand in nobody's way. Each race is independent. During a race, **Escape** (or **Start** on a gamepad) opens the pause menu: continue, the controls, the sound, or leave the race; the others keep running.

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Run | ← → or A D | Left stick or d-pad |
| Jump (hold for higher) | Space, ↑ or W | Bottom button |
| Action: use your first item | E, Shift or Enter | Left or right button |
| Pause | Escape | Start |

They can be changed in **Settings → Controls** (and from the pause menu): each key or gamepad button bound to an action is a button of its own: press it and then the new key or button, and only that one changes; **+** adds one more (up to three per action). **Default controls** puts them back. A gamepad works as soon as it is connected and one of its buttons is pressed (the standard layout of most gamepads); menus are used with it too (d-pad or stick to move, A / ✕ to choose, B / ○ to go back; on a list, such as the bots' level, A goes to its next option). Everything is kept on the device.

## Any screen

The game fills the window, whatever its shape: a phone held upright or sideways, a tablet, a computer or a wide monitor, and it is sharp on any display. Menus rearrange themselves for the space. In a race the picture keeps its 16:9 shape (everyone sees the same amount of the circuit), as big as fits; on phones and tablets the on-screen buttons go where they cover nothing: under the picture with the phone upright, at its sides with the phone sideways (over its corners only when there is no room).

## Sound

Each circuit has its own music, and the menus another; changing from one to the other fades across. Sound effects for jumps, coins, boxes, every item, hits, explosions, springs, falls, checkpoints, the countdown and the finish, and for the menus. **Settings → Sound** (also in the pause menu) has a volume and a switch for the music and for the effects, kept on the device. Browsers only let a page play sound after the first touch, click or key, so the music starts then. The music (`public/music/*.mp3`) is the author's, or used under licence: it is not under the code's MIT licence.

## Items

You carry up to two, in a queue, shown in the **Items** frame at the top right: the big slot is the one the action button uses (its key is on it), and the second moves up after it. What a box gives depends on your place: the last ones get the strongest items.

| Item | What it does |
|---|---|
| Coins | +3 coins |
| Mine | Dropped behind you; it falls from where you let it go onto whatever is below: the ground, a platform, or a moving platform, which carries it. It cannot go off while falling. When anyone comes close it explodes (you too, once you have moved away from it): everyone in the blast is thrown, stunned and drops coins. Left alone, it goes off after 20 seconds |
| Double jump | A second jump in the air, for 10 seconds |
| Fireball | Rolls ahead and stuns the first runner it meets |
| Turbo | Faster than your top speed for a moment (its icon: two arrows) |
| Seeker | Flies after the runner just ahead of you, through walls, and stuns it. Never for the leaders |
| Shield | For 5 seconds it takes the next hit, deadly or not (a creature, a mine, spikes…). Mostly for the leaders, never for the last ones. A hole still sends you back |
| Comet | Rare. After a 2-second warning it stuns whoever is leading; the leader sees "Comet coming!" and a mark over its head, as with the seeker |
| Magnet | For 8 seconds it pulls in every coin within four tiles, on the track and dropped ones |
| Lightning | For the last ones. Everyone ahead of you runs at half speed for 3 seconds (a shield takes it and breaks; a star is untouched) |
| Swap | You swap places with the runner just ahead: where each one is, how fast, and the checkpoint passed. If your body does not fit where the other was (a low tunnel), you stand just behind it. Never for the first three places |
| Star | For those behind. For 8 seconds you are faster, glow and sparkle, and nothing hurts you: creatures you touch are knocked out, and mines, fireballs, seekers, comets, lightning and spikes do nothing. A hole still sends you back |
| Rocket | For the last ones. For 20 seconds you are faster and break crates whatever your body |

**Hits.** A creature, a mine, a fireball, a seeker or a comet (unless you have a star) stuns you for a moment and you **drop some of your coins** (2 to 4): they bounce on the ground and anyone can pick them up, you included after a second, until they vanish 5 seconds later. Falling into a hole and spikes still send you back to the last checkpoint.

## The bodies

| Body | Speed | Jump | Weight | Agility | Its own way |
|---|---|---|---|---|---|
| Short | 4 | 2 | 2 | 4 | Fits through low gaps |
| Tall | 3 | 4 | 3 | 2 | Reaches high platforms |
| Heavy | 3 | 2 | 4 | 3 | Breaks crates, pushes the others |

Every body adds up to 12, and every circuit has a way through for each one. Run by the automatic runner without items, the three finish each circuit less than 3% apart. Runners push each other according to their weight, for a moment: two that stay pressed together go through each other, so nobody blocks the way.

## The shop and the colours

Each body has **15 colours**, each with its name: **3 free** from the start, **9 sold in the shop** (**Shop** in the menu and in the waiting room) for the coins won racing (100, 150, 200, 250, 300, 400, 500, 600 and 800), and **3 medal colours** that are never sold, drawn as shining metal:

- **Bronze**: finish in the top 3 on every circuit with that body.
- **Silver**: finish in the top 2 on every circuit with that body.
- **Gold**: win on every circuit with that body.

The colour worn does not matter for the medals, only the body; the shop shows how many circuits are done ("3/5"), and the circuit cards (the vote, the time trial) wear a gold, silver or bronze medal for your best finish there with the runner chosen. When a race unlocks a medal colour, the results say so, one line per colour (a race can unlock two or three at once). A colour bought is the player's for good, for that body; buying takes a second press to confirm, and checks the coins against the account's save read again, so two devices can never spend the same coins. When choosing a runner, only the colours the player has are offered. Colours only change the look. A guest buys with the coins kept on its device, and keeps what it bought when it saves its progress.

## The circuits

About two minutes each. What sends you back to the last checkpoint is always in sight: a hole (no ground at all, you fall in) or spikes, including the **crushers**, blocks with spikes underneath that go up and down (run under one while it is up; their top is safe to stand on). Coins come in groups of three at most, and item boxes come in sets of three spread out (one on the track, one a jump up, one high up), at least nine sets per circuit, so nobody takes them all.

- **Athletics track**: flat, like a real track, and full of obstacles: hurdles, the steeplechase (a barrier with a pit right behind it), parkour over the pits, beds of spikes with platforms over them, speed lanes and high-jump mats.
- **Castle**: up the ramparts and down into the dungeons, with slopes, hills and valleys. Battlements to hop, moats crossed on stepping stones (with lava far below), broken battlements to jump between, spike traps, guards, lifts.
- **Jungle**: rolling hills, ravines crossed on fallen logs, branches to jump between, mushrooms that bounce you up, creatures and muddy hollows, and stretches with a high way and a low way (a bridge that is faster, a muddy hollow that pays coins).
- **Snowy Mountain**: from the valley up to the summit and down the other side. Ice, where you keep sliding when you let go or turn round; rope bridges over ravines with planks missing; rocks to hop, creatures in the snow, deep snow that slows you down, and blocks of ice that the heavy runner smashes.
- **Mushroom Caves**: a forest of giant mushrooms over a hill full of caves. Each cave has two passages that cross, one over the other: mushrooms bounce you up into the upper one, which is quicker, and holes in its floor drop you back into the lower one, which is muddy but has coins. Both come out at the far end: there are no dead ends.

All five have crates, low tunnels, walkways, a secret passage and a **passage**: land on top of its way in (a jump is needed) and you come out at its way out further on, skipping the mud between; the way out only lets you out. Each circuit draws it its own way: a trapdoor on the track, a well in the castle, a hollow log in the jungle, an ice chimney on the mountain, a hollow mushroom in the caves. Besides creatures that walk, there are ones that **hop** and ones that **put out spikes** (landing on one then hurts). Each circuit has its own scenery in three layers that stand on the ground.

**Mud** halves your speed, and a jump from it is only a little over half as high. Every circuit also has **speed pads** in several places and **high roads**: platforms three tiles up, over hurdles, spikes or mud, with coins and a set of item boxes. Jump onto them from firm ground (from mud you do not reach); running underneath is the same as ever.

## Code

| Folder | What is in it |
|---|---|
| `src/rules/` | The race: bodies, items, circuits, the deterministic step, the room rules (loadouts, the vote), the automatic runner; a race run again to confirm its time (`run.ts`) and its result (`result.ts`). No browser, no network. |
| `src/tracks/` | The circuits, built from stretches (`course.ts`). |
| `src/app/` | The page: the screens (title, account, menu, choose your runner, rooms, rankings, profile, settings), the room and its races over the network, music and sound effects, the layout for any screen, drawing (circuits, scenery, miniatures), controls and menu navigation with keys or a gamepad. |
| `scripts/hub.ts` | The hub for your network, saved to `.hub/`. |
| `test/` | Determinism, physics, items, circuit elements, balance, the room rules, 8 players over a bad network, the rankings against modified games; and, in the Mesh2Play repository, a check in real Chrome. |

`?test=N` opens a hidden page with N players side by side (each a complete client on a hub inside the page): it is what the browser check uses.
