<script setup>
import { withBase } from 'vitepress';
</script>

# Jefe de mundo con sectores elásticos

`examples/worldboss` es una incursión de jugadores contra un jefe en un mundo abierto compartido. Al agolparse la multitud, el mundo se divide en [sectores elásticos](/es/guide/sectors), cada uno simulado por su propio anfitrión jugador; quien cruza una frontera se traspasa; el jefe suelta cofres que todos corren a recoger. Cada golpe se comprueba: el daño que recibe el jefe es igual al que hacen los héroes, y cada cofre se recoge exactamente una vez.

![Tick 600: la verdad a la izquierda, junto a lo que ven tres jugadores](/examples/worldboss-crowd.png)

![Tras la muerte del jefe: los cofres en el suelo y la carrera por recogerlos](/examples/worldboss-chests.png)

A la izquierda, la verdad con las fronteras de los sectores (discontinuas); después, lo que ven tres jugadores en sus pantallas. Cada uno dibuja solo lo que tiene cerca, un poco por detrás en el tiempo y suavizado, por eso los puntos difieren ligeramente.

## Pruébalo en tu navegador

Pulsa **Ejecutar**: 60 jugadores, el mismo código que `examples/worldboss`, empaquetado para el navegador. Tarda unos segundos y dibuja los fotogramas al terminar.

<iframe :src="withBase('/demos/worldboss.html?lang=es')" loading="lazy" style="width:100%;height:760px;border:0;border-radius:12px;background:#0a0d14" title="Pruébalo en tu navegador"></iframe>

## Ejecútalo en tu ordenador

Con Node 20 o posterior, en una copia del repositorio:

```bash
npm ci && npm run build   # una vez
npx tsx examples/worldboss/run.ts 2000   # número de jugadores; escribe los fotogramas en examples/worldboss/frames/
```

Con 2.000 jugadores informa también de la latencia, el ancho de banda por jugador y la subida del anfitrión más cargado. Para miles en un mismo punto, consulta los [fragmentos de multitud](/es/guide/sectors#miles-en-un-mismo-punto-fragmentos-de-multitud).
