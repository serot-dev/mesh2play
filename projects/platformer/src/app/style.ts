// Mesh2Play — developed by Serot.Dev — MIT License
// The page's styles, added from code so the game is one script (in the docs demo and with Vite alike).
const CSS = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; padding: 10px; background: #0a0d14; color: #dfe6f0; font: 14px/1.5 system-ui, sans-serif; }
h1 { margin: 0 0 4px; font-size: 17px; }
.intro { margin: 0 0 10px; color: #a9b4c4; }
#players { display: grid; grid-template-columns: repeat(var(--n, 1), minmax(0, 1fr)); gap: 12px; }
@media (max-width: 700px) { #players { grid-template-columns: 1fr; } }
.player { border: 1px solid #1f2633; border-radius: 10px; background: #0f131c; overflow: hidden; outline: none; }
.player:focus-visible, .player:focus-within { border-color: #3b6fd6; }
.player header { display: flex; align-items: center; gap: 8px; padding: 6px 10px; background: #121722; border-bottom: 1px solid #1f2633; }
.player header small { margin-left: auto; color: #8b96a8; }
.dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; }
.stage { position: relative; }
.stage canvas { display: block; width: 100%; height: auto; touch-action: none; }
.overlay { position: absolute; inset: 0; display: grid; place-items: center; padding: 10px; pointer-events: none; }
.overlay[hidden] { display: none; }
.sheet { pointer-events: auto; background: rgba(12,16,24,.92); border: 1px solid #2a3446; border-radius: 10px; padding: 12px 16px; max-width: 94%; max-height: 94%; overflow: auto; }
.stage > .sheet { position: absolute; inset: 6%; z-index: 2; background: #0c1018; }
.sheet h3 { margin: 0 0 8px; font-size: 16px; }
.sheet p { margin: 4px 0; }
.sheet table { border-collapse: collapse; width: 100%; }
.sheet th, .sheet td { padding: 4px 8px; text-align: left; border-bottom: 1px solid #1f2633; white-space: nowrap; }
.sheet tr.me td { color: #ffd84d; font-weight: 600; }
.hint { color: #8b96a8; font-size: 13px; }
kbd { display: inline-block; padding: 0 6px; border: 1px solid #3a4558; border-radius: 4px; background: #161c28; font: 12px/1.6 ui-monospace, monospace; }
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 10px; }
.bar details { width: 100%; color: #a9b4c4; }
.bar details label { display: block; margin: 4px 0; }
.bar details input[type=range] { width: 100%; }
button, select { font: inherit; color: inherit; background: #1a2130; border: 1px solid #2c3648; border-radius: 6px; padding: 4px 10px; cursor: pointer; }
button.main { background: #2b5bd7; border-color: #2b5bd7; color: #fff; font-weight: 600; }
button:disabled { opacity: .45; cursor: default; }
.row { display: flex; gap: 8px; justify-content: flex-end; margin-top: 10px; }
.info { padding: 0 10px 4px; color: #8b96a8; font-size: 12px; }
.log { margin: 0; padding: 0 10px 8px; color: #8b96a8; font: 12px/1.4 ui-monospace, monospace; white-space: pre-wrap; }
.touch { position: absolute; inset: auto 0 0 0; display: flex; justify-content: space-between; padding: 10px; pointer-events: none; }
.touch div { display: flex; gap: 10px; }
.touch .action { align-self: flex-end; width: 56px; height: 56px; font-size: 22px; }
.touch button { pointer-events: auto; width: 64px; height: 64px; border-radius: 50%; font-size: 26px; background: rgba(255,255,255,.16); border: 2px solid rgba(255,255,255,.35); user-select: none; -webkit-user-select: none; }
#turn { display: none; }
@media (orientation: portrait) and (pointer: coarse) {
  #turn { display: grid; place-items: center; position: fixed; inset: 0; z-index: 9; background: #0a0d14; text-align: center; padding: 30px; font-size: 18px; }
}
#invite { margin: 0 0 10px; color: #a9b4c4; }
#invite code { user-select: all; }
`;

/** Adds the styles to the page once. */
export function addStyles(): void {
  const el = document.createElement('style');
  el.textContent = CSS;
  document.head.appendChild(el);
}
