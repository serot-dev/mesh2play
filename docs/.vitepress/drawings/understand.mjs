// Mesh2Play — developed by Serot.Dev — MIT License
/** The drawings of «Start» and «Understand». */
export const understand = {
  mesh: {
    h: 400,
    title: ['Anchored Mesh: people linked with each other, and an anchor hub', 'Anchored Mesh: personas enlazadas entre sí y un hub ancla'],
    says: [
      'Above, the people connected, linked with each other: what happens live stays among them. What they earn goes down as a signed receipt to the anchor hub, which keeps accounts, saves and the economy. An edge hub, optional, helps them meet.',
      'Arriba, las personas conectadas, enlazadas entre sí: lo que pasa en vivo se queda entre ellas. Lo que ganan baja como un recibo firmado al hub ancla, que guarda cuentas, partidas y economía. Un edge hub, opcional, les ayuda a encontrarse.',
    ],
    draw: ({ area, person, line, text, box, arrow }) =>
      area(10, 10, 340, 186, ['The mesh: the people connected', 'La malla: las personas conectadas'])
      + line(70, 80, 180, 62, { k: 'player' }) + line(180, 62, 290, 80, { k: 'player' }) + line(70, 80, 125, 130, { k: 'player' }) + line(180, 62, 125, 130, { k: 'player' }) + line(180, 62, 235, 130, { k: 'player' }) + line(290, 80, 235, 130, { k: 'player' }) + line(125, 130, 235, 130, { k: 'player' })
      + [[70, 80], [180, 62], [290, 80], [125, 130], [235, 130]].map(([x, y]) => person(x, y, '')).join('')
      + text(180, 170, ['What happens live stays among them', 'Lo que pasa en vivo se queda entre ellas'], { size: 12.5, k: 'strong' })
      + text(180, 187, ['a game, a board, a virtual room', 'un juego, un tablero, una sala virtual'], { size: 11.5 })
      + arrow(120, 200, 120, 276, { k: 'trust' }) + text(112, 230, ['what is earned,', 'lo que se gana,'], { anchor: 'end', size: 11.5, max: 104 }) + text(112, 246, ['signed', 'firmado'], { anchor: 'end', size: 11.5, k: 'trust', bold: true })
      + arrow(150, 276, 150, 200) + text(158, 230, ['who is who,', 'quién es quién,'], { anchor: 'start', size: 11.5, max: 100 }) + text(158, 246, ['how to link', 'cómo enlazar'], { anchor: 'start', size: 11.5, max: 88 })
      + box(10, 280, 230, 110, ['Anchor hub', 'Hub ancla'], [['accounts, saves, economy', 'cuentas, partidas, economía'], ['checks signatures and keeps', 'comprueba firmas y guarda'], ['PHP or Node', 'PHP o Node']], { k: 'trust' })
      + box(254, 280, 96, 110, 'Edge hub', [['optional:', 'opcional:'], ['helps them', 'ayuda a'], ['link', 'enlazar']], { dashed: true })
      + arrow(302, 276, 302, 200, { dashed: true, both: true }),
  },

  where: {
    h: 326,
    title: ['Where each piece runs', 'Dónde corre cada pieza'],
    says: [
      'Your app runs whole on each person’s device: a browser, a phone app or a desktop app. The only thing you host is the hub: shared PHP hosting, or Node on a server.',
      'Tu app corre entera en el dispositivo de cada persona: navegador, app de móvil o de escritorio. Lo único que alojas es el hub: un hosting PHP compartido, o Node en un servidor.',
    ],
    draw: ({ area, box, text, arrow }) =>
      area(10, 10, 340, 126, ['On each person’s device', 'En el dispositivo de cada persona'])
      + box(22, 42, 100, 56, ['Browser', 'Navegador'], [['any of today', 'cualquiera']]) + box(130, 42, 100, 56, ['Phone', 'Móvil'], [['web or app', 'web o app']]) + box(238, 42, 100, 56, ['Desktop', 'Escritorio'], [['web or app', 'web o app']])
      + text(180, 122, ['Your app, whole, with mesh2play inside', 'Tu app entera, con mesh2play dentro'], { k: 'strong' })
      + arrow(180, 140, 180, 176, { both: true, k: 'trust' }) + text(192, 163, ['HTTPS', 'HTTPS'], { anchor: 'start', size: 11.5 })
      + area(10, 180, 340, 136, ['What you host: the hub', 'Lo que alojas: el hub'], { k: 'trust' })
      + box(22, 212, 154, 70, 'hub-php', [['shared web hosting', 'hosting compartido'], ['PHP 8.3 and a database', 'PHP 8.3 y base de datos']]) + box(184, 212, 154, 70, '@mesh2play/hub', [['a server with Node', 'un servidor con Node'], ['or Cloudflare Workers', 'o Cloudflare Workers']])
      + text(180, 303, ['The same API in both: change when you like', 'La misma API en los dos: cambia cuando quieras']),
  },

  packages: {
    h: 330,
    title: ['The six packages', 'Los seis paquetes'],
    says: [
      'mesh2play is what you install. It stands on verified, weave, proof, the hub’s client and core. The hub is what you host.',
      'mesh2play es lo que instalas. Se apoya en verified, weave, proof, el cliente del hub y core. El hub es lo que alojas.',
    ],
    draw: ({ box, text, arrow }) =>
      box(60, 10, 240, 58, 'mesh2play', [['joinWorld: what you install', 'joinWorld: lo que instalas']], { k: 'player' })
      + arrow(180, 70, 180, 96)
      + box(10, 100, 165, 62, 'verified', [['who runs each thing', 'quién lleva cada cosa'], ['and who watches', 'y quién vigila']]) + box(185, 100, 165, 62, 'weave', [['how messages', 'por dónde llegan'], ['get there', 'los mensajes']])
      + box(10, 172, 165, 62, 'proof', [['signatures', 'firmas'], ['and receipts', 'y recibos']], { k: 'trust' }) + box(185, 172, 165, 62, 'hub', [['accounts, saves, economy', 'cuentas, partidas, dinero'], ['(what you host)', '(lo que alojas)']], { k: 'trust' })
      + box(10, 244, 340, 46, 'core', [['seeded randomness, exact maths', 'azar con semilla, matemáticas exactas']])
      + text(180, 314, ['Each one can also be used on its own', 'Cada uno se puede usar también suelto']),
  },

  first: {
    h: 238,
    title: ['Your first game: a hub, your page and two people', 'Tu primer juego: un hub, tu página y dos personas'],
    says: [
      'Your page is opened by two people. Each asks the hub who is in the room, and then they link with each other directly.',
      'Dos personas abren tu página. Cada una pregunta al hub quién hay en la sala y luego se enlazan directamente entre sí.',
    ],
    draw: ({ box, text, arrow }) =>
      box(110, 10, 140, 54, 'Hub', [['who is in the room', 'quién hay en la sala']], { k: 'trust' })
      + arrow(140, 68, 80, 126, { both: true }) + arrow(220, 68, 280, 126, { both: true })
      + text(80, 96, ['1. join', '1. entrar'], { size: 11.5 }) + text(282, 96, ['1. join', '1. entrar'], { size: 11.5 })
      + box(10, 130, 120, 64, ['Your page', 'Tu página'], [['Ana moves', 'Ana se mueve']], { k: 'player' }) + box(230, 130, 120, 64, ['Your page', 'Tu página'], [['Ben sees it', 'Ben lo ve']], { k: 'player' })
      + arrow(134, 162, 226, 162, { k: 'player', both: true })
      + text(180, 152, ['2. play', '2. jugar'], { k: 'strong', size: 12 })
      + text(180, 222, ['The game never goes through the hub', 'El juego nunca pasa por el hub']),
  },

  things: {
    h: 372,
    title: ['The three kinds of things, and who runs each', 'Los tres tipos de cosas, y quién lleva cada uno'],
    says: [
      'An own thing is run by its owner: a character, an avatar. A shared one by a committee of a few people near it: a chest, a board. An ambient one by nobody, it comes from the shared clock: day and night, a countdown.',
      'Una cosa propia la lleva su dueño: un personaje, un avatar. Una compartida, un comité de unas pocas personas cercanas: un cofre, un tablero. Una de ambiente no la lleva nadie, sale del reloj común: el día y la noche, una cuenta atrás.',
    ],
    draw: ({ area, person, text, line, box }) =>
      area(10, 10, 340, 112, ['1. Own: its owner', '1. Propia: su dueño'])
      + person(62, 62, ['Ana', 'Ana']) + line(80, 62, 118, 62, { k: 'player' }) + box(120, 44, 80, 36, ['hers', 'la suya'], [], { k: 'player' })
      + text(212, 60, ['A character', 'Un personaje'], { anchor: 'start', k: 'strong' }) + text(212, 78, ['An avatar, a cursor', 'Un avatar, un cursor'], { anchor: 'start' })
      + area(10, 132, 340, 122, ['2. Shared: a committee', '2. Compartida: un comité'])
      + person(32, 170, '') + person(32, 226, '') + person(72, 198, '')
      + line(47, 170, 118, 186, { k: 'player' }) + line(47, 226, 118, 210, { k: 'player' }) + line(87, 198, 118, 198, { k: 'player' }) + box(120, 180, 80, 36, ['for all', 'de todos'], [], { k: 'player' })
      + text(212, 192, ['A chest, the ball', 'Un cofre, el balón'], { anchor: 'start', k: 'strong' }) + text(212, 210, ['A board, a vote', 'Un tablero, un voto'], { anchor: 'start' })
      + area(10, 264, 340, 98, ['3. Ambient: nobody', '3. Ambiental: nadie'], { k: 'plain' })
      + `<circle cx="62" cy="318" r="22" class="b-plain"/><path d="M62 304V318L72 324" class="l-soft"/>` + box(120, 300, 80, 36, ['the clock', 'el reloj'])
      + text(212, 314, ['Day and night', 'El día y la noche'], { anchor: 'start', k: 'strong' }) + text(212, 332, ['A countdown', 'Una cuenta atrás'], { anchor: 'start' }),
  },

  committee: {
    h: 520,
    title: ['A committee when all goes well, when its leader leaves and when it lies', 'Un comité cuando todo va bien, cuando su líder se va y cuando miente'],
    says: [
      'All goes well: the leader sends each tick and the others work out the same result. The leader leaves: the substitute goes on in under a second. The leader lies: the others get another result, replace it and undo what it made up.',
      'Todo va bien: el líder manda cada paso y los demás obtienen el mismo resultado. El líder se va: el suplente sigue en menos de un segundo. El líder miente: a los demás les sale otro resultado, lo cambian y deshacen lo inventado.',
    ],
    draw: ({ area, person, text, arrow, cross }) => {
      const three = (y, lead, sub, member) => person(60, y, lead[0], lead[1]) + person(180, y, sub[0], sub[1]) + person(300, y, member[0], member[1]);
      const L = ['Leader', 'Líder'], S = ['Substitute', 'Suplente'], M = ['Member', 'Miembro'];
      return area(10, 10, 340, 156, ['1. All goes well', '1. Todo va bien'])
        + three(62, [L, { inside: '5' }], [S, { inside: '5' }], [M, { inside: '5' }]) + arrow(80, 62, 160, 62, { k: 'player' }) + arrow(200, 62, 280, 62, { k: 'player' })
        + text(180, 122, ['Each works it out: the same result', 'Cada uno lo calcula: sale lo mismo'], { k: 'strong' }) + text(180, 142, ['It counts, and they sign what it gives', 'Cuenta, y firman lo que da'], { k: 'trust' })
        + area(10, 178, 340, 156, ['2. The leader leaves', '2. El líder se va'])
        + three(230, [L, { k: 'soft', dashed: true }], [['Leads now', 'Ahora lidera'], { inside: '6' }], [M, { inside: '6' }]) + cross(60, 230, 12) + arrow(200, 230, 280, 230, { k: 'player' })
        + text(180, 290, ['The substitute goes on where it was', 'El suplente sigue donde estaba'], { k: 'strong' }) + text(180, 310, ['In under a second; no screen stops', 'En menos de un segundo; nadie se para'])
        + area(10, 346, 340, 164, ['3. The leader lies', '3. El líder miente'], { k: 'bad' })
        + three(398, [L, { inside: '9', k: 'bad' }], [S, { inside: '7' }], [M, { inside: '7' }]) + arrow(80, 398, 160, 398, { k: 'bad' }) + arrow(200, 398, 280, 398, { k: 'player', both: true })
        + text(180, 458, ['Two get 7, one says 9: it is replaced', 'A dos les sale 7, uno dice 9: lo cambian'], { k: 'strong' }) + text(180, 478, ['What it made up is undone', 'Lo que inventó se deshace']) + text(180, 496, ['Every real action stays', 'Lo que hizo la gente se queda']);
    },
  },

  trees: {
    h: 452,
    title: ['Two trees, whole and with one cut', 'Los dos árboles, enteros y con uno cortado'],
    says: [
      'The leader and the substitute are each the root of a tree. Everyone gets everything twice, one way from each. When somebody fails in one tree, those below still get it by the other.',
      'El líder y el suplente son cada uno la raíz de un árbol. A todos les llega todo dos veces, una por cada uno. Si alguien falla en un árbol, a los de debajo les sigue llegando por el otro.',
    ],
    draw: ({ area, person, text, line, cross }) => {
      const tree = (y, cut) => {
        const kids = [[45, 'Eva'], [135, 'Leo'], [225, 'Mia'], [315, 'Noa']];
        const a = [90, y + 72], b = [270, y + 72], r1 = [90, y], r2 = [270, y], base = y + 146;
        return line(r1[0], r1[1] + 15, a[0], a[1] - 15, { k: cut ? 'bad' : 'player' }) + line(r2[0], r2[1] + 15, b[0], b[1] - 15, { k: 'trust' })
          + kids.map(([x]) => line(a[0], a[1], x, base - 15, { k: cut ? 'bad' : 'player', dashed: cut }) + line(b[0], b[1], x, base - 15, { k: 'trust' })).join('')
          + person(r1[0], r1[1], '', { inside: '1' }) + person(r2[0], r2[1], '', { inside: '2', k: 'trust' })
          + person(a[0], a[1], '', { k: cut ? 'bad' : 'player' }) + person(b[0], b[1], '') + (cut ? cross(a[0], a[1], 12) : '')
          + kids.map(([x]) => person(x, base, '')).join('');
      };
      return area(10, 8, 340, 212, ['Whole: everything arrives two ways', 'Enteros: todo llega por dos caminos'])
        + text(110, 59, ['leader', 'líder'], { anchor: 'start', size: 11.5, max: 66 }) + text(248, 59, ['substitute', 'suplente'], { anchor: 'end', size: 11.5, max: 90 }) + tree(54, false)
        + area(10, 230, 340, 212, ['One falls: the other way still arrives', 'Cae uno: por el otro sigue llegando']) + tree(276, true);
    },
  },

  connection: {
    h: 458,
    title: ['The five ways to link two people, in order', 'Los cinco caminos para enlazar a dos personas, por orden'],
    says: [
      'First, directly. Second, through another player, sealed. Third, an edge hub, a small server of yours, if you have one. Fourth, a TURN server, if you have one. Fifth, through the hub, for room messages only.',
      'Primero, directo. Segundo, a través de otro jugador, cifrado. Tercero, un edge hub, un servidor pequeño tuyo, si lo tienes. Cuarto, un servidor TURN, si lo tienes. Quinto, por el hub, solo para los mensajes de la sala.',
    ],
    draw: ({ person, text, line, box }) => {
      const way = (y, n, title, mid, says, o = {}) => person(30, y, '') + person(330, y, '') + line(46, y, 314, y, { k: o.k ?? 'player', dashed: o.dashed })
        + (mid ? box(130, y - 17, 100, 34, mid, [], { k: o.k ?? 'player', dashed: o.dashed }) : '')
        + text(180, y - 26, `${n}. ${title}`, { k: 'strong', bold: true, size: 13 }) + text(180, y + 34, says, { size: 11.5 });
      const t = (en, es, n) => [`${n}. ${en}`, `${n}. ${es}`];
      const row = (y, n, en, es, mid, says, o) => way(y, n, '', mid, says, o).replace(/<text[^>]*>\d\. <\/text>/, '') + text(180, y - 26, t(en, es, n), { k: 'strong', bold: true, size: 13 });
      return row(50, 1, 'Directly', 'Directo', null, ['Nearly always. Free, with STUN', 'Casi siempre. Gratis, con STUN'])
        + row(142, 2, 'Through another player', 'A través de otro jugador', ['Eva', 'Eva'], ['Sealed: Eva cannot read it', 'Cifrado: Eva no puede leerlo'])
        + row(234, 3, 'Through an edge hub', 'Por un edge hub', 'Edge hub', ['Optional: a small server of yours', 'Opcional: un servidor pequeño tuyo'], { dashed: true })
        + row(326, 4, 'Through a TURN server', 'Por un servidor TURN', 'TURN', ['Optional: only if nobody else can', 'Opcional: solo si nadie más puede'], { dashed: true })
        + row(418, 5, 'Through the hub', 'Por el hub', 'Hub', ['Room messages only, not live play', 'Solo mensajes de la sala, no el vivo'], { k: 'trust' });
    },
  },

  proof: {
    h: 334,
    title: ['Proof-of-Play: from what you do to what is kept', 'Proof-of-Play: de lo que haces a lo que se guarda'],
    says: [
      'You act and see it at once. A committee works it out and agrees. Those that saw it sign a receipt; you do not sign your own. The hub checks the signatures and the limits and keeps it once.',
      'Actúas y lo ves al momento. Un comité lo calcula y coincide. Quienes lo vieron firman un recibo; el tuyo no lo firmas tú. El hub comprueba las firmas y los límites, y lo guarda una vez.',
    ],
    draw: ({ steps, box, text }) =>
      steps(24, [
        [['You act', 'Actúas'], ['you see it at once', 'lo ves al momento']],
        [['The committee works it out', 'El comité lo calcula'], ['and most of it gets the same', 'y a la mayoría le sale lo mismo']],
        [['Those that saw it sign a receipt', 'Quienes lo vieron firman un recibo'], ['never the one that earns it', 'nunca quien lo gana'], 'trust'],
        [['The hub checks and keeps it', 'El hub lo comprueba y lo guarda'], ['once, and up to a limit an hour', 'una vez, y con un tope por hora'], 'trust'],
      ])
      + text(180, 222, ['How much is taken depends on who watched', 'Cuánto se acepta depende de quién miraba'], { k: 'strong', bold: true, size: 12.5 })
      + box(8, 236, 108, 88, ['Committee', 'El comité'], [['a little', 'poco'], ['you say how much', 'tú dices cuánto'], ['(0 by default)', '(de serie, 0)']])
      + box(126, 236, 108, 88, ['+ a witness', '+ un testigo'], [['more', 'más'], ['drawn by the hub,', 'lo sortea el hub,'], ['far away', 'lejos']])
      + box(244, 236, 108, 88, ['+ yours', '+ uno tuyo'], [['no limit', 'sin límite'], ['a machine', 'una máquina'], ['of your own', 'propia']], { dashed: true }),
  },

  determinism: {
    h: 268,
    title: ['The same inputs give the same on every screen', 'Las mismas entradas dan lo mismo en cada pantalla'],
    says: [
      'Two screens start from the same state and get the same inputs; their rules give the same result, so they only send the inputs. With Math.random or the date in the rules, each gets another result.',
      'Dos pantallas parten del mismo estado y reciben las mismas entradas; sus reglas dan el mismo resultado, así que solo se mandan las entradas. Con Math.random o la fecha en las reglas, a cada una le sale otra cosa.',
    ],
    draw: ({ box, text, arrow }) =>
      box(90, 8, 180, 42, ['The same inputs', 'Las mismas entradas'], [['→ → jump', '→ → salto']], { k: 'player' })
      + arrow(130, 54, 90, 78) + arrow(230, 54, 270, 78)
      + box(10, 82, 160, 44, ['Ana’s screen', 'La pantalla de Ana'], [['runs your rules', 'ejecuta tus reglas']]) + box(190, 82, 160, 44, ['Ben’s screen', 'La pantalla de Ben'], [['runs your rules', 'ejecuta tus reglas']])
      + arrow(90, 130, 90, 150) + arrow(270, 130, 270, 150)
      + box(40, 154, 100, 32, 'x = 7', [], { k: 'player' }) + box(220, 154, 100, 32, 'x = 7', [], { k: 'player' }) + text(180, 176, '=', { size: 20, k: 'player', bold: true })
      + text(180, 214, ['Not in the rules:', 'Dentro de las reglas, no:'], { k: 'bad', bold: true, size: 12.5 })
      + text(180, 233, 'Math.random(), Date.now()', { size: 12 }) + text(180, 251, ['each screen would get another result', 'a cada pantalla le saldría otra cosa'], { size: 11.5 }),
  },
};
