// Mesh2Play — developed by Serot.Dev — MIT License
// Your own space: a room you decorate, kept by the hub and visited by others. The hub's shared
// data has spaces named `player:<account id>` that only their owner can write, so anyone may look
// but nobody else can move a thing. Every write carries the version it replaces: two devices of
// the same player never overwrite each other.
import { HubError } from '@mesh2play/hub';
import { playground, type Player } from '../kit';

const W = 8, H = 5;
const ITEMS = ['🛋️', '🪴', '🛏️', '📺', '🖼️', '🧸', '🪑', '💡'];
type Room = { tiles: string[] }; // W×H cells, '' = empty

/** Data from the hub was written by a client: check it before drawing it. */
const asRoom = (d: unknown): Room => {
  const tiles = (d as Room)?.tiles;
  return Array.isArray(tiles) && tiles.length === W * H && tiles.every((t) => t === '' || ITEMS.includes(t))
    ? { tiles }
    : { tiles: Array<string>(W * H).fill('') };
};

playground(async (p: Player) => {
  p.view.innerHTML = `
    <div class="whose" style="margin-bottom:6px;font-weight:600"></div>
    <div class="grid" style="display:grid;grid-template-columns:repeat(${W},1fr);gap:3px;background:#0b0e14;padding:6px;border-radius:6px"></div>
    <div class="palette" style="display:flex;flex-wrap:wrap;gap:4px;margin-top:8px">
      ${ITEMS.map((i, n) => `<button data-item="${i}" ${n === 0 ? 'class="on"' : ''}>${i}</button>`).join('')}
      <button data-item="">${p.t('Remove', 'Quitar')}</button>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">
      <button class="home">🏠 ${p.t('My room', 'Mi cuarto')}</button>
      <button class="visit">🚪 ${p.t("Visit the other player's room", 'Visitar el cuarto del otro jugador')}</button>
      <button class="cheat" style="display:none">${p.t('Cheat: put a 🧸 in their room', 'Trampa: poner un 🧸 en su cuarto')}</button>
    </div>`;
  const $ = <T extends HTMLElement>(c: string) => p.view.querySelector(`.${c}`) as T;
  const grid = $<HTMLDivElement>('grid');
  const cells = Array.from({ length: W * H }, (_, i) => {
    const c = document.createElement('button');
    c.dataset.cell = String(i);
    c.style.cssText = 'aspect-ratio:1;font-size:20px;padding:0;background:#161b26;border:1px solid #232a38';
    grid.appendChild(c);
    return c;
  });

  const myId = p.game.account!.id; // the account, not the device: the room belongs to the player
  const spaceOf = (account: string) => `player:${account}`;
  let item = ITEMS[0]!;
  let showing: { owner: string; room: Room; version: number } = { owner: myId, room: asRoom(null), version: 0 };
  let otherAccount: string | null = null;

  const draw = () => {
    const mine = showing.owner === myId;
    $('whose').textContent = mine
      ? `🏠 ${p.t('My room', 'Mi cuarto')} · v${showing.version}`
      : `🚪 ${p.t('Visiting', 'De visita en el cuarto de')} ${otherName()} · v${showing.version}`;
    showing.room.tiles.forEach((t, i) => (cells[i]!.textContent = t));
    for (const c of cells) c.style.pointerEvents = mine ? '' : 'none'; // a visitor only looks (not greyed out)
    $('palette').style.visibility = mine ? 'visible' : 'hidden';
    $('cheat').style.display = mine ? 'none' : '';
  };
  const otherName = () => (links.open[0] ? p.who(links.open[0]).name : '?');

  /** Reads a player's room from the hub (anyone signed in may read). */
  const load = async (owner: string) => {
    const r = await p.game.hub!.sharedGet(spaceOf(owner), 'room');
    showing = { owner, room: asRoom(r.data), version: r.version };
    draw();
  };

  /** Changes one cell of my room and saves it; on a version conflict, reads again and retries. */
  const place = async (cell: number) => {
    for (let tries = 0; tries < 3; tries++) {
      const room = { tiles: [...showing.room.tiles] };
      room.tiles[cell] = item;
      try {
        const saved = await p.game.hub!.sharedPut(spaceOf(myId), 'room', showing.version, room);
        showing = { owner: myId, room: asRoom(saved.data), version: saved.version };
        draw();
        links.broadcast({ t: 'room-changed', version: saved.version }); // visitors reload it
        return;
      } catch (e) {
        if (!(e instanceof HubError && e.code === 'conflict')) throw e;
        await load(myId); // another device of mine saved first: start from its version
      }
    }
  };

  const links = await p.join(); // the 3 connection steps of the first example
  // Players tell each other their account id, which names their room on the hub.
  const introduce = (peer: string) => links.send(peer, { t: 'space', account: myId });
  links.onStatus((peer, s) => s === 'open' && introduce(peer));
  for (const peer of links.open) introduce(peer);
  links.onMessage((_from, raw) => {
    const m = raw as { t?: string; account?: unknown; version?: unknown };
    if (m?.t === 'space' && typeof m.account === 'string' && /^[\w-]{1,64}$/.test(m.account)) otherAccount = m.account;
    // A hint only: what is shown always comes from the hub, never from the message.
    if (m?.t === 'room-changed' && showing.owner === otherAccount) void load(otherAccount);
  });

  grid.onclick = (e) => {
    const c = (e.target as HTMLElement).dataset.cell;
    if (c !== undefined && showing.owner === myId) void place(Number(c));
  };
  $('palette').onclick = (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    item = b.dataset.item ?? '';
    for (const x of $('palette').querySelectorAll('button')) x.classList.toggle('on', x === b);
  };
  $('home').onclick = () => void load(myId);
  $('visit').onclick = () => {
    if (!otherAccount) return p.log(p.t('the other player has not arrived yet', 'el otro jugador aún no ha llegado'));
    void load(otherAccount);
  };
  $('cheat').onclick = async () => {
    const room = { tiles: [...showing.room.tiles] };
    room.tiles[0] = '🧸';
    try {
      await p.game.hub!.sharedPut(spaceOf(showing.owner), 'room', showing.version, room);
      p.log(p.t('it worked?!', '¡¿ha funcionado?!'));
    } catch (e) {
      const code = e instanceof HubError ? e.code : String(e);
      p.log(`${p.t('the hub refused', 'el hub lo ha rechazado')}: ${code} — ${p.t('only the owner writes a player space', 'solo el dueño escribe en su espacio')}`);
    }
  };
  await load(myId);
});
