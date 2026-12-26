// Mesh2Play — developed by Serot.Dev — MIT License
// The rankings: the best times of each circuit and the races won, from the hub's boards. What gets
// there was confirmed by the other runners of the race (see rules/run.ts and rules/result.ts).
import type { LeaderboardView } from '@mesh2play/hub';
import { HZ } from '../rules/race';
import { TIME_BOARD, WINS_BOARD } from '../rules/result';
import { TRACKS } from '../tracks';
import { explain, type Account } from './account';
import { lang, ordinal, seconds, t } from './i18n';
import { escape, navigable, screen } from './ui';

/** How many runners a ranking shows (this player's row too, wherever it is). */
const SHOWN = 20;

export function rankingScreen(host: HTMLElement, account: Account, back: () => void, upgrade: () => void): void {
  const boards = [
    { id: WINS_BOARD, name: t('Wins', 'Victorias') },
    ...TRACKS.map((tr) => ({ id: TIME_BOARD + tr.id, name: tr.name[lang] })),
  ];
  const el = screen(
    host,
    `<div class="panel wide">
       <h2>${t('Rankings', 'Clasificaciones')}</h2>
       <div class="tabs">${boards.map((b, i) => `<button data-board="${b.id}"${i ? '' : ' autofocus'}>${escape(b.name)}</button>`).join('')}</div>
       <div data-list><div class="spinner"></div></div>
       <p class="hint">${t(
         'Races count with three or more players with an account who stay for the results: each time is confirmed by the others.',
         'Cuentan las carreras con tres o más jugadores con cuenta que se queden a los resultados: los demás confirman cada tiempo.',
       )}</p>
       ${account.guest ? `<div class="notice"><p>${t('As a guest you are not in the rankings.', 'Como invitado no apareces en las clasificaciones.')}</p><button data-upgrade>${t('Save your progress', 'Guardar tu progreso')}</button></div>` : ''}
       <div class="row"><button data-back class="main">${t('Back', 'Volver')}</button></div>
     </div>`,
  );
  const list = el.querySelector<HTMLElement>('[data-list]')!;
  let open = '';
  const show = async (id: string): Promise<void> => {
    open = id;
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-board]')) b.classList.toggle('on', b.dataset.board === id);
    list.innerHTML = '<div class="spinner"></div>';
    const html = await account.game.hub!.leaderboard(id, SHOWN).then(
      (b) => table(b, id, account),
      (e: unknown) => `<p class="error">${explain(e)}</p>`,
    );
    if (open === id) list.innerHTML = html;
  };
  for (const b of el.querySelectorAll<HTMLButtonElement>('[data-board]')) b.onclick = () => void show(b.dataset.board!);
  el.querySelector<HTMLButtonElement>('[data-back]')!.onclick = back;
  const up = el.querySelector<HTMLButtonElement>('[data-upgrade]');
  if (up) up.onclick = upgrade;
  navigable(el, { back });
  void show(boards[0]!.id);
}

/** A board's rows; this player's at the end when it is further down. */
function table({ entries, mine }: LeaderboardView, id: string, account: Account): string {
  if (!entries.length) return `<p class="hint">${t('Nobody yet. Be the first!', 'Todavía nadie. ¡Sé el primero!')}</p>`;
  const wins = id === WINS_BOARD, me = account.game.account!.id;
  const row = (place: number, name: string, score: number, own: boolean) =>
    `<tr${own ? ' class="me"' : ''}><td>${ordinal(place)}</td><td>${escape(name)}</td><td>${wins ? score : seconds(score, HZ, 2)}</td></tr>`;
  const rows = entries.map((e, i) => row(i + 1, e.name ?? '?', e.score, e.player === me));
  if (mine && !entries.some((e) => e.player === me)) rows.push(row(mine.place, account.runnerName ?? '', mine.score, true));
  return `<table class="records ranking"><thead><tr><th></th><th>${t('Runner', 'Corredor')}</th><th>${wins ? t('Wins', 'Victorias') : t('Time', 'Tiempo')}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}
