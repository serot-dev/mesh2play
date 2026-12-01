// Mesh2Play — developed by Serot.Dev — MIT License
// Crafting with an authority. One player's device is the host: it keeps every bag and decides.
// The others only send what they want to do ("craft a sword"); the host checks it with the
// same `craft` rules, applies it and sends back the result. A player who edits their own screen
// changes nothing: the next update from the host puts the truth back.
import { Rng } from '@mesh2play/core';
import {
  Inventory,
  counterUid,
  craft,
  craftable,
  createInventory,
  createItemRegistry,
  type CraftRecipe,
} from '@mesh2play/rules';
import { playground, type Player } from '../kit';

const items = createItemRegistry().load({
  iron: { type: 'material', stack: 99 },
  wood: { type: 'material', stack: 99 },
  rune: { type: 'material', stack: 99 },
  hammer: { type: 'tool' },
  iron_sword: { type: 'weapon', stack: 10 },
  fire_sword: { type: 'weapon', stack: 10 },
});
const RECIPES: Record<string, CraftRecipe> = {
  iron_sword: { needs: { iron: 3, wood: 1 }, gives: { iron_sword: 1 }, tools: ['hammer'] },
  fire_sword: { needs: { iron_sword: 1, rune: 1 }, gives: { fire_sword: 1 }, chanceBp: 7000 }, // 70%
};
const ICON: Record<string, string> = {
  iron: '🪨',
  wood: '🪵',
  rune: '🔮',
  hammer: '🔨',
  iron_sword: '🗡️',
  fire_sword: '🔥',
};

// What a player may ask for. Anything else is ignored by the host.
type Material = 'iron' | 'wood' | 'rune';
// `sync`: "send me my bag". A message that arrives before the other side listens is lost, so a
// screen asks once it listens, and again every second until the answer comes.
type Intent = { t: 'sync' } | { t: 'gather'; what: Material } | { t: 'craft'; recipe: string };
const isIntent = (m: unknown): m is Intent => {
  const v = m as Intent;
  return (
    v?.t === 'sync' ||
    (v?.t === 'gather' && ['iron', 'wood', 'rune'].includes(v.what)) ||
    (v?.t === 'craft' && typeof v.recipe === 'string' && v.recipe in RECIPES)
  );
};
// The host sends data, not sentences: each screen words the result in its own language.
type Outcome = { recipe: string; error: string | null } | null;
type BagView = { t: 'bag'; items: [string, number][]; canMake: Record<string, number>; outcome: Outcome };
const ERRORS: Record<string, [string, string]> = {
  missing: ['not enough materials', 'faltan materiales'],
  no_tool: ['you need the hammer', 'falta el martillo'],
  failed: [
    'it failed (70% chance) and the materials were used',
    'ha fallado (70% de probabilidad) y se han gastado los materiales',
  ],
  no_room: ['the bag is full', 'la mochila está llena'],
};
const RECIPE_NAME: Record<string, [string, string]> = {
  iron_sword: ['a sword', 'una espada'],
  fire_sword: ['a fire sword', 'una espada de fuego'],
};

playground(async (p: Player) => {
  const links = await p.join(); // the 3 connection steps of the first example
  while (links.open.length === 0) await new Promise((r) => setTimeout(r, 200));
  const host = [p.me, ...links.open].sort()[0]!; // everyone agrees: the lowest id is the host
  const amHost = host === p.me;
  p.log(
    amHost
      ? p.t('I am the host: I keep the bags and decide', 'soy el host: guardo las mochilas y decido')
      : p.t('the other player is the host', 'el otro jugador es el host'),
  );

  p.view.innerHTML = `
    <div class="bag" style="min-height:64px;padding:8px;background:#0b0e14;border-radius:6px;font-size:20px;letter-spacing:2px"></div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">
      <button data-g="iron">+🪨 ${p.t('iron', 'hierro')}</button><button data-g="wood">+🪵 ${p.t('wood', 'madera')}</button><button data-g="rune">+🔮 ${p.t('rune', 'runa')}</button>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">
      <button data-c="iron_sword">🗡️ ${p.t('Sword (3🪨 1🪵, needs 🔨)', 'Espada (3🪨 1🪵, requiere 🔨)')}</button>
      <button data-c="fire_sword">🔥 ${p.t('Fire sword (🗡️ + 🔮, 70%)', 'Espada de fuego (🗡️ + 🔮, 70%)')}</button>
      <button class="cheat">${p.t('Cheat: 99 fire swords on my screen', 'Trampa: 99 espadas de fuego en mi pantalla')}</button>
    </div>`;
  const show = (v: BagView, note = '') => {
    p.view.querySelector('.bag')!.textContent =
      v.items.map(([id, n]) => `${ICON[id] ?? id}×${n}`).join('  ') || '—';
    for (const b of p.view.querySelectorAll<HTMLButtonElement>('[data-c]'))
      b.dataset.n = `×${v.canMake?.[b.dataset.c!] ?? 0}`;
    const o = v.outcome;
    if (o && RECIPE_NAME[o.recipe]) {
      const what = p.t(...RECIPE_NAME[o.recipe]!);
      p.log(
        o.error
          ? `${p.t('could not make', 'no se pudo crear')} ${what}: ${p.t(...(ERRORS[o.error] ?? [o.error, o.error]))}`
          : `${p.t('made', 'creada')} ${what}`,
      );
    }
    if (note) p.log(note);
  };

  // ---- The host: every bag, the rules, a random generator only it uses. ----
  if (amHost) {
    const rng = new Rng(Date.now() >>> 0);
    const bags = new Map<string, Inventory>();
    const bagOf = (id: string) => {
      if (!bags.has(id)) {
        const b = new Inventory(createInventory(20), items, counterUid(`${id.slice(0, 4)}-`));
        b.add('hammer');
        b.add('rune', 2);
        bags.set(id, b);
      }
      return bags.get(id)!;
    };
    const view = (b: Inventory, outcome: Outcome): BagView => ({
      t: 'bag',
      items: b.list().map(({ stack }) => [stack.id, stack.qty]),
      canMake: Object.fromEntries(Object.entries(RECIPES).map(([id, r]) => [id, craftable(b, r)])), // how many each recipe could make now
      outcome,
    });
    const handle = (from: string, intent: Intent): Outcome => {
      const bag = bagOf(from);
      if (intent.t === 'sync') return null;
      if (intent.t === 'gather') {
        bag.add(intent.what); // a full bag just keeps what it has
        return null;
      }
      return { recipe: intent.recipe, error: craft(bag, RECIPES[intent.recipe]!, { rng }) }; // null = made
    };
    const reply = (to: string, outcome: Outcome) => {
      if (to === p.me) show(view(bagOf(to), outcome));
      else links.send(to, view(bagOf(to), outcome));
    };
    links.onMessage((from, m) => {
      if (!isIntent(m)) return; // unknown or malformed: ignored, whatever it claims
      reply(from, handle(from, m));
    });
    p.view.onclick = (e) => {
      const b = (e.target as HTMLElement).dataset;
      if (b.g) reply(p.me, handle(p.me, { t: 'gather', what: b.g as Material }));
      if (b.c) reply(p.me, handle(p.me, { t: 'craft', recipe: b.c }));
    };
    reply(p.me, null); // the others ask with `sync` when they are ready
  } else {
    // ---- Everyone else: send intents, show what the host says. ----
    links.onMessage((from, m) => {
      const v = m as BagView;
      if (from !== host || v?.t !== 'bag' || !Array.isArray(v.items)) return;
      clearInterval(asking);
      show(v);
    });
    p.view.onclick = (e) => {
      const b = (e.target as HTMLElement).dataset;
      if (b.g) links.send(host, { t: 'gather', what: b.g as Material } satisfies Intent);
      if (b.c) links.send(host, { t: 'craft', recipe: b.c } satisfies Intent);
    };
    // Now we listen: ask for our bag, and ask again until it comes (the host may not be listening yet).
    const ask = () => links.send(host, { t: 'sync' } satisfies Intent);
    const asking = setInterval(ask, 1000);
    ask();
  }

  // The cheat only changes this screen. Click anything after it: the host's answer puts the truth back.
  p.view.querySelector('.cheat')!.addEventListener('click', () => {
    show(
      { t: 'bag', items: [['fire_sword', 99]], canMake: {}, outcome: null },
      p.t(
        'my screen says 99… but the host never heard of them',
        'mi pantalla dice 99… pero el host no sabe nada de ellas',
      ),
    );
  });
});
