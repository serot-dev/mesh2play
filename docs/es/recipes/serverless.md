---
description: "Juegos online sin servidor: juego offline, dos jugadores con un código para copiar y pegar, o un hub pequeño en un hosting económico."
---
# Juegos sin servidor

«Sin servidor» puede significar tres cosas distintas. Mesh2Play cubre las tres con el mismo código de juego.

## 1. Totalmente offline

Sin red: un jugador, o multijugador local en un mismo dispositivo.

```ts
const game = await Mesh2Play.create({ store: localStorage });   // sin hubUrl
const rng = await game.loot('cofre:1');                          // queda encadenado en el registro local de intentos
```

Si más adelante añades un hub, `game.sync()` sube la cadena de intentos y las sesiones repetidas quedan marcadas.

## 2. Dos jugadores sin ninguna infraestructura

WebRTC necesita que los dos navegadores intercambien unos pocos mensajes antes de conectarse. `ManualSignaler` los convierte en un código corto que los jugadores se pasan copiando y pegando, con un QR o por chat. Sin hosting ni cuentas: ideal para game jams, LAN parties o jugar con un amigo.

```ts
import { ManualSignaler, RtcPeer } from '@mesh2play/weave';
import { RollbackSession } from '@mesh2play/verified';

// Quien invita
const sig = new ManualSignaler('ana');
const peer = new RtcPeer({ signaler: sig, remote: 'ben', initiator: true, iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
await sig.settled();
mostrarCodigo(sig.export());          // "m2p1.eyJ0Ijoi…"
sig.import(await pedirRespuesta());   // el código del invitado

// Invitado
const sig = new ManualSignaler('ben');
const peer = new RtcPeer({ signaler: sig, remote: 'ana', initiator: false, iceServers });
sig.import(await pedirCodigoDeQuienInvita());
await sig.settled();
mostrarCodigo(sig.export());

// Los dos: conecta el canal a una sesión de rollback (mira el ejemplo jugable del duelo)
```

Probado con WebRTC real en CI. Detrás de NAT estrictos hace falta un servidor TURN. En la misma Wi-Fi suele funcionar, pero no siempre: algunos routers no dejan que dos aparatos conectados a ellos se conecten entre sí.

## 3. Online con un hub mínimo

Para emparejamiento, cuentas y anti-trampas necesitas *algo* accesible, pero no un servidor de juego. El [hub](/es/guide/hub) es una carpeta PHP que subes a cualquier hosting compartido (unos pocos € al mes), o `createHub` en Node. Nunca ejecuta tu juego: eso lo hacen los jugadores.

```ts
const game = await Mesh2Play.create({ hubUrl: 'https://api.mijuego.com', store: localStorage });
await game.login(email, password);
const signaler = new HubSignaler({ hub: game.hub!, room: 'global:lobby', peer: (await game.deviceKey()).publicKey });
```
