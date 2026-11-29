# Personajes

Una cuenta, varios personajes: cada uno tiene su propio nombre, único en el hub, y su propio guardado. El tope lo eliges tú (`maxCharacters` en el hub de Node, `max_characters` en el de PHP; 3 por defecto, hasta 100).

## 1. La pantalla de personajes

```ts
const hub: HubClient = game.hub!;
const { characters, max } = await hub.characters();     // del más antiguo al más nuevo
ui.mostrarHuecos(characters, max);                      // p. ej. "2 / 3"

try {
  const heroe = await hub.createCharacter('Aragorn');
  ui.añadirHueco(heroe);
} catch (e) {
  if (e instanceof HubError && e.code === 'name_taken') ui.error('Ese nombre ya existe');
  else if (e instanceof HubError && e.code === 'limit_reached') ui.error('No quedan huecos');
  else throw e;
}
```

Las reglas, iguales en los dos hubs:

- Un nombre son 3–24 letras, dígitos, espacios, `_` o `-`, de cualquier alfabeto, pero sin mezclar latino, griego y cirílico en un mismo nombre ("Аdmin" con una А cirílica pasaría por "Admin"); la regla vale también para los nombres de gremio. Una letra puede llevar hasta 3 marcas combinadas, que necesitan los nombres en hindi, bengalí, tamil o árabe (निखिल, محمّد), pero no una letra latina, griega o cirílica: esas tienen formas precompuestas, y `HubClient` envía los nombres en esa forma (NFC), así que "José" escrito con la tilde aparte es el "José" de siempre. Los nombres son únicos en todo el hub, sin distinguir mayúsculas en ningún alfabeto: si existe "Aragorn", nadie puede crear "ARAGORN", ni "élène" después de "ÉLÈNE". "José" y "Jose" son nombres distintos.
- `renameCharacter(id, nombre)` sigue las mismas reglas. Un cambio solo de mayúsculas ("aragorn" → "Aragorn") siempre funciona.
- `deleteCharacter(id)` borra el personaje y su guardado, y libera su nombre y su hueco.
- Los personajes van en la exportación de datos del jugador y se borran con la cuenta.

## 2. Jugar con un personaje

Cada personaje tiene su propio guardado, con las mismas versiones que el guardado de la cuenta (`load`/`save`):

```ts
const hub: HubClient = game.hub!;
const { version, data } = await hub.loadCharacter<{ level: number; zone: string }>(heroe.id);
mundo.entrar(data ?? { level: 1, zone: 'inicio' });

let v = version;
async function guardar() {
  v = (await hub.saveCharacter(heroe.id, v, mundo.progreso())).version; // 409 `conflict`: otro dispositivo guardó antes
}
```

Otra cuenta que pida el guardado de este personaje recibe `not_found`.

## Lo que se queda en la cuenta

Lo que el hub guarda de una cuenta lo comparten sus personajes: amigos, gremio, grupo, mensajes, oro y objetos (recibos), compras en la tienda. Es como un banco común para todos los personajes de la cuenta. Si tu juego ata cosas a un personaje, hazlo encima:

- **Objetos:** pon el id del personaje en los atributos del objeto (`attrs: { character: heroe.id }`) cuando tu tribunal lo conceda, y enseña a cada personaje solo los suyos. El hub no lo impone: los objetos siguen siendo de la cuenta.
- **Gremio o grupo por personaje:** deja que el jugador elija qué personaje habla por él. Usa su nombre en tu interfaz y en las líneas de chat (`text: '[Aragorn] listo'`), o guarda en un espacio compartido `player:<id>` qué personaje va con qué gremio.
- **Nombres en el mundo:** los demás ven el nombre de personaje que tu juego envía en sus propios mensajes. Para consultarlo después, guárdalo en tu propio espacio compartido (`player:<cuenta>`), que solo el jugador puede escribir.

## Por qué personajes y no varias cuentas

Un tope de cuentas por persona no se puede imponer: un correo nuevo es una cuenta nueva. Un tope de personajes por cuenta sí, y mantiene un solo inicio de sesión, una sola lista de amigos y una sola exportación de datos por persona.
