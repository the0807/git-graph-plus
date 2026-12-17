/**
 * Puts `store` back into the state of `fresh`, a new instance of its class:
 * every `$state` field (compiled to an accessor pair on the prototype) and
 * every plain field. Derived values follow from those. For test isolation
 * only, so the defaults stay written once, in the field initializers.
 */
export function resetToFresh<T extends object>(store: T, fresh: T): void {
  const target = store as Record<string, unknown>;
  const source = fresh as Record<string, unknown>;
  for (const key of Object.keys(source)) target[key] = source[key];
  const accessors = Object.getOwnPropertyDescriptors(Object.getPrototypeOf(fresh) as object);
  for (const [key, d] of Object.entries(accessors)) {
    if (d.get && d.set) target[key] = source[key];
  }
}
