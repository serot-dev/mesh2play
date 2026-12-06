# Weave Relays: los jugadores llevan el juego

> **Estado: diseño, en construcción por etapas** (ver [Etapas](#etapas)). Esta página es el plan contra el que se escribe el código; cada parte se marca como hecha cuando sale.

Dos jugadores que no pueden llegar el uno al otro directamente son el caso más difícil de cualquier juego entre jugadores. Un router de casa que bloquea las conexiones entrantes, un móvil con datos detrás de la dirección compartida de su operadora: la conexión directa falla, y la respuesta habitual es un servidor TURN que pasa el tráfico, pagado por quien mantiene el juego.

**Weave Relays** es la respuesta de Mesh2Play: los propios jugadores llevan el tráfico de los pocos que no pueden conectarse, mediante **puentes** pequeños y de vida corta que aparecen, desaparecen y se reemplazan solos mientras la gente juega. El hub solo los presenta. TURN sigue disponible como último recurso, pero un juego no lo necesita para funcionar.

## Cómo se abre una conexión

Cada enlace entre dos jugadores prueba estas vías en orden, y pasa a la siguiente solo si la anterior falló:

| | Vía | Qué cuesta | Se usa cuando |
|---|---|---|---|
| 1 | **Directa** (WebRTC, con servidores STUN públicos y gratuitos para que cada jugador sepa su dirección pública) | Nada | Casi siempre |
| 2 | **Puente en la sala**: un tercer jugador ya conectado a los dos les pasa los mensajes | Nada; el tercero envía unos pocos KB/s más | Salas de tres o más |
| 3 | **Puente de la red**: un jugador de otra parte del juego, elegido por el hub | Nada; el puente envía unos pocos KB/s más | Hay bastantes jugadores conectados desde ordenador |
| 4 | **El hub como relay de emergencia** (solo el hub de Node, con topes) | El ancho de banda del hub, para unas pocas parejas | Pocos jugadores conectados y nada más funcionó |
| 5 | **TURN** (opcional, de un proveedor o propio) | Lo que cobre el proveedor, solo por esas parejas | Si lo has configurado |
| 6 | **Un aviso claro** | — | No fue posible nada de lo anterior |

Algunas cosas a tener en cuenta sobre el orden:

- **Cada paso solo se usa si falló el anterior**, así que la mayoría de jugadores nunca pasa del paso 1 o 2.
- **El paso 3 necesita un hub de Node, y basta con uno**: el mismo hub de Node inicia sesión a los jugadores y hace de relay. Con un hub PHP (hosting compartido) el paso 3 se salta, salvo que añadas a su lado un pequeño servicio de Node que solo haga de relay.
- **Los pasos 3 y 4 hacen el mismo trabajo**: para conectar a todos los jugadores en cualquier red basta con uno de los dos. Un juego con hub de Node puede prescindir de TURN; un juego con hub PHP mantiene un TURN con TLS en el puerto 443.
- **Después de TURN no hay nada más** que el aviso: el hub no vuelve a entrar.

STUN no es un relay: solo le dice a un jugador su dirección pública, no cuesta nada y sigue siendo parte del paso 1. Lo que Weave Relays hace opcional es TURN.

**Para conectar a todos.** Los pasos 1 a 3 conectan a la gran mayoría. Para el resto basta con el paso 4 **o** el paso 5, no hacen falta los dos. El paso 4 necesita un hub de Node: un mismo hub hace los dos trabajos, así que no hace falta un segundo hub; con un hub PHP, el paso 4 necesita un pequeño servicio de Node propio a su lado, o se salta. Un TURN para el paso 5 debería escuchar también con TLS en el puerto 443 (`turns:…:443`): algunas redes (algunas oficinas, institutos y wifis públicas) solo dejan salir tráfico web, y ahí ningún jugador puede hacer de puente. Después de TURN solo queda el aviso.

El **estado de la sala** (quién está, quién está listo, corredor, votos, chat) viaja siempre también por el hub, así que dos jugadores que no pueden conectarse se siguen viendo en la sala y el juego les dice por qué no pueden correr, en vez de parecer que cada uno está en una sala distinta.

Una carrera envía unos 15 KB/s por pareja de jugadores (los mandos, no vídeo), así que un puente lleva decenas de parejas sin que su jugador lo note.

## Los puentes

**Quién puede serlo.** Nadie se declara puente: tiene que demostrarlo. Un navegador puede serlo cuando ha abierto conexiones directas con bastantes jugadores distintos y lleva un tiempo conectado de forma estable. Solo ordenadores (los móviles se duermen, cambian de red y pagan los datos), y solo si el jugador lo permite.

**Cómo se elige.** El hub guarda una lista corta de puentes disponibles, que caduca sola como la presencia en las salas. Una pareja que no puede conectarse se lo pide al hub; el hub le ofrece tres puentes con capacidad libre y versión compatible; la pareja mide el retardo a través de cada uno y se queda con el más rápido, más otro de reserva. En una sala se prefiere a un jugador que no está corriendo antes que a uno que sí, porque un rival podría retrasar los mensajes de los demás.

**Qué hace un puente.** Reenvía bytes. No los lee ni los interpreta: los mensajes van cifrados y firmados de extremo a extremo entre los dos jugadores, con claves derivadas de las que ya tienen. Cada sesión por puente lleva un permiso firmado por el hub (qué dos jugadores, hasta cuándo, cuánto tráfico); un puente rechaza cualquier otra cosa, y todo lo que pase de la capacidad que ha declarado.

**Qué hace el hub.** Presenta. Ni un solo mensaje de una partida pasa por él (salvo en el paso 4).

## Se cura solo

Los puentes son pequeños y reemplazables a propósito. El ciclo:

1. **Aparecen**: un ordenador que viene conectando bien avisa al hub de que puede llevar tráfico.
2. **Trabajan**: cada pareja por puente tiene un puente activo y otro de reserva, y mide los dos continuamente.
3. **Se van**: un puente que se cierra o se vuelve lento se sustituye al momento por el de reserva, y la pareja pide otro de reserva.
4. **Se reemplazan**: el hub elige el nuevo entre los que siguen ahí. Si no queda ninguno, la pareja baja un paso (el hub, TURN, el aviso) y vuelve a subir en cuanto hay puentes otra vez.
5. **Se vigilan**: cuando fallan muchos puentes a la vez, el hub sospecha de una versión o de una zona, deja de asignar esos y lo apunta.

Aunque desaparezcan todos los puentes a la vez, las partidas siguen un paso más abajo y los puentes vuelven en cuanto hay ordenadores jugando otra vez. Nadie tiene que reiniciar nada.

## Lo aprendido de otras redes entre usuarios

El primer Skype funcionaba con «supernodos», ordenadores de usuarios que mantenían la red en marcha. En diciembre de 2010, un fallo en una versión del cliente hizo que muchos se cayeran a la vez; los que quedaban recibieron su carga y cayeron también, y el servicio estuvo parado cerca de un día, hasta que la empresa levantó miles de supernodos propios. Después la mayoría de usuarios pasó al móvil, que no puede ser supernodo, y en 2012 los supernodos pasaron a los servidores de la empresa. libp2p, la pila de red de IPFS, limita mucho a sus relays por otro motivo: un relay lleva tráfico ajeno, así que sus conexiones tienen límites y son solo un paso hacia una conexión directa.

| Riesgo | Cómo lo evita Weave Relays |
|---|---|
| Una versión con un fallo tumba los nodos a la vez | Un puente solo reenvía bytes, así que nada de lo que lleve un mensaje puede tumbarlo. Una versión nueva empieza haciendo de puente para una parte pequeña de los jugadores; si sus fallos suben, el hub deja de usarla, sin publicar nada nuevo |
| La sobrecarga pasa de un nodo a otro | Cada puente declara su capacidad y **rechaza** lo que pase de ella en vez de caerse; el hub nunca asigna por encima; las parejas que no encuentran sitio bajan un paso. Peor servicio, nunca un derrumbe |
| Todos se reconectan a la vez tras un fallo | Los reintentos esperan cada vez más, con un margen aleatorio; el hub reparte puentes a un ritmo máximo |
| La red no funciona sin ellos | Los puentes son una capa extra: las conexiones directas, el hub y TURN funcionan sin ellos |
| Recuperarse exige que alguien intervenga | Las partidas en marcha siguen sin el hub (probado), los puentes de una sala se acuerdan entre sus jugadores, y la lista de puentes del hub caduca sola, así que un hub reiniciado la vuelve a llenar con los jugadores que siguen conectados |
| Los móviles no pueden ser nodos | No son puentes. Con pocos ordenadores conectados, los pasos 4 y 5 cubren el hueco, y el registro muestra cuántos puentes hay antes de que sea un problema |
| Un nodo usado como proxy gratis | Solo sesiones con permiso firmado por el hub, solo este protocolo, con tope de velocidad |
| Un nodo que lee, falsea o retrasa | Cifrado y firmas de extremo a extremo; un puente que retrasa se nota en el retardo, la pareja pasa al de reserva y el registro lo guarda |

## El registro

El hub guarda durante unos días cómo se abrió cada enlace (directo, puente en la sala, puente de la red, hub, TURN, fallido) y cada sesión por puente (quién ayudó a quién, cuánto tiempo, cuánto tráfico, por qué terminó). Sirve para investigar problemas, detectar puentes que fallan o hacen trampas, y saber cuánto TURN necesita de verdad un juego. Un juego también puede mostrarle a un jugador cuánto ha hecho de puente; premiarlo es cosa del juego.

## Interruptores

La configuración del hub permite apagar los puentes, apagar o limitar el relay de emergencia del hub y exigir una versión mínima del cliente para hacer de puente, todo sin publicar una versión nueva del juego.

## Etapas

1. **Medir, registrar, y la sala por el hub**: cómo se abrió cada enlace, el registro, y el estado de la sala por el hub con un aviso de «no se ha podido conectar con X».
2. **Puentes dentro de la sala.**
3. **Puentes de la red**, elegidos por el hub, con permisos, puentes de reserva y curación sola.
4. **El hub como relay de emergencia** (hub de Node).

Hasta que sale una etapa, el paso que añade se salta.
