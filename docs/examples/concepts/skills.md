---
description: "Active and passive skills with SkillBook and a stun with EffectBook, in a small duel both players run: mana, cooldowns and control effects checked on every cast."
---

# Skills and effects, checked by both players

A small duel with a fireball, a stun, a heal and a passive that adds health. The fight is a shared thing: both players run it 20 times a second with the same rules, so the buttons are only a hint.

<Demo src="/demos/concepts/skills.html" code="examples/concepts/skills/main.ts" title="Skills and effects, checked by both players" :height="520" />

## What it shows

- **`SkillBook`**: skills as data with cost and cooldown; `learn`, and `cast`, which checks everything and starts the cooldown.
- **A passive** (`toughness`, +20% health) read with `passives` and `applyModifiers`.
- **`EffectBook`**: a stun that `prevents` acting for 2 seconds, updated every tick.
- **The rules check, the buttons only help**: the cheat button asks for five fireballs at once and four are refused by the cooldown, on both sides.
- **Knowing how it went** (`attempt`): `confirmed`, or `conflict` when the rules refused it (`ctx.refuse`). Why not is asked of the same rules, on this screen's copy.

## The code

`effects` and `skills` are the rules, and `cast` applies them. `duel` is the shared thing: its `step` runs what each player asked for, then the effects and the mana. The rest sends casts and draws the state.

<<< @/../examples/concepts/skills/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/skills.html`.

## Try it yourself

- Make the stun last longer (`duration: 100`) or the fireball cost more (`cost: 25`).
- Add a skill: `shield`, an effect with `modifiers: [{ stat: 'defence', bp: 5000 }]`.
- Give the heal a global cooldown (`globalCooldown: 20`): nothing can be cast for a second after it.

## In your game

The same rules work in a boss fight kept by a few of its players, or in a match with rollback. See [Items, effects, crafting, quests and PvP](/recipes/gameplay#active-and-passive-skills) and [Mounts, pets and skills](/recipes/companions#skills).
