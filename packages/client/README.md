# @mesh2play/client

Client utilities for Mesh2Play, independent of the rendering engine: isometric projection, touch joystick, keyboard, entity interpolation and i18n (i18next).

```bash
npm i @mesh2play/client
```

```ts
import { IsoProjection, VirtualJoystick, screenDirToIsoDir, createI18n } from '@mesh2play/client';

const iso = new IsoProjection(64, 32);
new VirtualJoystick(zone).onChange(({ dir, run }) => net.send({ t: 'input', dir: screenDirToIsoDir(dir), run }));
const i18n = await createI18n({ resources: { en: { translation: en }, es: { translation: es } } });
```

Docs: [English](https://serot-dev.github.io/mesh2play/packages/client) · [Español](https://serot-dev.github.io/mesh2play/es/packages/client) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.4.0 · developed by Serot.Dev · MIT License
