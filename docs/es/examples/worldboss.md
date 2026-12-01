# Jefe de mundo con sectores elásticos

`examples/worldboss` es una incursión de jugadores contra un jefe en un mundo abierto compartido. Al agolparse la multitud, el mundo se divide en [sectores elásticos](/es/guide/sectors), cada uno simulado por su propio anfitrión jugador; quien cruza una frontera se traspasa; el jefe suelta cofres que todos corren a recoger. Cada golpe se comprueba: el daño que recibe el jefe es igual al que hacen los héroes, y cada cofre se recoge exactamente una vez.

<Shot src="/examples/worldboss-crowd.png" alt="Tick 600: la verdad a la izquierda, junto a lo que ven tres jugadores">

**Qué ves:** el *tick* 600 del ejemplo: la verdad a la izquierda, junto a lo que ven tres jugadores.

**Leyenda:** el panel de la izquierda, *Truth* (la verdad), es el estado real del mundo; cada uno de los otros es lo que muestra la pantalla de ese jugador. Líneas continuas: bordes de los sectores (cada sector lo simula el dispositivo de un jugador). Puntos de colores: héroes (un color por héroe, solo para distinguirlos). Disco rojo con barra: el jefe y su vida. Círculo naranja: el ataque de área del jefe. Cuadrados amarillos: cofres. Anillo blanco: el jugador observado; en su pantalla, un anillo blanco discontinuo es otro jugador observado. Cuadrado discontinuo (solo en *Truth*): el área de interés de un jugador observado, la parte del mundo que recibe su pantalla.

**Fíjate en:** cada pantalla dibuja solo lo que tiene cerca su jugador, un poco atrasado en el tiempo y suavizado; por eso los puntos difieren un poco de la verdad.

</Shot>

<Shot src="/examples/worldboss-chests.png" alt="Tras la muerte del jefe: los cofres en el suelo y la carrera por recogerlos">

**Qué ves:** tras la muerte del jefe: los cofres (cuadrados amarillos) en el suelo y los jugadores corriendo a recogerlos.

**Fíjate en:** todas las pantallas muestran los mismos cofres en los mismos sitios.

</Shot>

## Pruébalo en tu navegador

Pulsa **Ejecutar**: 60 jugadores, el mismo código que `examples/worldboss`, empaquetado para el navegador. Tarda unos segundos y dibuja los fotogramas al terminar.

<Demo src="/demos/worldboss.html" code="examples/worldboss/worldboss.ts" title="Jefe de mundo con sectores elásticos" :height="760" />

**¿Por qué un héroe sale en la pantalla de un jugador y no en la de otro?** Cada jugador solo recibe lo que está dentro de su **área de interés**: el cuadrado discontinuo a su alrededor en su propio panel (en el panel de la verdad, un cuadrado por cada jugador observado). Un héroe cerca del borde del cuadrado de un jugador se le envía a ese jugador y no a los demás, cuyos cuadrados no llegan hasta él. Es lo que mantiene el tráfico pequeño con miles de jugadores, y en un juego cada pantalla solo dibuja una vista más pequeña que el cuadrado, así que el borde nunca se ve. Los sectores deciden qué dispositivo simula cada héroe; el área de interés decide quién lo recibe.

## Ejecútalo en tu ordenador

Con Node 20 o posterior, en una copia del repositorio:

```bash
npm ci && npm run build   # una vez
npx tsx examples/worldboss/run.ts 2000   # número de jugadores; escribe los fotogramas en examples/worldboss/frames/
```

Con 2.000 jugadores informa también de la latencia, el ancho de banda por jugador y la subida del anfitrión más cargado. Para miles en un mismo punto, consulta los [fragmentos de multitud](/es/guide/sectors#miles-en-un-mismo-punto-fragmentos-de-multitud).
