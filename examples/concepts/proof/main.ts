// Mesh2Play — developed by Serot.Dev — MIT License
// Proof-of-Play: a result nobody can fake. Every action is signed with its player's device key
// and sent to everyone. When the race ends, each player asks the others to judge its score: they
// replay the signed actions with the same rules and sign the result only if it matches. The hub
// records a result (here, a leaderboard score) only with the judges' signatures, and never lets a
// player judge itself. A claimed score that is not what the actions add up to gets no signatures.
import { HubClock, type ReceiptSubmission } from '@mesh2play/hub';
import { signInput, signReceipt, verifyInput, type Receipt, type ReceiptSignature, type SignedInput } from '@mesh2play/trust';
import { playground, type Player } from '../kit';

const TICK = 50; // ms: the race's time is counted in ticks of the hub's clock
const RACE = 200; // ticks: 10 seconds
const GAP = 3; // the rules: a tap counts only 3 ticks (150 ms) after the last one that counted
const BOARD = 'tap-race';

/** The rules: what a player's signed taps add up to. Every judge runs exactly this. */
function score(player: string, taps: readonly SignedInput[]): number {
  let n = 0, lastSeq = -1, lastTick = -Infinity, lastCounted = -Infinity;
  for (const tap of [...taps].sort((a, b) => a.seq - b.seq)) {
    if (tap.player !== player || !verifyInput(tap)) continue; // forged or someone else's: ignored
    if (tap.seq <= lastSeq || tap.tick < lastTick || tap.tick < 0 || tap.tick >= RACE) continue;
    lastSeq = tap.seq;
    lastTick = tap.tick;
    if (tap.input === 'tap' && tap.tick - lastCounted >= GAP) {
      n++;
      lastCounted = tap.tick;
    }
  }
  return n;
}

type Msg =
  | { t: 'who'; account: string }
  | { t: 'go'; match: string; at: number }
  | { t: 'tap'; match: string; tap: SignedInput }
  | { t: 'judge'; match: string; receipt: Receipt }
  | { t: 'signed'; match: string; sig: ReceiptSignature | null };

playground(
  async (p: Player) => {
    p.view.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
        <button class="start">🏁 ${p.t('Start a race', 'Empezar carrera')}</button>
        <b class="clock"></b>
      </div>
      <button class="tap" disabled style="width:100%;font-size:22px;padding:14px;margin-top:8px">👆 ${p.t('TAP', 'PULSA')} <span class="taps">0</span></button>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">
        <button class="claim99" disabled>${p.t('Cheat: claim 99', 'Trampa: decir que hice 99')}</button>
        <button class="burst" disabled>${p.t('Cheat: autoclicker (20 taps at once)', 'Trampa: autoclic (20 toques de golpe)')}</button>
        <button class="forge" disabled>${p.t('Cheat: tap as another player', 'Trampa: pulsar como otro jugador')}</button>
      </div>
      <div class="board" style="margin-top:8px;padding:8px;background:#0b0e14;border-radius:6px;min-height:40px"></div>`;
    const $ = <T extends HTMLElement>(c: string) => p.view.querySelector(`.${c}`) as T;
    const key = await p.game.deviceKey(); // signs this player's actions (`p.me` is its public half)
    const myAccount = p.game.account!.id;
    const clock = new HubClock(p.game.hub!);
    await clock.sync();

    const links = await p.join(); // the 3 connection steps of the first example
    const accountOf = new Map<string, string>([[p.me, myAccount]]); // device key → account
    const nameOfAccount = (a: string) =>
      a === myAccount ? p.name : p.who([...accountOf].find(([, acc]) => acc === a)?.[0] ?? '').name;
    const tell = (peer: string) => links.send(peer, { t: 'who', account: myAccount });
    links.onStatus((peer, s) => s === 'open' && tell(peer));
    for (const peer of links.open) tell(peer);

    // ---- One race ----
    let match = '', at = 0, seq = 0, mine = 0;
    const taps = new Map<string, SignedInput[]>(); // everyone's signed taps, by device key
    let sigs: ReceiptSignature[] = [];
    let judges: string[] = [];
    let myReceipt: Receipt | null = null;
    const tickNow = () => Math.floor((clock.now() - at) / TICK);

    const begin = (m: string, startAt: number) => {
      [match, at, seq, mine] = [m, startAt, 0, 0];
      taps.clear();
      sigs = [];
      myReceipt = null;
      $('taps').textContent = '0';
      p.log(`🏁 ${p.t('Race starting. Taps are signed and sent to every player.', 'Empieza la carrera. Los toques se firman y se envían a todos los jugadores.')}`);
    };
    $('start').onclick = () => {
      const m = `race:${crypto.randomUUID().slice(0, 8)}`, startAt = clock.now() + 1500;
      links.broadcast({ t: 'go', match: m, at: startAt });
      begin(m, startAt);
    };

    /** Signs an action with this device's key, keeps it and sends it to everyone. */
    const send = (tap: SignedInput) => {
      taps.set(tap.player, [...(taps.get(tap.player) ?? []), tap]);
      links.broadcast({ t: 'tap', match, tap });
    };
    const tapOnce = () => {
      const tick = tickNow();
      if (tick < 0 || tick >= RACE) return;
      send(signInput(key.secretKey, p.me, seq++, tick, 'tap'));
      $('taps').textContent = String(++mine);
    };
    $('tap').onclick = tapOnce;
    $('burst').onclick = () => {
      for (let i = 0; i < 20; i++) tapOnce(); // all in the same tick: the rules count one
    };
    $('forge').onclick = () => {
      const other = links.open[0];
      if (!other) return;
      // A tap that claims to be the other player's, signed with MY key: the signature gives it away.
      const fake = signInput(key.secretKey, other, 1_000 + seq++, tickNow(), 'tap');
      links.broadcast({ t: 'tap', match, tap: fake });
      p.log(`⚠ ${p.t('Cheat sent: a tap in another player’s name, signed with this device’s key.', 'Trampa enviada: un toque en nombre de otro jugador, firmado con la clave de este dispositivo.')}`);
    };

    /** After the race: ask the others to judge my score, then send it to the hub with their signatures. */
    const claim = (value: number) => {
      myReceipt = { kind: 'score', player: myAccount, data: { board: BOARD, score: value }, sector: 0, tick: RACE, checkpoint: match, value: 0 };
      sigs = [];
      judges = links.open.filter((id) => accountOf.has(id));
      for (const j of judges) links.send(j, { t: 'judge', match, receipt: myReceipt });
      p.log(`📤 ${p.t('Score', 'Puntuación')} ${value} ${p.t('sent for verification to', 'enviada para verificar a')} ${judges.length} ${p.t('judges.', 'jueces.')}`);
      setTimeout(() => void submit(), 1500); // the judges that answered by then
    };
    const submit = async () => {
      if (!myReceipt) return;
      const sub: ReceiptSubmission = { receipt: myReceipt, signatures: sigs, members: judges };
      const [r] = (await p.game.hub!.submitReceipts([sub])).results;
      const confirmed = `${sigs.length}/${judges.length} ${p.t('judges confirmed it', 'jueces la confirmaron')}`;
      const outcome: Record<string, string> = {
        final: `✅ ${p.t('Hub: score recorded', 'Hub: puntuación registrada')} (${confirmed}).`,
        rejected: `❌ ${p.t('Hub: score rejected', 'Hub: puntuación rechazada')} (${confirmed}).`,
        pending_audit: `⏳ ${p.t('Hub: score held for review', 'Hub: puntuación en revisión')} (${confirmed}).`,
        duplicate: `ℹ ${p.t('Hub: this score was already recorded.', 'Hub: esta puntuación ya estaba registrada.')}`,
      };
      p.log(outcome[r!.status] ?? `${p.t('Hub', 'Hub')}: ${r!.status}`);
      await showBoard();
    };
    const showBoard = async () => {
      const { entries } = await p.game.hub!.leaderboard(BOARD);
      $('board').innerHTML =
        `<b>🏆 ${p.t('Leaderboard', 'Clasificación')}</b><br>` +
        (entries.map((e) => `${nameOfAccount(e.player)}: ${e.score}`).join('<br>') || '—');
    };
    $('claim99').onclick = () => claim(99);

    links.onMessage((from, raw) => {
      const m = raw as Msg;
      if (m?.t === 'who' && typeof m.account === 'string') accountOf.set(from, m.account);
      if (m?.t === 'go' && typeof m.match === 'string' && Number.isFinite(m.at)) begin(m.match, m.at);
      if (m?.t === 'tap' && m.match === match && m.tap && typeof m.tap.player === 'string') {
        if (m.tap.player !== from) p.log(`🛡 ${p.t('Discarded a tap from', 'Descartado un toque de')} ${p.who(from).name} ${p.t('in another player’s name: the signature does not match.', 'en nombre de otro jugador: la firma no coincide.')}`);
        else taps.set(from, [...(taps.get(from) ?? []), m.tap]);
      }
      if (m?.t === 'judge' && m.match === match && m.receipt) {
        // Judge: replay the player's signed taps with the rules; sign only the true score.
        const r = m.receipt;
        const truth = score(from, taps.get(from) ?? []);
        const fair = r.player === accountOf.get(from) && r.kind === 'score' && r.data.board === BOARD && r.data.score === truth && r.checkpoint === match;
        links.send(from, { t: 'signed', match, sig: fair ? signReceipt(key.secretKey, p.me, r) : null });
        p.log(
          fair
            ? `✔ ${p.t('Verified', 'Verificada')} ${p.who(from).name}: ${truth} (${p.t('signed', 'firmada')}).`
            : `✖ ${p.t('Not verified', 'No verificada')} ${p.who(from).name}: ${p.t('claims', 'dice')} ${String(r.data.score)}, ${p.t('the signed taps add up to', 'los toques firmados suman')} ${truth}.`,
        );
      }
      if (m?.t === 'signed' && m.match === match && m.sig && judges.includes(from) && m.sig.node === from) sigs.push(m.sig);
    });

    // The race clock, and the end of the race: claim what my own taps add up to.
    setInterval(() => {
      if (!match) return;
      const t = tickNow();
      const racing = t >= 0 && t < RACE;
      $<HTMLButtonElement>('tap').disabled = !racing;
      $<HTMLButtonElement>('burst').disabled = !racing;
      $<HTMLButtonElement>('forge').disabled = !racing;
      $<HTMLButtonElement>('claim99').disabled = t < RACE + 20;
      $('clock').textContent =
        t < 0 ? `${p.t('starts in', 'empieza en')} ${Math.ceil(-t * TICK / 1000)} s` : racing ? `⏱ ${((RACE - t) * TICK / 1000).toFixed(1)} s` : p.t('finished', 'terminada');
      if (t >= RACE + 20 && !myReceipt) claim(score(p.me, taps.get(p.me) ?? [])); // 1 s after the end
    }, TICK);
    await showBoard();
    setInterval(() => void showBoard().catch(() => {}), 2000); // the others' results as the hub records them
  },
  // The judges here are fresh accounts; a real game lets only players with standing judge (the default).
  { players: 3, hub: { judgeMinReputation: 0 } },
);
