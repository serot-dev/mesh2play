---
description: "Active and passive skills with SkillBook and a stun with EffectBook, in a small duel where the host checks mana, cooldowns and control effects on every cast."
---

# Skills and effects, checked by an authority

A small duel with a fireball, a stun, a heal and a passive that adds health. The host runs the fight 20 times a second and checks every cast, so the buttons are only a hint.

<Demo src="/demos/concepts/skills.html" code="examples/concepts/skills/main.ts" title="Skills and effects, checked by an authority" :height="520" />

## What it shows

- **`SkillBook`**: skills as data with cost and cooldown; `learn`, and `cast`, which checks everything and starts the cooldown.
- **A passive** (`toughness`, +20% health) read with `passives` and `applyModifiers`.
- **`EffectBook`**: a stun that `prevents` acting for 2 seconds, updated every tick.
- **The authority checks, the buttons only help**: the cheat button sends five fireballs at once and four are refused by the cooldown.
- **State and answers as data**: the host sends the fight 20 times a second (`reliable: false`) and each answer as `{ skill, error }`.

## The code

`effects` and `skills` are the rules. `newFighter` learns the skills and applies the passive. On the host, `decide` checks a request (stunned? `skills.cast` says why not) and the 20 Hz loop updates effects and mana and sends the state; the other player only sends `cast` requests and draws.

<<< @/../examples/concepts/skills/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/skills.html`.

## Try it yourself

- Make the stun last longer (`duration: 100`) or the fireball cost more (`cost: 25`).
- Add a skill: `shield`, an effect with `modifiers: [{ stat: 'defence', bp: 5000 }]`.
- Give the heal a global cooldown (`globalCooldown: 20`): nothing can be cast for a second after it.

## In your game

The same checks run on a tribunal in a shared world, or on every screen with rollback (the skills are deterministic). See [Items, effects, crafting, quests and PvP](/recipes/gameplay#active-and-passive-skills) and [Mounts, pets and skills](/recipes/companions#skills).
