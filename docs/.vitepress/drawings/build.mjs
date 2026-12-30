// Mesh2Play — developed by Serot.Dev — MIT License
/** The drawings of «Build». */
export const build = {
  room: {
    h: 330,
    title: ['The life of a room', 'La vida de una sala'],
    says: [
      'Somebody creates the room and gets a code. Others enter with the code or a link and get a seat. The owner starts and all play. If somebody’s signal drops, the seat is kept for a while. When everybody leaves, the room is gone.',
      'Alguien crea la sala y recibe un código. Los demás entran con el código o un enlace y tienen un asiento. Quien la creó da la salida y juegan. Si a alguien se le va la señal, el asiento se le guarda un rato. Cuando se van todos, la sala desaparece.',
    ],
    draw: ({ steps, box, text }) =>
      steps(24, [
        [['Create it', 'Crearla'], ['you get a code and a link', 'recibes un código y un enlace']],
        [['Enter', 'Entrar'], ['each one with a seat, signed by the hub', 'cada uno con su asiento, firmado por el hub'], 'trust'],
        [['Ready', 'Listos'], ['the owner says when it starts', 'su dueño dice cuándo empieza']],
        [['Play', 'Jugar'], ['between the players, not through the hub', 'entre los jugadores, no por el hub']],
      ])
      + box(10, 224, 165, 62, ['Signal lost?', '¿Sin señal?'], [['the seat is kept', 'el asiento se guarda'], ['and you come back', 'y vuelves']], { dashed: true })
      + box(185, 224, 165, 62, ['Its owner leaves?', '¿Se va su dueño?'], [['the one there longest', 'quien lleve más tiempo'], ['owns it', 'pasa a serlo']], { dashed: true })
      + text(180, 312, ['Everybody leaves: the room is gone', 'Se van todos: la sala desaparece']),
  },

  turns: {
    h: 270,
    title: ['A move in a game of turns', 'Una jugada por turnos'],
    says: [
      'You move and see it at once. The committee checks the turn and the rules, one move at a time. It is confirmed, or it is taken back because somebody moved first.',
      'Mueves y lo ves al momento. El comité comprueba el turno y las reglas, jugada a jugada. Queda confirmada, o se deshace porque alguien movió antes.',
    ],
    draw: ({ box, arrow, text }) =>
      box(80, 10, 200, 46, ['You move', 'Mueves'], [['it is on your screen already', 'ya está en tu pantalla']], { k: 'player' }) + arrow(180, 60, 180, 80)
      + box(60, 84, 240, 62, ['The committee checks it', 'El comité la comprueba'], [['is it your turn? do the rules allow it?', '¿es tu turno? ¿lo permiten las reglas?'], ['one move at a time, in order', 'una jugada cada vez, en orden']], { k: 'player' })
      + arrow(120, 150, 90, 176) + arrow(240, 150, 270, 176)
      + box(10, 180, 160, 50, ['confirmed', 'confirmed'], [['everybody sees it', 'la ven todos']], { k: 'player' }) + box(190, 180, 160, 50, ['conflict', 'conflict'], [['somebody moved first', 'alguien movió antes']], { k: 'bad' })
      + text(180, 256, ['Nobody moves in time? The turn passes', '¿Nadie mueve a tiempo? Pasa el turno']),
  },

  world: {
    h: 330,
    title: ['Whom you see near and far in the open world', 'A quién ves de cerca y a quién de lejos en el mundo abierto'],
    says: [
      'You link with the people near you and get what they do directly. Those farther in the crowd reach you through your neighbours, twice a second. Those out of sight cost you nothing.',
      'Te enlazas con la gente cercana y recibes directamente lo que hace. Los que están más lejos en la multitud te llegan por tus vecinos, dos veces por segundo. Los que no ves no te cuestan nada.',
    ],
    draw: ({ person, ring, line, dot, text }) => {
      const near = [[130, 78], [232, 86], [242, 150], [118, 146], [180, 60]];
      const far = [[60, 60], [48, 124], [78, 186], [300, 58], [316, 124], [286, 190], [180, 208]];
      return ring(180, 118, 82) + near.map(([x, y]) => line(180, 118, x, y, { k: 'player' })).join('')
        + near.map(([x, y]) => person(x, y, '', { r: 12 })).join('') + person(180, 118, '', { r: 17, inside: ['me', 'yo'] }) + far.map(([x, y]) => dot(x, y, 6, 'soft')).join('')
        + dot(26, 246, 7) + text(42, 250, ['Near: linked with you, in full', 'Cerca: enlazados contigo, con todo detalle'], { anchor: 'start', k: 'strong' })
        + dot(26, 272, 6, 'soft') + text(42, 276, ['Far: through your neighbours, twice a second', 'Lejos: por tus vecinos, 2 veces por segundo'], { anchor: 'start' })
        + text(180, 308, ['Out of sight: nothing is sent to you', 'Fuera de tu vista: no se te manda nada']);
    },
  },

  models: {
    h: 300,
    title: ['Which way to play, by how many you are', 'Qué forma de jugar, según cuántos sois'],
    says: [
      'Two to eight in a fast match: lockstep, every screen runs all of it. Two to sixteen: a room, each runs its own. Up to a hundred: a room played by areas. No limit: the open world.',
      'De dos a ocho en una partida rápida: lockstep, cada pantalla la lleva entera. De dos a dieciséis: una sala, cada uno lo suyo. Hasta cien: una sala por zonas. Sin límite: el mundo abierto.',
    ],
    draw: ({ box, text }) => {
      const row = (y, n, name, a, k = 'player') => box(10, y, 84, 56, n, [['people', 'personas']], { k }) + text(106, y + 23, name, { anchor: 'start', size: 13, bold: true, k: 'strong' }) + text(106, y + 41, a, { anchor: 'start', size: 11.5 });
      return row(8, '2 – 8', ['A fast match: lockstep', 'Partida rápida: lockstep'], ['every screen runs all of it', 'cada pantalla la lleva entera'])
        + row(80, '2 – 16', ['A room', 'Una sala'], ['each its own; all linked with all', 'cada uno lo suyo; todos con todos'])
        + row(152, ['17 – 100', '17 – 100'], ['A room played by areas', 'Una sala por zonas'], ['each links with those near', 'cada uno enlaza con los de cerca'])
        + row(224, ['no limit', 'sin tope'], ['The open world', 'El mundo abierto'], ['it costs what you see, not who plays', 'cuesta lo que ves, no cuántos juegan']);
    },
  },

  rollback: {
    h: 300,
    title: ['Rollback, in time', 'El rollback, en el tiempo'],
    says: [
      'You press and see it at once. The other’s button has not arrived, so your screen guesses that they go on as they were. When it arrives and is different, the screen goes back to that moment and plays again up to now, in one frame.',
      'Pulsas y lo ves al momento. El botón del otro no ha llegado, así que tu pantalla supone que sigue igual. Cuando llega y es distinto, la pantalla vuelve a ese momento y repite hasta ahora, en un solo fotograma.',
    ],
    draw: ({ text, line, arrow, dot, box }) => {
      const tick = (y, xs, k, r = 6) => xs.map((x) => dot(x, y, r, k)).join('');
      return text(14, 26, ['You', 'Tú'], { anchor: 'start', bold: true, k: 'player', size: 13 }) + line(14, 44, 346, 44) + tick(44, [40, 90, 140, 190, 240, 290], 'player') + text(180, 68, ['your buttons show at once', 'tus botones se ven al momento'])
        + text(14, 100, ['The other', 'El otro'], { anchor: 'start', bold: true, k: 'player', size: 13 }) + line(14, 118, 346, 118) + tick(118, [40, 90], 'player') + tick(118, [140, 190, 240], 'soft') + dot(290, 118, 6, 'player')
        + text(65, 142, ['arrived', 'llegado'], { size: 11.5 }) + text(190, 142, ['guessed: “same as before”', 'supuesto: «sigue igual»'], { size: 11.5 })
        + arrow(290, 158, 142, 158, { k: 'bad' }) + text(216, 176, ['it was not: back to here', 'no era así: vuelve aquí'], { k: 'bad' })
        + arrow(142, 194, 290, 194, { k: 'player' }) + text(216, 212, ['and plays again up to now', 'y repite hasta ahora'], { k: 'player' })
        + box(50, 232, 260, 56, ['All of it in one frame', 'Todo en un solo fotograma'], [['nobody waits for anybody', 'nadie espera a nadie']], { k: 'player' });
    },
  },

  latency: {
    h: 280,
    title: ['What you see at once and what comes later', 'Qué ves al momento y qué llega después'],
    says: [
      'What is yours shows at once. What another does arrives after the trip, and your screen moves them on by the same rules meanwhile. What is everybody’s shows at once and is corrected if somebody got there first.',
      'Lo tuyo se ve al momento. Lo que hace otro llega tras el viaje, y mientras tanto tu pantalla lo mueve con las mismas reglas. Lo de todos se ve al momento y se corrige si alguien llegó antes.',
    ],
    draw: ({ text, line, dot }) => {
      const row = (y, title, at, says, k = 'player') => text(14, y, title, { anchor: 'start', bold: true, k: 'strong', size: 13 }) + line(14, y + 20, 346, y + 20) + dot(30, y + 20, 7) + (at > 30 ? `<path d="M37 ${y + 20}H${at}" class="l-${k} thick"/>` + dot(at, y + 20, 7, k) : '') + text(14, y + 46, says, { anchor: 'start', size: 11.5 });
      return row(24, ['What is yours', 'Lo tuyo'], 30, ['0 ms: your device runs it', '0 ms: lo lleva tu dispositivo'])
        + row(98, ['What another does', 'Lo que hace otro'], 130, ['the trip; meanwhile, the same rules move them on', 'el viaje; mientras, lo mueven las mismas reglas'])
        + row(172, ['What is everybody’s', 'Lo de todos'], 210, ['at once, and confirmed when the committee agrees', 'al momento, y confirmado cuando el comité coincide'], 'trust')
        + dot(20, 252, 5) + text(32, 256, ['you act', 'actúas'], { anchor: 'start', size: 11.5 }) + dot(130, 252, 5, 'trust') + text(142, 256, ['it counts for everybody', 'cuenta para todos'], { anchor: 'start', size: 11.5 });
    },
  },

  account: {
    h: 268,
    title: ['One account, several devices', 'Una cuenta, varios dispositivos'],
    says: [
      'Each device has its own key, which never leaves it. The hub keeps the account, its characters, its saves and its items, the same from any device.',
      'Cada dispositivo tiene su propia clave, que nunca sale de él. El hub guarda la cuenta, sus personajes, sus partidas y sus objetos, iguales desde cualquier dispositivo.',
    ],
    draw: ({ box, arrow, text }) =>
      box(10, 10, 160, 62, ['The computer', 'El ordenador'], [['its own key,', 'su propia clave,'], ['which never leaves it', 'que nunca sale de él']], { k: 'player' }) + box(190, 10, 160, 62, ['The phone', 'El móvil'], [['its own key,', 'su propia clave,'], ['which never leaves it', 'que nunca sale de él']], { k: 'player' })
      + arrow(90, 76, 130, 108, { both: true }) + arrow(270, 76, 230, 108, { both: true })
      + box(40, 112, 280, 96, ['The account, in the hub', 'La cuenta, en el hub'], [['characters and saves', 'personajes y partidas'], ['items and money', 'objetos y dinero'], ['friends, guild, messages', 'amistades, gremio, mensajes']], { k: 'trust' })
      + text(180, 232, ['Change of device: everything is there', 'Cambias de dispositivo: está todo'], { k: 'strong' }) + text(180, 252, ['No account yet: play as a guest', 'Sin cuenta todavía: entra como invitado']),
  },

  kept: {
    h: 270,
    title: ['Where to keep each thing', 'Dónde guardar cada cosa'],
    says: [
      'What is one person’s goes in their save. What is everybody’s goes in shared data, with a version so that nobody writes over another. What a thing of the world is goes with it, asleep, when everybody leaves.',
      'Lo de una persona va en su partida. Lo de todos, en datos compartidos, con versión para que nadie pise a nadie. Lo que es una cosa del mundo se guarda dormida con ella cuando se van todos.',
    ],
    draw: ({ box, text }) => {
      const row = (y, name, code, a, b) => box(10, y, 128, 66, name, [code], { k: 'trust' }) + text(150, y + 28, a, { anchor: 'start', k: 'strong' }) + text(150, y + 46, b, { anchor: 'start', size: 11.5 });
      return row(8, ['The save', 'La partida'], ['game.save', 'game.save'], ['What is one person’s', 'Lo de una persona'], ['progress, settings', 'progreso, ajustes'])
        + row(86, ['Shared data', 'Datos comunes'], ['hub.sharedPut', 'hub.sharedPut'], ['What several read', 'Lo que leen varios'], ['a plot, a board, a town', 'una parcela, un tablero, un pueblo'])
        + row(164, ['Asleep', 'Dormida'], ['sleep', 'sleep'], ['How a thing was left', 'Cómo quedó una cosa'], ['a boss dead, a chest open', 'un jefe muerto, un cofre abierto'])
        + text(180, 254, ['Money and items: only with receipts', 'Dinero y objetos: solo con recibos'], { k: 'trust', bold: true });
    },
  },

  offline: {
    h: 274,
    title: ['Playing with no connection', 'Jugar sin conexión'],
    says: [
      'Without network, the game goes on and each action joins a chain. Back online, the hub looks at the end of the chain: one end, all well; two ends from the same start means somebody played it twice, and it is flagged for the staff.',
      'Sin red el juego sigue, y cada acción se une a una cadena. Al volver, el hub mira el final de la cadena: un final, todo bien; dos finales desde el mismo punto quiere decir que se repitió, y se avisa al personal.',
    ],
    draw: ({ box, arrow, text, dot, line }) =>
      text(180, 24, ['Without network: each action joins a chain', 'Sin red: cada acción se une a una cadena'], { k: 'strong', bold: true, size: 12.5 })
      + line(40, 56, 320, 56, { k: 'player' }) + [40, 110, 180, 250, 320].map((x) => dot(x, 56, 8)).join('')
      + text(40, 84, ['start', 'inicio'], { size: 11.5 }) + text(320, 84, ['end', 'final'], { size: 11.5 })
      + arrow(180, 92, 180, 118, { k: 'trust' }) + text(192, 110, ['back online', 'al volver'], { anchor: 'start', size: 11.5 })
      + box(10, 124, 165, 76, ['One end', 'Un final'], [['all well:', 'todo bien:'], ['the hub takes it', 'el hub lo acepta']], { k: 'trust' }) + box(185, 124, 165, 76, ['Two ends', 'Dos finales'], [['it was played twice:', 'se jugó dos veces:'], ['the staff is told', 'se avisa al personal']], { k: 'bad' })
      + text(180, 226, ['A chest gives the same however often', 'Un cofre da lo mismo por mucho que']) + text(180, 243, ['you try: the hub sealed the draw', 'lo intentes: el hub selló el sorteo']),
  },

  chat: {
    h: 226,
    title: ['Which way a message goes', 'Por dónde va un mensaje'],
    says: [
      'To those near you or in your room, straight from one to the other. To a friend who is away, a guild or everybody, through the hub, which keeps it until it is read.',
      'A quien está cerca o en tu sala, directo de uno a otro. A una amistad que no está, a un gremio o a todos, por el hub, que lo guarda hasta que se lee.',
    ],
    draw: ({ person, arrow, box, text }) =>
      person(40, 44, ['Ana', 'Ana']) + arrow(62, 44, 296, 44, { k: 'player' }) + person(320, 44, ['Ben', 'Ben']) + text(180, 34, ['near you, or in your room', 'cerca, o en tu sala'], { k: 'strong' }) + text(180, 62, ['Chat: at once', 'Chat: al momento'], { size: 11.5 })
      + person(40, 140, ['Ana', 'Ana']) + arrow(62, 140, 114, 140, { k: 'trust' }) + box(118, 112, 124, 56, 'Hub', [['kept until read', 'hasta que se lee']], { k: 'trust' }) + arrow(246, 140, 298, 140, { k: 'trust', dashed: true }) + person(320, 140, ['Eva, later', 'Eva, luego'], { dashed: true })
      + text(180, 206, ['a friend who is away, a guild, everybody', 'una amistad ausente, un gremio, todos'], { k: 'strong' }),
  },

  voice: {
    h: 236,
    title: ['Volume by distance', 'El volumen según la distancia'],
    says: [
      'With proximityVolume(distance, 5, 30): full volume up to 5, fading as real sound does, and silence from 30.',
      'Con proximityVolume(distancia, 5, 30): volumen entero hasta 5, baja como el sonido real y silencio desde 30.',
    ],
    draw: ({ text, line, person }) => {
      // The real curve: `proximityVolume(d, 5, 30)`.
      const vol = (d) => (d <= 5 ? 1 : d >= 30 ? 0 : (5 / d - 5 / 30) / (1 - 5 / 30));
      const at = (d) => `${(30 + d * 8.6).toFixed(1)} ${(130 - vol(d) * 90).toFixed(1)}`;
      return line(30, 130, 340, 130) + line(30, 130, 30, 30)
        + `<path d="M${Array.from({ length: 71 }, (_, i) => at(i / 2)).join('L')}" class="l-player thick"/>`
        + text(36, 26, ['volume', 'volumen'], { anchor: 'start', size: 11.5 }) + text(73, 148, '5', { size: 12, k: 'strong' }) + text(288, 148, '30', { size: 12, k: 'strong' })
        + person(40, 176, ['you', 'tú'], { r: 13 }) + person(90, 176, ['clear', 'se oye bien'], { r: 13 }) + person(190, 176, ['faint', 'bajito'], { r: 13 }) + person(310, 176, ['silent', 'silencio'], { r: 13, dashed: true })
        + text(180, 226, ['Straight from one to the other: no voice server', 'De uno a otro: sin servidor de voz'], { size: 11.5 });
    },
  },

  loot: {
    h: 292,
    title: ['The way of an item, from the chest to the bag', 'El camino de un objeto, del cofre a la mochila'],
    says: [
      'You reach for the chest and see it open. The committee settles who was first. Those that saw it sign, and the hub puts it in your holdings once. If two reached at once, the other is told and it is taken back.',
      'Vas a por el cofre y lo ves abrirse. El comité decide quién llegó antes. Quienes lo vieron firman, y el hub lo pone en tus pertenencias una vez. Si dos llegaron a la vez, al otro se le avisa y se deshace.',
    ],
    draw: ({ steps, box }) =>
      steps(24, [
        [['You reach for it', 'Vas a por él'], ['on your screen it opens already', 'en tu pantalla ya se abre']],
        [['The committee says who was first', 'El comité dice quién llegó antes'], ['confirmed, or conflict', 'confirmed, o conflict']],
        [['Those that saw it sign', 'Quienes lo vieron firman'], ['a receipt with an id of its own', 'un recibo con su propio id'], 'trust'],
        [['It is yours in the hub', 'Es tuyo en el hub'], ['once, however many times it arrives', 'una vez, aunque llegue varias'], 'trust'],
      ])
      + box(20, 222, 320, 60, ['Two reached at once?', '¿Dos a la vez?'], [['one gets it; the other is told and', 'uno se lo lleva; al otro se le avisa'], ['its screen takes it back', 'y su pantalla lo deshace']], { dashed: true }),
  },

  economy: {
    h: 292,
    title: ['Two layers, as in a bank', 'Dos capas, como en un banco'],
    says: [
      'Everything of value enters by a signed receipt, a trade or the shop. The hub writes it in the ledger, which is never changed, and updates the holdings, which are what you read.',
      'Todo lo que vale entra por un recibo firmado, un intercambio o la tienda. El hub lo escribe en el registro, que nunca se cambia, y actualiza las pertenencias, que es lo que lees.',
    ],
    draw: ({ box, arrow, text }) =>
      box(10, 10, 106, 58, ['Receipt', 'Recibo'], [['won playing', 'ganado jugando']], { k: 'trust' }) + box(127, 10, 106, 58, ['Trade', 'Intercambio'], [['two agree', 'dos de acuerdo']], { k: 'trust' }) + box(244, 10, 106, 58, ['Shop', 'Tienda'], [['at your prices', 'a tus precios']], { k: 'trust' })
      + arrow(63, 72, 130, 100) + arrow(180, 72, 180, 100) + arrow(297, 72, 230, 100)
      + box(60, 104, 240, 40, ['The hub: all of it or nothing', 'El hub: todo o nada'], [], { k: 'trust' }) + arrow(120, 148, 90, 174) + arrow(240, 148, 270, 174)
      + box(10, 178, 165, 76, ['Holdings', 'Pertenencias'], [['what each one has now', 'lo que tiene cada uno'], ['hub.assets()', 'hub.assets()']]) + box(185, 178, 165, 76, ['Ledger', 'Registro'], [['why, and since when', 'por qué y desde cuándo'], ['hub.ledger()', 'hub.ledger()']])
      + text(180, 280, ['What a screen says never counts', 'Lo que dice una pantalla nunca cuenta'], { k: 'bad', bold: true }),
  },

  trade: {
    h: 268,
    title: ['A trade: both at once, or nothing', 'Un intercambio: los dos a la vez, o nada'],
    says: [
      'Ana offers and what she gives is locked in the hub. Ben sees exactly that and accepts. The hub changes both at once; if either lacks something, nothing changes.',
      'Ana ofrece y lo que da queda bloqueado en el hub. Ben ve exactamente eso y acepta. El hub cambia las dos cosas a la vez; si a alguien le falta algo, no cambia nada.',
    ],
    draw: ({ person, box, arrow, text }) =>
      person(50, 40, 'Ana') + person(310, 40, 'Ben') + box(105, 20, 150, 56, ['The hub', 'El hub'], [['holds what is offered', 'guarda lo ofrecido']], { k: 'trust' })
      + arrow(70, 40, 101, 40, { k: 'player' }) + arrow(290, 40, 259, 40, { k: 'player' })
      + text(180, 104, ['1. Ana offers: what she gives is locked', '1. Ana ofrece: lo que da queda bloqueado'], { k: 'strong' }) + text(180, 126, ['2. Ben sees exactly that, and accepts', '2. Ben ve exactamente eso, y acepta'], { k: 'strong' }) + text(180, 148, ['3. Both change hands at the same time', '3. Todo cambia de manos a la vez'], { k: 'strong' })
      + box(20, 170, 155, 82, ['It goes well', 'Sale bien'], [['each has what', 'cada uno tiene'], ['the other gave', 'lo del otro']], { k: 'trust' }) + box(185, 170, 155, 82, ['Something fails', 'Algo falla'], [['nothing changes:', 'no cambia nada:'], ['nothing is lost', 'nada se pierde']], { dashed: true }),
  },

  store: {
    h: 292,
    title: ['A purchase with real money', 'Una compra con dinero real'],
    says: [
      'The player pays on the payment provider’s page, never in your game. The provider tells the hub, signed. The hub delivers once. If the money is returned, what was bought is taken back.',
      'Se paga en la página del proveedor de pagos, nunca en tu juego. El proveedor avisa al hub, con firma. El hub entrega una vez. Si se devuelve el dinero, se retira lo comprado.',
    ],
    draw: ({ steps, box }) =>
      steps(24, [
        [['Choose a product', 'Eliges un producto'], ['the price is the hub’s, not the screen’s', 'el precio lo pone el hub, no la pantalla']],
        [['Pay on the provider’s page', 'Pagas en la página del proveedor'], ['your game never sees the card', 'tu juego nunca ve la tarjeta']],
        [['The provider tells the hub, signed', 'El proveedor avisa al hub, firmado'], ['nobody can make a payment up', 'nadie puede inventarse un pago'], 'trust'],
        [['The hub delivers', 'El hub entrega'], ['once, though it is told twice', 'una vez, aunque le avisen dos'], 'trust'],
      ])
      + box(20, 222, 320, 60, ['Money returned?', '¿Dinero devuelto?'], [['what was bought is taken back; what is', 'se retira lo comprado; lo que falte'], ['missing stays as a debt', 'queda como deuda']], { dashed: true }),
  },

  extend: {
    h: 262,
    title: ['Where what is yours goes', 'Dónde va lo tuyo'],
    says: [
      'Your rules go in own and shared things. Your numbers go in the hub’s settings. What must be kept or checked in your own way goes in a route of your hub.',
      'Tus reglas van en cosas propias y compartidas. Tus números, en la configuración del hub. Lo que se deba guardar o comprobar a tu manera, en una ruta de tu hub.',
    ],
    draw: ({ box, text }) => {
      const row = (y, name, code, a, b, k) => box(10, y, 128, 66, name, [code], { k }) + text(150, y + 28, a, { anchor: 'start', k: 'strong' }) + text(150, y + 46, b, { anchor: 'start', size: 11.5 });
      return row(8, ['Your rules', 'Tus reglas'], 'own, shared', ['How it is played', 'Cómo se juega'], ['a spell, a goal, a vote', 'un hechizo, un gol, un voto'], 'player')
        + row(86, ['Your numbers', 'Tus números'], ['the hub’s settings', 'ajustes del hub'], ['How much, how many', 'Cuánto y cuántos'], ['prices, limits, seasons', 'precios, límites, temporadas'], 'trust')
        + row(164, ['Your route', 'Tu ruta'], 'extraRoutes', ['What only you check', 'Lo que solo compruebas tú'], ['a coupon, a form', 'un cupón, un formulario'], 'trust')
        + text(180, 252, ['The library itself: never touched', 'La librería en sí: no se toca']);
    },
  },
};
