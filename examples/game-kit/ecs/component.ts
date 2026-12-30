// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A component type: a unique name plus default values.
 * Data must be plain serializable objects (integers, strings, arrays, plain objects…).
 */
export interface ComponentType<T extends object> {
  /** Unique name. It is part of the snapshot format, so do not rename it once shipped. */
  readonly name: string;
  /** Creates the default values for a new instance. */
  readonly create: () => T;
}

/**
 * Defines a component.
 *
 * @example
 * ```ts
 * const Position = defineComponent('position', { x: 0, y: 0 });
 * const Health = defineComponent('health', { hp: 10, max: 10 });
 * ```
 */
export function defineComponent<T extends object>(name: string, defaults: T): ComponentType<T> {
  return { name, create: () => structuredClone(defaults) };
}

/** Data type of a component: `Data<typeof Position>` → `{ x: number; y: number }`. */
export type Data<C> = C extends ComponentType<infer T> ? T : never;
