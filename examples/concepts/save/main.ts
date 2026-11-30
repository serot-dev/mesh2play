// Mesh2Play — developed by Serot.Dev — MIT License
// Saving progress in the cloud, from two devices of the same player. Every save carries the version
// it was loaded from: if the other device saved in between, the hub answers `conflict` instead of
// silently overwriting it, and the game loads again and redoes its change.
import { HubError } from '@mesh2play/hub';
import { playground, type Player } from '../kit';

type Save = { gold: number; level: number };
const isSave = (v: unknown): v is Save =>
  Number.isInteger((v as Save)?.gold) && Number.isInteger((v as Save)?.level);

playground(
  async (p: Player) => {
    p.view.innerHTML = `
      <div style="font-size:22px;margin:4px 0 10px">🪙 <b class="gold">0</b> · ${p.t('level', 'nivel')} <b class="level">1</b></div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        <button class="add">+10 ${p.t('gold', 'oro')}</button>
        <button class="up">${p.t('Level up', 'Subir de nivel')}</button>
        <button class="save">${p.t('Save', 'Guardar')}</button>
        <button class="load">${p.t('Load', 'Cargar')}</button>
      </div>`;
    const $ = (c: string) => p.view.querySelector(c) as HTMLElement;
    let version = 0; // the version our data came from
    let data: Save = { gold: 0, level: 1 };
    let changes: ((d: Save) => Save)[] = []; // what we did since loading, to redo it after a conflict
    const show = () => {
      $('.gold').textContent = String(data.gold);
      $('.level').textContent = String(data.level);
      p.info(
        `${p.t('loaded version', 'versión cargada')} ${version} · ${changes.length} ${p.t('unsaved changes', 'cambios sin guardar')}`,
      );
    };

    const load = async () => {
      const r = await p.game.load(); // { version, data } — data is whatever this player saved last
      version = r.version;
      data = isSave(r.data) ? r.data : { gold: 0, level: 1 }; // check it: it came from the network
      show();
    };
    const change = (f: (d: Save) => Save) => {
      data = f(data);
      changes.push(f);
      show();
    };

    const save = async () => {
      try {
        await p.game.save(version, data);
        version++;
        changes = [];
        p.log(p.t(`saved: version ${version}`, `guardado: versión ${version}`));
      } catch (e) {
        if (!(e instanceof HubError && e.code === 'conflict')) throw e;
        // The other device saved first. Never overwrite it: load its save and redo our changes on top.
        p.log(
          p.t(
            'conflict: the other device saved first. Loading it and redoing my changes…',
            'conflicto: el otro dispositivo guardó antes. Cargo su partida y rehago mis cambios…',
          ),
        );
        const mine = changes;
        await load();
        changes = [];
        for (const f of mine) change(f);
        await save();
      }
      show();
    };

    $('.add').onclick = () => change((d) => ({ ...d, gold: d.gold + 10 }));
    $('.up').onclick = () => change((d) => ({ ...d, level: d.level + 1 }));
    $('.save').onclick = () => void save();
    $('.load').onclick = async () => {
      await load();
      changes = [];
      show();
      p.log(p.t('loaded', 'cargado'));
    };
    await load();
  },
  { sameAccount: true },
);
