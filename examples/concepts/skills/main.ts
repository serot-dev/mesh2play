// Mesh2Play — developed by Serot.Dev — MIT License
// Skills and status effects in a duel, decided by an authority. The host runs the fight 20 times a
// second: mana, cooldowns, a stun that stops the other player acting, a passive that adds health.
// Players only ask to cast; the host checks every request with `SkillBook` and `EffectBook`, so
// casting faster than the cooldown, without mana or while stunned is simply refused.
import {
  EffectBook,
  SkillBook,
  applyModifiers,
  createSkillState,
  type ActiveEffect,
  type SkillState,
} from '@mesh2play/rules';
import { playground, type Player } from '../kit';

const TICK = 50; // ms: 20 ticks a second
type Fighter = { hp: number; maxHp: number; mana: number; skills: SkillState; effects: ActiveEffect[] };
type Ctx = { me: Fighter; foe: Fighter; tick: number };

const effects = new EffectBook<Fighter>().define({
  id: 'stun',
  duration: 40,
  tags: ['cc'],
  prevents: ['act'],
}); // 2 s
const skills = new SkillBook<Ctx>()
  .define({ id: 'fireball', cost: 10, cooldown: 30, cast: ({ foe }) => void (foe.hp -= 12) })
  .define({
    id: 'stun',
    cost: 20,
    cooldown: 120,
    cast: ({ foe, tick }) => void effects.apply(foe.effects, 'stun', tick),
  })
  .define({
    id: 'heal',
    cost: 15,
    cooldown: 80,
    cast: ({ me }) => void (me.hp = Math.min(me.maxHp, me.hp + 20)),
  })
  .define({ id: 'toughness', passive: [{ stat: 'hp', bp: 2000 }] }); // +20% health while known

const ACTIVE = ['fireball', 'stun', 'heal'] as const;
const NAMES: Record<string, [string, string]> = {
  fireball: ['🔥 Fireball', '🔥 Bola de fuego'],
  stun: ['💫 Stun', '💫 Aturdir'],
  heal: ['💚 Heal', '💚 Curar'],
};
type Intent = { t: 'cast'; skill: (typeof ACTIVE)[number] };
const isIntent = (m: unknown): m is Intent =>
  (m as Intent)?.t === 'cast' && ACTIVE.includes((m as Intent).skill);
type View = {
  id: string;
  hp: number;
  maxHp: number;
  mana: number;
  stunned: boolean;
  ready: Record<string, number>;
};
type State = { t: 'state'; tick: number; fighters: View[] };
type Result = { t: 'result'; skill: Intent['skill']; error: string | null };
const WHY: Record<string, [string, string]> = {
  cooldown: ['still recharging', 'aún se está recargando'],
  no_resource: ['not enough mana', 'no hay maná suficiente'],
  stunned: ['you are stunned', 'estás aturdido'],
};

function newFighter(): Fighter {
  const known = createSkillState();
  for (const id of [...ACTIVE, 'toughness']) skills.learn(known, {}, id);
  const maxHp = applyModifiers({ hp: 100 }, skills.passives(known)).hp!; // 100 + 20%
  return { hp: maxHp, maxHp, mana: 50, skills: known, effects: [] };
}

playground(async (p: Player) => {
  const links = await p.join(); // the 3 connection steps of the first example
  while (links.open.length === 0) await new Promise((r) => setTimeout(r, 200));
  const other = links.open[0]!;
  const host = [p.me, other].sort()[0]!; // everyone agrees: the lowest id is the host
  p.view.innerHTML = `<div class="bars"></div><div class="skills" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px"></div>
    <button class="spam" style="margin-top:6px">${p.t('Cheat: 5 fireballs at once', 'Trampa: 5 bolas de fuego a la vez')}</button>`;
  for (const id of ACTIVE)
    p.view.querySelector('.skills')!.insertAdjacentHTML('beforeend', `<button data-s="${id}"></button>`);

  const show = (s: State) => {
    p.view.querySelector('.bars')!.innerHTML = s.fighters
      .map((f) => {
        const look = f.id === p.me ? { name: p.name, color: p.color } : p.who(f.id);
        const bar = (v: number, max: number, c: string) =>
          `<div style="height:8px;background:#1a2130;border-radius:4px"><div style="width:${Math.max(0, (v / max) * 100)}%;height:100%;background:${c};border-radius:4px"></div></div>`;
        return `<div style="margin-bottom:8px"><b style="color:${look.color}">${look.name}</b> ${f.stunned ? '💫' : ''} <small>${Math.max(0, f.hp)}/${f.maxHp} · ${p.t('mana', 'maná')} ${f.mana}</small>${bar(f.hp, f.maxHp, '#e05a5a')}${bar(f.mana, 50, '#5a8ee0')}</div>`;
      })
      .join('');
    const mine = s.fighters.find((f) => f.id === p.me)!;
    for (const b of p.view.querySelectorAll<HTMLButtonElement>('[data-s]')) {
      const left = mine.ready[b.dataset.s!] ?? 0;
      b.textContent = `${p.t(...NAMES[b.dataset.s!]!)}${left > 0 ? ` (${(left / 20).toFixed(1)} s)` : ''}`;
      b.disabled = left > 0 || mine.stunned; // only a hint: the host checks it again
    }
  };
  // On the host, `decide` checks and applies a cast (set below); elsewhere a cast is sent to the host.
  let decide: (from: string, i: Intent) => void = () => {};
  const say = (r: Result) => {
    const skill = p.t(...NAMES[r.skill]!);
    p.log(
      r.error
        ? `${skill}: ${p.t('refused', 'rechazado')}, ${p.t(...(WHY[r.error] ?? [r.error, r.error]))}`
        : skill,
    );
  };
  const ask = (skill: Intent['skill']) =>
    host === p.me
      ? decide(p.me, { t: 'cast', skill })
      : links.send(host, { t: 'cast', skill } satisfies Intent);
  p.view.querySelector('.skills')!.addEventListener('click', (e) => {
    const id = (e.target as HTMLElement).dataset.s as Intent['skill'] | undefined;
    if (id) ask(id);
  });
  p.view.querySelector('.spam')!.addEventListener('click', () => {
    for (let i = 0; i < 5; i++) ask('fireball'); // buttons are a hint; the host is the rule
  });

  // ---- Only the host runs this part: the fight itself. ----
  if (host === p.me) {
    let tick = 0;
    const fighters = new Map([
      [p.me, newFighter()],
      [other, newFighter()],
    ]);
    // The answer is data ({ skill, error }); each screen words it in its own language.
    const answer = (to: string, r: Result) => (to === p.me ? say(r) : links.send(to, r));
    decide = (from, i) => {
      const me = fighters.get(from)!;
      const foe = fighters.get(from === p.me ? other : p.me)!;
      if (effects.prevents(me.effects, 'act'))
        return answer(from, { t: 'result', skill: i.skill, error: 'stunned' });
      const error = skills.cast(me.skills, { resource: me.mana }, i.skill, { me, foe, tick }, tick);
      if (!error) me.mana -= skills.get(i.skill).cost ?? 0; // paying is up to the game
      answer(from, { t: 'result', skill: i.skill, error });
    };
    links.onMessage((from, m) => {
      if (from === other && isIntent(m)) decide(from, m); // anything else is ignored
    });
    setInterval(() => {
      tick++;
      for (const f of fighters.values()) {
        effects.update(f.effects, tick, f);
        if (tick % 10 === 0) f.mana = Math.min(50, f.mana + 2);
      }
      if ([...fighters.values()].some((f) => f.hp <= 0))
        for (const [id] of fighters) fighters.set(id, newFighter()); // next round
      const state: State = {
        t: 'state',
        tick,
        fighters: [...fighters].map(([id, f]) => ({
          id,
          hp: f.hp,
          maxHp: f.maxHp,
          mana: f.mana,
          stunned: effects.prevents(f.effects, 'act'),
          ready: Object.fromEntries(ACTIVE.map((s) => [s, Math.max(0, (f.skills.readyAt[s] ?? 0) - tick)])),
        })),
      };
      show(state);
      links.send(other, state, { reliable: false }); // a lost update is replaced by the next one
    }, TICK);
  } else {
    links.onMessage((from, m) => {
      if (from !== host) return;
      const v = m as State | Result;
      if (v?.t === 'state' && Array.isArray(v.fighters)) show(v);
      if (v?.t === 'result' && ACTIVE.includes(v.skill)) say(v);
    });
  }
  p.log(
    host === p.me
      ? p.t('I am the host: I run the fight', 'soy el host: llevo el combate')
      : p.t('the other player is the host', 'el otro jugador es el host'),
  );
});
