// Mesh2Play — developed by Serot.Dev — MIT License
// Text chat player to player: no chat server. Each screen checks every line it receives
// (real sender, length, flood, hidden characters, your filter) before showing it.
import { Chat } from '@mesh2play/mesh';
import { playground, type Player } from '../kit';

const BAD = /\b(idiot|tonto)\b/gi; // stand-in for your game's word list

playground(async (p: Player) => {
  const links = await p.join(); // the 3 connection steps of the first example
  const chat = new Chat({
    links,
    filter: (text) => text.replace(BAD, (w) => '*'.repeat(w.length)), // return null to drop the line
  });

  p.view.innerHTML = `
    <div class="lines" style="height:150px;overflow:auto;padding:6px;background:#0b0e14;border-radius:6px"></div>
    <form style="display:flex;gap:6px;margin-top:6px">
      <input style="flex:1;min-width:0" maxlength="280" placeholder="${p.t('Write and press Enter', 'Escribe y pulsa Intro')}">
      <button>${p.t('Send', 'Enviar')}</button>
      <button type="button" class="mute">${p.t('Mute the other', 'Silenciar al otro')}</button>
    </form>`;
  const lines = p.view.querySelector('.lines')!;
  const input = p.view.querySelector('input')!;
  const show = (name: string, color: string, text: string) => {
    const row = document.createElement('div');
    const who = Object.assign(document.createElement('b'), { textContent: `${name}: ` });
    who.style.color = color;
    row.append(who, document.createTextNode(text)); // text, never innerHTML: a line cannot inject markup
    lines.append(row);
    lines.scrollTop = lines.scrollHeight;
  };

  // Lines from others: they reach here only after the checks above.
  chat.onLine((l) => show(p.who(l.from).name, p.who(l.from).color, l.text));

  p.view.querySelector('form')!.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (text && chat.say('say', text))
      show(
        p.name,
        p.color,
        text.replace(BAD, (w) => '*'.repeat(w.length)),
      );
    else if (text)
      p.log(
        p.t(
          'not sent: too long, too fast, or nobody connected',
          'no enviado: muy largo, muy rápido o nadie conectado',
        ),
      );
    input.value = '';
  });

  let muted = false;
  p.view.querySelector('.mute')!.addEventListener('click', (e) => {
    muted = !muted;
    for (const peer of links.open) {
      if (muted) chat.mute(peer);
      else chat.unmute(peer);
    }
    (e.target as HTMLButtonElement).textContent = muted
      ? p.t('Unmute', 'Quitar silencio')
      : p.t('Mute the other', 'Silenciar al otro');
    p.log(
      muted
        ? p.t('you no longer see their lines', 'ya no ves sus mensajes')
        : p.t('you see their lines again', 'vuelves a ver sus mensajes'),
    );
  });
});
