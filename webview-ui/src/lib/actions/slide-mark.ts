import { motionOff } from '../motion.svelte';
import { afterTick } from '../utils/surface';

/** The mark of the picked button (`.active` or `.selected`), drawn by its `::before`, slides over from
 *  the one that had it. `value` is what the buttons choose. */
export function slideMark(node: HTMLElement, _value: unknown) {
  const active = () => node.querySelector<HTMLElement>('.active, .selected');
  let last = active();
  return {
    update() {
      // Once the class has moved, before it is painted.
      afterTick(() => {
        const [from, to] = [last, active()];
        last = to;
        if (!from?.isConnected || !to || from === to || motionOff()) return;
        to.animate(
          [{ translate: `${from.offsetLeft - to.offsetLeft}px`, width: `${from.offsetWidth}px` }, { translate: '0px', width: `${to.offsetWidth}px` }],
          { duration: 150, easing: 'ease-out', pseudoElement: '::before' },
        );
      });
    },
  };
}
