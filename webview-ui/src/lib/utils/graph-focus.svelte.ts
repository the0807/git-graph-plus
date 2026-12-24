import { tick } from 'svelte';

/** The graph's keyboard focus ring. Decided when focus arrives, from the last
 *  input (key vs. pointer), rather than by CSS :focus-visible: that would also
 *  light up a mouse-clicked row as soon as any key (Esc) is pressed. */
export class GraphFocus {
  /** The row showing the ring. */
  ring = $state<string | null>(null);
  private lastInputKeyboard = false;

  constructor(private readonly container: () => HTMLElement | undefined) {}

  /** Follow which input was used last, until the returned function is called. */
  listen(): () => void {
    const onKey = () => { this.lastInputKeyboard = true; };
    const onPointer = () => { this.lastInputKeyboard = false; };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
    };
  }

  rowFocused(hash: string): void {
    this.ring = this.lastInputKeyboard ? hash : null;
  }

  rowBlurred(hash: string): void {
    if (this.ring === hash) this.ring = null;
  }

  /** A badge's ring, decided as the row's is. */
  badgeFocused = (e: FocusEvent): void => {
    (e.currentTarget as HTMLElement).toggleAttribute('data-focus-ring', this.lastInputKeyboard);
  };

  badgeBlurred = (e: FocusEvent): void => {
    (e.currentTarget as HTMLElement).removeAttribute('data-focus-ring');
  };

  // Keyboard selection moves DOM focus along with it, so the focus ring, the
  // selection and the next Tab/Enter all agree. Only when focus is already in
  // the graph (or nowhere): ↑/↓ from elsewhere must not steal it.
  async focusRow(hash: string): Promise<void> {
    const container = this.container();
    const active = document.activeElement;
    if (active && active !== document.body && !container?.contains(active)) return;
    await tick();
    const row = container?.querySelector<HTMLElement>(`.commit-row[data-hash="${CSS.escape(hash)}"]`);
    if (!row) return;
    row.focus({ preventScroll: true });
    // Re-selecting the row that already holds DOM focus (Esc, then ↓ landing
    // on the same top row) fires no focus event, so restore the ring here.
    if (document.activeElement === row && this.lastInputKeyboard) this.ring = hash;
  }
}
