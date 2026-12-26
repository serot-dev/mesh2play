// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Is `mine` older than `latest`? Versions like `1.4.0`, `1.10.2`, `2026.11.27`, `1.4.0-beta.2`:
 * numbers compare as numbers, a pre-release (`-…`) is older than its release. An empty
 * `latest` (the hub has none set) never asks for an update.
 *
 * @example
 * ```ts
 * const s = await hub.status();
 * if (needsUpdate(GAME_VERSION, s.clientVersion)) ui.banner('A new version is out', () => location.reload());
 * ```
 */
export function needsUpdate(mine: string, latest: string): boolean {
  if (!latest) return false;
  const split = (v: string) => {
    const [main = '', pre] = v.split(/-(.*)/s);
    return { main: main.split(/[.+]/).map((p) => (/^\d+$/.test(p) ? Number(p) : p)), pre };
  };
  const a = split(mine), b = split(latest);
  for (let i = 0; i < Math.max(a.main.length, b.main.length); i++) {
    const x = a.main[i] ?? 0, y = b.main[i] ?? 0;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x < y;
    return String(x) < String(y);
  }
  if (a.pre === undefined) return false;
  if (b.pre === undefined) return true;
  return a.pre < b.pre;
}
