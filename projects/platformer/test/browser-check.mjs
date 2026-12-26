/* global Buffer, document, Event, setTimeout, localStorage, innerWidth, innerHeight */
// Mesh2Play — developed by Serot.Dev — MIT License
// Plays Platform Race (docs/public/demos/platformer.html, built by examples/browser/build.mjs) in real
// Chrome. The page is served together with a real hub on the same address, as `npm run hub` and
// `npm run dev` do. It checks, without page errors:
//   1. the game as a player sees it: sign up, the session remembered after a reload, a private room
//      (choosing the runner with the keys), a friend (another browser profile) joining it through the
//      invite link, a taken runner name refused, and a third player joining with the room's code;
//      the vote never opening while someone changes runner, then opening by itself once everyone is
//      ready, and the race that follows having every runner; a bot added alone that the friend who
//      arrives sees and takes out, and one the friend adds; one player alone adding two bots
//      (one hard), pressing Ready and racing them, with the circuit's music, the pause menu and the
//      sound settings (kept on the device);
//   1c. on a phone (touch) held upright and then sideways: the race picture whole, the on-screen
//      buttons under it and then beside it, and menus that fit the screen;
//   1d. in the middle of a race: a phone locked (its page hidden and stopped by Chrome): its runner
//      stands still on the other screen, and is there when it wakes; and its page loaded again: back
//      in the room and in the race by itself, linked directly again, where its runner was;
//   2. playing online as a guest with only a runner name, then saving the progress with an email;
//      two quick races meeting in the same public room, and the room list counting down at once
//      when one of them closes the tab;
//   2d. a guest saving its progress with Google's button (a stand-in for Google's script), signing
//      out and back in with it, and the rankings with its place;
//   3. with no hub: the time trial and its pause menu, and the settings changing a key;
//   4. on the hidden test page (players side by side): the keys move your runner, and races of
//      automatic runners end with the same results on every screen, with and without lag.
//   node examples/browser/build.mjs && node projects/platformer/test/browser-check.mjs
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import { HubClient } from '@mesh2play/hub';
import { createHub, toNodeHandler } from '@mesh2play/hub/server';
import { generateKeyPair, signBatch } from '@mesh2play/proof';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const file = path.join(root, 'docs/public/demos/platformer.html');
const hub = createHub({
  secret: 'browser-check-secret-0123456789abcdef0123456789',
  bcryptCost: 4,
  ratePerMinute: 100_000,
  maxCharacters: 1,
  guests: { perIpPerHour: 100 },
  roomTypes: { race: { max: 8, visibility: ['public', 'private'], holdSeconds: 30 } },
  roomLimits: { 'r:': 8 },
  adminToken: 'browser-check-admin',
  lowerIsBetter: ['race.time.*'],
  sumBoards: ['race.wins'],
  // Google, as far as this check goes: a credential says who it is of.
  googleClientId: 'browser-check',
  verifyGoogle: async (credential) => ({ sub: credential, email: `${credential}@test.invalid`, emailVerified: true }),
});
const toHub = toNodeHandler(hub.fetch);
/** How many times the game asked the hub for its STUN/TURN servers (GET /v1/ice). */
let iceAsked = 0;
/** Serves the game, and the hub under /v1 unless `withHub` is false. */
const serve = async (withHub) => {
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname === '/platformer.html')
      return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(fs.readFileSync(file));
    const music = pathname.match(/^\/music\/([a-z]+\.mp3)$/);
    if (music && fs.existsSync(path.join(path.dirname(file), 'music', music[1])))
      return res
        .writeHead(200, { 'content-type': 'audio/mpeg' })
        .end(fs.readFileSync(path.join(path.dirname(file), 'music', music[1])));
    if (withHub && pathname === '/v1/ice') iceAsked++;
    if (withHub && pathname.startsWith('/v1/')) return toHub(req, res);
    res.writeHead(404).end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}/platformer.html` };
};
const online = await serve(true);
const offline = await serve(false);
const puppeteer = (await import(process.env.PUPPETEER ?? 'puppeteer-core')).default;
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--headless=new'],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (page, fn, ms, ...args) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200))
    if (await page.evaluate(fn, ...args)) return true;
  return false;
};
/**
 * Like `until`, for what may take longer on a busy machine: '' if it came within `ms`; else how
 * long it took after all (waiting `more` ms longer), so a failure tells a slow machine from a fault.
 */
const miss = async (page, fn, ms, more, ...args) => {
  const t0 = Date.now();
  if (await until(page, fn, ms, ...args)) return '';
  const came = await until(page, fn, more, ...args);
  return came ? ` (it came after ${((Date.now() - t0) / 1000).toFixed(1)} s)` : ` (not after ${Math.round((ms + more) / 1000)} s)`;
};
const failures = [];

/** A new page (in `context`, a separate browser profile, if given) that records its errors. */
async function newPage(url, context = browser) {
  const page = await context.newPage();
  await page.setViewport({ width: 1300, height: 1000 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  return { page, errors };
}
const text = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent ?? '', sel);
const click = (page, sel) => page.evaluate((s) => document.querySelector(s).click(), sel);
/** From the title screen, through "how do you want to play", to the create-account form, filled and sent. */
async function signUp(page, name) {
  await page.waitForSelector('[data-play]');
  await click(page, '[data-play]');
  await page.waitForSelector('[data-choice=register]');
  await click(page, '[data-choice=register]');
  await page.waitForSelector('form [name=runner]');
  await page.type('form [name=runner]', name);
  await page.type(
    'form [name=email]',
    `${name.toLowerCase()}-${Math.random().toString(36).slice(2)}@test.invalid`,
  );
  await page.type('form [name=password]', 'a good password');
  await click(page, 'form button[type=submit]');
}
/** On the "choose your runner" screen: picks the runner `steps` to the right with the arrow keys, and confirms with Enter. */
async function chooseRunner(page, steps = 0) {
  await page.waitForSelector('.runner-card', { timeout: 15000 });
  await sleep(300);
  for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
}

/** In the waiting room: nobody comes in ready; press Ready. */
async function pressReady(page) {
  await page.waitForSelector('[data-ready]', { timeout: 15000 });
  if (await page.evaluate(() => document.querySelector('[data-ready]').classList.contains('on')))
    failures.push('game: a player came into the waiting room already ready');
  await click(page, '[data-ready]');
}

// 1. Sign up, remembered session, a private room, a friend through the invite link, another with the code.
{
  const { page, errors } = await newPage(`${online.base}?lang=en`);
  await signUp(page, 'Rosa');
  if (!(await until(page, () => document.querySelector('.runner-name')?.textContent === 'Rosa', 10000)))
    failures.push('game: signing up did not reach the menu');
  await page.reload();
  await page.waitForSelector('[data-play]');
  await click(page, '[data-play]');
  if (!(await until(page, () => document.querySelector('.runner-name')?.textContent === 'Rosa', 10000)))
    failures.push('game: the session was not remembered after a reload');
  await click(page, '[data-go=private]');
  await page.waitForSelector('[data-create]');
  await click(page, '[data-create]');
  await chooseRunner(page, 1);
  await page.waitForSelector('.lobby', { timeout: 10000 });
  const code = await text(page, '.lobby .code');
  if (!/^[A-Z0-9]{6}$/.test(code)) failures.push(`game: the room shows no code (${code})`);
  // Rosa, alone, adds a bot: the friend who arrives sees it too and may take it out (bots are everyone's).
  await click(page, '[data-add-bot]');
  if (!(await until(page, () => document.querySelectorAll('.slot.bot').length === 1, 5000)))
    failures.push('game: a bot added alone in the room is not in the waiting room');
  // The invite link the room's button copies (kept on the room's element as well).
  const invite = await page.evaluate(() => document.querySelector('.player').dataset.invite);
  const other = await newPage(invite, await browser.createBrowserContext());
  await signUp(other.page, 'Teo');
  await chooseRunner(other.page, 2);
  // Teo stays not ready for now: the vote must wait for him (checked below, when he changes runner).
  await other.page.waitForSelector('[data-ready]', { timeout: 15000 });
  const met = await until(page, () => document.querySelector('.player')?.dataset.players === '2', 20000);
  const metToo = await until(
    other.page,
    () => document.querySelector('.player')?.dataset.players === '2',
    5000,
  );
  if (!met || !metToo) failures.push('game: the friend with the invite link did not reach the room');
  // His name comes over the WebRTC link, which a busy machine takes several seconds to open.
  const shown = await miss(page, () => [...document.querySelectorAll('.slot b')].some((b) => b.textContent.includes('Teo')), 20000, 40000);
  if (shown) failures.push(`game: the room does not show the friend${shown}`);
  // Rosa is ready only now: alone with a bot and ready, the vote opens 2 s later and takes her out of
  // the waiting room (a friend who took longer than that to arrive, on a busy machine, was not seen).
  await pressReady(page);
  const bots = (p) => p.evaluate(() => document.querySelectorAll('.slot.bot').length);
  if (!(await until(other.page, () => document.querySelectorAll('.slot.bot button[data-do=remove]').length === 1, 10000)))
    failures.push(`game: the friend who arrived does not see the bot, or cannot take it out (${await bots(other.page)} bots)`);
  else {
    await click(other.page, '.slot.bot button[data-do=remove]');
    if (!(await until(page, () => document.querySelectorAll('.slot.bot').length === 0, 10000)))
      failures.push('game: a bot taken out by the friend is still in the room on the screen that added it');
    // And the friend adds one: everyone sees it (then it goes, so the race below is the three people).
    await click(other.page, '[data-add-bot]');
    if (!(await until(page, () => document.querySelectorAll('.slot.bot').length === 1, 10000)))
      failures.push('game: a bot added by the friend is not on the other screen');
    if (await page.$('.slot.bot button[data-do=remove]')) await click(page, '.slot.bot button[data-do=remove]');
    else await click(other.page, '.slot.bot button[data-do=remove]');
    if (!(await until(other.page, () => document.querySelectorAll('.slot.bot').length === 0, 10000)))
      failures.push('game: a bot taken out is still on the screen that added it');
  }
  // The same runner name cannot be taken twice (any case); then another name, and in with the code.
  const third = await newPage(`${online.base}?lang=es`, await browser.createBrowserContext());
  await signUp(third.page, 'rosa');
  if (
    !(await until(
      third.page,
      () => /ya existe/.test(document.querySelector('.error')?.textContent ?? ''),
      10000,
    ))
  )
    failures.push('game: a taken runner name was not refused in Spanish');
  else {
    await third.page.type('form [name=runner]', 'Rosalía');
    await click(third.page, 'form button[type=submit]');
    await third.page.waitForSelector('[data-go=private]', { timeout: 10000 });
    await click(third.page, '[data-go=private]');
    await third.page.waitForSelector('[name=code]');
    await third.page.type('[name=code]', code.toLowerCase());
    await click(third.page, 'form button[type=submit]');
    await chooseRunner(third.page);
    await pressReady(third.page);
    if (!(await until(page, () => document.querySelector('.player')?.dataset.players === '3', 20000)))
      failures.push('game: joining with the room code did not reach the room');
  }
  // Someone changing runner holds the vote back: it never opens without them (they were left out once).
  await other.page.waitForSelector('[data-change]', { timeout: 10000 });
  await click(other.page, '[data-change]');
  await sleep(4000);
  if (await page.evaluate(() => !!document.querySelector('.vote')))
    failures.push('game: the vote opened while a player was changing runner');
  // Back in the waiting room with the new runner, not ready yet: still no vote. Once they press Ready,
  // everyone is: the vote opens by itself on every screen, and the race that follows has all three.
  await chooseRunner(other.page, 1);
  await sleep(3500);
  if (await page.evaluate(() => !!document.querySelector('.vote')))
    failures.push('game: the vote opened before the player who changed runner pressed Ready');
  await pressReady(other.page);
  const voting = await Promise.all(
    [page, other.page, third.page].map((p) => until(p, () => !!document.querySelector('.vote'), 10000)),
  );
  if (!voting.every(Boolean))
    failures.push(`game: the vote did not open for everyone once all were ready (${voting})`);
  const racing = await Promise.all(
    [page, other.page, third.page].map((p) =>
      until(p, () => !!document.querySelector('.player')?.dataset.phase, 30000),
    ),
  );
  if (!racing.every(Boolean)) failures.push(`game: not everyone was in the race after the vote (${racing})`);
  for (const p of [page, other.page, third.page]) await p.close();
  for (const [who, e] of [
    ['host', errors],
    ['friend', other.errors],
    ['third', third.errors],
  ])
    if (e.length) failures.push(`game (${who}): page errors: ${e.join(' | ')}`);
}

// 1b. Bots: a player alone in a private room adds two (the second one hard), presses Ready, and the
//     vote opens and a race of three runners starts.
{
  const { page, errors } = await newPage(`${online.base}?lang=es`, await browser.createBrowserContext());
  await page.waitForSelector('[data-play]');
  // The gear is there before signing in, and opens the settings over the title.
  await click(page, '.corner [data-settings]');
  if (!(await until(page, () => !!document.querySelector('.settings-layer [data-lang]'), 3000)))
    failures.push('guest: the gear does not open the settings before signing in');
  await page.keyboard.press('Escape');
  if (!(await until(page, () => !document.querySelector('.settings-layer'), 3000)))
    failures.push('guest: Escape does not close the settings');
  await click(page, '[data-play]');
  await page.waitForSelector('[data-choice=guest]');
  await click(page, '[data-choice=guest]');
  await page.waitForSelector('form [name=runner]');
  await page.type('form [name=runner]', 'Solo');
  await click(page, 'form button[type=submit]');
  await page.waitForSelector('[data-go=private]', { timeout: 10000 });
  await click(page, '[data-go=private]');
  await page.waitForSelector('[data-create]');
  await click(page, '[data-create]');
  await chooseRunner(page);
  await page.waitForSelector('.lobby', { timeout: 10000 });
  if (await page.evaluate(() => document.querySelector('[data-bots]').hidden))
    failures.push('game: the host of a room cannot add bots');
  if (!iceAsked) failures.push('game: entering a room did not ask the hub for its STUN/TURN servers');
  await click(page, '[data-add-bot]');
  await page.select('[data-bot-level]', 'hard');
  await click(page, '[data-add-bot]');
  const slots = await page.evaluate(() =>
    [...document.querySelectorAll('.slot.bot')].map((s) => s.querySelector('small').textContent),
  );
  if (slots.length !== 2 || !slots[0].includes('Normal') || !slots[1].includes('Difícil'))
    failures.push(`game: the bots are not in the waiting room as added (${slots.join(' / ')})`);
  // The "Add a bot" button comes after the level it adds.
  if (
    !(await page.evaluate(() => {
      const row = document.querySelector('[data-bots]');
      return row.querySelector('select').compareDocumentPosition(row.querySelector('[data-add-bot]')) & 4;
    }))
  )
    failures.push('game: "Add a bot" is not to the right of the level');
  // The shop from the room: and back to the room, not ready.
  await click(page, '[data-shop]');
  if (
    !(await until(page, () => !!document.querySelector('.skin') && !document.querySelector('.lobby'), 5000))
  )
    failures.push('game: the shop does not open from the waiting room');
  else {
    await click(page, '[data-back]');
    if (!(await until(page, () => !!document.querySelector('.lobby'), 5000)))
      failures.push('game: leaving the shop does not go back to the waiting room');
  }
  // A gamepad's A held down while the waiting room opens (the press that chose the runner, or that
  // closed the results) is not a press of its Ready button.
  await page.evaluate(() => {
    const pad = {
      connected: true,
      index: 0,
      id: 'test pad',
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    };
    globalThis.testPad = pad;
    Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => [pad] });
  });
  await sleep(100);
  // A held down from here on: it opens the next screen…
  await page.evaluate(() => (globalThis.testPad.buttons[0] = { pressed: true, value: 1 }));
  await click(page, '[data-change]');
  await page.waitForSelector('.runner-card');
  await sleep(300);
  if (await page.evaluate(() => !!document.querySelector('.lobby')))
    failures.push(
      'game: a gamepad button already held pressed a button of the new screen (choose your runner)',
    );
  await page.keyboard.press('Enter');
  await page.waitForSelector('.lobby', { timeout: 10000 });
  await sleep(500);
  if (await page.evaluate(() => document.querySelector('[data-ready]').classList.contains('on')))
    failures.push('game: a gamepad button held while the waiting room opened made the player ready');
  // A on the bots' level list goes to its next level (the browser cannot open a list from a gamepad).
  await page.evaluate(() => (globalThis.testPad.buttons[0] = { pressed: false, value: 0 }));
  await page.focus('[data-bot-level]');
  const levelBefore = await page.evaluate(() => document.querySelector('[data-bot-level]').selectedIndex);
  await sleep(100);
  await page.evaluate(() => (globalThis.testPad.buttons[0] = { pressed: true, value: 1 }));
  await sleep(200);
  await page.evaluate(() => (globalThis.testPad.buttons[0] = { pressed: false, value: 0 }));
  const levelAfter = await page.evaluate(() => {
    const s = document.querySelector('[data-bot-level]');
    return s.selectedIndex;
  });
  const levels = await page.evaluate(() => document.querySelector('[data-bot-level]').options.length);
  if (levelAfter !== (levelBefore + 1) % levels)
    failures.push(
      `game: A on the bots' level did not move to the next level (${levelBefore} → ${levelAfter})`,
    );
  if (await page.evaluate(() => document.querySelector('[data-ready]').classList.contains('on')))
    failures.push("game: A on the bots' level pressed something else");
  await page.evaluate(() => {
    globalThis.testPad.buttons[0] = { pressed: false, value: 0 };
    Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => [] });
  });
  // No vote before the person is ready, bots or not.
  await sleep(3000);
  if (await page.evaluate(() => !!document.querySelector('.vote')))
    failures.push('game: the vote opened with bots before the person pressed Ready');
  await pressReady(page);
  if (!(await until(page, () => !!document.querySelector('.vote'), 10000)))
    failures.push('game: the vote did not open for one person and two bots');
  else if (!(await until(page, () => document.querySelector('.player')?.dataset.runners === '3', 30000)))
    failures.push('game: the race with two bots did not start with three runners');
  else {
    // A key in the race lets the page make sound: the circuit's own music plays.
    await page.focus('.stage');
    await page.keyboard.down('ArrowRight');
    await sleep(1500);
    await page.keyboard.up('ArrowRight');
    const music = await page.evaluate(() => document.documentElement.dataset.music);
    if (!['athletics', 'castle', 'jungle', 'mountain', 'caves'].includes(music))
      failures.push(`game: the race does not play its circuit's music (${music})`);
    // The pause menu, and the sound settings from it: switching the music off is kept on the device.
    await page.keyboard.press('Escape');
    if (
      !(await until(
        page,
        () => /Pausa/.test(document.querySelector('.overlay:not([hidden]) h3')?.textContent ?? ''),
        3000,
      ))
    )
      failures.push('game: Escape did not open the pause menu');
    else {
      await click(page, '[data-sound]');
      await page.waitForSelector('.sheet.sound');
      await click(page, 'button[data-do=toggle][data-k=music]');
      const kept = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('m2p.platformer.sound') ?? '{}'),
      );
      if (kept.musicOn !== false)
        failures.push(`game: switching the music off was not kept (${JSON.stringify(kept)})`);
      await click(page, '.sheet.sound [data-close]');
      if (!(await until(page, () => !!document.querySelector('.overlay:not([hidden]) [data-sound]'), 3000)))
        failures.push('game: closing the sound settings did not go back to the pause menu');
      // A gamepad's Start: over the sound settings it does nothing (it used to open the pause menu
      // behind them, with the cursor there); over the pause menu it closes it.
      const pad = (i, on) =>
        page.evaluate(
          (i, on) => {
            globalThis.testPad.buttons[i] = { pressed: on, value: on ? 1 : 0 };
            Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => [globalThis.testPad] });
          },
          i,
          on,
        );
      const press = async (i) => {
        await pad(i, true);
        await sleep(150);
        await pad(i, false);
        await sleep(150);
      };
      await click(page, '[data-sound]');
      await page.waitForSelector('.sheet.sound');
      await press(9);
      if (await page.evaluate(() => !document.querySelector('.sheet.sound') || !!document.querySelector('.overlay:not([hidden]) [data-go]')))
        failures.push('game: Start over the sound settings opened the pause menu');
      await click(page, '.sheet.sound [data-close]');
      await until(page, () => !!document.querySelector('.overlay:not([hidden]) [data-go]'), 3000);
      await press(9);
      if (await page.evaluate(() => !!document.querySelector('.overlay:not([hidden]) [data-go]')))
        failures.push('game: Start over the pause menu did not close it');
      await page.evaluate(() => Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => [] }));
      // The gear in the corner: the settings over the race, closed with Back.
      await click(page, '.corner [data-settings]');
      if (!(await until(page, () => !!document.querySelector('.settings-layer [data-controls]'), 3000)))
        failures.push('game: the gear did not open the settings in a race');
      else if (await page.evaluate(() => !!document.querySelector('.settings-layer [data-lang]')))
        failures.push('game: the settings in a race offer the language (it reloads the page and leaves the room)');
      await click(page, '.settings-layer [data-back]');
      // Leaving the race: back in the room, not ready, and no vote opens by itself.
      await page.keyboard.press('Escape');
      await until(page, () => !!document.querySelector('.overlay:not([hidden]) [data-leave]'), 3000);
      await click(page, '.overlay:not([hidden]) [data-leave]');
      await page.waitForSelector('.lobby', { timeout: 5000 });
      await sleep(3500);
      if (await page.evaluate(() => document.querySelector('[data-ready]').classList.contains('on') || !!document.querySelector('.vote')))
        failures.push('game: leaving a race left the player ready, and the vote opened by itself');
    }
  }
  await page.close();
  if (errors.length) failures.push(`game (bots): page errors: ${errors.join(' | ')}`);
}

// 2. A guest: only a runner name, the whole online menu marked "Guest", and then saving the progress
//    with an email and a password (the same runner, now a full account).
{
  const { page, errors } = await newPage(`${online.base}?lang=en`, await browser.createBrowserContext());
  await page.waitForSelector('[data-play]');
  await click(page, '[data-play]');
  await page.waitForSelector('[data-choice=guest]');
  await click(page, '[data-choice=guest]');
  await page.waitForSelector('form [name=runner]');
  await page.type('form [name=runner]', 'Visitor');
  await click(page, 'form button[type=submit]');
  await page.waitForSelector('.runner-name');
  const menu = await page.evaluate(() => ({
    who: document.querySelector('.runner-name').textContent,
    tag: !!document.querySelector('[data-guest]'),
    ways: [...document.querySelectorAll('[data-go]')].map((b) => b.dataset.go),
  }));
  if (
    menu.who !== 'Visitor' ||
    !menu.tag ||
    ['quick', 'public', 'private', 'trial', 'profile', 'settings'].some((w) => !menu.ways.includes(w))
  )
    failures.push(`guest: unexpected menu ${JSON.stringify(menu)}`);
  await click(page, '[data-bottom]'); // "Save your progress"
  await page.waitForSelector('form [name=email]');
  const email = `visitor-${Date.now()}@test.invalid`;
  await page.type('form [name=email]', email);
  await page.type('form [name=password]', 'a-good-password');
  await click(page, 'form button[type=submit]');
  if (
    !(await until(
      page,
      () =>
        document.querySelector('.runner-name')?.textContent === 'Visitor' &&
        !document.querySelector('[data-guest]'),
      5000,
    ))
  )
    failures.push(`guest: not a full account after saving the progress (${await text(page, '.error')})`);
  // Deleting the account from the profile: are you sure (with the password), done, and out to the
  // title screen; the account is gone from the hub.
  await click(page, '[data-go=profile]');
  await page.waitForSelector('[data-delete]', { timeout: 5000 }).catch(() => {});
  if (!(await page.$('[data-delete]')))
    failures.push('account: the profile has no way to delete the account');
  else {
    await click(page, '[data-delete]');
    await page.waitForSelector('[data-confirm] [name=password]');
    await click(page, '[data-no]'); // "No": back to the profile, nothing deleted
    await page.waitForSelector('[data-delete]');
    await click(page, '[data-delete]');
    await page.waitForSelector('[data-confirm] [name=password]');
    await page.type('[data-confirm] [name=password]', 'not-the-password');
    await click(page, '[data-yes]');
    if (
      !(await until(
        page,
        () => /Wrong password/.test(document.querySelector('[data-confirm] .error')?.textContent ?? ''),
        5000,
      ))
    )
      failures.push('account: a wrong password did not stop the deletion');
    await page.evaluate(() => (document.querySelector('[data-confirm] [name=password]').value = ''));
    await page.type('[data-confirm] [name=password]', 'a-good-password');
    await click(page, '[data-yes]');
    if (!(await until(page, () => !!document.querySelector('[data-deleted]'), 5000)))
      failures.push('account: deleting did not say the account was deleted');
    else {
      await click(page, '[data-ok]');
      if (!(await until(page, () => !!document.querySelector('[data-play]'), 5000)))
        failures.push('account: after deleting the account the game did not go back to the title screen');
      else {
        await click(page, '[data-play]');
        await page.waitForSelector('[data-choice=login]');
        await click(page, '[data-choice=login]');
        await page.waitForSelector('form [name=email]');
        await page.type('form [name=email]', email);
        await page.type('form [name=password]', 'a-good-password');
        await click(page, 'form button[type=submit]');
        if (
          !(await until(
            page,
            () => /Wrong email or password/.test(document.querySelector('.error')?.textContent ?? ''),
            5000,
          ))
        )
          failures.push('account: the deleted account can still sign in');
      }
    }
  }
  if (errors.length) failures.push(`guest: page errors: ${errors.join(' | ')}`);
  await page.close();
}

// 2c. The shop: a guest with coins (kept on its device) buys a colour, wears it, and finds it among
//     its colours when choosing a runner; a colour it cannot afford stays locked.
{
  const { page, errors } = await newPage(`${online.base}?lang=es`, await browser.createBrowserContext());
  await page.waitForSelector('[data-play]');
  await click(page, '[data-play]');
  await page.waitForSelector('[data-choice=guest]');
  await click(page, '[data-choice=guest]');
  await page.waitForSelector('form [name=runner]');
  await page.type('form [name=runner]', 'Compras');
  await click(page, 'form button[type=submit]');
  await page.waitForSelector('[data-go=shop]', { timeout: 10000 });
  await page.evaluate(() =>
    localStorage.setItem(
      `platformer.guest.${localStorage.getItem('m2p.account')}`,
      JSON.stringify({ coins: 260 }),
    ),
  );
  await page.reload();
  await page.waitForSelector('[data-play]');
  await click(page, '[data-play]');
  await page.waitForSelector('[data-go=shop]', { timeout: 10000 });
  await click(page, '[data-go=shop]');
  await page.waitForSelector('[data-skin]');
  const cards = await page.evaluate(() => document.querySelectorAll('[data-skin]').length);
  if (cards !== 15) failures.push(`shop: ${cards} colours shown for a runner instead of 15`);
  if (!(await page.evaluate(() => document.querySelector('[data-buy="11"]')?.disabled)))
    failures.push('shop: a colour the player cannot afford can be bought');
  await click(page, '[data-buy="4"]'); // 150 coins: a first press asks
  await page.waitForSelector('[data-buy="4"].main');
  await click(page, '[data-buy="4"]'); // and the second buys
  if (!(await until(page, () => document.querySelector('[data-coins]')?.textContent.includes('110'), 5000)))
    failures.push(`shop: buying did not take the coins (${await text(page, '[data-coins]')})`);
  if (!(await page.evaluate(() => document.querySelector('[data-skin="4"]')?.classList.contains('worn'))))
    failures.push('shop: the colour bought is not worn');
  await click(page, '[data-back]');
  await page.waitForSelector('[data-go=private]');
  await click(page, '[data-go=private]');
  await page.waitForSelector('[data-create]');
  await click(page, '[data-create]');
  await page.waitForSelector('.palette-row');
  const swatches = await page.evaluate(() =>
    [...document.querySelectorAll('.palette-row .swatch')].map((s) => s.dataset.p),
  );
  if (swatches.join() !== '0,1,2,4')
    failures.push(
      `shop: choosing a runner offers ${swatches} instead of the free colours and the one bought`,
    );
  if (errors.length) failures.push(`shop: page errors: ${errors.join(' | ')}`);
  await page.close();
}

// 2d. A guest saves its progress with Google, signs out and is back with the same button; then the
//     rankings: the best times and wins with their names, and this player's row wherever it is.
{
  const page = await (await browser.createBrowserContext()).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewport({ width: 1300, height: 1000 });
  const cdp = await page.createCDPSession();
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: 'https://accounts.google.com/*' }] });
  const script = `let on; globalThis.google = { accounts: { id: { initialize: (o) => (on = o.client_id === 'browser-check' ? o.callback : null),
    renderButton: (el) => { const b = document.createElement('button'); b.dataset.google = ''; b.textContent = 'Google'; b.type = 'button'; b.onclick = () => on({ credential: 'gina' }); el.append(b); } } } };`;
  cdp.on('Fetch.requestPaused', (e) =>
    void cdp.send('Fetch.fulfillRequest', {
      requestId: e.requestId,
      responseCode: 200,
      responseHeaders: [{ name: 'content-type', value: 'text/javascript' }],
      body: Buffer.from(script).toString('base64'),
    }),
  );
  await page.goto(`${online.base}?lang=en`);
  await page.waitForSelector('[data-play]');
  await click(page, '[data-play]');
  await page.waitForSelector('[data-choice=guest]');
  await click(page, '[data-choice=guest]');
  await page.waitForSelector('form [name=runner]');
  await page.type('form [name=runner]', 'Gina');
  await click(page, 'form button[type=submit]');
  await page.waitForSelector('[data-guest]', { timeout: 10000 });
  await click(page, '[data-bottom]'); // "Save your progress"
  const full = () => document.querySelector('.runner-name')?.textContent === 'Gina' && !document.querySelector('[data-guest]');
  if (!(await page.waitForSelector('[data-google]', { timeout: 5000 }).catch(() => null)))
    failures.push('google: no button to save the progress with');
  else {
    await click(page, '[data-google]');
    if (!(await until(page, full, 5000))) failures.push(`google: not a full account after saving the progress (${await text(page, '.error')})`);
    await click(page, '[data-bottom]'); // "Sign out"
    await page.waitForSelector('[data-play]');
    await click(page, '[data-play]');
    await page.waitForSelector('[data-google]', { timeout: 5000 });
    await click(page, '[data-google]');
    if (!(await until(page, full, 5000))) failures.push('google: signing in again is not the same runner');
    // Scores as the hub keeps them, signed here by judges of the check: Gina is third of the best times.
    const call = (path, init) => hub.fetch(new globalThis.Request(`http://hub.test${path}`, init));
    const people = [];
    for (let i = 0; i < 5; i++) {
      const c = new HubClient({ url: 'http://hub.test', fetch: (u, init) => hub.fetch(new globalThis.Request(u, init)) });
      const { account } = await c.register(`judge${i}@test.invalid`, 'a good password');
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
      await c.createCharacter(`Fast ${i}`);
      if (i < 3) await call('/v1/admin/trust', { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-token': 'browser-check-admin' }, body: JSON.stringify({ key: k.publicKey, trusted: true }) });
      people.push({ c, k, id: account.id });
    }
    const gina = await page.evaluate(() => localStorage.getItem('m2p.account'));
    const judges = people.slice(0, 3);
    const receipts = [[people[3].id, 'race.time.athletics', 4000], [people[4].id, 'race.time.athletics', 4100], [gina, 'race.time.athletics', 4210], [gina, 'race.wins', 1]].map(([player, board, score], i) => ({ kind: 'score', player, data: { board, score }, sector: 1, tick: i, checkpoint: 'check', value: 1 }));
    await people[0].c.submitBatch({ receipts, members: judges.map((j) => j.k.publicKey), signatures: judges.map((j) => signBatch(j.k.secretKey, j.k.publicKey, receipts)) });
    await click(page, '[data-go=ranking]');
    const rows = () => page.evaluate(() => [...document.querySelectorAll('.ranking tbody tr')].map((r) => `${r.className}|${[...r.children].map((c) => c.textContent).join('|')}`).join(' '));
    await until(page, () => document.querySelectorAll('.ranking tbody tr').length === 1, 5000);
    if ((await rows()) !== 'me|1st|Gina|1') failures.push(`rankings: wins ${await rows()}`);
    await click(page, '[data-board="race.time.athletics"]');
    await until(page, () => document.querySelectorAll('.ranking tbody tr').length === 3, 5000);
    if ((await rows()) !== '|1st|Fast 3|66.67 s |2nd|Fast 4|68.33 s me|3rd|Gina|70.17 s') failures.push(`rankings: times ${await rows()}`);
    // Deleting an account made with Google asks for no password.
    await click(page, '[data-back]');
    await click(page, '[data-go=profile]');
    await page.waitForSelector('[data-delete]', { timeout: 5000 });
    await click(page, '[data-delete]');
    await page.waitForSelector('[data-yes]');
    if (await page.$('[data-confirm] [name=password]')) failures.push('google: deleting the account asks for a password it does not have');
    await click(page, '[data-yes]');
    if (!(await until(page, () => !!document.querySelector('[data-deleted]'), 5000))) failures.push('google: the account was not deleted');
  }
  if (errors.length) failures.push(`google: page errors: ${errors.join(' | ')}`);
  await page.close();
}

// 2b. Quick race: two players who press it at about the same time meet in the same public room.
{
  const runners = [];
  for (const name of ['Quim', 'Lua']) {
    const r = await newPage(`${online.base}?lang=en`, await browser.createBrowserContext());
    await signUp(r.page, name);
    await r.page.waitForSelector('[data-go=quick]', { timeout: 10000 });
    runners.push(r);
  }
  for (const r of runners) {
    await click(r.page, '[data-go=quick]');
    await chooseRunner(r.page);
    await pressReady(r.page);
  }
  const met = await Promise.all(
    runners.map((r) =>
      until(r.page, () => document.querySelector('.player')?.dataset.players === '2', 20000),
    ),
  );
  if (!met.every(Boolean))
    failures.push(
      `game: two quick races did not meet in one public room (${(
        await Promise.all(runners.map((r) => r.page.evaluate(() => document.body.innerText.slice(0, 160))))
      ).join(' | ')})`,
    );
  const rooms = await Promise.all(
    runners.map((r) => r.page.evaluate(() => document.querySelector('.player')?.dataset.room)),
  );
  if (!/^[0-9a-f]{16}$/.test(rooms[0] ?? '') || rooms[0] !== rooms[1])
    failures.push(`game: the quick race rooms are not the same public room (${rooms.join(' / ')})`);
  // The game's mesh: a player alone in a private room of its own links, over WebRTC, to the
  // racers of another room (its neighbours, found through the hub's mesh room by their notes).
  {
    const own = await newPage(`${online.base}?lang=en`, await browser.createBrowserContext());
    await signUp(own.page, 'Sara');
    await own.page.waitForSelector('[data-go=private]', { timeout: 10000 });
    await click(own.page, '[data-go=private]');
    await own.page.waitForSelector('[data-create]');
    await click(own.page, '[data-create]');
    await chooseRunner(own.page);
    await own.page.waitForSelector('.lobby', { timeout: 10000 });
    if (!(await until(own.page, () => Number(document.querySelector('.player')?.dataset.neighbours ?? 0) >= 1, 25000)))
      failures.push(`game: a player in a room of its own got no neighbour on the game's mesh (${await own.page.evaluate(() => document.querySelector('.player')?.dataset.neighbours)})`);
    if (own.errors.length) failures.push(`game (mesh): page errors: ${own.errors.join(' | ')}`);
    await own.page.close();
  }
  // A third player looking at the public rooms sees 2/8; one runner closes the tab: 1/8 within
  // seconds (it leaves the room on the hub; before, its place stayed taken for a minute).
  const watcher = await newPage(`${online.base}?lang=en`, await browser.createBrowserContext());
  await signUp(watcher.page, 'Vera');
  await watcher.page.waitForSelector('[data-go=public]', { timeout: 10000 });
  await click(watcher.page, '[data-go=public]');
  if (
    !(await until(
      watcher.page,
      () => document.querySelector('[data-rooms]')?.innerText.includes('2/8'),
      10000,
    ))
  )
    failures.push('game: the public rooms list does not show the room with 2 players');
  const gone = runners.pop();
  await gone.page.goto('about:blank'); // the tab goes away: 'pagehide' fires
  await gone.page.close();
  // At once on the hub; the list asks every 3 s. Had the leave been lost, the place would stay a minute.
  const freed = await miss(watcher.page, () => document.querySelector('[data-rooms]')?.innerText.includes('1/8'), 15000, 75000);
  if (freed) failures.push(`game: the public rooms list still counted a player who had closed the tab${freed}`);
  await watcher.page.close();
  for (const r of runners) {
    if (r.errors.length) failures.push(`game (quick race): page errors: ${r.errors.join(' | ')}`);
    await r.page.close();
  }
}

// 1c. A phone held upright, then sideways: menus that fit, and in the race the picture whole with the
//     on-screen buttons where they hide nothing (under it, then beside it).
{
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.goto(`${online.base}?lang=es`);
  await page.waitForSelector('[data-play]');
  await click(page, '[data-play]');
  await page.waitForSelector('[data-choice=guest]');
  await click(page, '[data-choice=guest]');
  await page.waitForSelector('form [name=runner]');
  await page.type('form [name=runner]', 'Movil');
  await click(page, 'form button[type=submit]');
  await page.waitForSelector('[data-go=private]', { timeout: 10000 });
  /** Whether every button on screen is inside it (nothing cut off or needing a sideways scroll). */
  const fits = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('button')]
        .filter((b) => b.offsetParent && !b.closest('.touch'))
        .every((b) => {
          const r = b.getBoundingClientRect();
          return r.left >= -1 && r.right <= innerWidth + 1;
        }),
    );
  if (!(await fits())) failures.push('phone: the main menu does not fit an upright phone');
  await click(page, '[data-go=private]');
  await page.waitForSelector('[data-create]');
  await click(page, '[data-create]');
  await chooseRunner(page);
  await page.waitForSelector('.lobby', { timeout: 10000 });
  if (!(await fits())) failures.push('phone: the waiting room does not fit an upright phone');
  await click(page, '[data-add-bot]');
  await pressReady(page);
  await page.waitForSelector('.vote', { timeout: 15000 });
  if (!(await until(page, () => document.querySelector('.player')?.dataset.phase === 'race', 40000)))
    failures.push('phone: the race did not start');
  else {
    /** Where the picture and the on-screen buttons are, in the page. */
    const where = () =>
      page.evaluate(() => {
        const stage = document.querySelector('.stage');
        const pic = stage.querySelector('canvas').getBoundingClientRect();
        const buttons = [...stage.querySelectorAll('.touch button')].map((b) => b.getBoundingClientRect());
        return {
          mode: stage.dataset.touch,
          ratio: pic.width / pic.height,
          inside:
            pic.left >= -1 && pic.top >= -1 && pic.right <= innerWidth + 1 && pic.bottom <= innerHeight + 1,
          below: buttons.every((b) => b.top >= pic.bottom - 1 && b.bottom <= innerHeight + 1),
          beside: buttons.every((b) => b.right <= pic.left + 1 || b.left >= pic.right - 1),
          shown: buttons.length === 4 && buttons.every((b) => b.width >= 44 && b.height >= 44),
        };
      });
    const up = await where();
    if (up.mode !== 'below' || !up.inside || !up.below || !up.shown || Math.abs(up.ratio - 16 / 9) > 0.02)
      failures.push(`phone upright: picture or buttons misplaced (${JSON.stringify(up)})`);
    await page.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    if (!(await until(page, () => document.querySelector('.stage')?.dataset.touch === 'sides', 3000)))
      failures.push('phone sideways: the buttons did not move beside the picture');
    const side = await where();
    if (!side.inside || !side.beside || !side.shown || Math.abs(side.ratio - 16 / 9) > 0.02)
      failures.push(`phone sideways: picture or buttons misplaced (${JSON.stringify(side)})`);
  }
  if (errors.length) failures.push(`phone: page errors: ${errors.join(' | ')}`);
  await context.close();
}

// 1d. Away in the middle of a race: a phone locked, and a page loaded again.
{
  const players = [];
  for (const name of ['Lea', 'Max']) {
    const context = await browser.createBrowserContext();
    const { page, errors } = await newPage(`${online.base}?lang=en&net`, context);
    await page.waitForSelector('[data-play]');
    await click(page, '[data-play]');
    await page.waitForSelector('[data-choice=guest]');
    await click(page, '[data-choice=guest]');
    await page.waitForSelector('form [name=runner]');
    await page.type('form [name=runner]', name);
    await click(page, 'form button[type=submit]');
    await page.waitForSelector('[data-go=private]', { timeout: 10000 });
    await click(page, '[data-go=private]');
    if (players.length) {
      await page.waitForSelector('[name=code]');
      await page.type('[name=code]', await text(players[0].page, '.lobby .code'));
      await click(page, 'form button[type=submit]');
    } else {
      await page.waitForSelector('[data-create]');
      await click(page, '[data-create]');
    }
    await chooseRunner(page);
    await page.waitForSelector('.lobby', { timeout: 15000 });
    players.push({ name, context, page, errors });
  }
  const [lea, max] = players;
  /** What a screen shows of a runner: where it is, and why it stands still ('' if it does not); null, not there. */
  const seen = (p, name) => p.page.evaluate((n) => JSON.parse(document.querySelector('.player')?.dataset.seen ?? '{}')[n] ?? null, name);
  const linked = (p) => until(p.page, () => /: direct/.test(document.querySelector('.netstats')?.textContent ?? ''), 30000);
  const racing = (p) => until(p.page, () => document.querySelector('.player')?.dataset.phase === 'race', 40000);
  if (!(await linked(lea)) || !(await linked(max))) failures.push('away: the two players did not link directly');
  for (const p of players) await pressReady(p.page);
  // The circuit with nothing that moves a runner nobody plays (no ice, no enemies on its first stretch).
  for (const p of players) {
    await p.page.waitForSelector('[data-track=athletics]', { timeout: 20000 });
    await click(p.page, '[data-track=athletics]');
  }
  if (!(await racing(lea)) || !(await racing(max))) failures.push('away: the race did not start');
  else {
    await max.page.keyboard.down('ArrowRight');
    await sleep(1500);
    // Locked with the button held: another tab on top (its page is hidden), and Chrome stops the page.
    const cover = await max.context.newPage();
    await cover.bringToFront();
    const cdp = await max.page.createCDPSession();
    await sleep(100);
    await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
    // (It brakes first; a slow machine takes a while to show it.)
    let stood = NaN;
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      const [x] = (await seen(lea, 'Max')) ?? [NaN];
      if (x === stood) break;
      stood = x;
    }
    await sleep(3000);
    const locked = await seen(lea, 'Max');
    if (locked?.[0] !== stood || locked?.[1] !== 'away')
      failures.push(`away: the runner of a locked phone does not stand still as away (${stood}, then ${JSON.stringify(locked)})`);
    await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    await max.page.keyboard.up('ArrowRight');
    await max.page.bringToFront();
    await cover.close();
    if (!(await until(lea.page, () => JSON.parse(document.querySelector('.player').dataset.seen ?? '{}').Max?.[1] === '', 15000)))
      failures.push('away: a phone that wakes is still away on the other screen');
    const awake = [(await seen(max, 'Max'))?.[0], (await seen(lea, 'Max'))?.[0]];
    if (!awake.every((x) => Math.abs(x - stood) < 120)) failures.push(`away: a phone that wakes is not where its runner stood (${stood}: ${awake})`);
    // Its page loaded again: straight back, with no menu.
    await max.page.reload();
    const back = await miss(max.page, () => document.querySelector('.player')?.dataset.phase === 'race', 15000, 30000);
    if (back) failures.push(`away: a page loaded again is not back in its race${back}`);
    else {
      const [x] = (await seen(max, 'Max')) ?? [NaN];
      if (!(Math.abs(x - stood) < 120)) failures.push(`away: back in the race, its runner is not where it was (${stood}, now ${x})`);
      if (!(await linked(max))) failures.push('away: a page loaded again does not link directly with the others');
      if (!(await until(lea.page, () => 'Max' in JSON.parse(document.querySelector('.player').dataset.seen ?? '{}'), 10000)))
        failures.push('away: the other screen does not show the player who came back');
      await max.page.keyboard.down('ArrowRight');
      await sleep(1500);
      await max.page.keyboard.up('ArrowRight');
      const [ran] = (await seen(lea, 'Max')) ?? [NaN];
      if (!(ran > x + 100)) failures.push(`away: the player who came back does not run on the other screen (${x}, then ${ran})`);
    }
  }
  for (const { name, page, errors, context } of players) {
    if (errors.length) failures.push(`away (${name}): page errors: ${errors.join(' | ')}`);
    await page.close();
    await context.close();
  }
}

// 3. No hub: the time trial and its pause menu, and the settings, where a key can be changed and
//    "help others connect" switched off.
{
  const { page, errors } = await newPage(`${offline.base}?lang=es`);
  await page.waitForSelector('[data-play]', { timeout: 10000 });
  await click(page, '[data-play]');
  await page.waitForSelector('[data-go=trial]', { timeout: 10000 });
  const ways = await page.evaluate(() =>
    [...document.querySelectorAll('[data-go]')].map((b) => b.dataset.go),
  );
  if (ways.join() !== 'trial,settings') failures.push(`no hub: unexpected menu (${ways})`);
  if (!/No hay hub/.test(await page.evaluate(() => document.body.innerText)))
    failures.push('no hub: the menu does not say how to start a hub');
  await click(page, '[data-go=settings]');
  await page.waitForSelector('[data-controls]');
  // On a computer, "Help others connect" (carrying for others on the game's mesh): on by default, kept when switched off.
  const bridgeText = () => page.evaluate(() => document.querySelector('[data-bridge] small')?.textContent ?? '');
  if (!/^Sí/.test(await bridgeText())) failures.push(`no hub: "help others connect" is not on by default (${await bridgeText()})`);
  await click(page, '[data-bridge]');
  if ((await bridgeText()) !== 'No' || (await page.evaluate(() => localStorage.getItem('pf.bridge'))) !== 'off')
    failures.push('no hub: switching "help others connect" off did not take');
  await click(page, '[data-bridge]');
  await click(page, '[data-controls]');
  await page.waitForSelector('button[data-a=jump][data-d=keys]');
  await click(page, 'button[data-a=jump][data-d=keys]');
  await sleep(200);
  await page.keyboard.press('KeyK');
  if (
    !(await until(
      page,
      () =>
        [...document.querySelectorAll('.sheet tr')].some(
          (tr) =>
            /Saltar/.test(tr.textContent) &&
            [...tr.querySelectorAll('kbd')].some((k) => k.textContent === 'K'),
        ),
      3000,
    ))
  )
    failures.push('no hub: changing the jump key in the settings did not take');
  // The second key of the same action, on its own: the first one stays.
  await click(page, 'button[data-a=jump][data-d=keys][data-i="1"]');
  await sleep(200);
  await page.keyboard.press('KeyL');
  if (
    !(await until(
      page,
      () => {
        const tr = [...document.querySelectorAll('.sheet tr')].find((x) => /Saltar/.test(x.textContent));
        return (
          [...(tr?.querySelectorAll('td:first-of-type kbd') ?? [])].map((k) => k.textContent).join() ===
          'K,L,W'
        );
      },
      3000,
    ))
  )
    failures.push('no hub: changing the second jump key did not keep the first and the third');
  // The controls sheet sits in the middle of the screen.
  const off = await page.evaluate(() => {
    const b = document.querySelector('.sheet.controls').getBoundingClientRect();
    return Math.abs(b.left + b.width / 2 - innerWidth / 2) + Math.abs(b.top + b.height / 2 - innerHeight / 2);
  });
  if (off > 8) failures.push(`no hub: the controls are not centred (${Math.round(off)} px off)`);
  await click(page, '.sheet [data-reset]'); // back to the default keys for the race below
  await click(page, '.sheet [data-close]');
  await click(page, '[data-back]');
  await page.waitForSelector('[data-go=trial]');
  await click(page, '[data-go=trial]');
  await chooseRunner(page);
  await page.waitForSelector('[data-track]');
  await click(page, '[data-track]');
  await page.focus('.stage');
  await sleep(3500); // the countdown
  await page.keyboard.down('ArrowRight');
  await sleep(1500);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.press('Escape');
  if (
    !(await until(
      page,
      () => /Pausa/.test(document.querySelector('.overlay:not([hidden]) h3')?.textContent ?? ''),
      3000,
    ))
  )
    failures.push('time trial: Escape did not open the pause menu');
  if (errors.length) failures.push(`no hub: page errors: ${errors.join(' | ')}`);
  await page.close();
}

/** The test page with `players` side by side; resolves once every one sees all of them in the room. */
async function testPage(lang, players) {
  const { page, errors } = await newPage(`${offline.base}?lang=${lang}&test=${players}&track=sprint`);
  const ready = await until(
    page,
    (n) =>
      document.querySelectorAll('.player').length === n &&
      [...document.querySelectorAll('.player')].every((p) => p.dataset.players === String(n)) &&
      [...document.querySelectorAll('[data-start]')].some((b) => !b.hidden && !b.disabled),
    30000,
    players,
  );
  return { page, errors, ready };
}
const start = (page) =>
  page.evaluate(() => [...document.querySelectorAll('[data-start]')].find((b) => !b.hidden).click());
const results = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.overlay')].map((o) =>
      [...o.querySelectorAll('tbody tr')].map((r) => r.cells[1].textContent.trim() + r.cells[3].textContent),
    ),
  );

// 4a. The keys move your runner: Ana holds right after the countdown; she must go forward on her screen.
{
  const { page, errors, ready } = await testPage('en', 2);
  if (!ready) failures.push('keys: the two players never met in the room');
  else {
    // Ben runs on his own, so he is not standing in Ana's way on the starting grid.
    await page.evaluate(() => {
      const ben = document.querySelectorAll('.auto')[1];
      ben.checked = true;
      ben.dispatchEvent(new Event('change'));
    });
    await start(page);
    await until(page, () => document.querySelector('.player').dataset.phase === 'race', 10000);
    await sleep(800);
    const x = () => page.evaluate(() => Number(document.querySelector('.player').dataset.x));
    const before = await x();
    await page.focus('.player .stage');
    await page.keyboard.down('ArrowRight');
    // Wait for the condition, not for a fixed time: a busy machine runs fewer frames a second.
    const moved = await until(
      page,
      (from) => Number(document.querySelector('.player').dataset.x) - from > 300,
      5000,
      before,
    );
    await page.keyboard.up('ArrowRight');
    if (!moved) failures.push(`keys: holding right for 5 s moved Ana only ${(await x()) - before} units`);
  }
  if (errors.length) failures.push(`keys: page errors: ${errors.join(' | ')}`);
  await page.close();
}

// 4b. A whole race of automatic runners, 3 players (one per body), Spanish, and then with 100 ms of lag.
for (const lag of [0, 100]) {
  const { page, errors, ready } = await testPage('es', 3);
  if (!ready) {
    failures.push(`race (lag ${lag}): the players never met in the room`);
    await page.close();
    continue;
  }
  await page.evaluate((lag) => {
    for (const c of document.querySelectorAll('.auto')) {
      c.checked = true;
      c.dispatchEvent(new Event('change'));
    }
    for (const r of document.querySelectorAll('.lag')) {
      r.value = String(lag);
      r.dispatchEvent(new Event('input'));
    }
  }, lag);
  await start(page);
  const done = await until(
    page,
    () =>
      [...document.querySelectorAll('.overlay:not([hidden]) table')].length ===
      document.querySelectorAll('.player').length,
    120000,
  );
  if (!done) failures.push(`race (lag ${lag}): not every screen reached the results`);
  else if (
    await page.evaluate(() =>
      [...document.querySelectorAll('.player')].some((p) => p.querySelector('.lobby')),
    )
  )
    failures.push(`race (lag ${lag}): the results show with the waiting room behind them`);
  else {
    const all = await results(page);
    if (all.some((r) => JSON.stringify(r) !== JSON.stringify(all[0])))
      failures.push(`race (lag ${lag}): the screens disagree: ${JSON.stringify(all)}`);
    if (all[0].length !== 3 || all[0].some((row) => /no llegó/.test(row)))
      failures.push(`race (lag ${lag}): not everyone finished: ${JSON.stringify(all[0])}`);
    if (
      !(await page.evaluate(() => document.querySelector('.overlay h3').textContent.startsWith('Resultados')))
    )
      failures.push(`race (lag ${lag}): the results are not in Spanish`);
    // Each row's coins in two parts: for the place, then those picked up ("5 +12").
    const coins = await page.evaluate(() =>
      [...document.querySelector('.overlay:not([hidden]) table.results').querySelectorAll('td.coins')].map(
        (td) => [
          td.querySelector('[data-place-coins]')?.textContent,
          td.querySelector('[data-picked-coins]')?.textContent,
        ],
      ),
    );
    if (!coins.length || coins.some(([a, b]) => !/^\d+$/.test(a ?? '') || !/^\+\d+$/.test(b ?? '')))
      failures.push(
        `race (lag ${lag}): the results do not show the coins for the place and those picked up (${JSON.stringify(coins)})`,
      );
    else if (coins[0][0] !== '10')
      failures.push(`race (lag ${lag}): the winner's place coins are not 10 (${coins[0][0]})`);
  }
  if (errors.length) failures.push(`race (lag ${lag}): page errors: ${errors.join(' | ')}`);
  await page.close();
}

await browser.close();
online.server.close();
offline.server.close();
if (failures.length) {
  console.error(`Platform Race in Chrome:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(
  'platform race: sign-up, remembered session, a private room joined through the invite link and with its code, the vote held back while someone changes runner and then opening for everyone, bots that everyone in the room sees and can take out, racing two bots with the circuit music, the pause menu and the sound settings, a phone upright and sideways, a phone locked in the middle of a race and a page loaded again that goes on with it, a quick race meeting in a public room, a player of another room linked to them on the game mesh, a guest who then saves the progress and deletes the account, a colour bought in the shop and worn, another who saves it with Google and finds itself in the rankings, the time trial without a hub and its pause menu, the settings changing a key and switching "help others connect", the keys, and races of 3 automatic runners (no lag and 100 ms) with the same results on every screen',
);
