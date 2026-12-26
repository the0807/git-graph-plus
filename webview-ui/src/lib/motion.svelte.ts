import { prefersReducedMotion } from 'svelte/motion';
import { uiStore } from './stores/ui.svelte';

/** Whether things appear and move at once: `gitGraphPlus.animations` is off, or
 *  the OS asks for reduced motion. */
export function motionOff(): boolean {
  return !uiStore.animations || prefersReducedMotion.current;
}

/** Tell styles/motion.css, for as long as the component that calls this is there. */
export function followMotionSetting(): void {
  $effect.pre(() => {
    document.documentElement.classList.toggle('no-motion', motionOff());
  });
}
