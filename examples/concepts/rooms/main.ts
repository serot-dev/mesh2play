// Mesh2Play — developed by Serot.Dev — MIT License
// Rooms and matchmaking. A room is only a name: everyone who joins the same name connects to each
// other. There are two ways to get one:
// - Matchmaking: the hub keeps a queue and puts players close in skill in the same match room.
// - A private room: a hard-to-guess code you give to your friends.
// The hub only introduces the players; the game itself then runs between them.
import type { MatchView } from '@mesh2play/hub';
import type { PeerLinks } from '@mesh2play/mesh';
import { playground, type Player } from '../kit';

// Each player's skill (Elo, level, gear score…: your game decides). Ana and Ben are close, and so
// are Cai and Dan, so the queue pairs them that way.
const SKILL: Record<string, number> = { Ana: 1000, Ben: 1040, Cai: 1500, Dan: 1560 };
const QUEUE = 'duel-1v1';

playground(
  (p: Player) => {
    const skill = SKILL[p.name] ?? 1200;
    p.view.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
        <span>${p.t('Skill', 'Habilidad')} <b>${skill}</b></span>
        <button class="find">${p.t('Find a 1v1 match', 'Buscar partida 1v1')}</button>
        <button class="cancel" disabled>${p.t('Cancel', 'Cancelar')}</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:8px">
        <button class="open">${p.t('Open a private room', 'Abrir una sala privada')}</button>
        <input class="code" placeholder="${p.t('room code', 'código de sala')}" size="10" maxlength="8" />
        <button class="enter">${p.t('Join', 'Entrar')}</button>
      </div>
      <div class="room" style="margin-top:8px;padding:8px;background:#0b0e14;border-radius:6px;min-height:52px"></div>
      <button class="wave" disabled style="margin-top:6px">👋 ${p.t('Wave to the room', 'Saludar a la sala')}</button>`;
    const $ = <T extends HTMLElement>(c: string) => p.view.querySelector(`.${c}`) as T;
    const roomEl = $<HTMLDivElement>('room');
    let links: PeerLinks | null = null;
    let roomName = '';

    /** Who is in the room with me, by name (the kit learns names from each player's hello). */
    const showRoom = () => {
      const others = links ? links.open.map((id) => p.who(id).name) : [];
      roomEl.innerHTML = roomName
        ? `<b>${roomName}</b><br>${p.t('with', 'con')}: ${others.join(', ') || p.t('nobody yet', 'nadie todavía')}`
        : p.t('Not in a room', 'Sin sala');
      $<HTMLButtonElement>('wave').disabled = !links;
    };

    /** Joins a room: connects directly to everyone who joins the same name. */
    const enter = async (room: string, label: string) => {
      roomName = label;
      links = await p.join(room);
      links.onStatus(() => setTimeout(showRoom, 50)); // after the kit has read the hello
      links.onMessage((from, m) => {
        if ((m as { t?: string })?.t === 'wave') p.log(`👋 ${p.who(from).name}`);
        setTimeout(showRoom, 50);
      });
      showRoom();
    };

    // ---- Matchmaking: queue, wait, join the room the hub gives. ----
    let searching = false;
    $('find').onclick = async () => {
      p.leave();
      links = null;
      roomName = '';
      showRoom();
      searching = true;
      $<HTMLButtonElement>('find').disabled = true;
      $<HTMLButtonElement>('cancel').disabled = false;
      let m: MatchView = await p.game.hub!.findMatch(QUEUE, 2, skill);
      while (searching && m.status === 'waiting') {
        p.info(`${p.t('searching…', 'buscando…')} ${m.waiting} ${p.t('in the queue', 'en la cola')}`);
        await new Promise((r) => setTimeout(r, 1000));
        m = await p.game.hub!.matchStatus(); // polling also keeps the ticket alive
      }
      searching = false;
      $<HTMLButtonElement>('find').disabled = false;
      $<HTMLButtonElement>('cancel').disabled = true;
      if (m.status !== 'matched') return p.info(p.t('not searching', 'sin buscar'));
      p.info(p.t('match found', 'partida encontrada'));
      p.log(p.t('the hub put me in a match', 'el hub me ha metido en una partida'));
      await enter(m.room, p.t('Match', 'Partida'));
    };
    $('cancel').onclick = async () => {
      searching = false;
      await p.game.hub!.cancelMatch();
    };

    // ---- A private room: a code nobody can guess, shared with friends. ----
    $('open').onclick = async () => {
      const code = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('');
      $<HTMLInputElement>('code').value = code;
      p.log(`${p.t('room code', 'código de sala')}: ${code} — ${p.t('give it to your friends', 'pásaselo a tus amigos')}`);
      await enter(`room:${code}`, `${p.t('Room', 'Sala')} ${code}`);
    };
    $('enter').onclick = async () => {
      const code = $<HTMLInputElement>('code').value.trim().toLowerCase();
      if (!/^[0-9a-f]{8}$/.test(code)) return p.log(p.t('a code is 8 letters and digits', 'un código son 8 letras y números'));
      await enter(`room:${code}`, `${p.t('Room', 'Sala')} ${code}`);
    };
    $('wave').onclick = () => {
      links?.broadcast({ t: 'wave' });
      p.log(`👋 ${p.t('I waved', 'he saludado')}`);
    };
    showRoom();
  },
  { players: 4 },
);
