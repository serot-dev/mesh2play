// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Typed event bus. Listeners run in subscription order (deterministic).
 *
 * @example
 * ```ts
 * type Events = { kill: { killer: number; victim: number } };
 * const bus = new EventBus<Events>();
 * const off = bus.on('kill', (e) => console.log(e.killer));
 * bus.emit('kill', { killer: 1, victim: 2 });
 * off(); // unsubscribe
 * ```
 */
export class EventBus<Events extends Record<string, unknown>> {
  private listeners = new Map<keyof Events, Array<(e: never) => void>>();

  /** Subscribes a listener. Returns an unsubscribe function. */
  on<K extends keyof Events>(type: K, fn: (e: Events[K]) => void): () => void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn as (e: never) => void);
    this.listeners.set(type, list);
    return () => this.off(type, fn);
  }

  /** Subscribes a listener that runs only once. */
  once<K extends keyof Events>(type: K, fn: (e: Events[K]) => void): () => void {
    const off = this.on(type, (e) => {
      off();
      fn(e);
    });
    return off;
  }

  /** Removes a listener. */
  off<K extends keyof Events>(type: K, fn: (e: Events[K]) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const i = list.indexOf(fn as (e: never) => void);
    if (i >= 0) list.splice(i, 1);
  }

  /** Emits an event to all its listeners. */
  emit<K extends keyof Events>(type: K, event: Events[K]): void {
    const list = this.listeners.get(type);
    if (!list) return;
    for (const fn of list.slice()) (fn as (e: Events[K]) => void)(event);
  }

  /** Removes all listeners (of one type, or all). */
  clear(type?: keyof Events): void {
    if (type) this.listeners.delete(type);
    else this.listeners.clear();
  }
}
