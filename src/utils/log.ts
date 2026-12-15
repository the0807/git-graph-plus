// The extension's diagnostic log. Internal failures that the user doesn't need
// to act on go here, never to console.* (invisible to users) and never raw to
// the webview. extension.ts points the sink at the "Git Graph+" output
// channel; until then (and in tests) it falls back to the console.
// No vscode import, so src/git/ can log too.

type LogSink = (message: string) => void;

const consoleSink: LogSink = message => console.warn(`Git Graph+: ${message}`);
let sink: LogSink = consoleSink;

/** Route log lines to `next` (the output channel); null restores the console. */
export function setLogSink(next: LogSink | null): void {
  sink = next ?? consoleSink;
}

/** "what failed: the error behind it", or just `what` without an error. */
export function formatWarning(what: string, err?: unknown): string {
  return err === undefined ? what : `${what}: ${err instanceof Error ? err.message : String(err)}`;
}

/** Log a warning: what failed and, when given, the error behind it. */
export function logWarning(what: string, err?: unknown): void {
  sink(formatWarning(what, err));
}
