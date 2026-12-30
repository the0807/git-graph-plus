/**
 * Short-hash length, following git: the graph's `%h` already honours
 * `core.abbrev` and grows with the repository so short hashes stay unique.
 * The commit store sets it from the loaded log; until then git's default of
 * 7 applies.
 */
let abbrevLength = $state(7);

export function setAbbrevLength(length: number): void {
  if (Number.isInteger(length) && length >= 4 && length <= 64) abbrevLength = length;
}

/** `hash` shortened to the repository's abbreviation length. */
export function shortHash(hash: string): string {
  return hash.slice(0, abbrevLength);
}

/**
 * What to measure for a column that fits every one of `shortHashes`: git makes
 * one longer than the others where it wouldn't be unique. Most fonts for code
 * have all characters the same width; in another, these are among the widest.
 */
export function hashWidthSamples(shortHashes: Iterable<string>): string[] {
  let longest = 0;
  for (const hash of shortHashes) longest = Math.max(longest, hash.length);
  return ['0', 'd'].map(char => char.repeat(longest));
}
