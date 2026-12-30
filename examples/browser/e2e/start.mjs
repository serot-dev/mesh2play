// Mesh2Play — developed by Serot.Dev — MIT License
/* global document, location, KeyboardEvent, dispatchEvent, setTimeout, fetch */
// The three first pages of the guide, followed to the letter in real Chrome: the hub, the page and the code are
// read from the documentation itself, in English and in Spanish, and two people use what comes out.
//   node examples/browser/e2e/start.mjs
// Needs Chrome (CHROME=path) and puppeteer-core.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
/** The files a page of the guide tells to make: each block says its file in its first line. */
const files = (lang, page) => {
  const out = {};
  for (const [, code] of readFileSync(path.join(root, 'docs', lang, 'guide', `${page}.md`), 'utf8').matchAll(/^```(?:ts|html)\n(.*?)^```$/gms)) {
    const name = /^(?:\/\/|<!--) ([\w.]+\.(?:ts|html))/.exec(code)?.[1];
    if (name) out[name] = `${out[name] ?? ''}${code}\n`;
  }
  return out;
};
const HUB = 'http://localhost:8080', PAGE = 'http://localhost:5173';
const freePort = () => new Promise((done) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => done(port));
  });
});
const hubPort = await freePort(), pages = {};
const web = createServer((req, res) => {
  const [, page, file] = req.url.split('?')[0].split('/'), js = file === 'main.ts';
  res.writeHead(pages[page] ? 200 : 404, { 'content-type': js ? 'text/javascript' : 'text/html' });
  res.end(pages[page]?.[js ? 'main.ts' : 'index.html']);
}).listen(0, '127.0.0.1');
await new Promise((r) => web.once('listening', r));
const site = `http://localhost:${web.address().port}`;
/** On ports nobody uses, and in a folder of its own. */
const here = (code, page) => code.replaceAll(HUB, `http://localhost:${hubPort}`).replaceAll(PAGE, site).replace('listen(8080)', `listen(${hubPort})`).replace('"/main.ts"', `"/${page}/main.ts"`);

for (const lang of ['', 'es']) for (const page of ['quick-start', 'board', 'virtual-room']) {
  const name = page + lang, made = files(lang, page);
  const bundled = await build({ stdin: { contents: here(made['main.ts'], name), resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', target: 'es2022', write: false });
  pages[name] = { 'index.html': here(made['index.html'], name), 'main.ts': bundled.outputFiles[0].text };
}
const cache = path.join(root, 'node_modules/.cache/mesh2play');
mkdirSync(cache, { recursive: true });
const hub = path.join(cache, 'first-hub.mjs');
writeFileSync(hub, (await build({ stdin: { contents: here(files('', 'quick-start')['hub.ts']), resolveDir: root, loader: 'ts' }, bundle: true, packages: 'external', platform: 'node', format: 'esm', write: false })).outputFiles[0].text);
let running;
/** A new hub for each page: one address makes only a few guests a minute. */
const newHub = async () => {
  if (running) await new Promise((r) => running.once('exit', r).kill());
  running = spawn(process.execPath, [hub], { stdio: 'inherit' });
  while (!(await fetch(`http://localhost:${hubPort}/v1/health`).then((r) => r.ok, () => false))) await new Promise((r) => setTimeout(r, 50));
};

const puppeteer = (await import(process.env.PUPPETEER ?? 'puppeteer-core')).default;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--headless=new'] });
const errors = [], steps = {};
/** Two people: one opens the page, the other its address in a private window. */
const windows = [];
const two = async (name) => {
  for (const w of windows.splice(0)) await w.close();
  await newHub();
  const open = async (url) => {
    const window = await browser.createBrowserContext(), page = await window.newPage();
    windows.push(window);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    // (No icon, and a signal to somebody who has just left: nothing is wrong.)
    page.on('console', (m) => m.type() === 'error' && !/favicon|signal\/send/.test(m.location().url) && errors.push(`${name}: ${m.text()} ${m.location().url}`));
    page.on('dialog', (d) => d.dismiss());
    await page.goto(url);
    await page.waitForFunction(() => location.hash.length > 1, { timeout: 20_000 }).catch(() => errors.push(`${name}: nobody entered`));
    return page;
  };
  const ana = await open(`${site}/${name}/`);
  return [ana, await open(ana.url())];
};
const until = (page, fn, ...args) => page.waitForFunction(fn, { timeout: 20_000 }, ...args).then(() => true, () => false);
const click = (page, what) => page.$eval(what, (e) => e.click());
const press = (page) => page.evaluate(() => {
  dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
  setTimeout(() => dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight' })), 500);
});
/** The other person's square is there, and away from where everybody starts. */
const sees = (page) => until(page, () => {
  const c = document.querySelector('canvas'), { data } = c.getContext('2d').getImageData(30, 0, 200, 20);
  for (let i = 0; i < data.length; i += 4) if (data[i] === 255 && data[i + 1] === 99 && data[i + 2] === 71) return true; // tomato
  return false;
});
for (const lang of ['', 'es']) {
  {
    const [ana, ben] = await two(`quick-start${lang}`);
    await press(ana);
    steps[`game${lang}: ben sees ana move`] = await sees(ben);
    await Promise.all([click(ana, 'button'), click(ben, 'button')]);
    const said = [];
    for (const p of [ana, ben]) {
      await until(p, () => document.querySelector('output').textContent !== '');
      said.push(await p.$eval('output', (e) => e.textContent));
    }
    steps[`game${lang}: one gets the chest`] = said.sort().join() === (lang ? 'Alguien llegó antes,Es tuyo' : 'It is yours,Somebody got there first') || said.join();
  }
  {
    const [ana, ben] = await two(`board${lang}`);
    await ana.type('input', '<b>Buy paint</b>');
    await click(ana, 'form button');
    steps[`board${lang}: ben sees the card`] = await until(ben, () => document.querySelector('li')?.textContent === '<b>Buy paint</b>: todo');
    await click(ben, 'li');
    steps[`board${lang}: ana sees it moved`] = await until(ana, () => document.querySelector('li')?.textContent.endsWith(': doing'));
    await click(ana, '[value=yes]');
    await click(ben, '[value=no]');
    steps[`board${lang}: both votes`] = await until(ana, () => document.querySelector('#vote output').textContent === '1 / 1' && document.querySelector('#vote b').textContent.endsWith('?'));
    await ben.mouse.move(200, 120);
    steps[`board${lang}: ana sees ben's cursor`] = await until(ana, () => document.querySelector('i')?.style.left === '200px');
  }
  {
    const [ana, ben] = await two(`virtual-room${lang}`);
    await press(ana);
    steps[`room${lang}: ben sees ana walk`] = await sees(ben);
    await click(ana, '#present');
    await click(ana, '#next');
    await click(ben, '#clap');
    steps[`room${lang}: slide 2 and a clap`] = await until(ben, () => / 2 · 👏 1$/.test(document.querySelector('h1').textContent));
    await ana.close();
    for (let i = 0; i < 40 && !steps[`room${lang}: ben goes on`]; i++) {
      await click(ben, '#present');
      await click(ben, '#next');
      steps[`room${lang}: ben goes on`] = await ben.waitForFunction(() => / 3 · /.test(document.querySelector('h1').textContent), { timeout: 500 }).then(() => true, () => false);
    }
    steps[`room${lang}: the countdown`] = await until(ben, () => /^\d+ s$/.test(document.querySelector('output').textContent));
  }
}
await browser.close();
running.kill();
rmSync(hub);
const ok = !errors.length && Object.values(steps).every((x) => x === true);
console.log(ok ? 'browser e2e: the first game, the first board and the first virtual room, made by following the guide to the letter, in English and Spanish' : `browser e2e: FAILED ${JSON.stringify({ steps, errors }, null, 1)}`);
process.exit(ok ? 0 : 1);
