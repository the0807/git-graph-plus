import type { Commit, CommitSignature } from './types';

/**
 * The "Name <email>" shown for a signature. git's %GS varies by format: GPG
 * often yields "Name <email>", SSH just the principal email. Only a good
 * signature has a verified identity, so only then is the rest filled in from
 * the committer; for any other status git could not confirm who signed it, so
 * no identity is made up and %GS is shown as it is.
 */
export function signerDisplay(signature: CommitSignature | null, commit: Commit | null): string {
  const s = signature?.signer?.trim() ?? '';
  if (signature?.status !== 'good') return s;
  if (s.includes('<') && s.includes('>')) return s;
  if (s.includes('@')) {
    const name = commit?.committer?.name ?? commit?.author?.name ?? '';
    return name ? `${name} <${s}>` : s;
  }
  if (s) {
    const email = commit?.committer?.email ?? commit?.author?.email ?? '';
    return email ? `${s} <${email}>` : s;
  }
  const name = commit?.committer?.name ?? '';
  const email = commit?.committer?.email ?? '';
  return (name || email) ? `${name} <${email}>`.trim() : '';
}
