---
description: "Chat with Mesh2Play: the room, those near, whispers, messages to friends and to a guild, with cleaning, flood limits and blocks."
---
# Chat

Text chat between the players you are connected to: the room, the party, the players around you. Lines go player to player, with no server, and each player's screen protects itself.

```ts
import { Chat } from '@mesh2play/weave';

const chat = new Chat({
  links,                                         // the same PeerLinks as the game
  blocked: (key) => blockedKeys.has(key),        // e.g. from game.hub.friends()
  filter: (text) => (isAbusive(text) ? null : cleanBadWords(text)), // your game's rules
});
chat.onLine((l) => ui.addLine(nameOf(l.from), l.channel, l.text));

chat.say('party', 'pull in 3');    // everyone connected, on a channel you name
chat.whisper(friendKey, 'brb');    // one player only
chat.mute(annoyingKey);            // stop showing someone
```

Every line that reaches `onLine` has passed these checks on your screen:

| Check | Default |
|---|---|
| Sender | stamped by the connection, never taken from the message |
| Length | 1–280 characters (`maxLength`), trimmed |
| Control and direction characters | replaced by spaces: nobody fakes a second line ("SYSTEM: you won…") or reverses text |
| Flood | a burst of 5, then 20 lines per minute per sender (`perMinute`) |
| Whispers | only a line sent to you alone counts as a whisper |
| Mutes, blocks, your filter | dropped |

Channels are just names: `'say'`, `'party'`, `'trade'`, `'guild'`. Who is connected decides who hears it: in the open world each player links with the players around it, so `say` is local chat.

<Drawing name="chat" />

## Which chat for which game

Pick the ones your game needs; each is a few lines.

| Chat | How | Reaches |
|---|---|---|
| Local / say | `chat.say('say', …)` over the links to the players around you | whoever is connected (in the open world: the players near you) |
| Party (group) | `chat.say('party', …)` in the party's room, or `sendPartyMessage` | the party, even members not connected to you |
| Guild (clan) | `sendGuildMessage` | every member, online now or later |
| Global, trade, looking for group | `sendChannelMessage('global', …)` | everyone who reads that channel (`messages(cursor, ['global'])`) |
| Whisper | `chat.whisper(key, …)`, or `sendMessage(friendId, …)` if they are offline | one player |

The hub's public channels are a hub option: `chatChannels: ['global', 'trade', 'lfg']` (Node) or `'chat_channels' => […]` (PHP); `['global']` by default, `[]` for none. Hub messages are read by polling (`messages`, every few seconds while the chat is open), so a small hosting holds them: one request per open chat window every few seconds.

## Messages that wait: to friends and to your guild

For a friend who is offline, or your guild anywhere in the world, the hub keeps the message until it is read:

```ts
await game.hub!.sendMessage(friendId, 'gg, rematch tomorrow?');
await game.hub!.sendGuildMessage('raid at 21:00');

let cursor = 0;                                   // keep it between polls (e.g. every 30 s, or on login)
const { messages, cursor: next } = await game.hub!.messages(cursor);
for (const m of messages) ui.addLine(nameOf(m.from), m.guild ? 'guild' : 'whisper', m.text);
cursor = next;
```

The rules, the same in both hubs: only to friends (anyone else answers `not_found`, so nobody spams strangers) or to your own guild; 1–500 characters, with the same cleaning as `Chat`; 30 per minute per sender; each box keeps its newest 200 messages for 30 days. A block ends the friendship, so it also stops the messages. They are part of the player's data export and erased with the account.

## Keeping chat light: `ChatInbox`

Chat never touches in-game latency: the game runs peer to peer, and chat is a few small HTTP requests to the hub on the side. What chat can do is load the hub, if every player reads the messages every few seconds. `ChatInbox` reads only when there is news:

```ts
import { ChatInbox, HubSignaler } from '@mesh2play/weave';

const signaler = new HubSignaler({ hub: game.hub!, room, peer: me, mailHints: true });
const inbox = new ChatInbox({ hub: game.hub!, signaler, channels: ['global'], onMessages: (ms) => ui.add(ms) });

ui.onOpenChat(() => inbox.open());     // reads now, then every 3 s, slowing to 30 s when quiet
ui.onCloseChat(() => inbox.close());   // closed: no requests at all
ui.onSend(() => inbox.activity());     // someone is talking: back to every 3 s
```

- **Closed:** zero requests of its own. The poll the game already does for signalling carries `mail`, the id of the newest message for this player, its guild or its party. When it grows, the inbox fetches the private lines once (a whisper still pops up).
- **Open:** it polls with backoff, 3 s while people talk, doubling up to 30 s when the channel is quiet. Public channels are only read while it is open.
- Turn `mailHints` on in the signaler of the room the player stays in, not in every one: it costs the PHP hub one small query per poll. Edge hubs never send `mail`.

| Chat state | Extra hub requests per player per minute |
|---|---|
| Closed | 0 (only a fetch when a private message arrives) |
| Open, busy channel | 20 |
| Open, quiet channel | 2 |

## What is yours to build

The chat window, names and colours, the word filter, and moderation (a "report" button can send the line to your own endpoint with [`extraRoutes`](/guide/hub-settings#options-in-both-hubs)).

## Try it

<Demo src="/demos/concepts/chat.html" title="Chat, with somebody flooding it" code="examples/concepts/chat/main.ts" />

And friends, invitations and blocks:

<Demo src="/demos/concepts/social.html" title="Friends and blocks" code="examples/concepts/social/main.ts" />

## If something fails, and what next

- `not_found` when writing to somebody: you are not friends, or one of the two blocked the other.
- Next: [voice](/guide/voice), [moderation](/guide/operations#moderation).
