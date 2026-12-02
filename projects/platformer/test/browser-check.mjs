/* global document, Event, setTimeout */
// Mesh2Play — developed by Serot.Dev — MIT License
// Plays Platform Race (docs/public/demos/platformer.html, built by examples/browser/build.mjs) in real
// Chrome, as a reader would: players side by side in one page, a hub inside the page, real WebRTC.
// Checks that the keys move your runner, that a race of automatic runners reaches the end on every
// screen with the same results, with and without lag, in both languages, without page errors.
//   node examples/browser/build.mjs && node projects/platformer/test/browser-check.mjs
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { URL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const file = path.join(root, 'docs/public/demos/platformer.html');
const server = createServer((req, res) => {
  if (new URL(req.url, 'http://x').pathname !== '/platformer.html') return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/platformer.html`;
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
const failures = [];

/** Opens the page with `players` panels; resolves once every panel sees all of them in the room. */
async function open(lang, players) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1300, height: 1000 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}?lang=${lang}&players=${players}`);
  const ready = await until(
    page,
    (n) =>
      [...document.querySelectorAll('.player header small')].every((s) => s.textContent.endsWith(`: ${n}`)) &&
      [...document.querySelectorAll('.start')].some((b) => !b.hidden && !b.disabled),
    30000,
    players,
  );
  return { page, errors, ready };
}
const start = (page) =>
  page.evaluate(() => [...document.querySelectorAll('.start')].find((b) => !b.hidden).click());
const results = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.overlay')].map((o) =>
      [...o.querySelectorAll('tr')].map((r) => r.cells[1].textContent.trim() + r.cells[3].textContent),
    ),
  );

// 1. The keys move your runner: Ana holds right after the countdown; she must go forward on her screen.
{
  const { page, errors, ready } = await open('en', 2);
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
    await page.focus('.player');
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

// 2. A whole race of automatic runners, 3 players (one per body), Spanish, and then with 100 ms of lag.
for (const lag of [0, 100]) {
  const { page, errors, ready } = await open('es', 3);
  if (!ready) {
    failures.push(`race (lag ${lag}): the players never met in the room`);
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
      [...document.querySelectorAll('.overlay h3')].length === document.querySelectorAll('.player').length,
    90000,
  );
  if (!done) failures.push(`race (lag ${lag}): not every screen reached the results`);
  else {
    const all = await results(page);
    if (all.some((r) => JSON.stringify(r) !== JSON.stringify(all[0])))
      failures.push(`race (lag ${lag}): the screens disagree: ${JSON.stringify(all)}`);
    if (all[0].length !== 3 || all[0].some((row) => /no llegó/.test(row)))
      failures.push(`race (lag ${lag}): not everyone finished: ${JSON.stringify(all[0])}`);
    if (!(await page.evaluate(() => document.querySelector('h3').textContent === 'Resultados')))
      failures.push(`race (lag ${lag}): the results are not in Spanish`);
  }
  if (errors.length) failures.push(`race (lag ${lag}): page errors: ${errors.join(' | ')}`);
  await page.close();
}

await browser.close();
server.close();
if (failures.length) {
  console.error(`Platform Race in Chrome:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(
  'platform race: the keys move your runner, and races of 3 automatic runners (no lag and 100 ms) end with the same results on every screen',
);
