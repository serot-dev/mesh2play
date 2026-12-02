---
description: "Friends, blocking, parties and guilds with the Mesh2Play hub: requests that wait for an offline friend, messages kept 30 days, a party with its own room, a guild with its own chat."
---

# Friends, parties and guilds

Friend requests, blocking, a party with its own chat and room, and a guild with its own chat. The hub keeps them, so they are on every device and wait for a friend who is offline.

<Demo src="/demos/concepts/social.html" code="examples/concepts/social/main.ts" title="Friends, parties and guilds" :height="1380" />

## What it shows

- **Friends** (`requestFriend`, `friends`, `removeFriend`): a request waits as `pending_in` until accepted (asking back accepts) or declined. Only friends can message you or invite you.
- **Blocking** (`blockFriend`): a blocked player sees you exactly as an unknown account (`not_found`), so they cannot tell they were blocked; their messages are left out of yours.
- **A party** (`createParty`, `inviteToParty`, `joinParty`): a leader 👑, up to 4 here, its own chat, and its own `room` to connect in (the 3 steps of the first example) and to queue together for a match (`findMatch(…, { party: true })`).
- **A guild** (`createGuild`, `joinGuild`): a lasting club with a unique name (3–24 letters, digits, spaces) and its own chat. Here the invitation is a private message carrying the guild's id.
- **Messages** (`sendMessage`, `sendPartyMessage`, `sendGuildMessage`, `messages`): kept until read (30 days), 500 characters, 30 a minute; read with a cursor so each arrives once.

## The code

Players met in the room tell each other their account id (in a game: met in the world, a match or a leaderboard; the account id is the friend code). `refresh` reads friends, party, guild and new messages every second and draws them; each button is one call to the hub.

<<< @/../examples/concepts/social/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/social.html`.

## Try it yourself

- Promote Ben to party leader: `hub.promoteInParty(benId)`.
- Queue the party for a match: `hub.findMatch('dungeon:crypt', 4, skill, { party: true })`.
- Open a public channel: `hub.sendChannelMessage('global', text)` and `hub.messages(cursor, ['global'])`.

## In your game

Read [Rooms with friends](/recipes/rooms) (invites to a room, only from friends) and [Matchmaking](/recipes/matchmaking) (parties that queue together, blocks respected). For a chat between players in the same room, the [chat example](/examples/concepts/chat) goes player to player with a filter.
