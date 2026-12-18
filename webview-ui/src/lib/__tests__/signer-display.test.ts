import { describe, it, expect } from 'vitest';
import { signerDisplay } from '../signer-display';
import type { Commit } from '../types';

const commit = {
  author: { name: 'Author', email: 'a@x.com', date: '' },
  committer: { name: 'Kim', email: 'k@x.com', date: '' },
} as Commit;

describe('signerDisplay', () => {
  it('shows a full "Name <email>" signer as it is', () => {
    expect(signerDisplay({ status: 'good', signer: 'Lee <l@x.com>' }, commit)).toBe('Lee <l@x.com>');
  });

  it('fills in a verified email-only (SSH) signer\'s name from the committer', () => {
    expect(signerDisplay({ status: 'good', signer: 'k@x.com' }, commit)).toBe('Kim <k@x.com>');
  });

  it('fills in a verified name-only signer\'s email from the committer', () => {
    expect(signerDisplay({ status: 'good', signer: 'Kim' }, commit)).toBe('Kim <k@x.com>');
  });

  it('fills in from the author it matches, and from no one when it matches neither', () => {
    expect(signerDisplay({ status: 'good', signer: 'a@x.com' }, commit)).toBe('Author <a@x.com>');
    expect(signerDisplay({ status: 'good', signer: 'other@x.com' }, commit)).toBe('other@x.com');
    expect(signerDisplay({ status: 'good', signer: 'Lee' }, commit)).toBe('Lee');
  });

  it('falls back to the committer for a verified signature without a signer', () => {
    expect(signerDisplay({ status: 'good' }, commit)).toBe('Kim <k@x.com>');
  });

  it('makes up no identity for an unverified signature', () => {
    expect(signerDisplay({ status: 'unverified', signer: 'k@x.com' }, commit)).toBe('k@x.com');
    expect(signerDisplay({ status: 'unverified' }, commit)).toBe('');
    expect(signerDisplay(null, commit)).toBe('');
  });
});
