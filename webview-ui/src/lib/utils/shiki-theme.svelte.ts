import { onMount } from 'svelte';
import { activeShikiTheme } from './highlighter-theme';

/** The Shiki theme that goes with the VS Code color theme, also after a switch.
 *  Create it while a component initializes. */
export class ShikiTheme {
  current = $state(activeShikiTheme());

  constructor() {
    onMount(() => {
      const observer = new MutationObserver(() => { this.current = activeShikiTheme(); });
      observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
      return () => observer.disconnect();
    });
  }
}
