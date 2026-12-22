/** A commit's whole message as git writes it: the subject, then a blank
 *  line and the body when there is one. Shared with the webview. */
export function fullMessage(commit: { subject: string; body?: string }): string {
  return commit.body ? `${commit.subject}\n\n${commit.body}` : commit.subject;
}

/** What a commit folded into another one adds to the combined message. Like
 *  git, without the subject of a commit marked for that (`squash! ...`), which
 *  only names its target; empty when nothing is left. */
export function foldedMessage(commit: { subject: string; body?: string }): string {
  return /^(?:fixup|squash|amend)! /.test(commit.subject) ? commit.body ?? '' : fullMessage(commit);
}
