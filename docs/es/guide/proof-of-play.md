---
description: "Proof-of-Play: cómo se puede confiar en lo que ganan los jugadores sin servidor de juego. Quién lo firma, quién mira, qué espera una segunda revisión y qué pasa si una trampa se descubre más tarde."
---
# Proof-of-Play

**Lo que gana un jugador nunca sale de lo que dice su pantalla.** Sale de un **recibo**: una línea que dice quién se lleva qué y por qué, firmada por los jugadores que lo vieron pasar, y que el [hub](/es/guide/hub) guarda una sola vez. Esta página trata de quién puede firmar, hasta cuánto, y qué pasa cuando alguien miente. Cómo se lleva una cosa compartida, tick a tick, está en [Cómo funciona](/es/guide/how-it-works#_4-cosas-compartidas-un-comite).

No hace esperar a nadie: el jugador ve su botín al momento, y las firmas van por detrás.

## De matar al boss a la mochila del jugador

1. Un boss muere en un tick que la mayoría de su comité ejecutó y en el que estuvo de acuerdo (`confirmed`). Una predicción no da nada.
2. [`gives`](/es/guide/how-it-works#lo-que-da) dice qué da ese tick. Cada miembro lo calcula por su cuenta y firma un recibo; el que se lleva el botín no firma el suyo.
3. El líder envía el recibo al hub, con la firma de quien miraba desde fuera, si había alguien.
4. El hub comprueba las firmas, que ese regalo no se dio antes, y cuánto pueden dar todavía esta hora quienes firman. Entonces ya está entre las posesiones del jugador.
5. Si más tarde se descubre una trampa, el equipo del juego [deshace](/es/guide/hub#deshacer-lo-que-causo-una-trampa) lo que ganó y todo lo que salió de ello.

## Quién puede firmar, y cuánto

Tres amigos a solas con un boss pueden ponerse de acuerdo en una mentira, y nada de lo que envían la distingue de la verdad. Por eso lo que cuenta es quién más estaba mirando:

| Lo firman | Lo que puede recibir un jugador, por hora | Antes de poder pasar a otro jugador | Qué configuras |
|---|---|---|---|
| Dos jugadores del comité como mínimo | `committeeValuePerHour` | Un minuto (`committeeHoldSeconds`) | Ese número: con `0`, el valor por defecto, no se admite nada |
| Un jugador del comité y un [**testigo**](/es/guide/how-it-works#quien-vigila-al-comite): alguien lejos de allí que sorteó el hub y ejecutó los mismos ticks | `witnessedValuePerHour` | Al momento | Ese número |
| Un jugador del comité y un [**edge hub**](/es/guide/edge-hubs#para-que-vigile-lo-que-dan-las-cosas) tuyo que miraba | Sin límite | Al momento | Un servidor pequeño |
| **Jueces** con reputación | Sin límite | Al momento | Al principio, máquinas tuyas |

Lo firme quien lo firme, salvo que mirara un edge hub, un recibo que valga `auditAboveValue` o más espera una segunda revisión (una **auditoría**) antes de contar.

Empieza por la primera fila con un número bajo: lo que gana en una hora un buen jugador, y que no compense hacer trampas. Cuenta lo que da una muerte entera a un jugador, no al grupo: cada uno puede firmar para los demás hasta 20 veces eso. Por encima del límite el hub rechaza el regalo, lo dice la consola de quien lo envió, y `/admin` muestra `gift_over_limit` una vez por hora para cada jugador: si ahí aparecen jugadores honrados, el número es demasiado bajo. Añade las siguientes cuando lo que da tu juego valga más. El código del juego es el mismo en las cuatro.

Los jugadores sin reputación solo **dan**: un `grant`, o una nota en el libro (un paso de misión). Lo que quita o cambia algo de un jugador (`consume`, `modify`, `transact`) necesita jueces, o una [ruta de tu hub](/es/guide/extending). También lo que va a una clasificación (`score`), salvo en las que nombres en `committeeBoards`: ahí bastan dos jugadores del comité, cien marcas por hora para cada jugador. Unos amigos pueden ponerse de acuerdo en un tiempo, así que nombra solo clasificaciones cuyos puestos no den nada. [Platform Race](/es/games/platform-race#clasificaciones) guarda así sus mejores tiempos.

## Jueces

Un juez es una cuenta a la que el hub cree cuando dice qué pasó: una máquina tuya marcada con `POST /v1/admin/trust`, o un jugador que se ganó `judgeMinReputation`. La reputación solo la dan quienes ya la tienen, desde tus propias máquinas hacia fuera, así que una multitud de cuentas nuevas no puede subir a nadie. Cada juez de un recibo es una cuenta distinta, y ninguno se lleva lo que da.

Los jueces siguen una cosa sin estar cerca: un comité con `auditors` les envía sus ticks, y ellos los ejecutan (`audit: true`). `examples/raid` tiene tres. Para los juegos que quieran sortearlos entre muchos jugadores y resolver en qué discrepan, `@mesh2play/proof` tiene las piezas:

| Pieza | Qué hace |
|---|---|
| `sortitionTicket`, `resolveSortition` | Un sorteo privado ([VRF](/es/packages/proof#sorteo-privado)): nadie sabe quién juzga hasta que se enseñan las papeletas, así que no se puede sobornar ni atacar a nadie antes |
| `signInput`, `InputLedger` | Cada acción firmada por su jugador: nadie se inventa una ni repite una vieja |
| `seedFrom` con el faro del hub | Botín que nadie podía saber antes del tick |
| `signCheckpoint`, `tallyVotes` | Cada cierto número de ticks cada juez firma la raíz de Merkle del estado; los que difieren destacan |
| `findDivergence`, `arbitrateStep` | El primer tick en que dos jueces discrepan, buscado por mitades (unas 7 preguntas para 100 ticks), y solo ese tick ejecutado de nuevo |
| `blindAuditTask`, `commitAudit`, `judgeAudit` | Una segunda revisión de otra persona, a la que no se le dice la respuesta esperada; las tareas de respuesta conocida pillan a los vagos |
| `BondLedger`, `ReputationBook` | Lo que pierde un juez cuando se le pilla |

[Jueces, paso a paso](/es/examples/judges) las ejecuta todas, con uno que miente.

## Lo que no evita

- **Un programa que juega.** Demuestra que se siguieron las reglas, no que jugara una persona.
- **Un comité entero de amigos, hasta su límite.** Para eso está el límite.
- **Quien controle muchos jueces.** El sorteo privado y las auditorías lo hacen caro, no imposible. Para lo que valga dinero real, deja auditar solo a tus máquinas (`trustedAuditorsOnly`).
- **Una trampa, antes de descubrirla.** Lo que ganó se deshace después, con todo aquello a lo que pasó; el minuto retenido lo facilita.
- **Pocos jugadores conectados.** Puede que no haya a quién sortear como testigo: vale el límite de la primera fila.

Con qué se encuentra cada ataque: [Seguridad](/es/guide/security) y el [modelo de amenazas](/es/guide/threat-model). Los recibos en sí: [Una economía de fiar](/es/recipes/economy).
