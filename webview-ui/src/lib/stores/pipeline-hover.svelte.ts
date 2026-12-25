/** The card's element id, for what it describes. */
export const PIPELINE_CARD_ID = 'pipeline-card';

/** The commit whose pipelines the graph's hover card shows, and the icon it
 *  points at. */
class PipelineHover {
  at = $state.raw<{ hash: string; icon: DOMRect } | null>(null);

  show(hash: string, icon: Element): void {
    this.at = { hash, icon: icon.getBoundingClientRect() };
  }

  /** The pointer left the icon of `hash`, or the icon is gone. */
  hide(hash: string): void {
    if (this.at?.hash === hash) this.at = null;
  }
}

export const pipelineHover = new PipelineHover();
