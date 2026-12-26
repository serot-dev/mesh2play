// Mesh2Play — developed by Serot.Dev — MIT License
// Rooms and matchmaking, with `world.rooms`:
// - A match: the hub's queue puts players close in skill together, in a room for them alone.
// - A private room: a six-letter code you give to your friends.
// The hub gives the seats and introduces the players; the game then runs between them.
import type { Matching, Room } from 'mesh2play';
import { playground, type Player } from '../kit';

// Each player's skill (Elo, level, gear score…: your game decides). Ana and Ben are close, and so
// are Cai and Dan, so the queue pairs them that way.
const SKILL: Record<string, number> = { Ana: 1000, Ben: 1040, Cai: 1500, Dan: 1560 };

playground(
  async (p: Player) => {
    const skill = SKILL[p.name] ?? 1200;
    p.view.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
        <span>${p.t('Skill', 'Habilidad')} <b>${skill}</b></span>
        <button class="find">${p.t('Find a 1v1 match', 'Buscar partida 1v1')}</button>
        <button class="cancel" disabled>${p.t('Cancel', 'Cancelar')}</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:8px">
        <button class="open">${p.t('Open a private room', 'Abrir una sala privada')}</button>
        <input class="code" placeholder="${p.t('room code', 'código de sala')}" size="10" maxlength="6" />
        <button class="enter">${p.t('Join', 'Entrar')}</button>
      </div>
      <div class="room" style="margin-top:8px;padding:8px;background:#0b0e14;border-radius:6px;min-height:52px"></div>
      <button class="wave" disabled style="margin-top:6px">👋 ${p.t('Wave to the room', 'Saludar a la sala')}</button>`;
    const $ = <T extends HTMLElement>(c: string) => p.view.querySelector(`.${c}`) as T;

    const world = await p.world({ things: {} }); // in no room yet
    world.on('message', (from, m) => {
      if (m === 'wave') p.log(`👋 ${p.who(from).name}`);
    });

    /** The room I am in, and with whom. */
    const draw = () => {
      const room = world.room, others = world.players.filter((id) => id !== p.me).map((id) => p.who(id).name);
      $('room').innerHTML = room
        ? `<b>${room.type === 'duel' ? p.t('Match', 'Partida') : p.t('Room', 'Sala')} ${room.code}</b><br>${p.t('with', 'con')}: ${others.join(', ') || p.t('nobody yet', 'nadie todavía')}`
        : p.t('Not in a room', 'Sin sala');
      $<HTMLButtonElement>('wave').disabled = !room;
    };
    setInterval(draw, 250);
    draw();

    // ---- A match: in the queue until there is somebody close; then in a room with them. ----
    let search: Matching | null = null;
    const searching = (on: boolean) => {
      $<HTMLButtonElement>('find').disabled = on;
      $<HTMLButtonElement>('cancel').disabled = !on;
    };
    $('find').onclick = async () => {
      searching(true);
      await world.room?.leave();
      search = await world.rooms.match({ type: 'duel', size: 2, skill });
      const say = (n: number) => p.info(`${p.t('searching…', 'buscando…')} ${n} ${p.t('in the queue', 'en la cola')}`);
      say(search.waiting);
      search.on('change', say);
      await search.ready.then(
        () => p.info(p.t('match found', 'partida encontrada')),
        () => p.info(p.t('not searching', 'sin buscar')),
      );
      searching(false);
    };
    $('cancel').onclick = () => search?.cancel();

    // ---- A private room: its code, for your friends. ----
    const code = $<HTMLInputElement>('code');
    $('open').onclick = async () => {
      const room: Room = await world.rooms.create({ type: 'party', visibility: 'private' });
      code.value = room.code;
      p.log(`${p.t('room code', 'código de sala')}: ${room.code} — ${p.t('give it to your friends', 'pásaselo a tus amigos')}`);
    };
    $('enter').onclick = () =>
      world.rooms.join(code.value).catch(() => p.log(p.t('there is no such room', 'no hay ninguna sala así')));

    $('wave').onclick = () => {
      world.send('wave');
      p.log(`👋 ${p.t('I waved', 'he saludado')}`);
    };
  },
  {
    players: 4,
    hub: { roomTypes: { duel: { max: 2, visibility: ['public'] }, party: { max: 8, visibility: ['private'] } } },
  },
);
