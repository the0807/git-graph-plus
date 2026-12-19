/** A draggable separator's value, and the arrow key that raises it. */
export interface SeparatorRange {
  value: number;
  min: number;
  max: number;
  step: number;
  increase: 'ArrowUp' | 'ArrowLeft' | 'ArrowRight';
}

const OPPOSITE = { ArrowUp: 'ArrowDown', ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft' } as const;

/**
 * The separator's new value for a key press: arrows along its axis move it a
 * step, Home and End to its limits. Null when the key isn't its own. A handled
 * key goes no further: the graph and the file list take arrows too.
 */
export function separatorKeyValue(e: KeyboardEvent, range: SeparatorRange): number | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  let next: number;
  switch (e.key) {
    case range.increase: next = range.value + range.step; break;
    case OPPOSITE[range.increase]: next = range.value - range.step; break;
    case 'Home': next = range.min; break;
    case 'End': next = range.max; break;
    default: return null;
  }
  e.preventDefault();
  e.stopPropagation();
  return Math.min(range.max, Math.max(range.min, next));
}
