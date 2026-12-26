// Mesh2Play — developed by Serot.Dev — MIT License
// Skills and status effects in a duel that both players run: mana, cooldowns, a stun that stops the
// other one acting, a passive that adds health. The fight is a shared thing: a player only asks to
// cast, and the same rules run on both sides, so casting faster than the cooldown, without mana or
// while stunned does nothing, whatever its screen allows.
import { EffectBook, SkillBook, applyModifiers, createSkillState, type ActiveEffect, type SkillState } from '@mesh2play/game';
import { shared } from 'mesh2play';
import { playground, type Player } from '../kit';

type Fighter = { hp: number; maxHp: number; mana: number; skills: SkillState; effects: ActiveEffect[] };
/** The two of them, by player. */
type Duel = Record<string, Fighter>;
type Ctx = { me: Fighter; foe: Fighter; tick: number };

// Ticks of 50 ms: 20 are a second.
const effects = new EffectBook<Fighter>().define({ id: 'stun', duration: 40, tags: ['cc'], prevents: ['act'] }); // 2 s
const skills = new SkillBook<Ctx>()
  .define({ id: 'fireball', cost: 10, cooldown: 30, cast: ({ foe }) => void (foe.hp -= 12) })
  .define({ id: 'stun', cost: 20, cooldown: 120, cast: ({ foe, tick }) => void effects.apply(foe.effects, 'stun', tick) })
  .define({ id: 'heal', cost: 15, cooldown: 80, cast: ({ me }) => void (me.hp = Math.min(me.maxHp, me.hp + 20)) })
  .define({ id: 'toughness', passive: [{ stat: 'hp', bp: 2000 }] }); // +20% health while known
const ACTIVE = ['fireball', 'stun', 'heal'] as const;
type Skill = (typeof ACTIVE)[number];

function newFighter(): Fighter {
  const known = createSkillState();
  for (const id of [...ACTIVE, 'toughness']) skills.learn(known, {}, id);
  const maxHp = applyModifiers({ hp: 100 }, skills.passives(known)).hp!; // 100 + 20%
  return { hp: maxHp, maxHp, mana: 50, skills: known, effects: [] };
}

/** Casts a skill if it may be cast: null, or why not. */
function cast(d: Duel, by: string, skill: string, tick: number): string | null {
  const me = d[by], foe = Object.entries(d).find(([id]) => id !== by)?.[1];
  if (!me || !foe || !ACTIVE.includes(skill as Skill)) return 'nobody';
  if (effects.prevents(me.effects, 'act')) return 'stunned';
  const error = skills.cast(me.skills, { resource: me.mana }, skill, { me, foe, tick }, tick);
  if (!error) me.mana -= skills.get(skill).cost ?? 0; // paying is up to the game
  return error;
}

const duel = shared<Duel, string>({
  tickMs: 50,
  spawn: () => ({}),
  step: (was, actions, _near, ctx) => {
    const d = structuredClone(was); // (a new state each tick, never the one before changed)
    for (const a of actions) {
      if (a.name === 'enter' && !d[a.by] && Object.keys(d).length < 2) d[a.by] = newFighter();
      if (a.name === 'cast' && cast(d, a.by, a.data, ctx.tick)) ctx.refuse(a);
    }
    for (const f of Object.values(d)) {
      effects.update(f.effects, ctx.tick, f);
      if (ctx.tick % 10 === 0) f.mana = Math.min(50, f.mana + 2);
    }
    if (Object.values(d).some((f) => f.hp <= 0)) for (const id of Object.keys(d)) d[id] = newFighter(); // next round
    return d;
  },
});

const NAMES: Record<Skill, [string, string]> = {
  fireball: ['🔥 Fireball', '🔥 Bola de fuego'],
  stun: ['💫 Stun', '💫 Aturdir'],
  heal: ['💚 Heal', '💚 Curar'],
};
const WHY: Record<string, [string, string]> = {
  cooldown: ['still recharging', 'aún se está recargando'],
  no_resource: ['not enough mana', 'no hay maná suficiente'],
  stunned: ['you are stunned', 'estás aturdido'],
  nobody: ['there is nobody to fight yet', 'aún no hay con quién luchar'],
};

playground(async (p: Player) => {
  p.view.innerHTML = `<div class="bars"></div><div class="skills" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px"></div>
    <button class="spam" style="margin-top:6px">${p.t('Cheat: 5 fireballs at once', 'Trampa: 5 bolas de fuego a la vez')}</button>`;
  for (const id of ACTIVE) p.view.querySelector('.skills')!.insertAdjacentHTML('beforeend', `<button data-s="${id}"></button>`);

  const world = await p.world({ things: { duel }, room: { quick: { type: 'default', mode: p.room } } });
  const fight = world.shared<Duel, string>('duel');
  fight.act('enter', '');

  const ask = async (skill: Skill) => {
    const name = p.t(...NAMES[skill]);
    // Shown at once; `outcome` says how it went once both have run it.
    const { outcome } = fight.attempt('cast', skill);
    if ((await outcome) === 'confirmed') return p.log(name);
    // Why not: the same rules, on a copy of what this screen sees.
    const why = cast(structuredClone(fight.state), p.me, skill, fight.tick) ?? 'cooldown';
    p.log(`${name}: ${p.t('refused', 'rechazado')}, ${p.t(...(WHY[why] ?? [why, why]))}`);
  };
  p.view.querySelector('.skills')!.addEventListener('click', (e) => {
    const id = (e.target as HTMLElement).dataset.s as Skill | undefined;
    if (id) void ask(id);
  });
  p.view.querySelector('.spam')!.addEventListener('click', () => {
    for (let i = 0; i < 5; i++) void ask('fireball'); // buttons are a hint; the rules are the rules
  });

  fight.onState((d, tick) => {
    const bar = (v: number, max: number, c: string) =>
      `<div style="height:8px;background:#1a2130;border-radius:4px"><div style="width:${Math.max(0, (v / max) * 100)}%;height:100%;background:${c};border-radius:4px"></div></div>`;
    p.view.querySelector('.bars')!.innerHTML = Object.entries(d)
      .map(([id, f]) => {
        const look = id === p.me ? p : p.who(id);
        return `<div style="margin-bottom:8px"><b style="color:${look.color}">${look.name}</b> ${effects.prevents(f.effects, 'act') ? '💫' : ''} <small>${Math.max(0, f.hp)}/${f.maxHp} · ${p.t('mana', 'maná')} ${f.mana}</small>${bar(f.hp, f.maxHp, '#e05a5a')}${bar(f.mana, 50, '#5a8ee0')}</div>`;
      })
      .join('');
    const mine = d[p.me];
    for (const b of p.view.querySelectorAll<HTMLButtonElement>('[data-s]')) {
      const left = Math.max(0, (mine?.skills.readyAt[b.dataset.s!] ?? 0) - tick);
      b.textContent = `${p.t(...NAMES[b.dataset.s as Skill])}${left > 0 ? ` (${(left / 20).toFixed(1)} s)` : ''}`;
      b.disabled = !mine || Object.keys(d).length < 2 || left > 0 || effects.prevents(mine.effects, 'act'); // only a hint: the rules check it again
    }
  });
});
