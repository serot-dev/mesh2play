// Mesh2Play — developed by Serot.Dev — MIT License
// Voice that fades with distance. The audio goes straight from one player to the other (WebRTC),
// using the same signaling as the game, so there is no voice server to pay for. Each screen sets
// how loud the other player sounds from how far apart they are (`proximityVolume`, which fades as
// sound does: quickly near, slowly far) and from which side (left or right speaker), and
// push-to-talk is `voice.mute`. So that the demo works without a microphone, each player's
// "voice" is a tone made in the page; the microphone is one option away.
import { VoiceChat, proximityVolume } from '@mesh2play/net';
import { PointerTarget } from '../../shared/pointer';
import { playground, type Player } from '../kit';

const W = 320, H = 200;
const NEAR = 30, FAR = 180; // full volume up to 30 px, silent from 180 px (the map is 320 × 200)

playground(async (p: Player) => {
  p.view.innerHTML = `
    <canvas width="${W}" height="${H}" style="width:100%;background:#0b0e14;border-radius:6px;cursor:crosshair"></canvas>
    <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:8px">
      <select class="source">
        <option value="tone">${p.t('Voice: a tone made in the page', 'Voz: un tono hecho en la página')}</option>
        <option value="mic">${p.t('Voice: my microphone', 'Voz: mi micrófono')}</option>
      </select>
      <button class="start">🎙️ ${p.t('Start voice', 'Activar voz')}</button>
      <button class="mute" disabled>🔇 ${p.t('Mute', 'Silenciar')}</button>
      <label><input class="hear" type="checkbox" /> 🔈 ${p.t('Play what I hear', 'Reproducir lo que oigo')}</label>
    </div>
    <div class="meter" style="margin-top:8px;font-family:monospace"></div>`;
  const $ = <T extends HTMLElement>(c: string) => p.view.querySelector(`.${c}`) as T;
  const canvas = p.view.querySelector('canvas')!;
  const ctx = canvas.getContext('2d')!;

  // Positions: click to walk there; each screen sends its own and draws the other's.
  const me = { x: p.name === 'Ana' ? 120 : 200, y: 100 }; // close enough to hear each other at first
  let other: { x: number; y: number } | null = null;
  const pointer = new PointerTarget(canvas, W, H);
  const links = await p.join(); // the 3 connection steps of the first example
  links.onMessage((_from, m) => {
    const v = m as { t?: string; x?: unknown; y?: unknown };
    if (v?.t === 'pos' && Number.isFinite(v.x) && Number.isFinite(v.y)) other = { x: Number(v.x), y: Number(v.y) };
  });
  links.onStatus((peer, s) => s === 'open' && links.send(peer, { t: 'pos', ...me }));

  // ---- Voice ----
  let voice: VoiceChat | null = null;
  let audio: AudioContext | null = null;
  const heard = new Map<string, { gain: GainNode; pan: StereoPannerNode; meter: AnalyserNode }>();
  const distance = () => (other ? Math.hypot(other.x - me.x, other.y - me.y) : Infinity);

  /** The demo's "voice": a tone that pulses, different for each player. */
  const tone = (ac: AudioContext): MediaStream => {
    const osc = ac.createOscillator();
    osc.frequency.value = p.name === 'Ana' ? 330 : 440;
    const pulse = ac.createGain();
    const lfo = ac.createOscillator();
    lfo.frequency.value = 2;
    const depth = ac.createGain();
    depth.gain.value = 0.3;
    lfo.connect(depth).connect(pulse.gain);
    pulse.gain.value = 0.5;
    const out = ac.createMediaStreamDestination();
    osc.connect(pulse).connect(out);
    osc.start();
    lfo.start();
    return out.stream;
  };

  $('start').onclick = async () => {
    $<HTMLButtonElement>('start').disabled = true;
    audio = new AudioContext(); // after a click: browsers only play sound once the player has interacted
    const stream =
      $<HTMLSelectElement>('source').value === 'mic'
        ? await navigator.mediaDevices.getUserMedia({ audio: true }) // needs HTTPS and the player's permission
        : tone(audio);
    voice = new VoiceChat({
      signaler: p.signaler()!, // the game's signaling: voice signals are kept apart
      me: p.me,
      stream,
      onStream: (peer, s) => {
        // Chrome only feeds a remote stream to Web Audio when an element is playing it too (muted).
        const el = new Audio();
        el.muted = true;
        el.srcObject = s;
        void el.play().catch(() => {});
        // voice → volume (distance) → left/right (direction) → meter → speakers (if ticked)
        const gain = audio!.createGain();
        gain.gain.value = 0;
        const pan = audio!.createStereoPanner();
        const meter = audio!.createAnalyser();
        audio!.createMediaStreamSource(s).connect(gain).connect(pan).connect(meter);
        if ($<HTMLInputElement>('hear').checked) meter.connect(audio!.destination);
        heard.set(peer, { gain, pan, meter });
        p.log(`🎧 ${p.t('hearing', 'oigo a')} ${p.who(peer).name}`);
      },
      onLeave: (peer) => heard.delete(peer),
    });
    voice.join(links.open); // only players you join can talk to you
    setInterval(() => voice!.join(links.open), 2000); // and whoever arrives later
    $<HTMLButtonElement>('mute').disabled = false;
  };
  $('mute').onclick = () => {
    voice?.mute(!voice.isMuted);
    $('mute').textContent = voice?.isMuted ? `🎙️ ${p.t('Unmute', 'Activar micro')}` : `🔇 ${p.t('Mute', 'Silenciar')}`;
  };
  $<HTMLInputElement>('hear').onchange = (e) => {
    for (const { meter } of heard.values()) {
      meter.disconnect();
      if ((e.target as HTMLInputElement).checked && audio) meter.connect(audio.destination);
    }
  };

  // ---- Every frame: move, send my position, set the volume, draw ----
  let sent = '', sentAt = 0;
  const data = new Float32Array(256);
  const frame = () => {
    if (pointer.target) {
      const dx = pointer.target.x - me.x, dy = pointer.target.y - me.y, d = Math.hypot(dx, dy);
      if (d <= 3) {
        Object.assign(me, pointer.target);
        pointer.clear();
      } else {
        me.x += (dx / d) * 3;
        me.y += (dy / d) * 3;
      }
    }
    // While moving, positions go unreliable (a lost one is replaced by the next); twice a second
    // one goes reliable, so where a player stopped always arrives.
    const pos = `${Math.round(me.x)},${Math.round(me.y)}`;
    const now = performance.now();
    if (pos !== sent || now - sentAt > 500) {
      links.broadcast({ t: 'pos', x: me.x, y: me.y }, { reliable: now - sentAt > 500 });
      if (now - sentAt > 500) sentAt = now;
      sent = pos;
    }
    const d = distance();
    const volume = proximityVolume(d, NEAR, FAR); // the closer, the louder (as sound fades in the real world)
    // From which side: fully left or right only when the other is straight to that side; never
    // all in one ear (0.8), as a real voice also reaches the other ear.
    const side = other && d > 0 ? Math.max(-1, Math.min(1, (other.x - me.x) / Math.max(d, NEAR))) * 0.8 : 0;
    let level = 0;
    for (const { gain, pan, meter } of heard.values()) {
      // Glide to the new values (about 50 ms) instead of jumping every frame, which clicks.
      gain.gain.setTargetAtTime(volume, audio!.currentTime, 0.05);
      pan.pan.setTargetAtTime(side, audio!.currentTime, 0.05);
      meter.getFloatTimeDomainData(data);
      level = Math.max(level, Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length));
    }
    // Decibels, as the ear hears loudness: every -6 dB sounds about half as loud.
    const db = level > 0 ? Math.round(20 * Math.log10(level)) : -Infinity;
    const bars = Math.max(0, Math.min(10, Math.round((db + 60) / 6))); // -60 dB … 0 dB
    const where = Math.abs(side) < 0.15 ? p.t('centre', 'centro') : side < 0 ? p.t('left', 'izquierda') : p.t('right', 'derecha');
    $('meter').textContent = voice
      ? `${p.t('volume', 'volumen')} ${Math.round(volume * 100)}% · ${where} · ${p.t('hearing', 'oigo')} ${'█'.repeat(bars).padEnd(10, '·')} ` +
        (db < -60 ? p.t('silence', 'silencio') : `${db} dB`)
      : p.t('Press Start voice on both players', 'Pulsa Activar voz en los dos jugadores');
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#232a38';
    for (const r of [NEAR, FAR]) {
      ctx.beginPath();
      ctx.arc(me.x, me.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    const dot = (x: number, y: number, color: string, ring: boolean) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fill();
      if (ring) {
        ctx.strokeStyle = '#fff';
        ctx.stroke();
      }
    };
    if (other) dot(other.x, other.y, p.who(links.open[0] ?? '').color, false);
    dot(me.x, me.y, p.color, true);
    requestAnimationFrame(frame);
  };
  frame();
});
