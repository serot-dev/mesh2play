# Diseño: Mesh2Play 0.5

Esta carpeta guarda el contrato de diseño de Mesh2Play 0.5 mientras se construye. No está publicado: el código de hoy es la 0.4. En inglés: [README.md](README.md).

| Archivo | Qué es |
|---|---|
| [architecture.es.md](architecture.es.md) · [architecture.md](architecture.md) | La arquitectura: Anchored Mesh, sus cinco piezas, los seis tipos de datos, las salas, la operación del juego, los paquetes y las fases |
| [roadmap.md](roadmap.md) · [roadmap.es.md](roadmap.es.md) | Todo lo que falta para la 0.5 y lo que espera a la 0.6, con lo que puede fallar en cada parte, y cada nombre de la 0.4 con lo que pasa con él |
| [api/](api) | La API pública como declaraciones TypeScript: `mesh2play`, y lo que añaden `core`, `weave`, `verified`, `proof` y el hub |

`npm run docs:check` lo comprueba (`scripts/check-design.mjs`): las declaraciones compilan con TypeScript estricto, y cada bloque de TypeScript de las páginas compila contra ellas. Cuando salga la 0.5, las páginas pasan a la web de documentación y los paquetes sustituyen a `api/`.
