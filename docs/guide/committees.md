---
description: "How a thing that belongs to everybody is kept: a committee with a leader and a substitute, what happens when one leaves, and the two trees that carry it to a crowd."
---
# Committees and trees

**A thing that is everybody's is kept by a few of those present, not by one.** One leads, another is ready to take over, and all check it. So nobody can change it alone, and it goes on whoever leaves: a boss halfway through the fight, or a team's board when whoever opened it closes the page.

<Drawing name="committee" />

You do not need this page to use it: [declare the thing as `shared`](/guide/things). Read it to know what to expect when somebody leaves, lies or loses the network.

## Who is in it

- **Those that may keep it.** The players near the thing that the game's `keep` allows (near it, alive). Players farther away follow it but never keep it.
- **The same list on every screen.** A hash of the thing and each candidate, weighted by what each can carry (a computer before a phone; each says which it is once linked), so every screen works out the same committee without voting. Once a second the leader chooses again, so the committee follows who is near.
- **How many.** `importance` sets it: `normal` two, `high` three, `critical` five (`committeeSize`). With fewer players there it plays with those it has and says it is `provisional`.
- **Not all on one Wi-Fi.** The other members are players on other networks than the leader's while there are enough, so the leader's network going takes only the leader.
- **The first leader.** The members stand in turn, in the order of the list, a lease (1.5 s) apart; the votes of most of them make one the leader, usually the first at once. Two that stood in the same term each try again after their own share of half a lease. In the open world a thing with too few players near waits up to 4 s for more.
- **In a crowd, nobody sees everybody,** and each would work out another list. So before one stands it asks the best it knows whom *they* know, a round trip or two; a voter that knows of a better one says so and gives its vote to that one, unless its turn passed; and whoever asked is told who leads as soon as it is known.
- **Two that meet.** Two groups far apart can each start a committee for the same thing. When they meet, only the two leaders settle which goes on, on what each signed: the one that read what the thing [slept with](#sleep-and-wake), if the other has not yet; else the one of the older thing; else the one most of the committee stayed in, the larger, the higher term, the lower id. The other gives way: it passes on what was done with it (each action once), and its members and followers go on to the one that stays with its signed word.
- **Who leads.** The member nearest the others on the Netmap: the lead goes to another member once it is nearer by 20 ms and a fifth, for 3 s running, past the leader's first 10 s, so it does not change back and forth. A phone that leads hands it to a computer in the same way, unless that one is much farther. With `lead` (the ball), the player the state says, so what it does waits for nobody.

## What each one does

| Role | What it does |
|---|---|
| **Leader** | Gathers the actions and totals sent to the thing, runs each tick (100 ms by default), sends it to the members: its actions and the hash of the state after it. Sends the state to the players outside (or down the trees). Sends to the hub what a confirmed tick gives |
| **Substitute** | The member after the leader: runs each tick as any member, and is first to take over. While the leader's ticks are late it sends what it predicts to the players outside; with a crowd, it is the root of the second tree |
| **Members** | Run each tick too, check the hash and answer. Keep every action sent to the thing, so whoever leads next has those the leader never ran |
| **Players outside** | Show the newest state they got and run it on while the next is late; send what they do to the committee (or up the trees) |
| **Auditors** (optional) | Operator machines or witnesses that get every tick and check its hash; they never vote, confirm or lead |

## A tick, step by step

1. A player acts (`act`, `attempt`, `add`): the action goes to every member, with an id and when it was made.
2. When the tick is due by the clock, the leader takes the waiting actions, each player's in turn (one that floods delays nobody else), puts them in the order they were made, and runs the game's `step`.
3. It sends the tick to the members. Each runs it from the same state and answers when it gets the same hash.
4. Once most of the committee has the tick it is **confirmed**: whoever leads next has it. Loot, quest steps and how an attempt went go by confirmed ticks only.
5. The players outside get the state: every tick while it changes, once a second while it does not.

## Nobody waits

- **Members show the tick due by the clock.** Past the leader's last tick, a member predicts the next from the actions it has; the leader's tick replaces the prediction when it comes, and nothing shown goes back. A player just chosen as a member goes on showing what it saw from outside until the leader's state gets to it (their link may have to open first), and one that stops being a member goes on from the last it showed.
- **Players outside** show the newest state they got and run it on by themselves while the next is late; meanwhile the substitute sends what it predicts. In the open world, where they may not see those that keep it, they ask the players in sight who does as soon as its leader is late.
- **For 13 s.** That is how far a screen goes on without word from a leader: longer than another takes to lead, whoever went.
- **Measured.** With ticks of 100 ms, no member showed the same thing for more than 170 ms, whatever failed (leader, substitute, both, a member; crash, silent, slow, cut off, gone elsewhere), over a thousand seeds of each.

## When the leader goes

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

## Terms and mandates: why nobody can fake a leader

Every leader leads one **term**, a number that only grows. Its mandate is that term with the signed votes of most of the committee before it; every player checks a mandate before it follows a new leader (a leader shows its mandates with its first states of a term to those outside its committee, and to any that asks). A forged one (votes of players outside the committee, votes for another term), an older one, or a rival of the same term is refused, so a player that is not elected cannot take anyone with it.

## A leader found at fault

Each member runs every tick itself, so a leader that says a tick came out otherwise than it does is found at once: a member that gets another hash tells the others what it got, and most of the committee saying the same replace it (they stop following it, elect another and leave it out for ten minutes). A member alone in what it got is the one that missed something, and asks for the whole state. In a committee short of members for a moment (some just left) it is one word against another: the member waits up to 5 s for the next one to say who is right, so a cheat left alone with the leader does not take the lead. The totals a tick counts are checked by sampling: every two seconds each member asks the leader for the signatures of a few it counted; one it has no signature of is a total it made up.

## Nobody is a cheat because somebody says so

A committee replaces its leader for any reason, because that costs an honest player nothing: the next one goes on, and the first keeps everything it has. Calling somebody a cheat is something else, and what many honest players do looks like cheating for a moment. So there are three steps, and only the last one takes anything:

1. **Replaced.** By its committee, for this thing, for ten minutes. No blame.
2. **A hint.** What an honest leader hardly ever does (another hash with the same browser engine, a total or an action with no signature) is told to the hub, as what a player says of another from the game's menu is. It is kept for the staff and takes nothing from anybody, however many say it.
3. **A verdict.** A person looks, and decides with a reason the player reads. It may appeal once, and gets everything back if it was wrong ([Reports, verdicts and appeals](/guide/operations#reports-verdicts-and-appeals)).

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

## Every action is its player's

Each player signs what it does to a shared thing, once, and it runs at once: nobody waits for a signature. The checks come after, away from the game's thread, and only where one is needed:

| How a member got an action | What it does |
|---|---|
| Straight from its player, over their own link | Nothing: the link already says who it is |
| Passed on by another player, or up a crowd's trees | Its signature is checked before it is taken |
| Only in the leader's tick, half a second later still | Asks the leader for the signature |

A leader that cannot show one made it up. It is replaced as above, and what it made up is **undone**: the new leader runs the last ticks again without it, so the chest it took in your name is yours again and every real hit stays. A leader that never runs what a player does (it leaves them out) is caught the same way: the members have those actions too, send them again, and replace it. Meanwhile, no loot is signed that such a tick gave.

## Each place has its own

A shared thing is of the place it is in: the open world's boss is not the one of a room, though the game asks for both with the same id. When a player goes into a room, its committee in the world is told and goes on without it, and the room's thing starts there (or is followed, if it is already kept); back in the world, it is as those who stayed left it. The handle the game has follows its player from place to place, and what the thing gave a moment before is still signed and sent.

## Quiet things

A door nobody opens changes nothing tick after tick. After three such ticks the leader tells its members it is quiet and sends them a tick only every half a lease; players outside get the state once a second. The first action wakes it at once. In a room of six, a door nobody used cost 10 to 12 messages a second instead of 39.

## Sleep and wake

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

## Crowds: two trees

A world boss is followed by hundreds; its leader cannot send to each of them, nor hear each hit. With `crowd`, the state goes down **two trees** and what the players add goes up them.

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

A topic (`world.topic`) uses the same trees with a fixed root, one person (the slides of a talk): its trees stop if the root goes, so a thing that must outlive whoever runs it is a shared thing with `crowd`.

Detail: [What one person sends to hundreds](/guide/open-world#what-one-person-sends-to-hundreds-a-talk-a-commentary), [Followed by a crowd](/guide/open-world#followed-by-a-crowd-a-world-boss).

<Drawing name="trees" />

## What everybody should know, passed on

1. Something changes (a ban, an event). The hub signs the new document, and answers at once a few of the polls waiting; the others learn that there is something newer in their next poll.
2. The first player to hear asks the hub for it, within 5 s, at a random moment.
3. It tells the players it is linked with, in its room or not (its neighbours on the game's mesh too): "I have this one". Whoever has an older one asks for it, checks the hub's signature and tells its own. Room to room, the whole game has it in seconds, with a few requests to the hub.
4. Each player also asks the hub every 10 minutes or so, in case nobody told it.

A liar in the middle can only say nothing: it cannot sign, and what is older than what a player has is not taken.

**The same tick for everybody.** An event or a setting changes the rules, so it starts, changes and ends a minute after the staff says so at the earliest, and each screen turns it on by the tick's time on the shared clock. What a document says of the next minute never changes, so two members of a committee never run a tick by other settings. One cut off for longer runs it by the old ones: its state differs, it asks for the good one, and if it led it is replaced, without a blame (`stale`).

Detail: [Install the hub](/guide/hub), [Economy you can trust](/guide/economy).

## Go on

What a thing gives, and who watches it, is in [Proof-of-Play](/guide/proof-of-play). The class underneath, for a game of its own: [`Committee`](/packages/verified#committee-a-shared-thing-kept-by-a-few). A crowd round one thing, in practice: [Big matches](/guide/big-matches).
