import { GitError } from '../git/git-service';
import { formatGitError } from '../git/git-error-formatter';

/** The message to show for a failed operation. A GitError shows its cleaned-up
 *  stderr rather than the full "git xxx failed (exit N): ..." text. */
export function errorMessageOf(err: unknown): string {
  if (err instanceof GitError) return formatGitError(err.stderr);
  return err instanceof Error ? err.message : String(err);
}
