/** The letter of what happened to a file: git's own, and N for a repository
 *  inside this one that isn't a submodule. */
export type FileStatus = 'A' | 'M' | 'D' | 'R' | 'C' | 'T' | 'U' | 'N';

const KNOWN: Readonly<Record<FileStatus, true>> = { A: true, M: true, D: true, R: true, C: true, T: true, U: true, N: true };

/** The status git wrote. It documents one more, X for a change it can't tell:
 *  that counts as modified, as would a letter of a later git. */
export function fileStatus(letter: string): FileStatus {
  return Object.hasOwn(KNOWN, letter) ? letter as FileStatus : 'M';
}
