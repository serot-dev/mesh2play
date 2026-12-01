// Mesh2Play — developed by Serot.Dev — MIT License
// World events on a calendar: a world boss every so often, double gold for a while. The calendar
// is data, and whether an event is on is a pure function of time, so every screen agrees without a
// single message — as long as they all use the same time. A device's own clock can be wrong by
// seconds or by days (players change it to skip waits), so each screen uses the hub's time
// (`HubClock`): measured once, then moved forward by the device's monotonic clock, which changing
// the date does not touch.
import { HubClock } from '@mesh2play/hub';
import { EventCalendar } from '@mesh2play/rules';
import { playground, type Player } from '../kit';

// Real dates, as a game ships them; the periods are short so the demo moves (hours and days in a game).
const SEC = 1000;
const START = Date.UTC(2026, 0, 1);
const calendar = new EventCalendar([
  { id: 'boss', start: START, duration: 15 * SEC, every: 40 * SEC },
  { id: 'gold_rush', start: START + 5 * SEC, duration: 10 * SEC, every: 25 * SEC, meta: { goldBp: 20000 } },
]);
const NAME: Record<string, [string, string]> = {
  boss: ['🐉 World boss', '🐉 Jefe de mundo'],
  gold_rush: ['💰 Double gold', '💰 Oro doble'],
};

playground(async (p: Player) => {
  p.view.innerHTML = `
    <div class="events" style="padding:8px;background:#0b0e14;border-radius:6px;min-height:70px;line-height:1.7"></div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:8px">
      <button class="gather">${p.t('Gather gold', 'Recoger oro')}</button> <b class="gold">0</b> 🪙
    </div>
    <label style="display:block;margin-top:8px">${p.t("This device's clock is wrong by", 'El reloj de este dispositivo va mal por')}
      <input class="skew" type="range" min="-20" max="20" step="1" value="0" /> <span class="skewv">0 s</span></label>
    <label style="display:block"><input class="shared" type="checkbox" checked /> ${p.t("Use the hub's time", 'Usar la hora del hub')}</label>`;
  const $ = <T extends HTMLElement>(c: string) => p.view.querySelector(`.${c}`) as T;

  // What a player can do to the date and time of their own device (only the demo's "own clock" uses it).
  let skew = 0;
  $<HTMLInputElement>('skew').oninput = (e) => {
    skew = Number((e.target as HTMLInputElement).value) * SEC;
    $('skewv').textContent = `${skew / SEC} s`;
  };
  const deviceClock = () => Date.now() + skew;

  const clock = new HubClock(p.game.hub!);
  await clock.sync(); // a few round trips to the hub; the fastest one is kept
  setInterval(() => void clock.sync().catch(() => {}), 60_000); // now and then, in case the hub's clock was corrected
  /** The time this screen uses: the hub's, or (to compare) the device's own. */
  const now = () => ($<HTMLInputElement>('shared').checked ? clock.now() : deviceClock());

  let gold = 0;
  $('gather').onclick = () => {
    const rush = calendar.occurrence('gold_rush', now());
    gold += rush ? Number(rush.def.meta?.goldBp ?? 10000) / 10000 : 1; // double during the rush
    $('gold').textContent = String(gold);
  };

  setInterval(() => {
    const t = now();
    $('events').innerHTML = ['boss', 'gold_rush']
      .map((id) => {
        const on = calendar.occurrence(id, t);
        const label = p.t(...NAME[id]!);
        if (on) return `<b>${label}: ${p.t('ON', 'ACTIVO')}</b> · ${p.t('ends in', 'termina en')} ${Math.ceil((on.endsAt - t) / SEC)} s`;
        const next = calendar.next(id, t);
        return `${label}: ${p.t('in', 'en')} ${next === undefined ? '—' : Math.ceil((next - t) / SEC)} s`;
      })
      .join('<br>');
    p.info(`${p.t('time', 'hora')} ${new Date(t).toISOString().slice(11, 21)} UTC · ±${Math.ceil(clock.uncertainty)} ms`);
  }, 200);
});
