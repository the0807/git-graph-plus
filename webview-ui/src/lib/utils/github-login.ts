// GitHub's private-email addresses carry the account login:
// `12345+octocat@users.noreply.github.com`, or the older
// `octocat@users.noreply.github.com`. Commits only store name + email, so this
// is the one case where the GitHub login is known without asking GitHub.
const GITHUB_NOREPLY = /^(?:\d+\+)?([^@\s]+)@users\.noreply\.github\.com$/i;

/** The GitHub login in a noreply email, or null for any other email. */
export function githubLoginFromEmail(email: string): string | null {
  return GITHUB_NOREPLY.exec(email.trim())?.[1] ?? null;
}

/** The name to show for a person: the GitHub login when the email is a GitHub
 *  noreply address, otherwise the git author/committer name. */
export function displayName(name: string, email: string): string {
  return githubLoginFromEmail(email) ?? name;
}

/** The hover text for a person: "name <email>", or just the name without an email. */
export function personTooltip(name: string, email: string): string {
  return email ? `${displayName(name, email)} <${email}>` : name;
}
