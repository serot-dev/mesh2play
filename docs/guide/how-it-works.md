---
description: "How Mesh2Play works, system by system: who links with whom, the three kinds of things, committees with their leader and substitute, the trees that carry a crowd, the hub and the optional servers."
---
# How it works

A Mesh2Play game runs on the players' devices, linked with each other. The hub keeps only what must last and be neutral: accounts, saves, the economy and the final word on every receipt. This page goes through every system in the order a game meets them, says what each one does and why, and links to the detail. `joinWorld` sets all of it up: the game only says what its things are.

<div class="how-it-works">
<svg width="100%" viewBox="0 0 680 420" role="img" aria-labelledby="hiw-p-t hiw-p-d" style="max-width:680px;display:block;margin:1.5rem auto">
  <title id="hiw-p-t">The pieces of a Mesh2Play game</title>
  <desc id="hiw-p-d">Above, the players' devices, linked with each other: they play the game, keep shared things together and pass things on. Below, the hub keeps accounts, saves, the economy and receipts, and introduces players; an edge hub, optional, takes the signalling near the players. Receipts, saves and first signals go down to the hub; introductions and bans come up.</desc>
  <defs><marker id="hiw-p-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="var(--vp-c-text-2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
  <rect x="30" y="20" width="620" height="200" rx="20" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="340" y="44" text-anchor="middle" dominant-baseline="central" font-size="16" font-weight="600" fill="var(--vp-c-brand-1)">The players' devices</text>
  <text x="340" y="66" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Play the game, keep shared things together, pass things on</text>
  <line x1="110" y1="130" x2="200" y2="105" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="200" y1="105" x2="290" y2="150" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="290" y1="150" x2="390" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="390" y1="110" x2="480" y2="150" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="480" y1="150" x2="570" y2="120" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="200" y1="105" x2="390" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="290" y1="150" x2="250" y2="190" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="480" y1="150" x2="440" y2="190" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="250" y1="190" x2="440" y2="190" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="110" y1="130" x2="250" y2="190" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="570" y1="120" x2="440" y2="190" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="390" y1="110" x2="440" y2="190" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <circle cx="110" cy="130" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <circle cx="200" cy="105" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <circle cx="290" cy="150" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <circle cx="390" cy="110" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <circle cx="480" cy="150" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <circle cx="570" cy="120" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <circle cx="250" cy="190" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <circle cx="440" cy="190" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <line x1="300" y1="222" x2="300" y2="282" stroke="var(--vp-c-text-2)" stroke-width="1.4" marker-end="url(#hiw-p-arrow)"/>
  <text x="288" y="252" text-anchor="end" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Receipts, saves, first signals</text>
  <line x1="380" y1="282" x2="380" y2="222" stroke="var(--vp-c-text-2)" stroke-width="1.4" marker-end="url(#hiw-p-arrow)"/>
  <text x="392" y="252" text-anchor="start" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Introductions, bans</text>
  <rect x="30" y="286" width="420" height="120" rx="20" fill="var(--vp-c-default-soft)" stroke="var(--vp-c-text-3)" stroke-width="1"/>
  <text x="240" y="312" text-anchor="middle" dominant-baseline="central" font-size="16" font-weight="600" fill="var(--vp-c-text-1)">The hub · PHP or Node</text>
  <text x="240" y="338" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Accounts, saves, inventories, the economy</text>
  <text x="240" y="360" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">The final word on every receipt</text>
  <text x="240" y="382" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Introduces players; STUN, TURN</text>
  <rect x="470" y="286" width="180" height="120" rx="20" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1" stroke-dasharray="5 4"/>
  <text x="560" y="316" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">Edge hub</text>
  <text x="560" y="340" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Optional</text>
  <text x="560" y="362" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Signalling near</text>
  <text x="560" y="384" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">the players</text>
</svg>
</div>

| Piece | What it does | Where it runs | Needed |
|---|---|---|---|
| **Each player's device** | Runs its own things, shows the others', keeps shared things with other players, passes things on for others | The browser, a native app, a bot | Yes |
| **The hub** | Accounts, saves, inventories, the economy, the final word on every receipt; introduces players (signalling) and hands out STUN and TURN. Never in the game loop: the game goes on while it is down | PHP on any web hosting, or Node, Bun, Deno, Cloudflare Workers | Yes, for anything that must last |
| **Edge hubs** | Signalling near the players: faster first links, less load on the home hub | A small Node (or PHP) server per region | No ([when it is worth it](#optional-servers)) |
| **Anchors** | Players that are always there: they introduce, carry, and watch what things give | A small server of yours per region | No ([what they buy](/guide/anchors)) |
| **TURN** | Relays the few pairs no player can carry | A provider or your own | No |

## 1. Players link with each other

- **Direct first.** Two players link with WebRTC, straight to each other, with the hub's STUN servers to learn each one's public address. That is almost always enough, and costs nothing.
- **Introductions.** The first links are signalled through the hub. After that, a new link is signalled through a player already linked to both, sealed so that player sees nothing (87 % of the links in the arena, 98 % in a crowd): a few round trips instead of the hub's polls.
- **Carried by others.** When two players cannot link (a router that blocks it, a phone behind its operator's shared address), a player linked to both carries their messages, sealed ([Weave](/guide/weave)). TURN goes last, for what no player can carry; room messages always get through, by the hub if nothing else.
- **The Netmap.** Each player has a place on a map of the internet, worked out from a few round trips, so the distance between two places is about the round trip between them. It picks the nearest neighbours, the nearest way in, and the committee member nearest the others, without measuring every pair.
- **Who links with whom.** It is one system everywhere: a room and the open world are layers over the same links, and only whom each player links with changes. In a small room, everyone, because one hop is the shortest way there is and eight players can hold eight links. In the open world, and in rooms of more than 16 seats, each player links only with the players near it: those whose cells touch its own and those in sight ([the open world](/guide/open-world#how-players-find-each-other)). In a crowd it sees its nearest 16 one by one (10 on a phone) and the rest through its neighbours, twice a second. A player's work depends on what it sees, not on how many play.

## 2. Three kinds of things

Everything in the game is one of these. Pick by who should run it.

| Kind | Who runs it | For | |
|---|---|---|---|
| **Own** (`own`) | Its owner, on its own device; the others predict it exactly | A character, a car, a bullet | [below](#_3-own-things-one-owner) |
| **Shared** (`world.shared`) | A small committee of the players near it | A boss, the ball, a door, a chest, a capture point; [in turns](/guide/turns), a board, a vote | [below](#_4-shared-things-a-committee) |
| **Ambient** (`world.ambient`) | Nobody: every screen works it out from the shared clock | Day and night, the weather, a patrol's route | [below](#_6-ambient-things-nobody) |

And for something many follow from one player (a scoreboard, a document), a **topic** (`world.topic`): a fixed root publishes down two trees ([section 5](#_5-crowds-two-trees)).

## 3. Own things: one owner

- **Mine at once.** Each player runs its own things with its input, every tick, and sees the result at once: nothing waits for anyone.
- **The others, exact.** A player sends its input when it changes, and the others run the same `step` with it, so between changes they see it where it is, not a guess. A late change is smoothed in over 120 ms instead of jumping.
- **A player that goes quiet** moves on as an Echo for half a second (its last input), then stands, and nobody else stops; after 10 s it is gone.
- **A player that leaves its screen** (a locked phone, a page in the background) stops at once on every screen, whatever was pressed, and its view says `away`. Back, its thing is where the others saw it. What it runs for everybody (a bot) goes on meanwhile.
- **A player whose page was closed or reloaded** goes back into its room with `world.rooms.resume()`, linked with the others again in a second or two.
- **Doing something to another's thing** (`affect`: a shot, a heal) goes to its owner, who applies it; a shot is checked against where the target was when the shooter saw it (250 ms back at most), so it is fair to both.
- **What each may see** (`visibleTo`): an owner sends its thing only to those who may see it (walls, fog, a hand of cards).

Detail: [@mesh2play/verified](/packages/verified), [Hiding latency](/guide/latency).

## 4. Shared things: a committee

A thing that belongs to nobody would stop when its owner left. A shared thing is kept instead by a **committee**: a few players near it, one of whom leads.

<div class="how-it-works">
<svg width="100%" viewBox="0 0 680 310" role="img" aria-labelledby="hiw-c-t hiw-c-d" style="max-width:680px;display:block;margin:1.5rem auto">
  <title id="hiw-c-t">A shared thing kept by a committee</title>
  <desc id="hiw-c-d">Inside the committee, the leader sends each tick (its actions and the hash of the state after it) to the substitute and the members, who run it too and answer when they got the same hash. The leader sends the state to the players outside; while the leader is late, the substitute sends what it predicts. Players outside send their actions to the committee.</desc>
  <defs><marker id="hiw-c-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="var(--vp-c-text-2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
  <rect x="20" y="30" width="360" height="268" rx="20" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="200" y="52" text-anchor="middle" dominant-baseline="central" font-size="15" font-weight="600" fill="var(--vp-c-brand-1)">The committee (three members)</text>
  <circle cx="95" cy="130" r="44" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="95" y="122" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Leader</text>
  <text x="95" y="141" text-anchor="middle" dominant-baseline="central" font-size="10.5" fill="var(--vp-c-text-2)">runs each tick</text>
  <circle cx="300" cy="130" r="44" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="300" y="122" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Substitute</text>
  <text x="300" y="141" text-anchor="middle" dominant-baseline="central" font-size="10.5" fill="var(--vp-c-text-2)">next in line</text>
  <circle cx="197" cy="226" r="46" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="197" y="218" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Member</text>
  <text x="197" y="237" text-anchor="middle" dominant-baseline="central" font-size="10.5" fill="var(--vp-c-text-2)">runs it too</text>
  <line x1="141" y1="122" x2="252" y2="122" stroke="var(--vp-c-text-2)" stroke-width="1.4" marker-end="url(#hiw-c-arrow)"/>
  <text x="197" y="106" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">tick: actions + hash</text>
  <line x1="254" y1="140" x2="143" y2="140" stroke="var(--vp-c-text-2)" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#hiw-c-arrow)"/>
  <text x="197" y="156" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">same hash</text>
  <line x1="118" y1="168" x2="158" y2="198" stroke="var(--vp-c-text-2)" stroke-width="1.4" marker-end="url(#hiw-c-arrow)"/>
  <line x1="164" y1="210" x2="124" y2="180" stroke="var(--vp-c-text-2)" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#hiw-c-arrow)"/>
  <text x="200" y="282" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">A tick most of them have is confirmed</text>
  <circle cx="560" cy="80" r="22" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <circle cx="620" cy="160" r="22" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <circle cx="560" cy="240" r="22" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="590" y="30" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Players outside it</text>
  <line x1="384" y1="95" x2="532" y2="82" stroke="var(--vp-c-text-2)" stroke-width="1.4" marker-end="url(#hiw-c-arrow)"/>
  <text x="458" y="70" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">its state</text>
  <line x1="344" y1="140" x2="594" y2="158" stroke="var(--vp-c-text-2)" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#hiw-c-arrow)"/>
  <text x="470" y="166" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">its prediction, while the leader is late</text>
  <line x1="536" y1="250" x2="384" y2="262" stroke="var(--vp-c-text-2)" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#hiw-c-arrow)"/>
  <text x="462" y="276" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">actions, attempts, hits</text>
</svg>
</div>

### Who is in it

- **Those that may keep it.** The players near the thing that the game's `keep` allows (near it, alive). Players farther away follow it but never keep it.
- **The same list on every screen.** A hash of the thing and each candidate, weighted by what each can carry (a computer before a phone; each says which it is once linked), so every screen works out the same committee without voting. Once a second the leader chooses again, so the committee follows who is near.
- **How many.** `importance` sets it: `normal` two, `high` three, `critical` five (`committeeSize`). With fewer players there it plays with those it has and says it is `provisional`.
- **Not all on one Wi-Fi.** The other members are players on other networks than the leader's while there are enough, so the leader's network going takes only the leader.
- **The first leader.** The members stand in turn, in the order of the list, a lease (1.5 s) apart; the votes of most of them make one the leader, usually the first at once. Two that stood in the same term each try again after their own share of half a lease. In the open world a thing with too few players near waits up to 4 s for more.
- **In a crowd, nobody sees everybody,** and each would work out another list. So before one stands it asks the best it knows whom *they* know, a round trip or two; a voter that knows of a better one says so and gives its vote to that one, unless its turn passed; and whoever asked is told who leads as soon as it is known.
- **Two that meet.** Two groups far apart can each start a committee for the same thing. When they meet, only the two leaders settle which goes on, on what each signed: the one that read what the thing [slept with](#sleep-and-wake), if the other has not yet; else the one of the older thing; else the one most of the committee stayed in, the larger, the higher term, the lower id. The other gives way: it passes on what was done with it (each action once), and its members and followers go on to the one that stays with its signed word.
- **Who leads.** The member nearest the others on the Netmap: the lead goes to another member once it is nearer by 20 ms and a fifth, for 3 s running, past the leader's first 10 s, so it does not change back and forth. A phone that leads hands it to a computer in the same way, unless that one is much farther. With `lead` (the ball), the player the state says, so what it does waits for nobody.

### What each one does

| Role | What it does |
|---|---|
| **Leader** | Gathers the actions and totals sent to the thing, runs each tick (100 ms by default), sends it to the members: its actions and the hash of the state after it. Sends the state to the players outside (or down the trees). Sends to the hub what a confirmed tick gives |
| **Substitute** | The member after the leader: runs each tick as any member, and is first to take over. While the leader's ticks are late it sends what it predicts to the players outside; with a crowd, it is the root of the second tree |
| **Members** | Run each tick too, check the hash and answer. Keep every action sent to the thing, so whoever leads next has those the leader never ran |
| **Players outside** | Show the newest state they got and run it on while the next is late; send what they do to the committee (or up the trees) |
| **Auditors** (optional) | Operator machines or witnesses that get every tick and check its hash; they never vote, confirm or lead |

### A tick, step by step

1. A player acts (`act`, `attempt`, `add`): the action goes to every member, with an id and when it was made.
2. When the tick is due by the clock, the leader takes the waiting actions, each player's in turn (one that floods delays nobody else), puts them in the order they were made, and runs the game's `step`.
3. It sends the tick to the members. Each runs it from the same state and answers when it gets the same hash.
4. Once most of the committee has the tick it is **confirmed**: whoever leads next has it. Loot, quest steps and how an attempt went go by confirmed ticks only.
5. The players outside get the state: every tick while it changes, once a second while it does not.

### Nobody waits

- **Members show the tick due by the clock.** Past the leader's last tick, a member predicts the next from the actions it has; the leader's tick replaces the prediction when it comes, and nothing shown goes back. A player just chosen as a member goes on showing what it saw from outside until the leader's state gets to it (their link may have to open first), and one that stops being a member goes on from the last it showed.
- **Players outside** show the newest state they got and run it on by themselves while the next is late; meanwhile the substitute sends what it predicts. In the open world, where they may not see those that keep it, they ask the players in sight who does as soon as its leader is late.
- **For 13 s.** That is how far a screen goes on without word from a leader: longer than another takes to lead, whoever went.
- **Measured.** With ticks of 100 ms, no member showed the same thing for more than 170 ms, whatever failed (leader, substitute, both, a member; crash, silent, slow, cut off, gone elsewhere), over a thousand seeds of each.

### When the leader goes

<div class="how-it-works">
<svg width="100%" viewBox="0 0 720 300" role="img" aria-labelledby="hiw-g-t hiw-g-d" style="max-width:720px;display:block;margin:1.5rem auto">
  <title id="hiw-g-t">When the leader goes</title>
  <desc id="hiw-g-d">The leader sends a tick every 100 ms and then goes. After two late ticks the substitute predicts and sends its prediction; after six at most it stands and leads. The members' screens show the tick due by the clock all along, and so do the screens of the players outside: nobody sees the thing stop.</desc>
  <defs><marker id="hiw-g-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="var(--vp-c-text-2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
  <text x="150" y="50" text-anchor="end" dominant-baseline="central" font-size="12.5" font-weight="600" fill="var(--vp-c-text-1)">Leader</text>
  <text x="150" y="100" text-anchor="end" dominant-baseline="central" font-size="12.5" font-weight="600" fill="var(--vp-c-text-1)">Substitute</text>
  <text x="150" y="150" text-anchor="end" dominant-baseline="central" font-size="12.5" font-weight="600" fill="var(--vp-c-text-1)">Members' screens</text>
  <text x="150" y="200" text-anchor="end" dominant-baseline="central" font-size="12.5" font-weight="600" fill="var(--vp-c-text-1)">Others' screens</text>
  <line x1="170.0" y1="40" x2="170.0" y2="60" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="200.0" y1="40" x2="200.0" y2="60" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="230.0" y1="40" x2="230.0" y2="60" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="260.0" y1="40" x2="260.0" y2="60" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="290.0" y1="40" x2="290.0" y2="60" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <text x="298.0" y="50" text-anchor="start" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-1)">goes</text>
  <line x1="170.0" y1="92" x2="170.0" y2="108" stroke="var(--vp-c-text-3)" stroke-width="1.5"/>
  <line x1="200.0" y1="92" x2="200.0" y2="108" stroke="var(--vp-c-text-3)" stroke-width="1.5"/>
  <line x1="230.0" y1="92" x2="230.0" y2="108" stroke="var(--vp-c-text-3)" stroke-width="1.5"/>
  <line x1="260.0" y1="92" x2="260.0" y2="108" stroke="var(--vp-c-text-3)" stroke-width="1.5"/>
  <line x1="290.0" y1="92" x2="290.0" y2="108" stroke="var(--vp-c-text-3)" stroke-width="1.5"/>
  <rect x="350.0" y="90" width="120.0" height="20" rx="4" fill="var(--vp-c-default-soft)" stroke="var(--vp-c-text-3)" stroke-width="1"/>
  <text x="410.0" y="100" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-2)">predicts, sends it on</text>
  <line x1="500.0" y1="90" x2="500.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="530.0" y1="90" x2="530.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="560.0" y1="90" x2="560.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="590.0" y1="90" x2="590.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="620.0" y1="90" x2="620.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="650.0" y1="90" x2="650.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="680.0" y1="90" x2="680.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="710.0" y1="90" x2="710.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <text x="485.0" y="76" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-1)">stands, elected</text>
  <rect x="170.0" y="140" width="540.0" height="20" rx="4" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="440.0" y="150" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-1)">the tick due by the clock: predicted while no tick comes</text>
  <rect x="170.0" y="190" width="540.0" height="20" rx="4" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="440.0" y="200" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-1)">the leader's state, then the substitute's prediction, then the new leader's</text>
  <line x1="170.0" y1="240" x2="710.0" y2="240" stroke="var(--vp-c-text-2)" stroke-width="1.4" marker-end="url(#hiw-g-arrow)"/>
  <line x1="290.0" y1="236" x2="290.0" y2="244" stroke="var(--vp-c-text-2)" stroke-width="1"/>
  <text x="290.0" y="256" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-2)">0</text>
  <line x1="350.0" y1="236" x2="350.0" y2="244" stroke="var(--vp-c-text-2)" stroke-width="1"/>
  <text x="350.0" y="256" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-2)">200 ms</text>
  <line x1="470.0" y1="236" x2="470.0" y2="244" stroke="var(--vp-c-text-2)" stroke-width="1"/>
  <text x="470.0" y="256" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-2)">600 ms</text>
  <line x1="590.0" y1="236" x2="590.0" y2="244" stroke="var(--vp-c-text-2)" stroke-width="1"/>
  <text x="590.0" y="256" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-2)">1 s</text>
  <text x="350.0" y="272" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-2)">late: 2 ticks</text>
  <text x="470.0" y="288" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-2)">gone: 6 ticks at most</text>
</svg>
</div>

1. **Late.** A member knows each leader's usual gaps (their mean and deviation, as TCP's retransmission timer). Two ticks late, every member predicts, and the substitute sends its prediction to the players outside.
2. **Gone.** Six ticks late at most (a lease, 1.5 s, at most), the substitute stands for the next **term**; the next member stands half a lease after it, in case the substitute went too.
3. **Elected.** A member votes only once it no longer hears the leader itself, once per term, and only for a member at least as far along as itself, so one member with a bad link cannot unseat a leader. Most of the committee's signed votes make the new leader's **mandate**.
4. **Carries on.** The new leader goes on from what it predicted, so nothing jumps back. Every action was sent to every member, so none is lost; which ran is in the state, so none runs twice.

A planned change has no gap at all: a leader whose tab goes to the background, that the game's `keep` no longer allows (killed, and back elsewhere), that a nearer member should replace, or that the ball left, **hands the lead over**: the next one takes it with the votes of the old one and the members at once.

| What happens | What players see | Measured in the tests |
|---|---|---|
| The leader crashes or its network goes | The thing keeps moving (predicted), then the new leader's ticks | Replaced within a second; no member showed the same thing for more than 170 ms |
| The leader is slow (its messages 700 ms late) | Its late ticks predicted meanwhile | Replaced within 3.5 s |
| The substitute goes | Nothing | Another member is the substitute within half a second |
| A member goes without a word | Nothing | Taken out after two leases of silence and replaced |
| A member's links with the others go, and it is taken out without knowing | Nothing: once nothing comes from its leader for a lease, it goes on with what the crowd (or the room) shows it | Its screen never stopped for 700 ms |
| The network splits, or one player's goes | The side with most of the committee goes on; on the other, each screen goes on with its prediction, and after 10 s its players go on on their own | Never two leaders of one term; no screen stopped for 200 ms, the one that led and was cut off included. Back together, the larger side goes on, with everything done on either, once |
| Two committees formed apart meet (two groups that walk towards each other) | One gives way, by the same rule on both sides (above), and tells its players, signed, whom to follow | One committee, followed by everyone, about 2 s later; no screen stopped 700 ms |
| Of three, two leave at the same moment, or all three | It goes on | The one left goes on in 0.15 s, and the players outside hear from it in 2 s, their screens going on meanwhile; with all three gone, those that were only shown it take it over in about 3 s |
| Of three, two crash at the same moment | It goes on, predicted on every screen, until the one left is sure that it is not the one cut off (10 s) and leads alone | No screen stopped for 200 ms |
| Nobody ran it for long (all the keepers' screens off) | It goes on from now | One leader, that stays |
| The leader is found at fault: a tick comes out otherwise for most of the committee, or it cannot show whose a total or an action is, or it leaves a player out, or says the players are where they are not | Its members elect another; what it made up is undone; it is left out of that thing for ten minutes. [Nothing else happens to it](#nobody-is-a-cheat-because-somebody-says-so) | Replaced within a second (a hash), three (an action), six (a total), five (places) or nine (a player left out) |

### Terms and mandates: why nobody can fake a leader

Every leader leads one **term**, a number that only grows. Its mandate is that term with the signed votes of most of the committee before it; every player checks a mandate before it follows a new leader (a leader shows its mandates with its first states of a term to those outside its committee, and to any that asks). A forged one (votes of players outside the committee, votes for another term), an older one, or a rival of the same term is refused, so a player that is not elected cannot take anyone with it.

### A leader found at fault

Each member runs every tick itself, so a leader that says a tick came out otherwise than it does is found at once: a member that gets another hash tells the others what it got, and most of the committee saying the same replace it (they stop following it, elect another and leave it out for ten minutes). A member alone in what it got is the one that missed something, and asks for the whole state. In a committee short of members for a moment (some just left) it is one word against another: the member waits up to 5 s for the next one to say who is right, so a cheat left alone with the leader does not take the lead. The totals a tick counts are checked by sampling: every two seconds each member asks the leader for the signatures of a few it counted; one it has no signature of is a total it made up.

### Nobody is a cheat because somebody says so

A committee replaces its leader for any reason, because that costs an honest player nothing: the next one goes on, and the first keeps everything it has. Calling somebody a cheat is something else, and what many honest players do looks like cheating for a moment. So there are three steps, and only the last one takes anything:

1. **Replaced.** By its committee, for this thing, for ten minutes. No blame.
2. **A hint.** What an honest leader hardly ever does (another hash with the same browser engine, a total or an action with no signature) is told to the hub, as what a player says of another from the game's menu is. It is kept for the staff and takes nothing from anybody, however many say it.
3. **A verdict.** A person looks, and decides with a reason the player reads. It may appeal once, and gets everything back if it was wrong ([Reports, verdicts and appeals](/guide/hub#reports-verdicts-and-appeals)).

| What could look like a cheat, and is not | What happens instead |
|---|---|
| A slow phone, a bad network: its answers come late | It gets the time its answers take; if it is too slow to lead, another leads |
| Another browser, whose `Math.sin` rounds the last digit otherwise | Each member says which engine it has: the state of most of them goes on. `dmath` avoids it ([Determinism](/guide/determinism#the-same-digits-in-every-browser)) |
| A page open since yesterday, with the rules of the version before | Each version keeps its own shared things; the game is told (`on('version')`) |
| A bug in the game's step: it changes the state it was given, or gives `NaN` | States are frozen and checked: the tick changes nothing on any screen, and the console says where |
| An action that makes the step fail, on purpose or not | It runs for nobody; the others' run |
| A leader that read what a thing slept with a moment before the others | Replaced by one that has the newer copy, if theirs is newer for most |
| A leader that has the thing near but has not started it | It is asked first; whoever does not answer is not counted on |
| A player that signals many others in a moment (a busy lobby) | Flagged as a possible attack only if at most five accounts did it to the same victims |

### Every action is its player's

Each player signs what it does to a shared thing, once, and it runs at once: nobody waits for a signature. The checks come after, away from the game's thread, and only where one is needed:

| How a member got an action | What it does |
|---|---|
| Straight from its player, over their own link | Nothing: the link already says who it is |
| Passed on by another player, or up a crowd's trees | Its signature is checked before it is taken |
| Only in the leader's tick, half a second later still | Asks the leader for the signature |

A leader that cannot show one made it up. It is replaced as above, and what it made up is **undone**: the new leader runs the last ticks again without it, so the chest it took in your name is yours again and every real hit stays. A leader that never runs what a player does (it leaves them out) is caught the same way: the members have those actions too, send them again, and replace it. Meanwhile, no loot is signed that such a tick gave.

### One move at a time

What is played in turns (chess, cards, a quiz, a vote) is a shared thing too, with the rules given move by move: `turns` says whose turn it is, whether a move is valid, what it leaves and how long a turn lasts. Moves run one by one, in the order they were made; the player sees its own at once, and one that another got before is taken back. See [In turns](/guide/turns).

### Each place has its own

A shared thing is of the place it is in: the open world's boss is not the one of a room, though the game asks for both with the same id. When a player goes into a room, its committee in the world is told and goes on without it, and the room's thing starts there (or is followed, if it is already kept); back in the world, it is as those who stayed left it. The handle the game has follows its player from place to place, and what the thing gave a moment before is still signed and sent.

### Quiet things

A door nobody opens changes nothing tick after tick. After three such ticks the leader tells its members it is quiet and sends them a tick only every half a lease; players outside get the state once a second. The first action wakes it at once. In a room of six, a door nobody used cost 10 to 12 messages a second instead of 39.

### Sleep and wake

A thing nobody keeps any more would start again from `spawn` when someone comes back. With `sleep`, in the open world, after players do something to it its committee signs its state and when (each member checks the time against its own clock), and its leader keeps it on the hub. It takes two accounts' signatures, as its loot does: what a single player did alone is not kept.

The next committee that starts from `spawn` reads it from the hub, what players do waiting 1.5 s at most. If the hub takes longer, or does not answer, nobody waits: the thing goes on as spawned meanwhile and says it is `provisional`, giving nothing, answering no attempt and never kept over what it slept with. Once the hub answers, however late, it is what it slept with, and all that players did meanwhile runs on it.

Who checks what:

| | Who decides | How it is checked |
|---|---|---|
| What was kept | The committee, after players did something to it (once they stop for 2 s; every 30 s while they go on), or after a week if somebody comes back to it; in the open world only | Two accounts sign it, none a guest nor banned; the hub keeps each version once, for 90 days (`committeeKeepDays`) |
| How long it slept | The time it was kept, signed with it | Each member signs only a time within 5 s of its own clock |
| What time did to it (healed, moved, loot gone, no longer valid) | The game: `wake(state, sleptMs)`, what `step` would have given with nobody near, worked out at once | The same on every member: each one reads the hub and wakes it itself |
| The state it wakes with | The leader, in one tick, with what players did meanwhile | Each member runs that tick from what it read: a leader that wakes it otherwise gets another hash and is replaced |
| Which version it wakes from | The leader, from what it read | Each member read it too: a leader that makes one up, or says nothing was kept, is replaced; one cut off from the hub is replaced by a member that read it, and not accused |
| A state kept by another version of the game | `version` | Not woken: it starts as spawned; one kept by a newer game is never written over |

### What players do to it

| | For | What it guarantees |
|---|---|---|
| `act(name, data)` | Most things: open, use, talk | Runs once, in the next tick of whoever leads |
| `attempt(name, data)` | What may not work: picking a chest two players reach | Shown at once; `outcome` says `confirmed`, `conflict` (the step refused it with `ctx.refuse`: another got there first) or `undone` (it never ran: it runs within 3 s of being made or never, so `undone` is final) |
| `add(amount)` | Points that must be exact: damage, score | This player's running total, signed by it: counted once whoever leads, however many times it arrives |

Within a tick actions go in the order they were made, not the order they arrived (`fair` makes every action wait that long, so a player far from the leader that acted first goes first: for contested picks, not for fights).

### What it gives

`gives(before, after, tick)` says what a tick gives: loot (`items`, currencies) or a note in the player's ledger (a quest step). Once the tick is confirmed, every member but the one that gets it signs a receipt, and the leader sends it to the hub, which keeps it once, its leader leaving right after too. The hub takes it from judges with standing, or with `committeeValuePerHour` from two players at least, up to what a player may be given with them an hour; players without standing only give and note, never take or move; and they put a score only on the leaderboards you name (`committeeBoards`: a race's times, signed by those who ran it).

### Who watches the committee

A committee finds out a leader that lies, but not three friends that agree on the lie. So what a thing gives can be **witnessed**: a player far from it, drawn by the hub among those online, gets each of the leader's ticks, runs it by the game's rules and signs what it gives.

1. The leader asks the hub for witnesses. The hub draws three players on a computer, by who asks and when, never by the thing: asking again, or for other things, gets the same ones, so nobody shops for a friend.
2. The first that can, watches: the leader sends it each tick, a few KB a second. Nobody near waits for it, and it changes nothing.
3. It signs only once it knows the state is true: from when the thing is as new (`fresh`: a boss above nine tenths of its health, a chest closed), with every tick since run by itself. If one tick came out otherwise, it signs nothing until the thing is new again. No accusation: what the thing gives just goes on without a witness.
4. Every ten minutes another takes over, and hears from the one before, signed, that the state is true.

| What signs it | What a player may be given an hour | On hold |
|---|---|---|
| Two players at least of the committee | `committeeValuePerHour` | `committeeHoldSeconds` (a minute) |
| One player of the committee at least and a witness the hub drew | `witnessedValuePerHour` | No |
| Judges with standing (your own, or players that earned it) | No limit | No |

| | |
|---|---|
| **For** | Loot worth something with no server of yours in the game; free for you; players notice nothing |
| **Against** | A player that watches spends a few KB a second and a little processor on others' things (two at once at most, computers only; `witness: false` says no). It proves the rules were followed, not that a person played: a bot that plays by the rules is not caught. With few players online there may be nobody to draw, and the lower limit holds |

It is optional: set `witnessedValuePerHour` on the hub, and declare the thing in `things` with `shared` (so players far from it know its rules).

Detail: [A thing kept by a few](/guide/open-world#a-thing-kept-by-a-few-a-boss-the-ball-a-door), [Committee](/packages/verified#committee-a-shared-thing-kept-by-a-few).

## 5. Crowds: two trees

A world boss is followed by hundreds; its leader cannot send to each of them, nor hear each hit. With `crowd`, the state goes down **two trees** and what the players add goes up them.

<div class="how-it-works">
<svg width="100%" viewBox="0 0 680 300" role="img" aria-labelledby="hiw-t-t hiw-t-d" style="max-width:680px;display:block;margin:1.5rem auto">
  <title id="hiw-t-t">Two trees for a crowd</title>
  <desc id="hiw-t-d">Tree one is rooted at the leader, tree two at the substitute. Players A and B pass things on in tree one and are leaves in tree two; C and E pass things on in tree two and are leaves in tree one. The state goes down both trees; each player's totals go up.</desc>
  <defs><marker id="hiw-t-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="var(--vp-c-text-2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
  <text x="170" y="20" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Tree 1</text>
  <text x="510" y="20" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Tree 2</text>
  <line x1="170" y1="88" x2="100" y2="132" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="170" y1="88" x2="240" y2="132" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="100" y1="170" x2="60" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="100" y1="170" x2="135" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="240" y1="170" x2="205" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="240" y1="170" x2="280" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <circle cx="170" cy="60" r="30" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="170" y="60" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="600" fill="var(--vp-c-text-1)">Leader</text>
  <circle cx="100" cy="150" r="18" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="100" y="150" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">A</text>
  <circle cx="240" cy="150" r="18" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="240" y="150" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">B</text>
  <circle cx="60" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="60" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">C</text>
  <circle cx="135" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="135" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">D</text>
  <circle cx="205" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="205" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">E</text>
  <circle cx="280" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="280" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">F</text>
  <line x1="510" y1="88" x2="440" y2="132" stroke="var(--vp-c-brand-1)" stroke-width="1.4" stroke-dasharray="5 4"/>
  <line x1="510" y1="88" x2="580" y2="132" stroke="var(--vp-c-brand-1)" stroke-width="1.4" stroke-dasharray="5 4"/>
  <line x1="440" y1="170" x2="400" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4" stroke-dasharray="5 4"/>
  <line x1="440" y1="170" x2="475" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4" stroke-dasharray="5 4"/>
  <line x1="580" y1="170" x2="545" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4" stroke-dasharray="5 4"/>
  <line x1="580" y1="170" x2="620" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4" stroke-dasharray="5 4"/>
  <circle cx="510" cy="60" r="30" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="510" y="60" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="600" fill="var(--vp-c-text-1)">Subst.</text>
  <circle cx="440" cy="150" r="18" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="440" y="150" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">C</text>
  <circle cx="580" cy="150" r="18" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="580" y="150" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">E</text>
  <circle cx="400" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="400" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">A</text>
  <circle cx="475" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="475" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">B</text>
  <circle cx="545" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="545" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">D</text>
  <circle cx="620" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="620" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">F</text>
  <line x1="340" y1="90" x2="340" y2="230" stroke="var(--vp-c-text-2)" stroke-width="1.4" marker-end="url(#hiw-t-arrow)"/>
  <text x="352" y="160" text-anchor="start" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">state</text>
  <line x1="326" y1="230" x2="326" y2="90" stroke="var(--vp-c-text-2)" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#hiw-t-arrow)"/>
  <text x="314" y="160" text-anchor="end" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">totals</text>
  <text x="340" y="282" text-anchor="middle" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">Each player passes things on in one tree and is a leaf in the other</text>
</svg>
</div>

- **Two roots.** One tree is rooted at the leader, the other at the substitute, which passes the leader's state down it, signed by the leader so it cannot change it; while the leader is late, what it predicts.
- **Two ways to each player.** Each player passes things on in one tree and is a leaf in the other: one that goes, stalls or lies is on one of a player's two ways at most, so what the root publishes still arrives by the other way at once, and the tree mends behind it.
- **Who passes things on.** Eight below a computer, two below a phone, and a computer takes a phone's place nearer the root. A newcomer asks its neighbours for a place, else the root, which sends it down to where there is room, through the children nearest it on the Netmap.
- **Nearer over time.** Every 15 s or so, a player that gets things later than it would straight from the root, by 20 ms and a fifth at least, sends a search up the tree; the root sends it down, each time to the child through which things would reach that player soonest, until one with room offers it a place, back through the tree (nobody links with anyone on another's word). It moves there only if things come sooner by that much, once a minute at most, and those below it come along; nothing is lost on the way. With players on two continents, the one in twenty that got things latest got them in 130 ms or more; now in 80 ms at most. One player in seven moved, one more in the minute after.
- **Totals go up, exact.** Every player passes on the newest total of each one below it, signed by its player; the root keeps the highest of each, so a hit that arrives twice, by both trees, counts once. Each total is checked against its player's key at the root: one forged on the way never counts, and a player that forges again is let go for ten minutes.
- **A new leader takes the trees over.** It shows its mandate; every player checks it before it follows. The trees stay, each player sends its total again, and no hit is lost or counted twice. A new leader publishes every tick in its first second, so the crowd hears it at once.
- **The crowd's shape.** With `map`, the root counts how many stand in each cell once a second, and everyone gets the counts, to draw those it does not see one by one.

| World boss example | 60 players | 150 | 300 |
|---|---|---|---|
| Its leader crashes: the longest any screen waited for the boss | 0.20 s | 0.23 s | 0.23 s |
| The whole crowd follows the new leader | 1.3 s | 1.4 s | 1.5 s |

A topic (`world.topic`) uses the same trees with a fixed root (a scoreboard, a document): its trees stop if the root goes, so a thing that must outlive whoever runs it is a shared thing with `crowd`.

Detail: [Something many follow](/guide/open-world#something-many-follow-a-boss-a-scoreboard-a-document), [Followed by a crowd](/guide/open-world#followed-by-a-crowd-a-world-boss).

## 6. Ambient things: nobody

What depends only on time needs no committee and no message: `world.ambient(id, { at(tick, ctx) })` works its state out on every screen from the hub's clock, with the same random numbers everywhere, so every screen shows the same weather at the same moment.

## 7. The hub

- **What it keeps.** Accounts and their device keys, saves, inventories and balances, the ledger of final receipts, leaderboards, friends, guilds, rooms and their seats.
- **What it decides.** Whether a receipt counts: who signed it (judges with standing, or a committee within its hourly cap), whether it was already kept, whether it breaks the economy's rules. Value never comes from what a screen says.
- **What it never does.** Run the game. If it goes down, the players already linked keep playing; what a committee gave is sent again every few seconds, for ten minutes, until the hub has it.
- **What it tells the game.** Two documents it signs: who may not play, and what the staff published ([news, events and settings](/guide/operations#news-events-and-settings)). See below how they reach everybody.
- **Two hubs, the same behaviour.** The PHP hub (shared hosting, MySQL, PostgreSQL or SQLite) and the Node hub pass the same conformance suite.

### What everybody should know, passed on

1. Something changes (a ban, an event). The hub signs the new document, and answers at once a few of the polls waiting; the others learn that there is something newer in their next poll.
2. The first player to hear asks the hub for it, within 5 s, at a random moment.
3. It tells the players it is linked with, in its room or not (its neighbours on the game's mesh too): "I have this one". Whoever has an older one asks for it, checks the hub's signature and tells its own. Room to room, the whole game has it in seconds, with a few requests to the hub.
4. Each player also asks the hub every 10 minutes or so, in case nobody told it.

A liar in the middle can only say nothing: it cannot sign, and what is older than what a player has is not taken.

**The same tick for everybody.** An event or a setting changes the rules, so it starts, changes and ends a minute after the staff says so at the earliest, and each screen turns it on by the tick's time on the shared clock. What a document says of the next minute never changes, so two members of a committee never run a tick by other settings. One cut off for longer runs it by the old ones: its state differs, it asks for the good one, and if it led it is replaced, without a blame (`stale`).

Detail: [The hub](/guide/hub), [Economy you can trust](/recipes/economy).

## On a bad night, measured

`examples/storm` plays a whole open world while everything goes wrong, and checks what every honest player sees. Two towns in two continents (30 ms inside one, 110 between them, 2 % of the fast messages lost), each with a monster everybody hits, chests many go for at once, and doors. In turn: the leaders of both monsters crash, a town's network splits in two for 6 s, one player in ten slows to a frame every 0.9 s, one in ten closes the page. One in ten cheats all along: its monster dies ten times faster, its chests are always its own.

| | 40 players, 45 s | 120 players, 60 s | 300 players, 60 s |
|---|---|---|---|
| The longest a monster stood still on any screen (it changes every 100 ms) | 0.27 s | 0.25 s | 0.27 s |
| The same on the screens the split cut off | 0.2 s | 0.22 s | 0.15 s |
| A change is on the other screens after: half of them, 99 %, the last | 0.1, 0.2, 0.8 s | 0.08, 0.2, 0.8 s | 0.15, 0.4, 1.1 s |
| Hits counted, of those made | 3,095 of 3,095 | 13,911 of 13,911 | 35,070 of 35,070 |
| Chests opened; by two at once | 22; none | 92; none | 438; none |
| Honest players told to the hub as odd | none | none | none |
| Messages each player sends a second | 180 | 270 | 380 |

With 300, each thing is followed by 150 players and its leader still sends to each one by one; `crowd` is for that, and [a thousand round one boss](/guide/big-matches) see each change within half a second. Run it: `npx tsx examples/storm/run.ts 120 60` (`STORM_SEED=7`: another night, the same each time).

## Optional servers

Every game works with the home hub alone. Add servers only for what they buy:

| | What it buys | What it costs | When |
|---|---|---|---|
| **Edge hub** | Signalling near the players: first links in a few hundred ms instead of 1 to 2 s on PHP, and the home hub freed of polls (~10,000 players per small Node edge) | A server to run (about 5 € a month), sharing the home hub's secret | When the home hub's polls are what limits you, or first links must open faster ([detail](/guide/hub#with-joinworld-optional-and-when-it-is-worth-it)) |
| **[Anchor](/guide/anchors)** | A player that is always there: live play for those whose networks block UDP, first links in a moment, and no limit on what the things it watches give | A small server of yours, and the bandwidth of the pairs it carries | When some of your players cannot reach each other, or what your things give is worth more than a committee may give ([when not](/guide/anchors#when-you-do-not-need-one)) |
| **TURN** | Live play for the few pairs no player can carry (networks that block UDP) | The provider's price, for those pairs only | When those players must play live, not only see the room |

## What it does not do yet

- Where the players near a shared thing are, as its step sees it (`near`), comes from the leader; its members check it, but a lie about one player among many is not caught.
- When two committees meet, how old each one's thing is and whether it read what it slept with are its leader's word: a cheat near it can say its own is older and take it over. What it gives then has no witness (theirs did not see that state) until the thing is new again.
- Two accounts that agree can write what a thing slept with, without being near it (30 writes a minute at most each).
- Two of three lying together (the leader and a member) are not caught by their committee. What they win is what a committee may give with no witness, or judges with standing decide ([Proof-of-Play](/guide/proof-of-play)).
- A player that knows no mandate of a thing yet takes the first right one it is shown: one surrounded only by cheats can be shown a false one (it sees a false state; nothing false reaches the others).
- Each player says where it is: a cheater can claim to be elsewhere to see there.

The [roadmap](https://github.com/serot-dev/mesh2play/blob/main/ROADMAP.md) says what comes next.
