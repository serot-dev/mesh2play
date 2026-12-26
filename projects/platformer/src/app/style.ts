// Mesh2Play — developed by Serot.Dev — MIT License
// The page's styles, added from code so the game is one script (in the docs demo and with Vite alike).
// The game fills the window, of any shape: a phone upright or sideways, a tablet, a computer, a wide
// monitor. Menus rearrange themselves for the space (container queries) and their text grows with
// it; the race picture keeps its 16:9 shape (see Stage), sharp on any display.
const CSS = `
:root { color-scheme: dark; --gold: #ffd84d; --blue: #2b5bd7; --panel: rgba(12,16,26,.92); --line: #2a3446; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { background: #05070c; color: #e4eaf3; font: 14px/1.45 system-ui, sans-serif; overflow: hidden; -webkit-tap-highlight-color: transparent; }
body.tests { display: block; overflow: auto; padding: 10px; }
.game { position: fixed; inset: 0; overflow: hidden; container-type: size; background: #0a0d14; }
.game > canvas.backdrop { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.game.playing > canvas.backdrop { visibility: hidden; }
#app { position: absolute; inset: 0; }
#players { display: grid; grid-template-columns: repeat(var(--n, 1), minmax(0, 1fr)); gap: 12px; }
@media (max-width: 700px) { #players { grid-template-columns: 1fr; } }

/* A room or a time trial: the stage fills the game; on the test page each player has its own. */
.player { position: absolute; inset: 0; }
#players .player { position: relative; border: 1px solid #1f2633; border-radius: 10px; overflow: hidden; background: #0f131c; }
.stage { position: absolute; inset: 0; overflow: hidden; container-type: size; outline: none; background: #05070c; }
#players .stage { position: relative; inset: auto; width: 100%; aspect-ratio: 16 / 9; }
.stage > canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; }
.stage .layer { position: absolute; inset: 0; pointer-events: none; z-index: 2; }
.toast { position: absolute; left: 50%; top: 16cqh; transform: translateX(-50%); z-index: 4; padding: .4em 1em; border-radius: 999px; background: rgba(12,16,26,.85); border: 1px solid var(--line); font-size: clamp(11px, 1.8cqw, 15px); pointer-events: none; transition: opacity .4s; }
.toast.out { opacity: 0; }
.stage .layer > * { pointer-events: auto; }
.overlay { position: absolute; inset: 0; display: grid; place-items: center; padding: 3cqh; pointer-events: none; z-index: 3; }
.overlay[hidden] { display: none; }
.sheet { pointer-events: auto; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: max(12px, 2.4cqh) max(12px, 2.4cqw); max-width: min(96%, 52em); max-height: 94%; overflow: auto; font-size: clamp(13px, min(1.9cqw, 3.2cqh), 24px); }
.stage > .sheet { position: absolute; inset: 5%; z-index: 3; }
.sheet h3 { margin: 0 0 1.2cqh; font-size: 1.25em; }
.sheet table { border-collapse: collapse; width: 100%; }
.sheet th, .sheet td { padding: .35em .6em; text-align: left; border-bottom: 1px solid #1f2633; white-space: nowrap; }
.sheet tr.me td { color: var(--gold); font-weight: 600; }
.sheet td.coins { color: var(--gold); white-space: nowrap; }
.sheet td.coins .picked { opacity: .8; font-size: .9em; }
.sheet table.results th { font-size: .75em; font-weight: 600; opacity: .7; padding-bottom: 4px; }
.sheet table.results th.coins { color: var(--gold); }
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 8px 10px; font-size: 13px; color: #a9b4c4; }
.bar .info { width: 100%; font-size: 12px; }
.netstats { position: absolute; left: 6px; bottom: 6px; z-index: 5; pointer-events: none; font: 11px/1.35 monospace; color: #cfe3ff; background: #000a; padding: 4px 6px; border-radius: 6px; white-space: pre; }

/* The corner: the settings gear, always there, and a speaker while the browser keeps the game silent. */
.corner { position: absolute; top: calc(6px + env(safe-area-inset-top)); right: calc(6px + env(safe-area-inset-right)); z-index: 15; display: flex; gap: 6px; }
.corner button { width: 40px; height: 40px; padding: 8px; border-radius: 50%; display: grid; place-items: center; background: rgba(12,16,26,.6); border: 1px solid var(--line); color: #c9d3e2; opacity: .8; }
.corner button:hover, .corner button:focus-visible { opacity: 1; }
.corner button[hidden] { display: none; }
.corner svg { width: 22px; height: 22px; }
.settings-layer { z-index: 20; background: rgba(6,9,16,.8); }
/* In a race on a computer the top of the picture is the race's own (its progress bar): the gear goes to the foot. */
@media not (pointer: coarse) { .game:has(.stage > .layer:empty) .corner { top: auto; bottom: calc(6px + env(safe-area-inset-bottom)); } }

/* Screens: menus over the moving backdrop (or over the race picture). */
.screen { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; justify-content: safe center; gap: max(10px, 2cqh); padding: max(14px, 4cqh) max(14px, 4cqw) calc(max(14px, 4cqh) + env(safe-area-inset-bottom)); background: rgba(6,9,16,.55); font-size: clamp(13px, min(1.9cqw, 3cqh), 26px); overflow: auto; }
.screen.clear { background: linear-gradient(transparent 30%, rgba(6,9,16,.6)); }
.screen h2 { margin: 0; font-size: 1.5em; }
.screen .top { position: absolute; top: 3cqh; left: 4cqw; right: calc(4cqw + 48px); display: flex; align-items: center; justify-content: space-between; gap: 1em; }
.panel { width: min(100%, 30em); background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 3cqh 3cqw; display: grid; gap: 1.4cqh; max-height: 100%; overflow: auto; }
.panel.wide { width: min(100%, 40em); }
/* Titles, notes and buttons of a panel or a sheet are centred; form fields and their notes stay left. */
.panel > h2, .sheet > h3 { text-align: center; }
.panel > .hint, .sheet > .hint, .panel > .error, [data-list] > p { text-align: center; }
.panel > .row, .sheet > .row { justify-content: center; }
.sheet > .menu { justify-items: stretch; min-width: min(100%, 16em); margin: 0 auto; }
.rooms { display: grid; gap: .8cqh; max-height: 45cqh; overflow: auto; }
.rooms > button { display: grid; grid-template-columns: 1fr auto auto; align-items: center; gap: 1.5cqw; text-align: left; }
.rooms .count { font-variant-numeric: tabular-nums; font-weight: 700; }
.rooms small { opacity: .75; }
.panel form { display: grid; gap: 1cqh; }
.panel label { display: grid; gap: .3em; color: #a9b4c4; }
input { font: inherit; color: inherit; background: #0a0d14; border: 1px solid #2c3648; border-radius: 8px; padding: .5em .7em; }
input:focus { outline: 2px solid var(--gold); }
button.danger { background: #3a1820; border-color: #7a2b3a; color: #ffd0d6; }
button.danger:hover, button.danger:focus-visible { background: #5a1f2c; }
.title { text-align: center; }
.title .hint { color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,.8); font-size: 1em; }
.title h1 { margin: 0 0 .2em; font-size: 3.4em; font-weight: 900; letter-spacing: .01em; color: #fff; text-shadow: 0 .08em 0 #1b2a52, 0 .18em .4em rgba(0,0,0,.5); }
.hint { color: #9aa6b8; font-size: .85em; margin: 0; }
.hint.ok { color: var(--gold); }
.screen > .hint { max-width: 40em; text-align: center; }
.error { margin: 0; min-height: 1em; color: #ff8a8a; }
kbd { display: inline-block; padding: 0 .4em; border: 1px solid #3a4558; border-radius: 4px; background: #161c28; font: .85em/1.6 ui-monospace, monospace; }

/* Buttons: what has the focus (keys, gamepad) is lit in gold, like a console menu. */
button, select { touch-action: manipulation; font: inherit; color: inherit; background: #1a2130; border: 1px solid #2c3648; border-radius: 8px; padding: .45em .9em; cursor: pointer; }
button.main { background: var(--blue); border-color: var(--blue); color: #fff; font-weight: 700; }
button.big { font-size: 1.25em; padding: .6em 1.4em; }
button.link { background: none; border: none; color: #9aa6b8; text-decoration: underline; }
button:disabled { opacity: .45; cursor: default; }
button:focus { outline: none; }
button:focus-visible, button:focus, [data-nav]:focus { box-shadow: 0 0 0 3px var(--gold); }
button:hover:not(:disabled) { filter: brightness(1.15); }
.row { display: flex; gap: .7em; justify-content: flex-end; align-items: center; flex-wrap: wrap; }
.row.bottom { width: 100%; justify-content: space-between; }
.row.center { justify-content: center; }
.menu { display: grid; gap: 1.2cqh; }
.menu.narrow { width: 14em; margin: 2cqh auto 0; }
.tabs { display: flex; flex-wrap: wrap; justify-content: center; gap: .4em; }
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
.menu-tiles > .tile.main:first-child { grid-column: 1 / -1; }
.menu-tiles > .tile:last-child:nth-child(even) { grid-column: 1 / -1; }
.settings .menu { min-width: min(100%, 22em); }
.settings .menu button { display: grid; gap: .1em; text-align: left; padding: .7em 1em; }
.settings .menu small { color: #9aa6b8; }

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
/* A medal on a circuit card: the best place reached there with the runner chosen. */
.vote button { position: relative; }
.badge { position: absolute; top: .35em; right: .35em; width: 1.7em; height: 1.7em; border-radius: 50%; display: grid; place-items: center; font-weight: 900; font-size: .85em; color: #2a1d05; box-shadow: 0 0 0 2px rgba(0,0,0,.35), inset 0 0 0 2px rgba(255,255,255,.35); }
.badge.gold { background: linear-gradient(135deg, #8a6410, #fff1a8 40%, #ffcf3a 60%, #b98a12); }
.badge.silver { background: linear-gradient(135deg, #66707d, #ffffff 40%, #c7d0dc 60%, #8a94a1); }
.badge.bronze { background: linear-gradient(135deg, #6e3d16, #f3bd88 40%, #c98a4b 60%, #8a5228); }

/* The shop: a card per colour of the body shown. */
.shop .top h2 { margin: 0; }
.shop .skins { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: max(8px, 1.2cqh) max(8px, 1.2cqw); width: min(100%, 42em); font-size: .85em; }
.skin { display: grid; justify-items: center; align-content: start; gap: .25em; padding: .6em .4em; border-radius: 12px; background: var(--panel); border: 1px solid var(--line); text-align: center; }
.skin canvas { width: 60%; max-width: 4.6em; aspect-ratio: 110 / 96; }
.skin b { font-size: .9em; }
.skin small { color: #9aa6b8; font-size: .75em; min-height: 2.4em; }
.skin button { padding: .3em .8em; font-size: .85em; }
.skin.worn { border-color: var(--gold); }
.skin .worn { color: var(--gold); font-weight: 700; }
.skin.medal:not(.mine) canvas { filter: brightness(.7) saturate(.8); }
.skin.medal.mine { animation: glow 2.4s ease-in-out infinite; }
.skin.medal.gold.mine { --glow: rgba(255,207,58,.55); border-color: #ffcf3a; }
.skin.medal.silver.mine { --glow: rgba(220,228,240,.5); border-color: #c7d0dc; }
.skin.medal.bronze.mine { --glow: rgba(201,138,75,.55); border-color: #c98a4b; }
@keyframes glow { 50% { box-shadow: 0 0 1.2em var(--glow); } }
@media (prefers-reduced-motion: reduce) { .skin.medal.mine { animation: none; } }
.skin.medal.gold { background: linear-gradient(160deg, rgba(255,207,58,.16), var(--panel) 60%); }
.skin.medal.silver { background: linear-gradient(160deg, rgba(199,208,220,.16), var(--panel) 60%); }
.skin.medal.bronze { background: linear-gradient(160deg, rgba(201,138,75,.18), var(--panel) 60%); }
.skin .progress { color: #e4eaf3; }
@container (max-width: 900px) { .shop .skins { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
@container (max-width: 560px) { .shop .skins { grid-template-columns: repeat(3, minmax(0, 1fr)); } .skin small { min-height: 0; } }
@container (max-width: 380px) { .shop .skins { grid-template-columns: repeat(2, minmax(0, 1fr)); } }

.unlocked { display: grid; gap: .4em; margin: .8em 0; }
.unlocked p { margin: 0; padding: .5em .8em; border-radius: .6em; border: 1px solid var(--gold); background: rgba(255,207,58,.12); color: var(--gold); font-weight: 700; }

/* Profile. */
.stat-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1em; text-align: center; }
.stat-row b { display: block; font-size: 1.8em; }
.stat-row small { color: #9aa6b8; }
.records { width: 100%; border-collapse: collapse; }
.records th, .records td { text-align: left; padding: .3em .5em; border-bottom: 1px solid #1f2633; }
.ranking td:last-child, .ranking th:last-child { text-align: right; font-variant-numeric: tabular-nums; }
.ranking .me { color: var(--gold); font-weight: 700; }
.google { display: grid; justify-items: center; gap: .4em; color-scheme: light; }
.google .hint { margin: 0; }
.spinner { width: 2.4em; height: 2.4em; margin: 0 auto; border-radius: 50%; border: .3em solid #2c3648; border-top-color: var(--gold); animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

/* The controls screen over the race or the profile. */
.stage > .sheet table, .screen > .sheet table { font-size: .9em; }
.screen > .sheet { position: absolute; inset: 5%; z-index: 3; }
.screen > .sheet, .stage > .sheet { background: #0c111b; box-shadow: 0 0 0 100vmax rgba(5,7,12,.55); }
.stage > .sheet.controls, .screen > .sheet.controls { inset: auto; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(94%, 46em); max-height: 92%; }
.sheet.controls td { white-space: normal; }
.sheet.controls td button.bound { padding: .25em .6em; margin: .15em .2em .15em 0; font: inherit; }
.sheet.controls td button.bound kbd { font: inherit; }
.sheet.controls td button.more { padding: .25em .55em; margin: .15em 0; opacity: .8; }
@container (max-width: 640px) {
  .sheet.controls table, .sheet.controls tbody, .sheet.controls tr, .sheet.controls th, .sheet.controls td { display: block; }
  .sheet.controls thead { display: none; }
  .sheet.controls tr { padding: .5em 0; border-bottom: 1px solid #1f2633; }
  .sheet.controls th, .sheet.controls td { border: none; padding: .15em 0; white-space: normal; }
  .sheet.controls td::before { content: attr(data-label) ": "; color: #9aa6b8; }
}
.dot { display: inline-block; width: .7em; height: .7em; border-radius: 50%; }

/* Sound settings: a volume of ten steps and a switch per row. */
.stage > .sheet.sound, .screen > .sheet.sound { inset: auto; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(94%, 36em); max-height: 92%; }
.sound .sound-row { display: grid; grid-template-columns: 1fr auto auto auto 7.5em; align-items: center; gap: .6em; margin: .7em 0; }
.sound .level { display: flex; gap: 3px; }
.sound .level i { width: .7em; height: 1.2em; border-radius: 2px; background: #2c3648; }
.sound .level i.on { background: var(--gold); }
.sound .sound-row button[data-do=up], .sound .sound-row button[data-do=down] { width: 2.2em; padding: .3em 0; font-weight: 800; }
.sound .switch.on { border-color: var(--gold); color: var(--gold); }
@container (max-width: 560px) {
  .sound .sound-row { grid-template-columns: auto 1fr auto; grid-template-areas: "name name switch" "down level up"; }
  .sound .sound-name { grid-area: name; }
  .sound .switch { grid-area: switch; }
  .sound [data-do=down] { grid-area: down; }
  .sound .level { grid-area: level; justify-content: center; }
  .sound [data-do=up] { grid-area: up; }
}

/* On-screen buttons for phones and tablets: only in a race, where the stage put them (see Stage). */
.touch { position: absolute; display: none; justify-content: space-between; align-items: flex-end; pointer-events: none; z-index: 1; --btn: clamp(52px, min(12cqw, 16cqh), 92px); }
.stage[data-touch=over] .touch, .stage[data-touch=below] .touch, .stage[data-touch=sides] .touch { display: flex; }
.stage.menu .touch { display: none; }
.stage[data-touch=over] .touch { left: var(--pic-left); right: calc(100% - var(--pic-right)); bottom: calc(100% - var(--pic-bottom)); padding: 3cqh 3cqw; }
.stage[data-touch=below] .touch { left: 0; right: 0; top: var(--pic-bottom); bottom: 0; align-items: center; padding: 12px max(18px, 6cqw) calc(12px + env(safe-area-inset-bottom)); --btn: clamp(60px, min(21cqw, 15cqh), 108px); }
.stage[data-touch=sides] .touch { inset: 0; padding: 0 max(8px, env(safe-area-inset-left)) calc(14px + env(safe-area-inset-bottom)); --btn: clamp(52px, min(calc((var(--side) - 26px) / 2.2), 18cqh), 88px); }
.touch div { display: flex; gap: calc(var(--btn) * .2); align-items: flex-end; }
.touch button { pointer-events: auto; width: var(--btn); height: var(--btn); border-radius: 50%; font-size: calc(var(--btn) * .38); padding: 0; background: rgba(255,255,255,.16); border: 2px solid rgba(255,255,255,.35); user-select: none; -webkit-user-select: none; box-shadow: none; touch-action: none; }
.stage[data-touch=below] .touch button, .stage[data-touch=sides] .touch button { background: #1a2130; border-color: #34405a; }
.touch .action { width: calc(var(--btn) * .86); height: calc(var(--btn) * .86); margin-bottom: calc(var(--btn) * .7); }
.stage[data-touch=below] .touch .action { margin-bottom: calc(var(--btn) * .9); }

/* Small and odd-shaped screens: the menus rearrange themselves. */
@container (max-width: 640px) or (max-height: 520px) {
  .screen .top { position: static; width: 100%; flex-wrap: wrap; padding-right: 46px; }
  .lobby .slots { margin-top: 0; }
}
@container (max-width: 560px) {
  .tiles, .tiles.three { grid-template-columns: minmax(0, 1fr); }
  .tiles.three .tile { min-height: 0; }
  .tile { padding: .9em 1.1em; }
  .vote > button { flex-basis: calc((100% - 1.4cqw) / 2); }
  .lobby .slots { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .slot { grid-template-columns: 3.2em 1fr; grid-template-areas: "fig name" "fig state" "fig tools"; justify-items: start; text-align: left; column-gap: .5em; }
  .slot canvas { grid-area: fig; width: 100%; align-self: center; }
  .slot b { grid-area: name; }
  .slot small { grid-area: state; }
  .slot .bot-tools { grid-area: tools; }
  .row.bottom { justify-content: center; }
  .select .row.bottom .hint { display: none; }
  .stat-row b { font-size: 1.4em; }
}
@container (max-width: 640px) {
  .select .runners { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .runner-card { grid-template-columns: 30% 1fr; grid-template-areas: "fig name" "fig stats" "fig perk"; justify-items: start; text-align: left; column-gap: 1em; padding: .6em .9em; }
  .runner-card.on { transform: none; }
  .runner-card canvas { grid-area: fig; align-self: center; }
  .runner-card b { grid-area: name; }
  .runner-card dl { grid-area: stats; }
  .runner-card small { grid-area: perk; text-align: left; }
}
@container (max-height: 520px) {
  .runner-card canvas { max-width: 8em; }
  .runner-card small { display: none; }
  .slot { padding: .3em; }
  .slot canvas { width: 46%; }
  .lobby .slots { gap: 6px; }
  .rooms { max-height: none; }
  .title h1 { font-size: 2.6em; }
}
@container (max-height: 360px) {
  .runner-card dl { display: none; }
  .vote canvas { display: none; }
}
`;

/** Adds the styles to the page once. */
export function addStyles(): void {
  const el = document.createElement('style');
  el.textContent = CSS;
  document.head.appendChild(el);
}
