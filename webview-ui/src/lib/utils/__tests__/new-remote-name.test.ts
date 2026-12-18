import { describe, it, expect } from 'vitest';
import { newRemoteNameError } from '../new-remote-name';

describe('newRemoteNameError', () => {
  const remotes = [{ name: 'origin' }];

  it('accepts a free, valid name, and leaves an empty one to the disabled button', () => {
    expect(newRemoteNameError('upstream', remotes)).toBeNull();
    expect(newRemoteNameError('  ', remotes)).toBeNull();
  });

  it('rejects a name already taken', () => {
    expect(newRemoteNameError(' origin ', remotes)).toContain('origin');
  });

  it('rejects what git would refuse: spaces, a leading dash, forbidden characters', () => {
    for (const bad of ['my fork', '-x', 'a:b']) expect(newRemoteNameError(bad, remotes)).not.toBeNull();
  });
});
