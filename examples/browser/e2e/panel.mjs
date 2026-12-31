// Mesh2Play — developed by Serot.Dev — MIT License
/* global document, navigator, window, innerWidth */
// The staff page (/admin) in real Chrome, on a phone's screen, against a real hub: a game master
// judges a player and undoes what it won, gives it all back when it appeals, finds accounts, publishes a
// gift in two languages, sees it on the calendar and ends it, closes a room and the server; a moderator
// sees only what it may do; an admin gives a role.
//   node examples/browser/e2e/panel.mjs [url]   a hub that runs already (a PHP one too), with rooms of type `duel`; M2P_PHP_ADMIN, its admin token
// Needs Chrome (CHROME=path) and puppeteer-core (PUPPETEER=path to its entry, or installed). SHOTS=folder: a picture of each step.
// With --captures (npm run docs:captures), takes the pictures the documentation shows, in English and Spanish.
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const { HubClient } = await import(path.join(root, 'packages/hub/dist/index.js'));
const { createHub, toNodeHandler } = await import(path.join(root, 'packages/hub/dist/server.js'));
const { generateKeyPair, publicKeyOf, signReceipt } = await import(path.join(root, 'packages/proof/dist/index.js'));
const TOKEN = process.env.M2P_PHP_ADMIN ?? 'an-admin-token', run = Date.now().toString(36);
const EDGE = 'e5'.repeat(32), edges = [{ url: 'wss://edge.test/link', key: publicKeyOf(EDGE), region: 'Madrid' }, { url: 'wss://other.test/link', key: publicKeyOf('e6'.repeat(32)), region: 'Lima' }];
let url = process.argv.slice(2).find((a) => !a.startsWith('--')), srv;
if (!url) {
  srv = createServer(toNodeHandler(createHub({ secret: 'p'.repeat(40), adminToken: TOKEN, bcryptCost: 4, ratePerMinute: 1e6, edges, roomTypes: { duel: { max: 8, visibility: ['public', 'private'] } } }).fetch));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${srv.address().port}`;
}
const admin = new HubClient({ url }), PASSWORD = 'a-good-password';
const user = async (name, role) => {
  const c = new HubClient({ url }), k = generateKeyPair(), email = `${name}-${run}@test.dev`;
  const { account: { id } } = await c.register(email, PASSWORD);
  await c.registerKey(k.secretKey, k.publicKey);
  if (role) await admin.adminRoles(TOKEN, id, [role]);
  return { c, id, k, email };
};
const [ana, ben, gm, mod, judge1, judge2, judge3] = [await user('ana'), await user('ben'), await user('gm', 'gm'), await user('mod', 'moderator'), await user('j1'), await user('j2'), await user('j3')];
const judges = [judge1, judge2, judge3];
for (const j of judges) await admin.adminTrust(TOKEN, j.k.publicKey, true);
const receipt = { kind: 'grant', player: ben.id, data: { add: { gold: 300 } }, sector: 0, tick: 1, checkpoint: `c-${run}`, value: 1 };
await judge1.c.submitReceipts([{ receipt, members: judges.map((j) => j.k.publicKey), signatures: judges.map((j) => signReceipt(j.k.secretKey, j.k.publicKey, receipt)) }]);
await ana.c.report(ben.k.publicKey, 'cheating', 'Goes through the walls');
await ben.c.announce(`m:race-${run}`, ben.k.publicKey, 'd=m;l=0;s=1;t=0;b=1;h=0;k=0;x=0;c=0;e=2;m=h');
await ben.c.announce(`lobby-${run}`, ben.k.publicKey); // in two rooms: one player, and what one room knows of it holds in the other
if (srv) {
  // An edge hub, with Ben in its game's mesh through it. (A hub that runs already may list none.)
  const e = new HubClient({ url });
  await e.signInAsEdge(EDGE, edges[0].key, (await e.health()).time);
  await e.announce('m:arcade', edges[0].key, 'd=p;v=1');
  await e.edgeRelay({ run: 'ab'.repeat(16), after: 0, enter: [{ pass: (await ana.c.iceServers()).pass, peer: ana.k.publicKey, room: 'm:arcade', tab: 'x', info: 'd=p;s=2;m=e' }] });
}
await ana.c.createCharacter(`Lince ${run}`.replace(/\d/g, (d) => 'abcdefghij'[d]).slice(0, 24));
const { room } = await ana.c.createRoom(ana.k.publicKey, { type: 'duel', visibility: 'public' });
const gold = async () => (await admin.adminAccount(TOKEN, ben.id)).balances.gold ?? 0;

const puppeteer = (await import(process.env.PUPPETEER ?? 'puppeteer-core')).default;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--headless=new', '--lang=en'] });
const errors = [], steps = {};
const open = async (language = 'en-GB') => {
  const page = await (await browser.createBrowserContext()).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/40[134]|window\.theirs|Content Security Policy/.test(m.text()) && errors.push(m.text()));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument((value) => Object.defineProperty(navigator, 'language', { value }), language);
  await page.goto(`${url}/admin`);
  const stuck = async (what) => {
    console.log(JSON.stringify({ what, steps, errors, page: await page.$eval('main', (e) => e.innerText) }, null, 1));
    console.log('browser e2e: FAILED');
    process.exit(1);
  };
  /** The first button, tab or link with that text, inside a card that has `card` in it. */
  const press = async (text, card = '') => {
    const at = await page.waitForFunction((t, c) => [...document.querySelectorAll('button')].find((b) => b.offsetParent && b.textContent === t && (!c || b.closest('.card, tr')?.textContent.includes(c))), { timeout: 10_000 }, text, card).catch(() => stuck(`no button ${text} ${card}`));
    await at.click();
  };
  /** The field with that label. */
  const fill = async (label, value) => {
    const at = await page.waitForFunction((l) => {
      const all = [...document.querySelectorAll('label')].filter((x) => x.offsetParent), text = (x) => x.firstChild.textContent;
      return (all.filter((x) => text(x) === l).at(-1) ?? all.filter((x) => text(x).startsWith(l)).at(-1))?.querySelector('input, textarea, select');
    }, { timeout: 10_000 }, label).catch(() => stuck(`no field ${label}`));
    await at.evaluate((e, v) => {
      e.value = v;
    }, value);
  };
  const says = (text) => page.waitForFunction((t) => document.getElementById('say').textContent.startsWith(t), { timeout: 10_000 }, text).then(() => page.$eval('#say', (e) => e.textContent), async () => `not said: ${text}, but "${await page.$eval('#say', (e) => e.textContent)}"`);
  const shows = (text) => page.waitForFunction((t) => document.getElementById('view').textContent.includes(t), { timeout: 10_000 }, text).then(() => true, () => false);
  const shot = (name) => (process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true }) : null);
  const signIn = async (email, password, button = 'Sign in') => {
    for (const [field, value] of [['input[type=email]', email], ['input[autocomplete=current-password]', password]]) {
      await page.$eval(field, (e) => (e.value = ''));
      await page.type(field, value);
    }
    await press(button);
  };
  return { page, press, fill, says, shows, shot, signIn };
};
const p = await open();
await p.shot('0-sign-in');
await p.signIn(gm.email, 'not-the-password');
steps.wrongPassword = await p.says('Wrong email');
await p.signIn(gm.email, PASSWORD);
steps.online = await p.shows('hard NAT');
if (srv) steps.edges = await p.page.$$eval('#view tr', (l) => l.some((r) => /^Madrid .*working.*1 · 1 rooms$/.test(r.textContent)) && l.some((r) => /^Lima .*down.*never seen here/.test(r.textContent)));
steps.tabs = await p.page.$$eval('#tabs button', (l) => l.length === 8 && l.every((x) => x.getBoundingClientRect().right <= innerWidth));
// Whatever somebody managed to write into the page does not run.
steps.onlyOurs = await p.page.evaluate(async () => {
  document.body.append(Object.assign(document.createElement('script'), { textContent: 'window.theirs = true' }));
  return window.theirs === undefined;
});
const here = (await admin.call('GET', '/admin/online?limit=1000', undefined, { 'x-admin-token': TOKEN })).players;
steps.once = await p.page.evaluate((n, room) => {
  const rows = [...document.querySelectorAll('#view tr')], at = rows.findIndex((r) => r.textContent.startsWith(room));
  return document.querySelector('#view .sum b').textContent === String(n) && at >= 0 && rows[at + 1].textContent.includes('hard NAT');
}, new Set(here.map((x) => x.account ?? x.peer)).size, `lobby-${run}`) && here.filter((x) => x.peer === ben.k.publicKey).length === 2;
await p.shot('1-online');
if (process.argv.includes('--captures')) {
  await p.page.screenshot({ path: path.join(root, 'docs/public/captures', 'panel.png') });
  const spanish = await open('es-ES');
  await spanish.signIn(gm.email, PASSWORD, 'Entrar');
  await spanish.shows('NAT');
  await spanish.page.screenshot({ path: path.join(root, 'docs/public/captures', 'panel-es.png') });
}
await p.press('Reports');
steps.report = await p.shows('Goes through the walls');
await p.shot('2-reports');
await p.press('Look into it', 'Goes through the walls');
steps.account = await p.shows(ben.email);
await p.press('See what it would undo');
steps.preview = await p.shows('1 receipts · 300 gold');
steps.previewed = (await gold()) === 300;
await p.fill('Reason', 'Went through walls in three races');
await p.shot('3-player');
await p.press('Decide');
steps.decided = await p.says('Done. 1 receipts');
steps.undone = (await gold()) === 0;
await ben.c.verdicts(ben.k, { verdict: (await admin.adminVerdicts(TOKEN, { account: ben.id })).verdicts[0].id, text: 'It was a bug of the map' });
await p.press('Appeals');
steps.appeal = await p.shows('It was a bug of the map');
await p.fill('Answer', 'You are right, sorry');
await p.shot('4-appeals');
await p.press('It was wrong: give everything back', 'It was a bug of the map');
await p.press('Sure?');
steps.overturned = await p.says('Done. 1 receipts given back');
steps.back = (await gold()) === 300 && (await ben.c.verdicts(ben.k)).verdicts[0]?.answer?.text === 'You are right, sorry';
// The accounts: by a character's name, by how they are, a page at a time; one of them, and back to the list.
await p.press('Accounts');
steps.accounts = await p.shows(ana.email) && await p.shows(ben.email);
await p.fill('Start of an email', 'lince');
await p.press('Find');
steps.found = await p.page.waitForFunction((a, b) => document.querySelector('#view').textContent.includes(a) && !document.querySelector('#view').textContent.includes(b), { timeout: 10_000 }, ana.email, ben.email).then(() => true, () => false);
await p.shot('4-accounts');
await p.press(ana.id.slice(0, 8));
steps.opened = await p.shows('Actions');
await p.press('← Back to the list');
steps.back = steps.back && await p.shows('Lince');
await p.page.select('#view select', 'banned');
steps.banned = await p.shows('Nothing here.');
// A gift, in two languages, for a share of the accounts.
await p.press('Published');
await p.press('Publish');
await p.fill('Name', `gift-${run}`);
await p.fill('Language', 'en');
await p.fill('Title', 'Thank you');
await p.fill('Text', 'For playing.\nSee you!');
await p.press('Another language');
await p.fill('Title', 'Gracias');
await p.page.evaluate(() => document.querySelector('form.card button.main').click());
steps.noLanguage = await p.says('With several texts, say the language');
await p.fill('Language', 'es');
await p.fill('Setting', 'colour');
await p.fill('Value', '5');
await p.fill('% of', '100');
await p.fill('Money', 'gold 25');
await p.fill('Items', 'hat');
await p.shot('5-publish');
await p.page.evaluate(() => document.querySelector('form.card button.main').click());
steps.published = await p.says('Done.');
const mine = (await admin.publications()).list.find((x) => x.id === `gift-${run}`);
steps.publication = JSON.stringify([mine?.title, mine?.body, mine?.content, mine?.audience, mine?.gift]);
steps.claimed = (await ana.c.claimGift(`gift-${run}`).catch((e) => ({ given: `not said: ${e.code}` }))).given;
await p.press('Refresh');
steps.count = await p.shows('25 gold, hat · 1 claimed');
await p.shot('6-published');
// On the calendar, on the day it started; and the form for another day has that day in it.
steps.calendar = await p.page.evaluate((day) => {
  const now = document.querySelector('.cal button.now');
  if (!now?.getAttribute('aria-label').includes('Thank you') || Number(now.querySelector('b').textContent) !== day || [...document.querySelectorAll('.cal button')].some((b) => b.getBoundingClientRect().right > innerWidth)) return false;
  now.click();
  return document.querySelector('.cal button[aria-pressed=true]') !== null;
}, new Date().getDate()) && await p.shows('Publish on this day');
await p.shot('6-calendar');
await p.press('›');
await p.page.evaluate(() => [...document.querySelectorAll('.cal button:not(.off)')].find((b) => b.querySelector('b').textContent === '15').click());
await p.press('Publish on this day');
steps.planned = await p.page.$eval('form.card input[type=datetime-local]', (e, m) => e.value === `${m}-15T00:00`, ((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1)));
await p.press('Today');
// Changed: what is not touched stays.
await p.press('Change', `gift-${run}`);
await p.page.evaluate(() => document.querySelector('form.card button.main').click());
await p.says('Done.');
const again = (await admin.publications()).list.find((x) => x.id === `gift-${run}` && x.version === 2);
steps.same = JSON.stringify([again?.title, again?.body, again?.content, again?.audience, again?.gift]) === steps.publication;
await p.press('End it', `gift-${run}`);
await p.press('Sure?');
await p.says('Done.');
steps.ended = !(await admin.publications()).list.some((x) => x.id === `gift-${run}` && !x.until);
await p.press('Rooms');
await p.press('Close', room.code);
await p.shot('7-rooms');
await p.press('Sure?');
await p.says('Done.');
steps.roomClosed = !(await admin.adminRooms(TOKEN)).rooms.some((r) => r.id === room.id);
await p.press('Server');
await p.fill('Message', 'Back at ten');
await p.shot('8-server');
await p.press('Start maintenance');
await p.press('Sure?');
steps.closed = (await p.shows('In maintenance')) && (await admin.status()).message === 'Back at ten' && (await ana.c.me().then(() => false, (e) => e.code === 'maintenance'));
await p.press('Open the server');
steps.open = (await p.shows('The server is open')) && !!(await ana.c.me());
await p.press('Activity');
steps.activity = await p.shows('verdict');
await p.shot('9-activity');
await p.press('Sign out');
steps.signedOut = await p.shows('With the admin token');
// A moderator sees what a moderator may do, and nothing else.
const m = await open();
await m.signIn(mod.email, PASSWORD);
await m.shows('players');
steps.moderator = (await m.page.$$eval('#tabs button', (l) => l.map((x) => x.textContent))).join();
await m.press('Accounts');
await m.fill('Account id', ana.email);
await m.press('Find');
steps.moderates = (await m.shows(ana.id)) && !(await m.shows('Undo what it won').then((x) => x && m.page.$$eval('label', (l) => l.some((x) => x.offsetParent && x.textContent.includes('Undo')))));
await m.shot('10-moderator');
// An admin sees who has a role, gives one, and takes it away.
const boss = await open();
await boss.signIn((await user('boss', 'admin')).email, PASSWORD);
await boss.press('Staff');
steps.staff = await boss.shows(mod.email) && await boss.shows('decide on reports and appeals');
await boss.fill('Email or account id', ana.email);
await boss.fill('Role', 'moderator');
await boss.press('Give a role');
steps.role = await boss.says('Done.') && (await admin.adminAccount(TOKEN, ana.id)).account.roles.join() === 'moderator';
await boss.shot('11-staff');
await boss.press(ana.id.slice(0, 8));
await boss.shows('Other roles');
await boss.page.evaluate(() => [...document.querySelectorAll('label.one')].find((l) => l.textContent === 'moderator').querySelector('input').click());
await boss.fill('Other roles', 'tester');
await boss.shot('12-roles');
await boss.press('Save');
await boss.says('Done.');
steps.changed = (await admin.adminAccount(TOKEN, ana.id)).account.roles.join() === 'tester';
const ok = !errors.length && steps.wrongPassword === 'Wrong email or password.' && steps.moderator === 'Online,Reports,Appeals,Accounts,Rooms,Activity'
  && steps.publication === JSON.stringify([{ en: 'Thank you', es: 'Gracias' }, { en: 'For playing.\nSee you!' }, { colour: 5 }, { percent: 100 }, { add: { gold: 25 }, items: [{ kind: 'hat' }] }])
  && Object.values(steps).every((x) => x && !String(x).startsWith('not said'));
if (!ok) console.log(JSON.stringify({ steps, errors }, null, 1));
console.log(ok ? 'browser e2e: the staff page on a phone: a verdict with what it undid, an appeal that gives it back, a gift published, claimed and ended, a room and the server closed; accounts found and a role given; a moderator sees only its part' : 'browser e2e: FAILED');
await browser.close(); srv?.close();
process.exit(ok ? 0 : 1);
