/** Longer than most reads take, and too short for the old value to mislead. */
const HOLD_MS = 200;

/** `read()`, and while that is null (it is being read again) what it was, for a
 *  moment: a value that goes and comes back would flicker. Call it as a
 *  component is set up. */
export function heldValue<T>(read: () => T | null): { readonly current: T | null } {
  let held = $state.raw<T | null>(null);
  const value = $derived(read());
  $effect.pre(() => {
    if (value !== null) { held = value; return; }
    const timer = setTimeout(() => { held = null; }, HOLD_MS);
    return () => clearTimeout(timer);
  });
  return { get current() { return value ?? held; } };
}
