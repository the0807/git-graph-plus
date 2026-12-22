import { pathKey } from '../utils/path';
import type { ShowModalPayload } from '../utils/message-bus';

export interface RevealRequest { hash: string; /** Its details over the whole view. */ fullscreen?: boolean }

/** What a panel is to show once its webview listens. */
export class PanelRequests {
  modal: ShowModalPayload | null = null;
  /** A commit to reveal in the graph. */
  reveal: RevealRequest | null = null;
  conflicts = false;
}

/** How long a request waits for its panel to open. Later the user has moved
 *  on, and a modal would come out of nowhere. */
export const REQUEST_MS = 30_000;

/** Requests made before the panel they are for is open. */
export class WaitingRequests {
  private entries: Array<{ key: string; requests: PanelRequests; expires: number }> = [];

  /** The requests to fill in for the panel about to open on `repoPath`. */
  for(repoPath: string): PanelRequests {
    const requests = this.claim(repoPath);
    this.entries.push({ key: pathKey(repoPath), requests, expires: Date.now() + REQUEST_MS });
    return requests;
  }

  /** Hands over what waits for the panel that just opened on `repoPath`. */
  claim(repoPath: string): PanelRequests {
    this.entries = this.entries.filter(e => e.expires >= Date.now());
    const key = pathKey(repoPath);
    const entry = this.entries.find(e => e.key === key);
    this.entries = this.entries.filter(e => e !== entry);
    return entry?.requests ?? new PanelRequests();
  }
}
