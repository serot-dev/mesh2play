// Mesh2Play — developed by Serot.Dev — MIT License
import { fromHex, toBase64 } from '@mesh2play/core';
import { sha256 } from '@mesh2play/proof';

/**
 * The staff page served at `/admin`: signed in with a staff account or the admin token (kept in
 * memory only), each sees what it may do: who is online and the edge hubs, reports, verdicts and appeals,
 * the accounts, the staff and its roles, what is published on a calendar, rooms, maintenance, and what
 * the hub and the staff did. The PHP hub serves the
 * same file (`hub-php/src/admin.html`; a test keeps the two identical).
 */
export const ADMIN_PAGE = String.raw`<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Mesh2Play hub</title>
<style>
:root { color-scheme: light dark; --bg: #f5f6f8; --card: #fff; --line: #dfe2e8; --ink: #1b1f27; --soft: #5d6675; --main: #2457d6; --on: #fff; --bad: #b3261e; --good: #14713d; --chip: #eaeef8; }
@media (prefers-color-scheme: dark) { :root { --bg: #14161b; --card: #1d2027; --line: #343944; --ink: #e8eaf0; --soft: #a3abb9; --main: #86a8ff; --on: #10131a; --bad: #ff8f86; --good: #7ad79b; --chip: #2a2f3b; } }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { font: 15px/1.45 system-ui, sans-serif; margin: 0; color: var(--ink); background: var(--bg); }
header { display: flex; align-items: center; gap: 12px; padding: 10px 16px; background: var(--card); border-bottom: 1px solid var(--line); }
header h1 { font-size: 16px; margin: 0; flex: 1; }
header span { color: var(--soft); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
nav { display: flex; flex-wrap: wrap; gap: 4px; padding: 8px 12px; background: var(--card); border-bottom: 1px solid var(--line); position: sticky; top: 0; z-index: 2; }
nav button { white-space: nowrap; border-color: transparent; background: none; color: var(--soft); }
nav button[aria-current] { background: var(--chip); color: var(--ink); font-weight: 600; }
main { max-width: 1100px; margin: 0 auto; padding: 16px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 14px; margin: 0 0 14px; }
.card h2 { font-size: 16px; margin: 0 0 8px; }
.card h3 { font-size: 14px; margin: 14px 0 6px; }
.row { display: flex; gap: 8px; flex-wrap: wrap; align-items: end; }
.top { display: flex; gap: 8px; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.top h2 { margin: 0; font-size: 18px; flex: 1; }
label { display: grid; gap: 3px; font-size: 13px; color: var(--soft); flex: 1 1 180px; margin: 0 0 8px; }
label.one { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; color: var(--ink); }
input, select, textarea, button { font: inherit; color: inherit; border: 1px solid var(--line); border-radius: 7px; padding: 7px 10px; background: var(--card); }
input:not([type=checkbox]), select, textarea { width: 100%; }
textarea { min-height: 68px; resize: vertical; }
button { cursor: pointer; }
button.main { background: var(--main); border-color: var(--main); color: var(--on); }
button.bad { color: var(--bad); border-color: currentColor; }
button.link { border: 0; padding: 0; background: none; color: var(--main); font-family: ui-monospace, monospace; font-size: 13px; }
button:disabled { opacity: .5; cursor: default; }
:focus-visible { outline: 2px solid var(--main); outline-offset: 1px; }
.chip { display: inline-block; background: var(--chip); border-radius: 99px; padding: 1px 9px; font-size: 12px; margin: 0 4px 2px 0; }
.soft { color: var(--soft); font-size: 13px; }
.bad { color: var(--bad); }
.any { overflow-wrap: anywhere; }
.good { color: var(--good); }
.text { white-space: pre-wrap; overflow-wrap: anywhere; margin: 6px 0; }
#say { margin: 0 0 12px; }
#say:empty { display: none; }
.sum { display: flex; gap: 8px; flex-wrap: wrap; margin: 0 0 12px; }
.sum div { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; font-size: 13px; }
.sum b { display: block; font-size: 18px; }
.wide { overflow-x: auto; background: var(--card); border: 1px solid var(--line); border-radius: 10px; }
table { border-collapse: collapse; width: 100%; font-size: 14px; }
th, td { text-align: left; padding: 6px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
td { min-width: 84px; }
td .text { margin: 0; min-width: 260px; }
th { color: var(--soft); font-weight: 600; white-space: nowrap; }
tr:last-child td { border-bottom: 0; }
.cal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 3px; }
.cal span { color: var(--soft); font-size: 12px; text-align: center; }
.cal button { display: flex; flex-direction: column; gap: 2px; min-height: 52px; padding: 4px; text-align: left; overflow: hidden; }
.cal button.off { opacity: .55; }
.cal button.now b { color: var(--main); text-decoration: underline; }
.cal button[aria-pressed=true] { background: var(--chip); border-color: var(--main); }
.cal b { font-size: 13px; }
.cal i { display: block; height: 6px; border-radius: 3px; background: var(--soft); font-size: 0; font-style: normal; }
.cal i.event { background: var(--main); }
.cal i.notice { background: var(--bad); }
.cal i.config { background: var(--good); }
@media (min-width: 760px) { .cal button { min-height: 84px; } .cal i, .cal i.event, .cal i.notice, .cal i.config { height: auto; padding: 0 5px; border-left: 3px solid var(--soft); background: var(--chip); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .cal i.event { border-color: var(--main); } .cal i.notice { border-color: var(--bad); } .cal i.config { border-color: var(--good); } }
tr.group td { background: var(--chip); font-weight: 600; }
</style>
</head>
<body>
<header><h1>Mesh2Play hub</h1><span id="who"></span><button id="out" hidden></button></header>
<nav id="tabs" hidden></nav>
<main><p id="say" role="status"></p><div id="view"></div></main>
<script>
(function () {
  'use strict';
  var es = /^es\b/i.test(navigator.language || '');
  // Every text, in English and in Spanish.
  var TEXTS = {
    token: ['Admin token', 'Token de admin'], email: ['Email', 'Correo'], password: ['Password', 'Contraseña'],
    signIn: ['Sign in', 'Entrar'], signOut: ['Sign out', 'Salir'], staff: ['Staff account', 'Cuenta de staff'], byToken: ['With the admin token', 'Con el token de admin'],
    signNote: ['Nothing is kept in this browser: closing or reloading the page signs you out.', 'No se guarda nada en este navegador: al cerrar o recargar la página, sales.'],
    noPerm: ['No permission, or wrong token.', 'Sin permiso, o token incorrecto.'], wrong: ['Wrong email or password.', 'Correo o contraseña incorrectos.'], gone: ['Signed out: sign in again.', 'Sesión terminada: vuelve a entrar.'],
    fail: ['The hub answered: ', 'El hub respondió: '], down: ['The hub cannot be reached.', 'No se puede contactar con el hub.'], done: ['Done.', 'Hecho.'], sure: ['Sure?', '¿Seguro?'], refresh: ['Refresh', 'Actualizar'], none: ['Nothing here.', 'Nada por aquí.'],
    notFound: ['Not found.', 'No se encontró.'], badValue: ['Something in the form is not right.', 'Hay algo mal en el formulario.'], conflict: ['It changed meanwhile, or it cannot be done now: refresh.', 'Ha cambiado mientras tanto, o ahora no se puede: actualiza.'], big: ['Too long.', 'Demasiado largo.'], full: ['Too much published at once: end something first.', 'Demasiado publicado a la vez: termina algo antes.'],
    // tabs
    online: ['Online', 'Conectados'], reports: ['Reports', 'Avisos'], appeals: ['Appeals', 'Apelaciones'], people: ['Accounts', 'Cuentas'], find: ['Player', 'Jugador'], team: ['Staff', 'Staff'], published: ['Published', 'Publicado'], rooms: ['Rooms', 'Salas'], server: ['Server', 'Servidor'], activity: ['Activity', 'Actividad'],
    // online
    device: ['Device', 'Dispositivo'], role: ['Role', 'Papel'], links: ['Connections', 'Conexiones'], carries: ['Carries for others', 'Lleva a otros'], players: ['players', 'jugadores'], roomsN: ['rooms', 'salas'], guest: ['guest', 'invitado'],
    m: ['phone', 'móvil'], t: ['tablet', 'tablet'], p: ['PC', 'PC'], l: ['direct (local network)', 'directa (red local)'], s: ['direct (internet)', 'directa (internet)'], T: ['direct via TURN', 'directa por TURN'], b: ['through another player', 'por otro jugador'], h: ['through the hub', 'por el hub'], k: ['connecting', 'conectando'], x: ['not connected', 'sin conexión'],
    pairs: ['pairs', 'parejas'], neighbours: ['mesh neighbours', 'vecinos en la malla'], noInfo: ['no data', 'sin datos'], gameMesh: [' (the game\'s mesh)', ' (la malla del juego)'], openWorld: [' (the open world)', ' (el mundo abierto)'], shown: ['shown', 'mostrados'],
    ne: ['easy NAT', 'NAT fácil'], nh: ['hard NAT', 'NAT difícil'], nu: ['NAT unknown', 'NAT desconocido'], u0: ['UDP blocked', 'UDP bloqueado'], v: ['reaches hard NATs', 'llega a NAT difíciles'],
    edges: ['Edge hubs', 'Edge hubs'], state: ['State', 'Estado'], isUp: ['working', 'funciona'], isDown: ['down', 'caído'], never: ['never seen here', 'nunca visto aquí'], lastSeen: ['last seen', 'visto por última vez'], since: ['since', 'desde'],
    copies: ['running at once with the same key. If you did not start them all, somebody has its secret: change it.', 'en marcha a la vez con la misma clave. Si no los has arrancado tú, alguien tiene su secreto: cámbialo.'],
    // reports and verdicts
    reportsNote: ['What players and committees say is a hint, never proof. Look, then decide.', 'Lo que dicen jugadores y comités es una pista, nunca una prueba. Mira y luego decide.'], review: ['Look into it', 'Revisar'], trusted: ['by accounts with standing', 'de cuentas con reputación'], before: ['verdicts before', 'veredictos antes'],
    fault: ['found at fault leading a thing', 'a cargo de algo, falló'], cheating: ['cheating', 'trampas'], abuse: ['abuse', 'abuso'], name: ['name', 'nombre'], other: ['other', 'otro'], 
    decide: ['Decide', 'Decidir'], what: ['What it did', 'Qué hizo'], reason: ['Reason (the player reads it)', 'Motivo (lo lee el jugador)'], ban: ['Ban', 'Banear'], noBan: ['No', 'No'], hour: ['1 hour', '1 hora'], day: ['1 day', '1 día'], week: ['7 days', '7 días'], month: ['30 days', '30 días'], forever: ['Until lifted', 'Hasta que se levante'],
    undo: ['Undo what it won since', 'Deshacer lo que ganó desde'], preview: ['See what it would undo', 'Ver qué desharía'], clean: ['Nothing wrong: close its reports', 'Nada malo: cerrar sus avisos'], receipts: ['receipts', 'recibos'], items: ['items', 'objetos'], refunds: ['sales undone', 'ventas deshechas'], owed: ['owed', 'debe'], 
    verdicts: ['Verdicts', 'Veredictos'], stands: ['stands', 'en pie'], overturned: ['overturned', 'anulado'], by: ['by', 'por'], appealed: ['It appealed', 'Apeló'], answer: ['Answer (the player reads it)', 'Respuesta (la lee el jugador)'], uphold: ['It was right', 'Estaba bien'], overturn: ['It was wrong: give everything back', 'Estaba mal: devolverlo todo'], restored: ['receipts given back', 'recibos devueltos'], bannedIt: ['banned with it', 'baneado con él'],
    // account
    findNote: ['Account id, device key or email', 'Id de cuenta, clave de dispositivo o correo'], search: ['Find', 'Buscar'], roles: ['Roles', 'Roles'], banned: ['banned', 'baneado'], muted: ['muted', 'silenciado'], until: ['until', 'hasta'], untilLifted: ['until lifted', 'hasta que se levante'], keys: ['devices', 'dispositivos'],
    lift: ['Lift the ban', 'Levantar el baneo'], mute: ['Mute', 'Silenciar'], unmute: ['Let it write again', 'Dejarle escribir'], kick: ['Throw out now', 'Expulsar ahora'], give: ['Give', 'Dar'], money: ['Money (gold 100, gems 5)', 'Dinero (gold 100, gems 5)'], things: ['Items (hat, weapon.sword)', 'Objetos (hat, weapon.sword)'], save: ['Save', 'Guardar'], actions: ['Actions', 'Acciones'], listOf: ['separated by commas', 'separados por comas'],
    // the accounts, and the staff
    listNote: ['Start of an email, a character\'s name or an account id, or a whole device key', 'Principio de un correo, del nombre de un personaje o de un id de cuenta, o una clave de dispositivo entera'], back: ['Back to the list', 'Volver a la lista'], more: ['More', 'Más'],
    show: ['Show', 'Mostrar'], all: ['Everybody', 'Todas'], withRole: ['With a role', 'Con un rol'], account: ['Account', 'Cuenta'], characters: ['Characters', 'Personajes'],
    teamNote: ['A role counts from the next time the person signs in: changing it signs them out.', 'Un rol cuenta desde la próxima vez que esa persona entre: al cambiarlo, se cierra su sesión.'], addRole: ['Give a role', 'Dar un rol'], theRoles: ['What each role may do', 'Qué puede hacer cada rol'], otherRoles: ['Other roles, with no permission here (tester, vip)', 'Otros roles, sin permisos aquí (tester, vip)'], role1: ['Role', 'Rol'], person: ['Email or account id', 'Correo o id de cuenta'], hasIt: ['It has that role already.', 'Ya tiene ese rol.'],
    p_all: ['everything', 'todo'], p_accounts: ['see the list of accounts', 'ver la lista de cuentas'], p_ban: ['ban', 'banear'], p_mute: ['mute', 'silenciar'], p_kick: ['throw out', 'expulsar'], p_judge: ['decide on reports and appeals', 'decidir sobre avisos y apelaciones'], p_undo: ['undo what somebody won', 'deshacer lo que ganó alguien'], p_grant: ['give things', 'dar cosas'], p_resolve: ['settle disputed receipts', 'resolver recibos en disputa'], p_trust: ['choose trusted judges', 'elegir jueces de confianza'], p_flags: ['see who is online and the activity', 'ver quién está conectado y la actividad'], p_announce: ['publish news and events', 'publicar noticias y eventos'], p_config: ['publish settings', 'publicar configuración'], p_maintenance: ['maintenance and version', 'mantenimiento y versión'], p_roles: ['give roles', 'dar roles'], p_rooms: ['see and close rooms', 'ver y cerrar salas'],
    // published
    calendar: ['Calendar', 'Calendario'], prev: ['Month before', 'Mes anterior'], next: ['Next month', 'Mes siguiente'], today: ['Today', 'Hoy'], onDay: ['Publish on this day', 'Publicar este día'], calNote: ['What has no end shows on the day it starts.', 'Lo que no tiene fin sale el día en que empieza.'],
    publishNew: ['Publish', 'Publicar'], change: ['Change', 'Cambiar'], end: ['End it', 'Terminar'], type: ['Type', 'Tipo'], news: ['news', 'noticia'], event: ['event', 'evento'], config: ['settings', 'configuración'], notice: ['notice', 'aviso'], id: ['Name (the same one changes it)', 'Nombre (el mismo lo cambia)'], from: ['Starts (empty: now)', 'Empieza (vacío: ahora)'], ends: ['Ends', 'Termina'],
    lang: ['Language', 'Idioma'], title: ['Title', 'Título'], body: ['Text', 'Texto'], addLang: ['Another language', 'Otro idioma'], noLang: ['With several texts, say the language of each (en, es).', 'Con varios textos, di el idioma de cada uno (en, es).'], settings: ['Settings (in the rules: ctx.config)', 'Configuración (en las reglas: ctx.config)'], key: ['Setting', 'Ajuste'], value: ['Value (5, true, text)', 'Valor (5, true, texto)'], addSetting: ['Another setting', 'Otro ajuste'],
    who: ['Who it is for (empty: everybody)', 'Para quién es (vacío: todos)'], languages: ['Languages (es, en)', 'Idiomas (es, en)'], versions: ['Versions (1.4)', 'Versiones (1.4)'], worlds: ['Worlds', 'Mundos'], tags: ['Tags your game gives', 'Etiquetas que da tu juego'], percent: ['% of the accounts', '% de las cuentas'], phone: ['phone', 'móvil'], tablet: ['tablet', 'tablet'], computer: ['computer', 'ordenador'], gift: ['Gift, once per account (optional)', 'Regalo, una vez por cuenta (opcional)'],
    going: ['Going on', 'En marcha'], waiting: ['Waiting', 'En espera'], ended: ['Ended', 'Terminado'], claimed: ['claimed', 'reclamados'], always: ['until withdrawn', 'hasta que se retire'], minute: ['Events and settings start, change and end a minute later at the earliest, on every screen at the same tick.', 'Los eventos y la configuración empiezan, cambian y terminan como pronto un minuto después, en todas las pantallas en el mismo tick.'], everybody: ['everybody', 'todos'],
    // rooms, server, activity
    code: ['Code', 'Código'], owner: ['Owner', 'Dueño'], places: ['Players', 'Jugadores'], created: ['Created', 'Creada'], close: ['Close', 'Cerrar'], openAt: ['Visibility', 'Visibilidad'], locked: ['locked', 'cerrada'],
    maintenance: ['Maintenance', 'Mantenimiento'], isOpen: ['The server is open.', 'El servidor está abierto.'], isClosed: ['In maintenance: only staff gets in.', 'En mantenimiento: solo entra el staff.'], closeIt: ['Start maintenance', 'Empezar mantenimiento'], openIt: ['Open the server', 'Abrir el servidor'], message: ['Message for the players', 'Mensaje para los jugadores'], allowed: ['Roles that get in', 'Roles que pueden entrar'], version: ['Newest version of the game', 'Versión más nueva del juego'], versionNote: ['Older ones are told to reload or update.', 'A las más viejas se les pide recargar o actualizar.'],
    flags: ['What the hub noticed', 'Lo que notó el hub'], log: ['What the staff did', 'Lo que hizo el staff'], when: ['When', 'Cuándo'], kind: ['Kind', 'Tipo'], detail: ['Detail', 'Detalle'], action: ['Action', 'Acción'], whoDid: ['Who', 'Quién'], target: ['To', 'A']
  };
  var L = function (k) { return TEXTS[k] ? TEXTS[k][es ? 1 : 0] : k; };
  var $ = function (id) { return document.getElementById(id); };
  var auth = {}, may = {}, tab = null, looking = '', seek = { q: '', is: '' }, month = null, day = null;
  var can = function () { return may['*'] || [].some.call(arguments, function (p) { return may[p]; }); };

  /** An element: on… listeners, the other properties, and what goes inside (texts are never HTML). */
  function el(tag, props) {
    var e = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (props[k] === undefined || props[k] === null) return;
      if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), props[k]);
      else if (k in e) e[k] = props[k];
      else e.setAttribute(k, props[k]);
    });
    [].slice.call(arguments, 2).forEach(function add(kid) {
      if (Array.isArray(kid)) kid.forEach(add);
      else if (kid !== null && kid !== undefined && kid !== false) e.append(kid);
    });
    return e;
  }
  function say(text, cls) {
    $('say').textContent = text || '';
    $('say').className = cls || '';
  }
  var CODES = { forbidden: 'noPerm', unauthorized: 'gone', invalid_credentials: 'wrong', not_found: 'notFound', bad_request: 'badValue', conflict: 'conflict', too_large: 'big', limit_reached: 'full' };
  async function api(method, path, body) {
    var r;
    try {
      r = await fetch('v1' + path, { method: method, cache: 'no-store', headers: Object.assign(body === undefined ? {} : { 'content-type': 'application/json' }, auth), body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (e) {
      throw new Error(L('down'));
    }
    var data = await r.json().catch(function () { return {}; });
    if (r.ok) return data;
    var err = new Error(CODES[data.error] ? L(CODES[data.error]) : L('fail') + (data.error || r.status));
    err.code = data.error;
    throw err;
  }
  /** Does something, says how it went, and shows the tab again. */
  function act(fn, then) {
    return async function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      say('');
      try {
        var text = await fn();
        if (then !== false) await show(tab);
        say(typeof text === 'string' ? text : L('done'), 'good');
      } catch (e) {
        say(e.message, 'bad');
        if (e.code === 'unauthorized') leave();
      }
    };
  }
  /** A button that asks once more before it does it. */
  function danger(text, fn) {
    var sure = null;
    var b = el('button', { type: 'button', className: 'bad', onclick: function () {
      if (!sure) {
        b.textContent = L('sure');
        sure = setTimeout(function () { sure = null; b.textContent = text; }, 4000);
        return;
      }
      clearTimeout(sure);
      sure = null;
      b.textContent = text;
      fn();
    } }, text);
    return b;
  }
  function field(text, input) { return el('label', {}, text, input); }
  function select(options, value) {
    return el('select', {}, options.map(function (o) { return el('option', { value: o[0], selected: o[0] === value }, o[1]); }));
  }
  function check(text, on) {
    var i = el('input', { type: 'checkbox', checked: !!on });
    return { input: i, label: el('label', { className: 'one' }, i, text) };
  }
  function chip(text, cls) { return el('span', { className: 'chip ' + (cls || '') }, text); }
  function date(ms) { return new Date(ms).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }); }
  /** For an input of a date and time, in this browser's time zone; and back. */
  function local(ms) {
    if (!ms) return '';
    return new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  /** A detail of the log, its times written as times. */
  function detail(text) { return el('div', { className: 'text' }, text.replace(/\b1\d{12}\b/g, function (x) { return date(Number(x)); })); }
  function ms(value) { return value ? new Date(value).getTime() : undefined; }
  function list(value) { return value.split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
  function player(id) {
    if (!id) return '';
    if (id === 'token') return L('token');
    return el('button', { type: 'button', className: 'link', title: id, onclick: function () { openAccount(id); } }, id.slice(0, 8));
  }
  /** Shows an account. */
  function openAccount(id) {
    looking = id;
    say('');
    act(function () { tab = 'people'; return ''; })();
  }
  function table(heads, rows) {
    if (!rows.length) return el('p', { className: 'soft' }, L('none'));
    return el('div', { className: 'wide' }, el('table', {}, el('thead', {}, el('tr', {}, heads.map(function (h) { return el('th', {}, h); }))), el('tbody', {}, rows.map(function (r) {
      return r.group ? el('tr', { className: 'group' }, el('td', { colSpan: heads.length }, r.group)) : el('tr', {}, r.map(function (c) { return el('td', {}, c); }));
    }))));
  }
  function top(text) {
    return el('div', { className: 'top' }, el('h2', {}, text), [].slice.call(arguments, 1), el('button', { type: 'button', onclick: act(function () { return ''; }) }, L('refresh')));
  }
  /** "gold 100, gems 5" and "hat, weapon.sword" as something to give; undefined if both are empty. */
  function grant(money, items) {
    var add = {}, n = 0;
    list(money).forEach(function (x) {
      var m = /^(\S+)\s+(\d+)$/.exec(x);
      if (!m) throw new Error(L('badValue') + ' (' + x + ')');
      add[m[1]] = Number(m[2]);
      n++;
    });
    var kinds = list(items).map(function (kind) { return { kind: kind }; });
    if (!n && !kinds.length) return undefined;
    return Object.assign({}, n ? { add: add } : {}, kinds.length ? { items: kinds } : {});
  }
  function grantText(g) {
    return Object.keys(g.add || {}).map(function (c) { return g.add[c] + ' ' + c; }).concat((g.items || []).map(function (i) { return i.kind; }), Object.keys(g.entitle || {})).join(', ');
  }
  var SPANS = { hour: 3600000, day: 86400000, week: 7 * 86400000, month: 30 * 86400000 };
  /** 0: until lifted; undefined: no. */
  function spanUntil(v) { return v === 'forever' ? 0 : SPANS[v] ? Date.now() + SPANS[v] : undefined; }

  // ---------- who is online ----------
  var ROUTES = ['l', 's', 't', 'b', 'h', 'k', 'x'];
  function parse(info) {
    var o = {};
    (info || '').split(';').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i > 0) o[kv.slice(0, i)] = kv.slice(i + 1);
    });
    return o;
  }
  var route = function (r) { return r === 't' ? L('T') : L(r); };
  async function online() {
    var all = [], after = null, total = 0;
    for (var i = 0; i < 50; i++) {
      var page = await api('GET', '/admin/online?limit=1000' + (after ? '&after=' + encodeURIComponent(after) : ''));
      total = page.total;
      all = all.concat(page.players);
      after = page.next;
      if (!after) break;
    }
    var edges = (await api('GET', '/admin/edges')).edges;
    var dev = { m: 0, t: 0, p: 0 }, by = {}, rooms = {}, carrying = 0, hard = 0, blocked = 0, last = null, rows = [], notes = {}, people = {};
    ROUTES.forEach(function (r) { by[r] = 0; });
    // A player is in several rooms (its game's mesh, its race): counted once, and what one room knows of it holds in the others.
    all.forEach(function (p) {
      people[p.account || p.peer] = 1;
      notes[p.peer] = p.info || notes[p.peer] || '';
    });
    Object.keys(notes).forEach(function (k) {
      var o = parse(notes[k]);
      if (dev[o.d] !== undefined) dev[o.d]++;
      ROUTES.forEach(function (r) { if (Number(o[r]) > 0) by[r]++; });
      if (Number(o.c) > 0) carrying++;
      if (o.m === 'h') hard++;
      if (o.u === '0') blocked++;
    });
    all.forEach(function (p) {
      var note = p.info || notes[p.peer], o = parse(note);
      rooms[p.room] = 1;
      if (p.room !== last) {
        last = p.room;
        rows.push({ group: p.room + (p.room.indexOf('m:') === 0 ? L('gameMesh') : p.room.indexOf('w:') === 0 ? L('openWorld') : '') });
      }
      var net = [dev[o.d] !== undefined ? L(o.d) : '—'];
      if (TEXTS['n' + o.m]) net.push(L('n' + o.m));
      if (o.u === '0') net.push(L('u0'));
      if (o['6'] === '1') net.push('IPv6');
      var links = ROUTES.filter(function (r) { return Number(o[r]) > 0; }).map(function (r) { return o[r] + ' ' + route(r); });
      var carries = [];
      if (Number(o.c) > 0) carries.push(o.c + ' ' + L('pairs'));
      if (Number(o.e) > 0) carries.push(o.e + ' ' + L('neighbours'));
      if (o.v === '1') carries.push(L('v'));
      rows.push([el('span', {}, p.account ? player(p.account) : p.peer.slice(0, 8), p.guest ? ' (' + L('guest') + ')' : ''), net.join(' · '), o.r || '—', note ? links.join(' · ') || '—' : L('noInfo'), carries.join(' · ') || '—']);
    });
    var box = function (n, text) { return el('div', {}, el('b', {}, String(n)), text); };
    return [top(L('online')), el('div', { className: 'sum' }, box(Object.keys(people).length, L('players')), box(Object.keys(rooms).length, L('roomsN')), ['m', 't', 'p'].map(function (d) { return box(dev[d], L(d)); }),
      ROUTES.map(function (r) { return by[r] ? box(by[r], route(r)) : null; }), carrying ? box(carrying, L('carries')) : null, hard ? box(hard, L('nh')) : null, blocked ? box(blocked, L('u0')) : null, all.length < total ? box(all.length, L('shown')) : null),
    edges.length ? [el('h3', {}, L('edges')), table([L('edges'), L('state'), L('places')], edges.map(edgeRow)), el('h3', {}, L('rooms'))] : null,
    table([L('find'), L('device'), L('role'), L('links'), L('carries')], rows)];
  }

  function edgeRow(e) {
    return [[e.region ? el('b', {}, e.region + ' ') : null, el('span', { className: 'any' }, e.url)],
      [chip(L(e.up ? 'isUp' : 'isDown'), e.up ? 'good' : 'bad'), el('span', { className: 'soft' }, e.up ? (e.since ? L('since') + ' ' + date(e.since) : '') : e.seen ? L('lastSeen') + ' ' + date(e.seen) : L('never')), e.copies > 1 ? el('p', { className: 'bad text' }, e.copies + ' ' + L('copies')) : null],
      e.players + (e.rooms ? ' · ' + e.rooms + ' ' + L('roomsN') : '')];
  }

  // ---------- reports, verdicts and appeals ----------
  function said(r) {
    return [el('p', {}, Object.keys(r.kinds).map(function (k) { return chip(r.kinds[k] + ' ' + L(k)); }), el('span', { className: 'soft' }, r.standing + ' ' + L('trusted') + (r.verdicts ? ' · ' + r.verdicts + ' ' + L('before') : '') + ' · ' + date(r.at))),
      r.latest.filter(function (x) { return x.detail; }).map(function (x) { return el('p', { className: 'text soft' }, player(x.by), ' ' + L(x.kind) + ': ' + x.detail); })];
  }
  async function reports() {
    var all = (await api('GET', '/admin/reports')).accounts;
    return [top(L('reports')), el('p', { className: 'soft' }, L('reportsNote')), all.length ? all.map(function (r) {
      return el('div', { className: 'card' }, el('div', { className: 'top' }, el('h2', {}, player(r.account)), el('button', { type: 'button', className: 'main', onclick: function () { openAccount(r.account); } }, L('review'))), said(r));
    }) : el('p', { className: 'soft' }, L('none'))];
  }
  function undone(u) {
    var parts = [u.undone.length + (u.more ? '+' : '') + ' ' + L('receipts')];
    if (u.items.length) parts.push(u.items.length + ' ' + L('items') + ' (' + u.items.slice(0, 5).map(function (i) { return i.kind; }).join(', ') + (u.items.length > 5 ? '…' : '') + ')');
    u.money.slice(0, 5).forEach(function (m) { parts.push(m.taken + ' ' + m.currency + ' (' + m.account.slice(0, 8) + (m.owed ? ', ' + L('owed') + ' ' + m.owed : '') + ')'); });
    if (u.refunds.length) parts.push(u.refunds.length + ' ' + L('refunds'));
    return parts.join(' · ');
  }
  function verdictText(v) {
    return [el('p', {}, chip(L(v.kind)), chip(L(v.status), v.status === 'stands' ? '' : 'good'), v.until !== undefined ? chip(L('bannedIt') + ' ' + (v.until ? L('until') + ' ' + date(v.until) : L('untilLifted'))) : null, v.undone ? chip(v.undone + ' ' + L('receipts')) : null, el('span', { className: 'soft' }, date(v.at) + ' · ' + L('by') + ' ', player(v.by))),
      el('p', { className: 'text' }, v.reason), v.appeal ? el('p', { className: 'text soft' }, L('appealed') + ' (' + date(v.appeal.at) + '): ' + v.appeal.text) : null, v.answer ? el('p', { className: 'text soft' }, '→ ' + L(v.answer.upheld ? 'uphold' : 'overturn') + (v.answer.text ? ': ' + v.answer.text : '')) : null];
  }
  /** Overturned a hundred receipts at a time, until everything is back. */
  async function overturn(id, text) {
    var n = 0, r;
    do {
      r = await api('POST', '/admin/appeal', Object.assign({ verdict: id, upheld: false }, text && !n ? { text: text } : {}));
      n += r.restored.length;
    } while (r.more && r.restored.length);
    return L('done') + ' ' + n + ' ' + L('restored');
  }
  async function appeals() {
    var all = (await api('GET', '/admin/verdicts?appealed=1')).verdicts;
    return [top(L('appeals')), all.length ? all.map(function (v) {
      var text = el('textarea', { maxLength: 1000 });
      return el('div', { className: 'card' }, el('h2', {}, player(v.account)), verdictText(v), field(L('answer'), text), el('div', { className: 'row' },
        el('button', { type: 'button', onclick: act(function () { return api('POST', '/admin/appeal', { verdict: v.id, upheld: true, text: text.value }); }) }, L('uphold')),
        danger(L('overturn'), act(function () { return overturn(v.id, text.value); }))));
    }) : el('p', { className: 'soft' }, L('none'))];
  }
  function judge(id, open) {
    var what = select(['cheating', 'abuse', 'name', 'other'].map(function (k) { return [k, L(k)]; })), reason = el('textarea', { required: true, maxLength: 500 });
    var ban = select(['noBan', 'day', 'week', 'month', 'forever'].map(function (k) { return [k, L(k)]; })), undo = check(L('undo')), since = el('input', { type: 'datetime-local', 'aria-label': L('undo'), value: local(Date.now() - 86400000) }), seen = el('p', { className: 'soft text' });
    var decide = act(async function () {
      var until = spanUntil(ban.value), from = undo.input.checked ? ms(since.value) : undefined;
      var r = await api('POST', '/admin/verdict', Object.assign({ account: id, kind: what.value, reason: reason.value }, until === undefined ? {} : { until: until }, from === undefined ? {} : { undo: { since: from } })), text = r.undo ? undone(r.undo) : '';
      for (var more = r.undo && r.undo.more; more;) more = (await api('POST', '/admin/undo', { account: id, since: from, verdict: r.verdict.id })).more;
      return L('done') + ' ' + text;
    });
    return el('form', { onsubmit: decide }, el('h3', {}, L('decide')), el('div', { className: 'row' }, field(L('what'), what), can('ban') ? field(L('ban'), ban) : null), field(L('reason'), reason),
      can('undo') ? el('div', { className: 'row' }, undo.label, el('div', { style: 'flex:1 1 180px' }, since), el('button', { type: 'button', onclick: act(async function () {
        undo.input.checked = true;
        seen.textContent = undone(await api('POST', '/admin/undo', { account: id, since: ms(since.value), preview: true }));
        return '';
      }, false) }, L('preview'))) : null, seen,
      el('div', { className: 'row' }, el('button', { className: 'main' }, L('decide')), open ? el('button', { type: 'button', onclick: act(function () { return api('POST', '/admin/verdict', { account: id, kind: 'clean' }); }) }, L('clean')) : null));
  }

  // ---------- the accounts, and one of them ----------
  /** Banned, muted, a guest, its roles. */
  function marks(a) {
    return [a.guest ? chip(L('guest')) : null, a.roles.map(function (r) { return chip(r); }),
      a.bannedUntil !== null ? chip(L('banned') + ' ' + (a.bannedUntil ? L('until') + ' ' + date(a.bannedUntil) : L('untilLifted')), 'bad') : null, a.mutedUntil !== null ? chip(L('muted') + ' ' + L('until') + ' ' + date(a.mutedUntil), 'bad') : null];
  }
  function accountTable(rows) {
    return table([L('account'), L('characters'), L('created')], rows.map(function (a) {
      return [[el('div', { className: 'any' }, a.email || ''), player(a.id), ' ', marks(a)], a.characters.join(', ') || '—', a.created ? date(a.created) : '—'];
    }));
  }
  async function accounts() {
    var url = '/admin/accounts?q=' + encodeURIComponent(seek.q) + '&is=' + seek.is, page = await api('GET', url), rows = page.accounts, box = el('div', {});
    var draw = function () {
      box.replaceChildren(accountTable(rows), page.next ? el('p', {}, el('button', { type: 'button', onclick: act(async function () {
        page = await api('GET', url + '&after=' + encodeURIComponent(page.next));
        rows = rows.concat(page.accounts);
        draw();
        return '';
      }, false) }, L('more'))) : '');
    };
    draw();
    return box;
  }
  async function people() {
    var lists = can('accounts'), note = L(lists ? 'listNote' : 'findNote'), q = el('input', { value: looking || seek.q, autocomplete: 'off' });
    var is = select([['', L('all')], ['roles', L('withRole')], ['banned', L('banned')], ['muted', L('muted')]], seek.is);
    var search = act(function () {
      var text = q.value.trim();
      looking = lists ? '' : text;
      if (lists) seek = { q: text, is: is.value };
      return '';
    });
    is.addEventListener('change', search);
    var out = [top(L('people')), el('form', { className: 'row', onsubmit: search }, field(note, q), lists ? field(L('show'), is) : null, el('button', { className: 'main', style: 'margin-bottom:8px' }, L('search')))];
    if (!looking) return lists ? out.concat(await accounts()) : out;
    if (lists) out.push(el('p', {}, el('button', { type: 'button', onclick: act(function () { looking = ''; return ''; }) }, '← ' + L('back'))));
    var x = await api('GET', '/admin/account?q=' + encodeURIComponent(looking)), a = x.account, id = a.id;
    var post = function (path, body) { return function () { return api('POST', '/admin/' + path, Object.assign({ accountId: id }, body())); }; };
    out.push(el('div', { className: 'card' }, el('h2', { className: 'text' }, id), el('p', {}, marks({ guest: a.guest, roles: a.roles, bannedUntil: x.bannedUntil, mutedUntil: x.mutedUntil })),
      el('p', { className: 'soft' }, [a.email, a.keys.length + ' ' + L('keys'), x.items + ' ' + L('items')].concat(Object.keys(x.balances).map(function (c) { return x.balances[c] + ' ' + c; })).filter(Boolean).join(' · ')),
      x.reports ? [el('h3', {}, L('reports') + ' (' + x.reports.total + ')'), said(x.reports)] : null, can('judge') ? judge(id, !!x.reports) : null));
    var acts = [], span = select(['hour', 'day', 'week', 'month'].map(function (k) { return [k, L(k)]; }));
    if (can('mute')) acts.push(el('div', { className: 'row' }, x.mutedUntil !== null ? el('button', { type: 'button', onclick: act(post('mute', function () { return { until: 0 }; })) }, L('unmute')) : [field(L('mute'), span), el('button', { type: 'button', style: 'margin-bottom:8px', onclick: act(post('mute', function () { return { until: spanUntil(span.value) }; })) }, L('mute'))]));
    if (can('kick')) acts.push(danger(L('kick'), act(post('kick', function () { return {}; }))));
    if (can('ban')) {
      var how = select(['day', 'week', 'month', 'forever'].map(function (k) { return [k, L(k)]; }));
      if (x.bannedUntil !== null) acts.push(' ', el('button', { type: 'button', onclick: act(post('ban', function () { return { banned: false }; })) }, L('lift')));
      else if (!can('judge')) acts.push(el('div', { className: 'row' }, field(L('ban'), how), danger(L('ban'), act(post('ban', function () { var u = spanUntil(how.value); return Object.assign({ banned: true }, u ? { until: u } : {}); })))));
    }
    if (can('grant')) {
      var money = el('input', { autocomplete: 'off' }), items = el('input', { autocomplete: 'off' });
      acts.push(el('form', { className: 'row', onsubmit: act(function () {
        var g = grant(money.value, items.value);
        if (!g) throw new Error(L('badValue'));
        return post('grant', function () { return { grant: g }; })();
      }) }, field(L('money'), money), field(L('things'), items), el('button', { style: 'margin-bottom:8px' }, L('give'))));
    }
    if (can('roles')) acts.push(rolesForm(a, (await api('GET', '/admin/roles')).roles));
    if (acts.length) out.push(el('div', { className: 'card' }, el('h2', {}, L('actions')), acts));
    if (x.verdicts && x.verdicts.length) out.push(el('div', { className: 'card' }, el('h2', {}, L('verdicts')), x.verdicts.map(function (v) {
      return el('div', {}, verdictText(v), v.status === 'stands' ? danger(L('overturn'), act(function () { return overturn(v.id, ''); })) : null);
    })));
    return out;
  }

  // ---------- the staff and its roles ----------
  /** What a role may do, in words. */
  function mayText(perms) { return perms.map(function (p) { return p === '*' ? L('p_all') : TEXTS['p_' + p] ? L('p_' + p) : p; }).join(', '); }
  /** Whether whoever is here may give that role: only somebody who may do all of it. */
  function mine(perms) { return perms.every(function (p) { return can(p); }); }
  function rolesForm(a, all) {
    var names = Object.keys(all).sort(), boxes = names.map(function (n) {
      var c = check(n, a.roles.indexOf(n) >= 0);
      c.input.disabled = !mine(all[n]);
      c.label.title = mayText(all[n]);
      return { name: n, input: c.input, label: c.label };
    });
    var others = el('input', { value: a.roles.filter(function (r) { return names.indexOf(r) < 0; }).join(', '), autocomplete: 'off' });
    return el('form', { onsubmit: act(function () {
      return api('POST', '/admin/roles', { accountId: a.id, roles: boxes.filter(function (b) { return b.input.checked; }).map(function (b) { return b.name; }).concat(list(others.value)) });
    }) }, el('h3', {}, L('roles')), el('div', { className: 'row' }, boxes.map(function (b) { return b.label; })), el('div', { className: 'row' }, field(L('otherRoles'), others), el('button', { style: 'margin-bottom:8px' }, L('save'))), el('p', { className: 'soft' }, L('teamNote')));
  }
  async function team() {
    var all = (await api('GET', '/admin/roles')).roles, names = Object.keys(all).sort(), rows = [], after = null;
    for (var i = 0; i < 20; i++) {
      var page = await api('GET', '/admin/accounts?is=roles&limit=100' + (after ? '&after=' + encodeURIComponent(after) : ''));
      rows = rows.concat(page.accounts);
      after = page.next;
      if (!after) break;
    }
    // Those who may do something here go first.
    var works = function (a) { return a.roles.some(function (r) { return all[r] && all[r].length; }) ? 0 : 1; };
    rows.sort(function (x, y) { return works(x) - works(y); });
    var may = names.filter(function (n) { return mine(all[n]); }), who = el('input', { required: true, maxLength: 254, autocomplete: 'off' }), role = select([['', '—']].concat(may.map(function (n) { return [n, n]; })));
    role.required = true;
    return [top(L('team')), accountTable(rows), after ? el('p', { className: 'soft' }, rows.length + ' ' + L('shown')) : null,
      may.length ? el('form', { className: 'card', style: 'margin-top:14px', onsubmit: act(async function () {
        var a = (await api('GET', '/admin/account?q=' + encodeURIComponent(who.value.trim()))).account;
        if (a.roles.indexOf(role.value) >= 0) throw new Error(L('hasIt'));
        await api('POST', '/admin/roles', { accountId: a.id, roles: a.roles.concat(role.value) });
      }) }, el('h2', {}, L('addRole')), el('div', { className: 'row' }, field(L('person'), who), field(L('role1'), role), el('button', { className: 'main', style: 'margin-bottom:8px' }, L('addRole'))), el('p', { className: 'soft' }, L('teamNote'))) : null,
      el('h3', {}, L('theRoles')), table([L('role1'), L('theRoles')], names.map(function (n) { return [chip(n), mayText(all[n]) || '—']; }))];
  }

  // ---------- what is published ----------
  function audienceText(a) {
    if (!a) return L('everybody');
    return Object.keys(a).map(function (k) { return k === 'percent' ? a[k] + ' %' : k + ': ' + a[k].join(', '); }).join(' · ');
  }
  function textOf(t) {
    if (t === undefined || typeof t === 'string') return t || '';
    var lang = (navigator.language || 'en').split('-')[0];
    return t[lang] || t.en || t[Object.keys(t).sort()[0]];
  }
  function editor(p) {
    p = p || {};
    var types = [].concat(can('announce') ? ['news', 'notice', 'event'] : [], can('config') ? ['config'] : []);
    var type = select(types.map(function (k) { return [k, L(k)]; }), p.type), id = el('input', { value: p.id || '', required: true, maxLength: 64, pattern: '[A-Za-z0-9][A-Za-z0-9._:\\-]*', autocomplete: 'off', readOnly: !!p.id });
    if (p.id) type.disabled = true;
    var from = el('input', { type: 'datetime-local', value: p.from > Date.now() ? local(p.from) : '' }), until = el('input', { type: 'datetime-local', value: local(p.until) });
    // One title and text for each language, or one for all (its language left empty).
    var texts = el('div', {}), rows = [];
    var lang = function (l, title, body) {
      var r = { l: el('input', { value: l, placeholder: 'es', maxLength: 20, autocomplete: 'off' }), title: el('input', { value: title, maxLength: 200 }), body: el('textarea', { value: body, maxLength: 4000 }) };
      rows.push(r);
      texts.append(el('div', { className: 'row' }, field(L('lang'), r.l), field(L('title'), r.title)), field(L('body'), r.body));
    };
    var plain = function (t) { return typeof t === 'string' ? { '': t } : t || {}; }, ti = plain(p.title), bo = plain(p.body), langs = Object.keys(Object.assign({}, ti, bo));
    (langs.length ? langs : ['']).forEach(function (l) { lang(l, ti[l] || '', bo[l] || ''); });
    var settings = el('div', {}), pairs = [];
    var pair = function (k, v) {
      var r = { k: el('input', { value: k, autocomplete: 'off' }), v: el('input', { value: v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v), autocomplete: 'off' }) };
      pairs.push(r);
      settings.append(el('div', { className: 'row' }, field(L('key'), r.k), field(L('value'), r.v)));
    };
    Object.keys(p.content || {}).forEach(function (k) { pair(k, p.content[k]); });
    if (!pairs.length) pair('', undefined);
    var a = p.audience || {}, many = {};
    ['languages', 'versions', 'roles', 'worlds', 'tags'].forEach(function (k) { many[k] = el('input', { value: (a[k] || []).join(', '), autocomplete: 'off' }); });
    var devices = ['phone', 'tablet', 'computer'].map(function (d) { return Object.assign(check(L(d), (a.devices || []).indexOf(d) >= 0), { d: d }); }), percent = el('input', { type: 'number', min: 0, max: 100, step: 'any', value: a.percent === undefined ? '' : a.percent });
    var g = p.gift || {}, money = el('input', { value: Object.keys(g.add || {}).map(function (c) { return c + ' ' + g.add[c]; }).join(', '), autocomplete: 'off' }), items = el('input', { value: (g.items || []).map(function (i) { return i.kind; }).join(', '), autocomplete: 'off' });
    var send = act(async function () {
      var out = { id: id.value.trim(), type: type.value }, audience = {}, content = {};
      if (from.value) out.from = ms(from.value);
      if (until.value) out.until = ms(until.value);
      ['title', 'body'].forEach(function (k) {
        var filled = rows.filter(function (r) { return r[k].value.trim(); });
        if (!filled.length) return;
        if (filled.length === 1 && !filled[0].l.value.trim()) out[k] = filled[0][k].value;
        else {
          out[k] = {};
          filled.forEach(function (r) {
            if (!r.l.value.trim()) throw new Error(L('noLang'));
            out[k][r.l.value.trim()] = r[k].value;
          });
        }
      });
      pairs.forEach(function (r) {
        if (!r.k.value.trim()) return;
        var v = r.v.value;
        try { v = JSON.parse(v); } catch (e) { /* a text */ }
        content[r.k.value.trim()] = v;
      });
      if (Object.keys(content).length) out.content = content;
      Object.keys(many).forEach(function (k) { var l = list(many[k].value); if (l.length) audience[k] = l; });
      var d = devices.filter(function (x) { return x.input.checked; }).map(function (x) { return x.d; });
      if (d.length) audience.devices = d;
      if (percent.value !== '') audience.percent = Number(percent.value);
      if (Object.keys(audience).length) out.audience = audience;
      // (What this form cannot write of a gift, attributes and passes, stays as it was if nothing else changed.)
      var gift = can('grant') && out.type !== 'config' ? grant(money.value, items.value) : undefined;
      if (gift) out.gift = grantText(gift) === grantText({ add: g.add, items: g.items }) ? g : gift;
      await api('POST', '/admin/publications', out);
    });
    return el('form', { className: 'card', onsubmit: send }, el('h2', {}, p.id ? L('change') : L('publishNew')), el('div', { className: 'row' }, field(L('type'), type), field(L('id'), id)), el('div', { className: 'row' }, field(L('from'), from), field(L('ends'), until)), el('p', { className: 'soft' }, L('minute')),
      texts, el('button', { type: 'button', onclick: function () { lang('', '', ''); } }, L('addLang')),
      el('h3', {}, L('settings')), settings, el('button', { type: 'button', onclick: function () { pair('', undefined); } }, L('addSetting')),
      el('h3', {}, L('who')), el('div', { className: 'row' }, Object.keys(many).map(function (k) { return field(L(k), many[k]); }), field(L('percent'), percent)), el('div', { className: 'row' }, devices.map(function (d) { return d.label; })),
      can('grant') ? [el('h3', {}, L('gift')), el('div', { className: 'row' }, field(L('money'), money), field(L('things'), items))] : null, el('p', {}, el('button', { className: 'main' }, L('publishNew'))));
  }
  /** What is published, on the days of a month; 'publish' opens the form for a day. */
  function calendar(all, publish) {
    var lang = navigator.language || 'en', box = el('div', { className: 'card' });
    var at = function (y, m, d) { return new Date(y, m, d).getTime(); }, now = new Date();
    if (month === null) month = at(now.getFullYear(), now.getMonth(), 1);
    var name = function (p) { return textOf(p.title) || textOf(p.body).slice(0, 60) || p.id; };
    /** What goes on between two times: of several versions of one thing, the last (it comes first in all). */
    var during = function (from, to) {
      var on = {};
      all.forEach(function (p) { if (!on[p.id] && p.from < to && (p.until ? p.until > from && p.until > p.from : p.from >= from)) on[p.id] = p; });
      return Object.keys(on).map(function (id) { return on[id]; }).sort(function (a, b) { return a.from - b.from; });
    };
    var draw = function (focus) {
      var y = new Date(month).getFullYear(), m = new Date(month).getMonth(), first = 1 - (new Date(y, m, 1).getDay() + 6) % 7, cells = [], days = [], picked = null;
      for (var i = 0; i < 7; i++) days.push(el('span', {}, new Date(2024, 0, 1 + i).toLocaleDateString(lang, { weekday: 'short' }))); // (a Monday)
      for (var d = first; d < first + 42; d++) {
        if ((d - first) % 7 === 0 && at(y, m, d) >= at(y, m + 1, 1)) break;
        (function (from, to) {
          var on = during(from, to), when = new Date(from), press = function () { day = day === from ? null : from; draw(from); };
          var b = el('button', { type: 'button', className: (when.getMonth() === m ? '' : 'off ') + (from <= Date.now() && Date.now() < to ? 'now' : ''), 'aria-pressed': String(day === from), 'aria-label': when.toLocaleDateString(lang, { day: 'numeric', month: 'long' }) + (on.length ? ': ' + on.map(name).join(', ') : ''), onclick: press },
            el('b', {}, String(when.getDate())), on.slice(0, 4).map(function (p) { return el('i', { className: p.type }, name(p)); }), on.length > 4 ? el('small', {}, '+' + (on.length - 4)) : null);
          if (day === from) picked = { from: from, to: to, on: on, when: when };
          if (focus === from) focus = b;
          cells.push(b);
        })(at(y, m, d), at(y, m, d + 1));
      }
      var go = function (n) { return function () { month = at(y, m + n, 1); day = null; draw(); }; };
      box.replaceChildren(el('div', { className: 'top' }, el('h2', {}, new Date(month).toLocaleDateString(lang, { month: 'long', year: 'numeric' })),
        el('button', { type: 'button', 'aria-label': L('prev'), onclick: go(-1) }, '‹'), el('button', { type: 'button', onclick: function () { month = day = null; box.replaceWith(calendar(all, publish)); } }, L('today')), el('button', { type: 'button', 'aria-label': L('next'), onclick: go(1) }, '›')),
      el('div', { className: 'cal', role: 'group', 'aria-label': L('calendar') }, days, cells), picked ? el('div', {}, el('h3', {}, picked.when.toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' })), picked.on.length ? picked.on.map(function (p) {
        return el('p', {}, chip(L(p.type)), name(p) + ' ', el('span', { className: 'soft' }, date(p.from) + ' → ' + (p.until ? date(p.until) : L('always'))));
      }) : el('p', { className: 'soft' }, L('none')), picked.to > Date.now() ? el('button', { type: 'button', onclick: function () { publish({ from: picked.from }); } }, L('onDay')) : null) : el('p', { className: 'soft' }, L('calNote')));
      if (focus && focus.focus) focus.focus();
    };
    draw();
    return box;
  }
  async function published() {
    var all = (await api('GET', '/admin/publications')).publications.reverse(), now = Date.now(), form = el('div', { style: 'scroll-margin-top:64px' });
    var open = function (p) {
      form.replaceChildren(editor(p));
      form.scrollIntoView({ block: 'start' });
    };
    var group = function (name, which) {
      var some = all.filter(which);
      return some.length ? [el('h3', {}, L(name)), some.map(function (p) {
        var mine = can(p.type === 'config' ? 'config' : 'announce');
        return el('div', { className: 'card' }, el('div', { className: 'top' }, el('h2', {}, textOf(p.title) || textOf(p.body).slice(0, 60) || p.id), mine ? el('div', {}, el('button', { type: 'button', onclick: function () { open(p); } }, L('change')), ' ', name === 'ended' ? null : danger(L('end'), act(function () { return api('DELETE', '/admin/publications/' + p.id); }))) : null),
          el('p', {}, chip(L(p.type)), chip(p.id + ' · ' + p.version), p.gift ? chip(grantText(p.gift) + ' · ' + p.claimed + ' ' + L('claimed')) : null, el('span', { className: 'soft' }, date(p.from) + ' → ' + (p.until ? date(p.until) : L('always')) + ' · ' + audienceText(p.audience))),
          p.body && p.title ? el('p', { className: 'text' }, textOf(p.body)) : null, p.content ? el('p', { className: 'text soft' }, Object.keys(p.content).map(function (k) { return k + ' = ' + JSON.stringify(p.content[k]); }).join('\n')) : null);
      })] : null;
    };
    return [top(L('published'), el('button', { type: 'button', className: 'main', onclick: function () { open(); } }, L('publishNew'))), calendar(all, open), form,
      group('going', function (p) { return p.from <= now && !(p.until <= now); }), group('waiting', function (p) { return p.from > now; }), group('ended', function (p) { return p.until <= now; }), all.length ? null : el('p', { className: 'soft' }, L('none'))];
  }

  // ---------- rooms, server, activity ----------
  async function rooms() {
    var all = (await api('GET', '/admin/rooms')).rooms;
    return [top(L('rooms')), table([L('code'), L('type'), L('places'), L('owner'), L('openAt'), L('created'), ''], all.map(function (r) {
      return [r.code, r.type, r.players + '/' + r.max, player(r.owner), r.visibility + (r.locked ? ' · ' + L('locked') : ''), date(r.created), danger(L('close'), act(function () { return api('POST', '/admin/rooms/close', { room: r.id }); }))];
    }))];
  }
  async function server() {
    var s = await api('GET', '/status'), message = el('input', { maxLength: 500, value: s.message }), roles = el('input', { value: 'admin, gm, moderator', autocomplete: 'off' }), version = el('input', { value: s.clientVersion, maxLength: 32, autocomplete: 'off' });
    var change = function (body) { return act(function () { return api('POST', '/admin/status', body()); }); };
    return [top(L('server')), el('div', { className: 'card' }, el('h2', {}, L('maintenance')), el('p', { className: s.maintenance ? 'bad' : 'good' }, L(s.maintenance ? 'isClosed' : 'isOpen')),
      s.maintenance ? el('button', { type: 'button', className: 'main', onclick: change(function () { return { maintenance: false }; }) }, L('openIt'))
        : [el('div', { className: 'row' }, field(L('message'), message), field(L('allowed') + ' (' + L('listOf') + ')', roles)), danger(L('closeIt'), change(function () { return { maintenance: true, message: message.value, allowRoles: list(roles.value) }; }))]),
    el('form', { className: 'card', onsubmit: change(function () { return { clientVersion: version.value.trim() }; }) }, el('h2', {}, L('version')), el('p', { className: 'soft' }, L('versionNote')), el('div', { className: 'row' }, field(L('version'), version), el('button', { style: 'margin-bottom:8px' }, L('save'))))];
  }
  async function activity() {
    var got = await Promise.all([api('GET', '/admin/flags'), api('GET', '/admin/log')]);
    return [top(L('activity')), el('h3', {}, L('flags')), table([L('when'), L('find'), L('kind'), L('detail')], got[0].flags.map(function (f) { return [date(f.at), player(f.account), f.kind, detail(f.detail)]; })),
      el('h3', {}, L('log')), table([L('when'), L('whoDid'), L('action'), L('target'), L('detail')], got[1].log.map(function (e) { return [date(e.at), player(e.actor), e.action, /^[0-9a-f-]{36}$/.test(e.target) ? player(e.target) : e.target, detail(e.detail)]; }))];
  }

  // ---------- signing in, and the tabs each may see ----------
  var TABS = [['online', online, ['flags']], ['reports', reports, ['judge']], ['appeals', appeals, ['judge']], ['people', people, ['accounts', 'flags', 'judge', 'ban', 'mute', 'kick', 'grant', 'undo', 'roles']], ['team', team, ['roles']], ['published', published, ['announce', 'config']], ['rooms', rooms, ['rooms']], ['server', server, ['maintenance']], ['activity', activity, ['flags']]];
  var shown = 0;
  async function show(name) {
    tab = name;
    var mine = TABS.filter(function (t) { return can.apply(null, t[2]); }), turn = ++shown;
    $('tabs').replaceChildren.apply($('tabs'), mine.map(function (t) { return el('button', { type: 'button', 'aria-current': t[0] === name ? 'page' : null, onclick: function () { say(''); if (t[0] === 'people') looking = ''; act(function () { tab = t[0]; return ''; })(); } }, L(t[0])); }));
    try {
      var kids = await mine.find(function (t) { return t[0] === name; })[1]();
      if (turn === shown) $('view').replaceChildren(el('div', {}, kids));
    } catch (e) {
      if (turn === shown && name === 'people' && looking) $('view').replaceChildren(el('div', {}, (looking = '', await people())));
      throw e;
    }
  }
  function leave() {
    auth = {};
    may = {};
    looking = '';
    seek = { q: '', is: '' };
    month = day = null;
    shown++;
    $('tabs').hidden = $('out').hidden = true;
    $('who').textContent = '';
    enter();
  }
  async function begin(signIn) {
    say('');
    try {
      await signIn();
      var me = await api('GET', '/admin/me');
      me.may.forEach(function (p) { may[p] = true; });
      var first = TABS.find(function (t) { return can.apply(null, t[2]); });
      if (!first) throw new Error(L('noPerm'));
      $('who').textContent = me.actor === 'token' ? L('token') : me.actor.slice(0, 8);
      $('tabs').hidden = $('out').hidden = false;
      await show(first[0]);
    } catch (e) {
      auth = {};
      say(e.message, 'bad');
    }
  }
  function enter() {
    var email = el('input', { type: 'email', required: true, autocomplete: 'username' }), password = el('input', { type: 'password', required: true, autocomplete: 'current-password' }), token = el('input', { type: 'password', required: true, autocomplete: 'off', id: 't' });
    $('view').replaceChildren(el('div', { className: 'row', style: 'align-items:start' }, el('form', { className: 'card', style: 'flex:1 1 280px', onsubmit: function (e) {
      e.preventDefault();
      begin(async function () { auth = { authorization: 'Bearer ' + (await api('POST', '/auth/login', { email: email.value, password: password.value })).token }; });
    } }, el('h2', {}, L('staff')), field(L('email'), email), field(L('password'), password), el('button', { className: 'main' }, L('signIn'))), el('form', { className: 'card', style: 'flex:1 1 280px', onsubmit: function (e) {
      e.preventDefault();
      begin(async function () { auth = { 'x-admin-token': token.value.trim() }; });
    } }, el('h2', {}, L('byToken')), field(L('token'), token), el('button', { id: 'go' }, L('signIn')))), el('p', { className: 'soft' }, L('signNote')));
  }
  $('out').textContent = L('signOut');
  $('out').addEventListener('click', function () { say(''); leave(); });
  enter();
})();
</script>
</body>
</html>
`;

/** Only its own script and style run, by their hash: nothing written into the page would. */
const only = (tag: string) => `'sha256-${toBase64(fromHex(sha256(ADMIN_PAGE.split(`<${tag}>`)[1]!.split(`</${tag}>`)[0]!)))}'`;

/** Its headers: never cached, never framed, and it may only talk to this hub. */
export const ADMIN_PAGE_HEADERS: Record<string, string> = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy': `default-src 'none'; script-src ${only('script')}; style-src ${only('style')}; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
};
