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
  args: ['--no-sandbox', '--headless=new'],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (page, fn, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150))
    if (await page.evaluate(fn)) return true;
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
    if (!(await until(page, ready))) return 'the host never sent the bags';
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
    await click(1, '[data-g=wood]'); // …until the host answers
    const truth = await until(
      page,
      () => !document.querySelectorAll('.bag')[1].textContent.includes('×99'),
      5000,
    );
    return truth || 'the cheat stayed on screen after the host answered';
  },
  async skills(page) {
    const both = () =>
      document.querySelectorAll('.bars')[0]?.textContent &&
      document.querySelectorAll('.bars')[1]?.textContent;
    if (!(await until(page, both))) return 'the fight never started';
    const click = (i, c) =>
      page.evaluate((i, c) => document.querySelectorAll('.player')[i].querySelector(c).click(), i, c);
    await click(1, '.spam'); // 5 fireballs at once: the cooldown lets one through
    await sleep(1500);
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
};

const names = fs
  .readdirSync(dir)
  .map((f) => f.replace(/\.html$/, ''))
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
