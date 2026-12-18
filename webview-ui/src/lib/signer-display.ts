import type { Commit, CommitSignature } from './types';

/**
 * The "Name <email>" shown for a signature. git's %GS varies by format: GPG
 * often yields "Name <email>", SSH just the principal email. Only a good
 * signature has a verified identity, so only then is the rest filled in, from
 * the committer or author it matches; for any other status, or a signer who
 * is neither, git could not confirm who that is, so no identity is made up
 * and %GS is shown as it is.
 */
export function signerDisplay(signature: CommitSignature | null, commit: Commit | null): string {
  const s = signature?.signer?.trim() ?? '';
  if (signature?.status !== 'good') return s;
  if (s.includes('<') && s.includes('>')) return s;
  const people = [commit?.committer, commit?.author].filter(p => !!p);
  if (s.includes('@')) {
    const match = people.find(p => p.email.toLowerCase() === s.toLowerCase() && p.name);
    return match ? `${match.name} <${s}>` : s;
  }
  if (s) {
    const match = people.find(p => p.name === s && p.email);
    return match ? `${s} <${match.email}>` : s;
  }
  const name = commit?.committer?.name ?? '';
  const email = commit?.committer?.email ?? '';
  return (name || email) ? `${name} <${email}>`.trim() : '';
}
