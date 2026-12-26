// Mesh2Play — developed by Serot.Dev — MIT License
// Crafting with nobody in charge of the others. The workshop is a shared thing: the players here
// keep it together, each running the same `craft` rules on what everyone asks for. A player only
// says what it wants to do; one that edits its own screen changes nothing.
import { Rng } from '@mesh2play/core';
import { Inventory, craft, craftable, createInventory, createItemRegistry, type CraftRecipe, type InventoryData } from '@mesh2play/game';
import { shared, type Action } from 'mesh2play';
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
const MATERIALS = ['iron', 'wood', 'rune'];

/** What each player has, and how its last craft went (`n` counts them). */
type Bag = { bag: InventoryData; last: { n: number; recipe: string; error: string | null } };
type Workshop = Record<string, Bag>;

const workshop = shared<Workshop, string>({
  spawn: () => ({}),
  // One tick: what the players asked for since the last one, in order. Whoever runs it gets the same.
  step: (w, actions, _near, ctx) => {
    for (const a of actions) w = { ...w, [a.by]: run(w[a.by], a, new Rng(Math.floor(ctx.random() * 2 ** 32))) };
    return w;
  },
});

function run(was: Bag | undefined, a: Action<string>, rng: Rng): Bag {
  // (A new state each time, never the one before changed.)
  let n = 0;
  const { bag, last } = was ? structuredClone(was) : { bag: createInventory(20), last: { n: 0, recipe: '', error: null } };
  const mine = new Inventory(bag, items, () => `${a.id}:${n++}`);
  if (!was) {
    mine.add('hammer');
    mine.add('rune', 2);
  }
  if (a.name === 'gather' && MATERIALS.includes(a.data)) mine.add(a.data); // a full bag keeps what it has
  const recipe = a.name === 'craft' && Object.hasOwn(RECIPES, a.data) ? RECIPES[a.data] : undefined;
  return { bag, last: recipe ? { n: last.n + 1, recipe: a.data, error: craft(mine, recipe, { rng }) } : last }; // null: made
}

const ICON: Record<string, string> = { iron: '🪨', wood: '🪵', rune: '🔮', hammer: '🔨', iron_sword: '🗡️', fire_sword: '🔥' };
const ERRORS: Record<string, [string, string]> = {
  missing: ['not enough materials', 'faltan materiales'],
  no_tool: ['you need the hammer', 'falta el martillo'],
  failed: ['it failed (70% chance) and the materials were used', 'ha fallado (70% de probabilidad) y se han gastado los materiales'],
  no_room: ['the bag is full', 'la mochila está llena'],
};
const RECIPE_NAME: Record<string, [string, string]> = {
  iron_sword: ['a sword', 'una espada'],
  fire_sword: ['a fire sword', 'una espada de fuego'],
};

playground(async (p: Player) => {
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
  const world = await p.world({ things: { workshop }, room: { quick: { type: 'default', mode: p.room } } });
  const shop = world.shared<Workshop, string>('workshop');
  shop.act('enter', ''); // my bag, with the hammer and two runes

  let told = 0, painted = 0;
  shop.onState((w) => {
    const mine = w[p.me];
    if (!mine || Date.now() < painted) return;
    const bag = new Inventory(structuredClone(mine.bag), items, () => '');
    show(bag.list().map(({ stack }) => [stack.id, stack.qty]));
    for (const b of p.view.querySelectorAll<HTMLButtonElement>('[data-c]')) b.dataset.n = `×${craftable(bag, RECIPES[b.dataset.c!]!)}`; // how many it could make now
    if (mine.last.n === told) return;
    told = mine.last.n;
    const what = p.t(...RECIPE_NAME[mine.last.recipe]!), error = mine.last.error;
    p.log(error ? `${p.t('could not make', 'no se pudo crear')} ${what}: ${p.t(...(ERRORS[error] ?? [error, error]))}` : `${p.t('made', 'creada')} ${what}`);
  });
  const show = (list: [string, number][]) => {
    p.view.querySelector('.bag')!.textContent = list.map(([id, n]) => `${ICON[id] ?? id}×${n}`).join('  ') || '—';
  };

  p.view.onclick = (e) => {
    const b = (e.target as HTMLElement).dataset;
    if (b.g) shop.act('gather', b.g);
    if (b.c) shop.act('craft', b.c);
  };
  // The cheat only paints this screen, for a moment and a half: the bag everybody keeps never had them.
  p.view.querySelector('.cheat')!.addEventListener('click', () => {
    painted = Date.now() + 1500;
    show([['fire_sword', 99]]);
    p.log(p.t('my screen says 99… but the workshop never heard of them', 'mi pantalla dice 99… pero el taller no sabe nada de ellas'));
  });
});
