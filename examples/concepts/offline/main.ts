// Mesh2Play — developed by Serot.Dev — MIT License
// Playing offline. With no connection the game goes on: every action that matters is recorded in
// an attempt chain (a hash chain kept on the device), and chests roll from it. Back online,
// `sync()` sends the chain's head to the hub. A player who restores a backup and plays the same
// stretch again (to retry a fight or a chest) produces a second, different chain from the same
// starting point, and the hub flags it. Honest cases (two devices, cleared data, a lost answer)
// are never flagged.
import { Mesh2Play, type KeyValueStore } from '@mesh2play/sdk';
import { DropTableSchema, rollDrops } from '@mesh2play/rules';
import { playground, type Player } from '../kit';

/** The device's storage, which this demo can copy to play a "backup restore". */
class DeviceStore implements KeyValueStore {
  private data = new Map<string, string>();
  get(k: string) {
    return this.data.get(k) ?? null;
  }
  set(k: string, v: string) {
    this.data.set(k, v);
  }
  remove(k: string) {
    this.data.delete(k);
  }
  copy(): Map<string, string> {
    return new Map(this.data);
  }
  restore(from: Map<string, string>) {
    this.data = new Map(from);
  }
}

const CHEST = DropTableSchema.parse([
  { item: 'gold', chance: 10000, min: 5, max: 50 },
  { chance: 2500, oneOf: [{ item: 'ring', weight: 3 }, { item: 'crown', weight: 1 }] },
]);
const ICON: Record<string, string> = { gold: '🪙', ring: '💍', crown: '👑' };
type Progress = { tick: number; xp: number; bag: Record<string, number>; chest: number };

playground(
  async (p: Player) => {
    p.view.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
        <label><input class="wifi" type="checkbox" checked /> 📶 ${p.t('Connection', 'Conexión')}</label>
        <button class="restart">↻ ${p.t('Restart the game', 'Reiniciar el juego')}</button>
        <b class="mode"></b>
      </div>
      <div class="stats" style="margin-top:8px;padding:8px;background:#0b0e14;border-radius:6px;font-size:18px"></div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">
        <button class="fight">⚔️ ${p.t('Fight a slime', 'Luchar contra un slime')}</button>
        <button class="chest">🧰 ${p.t('Open a chest', 'Abrir un cofre')}</button>
        <button class="sync">⇅ ${p.t('Sync with the hub', 'Sincronizar con el hub')}</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">
        <button class="backup">💾 ${p.t('Make a backup', 'Hacer una copia')}</button>
        <button class="restore" disabled>⏪ ${p.t('Cheat: restore the backup', 'Trampa: restaurar la copia')}</button>
      </div>`;
    const $ = <T extends HTMLElement>(c: string) => p.view.querySelector(`.${c}`) as T;
    const store = new DeviceStore();
    let backup: Map<string, string> | null = null;
    let game = null as unknown as Mesh2Play; // set by start()

    // The game's own progress lives in the same storage as the offline log, as in a real game.
    const progress = (): Progress =>
      JSON.parse(store.get('progress') ?? '{"tick":0,"xp":0,"bag":{},"chest":0}') as Progress;
    const save = (pr: Progress) => store.set('progress', JSON.stringify(pr));
    const draw = () => {
      const pr = progress();
      $('stats').textContent =
        `⭐ ${pr.xp} XP   ` + (Object.entries(pr.bag).map(([k, n]) => `${ICON[k] ?? k}×${n}`).join('  ') || '');
      $('mode').textContent = game.account ? `🟢 ${p.t('online', 'en línea')}` : `⚪ ${p.t('offline', 'sin conexión')}`;
    };

    /** Starts the game from this device's storage, as opening the app does. */
    const start = async () => {
      if (game) await game.close(); // the game that was running lets go of the offline log (a closed page does it itself)
      game = await Mesh2Play.create({ hubUrl: p.hubAccess.url, fetch: p.hubAccess.fetch, store });
      draw();
    };
    await start();
    await game.register(`offline-${crypto.randomUUID()}@demo.mesh2play.dev`, crypto.randomUUID());
    draw();

    /** Runs an action; a dropped connection mid-session is told, not thrown. */
    const act = (fn: () => Promise<void>) => async () => {
      try {
        await fn();
      } catch (e) {
        p.log(
          e instanceof TypeError
            ? p.t('no connection: restart the game to play offline', 'sin conexión: reinicia el juego para jugar sin conexión')
            : String(e),
        );
      }
      draw();
    };

    $<HTMLInputElement>('wifi').onchange = (e) => {
      p.online((e.target as HTMLInputElement).checked);
      p.log((e.target as HTMLInputElement).checked ? p.t('connection back', 'conexión recuperada') : p.t('connection lost', 'conexión perdida'));
    };
    $('restart').onclick = act(async () => {
      await start(); // with no connection the saved session cannot be checked: the game starts offline
      p.log(game.account ? p.t('started online', 'iniciado en línea') : p.t('started offline', 'iniciado sin conexión'));
    });
    $('fight').onclick = act(async () => {
      const pr = progress();
      pr.tick++;
      pr.xp += 10;
      await game.record(pr.tick, { fight: 'slime' }); // what matters goes into the chain
      save(pr);
      p.log(`⚔️ +10 XP`);
    });
    $('chest').onclick = act(async () => {
      const pr = progress();
      const box = `chest:cave:${pr.chest}`;
      const rng = await game.loot(box); // online: the hub's sealed seed; offline: from the chain
      const drops = rollDrops(CHEST, rng);
      if (game.account) await game.claimLoot(box);
      pr.chest++;
      for (const d of drops) pr.bag[d.item] = (pr.bag[d.item] ?? 0) + d.qty;
      save(pr);
      p.log(`🧰 ${drops.map((d) => `${ICON[d.item] ?? d.item}×${d.qty}`).join(' ')}`);
    });
    $('sync').onclick = act(async () => {
      const r = await game.sync(); // reconnects first if the game started offline
      if (!r) return p.log(p.t('nothing to sync', 'nada que sincronizar'));
      p.log(
        r.flagged
          ? `🚩 ${p.t('flagged: the same stretch was played twice (a restored backup)', 'marcado: el mismo tramo se jugó dos veces (una copia restaurada)')}`
          : `✅ ${p.t('accepted', 'aceptado')}`,
      );
    });
    $('backup').onclick = () => {
      backup = store.copy();
      $<HTMLButtonElement>('restore').disabled = false;
      p.log(p.t('backup made', 'copia hecha'));
    };
    $('restore').onclick = act(async () => {
      store.restore(backup!);
      await start();
      p.log(p.t('backup restored: play the same stretch again', 'copia restaurada: juega otra vez el mismo tramo'));
    });
  },
  { players: 1 },
);
