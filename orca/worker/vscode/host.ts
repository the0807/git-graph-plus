import { formatWarning } from '../../../src/utils/log';
import { text } from '../strings';
import type { WebviewPanel } from './types';

/** What the compatibility layer needs from the Orca side. */
export interface CompatHost {
  /** Orca's display language, e.g. `ko`. */
  language: string;
  /** The plugin folder, which holds l10n/. */
  root: string;
  /** The panel for the graph tab being opened. */
  createPanel(): WebviewPanel;
  notify(level: 'info' | 'warning' | 'error', message: string): void;
  openSourceControl(): Promise<void>;
  log(message: string): void;
}

let current: CompatHost | null = null;

export function connectHost(host: CompatHost): void {
  current = host;
}

export function getHost(): CompatHost {
  if (!current) throw new Error('connectHost was not called');
  return current;
}

export function logFailure(what: string, err: unknown): void {
  current?.log(formatWarning(what, err));
}

/** For an API a later stage implements: failing shows the user why nothing
 *  happened, where resolving would look like it had worked. */
export function notSupported(): Error {
  return new Error(text('notSupportedYet', getHost().language));
}
