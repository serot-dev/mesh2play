// Mesh2Play — developed by Serot.Dev — MIT License
// The page's styles, added from code so the game is one script (in the docs demo and with Vite alike).
// The game is a 16:9 picture that fits the window whole (a phone sideways included); text inside it
// scales with the picture (container units), like a console game on any screen.
const CSS = `
:root { color-scheme: dark; --gold: #ffd84d; --blue: #2b5bd7; --panel: rgba(12,16,26,.92); --line: #2a3446; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { display: grid; place-items: center; background: #05070c; color: #e4eaf3; font: 14px/1.45 system-ui, sans-serif; overflow: hidden; }
body.tests { display: block; overflow: auto; padding: 10px; }
.game { position: relative; width: min(100vw, calc(100vh * 16 / 9)); aspect-ratio: 16 / 9; overflow: hidden; container-type: size; background: #0a0d14; }
.game > canvas.backdrop { position: absolute; inset: 0; width: 100%; height: 100%; }
.game.playing > canvas.backdrop { visibility: hidden; }
#app { position: absolute; inset: 0; }
#players { display: grid; grid-template-columns: repeat(var(--n, 1), minmax(0, 1fr)); gap: 12px; }
@media (max-width: 700px) { #players { grid-template-columns: 1fr; } }

/* A race or a time trial: the stage fills the game; on the test page each player has its own. */
.player { position: absolute; inset: 0; }
#players .player { position: relative; border: 1px solid #1f2633; border-radius: 10px; overflow: hidden; background: #0f131c; }
.stage { position: relative; width: 100%; aspect-ratio: 16 / 9; container-type: size; outline: none; }
.stage > canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; }
.stage .layer { position: absolute; inset: 0; pointer-events: none; z-index: 2; }
.toast { position: absolute; left: 50%; top: 16cqh; transform: translateX(-50%); z-index: 4; padding: .4em 1em; border-radius: 999px; background: rgba(12,16,26,.85); border: 1px solid var(--line); font-size: clamp(11px, 1.8cqw, 15px); pointer-events: none; transition: opacity .4s; }
.toast.out { opacity: 0; }
.stage .layer > * { pointer-events: auto; }
.overlay { position: absolute; inset: 0; display: grid; place-items: center; padding: 3cqh; pointer-events: none; z-index: 3; }
.overlay[hidden] { display: none; }
.sheet { pointer-events: auto; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 2.4cqh 2.4cqw; max-width: 92%; max-height: 92%; overflow: auto; font-size: clamp(11px, 2cqw, 17px); }
.stage > .sheet { position: absolute; inset: 5%; z-index: 3; }
.sheet h3 { margin: 0 0 1.2cqh; font-size: 1.25em; }
.sheet table { border-collapse: collapse; width: 100%; }
.sheet th, .sheet td { padding: .35em .6em; text-align: left; border-bottom: 1px solid #1f2633; white-space: nowrap; }
.sheet tr.me td { color: var(--gold); font-weight: 600; }
.sheet td.coins { color: var(--gold); }
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 8px 10px; font-size: 13px; color: #a9b4c4; }
.bar .info { width: 100%; font-size: 12px; }

/* Screens: menus over the moving backdrop (or over the race picture). */
.screen { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2cqh; padding: 4cqh 4cqw; background: rgba(6,9,16,.55); font-size: clamp(11px, 2.1cqw, 18px); overflow: auto; }
.screen.clear { background: linear-gradient(transparent 30%, rgba(6,9,16,.6)); }
.screen h2 { margin: 0; font-size: 1.5em; }
.screen .top { position: absolute; top: 3cqh; left: 4cqw; right: 4cqw; display: flex; align-items: center; justify-content: space-between; gap: 1em; }
.panel { width: min(100%, 30em); background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 3cqh 3cqw; display: grid; gap: 1.4cqh; max-height: 100%; overflow: auto; }
.panel.wide { width: min(100%, 40em); }
.rooms { display: grid; gap: .8cqh; max-height: 45cqh; overflow: auto; }
.rooms > button { display: grid; grid-template-columns: 1fr auto auto; align-items: center; gap: 1.5cqw; text-align: left; }
.rooms .count { font-variant-numeric: tabular-nums; font-weight: 700; }
.rooms small { opacity: .75; }
.panel form { display: grid; gap: 1cqh; }
.panel label { display: grid; gap: .3em; color: #a9b4c4; }
input { font: inherit; color: inherit; background: #0a0d14; border: 1px solid #2c3648; border-radius: 8px; padding: .5em .7em; }
input:focus { outline: 2px solid var(--gold); }
.title { text-align: center; }
.title .hint { color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,.8); font-size: 1em; }
.title h1 { margin: 0 0 .2em; font-size: 3.4em; font-weight: 900; letter-spacing: .01em; color: #fff; text-shadow: 0 .08em 0 #1b2a52, 0 .18em .4em rgba(0,0,0,.5); }
.hint { color: #9aa6b8; font-size: .85em; margin: 0; }
.screen > .hint { max-width: 40em; text-align: center; }
.error { margin: 0; min-height: 1em; color: #ff8a8a; }
kbd { display: inline-block; padding: 0 .4em; border: 1px solid #3a4558; border-radius: 4px; background: #161c28; font: .85em/1.6 ui-monospace, monospace; }

/* Buttons: what has the focus (keys, gamepad) is lit in gold, like a console menu. */
button, select { font: inherit; color: inherit; background: #1a2130; border: 1px solid #2c3648; border-radius: 8px; padding: .45em .9em; cursor: pointer; }
button.main { background: var(--blue); border-color: var(--blue); color: #fff; font-weight: 700; }
button.big { font-size: 1.25em; padding: .6em 1.4em; }
button.link { background: none; border: none; color: #9aa6b8; text-decoration: underline; }
button:disabled { opacity: .45; cursor: default; }
button:focus { outline: none; }
button:focus-visible, button:focus, [data-nav]:focus { box-shadow: 0 0 0 3px var(--gold); }
button:hover:not(:disabled) { filter: brightness(1.15); }
.row { display: flex; gap: .7em; justify-content: flex-end; align-items: center; flex-wrap: wrap; }
.row.bottom { width: 100%; justify-content: space-between; }
.menu { display: grid; gap: 1.2cqh; }
.menu.narrow { width: 14em; margin: 2cqh auto 0; }
.tabs { display: flex; gap: .4em; }
.tabs button.on { border-color: var(--gold); color: var(--gold); }
.runner-name { font-weight: 800; font-size: 1.2em; }
.coins { color: var(--gold); font-weight: 700; }
.who { display: flex; align-items: center; gap: .5em; }
.tag { font-size: .7em; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; padding: .15em .5em; border-radius: .4em; background: rgba(255,255,255,.12); color: #cfd6e2; }
.notice { border: 1px solid rgba(255,207,64,.45); background: rgba(255,207,64,.08); border-radius: .6em; padding: .6em .8em; display: grid; gap: .5em; }
.notice p { margin: 0; font-size: .9em; }
button.link.quiet { font-size: .8em; opacity: .8; }

/* Main menu tiles. */
.tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2cqh 2cqw; width: min(100%, 36em); }
.tiles.three { grid-template-columns: repeat(3, minmax(0, 1fr)); width: min(100%, 48em); }
.tiles.three .tile { min-height: 8em; align-content: start; }
.switch { display: flex; gap: .4em; align-items: center; justify-content: center; }
.switch .link { padding: 0; }
.tile { display: grid; gap: .2em; text-align: left; padding: 1.2em 1.3em; border-radius: 14px; background: var(--panel); }
.tile b { font-size: 1.2em; }
.tile small { color: #9aa6b8; }
.tile.main small { color: #dfe7ff; }

/* Choose your runner. */
.select .runners { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 2cqw; width: 100%; max-width: 46em; }
.runner-card { display: grid; justify-items: center; gap: .3em; padding: 1cqh 1cqw 1.6cqh; border-radius: 14px; background: var(--panel); border: 2px solid var(--line); transition: transform .12s; }
.runner-card.on { border-color: var(--gold); transform: translateY(-1cqh); }
.runner-card canvas { width: 100%; max-width: 12em; aspect-ratio: 200 / 170; }
.runner-card b { font-size: 1.2em; }
.runner-card dl { display: grid; grid-template-columns: auto auto; gap: .15em .6em; margin: 0; font-size: .8em; align-items: center; }
.runner-card dt { color: #9aa6b8; text-align: right; }
.runner-card dd { margin: 0; display: flex; gap: 3px; }
.runner-card dd i { width: .9em; height: .55em; border-radius: 2px; background: var(--gold); }
.runner-card dd i.off { background: #2c3648; }
.runner-card small { color: #cfd8e6; font-size: .8em; text-align: center; }
.palette-row { display: flex; gap: .8em; }
.swatch { width: 2em; height: 2em; padding: 0; border-radius: 50%; border: 3px solid transparent; }
.swatch.on { border-color: #fff; }

/* The waiting room. */
.lobby .slots { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1.4cqh 1.4cqw; width: 100%; max-width: 44em; margin-top: 5cqh; }
.slot { display: grid; justify-items: center; padding: .5em; border-radius: 12px; background: var(--panel); border: 1px solid var(--line); }
.slot.me { border-color: var(--gold); }
.slot.empty { opacity: .45; }
.slot canvas { width: 70%; aspect-ratio: 90 / 80; }
.slot b { font-size: .95em; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slot small { color: #9aa6b8; font-size: .8em; }
.slot .bot-tools { display: flex; gap: .3em; margin-top: .2em; }
.slot .bot-tools:empty { display: none; }
.slot .bot-tools button { padding: .1em .5em; font-size: .75em; }
.lobby .row.bots { margin-top: 1.2cqh; align-items: center; }
.lobby .row.bots select { font: inherit; }
.code { display: inline-block; margin-left: .3em; padding: .1em .5em; border-radius: 8px; background: #1a2130; border: 1px solid var(--gold); color: var(--gold); letter-spacing: .15em; font-family: ui-monospace, monospace; }

/* Circuit cards (the vote, the time trial). */
.vote { display: flex; flex-wrap: wrap; justify-content: center; gap: 1.4cqw; margin: 1cqh 0; }
.vote > button { flex: 0 1 calc((100% - 2.8cqw) / 3); min-width: 0; }
.vote button { display: grid; gap: .3em; justify-items: center; padding: .6em; border-radius: 12px; }
.vote button.on { border-color: var(--gold); box-shadow: 0 0 0 2px var(--gold) inset; }
.vote canvas { width: 100%; border-radius: 6px; }
.vote small { color: var(--gold); }
.vote.big { width: min(100%, 50em); }

/* Profile. */
.stat-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1em; text-align: center; }
.stat-row b { display: block; font-size: 1.8em; }
.stat-row small { color: #9aa6b8; }
.records { width: 100%; border-collapse: collapse; }
.records th, .records td { text-align: left; padding: .3em .5em; border-bottom: 1px solid #1f2633; }
.spinner { width: 2.4em; height: 2.4em; margin: 0 auto; border-radius: 50%; border: .3em solid #2c3648; border-top-color: var(--gold); animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

/* The controls screen over the race or the profile. */
.stage > .sheet table, .screen > .sheet table { font-size: .9em; }
.screen > .sheet { position: absolute; inset: 5%; z-index: 3; }
.dot { display: inline-block; width: .7em; height: .7em; border-radius: 50%; }

/* On-screen buttons for phones and tablets. */
.touch { position: absolute; inset: auto 0 0 0; display: flex; justify-content: space-between; padding: 3cqh 3cqw; pointer-events: none; z-index: 1; }
.touch div { display: flex; gap: 2.5cqw; align-items: flex-end; }
.touch button { pointer-events: auto; width: 13cqh; height: 13cqh; min-width: 44px; min-height: 44px; border-radius: 50%; font-size: 5cqh; background: rgba(255,255,255,.16); border: 2px solid rgba(255,255,255,.35); user-select: none; -webkit-user-select: none; box-shadow: none; }
.touch .action { width: 11cqh; height: 11cqh; margin-bottom: 9cqh; }
#turn { display: none; }
@media (orientation: portrait) and (pointer: coarse) {
  #turn { display: grid; place-items: center; position: fixed; inset: 0; z-index: 9; background: #05070c; text-align: center; padding: 30px; font-size: 18px; }
}
`;

/** Adds the styles to the page once. */
export function addStyles(): void {
  const el = document.createElement('style');
  el.textContent = CSS;
  document.head.appendChild(el);
}
