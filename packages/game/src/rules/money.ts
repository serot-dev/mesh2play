// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * How a game shows money. The hub keeps every currency as a whole number in its smallest
 * unit (bronze, cents…); this is only how players read and type it.
 *
 * @example
 * ```ts
 * const coins: MoneyFormat = { units: [{ size: 10_000, short: 'g' }, { size: 100, short: 's' }, { size: 1, short: 'b' }] };
 * formatMoney(1_234_567, coins);              // "123g 45s 67b"  (stored as bronze)
 * parseMoney('2g 5s', coins);                 // 20500
 * const gc: MoneyFormat = { decimals: 2, symbol: 'GC', symbolAfter: true, thousands: ',' };
 * formatMoney(123456, gc);                    // "1,234.56 GC"   (stored as cents)
 * parseMoney('1,234.56', gc);                 // 123456
 * ```
 */
export interface MoneyFormat {
  /** Denominations, biggest first; the last one must have size 1 (gold, silver, bronze). */
  units?: { size: number; short: string; name?: string }[];
  /** Or a decimal currency: `2` shows 1234 as 12.34. */
  decimals?: number;
  symbol?: string;
  /** `12.34 GC` instead of `GC12.34`. */
  symbolAfter?: boolean;
  /** Thousands separator ('' by default), and the decimal mark ('.' by default). */
  thousands?: string;
  decimal?: string;
  /** Show empty denominations too (`1g 0s 5b`); by default they are left out. */
  showZero?: boolean;
}

const group = (n: number, sep: string) => (sep ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep) : String(n));

/** Splits an amount into denominations: 1_234_567 → [{ short: 'g', n: 123 }, { short: 's', n: 45 }, { short: 'b', n: 67 }]. */
export function splitMoney(amount: number, units: NonNullable<MoneyFormat['units']>): { short: string; name?: string; n: number }[] {
  let left = Math.abs(Math.trunc(amount));
  return units.map((u) => {
    const n = Math.floor(left / u.size);
    left -= n * u.size;
    return { short: u.short, name: u.name, n };
  });
}

/** Shows an amount (a whole number in the smallest unit) the way the game wants. */
export function formatMoney(amount: number, f: MoneyFormat = {}): string {
  if (f.units?.length && f.units.at(-1)!.size !== 1) throw new Error('MoneyFormat: the last unit must have size 1, or some money would not show');
  if (!Number.isFinite(amount)) throw new RangeError(`formatMoney: not a number of units (${amount})`);
  const sign = Math.trunc(amount) < 0 ? '-' : ''; // -0.5 is 0, not "-0"
  const sep = f.thousands ?? '';
  let body: string;
  if (f.units?.length) {
    const parts = splitMoney(amount, f.units).filter((p, i, all) => f.showZero || p.n > 0 || (i === all.length - 1 && all.every((x) => x.n === 0)));
    body = parts.map((p) => `${group(p.n, sep)}${p.short}`).join(' ');
  } else {
    const d = f.decimals ?? 0;
    const a = Math.abs(Math.trunc(amount));
    const whole = Math.floor(a / 10 ** d), frac = a - whole * 10 ** d;
    body = group(whole, sep) + (d > 0 ? (f.decimal ?? '.') + String(frac).padStart(d, '0') : '');
  }
  const s = f.symbol ? (f.symbolAfter ? `${body} ${f.symbol}` : `${f.symbol}${body}`) : body;
  return sign + s;
}

/** Reads what a player typed back into the smallest unit; null if it is not a valid amount. */
export function parseMoney(text: string, f: MoneyFormat = {}): number | null {
  let t = text.trim();
  if (f.symbol) t = t.split(f.symbol).join('').trim();
  if (f.thousands) t = t.split(f.thousands).join('');
  let out = 0;
  if (f.units?.length) {
    const re = /(\d+)\s*([^\d\s]+)/gy;
    let m: RegExpExecArray | null;
    let used = 0;
    t = t.replace(/\s+/g, ' ');
    while ((m = re.exec(t)) !== null) {
      const u = f.units.find((x) => x.short === m![2] || x.name === m![2]);
      if (!u) return null;
      out += Number(m[1]) * u.size;
      while (t[re.lastIndex] === ' ') re.lastIndex++;
      used = re.lastIndex;
    }
    if (used !== t.length || !t) return null;
  } else {
    const d = f.decimals ?? 0;
    const mark = f.decimal ?? '.';
    const [w = '', fr = '', extra] = t.split(mark);
    if (extra !== undefined || !/^\d+$/.test(w) || (fr && !/^\d+$/.test(fr)) || fr.length > d) return null;
    out = Number(w) * 10 ** d + (fr ? Number(fr.padEnd(d, '0')) : 0);
  }
  return Number.isSafeInteger(out) ? out : null;
}
