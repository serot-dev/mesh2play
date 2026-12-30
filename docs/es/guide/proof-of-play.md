---
description: "Proof-of-Play: cómo fiarse de lo que gana la gente sin servidor de juego. Quién lo firma, quién mira, qué espera una segunda revisión y qué pasa si se descubre una trampa después."
---
# Proof-of-Play

**Lo que gana un jugador nunca sale de lo que dice su pantalla.** Sale de un **recibo**: una línea que dice quién se lleva qué y por qué, firmada por los jugadores que lo vieron pasar, y que el [hub](/es/guide/hub) guarda una sola vez. Esta página trata de quién puede firmar, hasta cuánto, y qué pasa cuando alguien miente. Cómo se lleva una cosa compartida, tick a tick, está en [Cómo funciona](/es/guide/things#cosas-compartidas-de-todos).

No hace esperar a nadie: el jugador ve su botín al momento, y las firmas van por detrás.

<Drawing name="proof" />

## De matar al boss a la mochila del jugador

1. Un boss muere en un tick que la mayoría de su comité ejecutó y en el que estuvo de acuerdo (`confirmed`). Una predicción no da nada.
2. [`gives`](/es/guide/things#lo-que-da) dice qué da ese tick. Cada miembro lo calcula por su cuenta y firma un recibo; el que se lleva el botín no firma el suyo.
3. El líder envía el recibo al hub, con la firma de quien miraba desde fuera, si había alguien.
4. El hub comprueba las firmas, que ese regalo no se dio antes, y cuánto pueden dar todavía esta hora quienes firman. Entonces ya está entre las posesiones del jugador.
5. Si más tarde se descubre una trampa, el equipo del juego [deshace](/es/guide/operations#deshacer-lo-que-causo-una-trampa) lo que ganó y todo lo que salió de ello.

## Quién puede firmar, y cuánto

Tres amigos a solas con un boss pueden ponerse de acuerdo en una mentira, y nada de lo que envían la distingue de la verdad. Por eso lo que cuenta es quién más estaba mirando:

| Lo firman | Lo que puede recibir un jugador, por hora | Antes de poder pasar a otro jugador | Qué configuras |
|---|---|---|---|
| Dos jugadores del comité como mínimo | `committeeValuePerHour` | Un minuto (`committeeHoldSeconds`) | Ese número: con `0`, el valor por defecto, no se admite nada |
| Un jugador del comité y un [**testigo**](/es/guide/proof-of-play#quien-vigila-al-comite): alguien lejos de allí que sorteó el hub y ejecutó los mismos ticks | `witnessedValuePerHour` | Al momento | Ese número |
| Un jugador del comité y un [**edge hub**](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) tuyo que miraba | Sin límite | Al momento | Un servidor pequeño |
| **Jueces** con reputación | Sin límite | Al momento | Al principio, máquinas tuyas |

Lo firme quien lo firme, salvo que mirara un edge hub, un recibo que valga `auditAboveValue` o más espera una segunda revisión (una **auditoría**) antes de contar.

Empieza por la primera fila con un número bajo: lo que gana en una hora un buen jugador, y que no compense hacer trampas. Cuenta lo que da una muerte entera a un jugador, no al grupo: cada uno puede firmar para los demás hasta 20 veces eso. Por encima del límite el hub rechaza el regalo, lo dice la consola de quien lo envió, y `/admin` muestra `gift_over_limit` una vez por hora para cada jugador: si ahí aparecen jugadores honrados, el número es demasiado bajo. Añade las siguientes cuando lo que da tu juego valga más. El código del juego es el mismo en las cuatro.

Los jugadores sin reputación solo **dan**: un `grant`, o una nota en el libro (un paso de misión). Lo que quita o cambia algo de un jugador (`consume`, `modify`, `transact`) necesita jueces, o una [ruta de tu hub](/es/guide/extending). También lo que va a una clasificación (`score`), salvo en las que nombres en `committeeBoards`: ahí bastan dos jugadores del comité, cien marcas por hora para cada jugador. Unos amigos pueden ponerse de acuerdo en un tiempo, así que nombra solo clasificaciones cuyos puestos no den nada. [Platform Race](/es/games/platform-race#clasificaciones) guarda así sus mejores tiempos.

## Quién vigila al comité

Un comité descubre a un líder que miente, pero no a tres amigos que se ponen de acuerdo en la mentira. Por eso lo que da una cosa puede tener un **testigo**: un jugador lejos de ella, sorteado por el hub entre los conectados, recibe cada tick del líder, lo corre con las reglas del juego y firma lo que da.

1. El líder pide testigos al hub. El hub sortea tres jugadores en un ordenador, según quién pide y cuándo, nunca según la cosa: pedir otra vez, o para otras cosas, da los mismos, así que nadie puede ir probando hasta que salga un amigo.
2. El primero que puede, vigila: el líder le manda cada tick, unos KB por segundo. Nadie de los que están cerca lo espera, y no cambia nada.
3. Solo firma cuando sabe que el estado es cierto: desde que la cosa está como nueva (`fresh`: un jefe por encima de nueve décimas de su vida, un cofre cerrado), con todos los ticks desde entonces corridos por él. Si un tick dio otra cosa, no firma nada hasta que la cosa vuelva a estar como nueva. Sin acusar a nadie: lo que da la cosa simplemente sigue sin testigo.
4. Cada diez minutos lo releva otro, que sabe por el anterior, firmado, que el estado es cierto.

| Quién lo firma | Cuánto puede recibir un jugador por hora | En espera |
|---|---|---|
| Dos jugadores del comité como mínimo | `committeeValuePerHour` | `committeeHoldSeconds` (un minuto) |
| Un jugador del comité como mínimo y un testigo que sorteó el hub | `witnessedValuePerHour` | No |
| Jueces con reputación (los tuyos, o jugadores que se la ganaron) | Sin límite | No |

| | |
|---|---|
| **A favor** | Botín que vale algo sin ningún servidor tuyo en el juego; gratis para ti; los jugadores no notan nada |
| **En contra** | Un jugador que vigila gasta unos KB por segundo y un poco de procesador en cosas de otros (dos a la vez como mucho, solo ordenadores; `witness: false` dice que no). Demuestra que se siguieron las reglas, no que jugara una persona: un bot que juega según las reglas no se descubre. Con pocos jugadores conectados puede no haber a quién sortear, y vale el límite menor |

Es opcional: pon `witnessedValuePerHour` en el hub, y declara la cosa en `things` con `shared` (así los jugadores que están lejos conocen sus reglas).

Detalle: [Una cosa que llevan unos pocos](/es/guide/things#cosas-compartidas-de-todos), [Committee](/es/packages/verified#committee-una-cosa-compartida-que-llevan-unos-pocos).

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
| `blindAuditTask`, `judgeAudit` | Una segunda revisión de otra persona, a la que no se le dice la respuesta esperada; las tareas de respuesta conocida pillan a los vagos |
| `BondLedger`, `ReputationBook` | Lo que pierde un juez cuando se le pilla |

[Jueces, paso a paso](/es/examples/judges) las ejecuta todas, con uno que miente.

## Lo que no evita

- **Un programa que juega.** Demuestra que se siguieron las reglas, no que jugara una persona.
- **Un comité entero de amigos, hasta su límite.** Para eso está el límite.
- **Quien controle muchos jueces.** El sorteo privado y las auditorías lo hacen caro, no imposible. Para lo que valga dinero real, deja auditar solo a tus máquinas (`trustedAuditorsOnly`).
- **Una trampa, antes de descubrirla.** Lo que ganó se deshace después, con todo aquello a lo que pasó; el minuto retenido lo facilita.
- **Pocos jugadores conectados.** Puede que no haya a quién sortear como testigo: vale el límite de la primera fila.

Con qué se encuentra cada ataque: [Seguridad y buenas prácticas](/es/guide/security) y el [modelo de amenazas](/es/guide/threat-model). Los recibos en sí: [Una economía de fiar](/es/guide/economy).

<Demo src="/demos/concepts/proof.html" title="Quién firma lo que se gana" code="examples/concepts/proof/main.ts" />

## Sigue

[Una economía de fiar](/es/guide/economy) tiene los recibos y el código que lee lo que tiene un jugador.
