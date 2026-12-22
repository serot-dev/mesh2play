---
description: "Anchored Mesh, the architecture of Mesh2Play: Verified P2P between players, Proof-of-Play anti-cheat and a minimal anchor hub. The classic problems of P2P, solved."
---
# Anchored Mesh

**Anchored Mesh** is how Mesh2Play is built: a mix of the two classic ways to make an online game, keeping the best of each.

- **Verified P2P** — the players play together, peer to peer, in real time. No game server, so no server bill and no round trip to a data centre. Everything a player does can be checked by the others.
- **Proof-of-Play** — the protocol that makes cheating in that mesh pointless: a small, random **tribunal** of players simulates the same part of the world, they must agree, and they sign **receipts** for what happened (a kill, a drop, a trade).
- **The anchor hub** — classic client-server, cut down to the minimum: it never runs the game, it keeps what must last and be neutral (accounts, progress, the economy and the final verdict on every receipt). PHP on any low-cost web hosting, or Node, Bun, Deno or Cloudflare Workers.

<div class="anchored-mesh">
<svg width="100%" viewBox="0 0 680 470" role="img" aria-labelledby="am-title am-desc" style="max-width:680px;display:block;margin:1.5rem auto">
  <title id="am-title">Anchored Mesh: the architecture of Mesh2Play</title>
  <desc id="am-desc">Above, players play together over Verified P2P: the game, the Proof-of-Play tribunal that signs receipts, and the shared things a committee keeps. Below, the minimal anchor hub keeps accounts, the economy and matchmaking. Receipts and saves go down to the hub; signals and bans come up.</desc>
  <defs><marker id="am-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="var(--vp-c-text-2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
  <rect x="40" y="30" width="600" height="170" rx="20" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="340" y="56" text-anchor="middle" dominant-baseline="central" font-size="16" font-weight="600" fill="var(--vp-c-brand-1)">Verified P2P · the players</text>
  <text x="340" y="78" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Real time, no game server</text>
  <rect x="60" y="100" width="170" height="70" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="145" y="127" text-anchor="middle" dominant-baseline="central" font-size="15" font-weight="600" fill="var(--vp-c-text-1)">The game</text>
  <text x="145" y="149" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Rollback, deterministic</text>
  <rect x="255" y="100" width="170" height="70" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="340" y="127" text-anchor="middle" dominant-baseline="central" font-size="15" font-weight="600" fill="var(--vp-c-text-1)">Proof-of-Play</text>
  <text x="340" y="149" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Tribunal signs receipts</text>
  <rect x="450" y="100" width="170" height="70" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="535" y="127" text-anchor="middle" dominant-baseline="central" font-size="15" font-weight="600" fill="var(--vp-c-text-1)">Shared things</text>
  <text x="535" y="149" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Kept by a committee</text>
  <line x1="200" y1="203" x2="200" y2="255" stroke="var(--vp-c-text-2)" stroke-width="1.5" marker-end="url(#am-arrow)"/>
  <text x="212" y="229" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Receipts and saves</text>
  <line x1="480" y1="255" x2="480" y2="203" stroke="var(--vp-c-text-2)" stroke-width="1.5" marker-end="url(#am-arrow)"/>
  <text x="492" y="229" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Signals and bans</text>
  <rect x="40" y="260" width="600" height="170" rx="20" fill="var(--vp-c-default-soft)" stroke="var(--vp-c-text-3)" stroke-width="1"/>
  <text x="340" y="286" text-anchor="middle" dominant-baseline="central" font-size="16" font-weight="600" fill="var(--vp-c-text-1)">Anchor hub · the anchor</text>
  <text x="340" y="308" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Minimal client-server, PHP or Node</text>
  <rect x="60" y="330" width="170" height="70" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1"/>
  <text x="145" y="357" text-anchor="middle" dominant-baseline="central" font-size="15" font-weight="600" fill="var(--vp-c-text-1)">Accounts</text>
  <text x="145" y="379" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Progress that lasts</text>
  <rect x="255" y="330" width="170" height="70" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1"/>
  <text x="340" y="357" text-anchor="middle" dominant-baseline="central" font-size="15" font-weight="600" fill="var(--vp-c-text-1)">Economy</text>
  <text x="340" y="379" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Final verdicts</text>
  <rect x="450" y="330" width="170" height="70" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1"/>
  <text x="535" y="357" text-anchor="middle" dominant-baseline="central" font-size="15" font-weight="600" fill="var(--vp-c-text-1)">Matchmaking</text>
  <text x="535" y="379" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Find players, ban</text>
</svg>
</div>

The heavy, fast part (the game itself) runs on the players' devices; the small, slow part that has to be trusted (who owns what) runs on the anchor. That is why an online game costs what a website costs, and why a cheater gains nothing.

## The classic problems of P2P, solved

| Problem with classic P2P | How Anchored Mesh solves it | Read more |
|---|---|---|
| **Cheating**: the host, or any client, can change the result | Deterministic simulation and signed inputs; with **Proof-of-Play**, a random tribunal must agree and sign every receipt, and the anchor checks them before anything counts | [Mesh mode & Proof-of-Play](/guide/mesh-mode), [Security](/guide/security) |
| **The host leaves** and the game ends for everyone | There is no host: each player runs its own things, and what they share is kept by a committee whose next member takes over from the last confirmed tick (0.5–1 s in the raid example) | [The player mesh](/guide/mesh-network) |
| **Lost progress**: nothing survives the match | Accounts, saves, inventories and the economy live on the anchor hub | [The hub](/guide/hub) |
| **Finding players** needs a server anyway | The anchor matches players and introduces them; the game itself never goes through it | [Matchmaking](/recipes/matchmaking) |
| **NAT and firewalls** block direct connections | STUN (free public servers, handed out by the hub); other players as carriers ([Weave](/guide/weave)); a TURN relay as the last option | [STUN and TURN](/guide/hub#connecting-players-over-the-internet-stun-and-turn) |
| **Everyone sees your IP** | Only signed-in players of your own room learn it, and attacking it achieves little: a committee's next member takes over and the anchor finds the attacker. To hide it completely, `privacy: 'relay'` | [Players' IP addresses](/guide/security#players-ip-addresses-at-no-cost) |
| **Lag and desyncs** | Rollback netcode with prediction, tested at 80% packet loss with no desync; desyncs detected and repaired | [Online as easy as local](/recipes/netplay) |
| **It does not scale** past a handful of players | Each player runs only its own things and links with those near it; what everyone shares is kept by a few and followed through trees | [The open world](/guide/open-world) |

Every system, one by one, with diagrams: [How it works](/guide/how-it-works).

## And without a hub?

Verified P2P also works with no hub at all, for games where nothing has to outlive the match:

- **Works without a hub:** connecting two or more players (by a code they pass by copy/paste, QR or chat), rollback and lockstep netcode, deterministic simulation, sealed randomness nobody can rig, signed messages, desync detection, host migration, and offline play with its own attempt log.
- **Needs the anchor:** finding strangers to play with, accounts and progress that last, an economy and real money, the final anti-cheat verdict and bans, and finding who attacks a player.

In short: without a hub, a match between players is safe (nobody can change the shared game unnoticed), but nothing is kept once it ends, because no neutral party holds it. Adding the anchor later needs no change to the game code. See [Games without a server](/recipes/serverless).
