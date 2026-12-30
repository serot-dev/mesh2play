// Mesh2Play — developed by Serot.Dev — MIT License
// Voice that fades with distance. The audio goes straight from one player to the other (WebRTC),
// using the same signaling as the game, so there is no voice server to pay for. Each screen sets
// how loud the other player sounds from how far apart they are (`proximityVolume`, which fades as
// sound does: quickly near, slowly far) and from where (the browser's 3D audio, HRTF: left, right,
// in front, behind; best with headphones), and push-to-talk is `voice.mute`. So that the demo works
// without a microphone, each player's "voice" is a tone made in the page; the microphone is one
// option away, with the browser's three voice filters to switch on and off.
import { VoiceChat, proximityVolume } from '@mesh2play/weave';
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
    <div class="mic" style="display:none;margin-top:8px;padding:8px;background:#0b0e14;border-radius:6px;line-height:1.6">
      ⚠ ${p.t(
        'On one computer both players use the same microphone and speakers: wear headphones. With two devices it is the real test.',
        'En un mismo ordenador los dos jugadores usan el mismo micrófono y altavoces: usa auriculares. Con dos dispositivos es la prueba real.',
      )}<br>
      ${p.t('Browser voice filters (applied when voice starts):', 'Filtros de voz del navegador (se aplican al activar la voz):')}
      <label><input class="ec" type="checkbox" checked /> ${p.t('echo cancellation', 'cancelación de eco')}</label>
      <label><input class="ns" type="checkbox" checked /> ${p.t('noise suppression', 'supresión de ruido')}</label>
      <label><input class="agc" type="checkbox" checked /> ${p.t('automatic gain', 'ganancia automática')}</label>
    </div>
    <div class="meter" style="margin-top:8px;font-family:monospace"></div>`;
  const $ = <T extends HTMLElement>(c: string) => p.view.querySelector(`.${c}`) as T;
  const canvas = p.view.querySelector('canvas')!;
  const ctx = canvas.getContext('2d')!;

  // Positions: click to walk there; each screen sends its own and draws the other's.
  const me = { x: p.name === 'Ana' ? 120 : 200, y: 100 }; // close enough to hear each other at first
  let other: { x: number; y: number } | null = null;
  const pointer = new PointerTarget(canvas, W, H);
  const links = await p.join(); // direct links with the others
  links.onMessage((_from, m) => {
    const v = m as { t?: string; x?: unknown; y?: unknown };
    if (v?.t === 'pos' && Number.isFinite(v.x) && Number.isFinite(v.y)) other = { x: Number(v.x), y: Number(v.y) };
  });
  links.onStatus((peer, s) => s === 'open' && links.send(peer, { t: 'pos', ...me }));

  // ---- Voice ----
  let voice: VoiceChat | null = null;
  let audio: AudioContext | null = null;
  // Per voice heard: the muted element Chrome needs (kept, or it could be collected), and the chain.
  const heard = new Map<string, { el: HTMLAudioElement; gain: GainNode; place: PannerNode; meter: AnalyserNode }>();
  const checked = (c: string) => $<HTMLInputElement>(c).checked;
  $<HTMLSelectElement>('source').onchange = (e) =>
    ($('mic').style.display = (e.target as HTMLSelectElement).value === 'mic' ? '' : 'none');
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

  let stream: MediaStream | null = null;
  let rejoin: ReturnType<typeof setInterval> | undefined;
  /** Stops voice: closes the calls, the microphone and the audio (Start again to try other filters). */
  const stop = () => {
    clearInterval(rejoin);
    voice?.close();
    for (const t of stream?.getTracks() ?? []) t.stop();
    for (const h of heard.values()) h.el.srcObject = null;
    heard.clear();
    void audio?.close();
    [voice, stream, audio] = [null, null, null];
    $('start').textContent = `🎙️ ${p.t('Start voice', 'Activar voz')}`;
    $<HTMLButtonElement>('mute').disabled = true;
  };
  $('start').onclick = async () => {
    if (voice) return stop();
    audio = new AudioContext(); // after a click: browsers only play sound once the player has interacted
    $<HTMLButtonElement>('start').disabled = true; // until the player answers about the microphone
    try {
      stream =
        $<HTMLSelectElement>('source').value === 'mic'
          ? // Needs HTTPS and the player's permission. The three filters are on by default in browsers;
            // they help with speakers and noisy rooms, and can clip a voice (switch them off to compare).
            await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: checked('ec'), noiseSuppression: checked('ns'), autoGainControl: checked('agc') },
            })
          : tone(audio);
    } catch {
      p.log(p.t('No microphone: the browser or the player refused it.', 'Sin micrófono: lo ha denegado el navegador o el jugador.'));
      return stop();
    } finally {
      $<HTMLButtonElement>('start').disabled = false;
    }
    $('start').textContent = `⏹ ${p.t('Stop voice', 'Parar voz')}`;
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
        // voice → volume (distance) → 3D place (direction) → meter → speakers (if ticked)
        const gain = audio!.createGain();
        gain.gain.value = 0;
        // HRTF: the browser's 3D audio, as heard by a head (left, right, in front, behind). Its own
        // fading is off (rolloffFactor 0): the volume is proximityVolume's, set on `gain`.
        const place = new PannerNode(audio!, { panningModel: 'HRTF', distanceModel: 'linear', rolloffFactor: 0 });
        const meter = audio!.createAnalyser();
        audio!.createMediaStreamSource(s).connect(gain).connect(place).connect(meter);
        if (checked('hear')) meter.connect(audio!.destination);
        heard.get(peer)?.el.pause();
        heard.set(peer, { el, gain, place, meter });
        p.log(`🎧 ${p.t('hearing', 'oigo a')} ${p.who(peer).name}`);
      },
      onLeave: (peer) => heard.delete(peer),
    });
    voice.join(links.open); // only players you join can talk to you
    rejoin = setInterval(() => voice?.join(links.open), 2000); // and whoever arrives later (already joined: nothing happens)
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
    // Where the other player is, seen from me: right is +x, and up the screen is in front of me
    // (the listener faces -z). The scale does not matter for the direction.
    const rel = other ? { x: (other.x - me.x) / NEAR, z: (other.y - me.y) / NEAR } : { x: 0, z: -1 };
    const side = d > 0 && other ? (other.x - me.x) / Math.max(d, NEAR) : 0;
    let level = 0;
    for (const { gain, place, meter } of heard.values()) {
      // Glide to the new values (about 50 ms) instead of jumping every frame, which clicks.
      const at = audio!.currentTime;
      gain.gain.setTargetAtTime(volume, at, 0.05);
      place.positionX.setTargetAtTime(rel.x, at, 0.05);
      place.positionZ.setTargetAtTime(rel.z, at, 0.05);
      meter.getFloatTimeDomainData(data);
      level = Math.max(level, Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length));
    }
    // Decibels, as the ear hears loudness: every -6 dB sounds about half as loud.
    const db = level > 0 ? Math.round(20 * Math.log10(level)) : -Infinity;
    const bars = Math.max(0, Math.min(10, Math.round((db + 60) / 6))); // -60 dB … 0 dB
    const where = Math.abs(side) < 0.2 ? p.t('centre', 'centro') : side < 0 ? p.t('left', 'izquierda') : p.t('right', 'derecha');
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
