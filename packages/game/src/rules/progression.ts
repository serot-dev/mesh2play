// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Experience table: `table[n]` = experience needed to go from level n+1 to n+2.
 * Using a table (not a `Math.pow` formula at runtime) guarantees identical
 * results everywhere.
 */
export class ExpTable {
  constructor(readonly table: readonly number[]) {
    if (table.some((v) => !Number.isSafeInteger(v) || v <= 0)) throw new Error('ExpTable: values must be integers > 0');
  }

  /**
   * Generates a table from a polynomial curve `base * level^exp`.
   * Run it once and store the result (integers) in your JSON data.
   * @param curveX100 exponent in hundredths (220 = level^2.2).
   */
  static curve(maxLevel: number, base = 100, curveX100 = 220): ExpTable {
    const t: number[] = [];
    for (let l = 1; l < maxLevel; l++) t.push(Math.max(1, Math.round(base * Math.pow(l, curveX100 / 100))));
    return new ExpTable(t);
  }

  /** Highest reachable level. */
  get maxLevel(): number {
    return this.table.length + 1;
  }

  /** Experience needed to level up from `level` (Infinity at max level). */
  toNext(level: number): number {
    return this.table[level - 1] ?? Infinity;
  }

  /**
   * Adds experience and applies every level up it grants.
   * @returns new level, remaining experience and levels gained.
   */
  gain(level: number, exp: number, amount: number): { level: number; exp: number; gained: number } {
    let l = level, e = exp + (Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0); // NaN would corrupt the saved experience
    while (l < this.maxLevel && e >= this.toNext(l)) {
      e -= this.toNext(l);
      l++;
    }
    if (l >= this.maxLevel) e = 0; // no accumulation at max level
    return { level: l, exp: e, gained: l - level };
  }
}
