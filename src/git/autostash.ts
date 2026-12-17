/**
 * The autostash flag for `pull` and `rebase`. An explicit choice is passed
 * either way, so unticking "autostash" overrides `rebase.autoStash` /
 * `merge.autoStash` in the user's config; undefined leaves it to that config.
 */
export function autostashArgs(autostash: boolean | undefined): string[] {
  if (autostash === true) return ['--autostash'];
  if (autostash === false) return ['--no-autostash'];
  return [];
}
