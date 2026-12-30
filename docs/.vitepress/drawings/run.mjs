// Mesh2Play — developed by Serot.Dev — MIT License
/** The drawings of «Run it» and «Security». */
export const run = {
  hub: {
    h: 238,
    title: ['Installing the hub on shared hosting', 'Instalar el hub en un hosting compartido'],
    says: [
      'Create an empty database, upload the hub-php folder, open install.php and fill in one form. After that the installer is locked.',
      'Crea una base de datos vacía, sube la carpeta hub-php, abre install.php y rellena un formulario. Después el instalador queda bloqueado.',
    ],
    draw: ({ steps, text }) =>
      steps(24, [
        [['An empty database', 'Una base de datos vacía'], ['in your hosting’s panel', 'en el panel de tu hosting']],
        [['Upload hub-php', 'Subir hub-php'], ['by its file manager, or FTP', 'con su gestor de archivos, o por FTP']],
        [['Open install.php', 'Abrir install.php'], ['one form; it writes the settings', 'un formulario; escribe la configuración']],
        [['Your game’s address, and done', 'La dirección de tu juego, y listo'], ['the installer locks itself', 'el instalador se bloquea solo'], 'trust'],
      ])
      + text(180, 226, ['Nothing to keep running: PHP does it', 'Nada que tener encendido: lo hace PHP']),
  },

  turn: {
    h: 300,
    title: ['Do I need a TURN server?', '¿Necesito un servidor TURN?'],
    says: [
      'If your people are at home or on mobile data, no: they link directly or through each other. If some are in offices or schools that only let web traffic out and must play live, yes: a TURN over TLS on port 443, or an edge hub.',
      'Si tu gente está en casa o con datos del móvil, no: se enlazan directamente o a través de otros. Si algunos están en oficinas o colegios que solo dejan salir tráfico web y deben jugar en vivo, sí: un TURN con TLS en el puerto 443, o un edge hub.',
    ],
    draw: ({ box, arrow, text }) =>
      box(40, 10, 280, 56, ['Are some on closed networks?', '¿Hay gente en redes cerradas?'], [['offices, schools, some public Wi-Fi', 'oficinas, colegios, algún wifi público']])
      + arrow(120, 70, 92, 100) + text(86, 88, 'No', { k: 'player', bold: true, size: 13 }) + arrow(240, 70, 268, 100) + text(278, 88, ['Yes', 'Sí'], { k: 'trust', bold: true, size: 13 })
      + box(10, 104, 165, 90, ['Nothing to do', 'Nada que hacer'], [['STUN comes set, free,', 'STUN ya viene, gratis,'], ['and people carry', 'y unos llevan'], ['for each other', 'lo de otros']], { k: 'player' }) + box(185, 104, 165, 90, ['Must they play live?', '¿Deben jugar en vivo?'], [['if not, they still see', 'si no, aun así ven'], ['the room and', 'la sala y'], ['its messages', 'sus mensajes']])
      + arrow(268, 198, 268, 224) + text(280, 215, ['Yes', 'Sí'], { anchor: 'start', k: 'trust', bold: true, size: 13 })
      + box(110, 228, 240, 62, ['A TURN on port 443', 'Un TURN en el puerto 443'], [['with TLS: turns:…:443', 'con TLS: turns:…:443'], ['paid only for those pairs', 'se paga solo por esas parejas']], { k: 'trust', dashed: true }),
  },

  operate: {
    h: 250,
    title: ['What the staff publishes reaches everybody', 'Lo que publica el personal llega a todos'],
    says: [
      'You publish in the panel. The hub signs it, a few people get it from the hub and pass it on to the rest, so the hub is hardly asked.',
      'Publicas en el panel. El hub lo firma, unas pocas personas lo reciben del hub y se lo pasan al resto, así que al hub casi no se le pregunta.',
    ],
    draw: ({ box, arrow, person, text, line }) =>
      box(10, 14, 130, 58, ['The panel', 'El panel'], [['news, events, bans', 'avisos, eventos…']], { k: 'trust' }) + arrow(144, 43, 196, 43, { k: 'trust' }) + box(200, 14, 150, 58, ['The hub signs it', 'El hub lo firma'], [['nobody can fake it', 'nadie puede falsearlo']], { k: 'trust' })
      + arrow(240, 76, 120, 112, { k: 'trust' }) + arrow(290, 76, 250, 112, { k: 'trust' })
      + person(110, 130, '') + person(250, 130, '')
      + [30, 82, 134, 186].map((x) => line(110, 146, x, 176, { k: 'player' }) + person(x, 191, '', { r: 13 })).join('') + [234, 282, 328].map((x) => line(250, 146, x, 176, { k: 'player' }) + person(x, 191, '', { r: 13 })).join('')
      + text(180, 234, ['A few ask the hub; the rest hear from them', 'Unos pocos preguntan; el resto se entera por ellos'], { k: 'strong', size: 11.5 }),
  },

  scale: {
    h: 340,
    title: ['Growing: one hub, then more', 'Crecer: un hub, luego más'],
    says: [
      'Start with one hub on shared hosting. Then the same on a bigger server. If some networks block people, add edge hubs per region. The game itself runs between the players at every size.',
      'Empieza con un hub en un hosting compartido. Luego, el mismo en un servidor mayor. Si hay redes que bloquean a la gente, añade edge hubs por región. El juego corre entre los jugadores en todos los tamaños.',
    ],
    draw: ({ box, arrow, text }) =>
      box(70, 10, 220, 58, ['1. One hub', '1. Un hub'], [['shared hosting, about 5 € a month', 'hosting compartido, unos 5 € al mes']], { k: 'trust' }) + arrow(180, 72, 180, 92)
      + box(70, 96, 220, 58, ['2. The same, on a server', '2. El mismo, en un servidor'], [['Node or PHP: more requests', 'Node o PHP: más peticiones']], { k: 'trust' }) + arrow(180, 158, 180, 178)
      + box(70, 182, 220, 40, ['3. Anchor hub', '3. Hub ancla'], [], { k: 'trust' }) + arrow(110, 226, 75, 250, { dashed: true }) + arrow(180, 226, 180, 250, { dashed: true }) + arrow(250, 226, 285, 250, { dashed: true })
      + ['Europa', 'América', 'Asia'].map((r, i) => box(10 + i * 117, 254, 106, 44, 'Edge hub', [[['Europe', 'America', 'Asia'][i], r]], { dashed: true })).join('')
      + text(180, 324, ['The game itself runs between the players', 'El juego corre entre los jugadores'], { k: 'strong' }),
  },

  trouble: {
    h: 372,
    title: ['Something fails: where to look first', 'Algo falla: qué mirar primero'],
    says: [
      'Does the hub answer at /v1/health? If not, look at the hub. Does your page reach it? If not, allowed_origins. Do they enter but not see each other? Look at world.net(). Do they see each other but something is different on each screen? Look for something not deterministic in the rules.',
      '¿Responde el hub en /v1/health? Si no, mira el hub. ¿Llega tu página a él? Si no, allowed_origins. ¿Entran pero no se ven? Mira world.net(). ¿Se ven, pero cada pantalla muestra algo distinto? Busca algo no determinista en las reglas.',
    ],
    draw: ({ box, arrow, text }) => {
      const q = (y, ask, code, fix, how, last) => box(10, y, 186, 60, ask, [code], { k: 'player' }) + arrow(200, y + 30, 232, y + 30, { k: 'bad' }) + text(215, y + 22, 'No', { size: 11.5, k: 'bad', bold: true })
        + box(236, y, 114, 60, fix, [how], { k: 'bad' }) + (last ? '' : arrow(103, y + 64, 103, y + 86) + text(113, y + 80, ['Yes', 'Sí'], { anchor: 'start', size: 11.5, k: 'player', bold: true }));
      return q(8, ['Does the hub answer?', '¿Responde el hub?'], ['open …/v1/health', 'abre …/v1/health'], ['The hub', 'El hub'], ['its error log', 'su registro'])
        + q(98, ['Does your page reach it?', '¿Llega tu página a él?'], ['no CORS error in the console', 'sin error CORS en la consola'], ['Its settings', 'Sus ajustes'], 'allowed_origins')
        + q(188, ['Do they see each other?', '¿Se ven entre sí?'], ['same room, same version', 'misma sala, misma versión'], ['The network', 'La red'], 'world.net()')
        + q(278, ['Is it the same on all?', '¿Todos ven lo mismo?'], ['no desync warning', 'sin avisos de desajuste'], ['Your rules', 'Tus reglas'], ['chance, dates', 'azar, fechas'], true)
        + text(180, 362, ['All yes? Then look at the table below', '¿Todo sí? Mira la tabla de abajo'], { size: 11.5 });
    },
  },

  security: {
    h: 384,
    title: ['What a cheater can and cannot do', 'Qué puede y qué no puede hacer un tramposo'],
    says: [
      'With its own character a cheater can play like a program, but not change yours. In a shared thing it can lie, and it is replaced. In the hub it can do nothing without signatures. With several friends it can agree on a lie, up to a limit you set.',
      'Con su personaje, un tramposo puede jugar como un programa, pero no cambiar el tuyo. En una cosa compartida puede mentir, y lo cambian. En el hub no puede nada sin firmas. Con varios amigos puede acordar una mentira, hasta el límite que pongas.',
    ],
    draw: ({ box, text }) => {
      const row = (y, where, k, can, can2, not, not2) => box(10, y, 92, 74, where, [], { k }) + text(112, y + 17, ['It can', 'Puede'], { anchor: 'start', size: 11.5, k: 'bad', bold: true }) + text(112, y + 33, can, { anchor: 'start', size: 11.5, max: 118 }) + text(112, y + 48, can2, { anchor: 'start', size: 11.5, max: 118 })
        + text(236, y + 17, ['It cannot', 'No puede'], { anchor: 'start', size: 11.5, k: 'player', bold: true }) + text(236, y + 33, not, { anchor: 'start', size: 11.5 }) + text(236, y + 48, not2, { anchor: 'start', size: 11.5 });
      return row(10, ['Its own', 'Lo suyo'], 'player', ['play with a', 'jugar con un'], ['program', 'programa'], ['move or change', 'mover ni tocar'], ['what is yours', 'lo tuyo'])
        + row(102, ['Shared', 'Lo común'], 'player', ['lie, and be', 'mentir, y que lo'], ['replaced at once', 'cambien ya'], ['make anybody', 'hacer que le'], ['believe it', 'crean'])
        + row(194, ['The hub', 'El hub'], 'trust', ['ask, up to', 'preguntar, con'], ['a limit', 'un límite'], ['give itself', 'darse nada'], ['anything', 'sin firmas'])
        + row(286, ['In a group', 'Con amigos'], 'bad', ['agree on a lie, up', 'acordar mentiras,'], ['to your limit', 'hasta tu límite'], ['pass a witness', 'engañar a un'], ['drawn far away', 'testigo lejano']);
    },
  },
};
