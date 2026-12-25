/** The time, renewed every second while `running` says so: for how long
 *  something that hasn't ended takes. Call it while a component is made. */
export function secondClock(running: () => boolean): { readonly now: number } {
  let now = $state(Date.now());
  $effect(() => {
    if (!running()) return;
    now = Date.now();
    const timer = setInterval(() => { now = Date.now(); }, 1000);
    return () => clearInterval(timer);
  });
  return { get now() { return now; } };
}
