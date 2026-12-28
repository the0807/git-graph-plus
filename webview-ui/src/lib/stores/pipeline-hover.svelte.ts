import { HOVER_DELAY_MS } from '../hover-delay';

/** The card's element id, for what it describes. */
export const PIPELINE_CARD_ID = 'pipeline-card';

/** The commit whose pipelines the graph's hover card shows, and the icon it
 *  points at. */
class PipelineHover {
  at = $state.raw<{ hash: string; icon: DOMRect } | null>(null);

  /** The icon the pointer or the focus came to last, while its card waits. */
  private waiting: { hash: string; timer: ReturnType<typeof setTimeout> } | null = null;

  show(hash: string, icon: Element): void {
    // A click on the icon under the pointer focuses it too.
    if (this.at?.hash === hash || this.waiting?.hash === hash) return;
    this.stopWaiting();
    this.at = null;
    const timer = setTimeout(() => {
      this.waiting = null;
      this.at = { hash, icon: icon.getBoundingClientRect() };
    }, HOVER_DELAY_MS);
    this.waiting = { hash, timer };
  }

  /** The pointer left the icon of `hash`, or the icon is gone. */
  hide(hash: string): void {
    if (this.waiting?.hash === hash) this.stopWaiting();
    if (this.at?.hash === hash) this.at = null;
  }

  private stopWaiting(): void {
    clearTimeout(this.waiting?.timer);
    this.waiting = null;
  }
}

export const pipelineHover = new PipelineHover();
