// Mesh2Play — developed by Serot.Dev — MIT License
// Platform Race. By default the page holds several players side by side (2, or `?players=1…8`),
// each a complete client with its own account and links, talking over real WebRTC through a hub
// that runs inside the page. With `?hub=https://your-hub` the page is ONE player on that hub: open
// the same link (it carries `&room=`) on other devices to race between them.
import { BODY_IDS } from './rules/bodies';
import { RacePanel } from './app/panel';
import { pageHub } from './app/net';
import { addStyles } from './app/style';
import { t } from './app/i18n';
import { VERSION } from '@mesh2play/core';

const NAMES = ['Ana', 'Ben', 'Cai', 'Dan', 'Eva', 'Fer', 'Gal', 'Hugo'];
const COLORS = ['#5ed6f0', '#f0a35e', '#9be07a', '#d98cf0', '#f06a7a', '#f0e05e', '#7a8cf0', '#5ef0b4'];

addStyles();
const q = new URLSearchParams(location.search);
const remote = q.get('hub');
const room = q.get('room') ?? `race-${crypto.randomUUID().slice(0, 8)}`;
const count = remote ? 1 : Math.max(1, Math.min(8, Number(q.get('players') ?? 2) || 2));
const touch = q.get('touch') === '1' || matchMedia('(pointer: coarse)').matches;

document.documentElement.lang = t('en', 'es');
document.title = t('Platform Race · Mesh2Play', 'Carrera de plataformas · Mesh2Play');
document.body.innerHTML = `
  <div id="turn">${t('Turn your phone sideways to race.', 'Gira el móvil para correr.')}</div>
  <h1>${t('Platform Race', 'Carrera de plataformas')} <small class="hint">Mesh2Play ${VERSION}</small></h1>
  <p class="intro">${
    remote
      ? t(
          'You are one player on the hub. Share the link below to race with other devices.',
          'Eres un jugador en el hub. Comparte el enlace de abajo para correr con otros dispositivos.',
        )
      : count === 1
        ? t(
            'This player is a complete client, with its own account and keys, talking to a hub that runs inside the page. Arrows or A/D to run, Space to jump, or a gamepad. Add players with ?players=2…8.',
            'Este jugador es un cliente completo, con su cuenta y sus claves, que habla con un hub que funciona dentro de la página. Flechas o A/D para correr, Espacio para saltar, o un mando. Añade jugadores con ?players=2…8.',
          )
        : t(
            `The ${count} players are on this page: each is a complete client, with its own account and keys, connected to the others over real WebRTC through a hub that runs inside the page. Click a player to control it: arrows or A/D to run, Space to jump, or a gamepad.`,
            `Los ${count} jugadores están en esta página: cada uno es un cliente completo, con su cuenta y sus claves, conectado a los demás por WebRTC real a través de un hub que funciona dentro de la página. Haz clic en un jugador para controlarlo: flechas o A/D para correr, Espacio para saltar, o un mando.`,
          )
  }</p>
  <p id="invite" hidden>${t('Invite link', 'Enlace de invitación')}: <code></code></p>
  <div id="players"></div>`;

if (remote) {
  const link = new URL(location.href);
  link.searchParams.set('room', room);
  history.replaceState(null, '', link);
  const invite = document.getElementById('invite')!;
  invite.hidden = false;
  invite.querySelector('code')!.textContent = link.href;
}

const grid = document.getElementById('players')!;
grid.style.setProperty('--n', String(Math.min(count, 2)));
const hub = remote ? { url: remote } : pageHub();
const panels: RacePanel[] = [];
for (let i = 0; i < count; i++) {
  const n = remote ? crypto.getRandomValues(new Uint32Array(1))[0]! % NAMES.length : i;
  const panel = new RacePanel({
    hub,
    room,
    name: NAMES[n]!,
    color: COLORS[n]!,
    body: BODY_IDS[i % BODY_IDS.length]!,
    pad: count === 1 ? 'any' : i,
    keep: !!remote,
    touch,
  });
  grid.appendChild(panel.el);
  panels.push(panel);
  void panel.join().catch((e: unknown) => panel.fail(e));
}
panels[0]?.el.focus();

const loop = (now: number) => {
  for (const p of panels) p.frame(now);
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);
