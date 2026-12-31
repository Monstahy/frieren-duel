/**
 * Recursively freezes plain objects and arrays so shared static game data
 * cannot be mutated at runtime.
 */
export function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  const seen = new WeakSet<object>();
  const freezeRecursive = (node: unknown): void => {
    if (node === null || typeof node !== 'object') {
      return;
    }
    if (seen.has(node)) {
      return;
    }
    seen.add(node);
    Object.freeze(node);
    const keys = Object.keys(node);
    const record = node as Record<string, unknown>;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (key !== undefined) {
        freezeRecursive(record[key]);
      }
    }
  };
  freezeRecursive(value);
  return value;
}
