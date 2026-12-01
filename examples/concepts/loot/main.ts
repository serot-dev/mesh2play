// Mesh2Play — developed by Serot.Dev — MIT License
// Fair loot: a chest whose drop cannot be rerolled. The hub seals one random seed per account and
// chest (`game.loot`), and only moves on to a new one when the drop is taken (`claimLoot`). Opening
// again, reloading, or opening it on another device of the same account shows the same drop; a
// drop taken on one device cannot be taken again on the other.
import { HubError } from '@mesh2play/hub';
import { DropTableSchema, rollDrops, type Drop } from '@mesh2play/rules';
import { playground, type Player } from '../kit';

// The chest's loot table is data (chances in basis points: 10000 = 100%).
const CHEST = DropTableSchema.parse([
  { item: 'gold', chance: 10000, min: 5, max: 50 },
  { item: 'potion', chance: 5000 },
  { chance: 3000, oneOf: [{ item: 'ring', weight: 3 }, { item: 'sword', weight: 1 }] },
]);
const ICON: Record<string, string> = { gold: '🪙', potion: '🧪', ring: '💍', sword: '⚔️' };
const BOX = 'chest:forest:1'; // a stable id: never something the player controls, like a time

const show = (drops: Drop[]) => drops.map((d) => `${ICON[d.item] ?? d.item}×${d.qty}`).join('  ') || '—';

playground(
  (p: Player) => {
    p.view.innerHTML = `
      <div style="font-size:40px;text-align:center">🧰</div>
      <div class="drop" style="padding:8px;background:#0b0e14;border-radius:6px;min-height:28px;text-align:center;font-size:20px">—</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;justify-content:center">
        <button class="open">${p.t('Open the chest', 'Abrir el cofre')}</button>
        <button class="take" disabled>${p.t('Take it', 'Quedármelo')}</button>
      </div>
      <div style="margin-top:8px">${p.t('Taken on this device', 'Recogido en este dispositivo')}: <span class="bag">—</span></div>`;
    const $ = <T extends HTMLElement>(c: string) => p.view.querySelector(`.${c}`) as T;
    const taken: Drop[] = [];

    const open = async () => {
      const rng = await p.game.loot(BOX); // the hub's sealed seed (asked once, then from memory)
      const drops = rollDrops(CHEST, rng);
      $('drop').textContent = show(drops);
      $<HTMLButtonElement>('take').disabled = false;
      p.log(`${p.t('opened', 'abierto')}: ${show(drops)}`);
      return drops;
    };
    $('open').onclick = () => void open();
    $('take').onclick = async () => {
      const drops = rollDrops(CHEST, await p.game.loot(BOX));
      try {
        await p.game.claimLoot(BOX); // only now is it this player's: the next opening rolls again
      } catch (e) {
        if (!(e instanceof HubError && e.code === 'conflict')) throw e;
        p.log(p.t('already taken on the other device: not twice', 'ya se recogió en el otro dispositivo: no dos veces'));
        $('drop').textContent = '—';
        $<HTMLButtonElement>('take').disabled = true;
        return;
      }
      taken.push(...drops); // in a game: a grant receipt makes it a real, owned item
      $('bag').textContent = show(taken);
      $('drop').textContent = '—';
      $<HTMLButtonElement>('take').disabled = true;
      p.log(`${p.t('taken', 'recogido')}: ${show(drops)}`);
    };
  },
  { sameAccount: true }, // the two panels are Ana's phone and Ana's computer: one account
);
