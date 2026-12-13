// Mesh2Play — developed by Serot.Dev — MIT License

/**
 * The staff page served at `/admin`: it asks for the admin token, keeps it in memory only and shows
 * `GET /v1/admin/online`. The PHP hub serves the same file (`hub-php/src/admin.html`; a test keeps
 * the two identical).
 */
export const ADMIN_PAGE = String.raw`<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Mesh2Play hub</title>
<style>
body { font: 14px/1.4 system-ui, sans-serif; margin: 16px; color: #1d1d1f; background: #fafafa; }
h1 { font-size: 18px; margin: 0 0 12px; }
form { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
input { flex: 1; min-width: 220px; padding: 6px 8px; font: inherit; }
button { padding: 6px 14px; font: inherit; cursor: pointer; }
#err { color: #b00020; }
#sum { display: flex; gap: 8px; flex-wrap: wrap; margin: 8px 0 12px; }
#sum div { background: #fff; border: 1px solid #ddd; border-radius: 6px; padding: 6px 10px; }
#sum b { display: block; font-size: 18px; }
table { border-collapse: collapse; width: 100%; background: #fff; }
th, td { text-align: left; padding: 5px 8px; border-bottom: 1px solid #eee; vertical-align: top; }
th { background: #f0f0f0; position: sticky; top: 0; }
td.k { font-family: ui-monospace, monospace; font-size: 12px; }
.room td { background: #f6f8ff; font-weight: 600; }
</style>
</head>
<body>
<h1>Mesh2Play hub · <span id="title">online</span></h1>
<form id="f">
<input id="t" type="password" autocomplete="off" placeholder="admin token">
<button id="go">Load</button>
</form>
<p id="err"></p>
<div id="sum"></div>
<table id="tab" hidden>
<thead><tr><th id="h1"></th><th id="h2"></th><th id="h3"></th><th id="h4"></th><th id="h5"></th></tr></thead>
<tbody id="rows"></tbody>
</table>
<script>
(function () {
  var es = /^es\b/i.test(navigator.language || '');
  var L = es ? {
    title: 'conectados', load: 'Cargar', token: 'token de admin', player: 'Jugador', device: 'Dispositivo', role: 'Papel',
    links: 'Conexiones', carries: 'Hace de puente', players: 'jugadores', rooms: 'salas', guest: 'invitado',
    m: 'móvil', t: 'tablet', p: 'PC', none: '—', l: 'directa (red local)', s: 'directa (internet)', T: 'directa por TURN',
    b: 'por otro jugador', h: 'por el hub', k: 'conectando', x: 'sin conexión', c: 'parejas', e: 'vecinos en la malla',
    noinfo: 'sin datos', bridge: ' (la malla del juego)', open: ' (el mundo abierto)', more: 'Mostrando los primeros ', bad: 'Token incorrecto o sin permiso.', fail: 'No se pudo leer el hub: ',
    ne: 'NAT fácil', nh: 'NAT difícil', nu: 'NAT desconocido', u0: 'UDP bloqueado', v: 'llega a NAT difíciles'
  } : {
    title: 'online', load: 'Load', token: 'admin token', player: 'Player', device: 'Device', role: 'Role',
    links: 'Connections', carries: 'Bridges for others', players: 'players', rooms: 'rooms', guest: 'guest',
    m: 'phone', t: 'tablet', p: 'PC', none: '—', l: 'direct (local network)', s: 'direct (internet)', T: 'direct via TURN',
    b: 'through another player', h: 'through the hub', k: 'connecting', x: 'not connected', c: 'pairs', e: 'mesh neighbours',
    noinfo: 'no data', bridge: ' (the game\'s mesh)', open: ' (the open world)', more: 'Showing the first ', bad: 'Wrong token or no permission.', fail: 'Could not read the hub: ',
    ne: 'easy NAT', nh: 'hard NAT', nu: 'NAT unknown', u0: 'UDP blocked', v: 'reaches hard NATs'
  };
  var $ = function (id) { return document.getElementById(id); };
  $('title').textContent = L.title;
  $('go').textContent = L.load;
  $('t').placeholder = L.token;
  ['player', 'device', 'role', 'links', 'carries'].forEach(function (k, i) { $('h' + (i + 1)).textContent = L[k]; });
  var ROUTES = ['l', 's', 't', 'b', 'h', 'k', 'x'];
  function parse(info) {
    var o = {};
    (info || '').split(';').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i > 0) o[kv.slice(0, i)] = kv.slice(i + 1);
    });
    return o;
  }
  function label(r) { return r === 't' ? L.T : L[r]; }
  function cell(tr, text, cls) {
    var td = document.createElement('td');
    td.textContent = text;
    if (cls) td.className = cls;
    tr.appendChild(td);
  }
  function box(n, text) {
    var d = document.createElement('div');
    var b = document.createElement('b');
    b.textContent = String(n);
    d.appendChild(b);
    d.appendChild(document.createTextNode(text));
    $('sum').appendChild(d);
  }
  async function load(token) {
    var all = [], after = null, total = 0;
    for (var i = 0; i < 50; i++) {
      var r = await fetch('v1/admin/online?limit=1000' + (after ? '&after=' + encodeURIComponent(after) : ''), { headers: { 'x-admin-token': token }, cache: 'no-store' });
      if (r.status === 403) throw new Error(L.bad);
      if (!r.ok) throw new Error(L.fail + r.status);
      var page = await r.json();
      total = page.total;
      all = all.concat(page.players);
      after = page.next;
      if (!after) break;
    }
    return { all: all, total: total };
  }
  function show(res) {
    var rows = $('rows'), sum = $('sum');
    rows.textContent = '';
    sum.textContent = '';
    var dev = { m: 0, t: 0, p: 0 }, by = {}, rooms = {}, carrying = 0, hard = 0, blocked = 0;
    ROUTES.forEach(function (r) { by[r] = 0; });
    var last = null;
    res.all.forEach(function (p) {
      var o = parse(p.info);
      rooms[p.room] = 1;
      if (dev[o.d] !== undefined) dev[o.d]++;
      ROUTES.forEach(function (r) { if (Number(o[r]) > 0) by[r]++; });
      if (Number(o.c) > 0) carrying++;
      if (o.m === 'h') hard++;
      if (o.u === '0') blocked++;
      if (p.room !== last) {
        last = p.room;
        var head = document.createElement('tr');
        head.className = 'room';
        var td = document.createElement('td');
        td.colSpan = 5;
        td.textContent = p.room + (p.room.indexOf('m:') === 0 ? L.bridge : p.room.indexOf('w:') === 0 ? L.open : '');
        head.appendChild(td);
        rows.appendChild(head);
      }
      var tr = document.createElement('tr');
      cell(tr, (p.account ? p.account.slice(0, 8) : p.peer.slice(0, 8)) + (p.guest ? ' (' + L.guest + ')' : ''), 'k');
      var net = [L[o.d] || L.none];
      if (L['n' + o.m]) net.push(L['n' + o.m]);
      if (o.u === '0') net.push(L.u0);
      if (o['6'] === '1') net.push('IPv6');
      cell(tr, net.join(' · '));
      cell(tr, o.r || L.none);
      var links = ROUTES.filter(function (r) { return Number(o[r]) > 0; }).map(function (r) { return o[r] + ' ' + label(r); });
      cell(tr, p.info ? (links.join(' · ') || L.none) : L.noinfo);
      var carries = [];
      if (Number(o.c) > 0) carries.push(o.c + ' ' + L.c);
      if (Number(o.e) > 0) carries.push(o.e + ' ' + L.e);
      if (o.v === '1') carries.push(L.v);
      cell(tr, carries.join(' · ') || L.none);
      rows.appendChild(tr);
    });
    box(res.total, ' ' + L.players);
    box(Object.keys(rooms).length, ' ' + L.rooms);
    ['m', 't', 'p'].forEach(function (d) { box(dev[d], ' ' + L[d]); });
    ROUTES.forEach(function (r) { if (by[r]) box(by[r], ' ' + label(r)); });
    if (carrying) box(carrying, ' ' + L.carries);
    if (hard) box(hard, ' ' + L.nh);
    if (blocked) box(blocked, ' ' + L.u0);
    if (res.all.length < res.total) box(res.all.length, ' ' + L.more.trim());
    $('tab').hidden = false;
  }
  $('f').addEventListener('submit', function (e) {
    e.preventDefault();
    $('err').textContent = '';
    load($('t').value.trim()).then(show, function (err) { $('err').textContent = err.message; });
  });
})();
</script>
</body>
</html>
`;

/** Its headers: never cached, never framed, and it may only talk to this hub. */
export const ADMIN_PAGE_HEADERS: Record<string, string> = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
