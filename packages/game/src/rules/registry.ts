// Mesh2Play — developed by Serot.Dev — MIT License
import type * as z from 'zod';

/**
 * Validated content registry (items, monsters, skills…).
 * Every entry is validated with a Zod schema when defined, so a broken JSON
 * file fails at startup instead of in the middle of a match.
 *
 * @example
 * ```ts
 * const items = new Registry('item', ItemSchema);
 * items.define('sword', { type: 'weapon', slot: 'weapon', stats: { dcMax: 3 } });
 * items.load(json);     // many entries at once
 * items.get('sword');   // typed
 * ```
 */
export class Registry<S extends z.ZodTypeAny> {
  private entries = new Map<string, z.output<S> & { id: string }>();

  constructor(
    /** Content kind (used in error messages). */
    readonly kind: string,
    readonly schema: S,
  ) {}

  /** Defines an entry. Throws a descriptive error if invalid or duplicated. */
  define(id: string, data: z.input<S>): z.output<S> & { id: string } {
    if (this.entries.has(id)) throw new Error(`Duplicate ${this.kind}: "${id}"`);
    if (id === '__proto__') throw new Error(`Invalid ${this.kind} id: "__proto__"`); // ids become object keys in saves
    const res = this.schema.safeParse(data);
    if (!res.success) {
      const msg = res.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
      throw new Error(`Invalid ${this.kind} "${id}" → ${msg}`);
    }
    const entry = { ...(res.data as object), id } as z.output<S> & { id: string };
    this.entries.set(id, entry);
    return entry;
  }

  /** Loads an `{ id: data, ... }` object (e.g. a JSON file). */
  load(data: Record<string, z.input<S>>): this {
    for (const [id, d] of Object.entries(data)) this.define(id, d);
    return this;
  }

  /** Returns the entry or throws if it does not exist. */
  get(id: string): z.output<S> & { id: string } {
    const e = this.entries.get(id);
    if (!e) throw new Error(`Unknown ${this.kind}: "${id}"`);
    return e;
  }

  /** Returns the entry or `undefined`. */
  find(id: string): (z.output<S> & { id: string }) | undefined {
    return this.entries.get(id);
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  /** All entries in definition order. */
  all(): (z.output<S> & { id: string })[] {
    return [...this.entries.values()];
  }

  get size(): number {
    return this.entries.size;
  }
}
