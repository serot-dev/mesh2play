// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Rate-limit key for an address. IPv6 is limited per /64, the block one home
 * or server gets: otherwise anyone could rotate addresses inside it and never
 * be limited. IPv4-mapped IPv6 counts as the IPv4 address. Same rule in PHP.
 */
export function rateKey(addr: string): string {
  let s = addr.trim().toLowerCase();
  if (s.startsWith('[')) s = s.slice(1, s.indexOf(']') > 0 ? s.indexOf(']') : undefined);
  s = s.split('%', 1)[0]!; // (its zone)
  if (!s.includes(':')) return s;
  const parts = s.split('::');
  if (parts.length > 2) return s;
  const side = (x: string | undefined): string[] | null => {
    if (!x) return [];
    const out: string[] = [];
    const g = x.split(':');
    for (let i = 0; i < g.length; i++) {
      const v4 = i === g.length - 1 ? /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(g[i]!) : null;
      if (v4) {
        const b = v4.slice(1).map(Number);
        if (b.some((n) => n > 255)) return null;
        out.push(((b[0]! << 8) | b[1]!).toString(16), ((b[2]! << 8) | b[3]!).toString(16));
      } else if (/^[0-9a-f]{1,4}$/.test(g[i]!)) out.push(g[i]!);
      else return null;
    }
    return out;
  };
  const head = side(parts[0]), tail = side(parts[1]);
  if (!head || !tail) return s;
  const missing = 8 - head.length - tail.length;
  if (parts.length === 1 ? missing !== 0 : missing < 1) return s;
  const g = [...head, ...Array<string>(parts.length === 1 ? 0 : missing).fill('0'), ...tail].map((x) => parseInt(x, 16));
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return [g[6]! >> 8, g[6]! & 255, g[7]! >> 8, g[7]! & 255].join('.');
  return `${g.slice(0, 4).map((x) => x.toString(16).padStart(4, '0')).join('')}::/64`;
}
