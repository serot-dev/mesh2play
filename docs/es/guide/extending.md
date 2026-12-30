---
description: "Todos los sitios donde entra tu código en Mesh2Play: reglas, recibos, hooks y rutas del hub, mensajes y transportes."
---
# Añadir lo tuyo

Mesh2Play está hecho para que una mecánica nueva sea **tu código más piezas que ya existen**, nunca un fork. Esta página reúne todos los puntos de extensión, de los más habituales a los más avanzados.

<Drawing name="extend" />

## 0. Cada pieza toma la forma de tu juego

Las piezas incluidas no dan nada por hecho sobre tu género: los nombres, tamaños y reglas los pones tú, y cada una tiene un sitio para tu propia condición.

| Pieza | Lo que decides | Tu propia regla |
|---|---|---|
| `Inventory` | huecos (fijos, o que crecen hasta `maxSlots`), pila por objeto | `accept(id, qty, inv)`: peso, objetos únicos, pestañas |
| Objetos | tipo, `tags`, `stack`, `slot`/`slots`/`blocks`, `stats`, `meta`; más campos con `ItemSchema.extend` | tu código lee `tags` y `meta` |
| Equipo | nombres de huecos (`weapon`, `ring1`… o `driver`, `wheels`…), desde una bolsa (`equipFromInventory`) o no (`equipItem`) | `checkLoadout(…, { required, owns })` |
| Habilidades | clase, nivel y recurso solo si los tienes; costes, recargas, alcance, pasivas | `canLearn`, `canCast` |
| Efectos | etiquetas, acumulación, periodos, modificadores, qué acciones impiden | funciones al aplicar, en cada tick y al caducar; inmunidades |
| Combate | nombres de estadísticas de daño, defensa, resistencia, acierto y esquiva; ajuste del acierto | `damageType`, o no uses `attack` y escribe el tuyo |
| Misiones, eventos, crafteo | objetivos, calendario, recetas: todo datos | `canAccept`; opciones de `craft` |
| PvP | zonas, guerras, duelos, marcas, protección | escribe la tuya en lugar de `canHarm`: solo tiene que ser determinista |
| Hub | catálogo, monedas (ganables, intercambiables, cambios), mercados y sus reglas, tipos y categorías de objetos, límites (objetos, dispositivos, pestañas, personajes, chat), roles | `economyPolicy`, hooks, `extraRoutes` |

Si una pieza no encaja, no la uses: nada más depende de ella.

## 1. Reglas en tu simulación (la mayoría de mecánicas)

Hechizos, recetas de crafteo, misiones, IA, clima, vehículos, física: código determinista en tus sistemas. Valida el contenido con `Registry` + Zod para que los diseñadores añadan objetos sin tocar código.

```ts
const Recipes = new Registry('recipe', z.object({ needs: z.record(z.string(), z.number().int()), gives: z.string() }));
Recipes.load(recetasJson); // { "iron_sword": { "needs": { "iron": 3 }, "gives": "weapon.sword" } }
```

## 2. Tipos de recibo propios (progreso persistente)

Lo que da una [cosa compartida](/es/guide/things#lo-que-da) puede ser una nota con tu propio `kind`, firmada por quienes la llevan. El hub la guarda en el libro de cuentas del jugador y reconstruyes el estado a partir de él:

```ts
const dragon = shared<Dragon, null>({
  spawn, step,
  gives: (before, after) => (before.hp > 0 && after.hp === 0
    ? [{ id: `dragon-${after.fight}`, player: after.killer, kind: 'achievement', data: { id: 'dragon_slayer' } }]
    : []),
});
// en cualquier sitio, más tarde:
const logros = await game.rebuild(new Set<string>(), (s, r) => (r.kind === 'achievement' ? new Set([...s, r.data.id as string]) : s));
```

## 3. Mecánicas que mueven valor: `transact`

Cuando una mecánica gasta algo para producir algo (crafteo, mejoras de pago, comercio con NPC, reparaciones, re-tiradas), usa **un solo** recibo `transact`, para que no se cree nada si no se paga todo. Le quita algo a un jugador, así que lo firma una máquina tuya marcada como de confianza ([jueces](/es/guide/proof-of-play#jueces)), que comprueba la receta; para comprar con un precio en monedas del juego basta la [tienda](/es/guide/trading#tienda-vende-el-juego):

```ts
{ kind: 'transact', player, data: {
  remove: { iron: 3, gold: 20 },                 // monedas
  destroy: [espadaViejaUid],                      // objetos que se consumen
  modify: [{ uid: martilloUid, attrs: { durability: 41 } }],
  add: { xp: 15 }, items: [{ kind: 'weapon.sword', attrs: { dmg: 9 } }], entitle: { smith_title: 0 },
} }
```

## 4. Objetos, atributos y contenedores

`kind` y `attrs` son libres: monturas con aguante, mascotas con humor, cartas con edición. Usa la [composición](/es/guide/shared-world) para todo lo que contiene o lleva puestos otros objetos, y recibos `modify` para cambiar atributos.

## 5. Hooks del hub (reacciones en el servidor)

Ejecuta tu propio código cuando un recibo se vuelve final (enviar un correo, desbloquear una recompensa de temporada, alimentar una herramienta de analítica):

```ts
createHub({ secret, hooks: { onReceiptFinal: (receipt, id) => { if (receipt.kind === 'boss_kill') anunciar(receipt) } } });
```

```php
// config.php del hub PHP
'on_receipt_final' => function ($receipt, $id, $db) { /* … */ },
```

Un error en un hook nunca rompe el hub; crea una marca `hook_error` para el administrador.

En PHP el hook se ejecuta dentro de la transacción del recibo, así que lo que escriba con `$db` es atómico con el recibo. Si la base de datos aborta la transacción para romper un bloqueo mutuo, el hub la reintenta y el hook puede volver a ejecutarse. Limítalo a trabajo de base de datos, y haz lo externo (emails, webhooks) desde una cola en la que escribas ahí.

## 6. Tus propios endpoints junto a los del hub

```ts
const hub = createHub({ secret });
export default {
  async fetch(req: Request) {
    if (new URL(req.url).pathname === '/game/daily') {
      const me = await hub.authenticate(req);            // null si no ha iniciado sesión
      return me ? Response.json(await recompensaDiaria(me.id)) : new Response(null, { status: 401 });
    }
    return hub.fetch(req);
  },
};
```

```php
// config.php del hub PHP — se sirven bajo /v1/…
'extra_routes' => [
  ['GET', '/game/daily', fn ($ctx, $db, $app) => recompensaDiaria($db, $app->requireAccount($ctx)['id'])],
],
```

## 7. Tus propios mensajes entre jugadores

Cualquier JSON por `PeerLinks`; valídalo con Zod al llegar, porque los demás jugadores no son de fiar:

```ts
const Emote = z.object({ t: z.literal('emote'), id: z.enum(['wave', 'dance']) });
links.onMessage((from, msg) => { const e = Emote.safeParse(msg); if (e.success) mostrarEmote(from, e.data.id); });
```

## 8. Transportes, señalizadores y almacenes propios

`Signaler`, `ClientChannel`, `GameLinks` (`joinWorld({ connect })`), `KeyValueStore` y `RollbackSim` son interfaces pequeñas: conecta el relé de una tienda de juegos, un broadcast LAN, un almacenamiento propio u otro motor.

## Lo que requiere una contribución

Cambiar cómo valida el hub los recibos o añadir operaciones atómicas nuevas al hub (por ejemplo, una subasta inversa o una lotería con bote común) exige cambiar los dos hubs y la suite de conformidad: abre primero una incidencia. Los dos hubs deben ser idénticos: un cambio solo está terminado cuando `runConformance` pasa en ambos.

## Si algo falla, y qué sigue

- `hook_error` en el panel: falló tu hook, y el hub siguió.
- Sigue con [instalar el hub](/es/guide/hub).
