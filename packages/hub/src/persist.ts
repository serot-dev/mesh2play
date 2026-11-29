// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * JSON that keeps `Map` and `Set` (the in-memory hub is built from them).
 * Used by `hub.snapshot()` and the `restore` option.
 */
export function stringifyState(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => {
    if (v instanceof Map) return { $map: [...v] };
    if (v instanceof Set) return { $set: [...v] };
    // A player's own data that only looks like one (a save `{"$map": …}`) gets one more `$`, so a
    // restore gives back exactly what was stored instead of a Map.
    const k = soleTagKey(v);
    return k ? { [`$${k}`]: (v as Record<string, unknown>)[k] } : v;
  });
}

/** The key of a plain object whose only key is `$map`, `$set`, `$$map`, … (null otherwise). */
function soleTagKey(v: unknown): string | null {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.getPrototypeOf(v) !== Object.prototype) return null;
  const keys = Object.keys(v);
  return keys.length === 1 && /^\$+(map|set)$/.test(keys[0]!) ? keys[0]! : null;
}

/** Parses JSON written by `stringifyState`, restoring the `Map`s and `Set`s it tagged. */
export function parseState<T>(json: string): T {
  return JSON.parse(json, (_k, v: unknown) => {
    const k = soleTagKey(v);
    if (!k) return v;
    const inner = (v as Record<string, unknown>)[k];
    if (k === '$map' && Array.isArray(inner)) return new Map(inner as [unknown, unknown][]);
    if (k === '$set' && Array.isArray(inner)) return new Set(inner);
    return k.startsWith('$$') ? { [k.slice(1)]: inner } : v; // escaped data: one `$` less
  }) as T;
}

/** Replaces the contents of a Map, Set or array in place (they are `const` inside the hub). */
export function refill<T extends Map<unknown, unknown> | Set<unknown> | unknown[]>(target: T, source: T | undefined): void {
  if (!source) return;
  if (Array.isArray(target)) {
    target.length = 0;
    target.push(...(source as unknown[]));
  } else if (target instanceof Map) {
    target.clear();
    for (const [k, v] of source as Map<unknown, unknown>) target.set(k, v);
  } else {
    target.clear();
    for (const v of source as Set<unknown>) target.add(v);
  }
}
