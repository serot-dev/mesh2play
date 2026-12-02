// Mesh2Play — developed by Serot.Dev — MIT License
// Playing offline, and the replay trick caught.
//
// With no connection the game goes on: every action that matters is recorded in an attempt chain
// (a chain of hashes kept on the device) and chests roll from it. Back online, `sync()` sends the
// chain to the hub, which accepts one session from each starting point.
//
// The trick it catches: a player copies the game's data before a risky fight or chest, plays,
// and if it goes badly restores the copy and plays the same stretch again until it goes well.
// The copy brings back an old starting point; a second, different session from that same point
// can only be a replay, and the hub flags it. Honest cases (a second device, cleared data, a lost
// answer, two tabs) are tested never to be flagged.
import { Mesh2Play, type KeyValueStore } from '@mesh2play/sdk';
import { DropTableSchema, rollDrops } from '@mesh2play/rules';
import { playground, type Player } from '../kit';

/** The device's storage, which this demo can copy and restore (as a player copying the save folder). */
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

/** The guide: what to do at each step, and what should happen. */
const STEPS: [string, string][] = [
  [
    '<b>Fight a slime.</b> The game starts recording your actions on this device (the offline log).',
    '<b>Lucha contra un slime.</b> El juego empieza a registrar tus acciones en este dispositivo (el registro sin conexión).',
  ],
  [
    '<b>Copy the game data.</b> A cheater copies the save before a risky moment, to go back if it goes badly.',
    '<b>Copia los datos del juego.</b> Un tramposo copia la partida antes de un momento arriesgado, para volver atrás si sale mal.',
  ],
  [
    '<b>Turn the connection off and restart the game.</b> It starts offline and keeps working.',
    '<b>Quita la conexión y reinicia el juego.</b> Arranca sin conexión y sigue funcionando.',
  ],
  [
    '<b>Play offline: fight and open a chest.</b> Both go into the log; the chest’s drop comes from it, so it is recorded too.',
    '<b>Juega sin conexión: lucha y abre un cofre.</b> Las dos cosas van al registro; el botín del cofre sale de él, así que también queda registrado.',
  ],
  [
    '<b>Turn the connection on and sync.</b> Expected: <b>accepted</b>. The hub checks the log and keeps where it ended.',
    '<b>Pon la conexión y sincroniza.</b> Se espera: <b>aceptado</b>. El hub comprueba el registro y guarda dónde terminó.',
  ],
  [
    '<b>The trick: restore the copy.</b> You are back before step 3, as if that stretch had never been played.',
    '<b>La trampa: restaura la copia.</b> Vuelves a antes del paso 3, como si ese tramo no se hubiera jugado nunca.',
  ],
  [
    '<b>Play that stretch again and sync.</b> Expected: <b>flagged</b>. The hub already has a session from that starting point; a second, different one means it was replayed.',
    '<b>Juega otra vez ese tramo y sincroniza.</b> Se espera: <b>marcado</b>. El hub ya tiene una sesión desde ese punto de partida; una segunda distinta significa que se repitió.',
  ],
];

playground(
  async (p: Player) => {
    p.view.innerHTML = `
      <ol class="guide" style="margin:0 0 10px;padding-left:22px;line-height:1.45">
        ${STEPS.map((s) => `<li style="margin:3px 0">${p.t(...s)}</li>`).join('')}
      </ol>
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
        <button class="backup">💾 ${p.t('Copy the game data', 'Copiar los datos del juego')}</button>
        <button class="restore" disabled>⏪ ${p.t('Restore the copy (the trick)', 'Restaurar la copia (la trampa)')}</button>
      </div>`;
    const $ = <T extends HTMLElement>(c: string) => p.view.querySelector(`.${c}`) as T;

    // Ticks off the guide as each step is done in order; the next one is highlighted.
    const items = [...p.view.querySelectorAll<HTMLLIElement>('.guide li')];
    let step = 0;
    const done = (n: number) => {
      if (n === step) step++;
      items.forEach((li, i) => {
        li.style.opacity = i < step ? '0.55' : '1';
        li.style.color = i === step ? '#5ed6f0' : '';
        li.style.listStyleType = i < step ? '"✓  "' : '';
      });
    };
    done(-1);

    const store = new DeviceStore();
    let copy: Map<string, string> | null = null;
    let game = null as unknown as Mesh2Play; // set by start()
    let offline = { fight: false, chest: false }; // what was played offline since the last start

    // The game's own progress lives in the same storage as the offline log, as in a real game.
    const progress = (): Progress =>
      JSON.parse(store.get('progress') ?? '{"tick":0,"xp":0,"bag":{},"chest":0}') as Progress;
    const save = (pr: Progress) => store.set('progress', JSON.stringify(pr));
    const draw = () => {
      const pr = progress();
      $('stats').textContent =
        `⭐ ${pr.xp} XP   ` + (Object.entries(pr.bag).map(([k, n]) => `${ICON[k] ?? k}×${n}`).join('  ') || '');
      const mode = game.account ? p.t('online', 'en línea') : p.t('offline', 'sin conexión');
      $('mode').textContent = `${game.account ? '🟢' : '⚪'} ${mode}`;
      p.status(mode);
    };

    /** Opens the game from this device's storage, as launching the app does. */
    const start = async () => {
      if (game) await game.close(); // the running game lets go of the offline log (closing the page does it itself)
      game = await Mesh2Play.create({ hubUrl: p.hubAccess.url, fetch: p.hubAccess.fetch, store });
      offline = { fight: false, chest: false };
      draw();
    };
    await start();
    await game.register(`offline-${crypto.randomUUID()}@demo.mesh2play.dev`, crypto.randomUUID());
    draw();

    /** Runs an action; a connection lost mid-session is reported, not thrown. */
    const act = (fn: () => Promise<void>) => async () => {
      try {
        await fn();
      } catch (e) {
        p.log(
          e instanceof TypeError
            ? `⚠ ${p.t('No connection to the hub. Restart the game to play offline.', 'Sin conexión con el hub. Reinicia el juego para jugar sin conexión.')}`
            : `⚠ ${String(e)}`,
        );
      }
      draw();
    };
    const playedOffline = () => {
      if (offline.fight && offline.chest) done(3);
    };

    $<HTMLInputElement>('wifi').onchange = (e) => {
      const on = (e.target as HTMLInputElement).checked;
      p.online(on);
      p.log(on ? `📶 ${p.t('Connection restored.', 'Conexión recuperada.')}` : `📵 ${p.t('Connection lost.', 'Conexión perdida.')}`);
    };
    $('restart').onclick = act(async () => {
      await start(); // with no connection the saved session cannot be checked: the game starts offline
      if (game.account) return p.log(`↻ ${p.t('Game started online.', 'Juego iniciado en línea.')}`);
      p.log(`↻ ${p.t('Game started offline: actions are recorded on this device.', 'Juego iniciado sin conexión: las acciones se registran en este dispositivo.')}`);
      done(2);
    });
    $('fight').onclick = act(async () => {
      const pr = progress();
      pr.tick++;
      pr.xp += 10;
      await game.record(pr.tick, { fight: 'slime' }); // what matters goes into the log
      save(pr);
      p.log(`⚔️ ${p.t('Slime defeated: +10 XP (recorded).', 'Slime derrotado: +10 XP (registrado).')}`);
      done(0);
      if (!game.account) offline.fight = true;
      playedOffline();
    });
    $('chest').onclick = act(async () => {
      const pr = progress();
      const box = `chest:cave:${pr.chest}`;
      const rng = await game.loot(box); // online: the hub's sealed seed; offline: from the log
      const drops = rollDrops(CHEST, rng);
      if (game.account) await game.claimLoot(box);
      pr.chest++;
      for (const d of drops) pr.bag[d.item] = (pr.bag[d.item] ?? 0) + d.qty;
      save(pr);
      const got = drops.map((d) => `${ICON[d.item] ?? d.item}×${d.qty}`).join(' ');
      p.log(`🧰 ${p.t('Chest opened', 'Cofre abierto')}: ${got}${game.account ? '' : ` (${p.t('recorded', 'registrado')})`}`);
      if (!game.account) offline.chest = true;
      playedOffline();
    });
    $('sync').onclick = act(async () => {
      const r = await game.sync(); // reconnects first if the game started offline
      if (!r) return p.log(`⇅ ${p.t('Nothing new to sync.', 'Nada nuevo que sincronizar.')}`);
      if (!r.flagged) {
        p.log(`✅ ${p.t('Sync accepted: the hub checked the offline log.', 'Sincronización aceptada: el hub ha comprobado el registro sin conexión.')}`);
        return done(4);
      }
      p.log(`🚩 ${p.t('Sync flagged: this stretch was already played from the same starting point (a restored copy).', 'Sincronización marcada: este tramo ya se jugó desde el mismo punto de partida (una copia restaurada).')}`);
      done(6);
    });
    $('backup').onclick = () => {
      copy = store.copy();
      $<HTMLButtonElement>('restore').disabled = false;
      p.log(`💾 ${p.t('Game data copied.', 'Datos del juego copiados.')}`);
      done(1);
    };
    $('restore').onclick = act(async () => {
      store.restore(copy!);
      await start();
      p.log(`⏪ ${p.t('Copy restored: progress is back to when it was copied.', 'Copia restaurada: el progreso vuelve a cuando se copió.')}`);
      done(5);
    });
  },
  { players: 1 },
);
