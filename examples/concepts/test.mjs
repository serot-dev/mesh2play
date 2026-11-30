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
    const [a] = await page.$$('canvas');
    const box = await a.boundingBox();
    await page.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.9); // Ana walks to the bottom right
    await sleep(2500);
    // Ben's canvas, bottom-right corner: Ana's colour must be there.
    const seen = await page.evaluate(() => {
      const c = document.querySelectorAll('canvas')[1];
      const d = c
        .getContext('2d')
        .getImageData(c.width * 0.8, c.height * 0.8, c.width * 0.2, c.height * 0.2).data;
      for (let i = 0; i < d.length; i += 4)
        if (d[i] === 0x5e && d[i + 1] === 0xd6 && d[i + 2] === 0xf0) return true;
      return false;
    });
    return seen || "Ben's screen did not show Ana where she walked";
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
    return ok || `Ben did not get the filtered line: ${JSON.stringify(await texts(page, '.lines'))}`;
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
    return (
      /rollbacks [1-9]/.test(info.join(' ')) || `no rollback under 150 ms of lag: ${JSON.stringify(info)}`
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
