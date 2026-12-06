/**
 * Short-hash length, following git: the graph's `%h` already honours
 * `core.abbrev` and grows with the repository so short hashes stay unique.
 * The commit store sets it from the loaded log; until then git's default of
 * 7 applies.
 */
let abbrevLength = $state(7);

export function setAbbrevLength(length: number): void {
  if (Number.isInteger(length) && length >= 4 && length <= 40) abbrevLength = length;
}

/** `hash` shortened to the repository's abbreviation length. */
export function shortHash(hash: string): string {
  return hash.slice(0, abbrevLength);
}
