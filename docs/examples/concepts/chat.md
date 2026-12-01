---
description: "Peer-to-peer text chat with Mesh2Play's Chat: real sender, length and flood limits, hidden characters removed, your word filter and mutes."
---

# Chat between players

Text chat between the players you are connected to, without a chat server. Each screen protects itself: it checks every line it receives before showing it.

<Demo src="/demos/concepts/chat.html" code="examples/concepts/chat/main.ts" title="Chat between players" :height="500" />

## What it shows

- **`Chat`** over the same links as the game: `say` to everyone on a channel, `whisper` to one player.
- **Checks on the receiving screen**: the sender comes from the connection (it cannot be faked), 1 to 280 characters, flood limits, control and direction characters removed.
- **Your filter**: here a tiny word list; return `null` from `filter` to drop the line.
- **Automatic moderation**: each line with a bad word is a strike for its sender; at three, the screen mutes them for a minute and sends them a notice (`chat-muted`), so they know why nobody answers.
- **Mute by hand**: stop showing someone, on your screen only. It is silent on purpose, as in most games: telling someone they were muted invites them to harass the player from another account.
- **Showing text safely**: lines are added as text, never as HTML.

## The code

`p.join()` connects (see the [first example](/examples/concepts/move)); `new Chat({ links, filter })` does the rest. `filter` also counts the strikes and calls `autoMute`. `chat.onLine` gives the lines that passed every check; `chat.say` returns `false` when a line is not sent (too long, too fast, nobody connected).

<<< @/../examples/concepts/chat/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/chat.html`.

## Try it yourself

- Send seven lines very fast: after a burst of five, the rest are refused (`say` returns `false`).
- Make `filter` return `null` for lines with a link (`/https?:/`).
- Add a second channel (`'party'`) and show it in another colour.

## In your game

Read [Chat](/recipes/chat) for the other kinds: party, guild, global channels and messages to friends who are offline, kept by the hub.
