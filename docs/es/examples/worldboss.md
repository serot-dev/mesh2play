---
description: "Cientos de jugadores contra un jefe de mundo sin servidor de juego: lo lleva un comité, cada golpe cuenta una vez y sigue si se cae su líder."
---
# Jefe de mundo llevado por la multitud

`examples/worldboss` es una incursión contra un jefe en un mundo abierto compartido, hecha solo con `joinWorld`:

- **Cada jugador es dueño de su héroe** (`own`): camina, esquiva, recibe los golpes que le caen, cae y vuelve 5 s después. Solo se enlaza con los jugadores más cercanos y ve al resto como una multitud.
- **El jefe es una cosa compartida que lleva un comité** (`world.shared` con `crowd: { map: 4 }`): tres de los ocho jugadores que guardan su guarida (`keep`) ejecutan cada tick, uno dirige y los otros confirman. Su estado llega a todos bajando por dos árboles, uno con raíz en su líder y otro en su suplente; los golpes de cada jugador (`add`) y los cofres que recoge (`act`) suben por ellos, firmados, y cuentan una vez.
- **Avisa sus ataques de área** donde está la multitud. Caen 2 s después, y a quien sigue dentro le hacen daño.
- **Al caer suelta 12 cofres**: el primer jugador que recoge uno se lo queda, en todas las pantallas.
- **A mitad del combate su líder se cae**: su suplente predice los ticks siguientes y los envía por su árbol, así que ninguna pantalla ve pararse al jefe; pasa a dirigir en menos de un segundo, conserva su árbol, y el comité toma un tercer miembro nuevo.

<Shot src="/examples/worldboss-fight.png" alt="A los 12 s de combate con 300 jugadores: la verdad a la izquierda, junto a lo que ven tres jugadores">

**Qué ves:** 300 jugadores, a los 12 s de combate: la verdad a la izquierda, junto a lo que ven tres de ellos.

**Leyenda:** el panel de la izquierda, *Truth* (la verdad), es el estado real del mundo; cada uno de los otros es lo que muestra la pantalla de ese jugador. Puntos de colores: héroes (un color por héroe, solo para distinguirlos). Disco rojo con barra: el jefe y su vida. Círculo naranja discontinuo: un ataque de área a punto de caer. Anillos verdes (solo en *Truth*): el comité que lleva al jefe; anillo dorado: su líder. Anillo blanco: un jugador observado; círculo discontinuo: hasta dónde ve. Puntos grises (en la pantalla de un jugador): la multitud, los jugadores con los que no se enlaza, dibujados donde los ven sus vecinos. Cuadrados grises: el mapa de toda la multitud, cuántos hay en cada celda (más claro: más), contado subiendo por los árboles, con un segundo o dos de retraso.

**Fíjate en:** cada anillo blanco está en el mismo sitio en la verdad y en su propia pantalla, y la multitud conserva su forma: un jugador se enlaza con unos pocos y aun así ve a todos los que tiene cerca.

</Shot>

<Shot src="/examples/worldboss-chests.png" alt="0,6 s después de caer el jefe: los cofres en el suelo, iguales en todas las pantallas">

**Qué ves:** 0,6 s después de caer el jefe (gris): los cofres (cuadrados amarillos) en el suelo más allá de la multitud, y los jugadores corriendo hacia ellos; un cofre con un punto se acaba de recoger (el punto: quién).

**Fíjate en:** los mismos cofres en los mismos sitios en todas las pantallas, cada uno recogido por un solo jugador. El mapa (cuadrados grises) aún muestra a la multitud alrededor del jefe: tiene un segundo o dos de retraso.

</Shot>

## Pruébalo en tu navegador

Pulsa **Ejecutar**: 60 jugadores, el mismo código que `examples/worldboss`, empaquetado para el navegador. Tarda alrededor de medio minuto y dibuja los fotogramas al terminar.

<Demo src="/demos/worldboss.html" code="examples/worldboss/worldboss.ts" title="Jefe de mundo llevado por la multitud" :height="760" />

## Qué mide

Red simulada (el mismo contrato que WebRTC y el hub, un hub real en memoria), una ejecución de cada:

| Jugadores | Caída del líder: lo más que esperó una pantalla al jefe | Toda la multitud con el siguiente líder | Cada cambio del jefe de más de 0,5 s | Recibe la raíz de sus árboles | Envía cada jugador | Héroes más cercanos dibujados uno a uno |
|---|---|---|---|---|---|---|
| 60 | 0,20 s | 1,3 s | 100 % | 38 mensajes/s | 192 mensajes/s | 100 % |
| 150 | 0,23 s | 1,4 s | 100 % | 42 mensajes/s | 215 mensajes/s | 100 % |
| 300 | 0,23 s | 1,5 s | 100 % | 53 mensajes/s | 209 mensajes/s | 99,9 % |

Antes del suplente, todas las pantallas esperaban al siguiente líder: unos 3 s; con él, antes de que cada pantalla corriera el jefe por sí sola mientras sus estados llegaban tarde, de 0,47 a 0,63 s. En todas las ejecuciones: cada golpe cuenta una vez (salvo quizá el último que envió el propio líder caído, que nunca salió de él), ningún cofre va para dos jugadores y el comité vuelve a tener tres miembros 5 s después de la caída. La raíz de los árboles, la conexión de casa de un jugador, recibe decenas de mensajes por segundo, haya los jugadores que haya.

Lo que no muestra: aún no se han medido jugadores reales en redes reales. La ejecución con 1.000 jugadores en un mismo sitio está en [El mundo abierto](/es/guide/open-world#la-sigue-una-multitud-un-boss-de-mundo).

## Ejecútalo en tu ordenador

Con Node 20 o posterior, en una copia del repositorio:

```bash
npm ci && npm run build   # una vez
npx tsx examples/worldboss/run.ts 300   # jugadores (y una semilla); escribe los fotogramas en examples/worldboss/frames/
```

La CI lo ejecuta con 150 jugadores en cada cambio, y una prueba (`packages/mesh2play/test/worldboss.test.ts`) con 80.
