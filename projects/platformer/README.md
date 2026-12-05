# Platform Race

A platform racing game for 1 to 8 players per room, built with [Mesh2Play](https://serot-dev.github.io/mesh2play/). Developed by Serot.Dev · MIT License · [Español](README.es.md)

Every player runs the same deterministic race (integers at 60 ticks a second) and only inputs travel, player to player over WebRTC, with rollback: your own runner answers at once, the others are predicted and corrected. The hub keeps the accounts and introduces the players; it never runs the race.

> **In progress.** Phases 1 to 4 of 6 are done: the race, the network, accounts and rooms, coins and items, and five full circuits. Rankings, the shop and a hosted hub come next.

## Play it on your computer

The full design (how a room works, the architecture, the Mesh2Play systems it uses, the phases) is in the documentation: [Platform Race](https://serot-dev.github.io/mesh2play/games/platform-race).

You need [Node.js](https://nodejs.org) 20 or newer. In this folder (inside the Mesh2Play repository, run `npm.cmd install` once at the repository's root instead):

```powershell
npm.cmd install
npm.cmd run hub      # terminal 1: the hub (accounts, rooms), kept in .hub/
npm.cmd run dev      # terminal 2: the game on http://localhost:5173
```

On macOS and Linux, write `npm` instead of `npm.cmd`. Players on other networks connect through the free public STUN servers the hub hands out; for the few networks that allow no direct connection, start the hub with `TURN_URLS` and `TURN_SECRET` set for your own TURN (coturn). To put the game online for everyone, see [Put the demo online](https://serot-dev.github.io/mesh2play/games/platform-race#put-the-demo-online). Inside the repository, the two terminals run in `projects/platformer`.

Open `http://localhost:5173`, press **Play**, create an account (runner name, email and password) and play. To race against yourself, open a private window too and create a second account there. Other devices on your network open `http://<your computer's address>:5173` (Vite prints it).

The screens: **title** → **how do you want to play?** (three separate choices: **sign in**, **create an account**, or **play as a guest**: only a runner name) → **main menu**, and from there:

- **Quick race**: choose your runner and you go straight into the fullest **public room** with a place (or a new one, if they are all full).
- **Public rooms**: the public rooms with players in them and how full each is; join one, or open a new one.
- **Private room**: **create a room** (it gets a six-character code and an invite link) or **join with a code**.
- **Time trial**: choose your runner and a circuit (with your best time on it), and race alone against the clock. It works without the hub, and has no coins or ranking.
- **Shop**: colours for your runners, bought with the coins won racing (see [The shop](#the-shop-and-the-colours)).
- **Profile**: races, wins, coins and best times.
- **Settings**: the **controls** (every key and every gamepad button can be changed), the **sound** (music and effects, each with its volume and a switch) and the language. All kept on the device.

In any room you wait in the **waiting room**: eight places, who is ready, the code of a private room. Nobody comes in ready: press **Ready** when you are (or **Change runner** first). When everyone in the room is ready (two runners at least, bots included), the vote opens by itself. Players who arrive during a race run in the next one. A room holds eight runners: the hub itself turns away a ninth ("The room is full").

Every screen works with the mouse, a finger, the arrow keys (Enter to confirm, Escape to go back) or a gamepad (A / ✕ to confirm, B / ○ to go back).

The session is remembered on each device. Your body, colour, races, wins, coins and best times are kept in your account, so they follow you to any device.

A **guest** races online like everyone (quick race, public and private rooms, the time trial) with only a runner name, which is reserved like any other. The hub keeps none of a guest's progress and a guest never appears in the global rankings: its record stays on that device. **Save your progress** (at the bottom of the menu, and in the profile) adds an email and a password: the same runner becomes a full account and the record kept on the device goes up to the hub. A guest unused for 7 days is deleted and its runner name is free again. On a hub without guests, playing as a guest offers the time trial only. The hub saves everything in `.hub/` every 10 seconds and when it stops (Ctrl+C), so restarting it keeps every account; delete the folder to start over.

### Bots

The room's host can fill the empty places with **bots**: **Add a bot** in the waiting room, at the level chosen next to it (**Easy**, **Normal** or **Hard**). On the host's screen each bot has a **Level** button (to the next level) and **✕** (to take it out). This works in private and public rooms; only the host sees these buttons. Bots are always ready, so one person and a bot can race; they take items, use them and win coins and places in the results like anyone else. The race ends when every person has finished, without waiting for bots still running. When someone arrives and the room would hold more than eight runners, the last bot leaves to make room.

Bots need no connection: the race itself drives them, the same way on every screen, through the rollbacks too. Hard runs flat out with every item at once; Normal cruises a little slower on open ground and keeps its items a moment; Easy is slower still, stops now and then and sometimes misses a jump. Near holes and obstacles they all run at full speed, so none of them gets stuck.

## How a race goes

1. Everyone chooses a **runner** (a body) and a **colour** and presses **Ready**. The starting grid is how the last race finished (the winner in front; players new to the room behind). When the whole room is ready, the vote opens by itself. Someone who stops being ready before it closes (to change runner) holds the race back: it never starts without them.
2. The room **votes** the circuit for 15 seconds. The more votes a circuit gets, the more likely it is; the draw is the same on every screen.
3. The **starting grid** is drawn by lot for each race. Three, two, one, go.
4. Pick up **coins** along the way and open **item boxes**. At the finish, each place adds coins: 10, 8, 6, 5, 4, 3, 2 and 1. Once the **podium** is complete (three runners at the finish; in a race of two or three, all but the last), a **last call** starts: the rest have 20 seconds to finish, with the countdown on screen. If a minute after the first finisher the podium is still not complete (players who stopped playing), the last call starts anyway. The race ends when every person has finished (nobody waits for a bot) or the last call runs out; whoever has not finished is ranked by how far they got.
5. Results. Everyone presses **Ready for the next one** (or changes runner, or leaves), and when all are ready the next vote opens. Each race is independent. During a race, **Escape** (or **Start** on a gamepad) opens the pause menu: continue, the controls, or leave the race; the others keep running.

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Run | ← → or A D | Left stick or d-pad |
| Jump (hold for higher) | Space, ↑ or W | Bottom button |
| Action: use your first item | E, Shift or Enter | Left or right button |
| Pause | Escape | Start |

They can be changed in **Settings → Controls** (and from the pause menu): press **Change** next to an action and then the new key or gamepad button; **Default controls** puts them back. A gamepad works as soon as it is connected and one of its buttons is pressed (the standard layout of most gamepads); menus are used with it too (d-pad or stick to move, A / ✕ to choose, B / ○ to go back). Everything is kept on the device.

## Any screen

The game fills the window, whatever its shape: a phone held upright or sideways, a tablet, a computer or a wide monitor, and it is sharp on any display. Menus rearrange themselves for the space. In a race the picture keeps its 16:9 shape (everyone sees the same amount of the circuit), as big as fits; on phones and tablets the on-screen buttons go where they cover nothing: under the picture with the phone upright, at its sides with the phone sideways (over its corners only when there is no room).

## Sound

Each circuit has its own music, and the menus another; changing from one to the other fades across. Sound effects for jumps, coins, boxes, every item, hits, explosions, springs, falls, checkpoints, the countdown and the finish, and for the menus. **Settings → Sound** (also in the pause menu) has a volume and a switch for the music and for the effects, kept on the device. Browsers only let a page play sound after the first touch, click or key, so the music starts then.

## Items

You carry up to two, in a queue, shown in the **Items** frame at the top right: the big slot is the one the action button uses (its key is on it), and the second moves up after it. What a box gives depends on your place: the last ones get the strongest items.

| Item | What it does |
|---|---|
| Coins | +5 coins |
| Mine | Dropped behind you, onto the ground. When anyone comes close it explodes (you too, once you have moved away from it): everyone in the blast is thrown, stunned and drops coins. Left alone, it goes off after 20 seconds |
| Double jump | A second jump in the air, for 10 seconds |
| Fireball | Rolls ahead and stuns the first runner it meets |
| Turbo | Faster than your top speed for a moment |
| Seeker | Flies after the runner just ahead of you, through walls, and stuns it. Never for the leaders |
| Shield | For 5 seconds it takes the next hit, deadly or not (a creature, a mine, spikes…). Mostly for the leaders, never for the last ones. A hole still sends you back |
| Comet | Rare. After a 2-second warning it stuns whoever is leading |

**Hits.** A creature, a mine, a fireball, a seeker or a comet stuns you for a moment and you **drop some of your coins** (2 to 4): they bounce on the ground and anyone can pick them up, you included after a second, until they vanish 5 seconds later. Falling into a hole and spikes still send you back to the last checkpoint.

## The bodies

| Body | Speed | Jump | Weight | Agility | Its own way |
|---|---|---|---|---|---|
| Short | 4 | 2 | 2 | 4 | Fits through low gaps |
| Tall | 3 | 4 | 3 | 2 | Reaches high platforms |
| Heavy | 3 | 2 | 4 | 3 | Breaks crates, pushes the others |

Every body adds up to 12, and every circuit has a way through for each one. Run by the automatic runner without items, the three finish each circuit less than 3% apart.

## The shop and the colours

Each body has **15 colours**, each with its name: **3 free** from the start, **9 sold in the shop** (**Shop** in the menu) for the coins won racing (100, 150, 200, 250, 300, 400, 500, 600 and 800), and **3 medal colours** that are never sold, drawn as shining metal:

- **Bronze**: finish in the top 3 on every circuit with that body.
- **Silver**: finish in the top 2 on every circuit with that body.
- **Gold**: win on every circuit with that body.

The colour worn does not matter for the medals, only the body; the shop shows how many circuits are done ("3/5"). When a race unlocks a medal colour, the results say so, one line per colour (a race can unlock two or three at once). A colour bought is the player's for good, for that body; buying takes a second press to confirm, and checks the coins against the account's save read again, so two devices can never spend the same coins. When choosing a runner, only the colours the player has are offered. Colours only change the look. A guest buys with the coins kept on its device, and keeps what it bought when it saves its progress.

## The circuits

About two minutes each. What sends you back to the last checkpoint is always in sight: a hole (no ground at all, you fall in) or spikes, including the **crushers**, blocks with spikes underneath that go up and down (run under one while it is up; their top is safe to stand on). Coins come in groups of three at most, and each set of item boxes is spread out (one on the track, one a jump up, one high up), so nobody takes them all.

- **Athletics track**: flat, like a real track, and full of obstacles: hurdles, the steeplechase (a barrier with a pit right behind it), parkour over the pits, beds of spikes with platforms over them, speed lanes and high-jump mats.
- **Castle**: up the ramparts and down into the dungeons, with slopes, hills and valleys. Battlements to hop, moats crossed on stepping stones (with lava far below), broken battlements to jump between, spike traps, guards, lifts.
- **Jungle**: rolling hills, ravines crossed on fallen logs, branches to jump between, mushrooms that bounce you up, creatures and muddy hollows, and stretches with a high way and a low way (a bridge that is faster, a muddy hollow that pays coins).
- **Snowy Mountain**: from the valley up to the summit and down the other side. Ice, where you keep sliding when you let go or turn round; rope bridges over ravines with planks missing; rocks to hop, creatures in the snow, deep snow that slows you down, and blocks of ice that the heavy runner smashes.
- **Mushroom Caves**: a forest of giant mushrooms over a hill full of caves. Each cave has two passages that cross, one over the other: mushrooms bounce you up into the upper one, which is quicker, and holes in its floor drop you back into the lower one, which is muddy but has coins. Both come out at the far end: there are no dead ends.

All five have crates, low tunnels, walkways, a secret passage and a **passage**: land on top of its way in (a jump is needed) and you come out at its way out further on, skipping the mud between; the way out only lets you out. Each circuit draws it its own way: a trapdoor on the track, a well in the castle, a hollow log in the jungle, an ice chimney on the mountain, a hollow mushroom in the caves. Besides creatures that walk, there are ones that **hop** and ones that **put out spikes** (landing on one then hurts). Each circuit has its own scenery in three layers that stand on the ground.

## Code

| Folder | What is in it |
|---|---|
| `src/rules/` | The race: bodies, items, circuits, the deterministic step, the room rules (loadouts, the vote), the automatic runner. No browser, no network. |
| `src/tracks/` | The circuits, built from stretches (`course.ts`). |
| `src/app/` | The page: the screens (title, account, menu, choose your runner, rooms, profile, settings), the room and its races over the network, music and sound effects, the layout for any screen, drawing (circuits, scenery, miniatures), controls and menu navigation with keys or a gamepad. |
| `scripts/hub.ts` | The hub for your network, saved to `.hub/`. |
| `test/` | Determinism, physics, items, circuit elements, balance, the room rules, 8 players over a bad network, and a check in real Chrome. |

`?test=N` opens a hidden page with N players side by side (each a complete client on a hub inside the page): it is what the browser check uses.
