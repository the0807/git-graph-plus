import type { FlowConfig, FlowStatus } from '../types';

/** The active repository's Git Flow state, as the toolbar last asked for it. */
class FlowStore {
  /** Null until the host has answered for this repository. */
  status = $state<FlowStatus | null>(null);

  /** The workflow set up here, even when git-flow-next is missing. */
  get config(): FlowConfig | null {
    return this.status?.config ?? null;
  }

  /** The workflow whose branches can be started and finished now. */
  get usableConfig(): FlowConfig | null {
    return this.status?.cli === 'next' ? this.config : null;
  }

  reset(): void {
    this.status = null;
  }
}

export const flowStore = new FlowStore();
