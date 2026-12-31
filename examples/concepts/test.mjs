/* global document, Event, setTimeout */
// Mesh2Play — developed by Serot.Dev — MIT License
// Plays every concept example in real Chrome, as a reader would: the pages the docs publish
// (docs/public/demos/concepts/*.html, built by examples/browser/build.mjs), two players each, a hub
// inside the page, real WebRTC. Each example has one check of what it promises to show.
//   node examples/browser/build.mjs && node examples/concepts/test.mjs
// Needs Chrome (CHROME=path) and puppeteer-core, like examples/browser/e2e/run.mjs.
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { URL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.join(root, 'docs/public/demos/concepts');
const server = createServer((req, res) => {
  const file = path.join(dir, path.basename(new URL(req.url, 'http://x').pathname));
  if (!file.endsWith('.html') || !fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const puppeteer = (await import(process.env.PUPPETEER ?? 'puppeteer-core')).default;
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  // Sound starts without a click here (a real player clicks Start voice), and no microphone is needed.
  // A fake microphone (a beep) that needs no permission prompt, for the voice example's microphone option.
  args: [
    '--no-sandbox',
    '--headless=new',
    '--autoplay-policy=no-user-gesture-required',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
  ],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (page, fn, ms = 15000, ...args) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150))
    if (await page.evaluate(fn, ...args)) return true;
  return false;
};
const texts = (page, sel) =>
  page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent), sel);

/** What each example must show, checked through its page only. */
const checks = {
  async move(page) {
    if (
      !(await until(page, () =>
        [...document.querySelectorAll('.log')].every((l) => l.textContent.includes('connected to a player')),
      ))
    )
      return 'the players never connected';
    // Where Ana's colour is on Ben's canvas (the centre of her dot), or null.
    const anaOnBen = () =>
      page.evaluate(() => {
        const c = document.querySelectorAll('canvas')[1];
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let sx = 0,
          sy = 0,
          n = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i] !== 0x5e || d[i + 1] !== 0xd6 || d[i + 2] !== 0xf0) continue;
          sx += (i / 4) % c.width;
          sy += Math.floor(i / 4 / c.width);
          n++;
        }
        return n ? { x: sx / n, y: sy / n } : null;
      });
    const [a] = await page.$$('canvas');
    const box = await a.boundingBox();
    await page.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.9); // Ana walks to the bottom right
    await sleep(2500);
    const walked = await anaOnBen();
    if (!walked || walked.x < 250 || walked.y < 160)
      return `Ben's screen did not show Ana where she walked: ${JSON.stringify(walked)}`;
    // Held arrows move all the time they are held, two at once diagonally (no stop-and-go).
    await page.keyboard.down('ArrowLeft');
    await page.keyboard.down('ArrowUp');
    await sleep(1000);
    await page.keyboard.up('ArrowLeft');
    await page.keyboard.up('ArrowUp');
    await sleep(800);
    const after = await anaOnBen();
    const ok = after && walked.x - after.x > 100 && walked.y - after.y > 100; // ~3 px a frame for a second
    return (
      ok ||
      `holding two arrows did not move Ana diagonally on Ben's screen: ${JSON.stringify({ walked, after })}`
    );
  },
  async chat(page) {
    if (
      !(await until(page, () =>
        [...document.querySelectorAll('.player header small')].every((s) =>
          s.textContent.includes('connected to 1'),
        ),
      ))
    )
      return 'the players never connected';
    await sleep(300);
    const [a] = await page.$$('input');
    await a.type('hello idiot');
    await a.press('Enter');
    const ok = await until(
      page,
      () => document.querySelectorAll('.lines')[1].textContent.includes('Ana: hello *****'),
      5000,
    );
    if (!ok) return `Ben did not get the filtered line: ${JSON.stringify(await texts(page, '.lines'))}`;
    // Two more strikes: Ben's screen mutes Ana for a minute and tells her.
    for (const line of ['idiot again', 'and idiot']) {
      await a.type(line);
      await a.press('Enter');
      await sleep(300);
    }
    const told = await until(
      page,
      () => document.querySelectorAll('.log')[0].textContent.includes('muted you for 60 s'),
      5000,
    );
    if (!told) return `Ana was not told she was muted: ${JSON.stringify(await texts(page, '.log'))}`;
    await a.type('can you read me?');
    await a.press('Enter');
    await sleep(800);
    const hidden = !(await texts(page, '.lines'))[1].includes('can you read me');
    return hidden || 'Ben still sees the lines of a player he muted';
  },
  async rollback(page) {
    if (
      !(await until(
        page,
        () => [...document.querySelectorAll('.info')].every((s) => /^tick (\d{3,})/.test(s.textContent)),
        20000,
      ))
    )
      return 'the match did not run';
    await page.evaluate(() => {
      for (const r of document.querySelectorAll('input[type=range]')) {
        r.value = '150';
        r.dispatchEvent(new Event('input'));
      }
    });
    const [a] = await page.$$('canvas');
    const box = await a.boundingBox();
    await page.mouse.move(box.x + 10, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 10, box.y + box.height - 10, { steps: 30 });
    await sleep(1500);
    await page.mouse.up();
    await sleep(1500);
    const info = await texts(page, '.info');
    if (!/rollbacks [1-9]/.test(info.join(' '))) return `no rollback under 150 ms of lag: ${JSON.stringify(info)}`;
    // A single click (no holding) walks Ana to the point, centred on it (within a few px, not
    // overshooting and turning back because of the input delay), and she stays still there.
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.75);
    await sleep(3500);
    const ana = await page.evaluate(() => {
      const c = document.querySelectorAll('canvas')[0];
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let sx = 0, sy = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] !== 0x5e || d[i + 1] !== 0xd6 || d[i + 2] !== 0xf0) continue;
        sx += (i / 4) % c.width;
        sy += Math.floor(i / 4 / c.width);
        n++;
      }
      return n ? { x: sx / n / c.width, y: sy / n / c.height } : null;
    });
    await sleep(500);
    const still = await page.evaluate(() => {
      const c = document.querySelectorAll('canvas')[0];
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let sx = 0, n = 0;
      for (let i = 0; i < d.length; i += 4)
        if (d[i] === 0x5e && d[i + 1] === 0xd6 && d[i + 2] === 0xf0) {
          sx += (i / 4) % c.width;
          n++;
        }
      return n ? sx / n / c.width : null;
    });
    // 0.015 of the width is under 5 px of the game's 320.
    return (
      (ana && Math.abs(ana.x - 0.2) < 0.015 && Math.abs(ana.y - 0.75) < 0.025 && Math.abs(still - ana.x) < 0.005) ||
      `a click did not walk Ana onto it and stop: ${JSON.stringify({ ana, still })}`
    );
  },
  async save(page) {
    if (
      !(await until(page, () =>
        [...document.querySelectorAll('.info')].every((s) => s.textContent.includes('loaded version 0')),
      ))
    )
      return 'the devices did not load';
    const click = (i, c) =>
      page.evaluate((i, c) => document.querySelectorAll('.player')[i].querySelector(c).click(), i, c);
    await click(0, '.add');
    await click(0, '.save');
    await sleep(600);
    await click(1, '.up'); // the computer never loaded the phone's save…
    await click(1, '.save'); // …so this save conflicts, and must be merged, not lost
    const ok = await until(
      page,
      () =>
        [...document.querySelectorAll('.view')][1].textContent.includes('10') &&
        document.querySelectorAll('.info')[1].textContent.includes('loaded version 2'),
      8000,
    );
    return ok || `the conflict was not resolved: ${JSON.stringify(await texts(page, '.view'))}`;
  },
  async craft(page) {
    const ready = () => {
      const bags = [...document.querySelectorAll('.bag')];
      return bags.length === 2 && bags.every((b) => b.textContent.includes('🔨')); // [].every() is true: count first
    };
    if (!(await until(page, ready))) return 'the bags never came';
    const click = (i, c) =>
      page.evaluate((i, c) => document.querySelectorAll('.player')[i].querySelector(c).click(), i, c);
    for (const i of [0, 1]) {
      for (let k = 0; k < 3; k++) await click(i, '[data-g=iron]');
      await click(i, '[data-g=wood]');
    }
    await sleep(500);
    for (const i of [0, 1]) await click(i, '[data-c=iron_sword]');
    if (
      !(await until(
        page,
        () => [...document.querySelectorAll('.bag')].every((b) => b.textContent.includes('🗡️')),
        5000,
      ))
    )
      return `no sword was made: ${JSON.stringify(await texts(page, '.bag'))}`;
    await click(1, '.cheat'); // 99 fire swords on this screen only…
    if (!(await until(page, () => document.querySelectorAll('.bag')[1].textContent.includes('×99'), 1000))) return 'the cheat was not painted';
    const truth = await until(
      page,
      () => !document.querySelectorAll('.bag')[1].textContent.includes('×99'),
      5000,
    );
    return truth || 'the cheat stayed on screen';
  },
  async skills(page) {
    const both = () => document.querySelectorAll('.bars b').length === 4; // each screen shows the two of them
    if (!(await until(page, both))) return 'the fight never started';
    const click = (i, c) =>
      page.evaluate((i, c) => document.querySelectorAll('.player')[i].querySelector(c).click(), i, c);
    await click(1, '.spam'); // 5 fireballs at once: the cooldown lets one through
    // How each went is known once both have run it: wait for that (a busy machine is slower), then
    // a moment more, so a fifth refusal would be seen too.
    await until(page, () => (document.querySelectorAll('.log')[1].textContent.match(/refused, still recharging/g) ?? []).length >= 4, 8000);
    await sleep(500);
    const log = (await texts(page, '.log'))[1];
    const refused = (log.match(/refused, still recharging/g) ?? []).length;
    if (refused !== 4) return `expected 4 fireballs refused by the cooldown, got ${refused}: ${log}`;
    await click(0, '[data-s=stun]');
    const stunned = await until(
      page,
      () =>
        [...document.querySelectorAll('.player')[1].querySelectorAll('[data-s]')].every((b) => b.disabled),
      3000,
    );
    return stunned || 'the stun did not stop the other player';
  },
  async rooms(page) {
    const panels = () => page.$$('section.player');
    const ready = () =>
      [...document.querySelectorAll('section.player small')].length === 4 &&
      [...document.querySelectorAll('section.player small')].every((e) => e.textContent.includes('in the hub'));
    if (!(await until(page, ready))) return 'the four players never reached the hub';
    const [ana, ben, cai, dan] = await panels();
    for (const panel of [ana, ben, cai, dan]) await (await panel.$('.find')).click();
    const roomOf = (i) => page.evaluate((i) => document.querySelectorAll('.room')[i].textContent, i);
    const matched = () =>
      [...document.querySelectorAll('.room')].every((r) => r.textContent.startsWith('Match') && !r.textContent.includes('nobody'));
    if (!(await until(page, matched, 20000)))
      return `the queue did not pair everyone: ${JSON.stringify(await texts(page, '.room'))}`;
    const [ra, rc] = [await roomOf(0), await roomOf(2)];
    if (!ra.includes('Ben') || !rc.includes('Dan'))
      return `players close in skill were not paired: Ana ${ra}, Cai ${rc}`;
    // A private room: Ana opens it, Cai types the code.
    await (await ana.$('.open')).click();
    if (!(await until(page, () => /^[A-Z0-9]{6}$/.test(document.querySelectorAll('.code')[0].value))))
      return 'no room code';
    const code = await page.evaluate(() => document.querySelectorAll('.code')[0].value);
    await (await cai.$('.code')).type(code);
    await (await cai.$('.enter')).click();
    const together = () => {
      const r = [...document.querySelectorAll('.room')].map((e) => e.textContent);
      return r[0].includes('Cai') && r[2].includes('Ana') && r[0].startsWith('Room');
    };
    if (!(await until(page, together, 20000)))
      return `the private room did not connect Ana and Cai: ${JSON.stringify(await texts(page, '.room'))}`;
    await (await cai.$('.wave')).click();
    return (
      (await until(page, () => document.querySelectorAll('.log')[0].textContent.includes('👋 Cai'))) ||
      'Ana did not see the wave'
    );
  },
  async events(page) {
    // Both screens show the same events, also when Ben's clock is wrong, because they use the hub's time.
    const ready = () =>
      [...document.querySelectorAll('.events')].filter((e) => e.textContent.includes(' s')).length === 2;
    if (!(await until(page, ready, 20000))) return 'no events shown';
    await page.evaluate(() => {
      const s = document.querySelectorAll('.skew')[1];
      s.value = '12';
      s.dispatchEvent(new Event('input'));
    });
    await sleep(400);
    const times = async () =>
      (await texts(page, '.info')).map((t) => {
        const [h, m, s] = (t.match(/(\d\d):(\d\d):([\d.]+)/) ?? []).slice(1).map(Number);
        return h * 3600 + m * 60 + s;
      });
    const [ta, tb] = await times();
    if (!(Math.abs(ta - tb) < 0.5)) return `with a wrong device clock the hub's time should not change: ${ta} vs ${tb}`;
    const [ea, eb] = (await texts(page, '.events')).map((e) => e.replace(/\d+ s/g, ''));
    if (ea !== eb) return `the screens show different events: ${ea} | ${eb}`;
    await page.evaluate(() => document.querySelectorAll('.shared')[1].click());
    await sleep(400);
    const [ua, ub] = await times();
    return Math.abs(ub - ua - 12) < 0.6 || `Ben's own clock should be 12 s ahead: ${ua} vs ${ub}`;
  },
  async space(page) {
    const ready = () => document.querySelectorAll('[data-cell]').length === 80 && document.querySelectorAll('.whose')[1]?.textContent.includes('v0');
    if (!(await until(page, ready, 20000))) return 'the rooms did not load';
    const [ana, ben] = await page.$$('section.player');
    // Ana decorates two cells.
    await (await ana.$('[data-item="🪴"]')).click();
    await (await ana.$('[data-cell="3"]')).click();
    if (!(await until(page, () => document.querySelectorAll('.whose')[0].textContent.includes('v1')))) return 'Ana could not save';
    // Ben visits once Ana has told him her account (the visit button says so in the log otherwise).
    for (let i = 0; i < 20; i++) {
      await (await ben.$('.visit')).click();
      if (await until(page, () => document.querySelectorAll('.whose')[1].textContent.includes('Visiting'), 1000)) break;
    }
    const benCell = (n) => page.evaluate((n) => document.querySelectorAll('section.player')[1].querySelectorAll('[data-cell]')[n].textContent, n);
    if ((await benCell(3)) !== '🪴') return `Ben does not see Ana's plant: ${await benCell(3)}`;
    // Ana changes her room again: Ben's view follows.
    await (await ana.$('[data-item="📺"]')).click();
    await (await ana.$('[data-cell="10"]')).click();
    if (!(await until(page, () => document.querySelectorAll('section.player')[1].querySelectorAll('[data-cell]')[10].textContent === '📺')))
      return "Ben's view did not follow Ana's change";
    // Ben tries to write into Ana's room: the hub refuses.
    await (await ben.$('.cheat')).click();
    return (
      (await until(page, () => document.querySelectorAll('.log')[1].textContent.includes('forbidden'))) ||
      `the cheat was not refused: ${(await texts(page, '.log'))[1]}`
    );
  },
  async bots(page) {
    const led = () => page.evaluate(() => [...document.querySelectorAll('.log')].map((l) => l.textContent.split('\n')[0].split(' ')[0]));
    const tick = (i) => page.evaluate((i) => Number(document.querySelectorAll('.info')[i].textContent.split(': ')[1]), i);
    const agreed = () => {
      const [a, b] = [...document.querySelectorAll('.log')].map((l) => l.textContent.split('\n')[0]);
      return a === b && /^(Ana|Ben) leads/.test(a);
    };
    if (!(await until(page, agreed, 20000))) return `the two screens name another leader: ${await led()}`;
    // The bots stand round the players, and a hit knocks one over (grey) on both screens.
    await sleep(3000);
    const paint = (i, rgb) =>
      page.evaluate(
        (i, rgb) => {
          const c = document.querySelectorAll('canvas')[i];
          const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          for (let k = 0; k < d.length; k += 4)
            if (rgb.every((v, j) => d[k + j] === v)) return [(k / 4) % c.width, Math.floor(k / 4 / c.width) + 3];
          return null;
        },
        i,
        rgb,
      );
    const first = (await led())[0] === 'Ana' ? 0 : 1, other = 1 - first;
    const bot = await paint(other, [0xff, 0x6b, 0x6b]);
    if (!bot) return 'no bot drawn';
    const box = await (await page.$$('canvas'))[other].boundingBox();
    await page.mouse.click(box.x + (bot[0] * box.width) / 320, box.y + (bot[1] * box.height) / 220);
    await sleep(700);
    for (const i of [first, other]) if (!(await paint(i, [0x44, 0x4b, 0x57]))) return `the bot hit is not knocked over on panel ${i}`;
    // Whoever leads them closes its page: on the other, the bots go on and that player leads.
    const before = await tick(other);
    await (await page.$$('.close'))[first].click();
    await sleep(1500);
    const after = await tick(other);
    if (after - before < 10) return `the bots stopped when their leader left: tick ${before}, then ${after}`;
    return (await led())[other] === ['Ana', 'Ben'][other] || `nobody took the bots over: ${await led()}`;
  },
  async loot(page) {
    if (!(await until(page, () => document.querySelectorAll('.open').length === 2, 20000))) return 'no chest';
    await sleep(1500); // both devices logged in
    const [phone, computer] = await page.$$('section.player');
    const drop = (i) => page.evaluate((i) => document.querySelectorAll('.drop')[i].textContent, i);
    const openOn = async (panel, i) => {
      await (await panel.$('.open')).click();
      await until(page, (i) => document.querySelectorAll('.drop')[i].textContent !== '—', 10000, i);
      return drop(i);
    };
    const first = await openOn(phone, 0);
    if ((await openOn(phone, 0)) !== first) return 'opening again changed the drop';
    if ((await openOn(computer, 1)) !== first) return `the other device of the same account got another drop: ${await drop(1)} vs ${first}`;
    await (await phone.$('.take')).click();
    if (!(await until(page, () => document.querySelectorAll('.bag')[0].textContent !== '—'))) return 'the phone could not take it';
    await (await computer.$('.take')).click();
    if (!(await until(page, () => document.querySelectorAll('.log')[1].textContent.includes('not twice'))))
      return 'the computer took a drop already taken';
    // A new roll (it may look the same by chance, so only agreement is checked), the same on both.
    const next = await openOn(computer, 1);
    return (await openOn(phone, 0)) === next || 'the two devices disagree on the new drop';
  },
  async offline(page) {
    const mode = () => page.evaluate(() => document.querySelector('.mode').textContent);
    if (!(await until(page, () => document.querySelector('.mode')?.textContent.includes('online'), 20000))) return 'never online';
    const click = async (c) => {
      await page.click(`.${c}`);
      await sleep(300);
    };
    const logHas = (text) => until(page, (t) => document.querySelector('.log').textContent.includes(t), 10000, text);
    await click('fight'); // the chain starts
    await click('backup');
    await click('wifi'); // connection off
    await click('restart');
    if (!(await mode()).includes('offline')) return `restarting with no connection should start offline: ${await mode()}`;
    await click('fight');
    await click('chest');
    if (!(await logHas('🧰'))) return 'no chest offline';
    await click('sync');
    if (!(await logHas('No connection'))) return 'a sync with no connection should say so';
    await click('wifi'); // connection back
    await click('sync');
    if (!(await logHas('Sync accepted'))) return `the honest offline session was not accepted: ${(await texts(page, '.log'))[0]}`;
    await click('restore');
    await click('fight');
    await click('sync');
    if (!(await logHas('Sync flagged'))) return `the replay from a copy was not flagged: ${(await texts(page, '.log'))[0]}`;
    // The guide ticked all seven steps.
    const ticked = await page.evaluate(() => [...document.querySelectorAll('.guide li')].filter((li) => li.style.listStyleType.includes('✓')).length);
    return ticked === 7 || `the guide ticked ${ticked} of 7 steps`;
  },
  async proof(page) {
    // Wait until every player knows the others' accounts (they say so when a link opens).
    const ready = () => [...document.querySelectorAll('section.player small')].filter((e) => e.textContent.includes('connected to 2')).length === 3;
    if (!(await until(page, ready, 25000))) return 'the three players did not connect';
    await sleep(800);
    const [ana, ben] = await page.$$('section.player');
    await (await ana.$('.start')).click();
    if (!(await until(page, () => !document.querySelectorAll('.tap')[0].disabled, 5000))) return 'the race did not start';
    for (let i = 0; i < 8; i++) {
      await (await ana.$('.tap')).click();
      if (i < 4) await (await ben.$('.tap')).click();
      await sleep(220);
    }
    await (await ben.$('.burst')).click(); // 20 taps in one tick: only one counts
    await (await ana.$('.forge')).click(); // a tap in another player's name: ignored
    // The race ends, each player claims its own score, the judges sign, the hub records it.
    const board = () => page.evaluate(() => document.querySelectorAll('.board')[0].textContent);
    if (!(await until(page, () => /Ana: 8/.test(document.querySelectorAll('.board')[0].textContent) && /Ben: 5/.test(document.querySelectorAll('.board')[0].textContent), 25000))) // a 10 s race, then the judges
      return `the leaderboard does not show the true scores (Ana 8, Ben 4 + 1 from the autoclicker): ${await board()}`;
    await (await ana.$('.claim99')).click();
    if (!(await until(page, () => document.querySelectorAll('.log')[0].textContent.includes('Hub: score rejected (0/2'), 8000)))
      return `the fake claim was not rejected: ${(await texts(page, '.log'))[0]}`;
    return /Ana: 8/.test(await board()) || `the fake claim changed the board: ${await board()}`;
  },
  async voice(page) {
    if (!(await until(page, () => [...document.querySelectorAll('section.player small')].every((e) => e.textContent.includes('connected to 1')), 20000)))
      return 'the players did not connect';
    const [ana, ben] = await page.$$('section.player');
    await (await ana.$('.start')).click();
    await (await ben.$('.start')).click();
    // What Ana's meter says: the level in dB (-Infinity for silence) and the side.
    const meter = () =>
      page.evaluate(() => {
        const t = document.querySelectorAll('.meter')[0].textContent;
        const db = t.includes('silence') ? -Infinity : Number((t.match(/(-?\d+) dB$/) ?? [])[1] ?? NaN);
        return { t, db, side: (t.match(/· (left|right|centre) ·/) ?? [])[1] };
      });
    const hears = (fn, ms) =>
      until(
        page,
        (src) => {
          const t = document.querySelectorAll('.meter')[0].textContent;
          const db = t.includes('silence') ? -Infinity : Number((t.match(/(-?\d+) dB$/) ?? [])[1] ?? NaN);
          return new Function('db', 't', `return ${src}`)(db, t);
        },
        ms,
        fn,
      );
    if (!(await until(page, () => document.querySelectorAll('.log')[0].textContent.includes('hearing Ben'), 20000)))
      return "Ana never received Ben's voice";
    if (!(await hears('db > -40 && t.includes("right")', 10000))) return `Ana does not hear Ben, to her right: ${JSON.stringify(await meter())}`;
    const click = async (panel, fx, fy) => {
      const box = await (await panel.$('canvas')).boundingBox();
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    };
    // Far apart, past the outer circle: silence.
    await click(ana, 0.02, 0.03);
    await click(ben, 0.98, 0.97);
    if (!(await hears('t.includes("volume 0%") && db === -Infinity', 10000))) return `far apart Ana still hears Ben: ${JSON.stringify(await meter())}`;
    // Close again, Ben now to Ana's left: loud, from the left. Then Ben mutes: silence.
    await click(ana, 0.6, 0.5);
    await click(ben, 0.52, 0.5);
    if (!(await hears('db > -30 && t.includes("left")', 10000))) return `close by, Ana should hear Ben from the left: ${JSON.stringify(await meter())}`;
    await (await ben.$('.mute')).click();
    if (!(await hears('db === -Infinity', 8000))) return `Ben is muted but Ana still hears him: ${JSON.stringify(await meter())}`;
    // Stop, switch to the microphone with the noise suppression off, start again: the call comes back.
    for (const panel of [ana, ben]) await (await panel.$('.start')).click(); // stop
    await page.evaluate(() => {
      for (const sel of document.querySelectorAll('.source')) {
        sel.value = 'mic';
        sel.dispatchEvent(new Event('change'));
      }
      for (const ns of document.querySelectorAll('.ns')) ns.checked = false;
    });
    if (!(await page.evaluate(() => document.querySelector('.mic').style.display !== 'none')))
      return 'the microphone notice and filters did not appear';
    for (const panel of [ana, ben]) await (await panel.$('.start')).click(); // start with the microphone
    return (
      (await until(page, () => (document.querySelectorAll('.log')[0].textContent.match(/hearing Ben/g) ?? []).length >= 2, 20000)) ||
      'with the microphone, the call did not come back after Stop and Start'
    );
  },

  async trade(page) {
    // Every purse recorded (the panel's status line can be overwritten by the connection status).
    const ready = () =>
      document.querySelectorAll('.wallet').length === 3 &&
      [...document.querySelectorAll('.wallet')].every((w) => /🪙\s*100\b/.test(w.textContent));
    if (!(await until(page, ready, 30000))) return `the starting purses were not recorded: ${JSON.stringify(await texts(page, '.log'))}`;
    const wallet = (i) => page.evaluate((i) => document.querySelectorAll('.wallet')[i].textContent, i);
    const gold = async (i) => Number(((await wallet(i)).match(/🪙\s*(\d+)/) ?? [])[1]);
    if ((await gold(0)) !== 100 || !(await wallet(0)).includes('⚔️')) return `Ana's purse is wrong: ${await wallet(0)}`;
    const [ana, ben, cai] = await page.$$('section.player');
    const logOf = (i) => page.evaluate((i) => document.querySelectorAll('.log')[i].textContent, i);
    const logHas = (i, text, ms = 8000) => until(page, (i, text) => document.querySelectorAll('.log')[i].textContent.includes(text), ms, i, text);
    const choose = (i, cls, text) =>
      page.evaluate((i, cls, text) => {
        const sel = document.querySelectorAll('section.player')[i].querySelector(`.${cls}`);
        const opt = [...sel.options].find((o) => o.textContent.includes(text));
        if (opt) sel.value = opt.value;
        return !!opt;
      }, i, cls, text);
    // 1. A direct trade: Ana's sword for 30 of Ben's gold.
    await choose(0, 'give', '⚔️');
    await choose(0, 'to', 'Ben');
    await (await ana.$('.offer')).click();
    if (!(await until(page, () => document.querySelectorAll('.wallet')[0].textContent.includes('⚔️🔒')))) return 'the offered sword was not held';
    if (!(await until(page, () => !!document.querySelectorAll('section.player')[1].querySelector('[data-accept]')))) return 'Ben never saw the offer';
    await (await ben.$('[data-accept]')).click();
    if (!(await until(page, () => document.querySelectorAll('.wallet')[1].textContent.includes('⚔️')))) return 'Ben did not get the sword';
    const moved = () => /🪙\s*130\b/.test(document.querySelectorAll('.wallet')[0].textContent) && /🪙\s*70\b/.test(document.querySelectorAll('.wallet')[1].textContent);
    if (!(await until(page, moved, 5000))) return `the gold did not move: Ana ${await gold(0)}, Ben ${await gold(1)}`;
    // Cheat: sell an item held in a trade (Ana offers her shield to Cai, then tries to sell it).
    await choose(0, 'give', '🛡️');
    await choose(0, 'to', 'Cai');
    await (await ana.$('.offer')).click();
    await until(page, () => document.querySelectorAll('.wallet')[0].textContent.includes('🛡️🔒'));
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
    await (await ana.$('.c-locked')).click();
    if (!(await logHas(0, 'held in an open trade'))) return `selling a held item was not refused: ${await logOf(0)}`;
    // 2. The market: Ben lists his ring; Ana and Cai buy at the same moment, one gets it.
    await choose(1, 'sellItem', '💍');
    await (await ben.$('.sell')).click();
    if (!(await until(page, () => [0, 2].every((i) => !!document.querySelectorAll('section.player')[i].querySelector('[data-buy]')), 8000))) return 'the listing did not show';
    await page.evaluate(() => [0, 2].forEach((i) => document.querySelectorAll('section.player')[i].querySelector('[data-buy]').click()));
    await until(page, () => [0, 2].every((i) => /Bought\.|Already sold/.test(document.querySelectorAll('.log')[i].textContent)), 8000);
    const outcomes = [await logOf(0), await logOf(2)].map((l) => (l.includes('Bought.') ? 'bought' : l.includes('Already sold') ? 'sold_out' : '?'));
    if (outcomes.sort().join() !== 'bought,sold_out') return `two buyers at once should be one bought, one sold out: ${outcomes}`;
    // Cheat: buy your own listing (Cai lists his bow, then buys it).
    await choose(2, 'sellItem', '🏹');
    await (await cai.$('.sell')).click();
    await sleep(600);
    await (await cai.$('.c-own')).click();
    if (!(await logHas(2, 'your own sale'))) return `buying your own listing was not refused: ${await logOf(2)}`;
    // 3. An auction: Ben auctions the sword; Ana bids, Cai outbids; Ana's 9,999 bid is refused; Cai wins.
    await choose(1, 'sellItem', '⚔️');
    await page.evaluate(() => {
      const panel = document.querySelectorAll('section.player')[1];
      panel.querySelector('.auction').checked = true;
      panel.querySelector('.price').value = '10';
    });
    await (await ben.$('.sell')).click();
    if (!(await until(page, () => !!document.querySelectorAll('section.player')[0].querySelector('[data-bid]'), 8000))) return 'the auction did not show';
    await (await ana.$('[data-bid]')).click();
    await logHas(0, 'Bid placed');
    await sleep(1200);
    await (await cai.$('[data-bid]')).click();
    if (!(await logHas(2, 'Bid placed'))) return `Cai could not outbid: ${await logOf(2)}`;
    await (await ana.$('.c-rich')).click();
    if (!(await logHas(0, 'Not enough gold'))) return `a bid beyond Ana's gold was not refused: ${await logOf(0)}`;
    if (!(await until(page, () => document.querySelectorAll('.wallet')[2].textContent.includes('⚔️'), 30000))) return 'the auction did not end with Cai winning the sword';
    // Cheat: a second starting purse: the judges refuse it and the hub rejects it.
    await (await ana.$('.c-purse')).click();
    return (await logHas(0, 'purse rejected (0/2', 8000)) || `a second purse was not rejected: ${await logOf(0)}`;
  },
  async social(page) {
    const ready = () =>
      document.querySelectorAll('.nearby').length === 3 &&
      [...document.querySelectorAll('.nearby')].every((n) => n.querySelectorAll('[data-block]').length === 2);
    if (!(await until(page, ready, 25000))) return 'the players did not meet';
    const click = (i, sel) => page.evaluate((i, sel) => document.querySelectorAll('section.player')[i].querySelector(sel)?.click(), i, sel);
    const text = (i, cls) => page.evaluate((i, cls) => document.querySelectorAll('section.player')[i].querySelector(`.${cls}`).textContent, i, cls);
    const has = (i, cls, t, ms = 8000) => until(page, (i, cls, t) => document.querySelectorAll('section.player')[i].querySelector(`.${cls}`).textContent.includes(t), ms, i, cls, t);
    // Ana adds Ben (the first "Add friend" next to "Ben"); Ben accepts.
    const addByName = (i, name, action) =>
      page.evaluate((i, name, action) => {
        const html = document.querySelectorAll('section.player')[i].querySelector('.nearby').innerHTML.split('<br>');
        const line = html.find((l) => l.startsWith(name));
        const id = line && new RegExp(`data-${action}="([^"]+)"`).exec(line)?.[1];
        if (id) document.querySelectorAll('section.player')[i].querySelector(`[data-${action}="${id}"]`).click();
        return !!id;
      }, i, name, action);
    if (!(await addByName(0, 'Ben', 'add'))) return 'no Add friend for Ben';
    if (!(await until(page, () => !!document.querySelectorAll('section.player')[1].querySelector('[data-accept]'), 8000))) return 'Ben never got the request';
    await click(1, '[data-accept]');
    if (!(await has(0, 'friends', '👥 Ben'))) return `Ana and Ben are not friends: ${await text(0, 'friends')}`;
    // A private message.
    await page.evaluate(() => {
      const a = document.querySelectorAll('section.player')[0];
      a.querySelector('.text').value = 'hello Ben';
      a.querySelector('.send').click();
    });
    if (!(await has(1, 'mail', 'Ana: hello Ben'))) return `Ben did not get the message: ${await text(1, 'mail')}`;
    // A party: Ana creates it and invites Ben; Ben joins; party chat.
    await click(0, '[data-pcreate]');
    if (!(await until(page, () => !!document.querySelectorAll('section.player')[0].querySelector('[data-pinvite]'), 8000))) return 'no party invite button';
    await click(0, '[data-pinvite]');
    if (!(await until(page, () => !!document.querySelectorAll('section.player')[1].querySelector('[data-pjoin]'), 8000))) return 'Ben never got the party invitation';
    await click(1, '[data-pjoin]');
    if (!(await has(0, 'party', 'Ben'))) return `Ben is not in Ana's party: ${await text(0, 'party')}`;
    await page.evaluate(() => {
      const b = document.querySelectorAll('section.player')[1];
      const ch = b.querySelector('.channel');
      ch.value = 'party';
      b.querySelector('.text').value = 'ready?';
      b.querySelector('.send').click();
    });
    if (!(await has(0, 'mail', 'Ben: ready?'))) return `Ana did not get the party message: ${await text(0, 'mail')}`;
    // A guild: Ana founds it and invites her friends; Ben joins from the message; guild chat.
    await click(0, '[data-gcreate]');
    if (!(await has(0, 'guild', 'Ana Clan'))) return `the guild was not founded: ${await text(0, 'guild')}`;
    await click(0, '[data-ginvite]');
    if (!(await until(page, () => !!document.querySelectorAll('section.player')[1].querySelector('[data-gjoin]'), 8000))) return 'Ben never got the guild invitation';
    await click(1, '[data-gjoin]');
    if (!(await has(0, 'guild', 'Ben'))) return `Ben is not in the guild: ${await text(0, 'guild')}`;
    await page.evaluate(() => {
      const b = document.querySelectorAll('section.player')[1];
      b.querySelector('.channel').value = 'guild';
      b.querySelector('.text').value = 'for the guild';
      b.querySelector('.send').click();
    });
    if (!(await has(0, 'mail', 'Ben: for the guild'))) return `Ana did not get the guild message: ${await text(0, 'mail')}`;
    // Cai blocks Ana: Ana's request to Cai looks like an unknown account.
    if (!(await addByName(2, 'Ana', 'block'))) return 'no Block for Ana on Cai';
    await sleep(1200);
    await addByName(0, 'Cai', 'add');
    return (await has(0, 'log', 'No player with that code')) || `the blocked request was not refused as unknown: ${await text(0, 'log')}`;
  },
};

const names = fs
  .readdirSync(dir)
  .map((f) => f.replace(/\.html$/, ''))
  .filter((name) => process.argv.length < 3 || process.argv.includes(name)) // (some only: `node examples/concepts/test.mjs bots`)
  .sort();
const failed = [];
for (const name of names) {
  if (!checks[name]) {
    failed.push(`${name}: no check written for this example`);
    continue;
  }
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.setViewport({ width: 900, height: 760 });
  await page.goto(`${base}/${name}.html?lang=en`, { waitUntil: 'load' });
  const result = await checks[name](page).catch((e) => String(e));
  if (result !== true) failed.push(`${name}: ${result}`);
  else if (errors.length) failed.push(`${name}: ${errors.join(' | ')}`);
  else console.log(`✓ ${name}`);
  await page.close();
}
await browser.close();
server.close();
if (failed.length) console.error(`concept examples FAILED:\n  ${failed.join('\n  ')}`);
else console.log(`concept examples: all ${names.length} work in Chrome`);
process.exit(failed.length ? 1 : 0);
