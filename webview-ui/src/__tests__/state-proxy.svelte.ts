/** A Svelte `$state` proxy of `value`, for tests outside a component. */
export function stateProxy<T>(value: T): T {
  const proxy = $state(value);
  return proxy;
}
