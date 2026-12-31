export interface EventQueue<T> {
  push(event: T): void;
  pushAll(events: readonly T[]): void;
  drain(): T[];
  peek(): readonly T[];
  size(): number;
  clear(): void;
}

/**
 * Typed synchronous FIFO event queue with zero DOM dependencies.
 */
export function createEventQueue<T>(): EventQueue<T> {
  let queue: T[] = [];

  return {
    push(event: T): void {
      queue.push(event);
    },
    pushAll(events: readonly T[]): void {
      for (const item of events) {
        queue.push(item);
      }
    },
    drain(): T[] {
      if (queue.length === 0) return [];
      const out = queue;
      queue = [];
      return out;
    },
    peek(): readonly T[] {
      return queue.slice();
    },
    size(): number {
      return queue.length;
    },
    clear(): void {
      queue = [];
    },
  };
}
