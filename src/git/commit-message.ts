/** A commit's whole message as git writes it: the subject, then a blank
 *  line and the body when there is one. Shared with the webview. */
export function fullMessage(commit: { subject: string; body?: string }): string {
  return commit.body ? `${commit.subject}\n\n${commit.body}` : commit.subject;
}
