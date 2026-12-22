import { formatWarning } from '../../../src/utils/log';

/** What the compatibility layer needs from the Orca side. */
export interface CompatHost {
  /** Orca's display language, e.g. `ko`. */
  language: string;
  /** The plugin folder, which holds l10n/. */
  root: string;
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
