---
description: "Find out what is wrong with a Mesh2Play app: the hub does not answer, nobody sees anybody, it jumps, it desyncs, it gives nothing, the hub refuses."
---
# When something fails

**Look in this order: the hub, the link, the rules.** Most faults are found in the first two, in a minute.

<Drawing name="trouble" />

1. Open `https://your-hub/v1/health`. It must answer `{"ok":true,…}`.
2. Open the browser's console. The library says there what is wrong and where, in a sentence.
3. In the game, look at `world.net()`: how each person is linked, and the round trip.

## The hub does not answer

| What you see | Why | What to do |
|---|---|---|
| `/v1/health` gives a 404 | The document root is not `public/`, or the server ignores `.htaccess` | Point it at `hub-php/public`, or use the [nginx settings](/guide/hub#install-it-on-php-hosting) |
| `/v1/health` gives a 500 | A PHP extension is missing, or the database refuses the user | The error log of your hosting says which; the [requirements](/guide/hub#install-it-on-php-hosting) list the extensions |
| `Already installed`, and it was not you | Somebody found `install.php` first | Delete `config.php`, install again and delete `install.php` |
| The browser says CORS, and `/v1/health` works | Your page's address is not allowed | Add it to `allowedOrigins` (`allowed_origins`), with `https://` and no `/` at the end |
| Works at home, not on the published page | The page is `https` and the hub `http` | Give the hub a certificate: browsers block the mix |

## Nobody sees anybody

| What you see | Why | What to do |
|---|---|---|
| They are in different rooms | Another `app.id`, another `version` or another `world` | They must be the same for both |
| In the open world, nobody appears | The kind has no `position`, or `joinWorld` no `sight` | Give both, in the same units |
| Two windows of one browser work, two devices do not | Each on a different network, with no STUN | Look at `GET /v1/ice`: the list must not be empty ([STUN and TURN](/guide/turn)) |
| All work but one | Their network blocks UDP (an office, a school) | Room messages still reach them. To play live they need a [TURN on port 443](/guide/turn) |
| `device_limit` or `tab_limit` | The account is open in too many places | Close one, or raise `maxDevices` or `maxTabsPerDevice` |
| `room_full` | Every seat is taken | [Room types and limits](/guide/rooms#what-the-hub-guarantees) |
| It takes one or two seconds to see each other | A PHP hub has no long-poll: the first link waits for a poll | It is normal; the next links go through those already linked |

## It moves in jumps

| What you see | Why | What to do |
|---|---|---|
| Your own character waits | It is a `shared` thing | Make it [`own`](/guide/things#own-things-one-owner): it moves at once |
| The others jump | Their link is bad, or goes through a TURN far away | `world.net()` says which way it goes and its round trip |
| Everything stops when the tab is hidden | Browsers slow down hidden pages | It is normal: the others go on, and yours comes back where they saw it |
| What everybody shares moves in steps | You draw one state per tick | Smooth it between ticks: [Hiding latency](/guide/latency#entity-interpolation-showing-the-other-players) |

## Each screen shows something else

| What you see | Why | What to do |
|---|---|---|
| `state.… is NaN`, or `Cannot assign to read only property` | A rule divides by zero, or changes the state it was given | Return a new state: [Determinism](/guide/determinism#the-state-is-plain-and-nobody-changes-it) |
| `onDesync` fires, or a leader is replaced again and again | A rule uses `Math.random`, the date or `Math.sin` | `ctx.random()`, the tick and [`dmath`](/guide/determinism#the-same-digits-in-every-browser) |
| Only happens between an old page and a new one | They run different rules | Raise `app.version` with every change of the rules |

## What is won does not arrive

| What you see | Why | What to do |
|---|---|---|
| Nothing in the ledger, and a warning in the console | `committeeValuePerHour` is `0`, or the player reached it | [Who may sign, and how much](/guide/proof-of-play#who-may-sign-and-how-much) |
| It only fails when playing alone | What it gives needs two people at least | Use [sealed loot](/guide/offline#sealed-loot-no-rerolls) for those alone |
| It arrives, and cannot be traded yet | It is held for a minute | `committeeHoldSeconds` |
| `provisional` is `true` | Fewer people than `importance` asks for | Wait for more, or lower `importance` |

## The hub refuses

Every refusal is a `HubError` with a `code`. The usual ones: `unauthorized` (sign in again), `rate_limited` (too many requests; `retryAfter` says how long), `conflict` (somebody wrote first: read again), `insufficient`, `not_found`. [All of them, with their reason](/packages/hub-api#errors).

## The microphone, the camera, the install button

Browsers give them only to pages on `https`, or on `localhost`. To try with a phone, publish the page or use a tunnel with a certificate.

## Still stuck

Open an [issue](https://github.com/serot-dev/mesh2play/issues) with the version, the browser, what the console says and what `world.net()` gives. Leave out tokens, keys and addresses. If it is a security fault, not an issue: write as [SECURITY.md](https://github.com/serot-dev/mesh2play/blob/main/SECURITY.md) says.
