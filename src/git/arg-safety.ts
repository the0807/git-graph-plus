// The one check that a value handed to git as a positional argument can't be
// read as an option. Shared by GitService and the panel's own path checks.

/** Throw `makeError(reason)` unless `value` is a non-empty string that doesn't
 *  start with `-`, so git can't read it as an option. */
export function assertPlainArg(
  value: unknown,
  kind: 'ref' | 'path',
  context: string,
  makeError: (reason: string) => Error,
): asserts value is string {
  if (typeof value !== 'string' || value.length === 0) throw makeError(`Invalid ${kind} for ${context}`);
  if (value.startsWith('-')) throw makeError(`${kind === 'ref' ? 'Ref' : 'Path'} must not start with '-': ${value}`);
}
